import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, StyleSheet, View } from 'react-native';
import { Button, Host } from '@expo/ui';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, StatusBar, Text } from '@vjdev1212/media-ui-kit';
import { rqbitClient } from '@/clients/rqbit';
import { useTheme } from '@/context/ThemeContext';
import { storageService } from '@/utils/StorageService';
import { showAlert } from '@/utils/platform';

type Torrent = Awaited<ReturnType<typeof rqbitClient.listTorrents>>[number];
type Stats = Awaited<ReturnType<typeof rqbitClient.getStats>>;
type TorrentFile = Awaited<ReturnType<typeof rqbitClient.getTorrentFiles>>[number];
type Download = Torrent & { stats?: Stats; statsUnavailable?: boolean };
// Keep the last snapshot when navigating away, including when a refresh fails.
let cachedDownloads: Download[] | undefined;

function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const unit = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4);
  return `${(value / 1024 ** unit).toFixed(unit ? 1 : 0)} ${['B', 'KB', 'MB', 'GB', 'TB'][unit]}`;
}

function playableIncludedFiles(files: TorrentFile[]): TorrentFile[] {
  const included = files.filter(file => file.included === true);
  const videos = included.filter(file => /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|mpg|mpeg|wmv|flv)$/i.test(file.name));
  if (videos.length) return videos;
  // Some torrent files have no recognizable extension. Never select an excluded file.
  const largest = included.reduce<TorrentFile | undefined>((best, file) => !best || file.length > best.length ? file : best, undefined);
  return largest ? [largest] : [];
}

