import { StorageKeys, storageService } from '@/utils/StorageService';

interface MediaIdentity {
  imdbid?: unknown;
  tmdbid?: unknown;
  type?: unknown;
  season?: unknown;
  episode?: unknown;
}

function text(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' || typeof first === 'number' ? String(first).trim() : '';
}

function episodeNumber(value: unknown): string {
  const raw = text(value);
  return raw && /^\d+$/.test(raw) ? String(Number(raw)) : raw;
}

export function samePlaybackMedia(left: MediaIdentity, right: MediaIdentity): boolean {
  const type = text(left.type);
  if (!type || type !== text(right.type)) return false;
  const imdbid = text(left.imdbid);
  const tmdbid = text(left.tmdbid);
  const sameTitle = (imdbid && imdbid === text(right.imdbid)) || (tmdbid && tmdbid === text(right.tmdbid));
  if (!sameTitle) return false;
  // Movie routes historically used both omitted and zero season/episode values.
  return type !== 'series' || (
    episodeNumber(left.season) === episodeNumber(right.season) &&
    episodeNumber(left.episode) === episodeNumber(right.episode)
  );
}

export function getPlaybackResume(identity: MediaIdentity): {
  positionSeconds: number;
  playbackSettings?: Record<string, unknown>;
} | undefined {
  try {
    const stored = storageService.getItem(StorageKeys.WATCH_HISTORY_KEY);
    const history: unknown = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(history)) return undefined;
    const matches = history.filter((item): item is Record<string, unknown> =>
      !!item && typeof item === 'object' && samePlaybackMedia(item, identity));
    matches.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
    for (const item of matches) {
      const settings = item.playbackSettings && typeof item.playbackSettings === 'object'
        ? item.playbackSettings as Record<string, unknown> : undefined;
      const position = Number(settings?.positionSeconds ?? item.positionSeconds);
      if (Number.isFinite(position) && position > 0) {
        return { positionSeconds: position, playbackSettings: settings };
      }
    }
  } catch {
    // Malformed history must not prevent playback or expose stored stream URLs.
  }
  return undefined;
}
