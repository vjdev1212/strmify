import { requireOptionalNativeModule } from 'expo';

export interface TorrentFile {
  id: number;
  name: string;
  length: number;
  included?: boolean;
}

export interface RqbitTorrent {
  id: number;
  info_hash: string;
  name: string | null;
}

export interface RqbitStats {
  state: string;
  progress_bytes: number;
  total_bytes: number;
  finished: boolean;
  error?: string | null;
  live?: { download_speed: { mbps: number }; upload_speed: { mbps: number } } | null;
}

interface TorrentDetails {
  id?: number;
  info_hash: string;
  files?: Omit<TorrentFile, 'id'>[];
}

interface AddResponse {
  id?: number | null;
  details: TorrentDetails;
}

interface NativeRqbit {
  start(): Promise<string>;
  stop(): Promise<void>;
}

type TorrentSource = { infoHash?: string; magnet?: string; magnetLink?: string; url?: string; sources?: string[] };

export function torrentInfoHash(source: string): string | null {
  let hash = source;
  if (source.startsWith('magnet:')) {
    try {
      hash = new URL(source).searchParams.getAll('xt')
        .find(value => /^urn:btih:/i.test(value))?.slice(9) ?? '';
    } catch { return null; }
  }
  if (/^[a-f\d]{40}$/i.test(hash)) return hash.toLowerCase();
  if (!/^[a-z2-7]{32}$/i.test(hash)) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let buffer = 0;
  let hex = '';
  for (const character of hash.toUpperCase()) {
    buffer = (buffer << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      hex += ((buffer >>> bits) & 255).toString(16).padStart(2, '0');
    }
  }
  return hex;
}

