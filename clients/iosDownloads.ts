import { requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';

type NativeDownloads = {
  addListener(event: 'onPreparationExpired', listener: (event: { id: string }) => void): { remove(): void };
  addListener(event: 'onDownloadsChanged', listener: () => void): { remove(): void };
  list(): Promise<string>;
  startDirect(payload: string): Promise<void>;
  registerTorrent(payload: string): Promise<void>;
  forgetTorrent(hash: string): Promise<void>;
  beginPreparation(id: string, title: string): Promise<void>;
  endPreparation(id: string): Promise<void>;
  action(id: string, action: 'pause' | 'resume' | 'cancel'): Promise<void>;
  authorizeNotifications(): Promise<boolean>;
};

export type NativeDownloadProgress = {
  id: string;
  state: 'downloading' | 'paused' | 'completed' | 'error' | 'cancelled';
  bytes: number;
  total: number;
  speed: number;
  detail: string;
};

export const iosDownloads = Platform.OS === 'ios'
  ? requireOptionalNativeModule<NativeDownloads>('StrmifyDownloads') : null;

const progress = new Map<string, NativeDownloadProgress>();
const listeners = new Set<() => void>();
let notificationRequest: Promise<unknown> | undefined;
let refreshing: Promise<void> | undefined;

export function authorizeDownloadControls(): void {
  if (iosDownloads && !notificationRequest) {
    // A denied notification permission never prevents the download itself.
    notificationRequest = iosDownloads.authorizeNotifications().catch(() => {});
  }
}

export function nativeDownloadProgress(id: string): NativeDownloadProgress | undefined {
  return progress.get(id);
}

export function subscribeNativeDownloads(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function refreshNativeDownloads(): Promise<void> {
  const native = iosDownloads;
  if (!native) return Promise.resolve();
  if (refreshing) return refreshing;
  refreshing = Promise.resolve().then(async () => {
    const payload = await native.list();
    const rows: unknown = JSON.parse(payload);
    if (!Array.isArray(rows)) throw new Error('Unable to read native download progress.');
    progress.clear();
    for (const row of rows) {
      if (row && typeof row.id === 'string' && typeof row.state === 'string' &&
        Number.isFinite(row.bytes) && Number.isFinite(row.total) && Number.isFinite(row.speed)) {
        progress.set(row.id, row as NativeDownloadProgress);
      }
    }
    listeners.forEach(listener => listener());
  }).finally(() => { refreshing = undefined; });
  return refreshing;
}

export function observeNativeDownloads(): () => void {
  if (!iosDownloads) return () => {};
  const update = () => { void refreshNativeDownloads().catch(() => {}); };
  const active = () => {
    if (AppState.currentState === 'active') update();
  };
  const changed = iosDownloads.addListener('onDownloadsChanged', update);
  active();
  const subscription = AppState.addEventListener('change', active);
  return () => { subscription.remove(); changed.remove(); };
}
