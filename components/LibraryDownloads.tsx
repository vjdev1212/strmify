import React, { useCallback, useRef, useState } from 'react';
import { AppState, FlatList, Image, Pressable, View } from 'react-native';
import { useFocusEffect, router } from 'expo-router';
import { MenuView } from '@expo/ui/community/menu';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, PosterArtwork, Text } from '@vjdev1212/media-ui-kit';
import { rqbitClient, type RqbitTorrent, type RqbitStats } from '@/clients/rqbit';
import { useTheme } from '@/context/ThemeContext';
import { showAlert } from '@/utils/platform';
import { getDownloadMetadata, removeDownloadMetadata, type DownloadMetadata } from '@/utils/DownloadMetadata';
import { getPlaybackResume } from '@/utils/PlaybackResume';

type Download = RqbitTorrent & { stats?: RqbitStats; metadata?: DownloadMetadata };

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const unit = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4);
  return `${(value / 1024 ** unit).toFixed(unit ? 1 : 0)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]}`;
}

export default function LibraryDownloads({ header }: { header: React.ReactElement }) {
  const { colors, colorScheme } = useTheme();
  const [items, setItems] = useState<Download[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<number>();
  const refreshRef = useRef<() => void>(() => {});
  const active = useRef(false);
  const mutation = useRef(false);

  useFocusEffect(useCallback(() => {
    active.current = true;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let pending = false;
    const refresh = async () => {
      if (disposed || pending || mutation.current || AppState.currentState !== 'active') return;
      pending = true;
      clearTimeout(timer);
      controller = new AbortController();
      const signal = controller.signal;
      try {
        const torrents = await rqbitClient.listDownloads(signal);
        const metadata = getDownloadMetadata();
        const next: Download[] = [];
        for (let start = 0; start < torrents.length; start += 4) {
          if (signal.aborted) return;
          const batch = torrents.slice(start, start + 4);
          const stats = await Promise.allSettled(batch.map(item => rqbitClient.getStats(item.id, signal)));
          batch.forEach((item, index) => {
            const result = stats[index];
            const records = metadata.filter(record => record.infoHash === item.info_hash);
            if (records.length) records.forEach(record => next.push({ ...item, metadata: record, stats: result.status === 'fulfilled' ? result.value : undefined }));
            else next.push({ ...item, stats: result.status === 'fulfilled' ? result.value : undefined });
          });
        }
        if (!disposed) {
          setItems(next);
          setError(next.some(item => !item.stats) ? 'Some download progress is unavailable. Pull to retry.' : '');
        }
      } catch {
        if (!disposed) setError('Unable to load downloads. Pull to retry.');
      } finally {
        pending = false;
        if (!disposed) {
          setLoading(false);
          setRefreshing(false);
          timer = setTimeout(() => void refresh(), 3000);
        }
      }
    };
    refreshRef.current = () => void refresh();
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => {
      disposed = true;
      active.current = false;
      controller?.abort();
      clearTimeout(timer);
      subscription.remove();
    };
  }, []));

  const action = async (item: Download, selected: string) => {
    if (mutation.current) return;
    mutation.current = true;
    setBusy(item.id);
    try {
      if (selected === 'play') {
        const files = await rqbitClient.getTorrentFiles(item.info_hash);
        const file = item.metadata ? files.find(file => file.id === item.metadata!.fileIdx) : files.filter(file => file.included && /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|mpg|mpeg|wmv)$/i.test(file.name))
          .sort((a, b) => b.length - a.length)[0];
        if (!file) throw new Error('No video');
        const resume = item.metadata ? getPlaybackResume(item.metadata) : undefined;
        if (active.current) router.push({ pathname: '/stream/player', params: {
          streamInfoHash: item.info_hash, streamFileIdx: String(file.id),
          title: item.metadata?.title || file.name,
          imdbid: item.metadata?.imdbid || `download:${item.info_hash}`,
          tmdbid: item.metadata?.tmdbid, type: item.metadata?.type || 'movie',
          season: item.metadata?.season, episode: item.metadata?.episode, artwork: item.metadata?.poster,
          ...(resume ? {
            positionSeconds: String(resume.positionSeconds),
            playbackSettings: JSON.stringify({ ...resume.playbackSettings, positionSeconds: resume.positionSeconds }),
          } : {}),
        } });
      } else if (selected === 'pause') await rqbitClient.pause(item.id);
      else if (selected === 'resume') await rqbitClient.resume(item.id);
      else if (selected === 'delete') {
        await rqbitClient.deleteFiles(item.id);
        removeDownloadMetadata(item.info_hash);
      }
    } catch {
      if (active.current) showAlert('Downloads', 'Unable to complete this action. Please retry.');
    } finally {
      mutation.current = false;
      if (active.current) {
        setBusy(undefined);
        refreshRef.current();
      }
    }
  };

  return <FlatList
    data={items}
    keyExtractor={item => `${item.info_hash}:${item.metadata?.fileIdx ?? 'torrent'}`}
    contentInsetAdjustmentBehavior="automatic"
    contentContainerStyle={{ paddingBottom: 100 }}
    ListHeaderComponent={<>{header}{error ? <Text style={{ color: colors.danger, padding: 16 }}>{error}</Text> : null}</>}
    refreshing={refreshing}
    onRefresh={() => { setRefreshing(true); refreshRef.current(); }}
    ListEmptyComponent={<View style={{ padding: 32, alignItems: 'center', gap: 12 }}>
      {loading ? <ActivityIndicator /> : <><Ionicons name="download-outline" size={40} color={colors.textMuted} /><Text style={{ color: colors.textMuted }}>{error ? 'Downloads unavailable' : 'No downloads yet'}</Text></>}
    </View>}
    renderItem={({ item }) => {
      const fileProgress = item.metadata ? item.stats?.file_progress?.[item.metadata.fileIdx] : undefined;
      const length = item.metadata?.length;
      const stats = item.stats && fileProgress !== undefined && length !== undefined && length > 0 && item.stats.state !== 'initializing'
        ? { ...item.stats, progress_bytes: fileProgress, total_bytes: length, finished: fileProgress >= length } : item.stats;
      const title = item.metadata?.title || item.name || 'Torrent download';
      const episode = item.metadata?.type === 'series' && item.metadata.episode
        ? `Season ${item.metadata.season ?? '1'} · Episode ${item.metadata.episode}` : undefined;
      const fraction = stats && Number.isFinite(stats.total_bytes) && stats.total_bytes > 0 && Number.isFinite(stats.progress_bytes)
        ? Math.max(0, Math.min(1, stats.progress_bytes / stats.total_bytes)) : undefined;
      const downloading = stats?.state === 'live' && !stats.finished;
      const progress = stats && stats.total_bytes > 0 ? ` • ${Math.min(100, stats.progress_bytes / stats.total_bytes * 100).toFixed(1)}%` : '';
      const status = stats?.finished ? 'Downloaded' : stats?.state === 'paused' ? 'Paused' : stats?.state === 'error' ? 'Download failed' : stats?.state === 'initializing' ? 'Checking files' : stats ? 'Downloading' : 'Progress unavailable';
      return <View style={{ flexDirection: 'row', alignItems: 'flex-start', padding: 16, gap: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Play ${title}${episode ? `, ${episode}` : ''}`} disabled={busy === item.id} onPress={() => void action(item, 'play')}>
          <View style={{ width: 88, height: 132, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.borderStrong }}>
            {item.metadata?.poster ? <PosterArtwork key={item.metadata.poster} style={{ width: '100%', height: '100%' }} borderRadius={12}>
              {onImageLoad => <Image source={{ uri: item.metadata!.poster }} onLoad={onImageLoad} resizeMode="cover" style={{ width: '100%', height: '100%' }} />}
            </PosterArtwork> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="film-outline" size={32} color={colors.textMuted} /></View>}
            <View style={{ position: 'absolute', bottom: 6, right: 6, borderRadius: 12, backgroundColor: colors.background, padding: 4 }}><Ionicons name="download-outline" size={16} color={colors.primary} /></View>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Play ${title}${episode ? `, ${episode}` : ''}${downloading && fraction !== undefined ? `, downloading ${(fraction * 100).toFixed(1)} percent` : ''}`} disabled={busy === item.id} onPress={() => void action(item, 'play')} style={{ flex: 1, gap: 4, minHeight: 48, paddingTop: 4, justifyContent: 'center' }}>
          <Text numberOfLines={2} style={{ color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '600' }}>{title}</Text>
          {item.metadata && <Text style={{ color: colors.textMuted }}>{item.metadata.type === 'series' ? 'TV Show' : 'Movie'}</Text>}
          {episode && <Text style={{ color: colors.textMuted }}>{episode}</Text>}
          <Text style={{ color: colors.textMuted, fontVariant: ['tabular-nums'] }}>{busy === item.id ? 'Please wait…' : `${status}${progress}`}</Text>
          {downloading && fraction !== undefined && <View
            accessibilityRole="progressbar"
            accessibilityLabel="Download progress"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
            style={{ height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.borderStrong, marginTop: 4 }}
          >
            <View style={{ height: '100%', width: `${fraction * 100}%`, backgroundColor: colors.primary }} />
          </View>}
          {stats && stats.state !== 'initializing' && <Text style={{ color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>
            {formatBytes(stats.progress_bytes)} / {formatBytes(stats.total_bytes)} downloaded
          </Text>}
          {stats?.state === 'live' && stats.live && <Text style={{ color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>
            ↓ {formatBytes(stats.live.download_speed.mbps * 1024 ** 2)}/s · ↑ {formatBytes(stats.live.upload_speed.mbps * 1024 ** 2)}/s
          </Text>}
          {stats?.uploaded_bytes !== undefined && <Text style={{ color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>
            Uploaded: {formatBytes(stats.uploaded_bytes)}
          </Text>}
        </Pressable>
        <MenuView colorScheme={colorScheme} actions={[
          { id: 'play', title: 'Play', image: 'play.fill', attributes: { disabled: busy !== undefined } },
          { id: stats?.state === 'paused' || stats?.state === 'error' ? 'resume' : 'pause', title: stats?.state === 'paused' || stats?.state === 'error' ? 'Resume' : 'Pause', image: stats?.state === 'paused' ? 'play.fill' : 'pause.fill', attributes: { disabled: busy !== undefined } },
          { id: 'delete', title: 'Delete download', image: 'trash', attributes: { destructive: true, disabled: busy !== undefined } },
        ]} onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === 'delete') showAlert('Delete download?', 'This removes the torrent and all its downloaded files, including other episodes in the same torrent, from this device.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void action(item, 'delete') },
          ]);
          else void action(item, nativeEvent.event);
        }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Download actions for ${item.name || 'torrent'}`} style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="ellipsis-horizontal" size={24} color={colors.text} /></Pressable>
        </MenuView>
      </View>;
    }}
  />;
}
