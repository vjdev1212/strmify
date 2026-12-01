import { useEffect, useState } from 'react';
import { AppState, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { rqbitClient } from '@/clients/rqbit';
import { styles } from './styles';

function bytes(value: number): string {
    if (!Number.isFinite(value) || value <= 0) return '0 B';
    const unit = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4);
    return `${(value / 1024 ** unit).toFixed(unit ? 1 : 0)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]}`;
}

export default function TorrentPlaybackStats({ infoHash }: { infoHash: string }) {
    const [snapshot, setSnapshot] = useState<{ hash: string; text: string; speeds?: string; cached?: string; uploaded?: string }>();

    useEffect(() => {
        let disposed = false;
        let pending = false;
        let id: number | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let controller: AbortController | undefined;
        const poll = async () => {
            if (disposed || pending || AppState.currentState !== 'active') return;
            pending = true;
            controller = new AbortController();
            const signal = controller.signal;
            try {
                if (id === undefined) {
                    const torrents = await rqbitClient.listTorrents(signal);
                    id = torrents.find(item => item.info_hash.toLowerCase() === infoHash.toLowerCase())?.id;
                }
                if (id !== undefined) {
                    const stats = await rqbitClient.getStats(id, signal);
                    const cached = (stats.file_progress ?? []).reduce((sum, value) => sum + value, 0);
                    const down = bytes((stats.live?.download_speed.mbps ?? 0) * 1024 ** 2);
                    const up = bytes((stats.live?.upload_speed.mbps ?? 0) * 1024 ** 2);
                    if (!disposed && !signal.aborted) setSnapshot({ hash: infoHash,
                        speeds: `↓ ${down}/s · ↑ ${up}/s`,
                        cached: bytes(cached), uploaded: bytes(stats.uploaded_bytes ?? 0),
                        text: `↓ ${down}/s · ↑ ${up}/s\nCached ${bytes(cached)} · Uploaded ${bytes(stats.uploaded_bytes ?? 0)}` });
                }
            } catch {
                id = undefined;
                if (!disposed && !signal.aborted) setSnapshot({ hash: infoHash, text: 'Torrent stats unavailable' });
            } finally {
                pending = false;
                if (!disposed && AppState.currentState === 'active') timer = setTimeout(() => void poll(), 2000);
            }
        };
        const subscription = AppState.addEventListener('change', state => {
            clearTimeout(timer);
            if (state === 'active') void poll();
            else controller?.abort();
        });
        void poll();
        return () => {
            disposed = true;
            clearTimeout(timer);
            controller?.abort();
            subscription.remove();
        };
    }, [infoHash]);

    const current = snapshot?.hash === infoHash ? snapshot : undefined;
    return <Text pointerEvents="none" style={styles.torrentPlaybackStats} accessibilityLabel={current?.text ?? 'Loading torrent stats'}>
        {current?.speeds ? <>
            {current.speeds}{'\n'}
            <Ionicons name="server-outline" size={12} color="#ffffff" /> {current.cached}
            {' · '}<Ionicons name="cloud-upload-outline" size={12} color="#ffffff" /> {current.uploaded}
        </> : current?.text ?? 'Loading torrent stats…'}
    </Text>;
}