export function torrentSource(stream: TorrentSource): string | null {
  const magnet = stream.magnet || stream.magnetLink;
  if (magnet) return magnet;
  if (stream.url?.startsWith('magnet:')) return stream.url;
  if (stream.infoHash) {
    const trackers = (stream.sources ?? [])
      .filter(source => /^tracker:(?:udp|https?):\/\//i.test(source))
      .map(source => `&tr=${encodeURIComponent(source.slice(8))}`).join('');
    return `magnet:?xt=urn:btih:${encodeURIComponent(stream.infoHash)}${trackers}`;
  }
  if (stream.url && /\.torrent(?:$|[?#])/i.test(stream.url)) return stream.url;
  return null;
}

function normalizeSource(source: string): string {
  if (/^(?:[a-f\d]{40}|[a-z2-7]{32})$/i.test(source)) {
    return `magnet:?xt=urn:btih:${source}`;
  }
  const url = new URL(source);
  if (!['magnet:', 'http:', 'https:'].includes(url.protocol)) {
    throw new Error('Unsupported torrent source.');
  }
  return source;
}

export function pickTorrentFile(
  files: TorrentFile[], season?: number | null, episode?: number | null,
): number {
  const videos = files.filter(file => /\.(mkv|mp4|avi|mov|wmv|m4v|ts|webm|flv|mpeg|mpg)$/i.test(file.name));
  const candidates = videos.length ? videos : files;
  if (!candidates.length) throw new Error('This torrent has no playable files.');
  const largest = (items: TorrentFile[]) => items.reduce((best, file) => file.length > best.length ? file : best).id;
  if (episode && Number.isInteger(episode)) {
    const se = season && Number.isInteger(season) ? season : 1;
    const exact = new RegExp(`(?:S0*${se}[._\\- ]?E0*${episode}\\b|\\b0*${se}[xX]0*${episode}\\b)`, 'i');
    const matched = candidates.filter(file => exact.test(file.name));
    if (matched.length) return largest(matched);
    const episodeOnly = candidates.filter(file => new RegExp(`(?:^|[^\\d])0*${episode}(?:[^\\d]|$)`).test(file.name));
    if (episodeOnly.length) return largest(episodeOnly);
  }
  return largest(candidates);
}

class RqbitClient {
  private starting: Promise<string> | null = null;
  private mutations: Promise<unknown> = Promise.resolve();

  private start(): Promise<string> {
    if (!this.starting) {
      const native = requireOptionalNativeModule<NativeRqbit>('StrmifyRqbit');
      if (!native) {
        return Promise.reject(new Error('Torrent support requires a new native Strmify build. It is not available in Expo Go.'));
      }
      this.starting = native.start().catch(() => {
        this.starting = null;
        throw new Error('Unable to start torrent support. Check available storage and restart Strmify.');
      });
    }
    return this.starting;
  }

  private async request<T>(path: string, options: RequestInit = {}, timeout = 15000): Promise<T> {
    const base = await this.start();
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (options.signal?.aborted) controller.abort();
    options.signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeout);
    try {
      const response = await fetch(`${base}${path}`, {
        ...options, signal: controller.signal,
        headers: { Accept: 'application/json', ...options.headers },
      });
      if (!response.ok) throw new Error(`Torrent request failed (${response.status}). Please try again.`);
      return await response.json() as T;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(options.signal?.aborted ? 'Torrent request cancelled.' : 'Torrent request timed out. Check connectivity and available peers, then retry.');
      }
      // Native/library errors can contain private paths and tracker credentials.
      throw error instanceof Error && error.message.startsWith('Torrent request failed')
        ? error : new Error('Unable to contact the on-device torrent engine. Please try again.');
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    }
  }

  private serialize<T>(action: () => Promise<T>): Promise<T> {
    const next = this.mutations.then(action, action);
    this.mutations = next.catch(() => undefined);
    return next;
  }

  async listTorrents(signal?: AbortSignal): Promise<RqbitTorrent[]> {
    const result = await this.request<{ torrents: RqbitTorrent[] }>('/torrents', { signal });
    return result.torrents;
  }

  getStats(id: number, signal?: AbortSignal): Promise<RqbitStats> {
    return this.request(`/torrents/${id}/stats/v1`, { signal });
  }

  private async metadata(source: string): Promise<AddResponse> {
    const hash = torrentInfoHash(source);
    if (hash) {
      const existing = (await this.listTorrents()).find(t => t.info_hash.toLowerCase() === hash);
      if (existing) {
        const details = await this.request<TorrentDetails>(`/torrents/${existing.id}`);
        return { id: existing.id, details };
      }
    }
    return this.request('/torrents?is_url=true&list_only=true', {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: normalizeSource(source),
    }, 120000);
  }

  async getTorrentFiles(source: string): Promise<TorrentFile[]> {
    // An info hash already in the session can be read without rediscovering peers.
    if (/^[a-f\d]{40}$/i.test(source)) {
      const existing = (await this.listTorrents()).find(t => t.info_hash.toLowerCase() === source.toLowerCase());
      if (existing) {
        const details = await this.request<TorrentDetails>(`/torrents/${existing.id}`);
        return (details.files ?? []).map((file, id) => ({ ...file, id }));
      }
    }
    const result = await this.metadata(source);
    return (result.details.files ?? []).map((file, id) => ({ ...file, id }));
  }

  prepareTorrent(source: string, fileIdx?: number, season?: number | null, episode?: number | null, onMetadata?: (infoHash: string) => void): Promise<{ id: number; fileIdx: number; infoHash: string; url: string }> {
    return this.serialize(async () => {
      const normalized = normalizeSource(source);
      // Resolve metadata without downloading every episode of a season pack.
      const meta = await this.metadata(normalized);
      onMetadata?.(meta.details.info_hash);
      const files = (meta.details.files ?? []).map((file, id) => ({ ...file, id }));
      const selected = fileIdx !== undefined && fileIdx >= 0 ? fileIdx : pickTorrentFile(files, season, episode);
      if (!Number.isInteger(selected) || !files.some(file => file.id === selected)) {
        throw new Error('The selected file is not present in this torrent.');
      }
      const existing = (await this.listTorrents()).find(t => t.info_hash === meta.details.info_hash);
      let id: number;
      if (existing) {
        id = existing.id;
        const details = await this.request<TorrentDetails>(`/torrents/${id}`);
        const included = (details.files ?? []).flatMap((file, index) => file.included ? [index] : []);
        // Preserve files already being downloaded when another episode is selected.
        if (!included.includes(selected)) {
          await this.request(`/torrents/${id}/update_only_files`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ only_files: [...new Set([...included, selected])] }),
          });
        }
        const stats = await this.getStats(id);
        if (stats.state === 'paused' || stats.state === 'error') {
          await this.request(`/torrents/${id}/start`, { method: 'POST' });
        }
      } else {
        const added = await this.request<AddResponse>(`/torrents?is_url=true&overwrite=true&only_files=${selected}&sub_folder=${encodeURIComponent(meta.details.info_hash)}`, {
          method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: normalized,
        }, 120000);
        if (added.id == null) throw new Error('The torrent could not be added.');
        id = added.id;
      }
      const base = await this.start();
      return { id, fileIdx: selected, infoHash: meta.details.info_hash, url: `${base}/torrents/${id}/stream/${selected}` };
    });
  }

  async getStreamingURL(source: string, fileIdx = -1): Promise<string> {
    return (await this.prepareTorrent(source, fileIdx)).url;
  }

  pause(id: number): Promise<void> {
    return this.serialize(async () => { await this.request(`/torrents/${id}/pause`, { method: 'POST' }); });
  }

  resume(id: number): Promise<void> {
    return this.serialize(async () => { await this.request(`/torrents/${id}/start`, { method: 'POST' }); });
  }

  remove(id: number): Promise<void> {
    return this.serialize(async () => { await this.request(`/torrents/${id}/forget`, { method: 'POST' }); });
  }

  deleteFiles(id: number): Promise<void> {
    return this.serialize(async () => { await this.request(`/torrents/${id}/delete`, { method: 'POST' }); });
  }
}

export const rqbitClient = new RqbitClient();
