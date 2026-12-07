import { torrentDownloads, type PendingTorrentDownload } from '@/clients/torrentDownloads';
import React, { useCallback, useRef, useState } from 'react';
import { AppState, FlatList, Pressable, View } from 'react-native';
import { useFocusEffect, router } from 'expo-router';
import { MenuView } from '@expo/ui/community/menu';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Text } from '@vjdev1212/media-ui-kit';
import LibraryPoster from '@/components/LibraryPoster';
import { progressBlue } from '@/constants/theme';
import { rqbitClient, type RqbitTorrent, type RqbitStats } from '@/clients/rqbit';
import { useTheme } from '@/context/ThemeContext';
import { showAlert } from '@/utils/platform';
import { getDownloadMetadata, removeDownloadMetadata, type DownloadMetadata } from '@/utils/DownloadMetadata';
import { getPlaybackResume } from '@/utils/PlaybackResume';
import { directDownloads, type DirectDownload } from '@/clients/directDownloads';
import { nativeDownloadProgress } from '@/clients/iosDownloads';

type Download = RqbitTorrent & { stats?: RqbitStats; metadata?: DownloadMetadata; direct?: DirectDownload; pending?: PendingTorrentDownload };

const POSTER_HEIGHT = 132;

function directRows(): Download[] {
  return directDownloads.list().map(record => ({
    id: record.id, info_hash: `direct:${record.id}`, name: record.title, direct: record,
    metadata: { ...record, infoHash: `direct:${record.id}`, fileIdx: 0 },
    stats: {
      state: record.state === 'downloading' ? 'live' : record.state === 'completed' ? 'paused' : record.state,
      finished: record.state === 'completed', progress_bytes: record.bytes, total_bytes: record.total,
      live: record.state === 'downloading' ? { download_speed: { mbps: record.speed / 1024 ** 2 }, upload_speed: { mbps: 0 } } : null,
    },
  }));
}

