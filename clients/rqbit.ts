import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { StorageKeys, storageService } from '@/utils/StorageService';
import { getDownloadMetadata, type DownloadMetadata } from '@/utils/DownloadMetadata';
import { authorizeDownloadControls, iosDownloads } from '@/clients/iosDownloads';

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
  initializing_paused?: boolean;
  progress_bytes: number;
  uploaded_bytes?: number;
  total_bytes: number;
  finished: boolean;
  file_progress?: number[];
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
  prepareDownloads?(temporaryHashes: string[]): Promise<string>;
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
  restart(): Promise<void> {
    return this.serialize(async () => {
      const native = requireOptionalNativeModule<NativeRqbit>('StrmifyRqbit');
      if (!native) throw new Error('Torrent support requires a native Strmify build.');
      const previous = this.starting;
      // New requests wait for the replacement engine rather than using its old URL.
      this.starting = (async () => {
        await previous?.catch(() => {});
        await native.stop();
        if (Platform.OS === 'ios' && native.prepareDownloads) {
          this.downloadDirectory = await native.prepareDownloads(this.temporaryHashes());
        }
        return native.start();
      })().catch(() => {
        this.starting = null;
        throw new Error('Unable to restart the torrent engine. Try restarting Strmify.');
      });
      await this.starting;
      // Reconnect native download controls to the engine's new local address.
      const torrents = new Set((await this.listTorrents()).map(item => item.info_hash));
      for (const record of getDownloadMetadata()) {
        if (torrents.has(record.infoHash)) await this.registerBackgroundDownload(record);
      }
    });
  }

  async registerBackgroundDownload(record: DownloadMetadata, started = false): Promise<void> {
    if (!iosDownloads) return;
    const base = await this.start();
    const details = await this.request<TorrentDetails>(`/torrents/${record.infoHash}`);
    const length = record.length ?? details.files?.[record.fileIdx]?.length;
    await iosDownloads.registerTorrent(JSON.stringify({
      id: `torrent:${record.infoHash}:${record.fileIdx}`, title: record.title,
      poster: record.poster, displayName: details.files?.[record.fileIdx]?.name,
      hash: record.infoHash, fileIdx: record.fileIdx, url: base,
      total: length ?? 0, bytes: 0, speed: 0, detail: '', state: started ? 'downloading' : 'paused',
    }));
  }
  private starting: Promise<string> | null = null;
  private mutations: Promise<unknown> = Promise.resolve();
  private playbackUsers = new Map<string, number>();
  private playbackActive = true;
  private downloadDirectory?: string;

  private temporaryHashes(): string[] {
    const stored = storageService.getItem(StorageKeys.TEMPORARY_TORRENTS_KEY);
    if (!stored) return [];
    const hashes: unknown = JSON.parse(stored);
    if (!Array.isArray(hashes) || !hashes.every(hash => typeof hash === 'string' && /^[a-f\d]{40}$/.test(hash))) {
      throw new Error('Cached torrent records are invalid. Please restart Strmify.');
    }
    return hashes;
  }

  private markTemporary(hash: string, temporary: boolean): void {
    const hashes = this.temporaryHashes().filter(value => value !== hash);
    if (temporary) hashes.push(hash);
    storageService.setItem(StorageKeys.TEMPORARY_TORRENTS_KEY, JSON.stringify(hashes));
  }

  private async pauseIdleStreams(): Promise<void> {
    const hashes = this.temporaryHashes().filter(hash => !this.playbackUsers.has(hash));
    if (!hashes.length) return;
    const torrents = await this.listTorrents();
    for (const hash of hashes) {
      if (torrents.some(torrent => torrent.info_hash === hash)) {
        const stats = await this.request<RqbitStats>(`/torrents/${hash}/stats/v1`);
        // Pausing an integrity check leaves it in initializing indefinitely.
        // With no normal files selected, finishing the check cannot queue a download.
        if (stats.state === 'live') await this.request(`/torrents/${hash}/pause`, { method: 'POST' });
      }
    }
  }

  clearPlaybackCache(): Promise<{ cleared: number; skipped: number; failed: number }> {
    return this.serialize(async () => {
      const hashes = this.temporaryHashes();
      const result = { cleared: 0, skipped: 0, failed: 0 };
      if (!hashes.length) return result;
      const savedDownloads = new Set(getDownloadMetadata().map(item => item.infoHash));
      const torrents = await this.listTorrents();
      for (const hash of hashes) {
        // Never infer ownership from filenames or delete outside rqbit's managed files.
        if (this.playbackUsers.has(hash) || savedDownloads.has(hash)) {
          result.skipped++;
          continue;
        }
        if (!torrents.some(torrent => torrent.info_hash === hash)) {
          result.skipped++;
          continue;
        }
        try {
          await this.request(`/torrents/${hash}/delete`, { method: 'POST' });
          this.markTemporary(hash, false);
          result.cleared++;
        } catch {
          // Keep failed entries recorded so the user can retry cleanup safely.
          result.failed++;
        }
      }
      return result;
    });
  }

  setPlaybackActive(active: boolean): Promise<void> {
    this.playbackActive = active;
    return this.serialize(async () => {
      const cached = new Set(this.temporaryHashes());
      for (const hash of this.playbackUsers.keys()) {
        if (!cached.has(hash)) continue;
        const stats = await this.request<RqbitStats>(`/torrents/${hash}/stats/v1`);
        if (this.playbackActive && (stats.state === 'paused' || (stats.state === 'initializing' && stats.initializing_paused))) {
          await this.request(`/torrents/${hash}/start`, { method: 'POST' });
        } else if (!this.playbackActive && stats.state === 'live') {
          await this.request(`/torrents/${hash}/pause`, { method: 'POST' });
        }
      }
    });
  }

  private async waitUntilInitialized(id: number, resumePausedCheck = true): Promise<RqbitStats> {
    const deadline = Date.now() + 120000;
    let resumedCheck = false;
    while (true) {
      const stats = await this.getStats(id);
      if (stats.state === 'error') {
        throw new Error('Unable to check cached torrent data. Check free storage and try another stream.');
      }
      if (stats.state !== 'initializing') return stats;
      // A paused check never transitions to the paused state by itself.
      // /start clears the pause request and restarts the integrity check.
      if (resumePausedCheck && stats.initializing_paused && !resumedCheck) {
        await this.request(`/torrents/${id}/start`, { method: 'POST' });
        resumedCheck = true;
      }
      if (Date.now() >= deadline) throw new Error('Checking cached torrent data timed out. Please retry.');
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }

  private playbackRelease(hash: string): () => Promise<void> {
    this.playbackUsers.set(hash, (this.playbackUsers.get(hash) ?? 0) + 1);
    let released = false;
    return () => this.serialize(async () => {
      if (released) return;
      released = true;
      const remaining = (this.playbackUsers.get(hash) ?? 1) - 1;
      if (remaining > 0) this.playbackUsers.set(hash, remaining);
      else this.playbackUsers.delete(hash);
      await this.pauseIdleStreams();
    });
  }

  private start(): Promise<string> {
    if (!this.starting) {
      const native = requireOptionalNativeModule<NativeRqbit>('StrmifyRqbit');
      if (!native) {
        return Promise.reject(new Error('Torrent support requires a new native Strmify build. It is not available in Expo Go.'));
      }
      this.starting = (async () => {
        if (Platform.OS === 'ios' && native.prepareDownloads) {
          this.downloadDirectory = await native.prepareDownloads(this.temporaryHashes());
        }
        return native.start();
      })().catch(() => {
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

  async listDownloads(signal?: AbortSignal): Promise<RqbitTorrent[]> {
    const torrents = await this.listTorrents(signal);
    const temporary = new Set(this.temporaryHashes());
    return torrents.filter(torrent => !temporary.has(torrent.info_hash));
  }

  getStats(id: number, signal?: AbortSignal): Promise<RqbitStats> {
    return this.request(`/torrents/${id}/stats/v1`, { signal });
  }

  private async metadata(source: string, signal?: AbortSignal): Promise<AddResponse> {
    const hash = torrentInfoHash(source);
    if (hash) {
      const existing = (await this.listTorrents()).find(t => t.info_hash.toLowerCase() === hash);
      if (existing) {
        const details = await this.request<TorrentDetails>(`/torrents/${existing.id}`);
        return { id: existing.id, details };
      }
    }
    return this.request('/torrents?is_url=true&list_only=true', {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: normalizeSource(source), signal,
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

  prepareTorrent(source: string, fileIdx?: number, season?: number | null, episode?: number | null, onMetadata?: (infoHash: string) => void, temporary = false, beforeConfigure?: () => void, signal?: AbortSignal): Promise<{ id: number; fileIdx: number; fileLength: number; playbackFileName?: string; infoHash: string; url: string; release: () => Promise<void> }> {
    return this.serialize(async () => {
      await this.pauseIdleStreams();
      const normalized = normalizeSource(source);
      // Resolve metadata without downloading every episode of a season pack.
      if (signal?.aborted) throw new Error('Download cancelled');
      const meta = await this.metadata(normalized, signal);
      onMetadata?.(meta.details.info_hash);
      const files = (meta.details.files ?? []).map((file, id) => ({ ...file, id }));
      const selected = fileIdx !== undefined && fileIdx >= 0 ? fileIdx : pickTorrentFile(files, season, episode);
      if (!Number.isInteger(selected) || !files.some(file => file.id === selected)) {
        throw new Error('The selected file is not present in this torrent.');
      }
      const existing = (await this.listTorrents()).find(t => t.info_hash === meta.details.info_hash);
      beforeConfigure?.();
      let id: number;
      if (existing) {
        id = existing.id;
        const details = await this.request<TorrentDetails>(`/torrents/${id}`);
        const included = (details.files ?? []).flatMap((file, index) => file.included ? [index] : []);
        const streamOnly = temporary && this.temporaryHashes().includes(meta.details.info_hash);
        await this.waitUntilInitialized(id);
        // Empty selection disables the normal full-file queue; active HTTP streams
        // still request their read-ahead pieces through rqbit's streaming scheduler.
        if (streamOnly || (!temporary && !included.includes(selected))) {
          await this.request(`/torrents/${id}/update_only_files`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ only_files: streamOnly ? [] : [...new Set([...included, selected])] }),
          });
        }
        const stats = await this.getStats(id);
        if ((!streamOnly || this.playbackActive) && (stats.state === 'paused' || stats.state === 'error')) {
          await this.request(`/torrents/${id}/start`, { method: 'POST' });
        } else if (streamOnly && !this.playbackActive && stats.state !== 'paused') {
          await this.request(`/torrents/${id}/pause`, { method: 'POST' });
        }
      } else {
        if (temporary) this.markTemporary(meta.details.info_hash, true);
        // rqbit's HTTP add API does not expose AddTorrentOptions.paused.
        // Clear the initial selection as soon as initialization finishes.
        const location = !temporary && this.downloadDirectory
          ? `output_folder=${encodeURIComponent(`${this.downloadDirectory}/${meta.details.info_hash}`)}`
          : `sub_folder=${encodeURIComponent(meta.details.info_hash)}`;
        const added = await this.request<AddResponse>(`/torrents?is_url=true&overwrite=true&only_files=${selected}&${location}`, {
          method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: normalized,
        }, 120000);
        if (added.id == null) throw new Error('The torrent could not be added.');
        id = added.id;
        if (temporary) {
          await this.waitUntilInitialized(id, false);
          await this.request(`/torrents/${id}/update_only_files`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ only_files: [] }),
          });
          // Updating the selection can itself transition a paused torrent to live.
          const stats = await this.getStats(id);
          if (this.playbackActive && stats.state === 'paused') {
            await this.request(`/torrents/${id}/start`, { method: 'POST' });
          } else if (!this.playbackActive && stats.state !== 'paused') {
            await this.request(`/torrents/${id}/pause`, { method: 'POST' });
          }
        }
      }
      const base = await this.start();
      const playbackFileName = files.length > 1 ? files.find(file => file.id === selected)!.name.split(/[\\/]/).pop() : undefined;
      // Promote only after the selected download has been successfully configured.
      if (!temporary) this.markTemporary(meta.details.info_hash, false);
      const release = temporary ? this.playbackRelease(meta.details.info_hash) : async () => {};
      return { id, fileIdx: selected, fileLength: files.find(file => file.id === selected)!.length, playbackFileName, infoHash: meta.details.info_hash, url: `${base}/torrents/${id}/stream/${selected}`, release };
    });
  }

  async getStreamingURL(source: string, fileIdx = -1): Promise<string> {
    return (await this.prepareTorrent(source, fileIdx)).url;
  }

  pause(id: number): Promise<void> {
    return this.serialize(async () => { await this.request(`/torrents/${id}/pause`, { method: 'POST' }); });
  }

  resume(id: number): Promise<void> {
    return this.serialize(async () => {
      authorizeDownloadControls();
      await this.request(`/torrents/${id}/start`, { method: 'POST' });
      if (iosDownloads) {
        const torrent = (await this.listTorrents()).find(item => item.id === id);
        for (const record of getDownloadMetadata().filter(item => item.infoHash === torrent?.info_hash)) {
          await this.registerBackgroundDownload(record, true);
        }
      }
    });
  }

  remove(id: number): Promise<void> {
    return this.removeDownload(id, 'forget');
  }

  deleteFiles(id: number): Promise<void> {
    return this.removeDownload(id, 'delete');
  }

  private removeDownload(id: number, action: 'forget' | 'delete'): Promise<void> {
    return this.serialize(async () => {
      const torrent = iosDownloads ? (await this.listTorrents()).find(item => item.id === id) : undefined;
      await this.request(`/torrents/${id}/${action}`, { method: 'POST' });
      if (torrent) await iosDownloads?.forgetTorrent(torrent.info_hash);
    });
  }
}

export const rqbitClient = new RqbitClient();
