import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { SettingsPage, SettingsRow, SettingsSection, Text } from '@vjdev1212/media-ui-kit';
import { rqbitClient, type RqbitTorrent, type RqbitStats } from '@/clients/rqbit';
import { showAlert } from '@/utils/platform';
import { ActivityIndicator, AppState, Pressable, View, useWindowDimensions } from 'react-native';
import { MenuView } from '@expo/ui/community/menu';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { torrentDownloads, type PendingTorrentDownload } from '@/clients/torrentDownloads';
import { removeDownloadMetadata } from '@/utils/DownloadMetadata';
import { progressBlue, settingsIconColors } from '@/constants/theme';

type TorrentRow = RqbitTorrent & { stats?: RqbitStats; saved: boolean };

function TorrentSettingsRow({ title, detail, trailing, progress }: {
  title: string; detail: string; trailing: React.ReactNode; isLast: boolean; progress?: number;
}) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const firstLineHeight = 24 * fontScale;
  return (
    <View style={{ width: '100%', minHeight: 48 }}>
      <View style={{ paddingRight: 52, minHeight: 24, justifyContent: 'center' }}>
        <Text style={{ fontSize: 17, lineHeight: 24, color: colors.text }}>{title}</Text>
      </View>
      <Text style={{ marginTop: 4, fontSize: 13, color: colors.textMuted }}>{detail}</Text>
      {progress !== undefined && <View accessibilityRole="progressbar"
        accessibilityLabel={`Download progress for ${title}`}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
        style={{ height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.borderStrong, marginTop: 8 }}>
        <View style={{ height: '100%', width: `${progress * 100}%`, backgroundColor: progressBlue }} />
      </View>}
      <View style={{ position: 'absolute', top: (firstLineHeight - 48) / 2, right: 0, width: 48, height: 48 }}>{trailing}</View>
    </View>
  );
}

function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function statsDescription(stats?: RqbitStats): string {
  if (!stats) return 'Stats unavailable · Refresh to retry';
  const percent = stats.total_bytes > 0 ? `${Math.min(100, Math.max(0, stats.progress_bytes / stats.total_bytes * 100)).toFixed(1)}% · ` : '';
  const active = stats.state === 'live';
  return `${stats.state} · ${percent}${bytes(stats.progress_bytes)} / ${stats.total_bytes > 0 ? bytes(stats.total_bytes) : 'Unknown size'}\nDownloaded · Uploaded ${stats.uploaded_bytes === undefined ? 'Unavailable' : bytes(stats.uploaded_bytes)}\n↓ ${bytes(active ? (stats.live?.download_speed.mbps ?? 0) * 1024 ** 2 : 0)}/s · ↑ ${bytes(active ? (stats.live?.upload_speed.mbps ?? 0) * 1024 ** 2 : 0)}/s`;
}