function pendingRows(): Download[] {
  return torrentDownloads.list().map(record => ({
    id: record.id, info_hash: `pending:${record.id}`, name: record.title, pending: record,
    metadata: { ...record, infoHash: `pending:${record.id}`, fileIdx: record.fileIdx ?? 0 },
  }));
}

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
  const [openingPlayback, setOpeningPlayback] = useState(false);
  const playbackPending = useRef(false);
  const deleting = useRef<number | undefined>(undefined);
  const refreshRef = useRef<() => void>(() => {});
  const active = useRef(false);
  const mutation = useRef(false);

  useFocusEffect(useCallback(() => {
    active.current = true;
    if (!playbackPending.current) setOpeningPlayback(false);
    if (!mutation.current) setBusy(undefined);
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let pending = false;
    const unsubscribe = directDownloads.subscribe(() => {
      if (!disposed) setItems(previous => [...directRows(), ...pendingRows(), ...previous.filter(item => !item.direct && !item.pending)]);
    });
    const unsubscribePending = torrentDownloads.subscribe(() => {
      if (!disposed) {
        setItems(previous => [...pendingRows(), ...previous.filter(item => !item.pending)]);
        refreshRef.current();
      }
    });
    const refresh = async () => {
      if (disposed || pending || mutation.current || AppState.currentState !== 'active') return;
      pending = true;
      clearTimeout(timer);
      controller = new AbortController();
      const signal = controller.signal;
      try {
        // Local files stay visible even if the torrent engine is unavailable.
        const local = [...directRows(), ...pendingRows()];
        if (!disposed) setItems(previous => [...local, ...previous.filter(item => !item.direct && !item.pending)]);
        const torrents = await rqbitClient.listDownloads(signal);
        const metadata = getDownloadMetadata();
        const next: Download[] = [...local];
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
          setItems([...directRows(), ...pendingRows(), ...next.filter(item => !item.direct && !item.pending)]);
          setError(next.some(item => !item.pending && !item.stats) ? 'Some download progress is unavailable. Pull to retry.' : '');
        }
      } catch {
        if (!disposed) setError('Unable to load torrent downloads. Direct-file downloads remain available. Pull to retry.');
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
      unsubscribe();
      unsubscribePending();
    };
  }, []));

  const action = async (item: Download, selected: string) => {
    if (item.pending) {
      if (selected === 'retry') torrentDownloads.retry(item.id);
      if (selected === 'cancel') torrentDownloads.cancel(item.id);
      return;
    }
    const fromBeginning = selected === 'start-over';
    const playing = selected === 'play' || fromBeginning;
    if (playing && item.direct && item.direct.state !== 'completed') return;
    if (playing) {
      if (playbackPending.current || deleting.current === item.id) return;
      playbackPending.current = true;
      setOpeningPlayback(true);
    } else {
      if (mutation.current || (selected === 'delete' && playbackPending.current)) return;
      mutation.current = true;
      if (selected === 'delete') deleting.current = item.id;
      setBusy(item.id);
    }
    try {
      if (playing) {
        if (item.direct) {
          const videoUrl = await directDownloads.playbackUri(item.id);
          const savedResume = getPlaybackResume(item.direct);
          const resume = fromBeginning ? { ...savedResume, positionSeconds: 0 } : savedResume;
          if (active.current) router.push({ pathname: '/stream/player', params: {
            videoUrl, title: item.direct.title,
            imdbid: item.direct.imdbid || `download:direct:${item.id}`,
            tmdbid: item.direct.tmdbid, type: item.direct.type,
            season: item.direct.season, episode: item.direct.episode, artwork: item.direct.poster,
            ...(resume ? { positionSeconds: String(resume.positionSeconds), playbackSettings: JSON.stringify({ ...resume.playbackSettings, positionSeconds: resume.positionSeconds }) } : {}),
          } });
          return;
        }
        // Known file IDs can go straight to the player, even while rqbit is
        // processing pause/resume. Preparation validates and resumes the torrent.
        const files = item.metadata ? [] : await rqbitClient.getTorrentFiles(item.info_hash);
        const file = item.metadata ? { id: item.metadata.fileIdx, name: item.metadata.title } : files.filter(file => /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|mpg|mpeg|wmv)$/i.test(file.name))
          .sort((a, b) => Number(!!b.included) - Number(!!a.included) || b.length - a.length)[0];
        if (!file) throw new Error('No video');
        const savedResume = item.metadata ? getPlaybackResume(item.metadata) : undefined;
        const resume = fromBeginning ? { ...savedResume, positionSeconds: 0 } : savedResume;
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
      } else if (selected === 'pause') {
        if (item.direct) await directDownloads.pause(item.id);
        else await rqbitClient.pause(item.id);
      } else if (selected === 'resume') {
        if (item.direct) await directDownloads.resume(item.id);
        else await rqbitClient.resume(item.id);
      }
      else if (selected === 'delete') {
        if (item.direct) await directDownloads.remove(item.id);
        else {
          await rqbitClient.deleteFiles(item.id);
          removeDownloadMetadata(item.info_hash);
        }
      }
    } catch {
      if (active.current) showAlert('Downloads', playing ? 'Unable to open this video. Refresh Downloads and retry. Unfinished direct downloads require an internet connection.' : `Unable to ${selected} this download. Please retry.`);
    } finally {
      if (playing) playbackPending.current = false;
      else {
        mutation.current = false;
        deleting.current = undefined;
      }
      if (active.current) {
        if (playing) setOpeningPlayback(false);
        else setBusy(undefined);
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
      const canPlay = !item.pending && (!item.direct || item.direct.state === 'completed');
      const playbackDisabled = !canPlay || openingPlayback || deleting.current === item.id;
      const episode = item.metadata?.type === 'series' && item.metadata.episode
        ? `Season ${item.metadata.season ?? '1'} · Episode ${item.metadata.episode}` : undefined;
      const fraction = stats && Number.isFinite(stats.total_bytes) && stats.total_bytes > 0 && Number.isFinite(stats.progress_bytes)
        ? Math.max(0, Math.min(1, stats.progress_bytes / stats.total_bytes)) : undefined;
      const downloading = stats?.state === 'live' && !stats.finished;
      const progress = stats && stats.total_bytes > 0 ? ` • ${Math.min(100, stats.progress_bytes / stats.total_bytes * 100).toFixed(1)}%` : '';
      const status = item.pending ? ({ queued: 'Queued', resolving: 'Fetching torrent metadata?', configuring: 'Starting download?', error: 'Unable to prepare torrent. Retry or choose another stream.' }[item.pending.state]) : stats?.finished ? 'Downloaded' : stats?.state === 'paused' ? 'Paused' : stats?.state === 'error' ? 'Download failed' : stats?.state === 'initializing' ? 'Checking files' : stats ? 'Downloading' : 'Progress unavailable';
      const native = nativeDownloadProgress(item.direct ? `direct:${item.id}` : `torrent:${item.info_hash}:${item.metadata?.fileIdx ?? 0}`);
      return <View style={{ flexDirection: 'row', alignItems: 'flex-start', padding: 16, gap: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Play ${title}, ${item.direct ? "direct download" : "torrent download"}${episode ? `, ${episode}` : ''}`} disabled={playbackDisabled} onPress={() => void action(item, 'play')}>
          <View style={{ width: 88, height: POSTER_HEIGHT, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.borderStrong }}>
            {item.metadata?.poster ? <LibraryPoster uri={item.metadata.poster} /> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="film-outline" size={32} color={colors.textMuted} /></View>}
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Play ${title}, ${item.direct ? "direct download" : "torrent download"}${episode ? `, ${episode}` : ''}${downloading && fraction !== undefined ? `, downloading ${(fraction * 100).toFixed(1)} percent` : ''}`} disabled={playbackDisabled} onPress={() => void action(item, 'play')} style={{ flex: 1, gap: 4, minHeight: 48, paddingTop: 4, justifyContent: 'center' }}>
          <Text numberOfLines={2} style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '600' }}>{title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            {item.metadata && <Text style={{ color: colors.textMuted }}>{item.metadata.type === 'series' ? 'TV Show' : 'Movie'}</Text>}
            <Ionicons name={item.direct ? 'link-outline' : 'magnet-outline'} size={15} color={colors.textMuted}
              accessibilityElementsHidden importantForAccessibility="no" />
          </View>
          {episode && <Text style={{ color: colors.textMuted }}>{episode}</Text>}
          <Text style={{ color: colors.textMuted, fontVariant: ['tabular-nums'] }}>{busy === item.id ? 'Please wait…' : `${status}${progress}`}</Text>
          {!!native?.detail && !['Downloading', 'Paused', 'Download complete'].includes(native.detail) && <Text style={{ color: colors.textMuted }}>{native.detail}</Text>}
          {downloading && fraction !== undefined && <View
            accessibilityRole="progressbar"
            accessibilityLabel="Download progress"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
            style={{ height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.borderStrong, marginTop: 4 }}
          >
            <View style={{ height: '100%', width: `${fraction * 100}%`, backgroundColor: progressBlue }} />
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
        <MenuView colorScheme={colorScheme} actions={item.pending ? [
          ...(item.pending.state === 'error' ? [{ id: 'retry', title: 'Retry', image: 'arrow.clockwise' as const }] : []),
          { id: 'cancel', title: 'Cancel download', image: 'xmark' as const, attributes: { destructive: true, disabled: item.pending.state === 'configuring' } },
        ] : [
          ...(canPlay ? [
            { id: 'play', title: 'Play', image: 'play.fill' as const, attributes: { disabled: playbackDisabled } },
            { id: 'start-over', title: 'Start from Beginning', image: 'backward.end.fill' as const, attributes: { disabled: playbackDisabled } },
          ] : []),
          ...(!item.direct || !stats?.finished ? [{ id: stats?.state === 'paused' || stats?.state === 'error' ? 'resume' : 'pause', title: stats?.state === 'paused' || stats?.state === 'error' ? 'Resume' : 'Pause', image: stats?.state === 'paused' || stats?.state === 'error' ? 'play.fill' as const : 'pause.fill' as const, attributes: { disabled: busy !== undefined } }] : []),
          { id: 'delete', title: 'Delete download', image: 'trash' as const, attributes: { destructive: true, disabled: busy !== undefined } },
        ]} onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === 'delete') showAlert('Delete download?', item.direct ? 'This removes the downloaded video file from this device.' : 'This removes the torrent and all its downloaded files, including other episodes in the same torrent, from this device.', [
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