function Action({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const { colors, colorScheme } = useTheme();
  return <Host matchContents colorScheme={colorScheme} seedColor={colors.primary} style={{ minHeight: 44, justifyContent: 'center' }}><Button label={label} onPress={onPress} disabled={disabled} /></Host>;
}

export default function TorrentDownloads() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const [downloads, setDownloads] = useState<Download[]>(cachedDownloads ?? []);
  const [loading, setLoading] = useState(cachedDownloads === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [selection, setSelection] = useState<{ torrent: Torrent; files: TorrentFile[] } | null>(null);
  const mounted = useRef(true);
  const active = useRef(false);
  const request = useRef<AbortController | null>(null);
  const mutationPending = useRef(false);
  const selectionGeneration = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      selectionGeneration.current += 1;
      request.current?.abort();
    };
  }, []);

  const refresh = useCallback(async (manual = false) => {
    if (!active.current || request.current || mutationPending.current) return;
    const controller = new AbortController();
    request.current = controller;
    if (cachedDownloads === undefined) setLoading(true);
    if (manual) setRefreshing(true);
    try {
      const torrents = await rqbitClient.listTorrents(controller.signal);
      const next: Download[] = [];
      // Bound requests rather than launching one request per torrent at once.
      for (let offset = 0; offset < torrents.length; offset += 4) {
        if (controller.signal.aborted) return;
        const batch = torrents.slice(offset, offset + 4);
        const results = await Promise.allSettled(batch.map(torrent => rqbitClient.getStats(torrent.id, controller.signal)));
        batch.forEach((torrent, index) => {
          const result = results[index];
          next.push({
            ...torrent,
            stats: result.status === 'fulfilled' ? result.value : cachedDownloads?.find(item => item.id === torrent.id)?.stats,
            statsUnavailable: result.status === 'rejected',
          });
        });
      }
      if (controller.signal.aborted || !mounted.current || !active.current) return;
      cachedDownloads = next;
      setDownloads(next);
      setError(next.some(item => item.statsUnavailable) ? 'Some progress could not be refreshed. Pull to retry.' : null);
    } catch {
      if (!controller.signal.aborted && mounted.current && active.current) {
        setError('Unable to refresh rqbit downloads. Pull to retry.');
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (mounted.current) {
        if (!controller.signal.aborted) setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(useCallback(() => {
    active.current = AppState.currentState === 'active';
    if (active.current) void refresh();
    const subscription = AppState.addEventListener('change', state => {
      active.current = state === 'active';
      if (active.current) void refresh();
      else {
        request.current?.abort();
        selectionGeneration.current += 1;
      }
    });
    const timer = setInterval(() => { if (active.current) void refresh(); }, 3000);
    return () => {
      active.current = false;
      selectionGeneration.current += 1;
      clearInterval(timer);
      subscription.remove();
      request.current?.abort();
    };
  }, [refresh]));

  const runAction = useCallback(async (torrent: Torrent, action: 'pause' | 'resume' | 'deleteFiles') => {
    if (mutationPending.current || !active.current) return;
    mutationPending.current = true;
    request.current?.abort();
    setBusy(torrent.id);
    try {
      await rqbitClient[action](torrent.id);
      if (action === 'deleteFiles') {
        cachedDownloads = (cachedDownloads ?? []).filter(item => item.id !== torrent.id);
        if (mounted.current) {
          setDownloads(cachedDownloads);
          setSelection(current => current?.torrent.id === torrent.id ? null : current);
        }
      }
    } catch {
      if (mounted.current && active.current) showAlert('Torrent downloads', `Unable to ${action === 'deleteFiles' ? 'delete' : action} this torrent. Please try again.`);
    } finally {
      mutationPending.current = false;
      if (mounted.current) setBusy(null);
      if (active.current) void refresh();
    }
  }, [refresh]);

  const chooseFile = useCallback(async (torrent: Torrent) => {
    if (mutationPending.current || !active.current) return;
    mutationPending.current = true;
    request.current?.abort();
    setBusy(torrent.id);
    const generation = ++selectionGeneration.current;
    try {
      const files = await rqbitClient.getTorrentFiles(torrent.info_hash);
      if (mounted.current && active.current && generation === selectionGeneration.current) {
        setSelection({ torrent, files: playableIncludedFiles(files) });
      }
    } catch {
      if (mounted.current && active.current && generation === selectionGeneration.current) showAlert('Playback', 'Unable to load torrent files. Please try again.');
    } finally {
      mutationPending.current = false;
      if (mounted.current) setBusy(null);
    }
  }, []);

  const playFile = useCallback(async (torrent: Torrent, file: TorrentFile) => {
    if (mutationPending.current || !active.current) return;
    mutationPending.current = true;
    request.current?.abort();
    setBusy(torrent.id);
    const generation = ++selectionGeneration.current;
    let streamDataKey: string | undefined;
    try {
      const included = playableIncludedFiles(await rqbitClient.getTorrentFiles(torrent.info_hash));
      const selected = included.find(candidate => candidate.id === file.id)
        ?? included.reduce<TorrentFile | undefined>((best, candidate) => !best || candidate.length > best.length ? candidate : best, undefined);
      if (!selected) throw new Error('No included files are available.');
      if (!mounted.current || !active.current || generation !== selectionGeneration.current) return;
      streamDataKey = `STRMIFY_STREAM_DATA_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      // Resolve the engine URL in the player so watch history survives engine restarts.
      storageService.setItem(streamDataKey, JSON.stringify([{ name: selected.name, infoHash: torrent.info_hash, fileIdx: selected.id }]));
      router.push({ pathname: '/stream/player', params: {
        streamDataKey, selectedStreamIndex: '0', title: selected.name,
        imdbid: `rqbit:${torrent.info_hash}:${selected.id}`, type: 'movie',
      } });
    } catch {
      if (streamDataKey) storageService.removeItem(streamDataKey);
      if (mounted.current && active.current) showAlert('Playback', 'Unable to open this file. Please try again.');
    } finally {
      mutationPending.current = false;
      if (mounted.current) setBusy(null);
    }
  }, [router]);

  const deleteDownload = (torrent: Torrent) => showAlert('Delete download?', 'This permanently removes this torrent and its downloaded local files from this device, freeing storage. You will need to download them again to play them.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete download', style: 'destructive', onPress: () => void runAction(torrent, 'deleteFiles') },
  ]);

  const header = <View style={styles.section}>
    <Text style={{ color: colors.textMuted }}>Torrent streaming and downloads run only while this app is in the foreground on iOS and Android. There is no background download service. No server URL is needed.</Text>
    {error ? <View accessibilityLiveRegion="polite">
      <Text selectable style={{ color: colors.text }}>{error}</Text>
      <Action label="Retry" onPress={() => void refresh(true)} disabled={refreshing || busy !== null} />
    </View> : null}
    {busy !== null ? <View accessibilityLiveRegion="polite" style={styles.row}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.textMuted }}>Working...</Text></View> : null}
  </View>;
  const contentStyle = { paddingTop: headerHeight, paddingBottom: insets.bottom + 24, paddingLeft: insets.left + 16, paddingRight: insets.right + 16, flexGrow: 1 };

  return <View style={{ flex: 1, backgroundColor: colors.background }}>
    <StatusBar />
    <Stack.Screen options={{ title: 'Torrent downloads' }} />
    {selection ? <FlatList
      data={selection.files}
      keyExtractor={file => String(file.id)}
      contentContainerStyle={contentStyle}
      ListHeaderComponent={<View style={styles.section}>
        <Action label="Back to downloads" disabled={busy !== null} onPress={() => { selectionGeneration.current += 1; setSelection(null); }} />
        <Text style={{ color: colors.text, fontWeight: '600' }}>{selection.torrent.name || selection.torrent.info_hash}</Text>
        <Text style={{ color: colors.textMuted }}>Choose a downloaded or downloading file to play.</Text>
        {busy !== null ? <ActivityIndicator color={colors.primary} /> : null}
      </View>}
      ListEmptyComponent={<Text style={{ color: colors.textMuted }}>No files are selected for download in this torrent.</Text>}
      renderItem={({ item }) => <View style={[styles.section, { borderBottomColor: colors.border }]}>
        <Text selectable style={{ color: colors.text }}>{item.name}</Text>
        <Text style={{ color: colors.textMuted }}>{bytes(item.length)}</Text>
        <Action label="Play file" disabled={busy !== null} onPress={() => void playFile(selection.torrent, item)} />
      </View>}
    /> : <FlatList
      data={downloads}
      keyExtractor={item => String(item.id)}
      contentContainerStyle={contentStyle}
      refreshing={refreshing}
      onRefresh={() => void refresh(true)}
      ListHeaderComponent={header}
      ListEmptyComponent={loading ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.textMuted }}>{error ? 'Downloads are unavailable. Retry to load them.' : 'No torrent downloads yet. Choose Download with rqbit from the actions menu of a torrent stream.'}</Text>}
      renderItem={({ item }) => {
        const stats = item.stats;
        const progress = stats && stats.total_bytes > 0 ? Math.min(100, Math.max(0, stats.progress_bytes / stats.total_bytes * 100)) : 0;
        const paused = stats?.state === 'paused' || stats?.state === 'error';
        return <View style={[styles.section, { borderBottomColor: colors.border }]}>
          <Text selectable style={{ color: colors.text, fontWeight: '600', fontSize: 17 }}>{item.name || item.info_hash}</Text>
          <Text style={{ color: colors.textMuted }}>{item.statsUnavailable ? 'Progress unavailable (last known values)' : stats?.finished ? 'Finished' : stats?.state || 'Loading status...'}</Text>
          {stats ? <>
            <Text style={{ color: colors.textMuted, fontVariant: ['tabular-nums'] }}>{bytes(stats.progress_bytes)} / {bytes(stats.total_bytes)} / {progress.toFixed(1)}%</Text>
            <View accessibilityRole="progressbar" accessibilityLabel="Download progress" accessibilityValue={{ min: 0, max: 100, now: progress }} style={[styles.track, { backgroundColor: colors.border }]}>
              <View style={{ width: `${progress}%`, height: 4, backgroundColor: colors.primary }} />
            </View>
          </> : null}
          {stats?.error ? <Text selectable style={{ color: colors.text }}>rqbit reported a download error. Try resuming this torrent.</Text> : null}
          <View style={styles.row}>
            <Action label="Choose file" disabled={busy !== null} onPress={() => void chooseFile(item)} />
            <Action label={paused ? 'Resume' : 'Pause'} disabled={busy !== null || !stats || item.statsUnavailable} onPress={() => void runAction(item, paused ? 'resume' : 'pause')} />
            <Action label="Delete download" disabled={busy !== null} onPress={() => deleteDownload(item)} />
          </View>
        </View>;
      }}
    />}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 12, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
});
