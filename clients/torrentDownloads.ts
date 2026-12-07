import { AppState } from 'react-native';
import { rqbitClient, torrentInfoHash } from '@/clients/rqbit';
import { getDownloadMetadata, saveDownloadMetadata, type DownloadMetadata } from '@/utils/DownloadMetadata';
import { authorizeDownloadControls, iosDownloads } from '@/clients/iosDownloads';
import { StorageKeys, storageService } from '@/utils/StorageService';

type Input = Omit<DownloadMetadata, 'infoHash' | 'fileIdx' | 'length'> & { source: string; fileIdx?: number };
export type PendingTorrentDownload = Input & {
  id: number;
  state: 'queued' | 'resolving' | 'configuring' | 'error';
};

class TorrentDownloads {
  private listeners = new Set<() => void>();
  private running = false;
  private current?: { id: number; controller: AbortController };

  list(): PendingTorrentDownload[] {
    const stored = storageService.getItem(StorageKeys.PENDING_TORRENT_DOWNLOADS_KEY);
    const records: unknown = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(records)) throw new Error('Unable to read pending downloads.');
    return records.filter((item): item is PendingTorrentDownload => !!item && typeof item === 'object' &&
      Number.isSafeInteger(item.id) && typeof item.source === 'string' && typeof item.title === 'string' &&
      (item.type === 'movie' || item.type === 'series'));
  }

  private save(records: PendingTorrentDownload[]): void {
    storageService.setItem(StorageKeys.PENDING_TORRENT_DOWNLOADS_KEY, JSON.stringify(records));
    this.listeners.forEach(listener => listener());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  enqueue(input: Input): void {
    authorizeDownloadControls();
    const records = this.list();
    const key = torrentInfoHash(input.source) ?? input.source;
    const existing = records.find(item => (torrentInfoHash(item.source) ?? item.source) === key &&
      item.fileIdx === input.fileIdx && item.season === input.season && item.episode === input.episode);
    if (existing) { this.retry(existing.id); return; }
    const id = Math.max(Date.now(), ...records.map(item => item.id + 1));
    this.save([...records, { ...input, id, state: 'queued' }]);
    void this.process();
  }

  retry(id: number): void {
    this.save(this.list().map(item => item.id === id && item.state === 'error' ? { ...item, state: 'queued' } : item));
    void this.process();
  }

  cancel(id: number): void {
    // Once rqbit starts changing file selections, finish the handoff atomically.
    if (this.list().some(item => item.id === id && item.state === 'configuring')) return;
    this.save(this.list().filter(item => item.id !== id));
    if (this.current?.id === id) this.current.controller.abort();
  }

  start(): () => void {
    if (iosDownloads) {
      void (async () => {
        for (const record of getDownloadMetadata()) await rqbitClient.registerBackgroundDownload(record);
      })().catch(() => {});
    }
    this.save(this.list().map(item => item.state === 'error' ? item : { ...item, state: 'queued' }));
    void this.process();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void this.process();
    });
    return () => subscription.remove();
  }

  private async process(): Promise<void> {
    if (this.running || AppState.currentState !== 'active') return;
    this.running = true;
    try {
      while (AppState.currentState === 'active' || iosDownloads) {
        const item = this.list().find(record => record.state === 'queued');
        if (!item) break;
        this.save(this.list().map(record => record.id === item.id ? { ...record, state: 'resolving' } : record));
        const controller = new AbortController();
        const expiration = iosDownloads?.addListener('onPreparationExpired', event => {
          if (event.id === `pending:${item.id}`) controller.abort();
        });
        this.current = { id: item.id, controller };
        try {
          await iosDownloads?.beginPreparation(`pending:${item.id}`, item.title);
          const number = (value?: string) => value && Number.isInteger(Number(value)) ? Number(value) : undefined;
          const prepared = await rqbitClient.prepareTorrent(item.source, item.fileIdx, number(item.season), number(item.episode), undefined, false, () => {
            if (controller.signal.aborted) throw new Error('Background download preparation stopped');
            if (!this.list().some(record => record.id === item.id)) throw new Error('Download cancelled');
            this.save(this.list().map(record => record.id === item.id ? { ...record, state: 'configuring' } : record));
          }, controller.signal);
          saveDownloadMetadata({
            title: item.title, poster: item.poster, type: item.type, imdbid: item.imdbid,
            tmdbid: item.tmdbid, season: item.season, episode: item.episode,
            infoHash: prepared.infoHash, fileIdx: prepared.fileIdx, length: prepared.fileLength,
          });
          await rqbitClient.registerBackgroundDownload({
            title: item.title, poster: item.poster, type: item.type, infoHash: prepared.infoHash,
            fileIdx: prepared.fileIdx, length: prepared.fileLength,
          }, true);
          this.save(this.list().filter(record => record.id !== item.id));
        } catch {
          this.save(this.list().map(record => record.id === item.id ? { ...record, state: 'error' } : record));
        } finally {
          expiration?.remove();
          await iosDownloads?.endPreparation(`pending:${item.id}`).catch(() => {});
          this.current = undefined;
        }
      }
    } finally { this.running = false; }
  }
}

export const torrentDownloads = new TorrentDownloads();
