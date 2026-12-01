import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { rqbitClient } from '@/clients/rqbit';

function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const unit = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4);
  return `${(value / 1024 ** unit).toFixed(unit ? 1 : 0)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]}`;
}

// The loading overlay owns polling, so it stops once playback starts.
export function useTorrentPreparationStats(infoHash?: string): string | undefined {
  const [snapshot, setSnapshot] = useState<{ hash: string; text: string }>();
  useEffect(() => {
    if (!infoHash) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let id: number | undefined;
    const poll = async () => {
      if (disposed) return;
      if (AppState.currentState === 'active') {
        controller = new AbortController();
        try {
          if (id === undefined) {
            const torrents = await rqbitClient.listTorrents(controller.signal);
            id = torrents.find(torrent => torrent.info_hash.toLowerCase() === infoHash.toLowerCase())?.id;
          }
          let text = 'Finding peers and fetching torrent metadata…';
          if (id !== undefined) {
            const stats = await rqbitClient.getStats(id, controller.signal);
            const percent = stats.total_bytes > 0
              ? ` (${Math.min(100, Math.max(0, stats.progress_bytes / stats.total_bytes * 100)).toFixed(1)}%)` : '';
            const state = stats.state === 'initializing' ? 'Checking downloaded files' :
              stats.state === 'error' ? 'Torrent error — try another stream' :
              stats.state === 'paused' ? 'Torrent paused' :
              stats.total_bytes === 0 ? 'Streaming on demand' :
              stats.finished ? 'Download complete • Opening video' : 'Buffering torrent';
            text = stats.total_bytes === 0
              ? `${state}\n${bytes((stats.file_progress ?? []).reduce((sum, value) => sum + value, 0))} cached`
              : `${state}\n${bytes(stats.progress_bytes)} / ${bytes(stats.total_bytes)}${percent}`;
            if (stats.live) {
              text += `\nDownload ${bytes(stats.live.download_speed.mbps * 1024 ** 2)}/s • Upload ${bytes(stats.live.upload_speed.mbps * 1024 ** 2)}/s`;
            }
          }
          if (!disposed) setSnapshot({ hash: infoHash, text });
        } catch {
          if (!disposed) setSnapshot({ hash: infoHash, text: 'Torrent stats unavailable • Retrying…' });
        }
      }
      if (!disposed) timer = setTimeout(() => void poll(), 1000);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [infoHash]);
  return infoHash && snapshot?.hash === infoHash ? snapshot.text : undefined;
}