export default function RqbitSettingsScreen() {
  const { colors, colorScheme } = useTheme();
  const [queued, setQueued] = useState<PendingTorrentDownload[]>([]);
  const [rows, setRows] = useState<TorrentRow[]>([]);
  const [status, setStatus] = useState('Connecting…');
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>();
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const loading = useRef(false);

  const refresh = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    setRefreshing(true);
    const request = new AbortController();
    controller.current = request;
    try {
      setQueued(torrentDownloads.list());
      const downloads = await rqbitClient.listDownloads(request.signal);
      const saved = new Set(downloads.map(item => item.info_hash.toLowerCase()));
      const torrents = await rqbitClient.listTorrents(request.signal);
      const results: TorrentRow[] = [];
      // Bound concurrent requests when a large cache has accumulated.
      for (let offset = 0; offset < torrents.length && !request.signal.aborted; offset += 4) {
        results.push(...await Promise.all(torrents.slice(offset, offset + 4).map(async torrent => ({
          ...torrent, saved: saved.has(torrent.info_hash.toLowerCase()),
          stats: await rqbitClient.getStats(torrent.id, request.signal).catch(() => undefined),
        }))));
      }
      if (!request.signal.aborted) {
        setRows(results);
        setStatus('Connected');
        setLastUpdated(new Date().toLocaleTimeString());
      }
    } catch {
      if (!request.signal.aborted) { setStatus('Unable to refresh. Stats may be outdated.'); }
    } finally {
      loading.current = false;
      if (!request.signal.aborted) setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    setBusy(false);
    setRefreshing(false);
    const unsubscribe = torrentDownloads.subscribe(() => {
      setQueued(torrentDownloads.list());
      void refresh();
    });
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !pending.current) void refresh();
    }, 5000);
    return () => { unsubscribe(); clearInterval(timer); controller.current?.abort(); };
  }, [refresh]));

  const changeTorrent = async (torrent: TorrentRow, action: 'pause' | 'resume' | 'forget' | 'delete') => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (action === 'resume') await rqbitClient.resume(torrent.id);
      else if (action === 'pause') await rqbitClient.pause(torrent.id);
      else {
        if (action === 'delete') await rqbitClient.deleteFiles(torrent.id);
        else await rqbitClient.remove(torrent.id);
        removeDownloadMetadata(torrent.info_hash);
      }
      if (!controller.current?.signal.aborted) await refresh();
    } catch {
      if (!controller.current?.signal.aborted) showAlert('rqbit', 'Unable to update the torrent. Refresh and try again.');
    } finally {
      pending.current = false;
      if (!controller.current?.signal.aborted) setBusy(false);
    }
  };

  const torrentAction = (torrent: TorrentRow, action: string) => {
    if (pending.current) return;
    if (action === 'pause' || action === 'resume') {
      void changeTorrent(torrent, action);
      return;
    }
    const confirmRemoval = (action: 'forget' | 'delete') => showAlert(
      action === 'delete' ? 'Delete torrent and files?' : 'Remove torrent?',
      action === 'delete'
        ? 'Deletes all torrent files, including other episodes, and interrupts playback.'
        : 'Removes the torrent from rqbit and Downloads. Files are kept. Playback will stop.',
      [{ text: 'Cancel', style: 'cancel' }, { text: action === 'delete' ? 'Delete files' : 'Remove', style: 'destructive', onPress: () => void changeTorrent(torrent, action) }],
    );
    if (action === 'forget' || action === 'delete') confirmRemoval(action);
  };

  const actionButton = (title: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${title}`}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="ellipsis-horizontal" size={22} color={colors.text} />
    </Pressable>
  );

  const restartEngine = () => showAlert('Restart torrent engine?',
    'Interrupts playback and downloads. Files are kept. Resume downloads or reopen playback afterward.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Restart', onPress: () => {
        if (pending.current || loading.current) return;
        pending.current = true;
        setBusy(true);
        setRestarting(true);
        controller.current?.abort();
        void (async () => {
          try {
            await rqbitClient.restart();
            await refresh();
          } catch (error) {
            setStatus('Unable to restart');
            showAlert('Restart failed', error instanceof Error ? error.message : 'Please try again.');
          } finally {
            pending.current = false;
            setBusy(false);
            setRestarting(false);
          }
        })();
      } },
    ]);

  const clearCachedTorrents = () => showAlert('Clear cached torrents?',
    'Deletes cached playback files. Active playback and saved downloads are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear All', style: 'destructive', onPress: () => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setClearing(true);
        void (async () => {
          try {
            const result = await rqbitClient.clearPlaybackCache();
            await refresh();
            showAlert('Cache cleared', `${result.cleared} cleared · ${result.skipped} kept · ${result.failed} failed.${result.failed ? ' Try again to clear remaining torrents.' : ''}`);
          } catch {
            showAlert('Unable to clear cache', 'Please try again.');
          } finally {
            pending.current = false;
            setBusy(false);
            setClearing(false);
          }
        })();
      } },
    ]);

  return (
    <SettingsPage hideScrollIndicator>
      <SettingsSection title="Torrent engine" footer="Runs on your device. No external server needed.">
        <SettingsRow title="Status" detail={status}
          detailColor={status === 'Connected' ? settingsIconColors.success : undefined} />
        <SettingsRow title={refreshing ? 'Refreshing…' : 'Refresh'}
          detail={lastUpdated ? `Last updated ${lastUpdated}` : 'Update torrent stats'}
          disabled={refreshing || busy}
          trailing={refreshing ? <ActivityIndicator color={colors.primary} accessibilityLabel="Refreshing torrent stats" /> : undefined}
          onPress={() => { if (!pending.current) void refresh(); }} />
        <SettingsRow title={restarting ? 'Restarting engine…' : 'Restart torrent engine'}
          detail="Stops playback and downloads. Keeps files."
          disabled={busy || refreshing}
          trailing={restarting ? <ActivityIndicator color={colors.primary} accessibilityLabel="Restarting torrent engine" /> : undefined}
          onPress={restartEngine} isLast />
      </SettingsSection>
      {queued.length > 0 && <SettingsSection title="Preparing downloads" footer="Stats appear when the download starts.">
        {queued.map((item, index) => <TorrentSettingsRow key={item.id} title={item.title}
          detail={item.state === 'error' ? 'Preparation failed · Tap to retry or cancel' : `${item.state} · Tap for actions`}
          trailing={<MenuView colorScheme={colorScheme} actions={[
            ...(item.state === 'error' ? [{ id: 'retry', title: 'Retry', image: 'arrow.clockwise' as const }] : []),
            { id: 'cancel', title: 'Cancel download', image: 'xmark', attributes: { destructive: true, disabled: item.state === 'configuring' || busy } },
          ]} onPressAction={({ nativeEvent }) => {
            if (pending.current || item.state === 'configuring') return;
            if (nativeEvent.event === 'retry') torrentDownloads.retry(item.id);
            else if (nativeEvent.event === 'cancel') torrentDownloads.cancel(item.id);
          }}>{actionButton(item.title)}</MenuView>}
          isLast={index === queued.length - 1} />)}
      </SettingsSection>}
      {[
        { title: 'Ongoing downloads', items: rows.filter(row => row.saved && !row.stats?.finished), footer: 'Stats update every 5 seconds.' },
        { title: 'Completed downloads', items: rows.filter(row => row.saved && row.stats?.finished), footer: 'Find files in Library → Downloads.' },
        { title: 'Cached playback torrents', items: rows.filter(row => !row.saved), footer: 'Stats cover the whole torrent. Actions may interrupt playback.' },
      ].map(group => <SettingsSection key={group.title} title={group.title} footer={group.footer}>
        {group.title === 'Cached playback torrents' && group.items.length > 0 && <SettingsRow
          title={clearing ? 'Clearing cache…' : 'Clear All'}
          detail="Keeps active playback and saved downloads."
          destructive disabled={busy || refreshing}
          trailing={clearing ? <ActivityIndicator color={colors.primary} accessibilityLabel="Clearing cached torrents" /> : undefined}
          onPress={clearCachedTorrents} />}
        {group.items.length === 0 ? <SettingsRow title={status === 'Connected' ? 'No torrents' : status === 'Connecting…' ? 'Loading…' : 'Torrents unavailable'} isLast /> : group.items.map((torrent, index) => (
          <TorrentSettingsRow key={torrent.info_hash} title={torrent.name || 'Unnamed torrent'}
            detail={statsDescription(torrent.stats)}
            progress={torrent.stats && torrent.stats.total_bytes > 0 && Number.isFinite(torrent.stats.progress_bytes)
              ? Math.min(1, Math.max(0, torrent.stats.progress_bytes / torrent.stats.total_bytes)) : undefined}
            trailing={<MenuView colorScheme={colorScheme} actions={[
              ...(torrent.stats ? [{
                id: torrent.stats.state === 'paused' || torrent.stats.state === 'error' ? 'resume' : 'pause',
                title: torrent.stats.state === 'paused' || torrent.stats.state === 'error' ? 'Resume' : 'Pause',
                image: torrent.stats.state === 'paused' || torrent.stats.state === 'error' ? 'play.fill' as const : 'pause.fill' as const,
                attributes: { disabled: busy },
              }] : []),
              { id: 'forget', title: 'Remove torrent (keep files)', image: 'minus.circle', attributes: { destructive: true, disabled: busy } },
              { id: 'delete', title: 'Delete torrent and files', image: 'trash', attributes: { destructive: true, disabled: busy } },
            ]} onPressAction={({ nativeEvent }) => torrentAction(torrent, nativeEvent.event)}>
              {actionButton(torrent.name || 'Unnamed torrent')}
            </MenuView>}
            isLast={index === group.items.length - 1} />
        ))}
      </SettingsSection>)}
    </SettingsPage>
  );
}
