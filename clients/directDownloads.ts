import * as FileSystem from 'expo-file-system/legacy';
import { AppState, Platform } from 'react-native';
import { StorageKeys, storageService } from '@/utils/StorageService';
import type { DownloadMetadata } from '@/utils/DownloadMetadata';
import { samePlaybackMedia } from '@/utils/PlaybackResume';
import { iosDownloads, authorizeDownloadControls, nativeDownloadProgress, refreshNativeDownloads, subscribeNativeDownloads } from '@/clients/iosDownloads';

export type DirectDownload = Omit<DownloadMetadata, 'infoHash' | 'fileIdx'> & {
  id: number;
  url: string;
  filename: string;
  headers?: Record<string, string>;
  state: 'downloading' | 'paused' | 'completed' | 'error';
  bytes: number;
  total: number;
  speed: number;
  resumeData?: string;
};

export function isDirectDownloadUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) && !/\.(m3u8|mpd|torrent)(?:$|[?#])/i.test(url);
  } catch { return false; }
}

function directRequestHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
  if (headers === undefined) return undefined;
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) {
    throw new Error('This stream has invalid download headers. Choose another stream.');
  }
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) || typeof value !== 'string' || /[\r\n\0]/.test(value)) {
      throw new Error('This stream has invalid download headers. Choose another stream.');
    }
  }
  return headers;
}

type Job = { task: FileSystem.DownloadResumable; pausing: boolean; finished: Promise<void> };

class DirectDownloads {
  private jobs = new Map<number, Job>();
  private observing = false;
  private listeners = new Set<() => void>();

