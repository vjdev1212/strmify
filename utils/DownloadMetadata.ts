import { StorageKeys, storageService } from '@/utils/StorageService';

export interface DownloadMetadata {
  infoHash: string;
  fileIdx: number;
  length?: number;
  title: string;
  poster?: string;
  type: 'movie' | 'series';
  imdbid?: string;
  tmdbid?: string;
  season?: string;
  episode?: string;
}

export function getDownloadMetadata(): DownloadMetadata[] {
  const stored = storageService.getItem(StorageKeys.DOWNLOAD_METADATA_KEY);
  if (!stored) return [];
  const records: unknown = JSON.parse(stored);
  if (!Array.isArray(records)) throw new Error('Invalid download metadata.');
  return records.filter((item): item is DownloadMetadata =>
    !!item && typeof item === 'object' &&
    typeof item.infoHash === 'string' && Number.isInteger(item.fileIdx) && item.fileIdx >= 0 &&
    typeof item.title === 'string' && (item.type === 'movie' || item.type === 'series'));
}

export function saveDownloadMetadata(item: DownloadMetadata): void {
  const records = getDownloadMetadata().filter(record => record.infoHash !== item.infoHash || record.fileIdx !== item.fileIdx);
  storageService.setItem(StorageKeys.DOWNLOAD_METADATA_KEY, JSON.stringify([...records, item]));
}

export function removeDownloadMetadata(infoHash: string): void {
  storageService.setItem(StorageKeys.DOWNLOAD_METADATA_KEY, JSON.stringify(getDownloadMetadata().filter(item => item.infoHash !== infoHash)));
}