  constructor() {
    subscribeNativeDownloads(() => {
      const records = this.records();
      let changed = false;
      const next = records.flatMap(record => {
        const native = nativeDownloadProgress(`direct:${record.id}`);
        if (!native) return [record];
        if (native.state === 'cancelled') { changed = true; return []; }
        if (record.state === native.state && record.bytes === native.bytes && record.total === native.total && record.speed === native.speed) return [record];
        changed = true;
        return [{ ...record, state: native.state, bytes: native.bytes, total: native.total, speed: native.speed, resumeData: undefined }];
      });
      if (changed) {
        storageService.setItem(StorageKeys.DIRECT_DOWNLOADS_KEY, JSON.stringify(next));
        this.notify();
      }
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private records(): DirectDownload[] {
    const stored = storageService.getItem(StorageKeys.DIRECT_DOWNLOADS_KEY);
    if (!stored) return [];
    const records: unknown = JSON.parse(stored);
    if (!Array.isArray(records)) throw new Error('Unable to read saved downloads.');
    return records.filter((item): item is DirectDownload => item && typeof item === 'object' &&
      Number.isSafeInteger(item.id) && item.id < 0 && typeof item.filename === 'string' &&
      /^direct-\d+\.[a-z0-9]+$/i.test(item.filename) && typeof item.url === 'string');
  }

  private patch(id: number, update: Partial<DirectDownload>): void {
    storageService.setItem(StorageKeys.DIRECT_DOWNLOADS_KEY, JSON.stringify(this.records().map(item => item.id === id ? { ...item, ...update } : item)));
    this.notify();
  }

  list(): DirectDownload[] {
    return this.records().map(item => item.state === 'downloading' && !this.jobs.has(item.id) && !nativeDownloadProgress(`direct:${item.id}`)
      ? { ...item, state: 'paused', speed: 0 } : item);
  }

  private uri(record: DirectDownload): string {
    if (!FileSystem.documentDirectory) throw new Error('Download storage is unavailable in this build.');
    return `${FileSystem.documentDirectory}downloads/${record.filename}`;
  }

  async start(input: Omit<DirectDownload, 'id' | 'filename' | 'state' | 'bytes' | 'total' | 'speed' | 'resumeData'>): Promise<void> {
    if (!isDirectDownloadUrl(input.url)) throw new Error('Only direct video files can be downloaded. HLS/DASH playlists and embedded pages are not supported.');
    const url = new URL(input.url).href;
    const headers = directRequestHeaders(input.headers);
    const existing = this.list().find(item => (item.url === url || item.url === input.url) && samePlaybackMedia(item, input));
    if (existing) {
      if (existing.state !== 'completed') await this.resume(existing.id);
      return;
    }
    const records = this.records();
    const id = -Math.max(Date.now(), ...records.map(item => -item.id + 1));
    const extension = new URL(input.url).pathname.match(/\.(mp4|mkv|webm|avi|mov|m4v|ts|mpeg|mpg)$/i)?.[1]?.toLowerCase() || 'mp4';
    const record: DirectDownload = { ...input, url, headers, id, filename: `direct-${-id}.${extension}`, state: 'paused', bytes: 0, total: 0, speed: 0 };
    this.uri(record);
    storageService.setItem(StorageKeys.DIRECT_DOWNLOADS_KEY, JSON.stringify([...records, record]));
    this.notify();
    await this.resume(id);
  }

  async resume(id: number): Promise<void> {
    if (iosDownloads) {
      const record = this.records().find(item => item.id === id);
      if (!record || record.state === 'completed') return;
      authorizeDownloadControls();
      await iosDownloads.startDirect(JSON.stringify({ ...record, url: new URL(record.url).href,
        headers: directRequestHeaders(record.headers), id: `direct:${id}`, detail: '' }));
      await refreshNativeDownloads();
      return;
    }
    if (this.jobs.has(id)) return;
    if (this.jobs.size >= 3) throw new Error('Pause a direct download before starting another. Up to three can run at once.');
    const record = this.records().find(item => item.id === id);
    if (!record || record.state === 'completed') return;
    if (!this.observing) {
      this.observing = true;
      // The application-wide downloader outlives Library screen mounts.
      AppState.addEventListener('change', state => {
        // iOS background URL sessions keep transferring while JavaScript is suspended.
        // Android still needs a native foreground download service before it can do so.
        if (Platform.OS !== 'ios' && state !== 'active') {
          for (const jobId of this.jobs.keys()) void this.pause(jobId).catch(() => {});
        }
      });
    }
    const uri = this.uri(record);
    await FileSystem.makeDirectoryAsync(uri.slice(0, uri.lastIndexOf('/')), { intermediates: true });
    if (this.jobs.has(id)) return;
    if (this.jobs.size >= 3) throw new Error('Pause a direct download before starting another. Up to three can run at once.');
    let lastTime = Date.now();
    let lastBytes = record.resumeData ? record.bytes : 0;
    const job: Job = { task: undefined!, pausing: false, finished: Promise.resolve() };
    job.task = FileSystem.createDownloadResumable(record.url, uri, {
      headers: record.headers, sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
    }, progress => {
      if (job.pausing || this.jobs.get(id) !== job) return;
      const now = Date.now();
      if (now - lastTime < 1000) return;
      const bytes = progress.totalBytesWritten;
      this.patch(id, { bytes, total: Math.max(0, progress.totalBytesExpectedToWrite), speed: Math.max(0, (bytes - lastBytes) * 1000 / (now - lastTime)) });
      lastTime = now;
      lastBytes = bytes;
    }, record.resumeData);
    this.jobs.set(id, job);
    this.patch(id, { state: 'downloading', speed: 0, ...(!record.resumeData ? { bytes: 0, total: 0 } : {}) });
    job.finished = (async () => {
      try {
        const result = record.resumeData ? await job.task.resumeAsync() : await job.task.downloadAsync();
        if (job.pausing || !result) return;
        const contentType = result.mimeType || Object.entries(result.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1] || '';
        if (result.status < 200 || result.status >= 300 || /text\/html|mpegurl|dash\+xml|application\/json/i.test(contentType)) {
          throw new Error('Not a downloadable video file');
        }
        const info = await FileSystem.getInfoAsync(uri);
        if (!info.exists || info.isDirectory || info.size <= 0) throw new Error('Downloaded file is empty');
        this.patch(id, { state: 'completed', bytes: info.size, total: info.size, speed: 0, resumeData: undefined });
      } catch {
        if (!job.pausing) this.patch(id, { state: 'error', speed: 0, resumeData: undefined });
      } finally {
        if (!job.pausing) {
          await job.task.cancelAsync().catch(() => {});
          if (this.jobs.get(id) === job) this.jobs.delete(id);
        }
      }
    })();
  }

  async pause(id: number): Promise<void> {
    if (iosDownloads && nativeDownloadProgress(`direct:${id}`)) {
      await iosDownloads.action(`direct:${id}`, 'pause');
      await refreshNativeDownloads();
      return;
    }
    const job = this.jobs.get(id);
    if (!job || job.pausing) return;
    job.pausing = true;
    try {
      const paused = await job.task.pauseAsync();
      this.patch(id, { state: 'paused', speed: 0, resumeData: paused.resumeData });
    } catch {
      await job.task.cancelAsync().catch(() => {});
      this.patch(id, { state: 'error', speed: 0, resumeData: undefined });
    } finally {
      await job.finished;
      if (this.jobs.get(id) === job) this.jobs.delete(id);
    }
  }

  async playbackUri(id: number): Promise<string> {
    const record = this.records().find(item => item.id === id);
    if (!record) throw new Error('This download is no longer available.');
    // Partial direct files are not guaranteed to contain playable/seekable data.
    if (record.state !== 'completed') throw new Error('Wait for this download to finish before playing it.');
    const uri = this.uri(record);
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) {
      this.patch(id, { state: 'error' });
      throw new Error('The downloaded file is missing. Please download it again.');
    }
    return uri;
  }

  async remove(id: number): Promise<void> {
    if (iosDownloads && nativeDownloadProgress(`direct:${id}`)) {
      await iosDownloads.action(`direct:${id}`, 'cancel');
      await refreshNativeDownloads();
      return;
    }
    const job = this.jobs.get(id);
    if (job?.pausing) throw new Error('Please wait for the download to pause.');
    await this.pause(id);
    const record = this.records().find(item => item.id === id);
    if (!record) return;
    await FileSystem.deleteAsync(this.uri(record), { idempotent: true });
    storageService.setItem(StorageKeys.DIRECT_DOWNLOADS_KEY, JSON.stringify(this.records().filter(item => item.id !== id)));
    this.notify();
  }
}

export const directDownloads = new DirectDownloads();
