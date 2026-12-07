import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View as RNView, useWindowDimensions } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { Share } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { MenuView, type MenuComponentRef } from '@expo/ui/community/menu';
import * as Clipboard from 'expo-clipboard';
import { NativeButton } from '@vjdev1212/media-ui-kit';
import { ActivityIndicator, StatusBar, Text, View } from '@vjdev1212/media-ui-kit';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { isHapticsSupported, showAlert } from '@/utils/platform';
import { SafeAreaView } from 'react-native-safe-area-context';
import { extractQuality, extractSize, getStreamType } from '@/utils/StreamItem';
import { StorageKeys, storageService } from '@/utils/StorageService';
import { useTheme } from '@/context/ThemeContext';
import { torrentSource } from '@/clients/rqbit';
import { torrentDownloads } from '@/clients/torrentDownloads';
import { getPlaybackResume } from '@/utils/PlaybackResume';
import { directDownloads, isDirectDownloadUrl } from '@/clients/directDownloads';
import { radius, settingsIconColors, spacing, systemSelectionBlue, systemSeparatorGray, typography } from '@/constants/theme';

interface Stream { name: string; title?: string; url?: string; embed?: string; infoHash?: string; magnet?: string; magnetLink?: string; description?: string; fileIdx?: number; behaviorHints?: { proxyHeaders?: { request?: Record<string, string> } }; }
interface Addon { name: string; url?: string; streamBaseUrl?: string; types?: string[]; }
interface StreamResponse { streams?: Stream[]; }
type ThemeColors = ReturnType<typeof useTheme>['colors'];

const ADDONS_KEY = StorageKeys.ADDONS_KEY;
const STREAM_DATA_KEY_PREFIX = 'STRMIFY_STREAM_DATA_';

const triggerActionHaptic = () => {
    if (!isHapticsSupported()) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch((error: unknown) => {
        console.warn('Unable to trigger stream action haptic:', error);
    });
};

const getStreamHash = (stream: Stream): string | undefined => {
    const candidates = [stream.infoHash, stream.magnet, stream.magnetLink, stream.url];
    for (const candidate of candidates) {
        if (!candidate) continue;
        const directHash = candidate.trim();
        const magnetHash = directHash.match(/xt=urn:btih:([a-f\d]{40}|[a-z\d]{32})/i)?.[1];
        if (magnetHash) return magnetHash;
        if (/^[a-f\d]{40}$/i.test(directHash) || /^[a-z\d]{32}$/i.test(directHash)) return directHash;
    }
    return undefined;
};

const getStreamUrl = (stream: Stream): string | undefined => stream.url || stream.embed;

const AddonItem = React.memo(({
    item,
    isSelected,
    colors,
    onPress,
}: {
    item: Addon;
    isSelected: boolean;
    colors: ThemeColors;
    onPress: (item: Addon) => void;
}) => (
    <Pressable
        onPress={() => onPress(item)}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        style={[styles.addonItem, isSelected && { borderBottomColor: systemSelectionBlue }]}
    >
        <Text style={[
            styles.addonName,
            { color: isSelected ? colors.primary : colors.textMuted, fontWeight: isSelected ? '600' : '400' },
        ]} numberOfLines={1}>
            {item.name}
        </Text>
    </Pressable>
));

const StreamItem = React.memo(({
    item,
    index,
    colors,
    cardWidth,
    isLast,
    onOpen,
    onCopy,
    onShare,
    onDownload,
    downloadBusy,
}: {
    item: Stream;
    index: number;
    colors: ThemeColors;
    cardWidth: number;
    isLast: boolean;
    onOpen: (startFromBeginning?: boolean) => void;
    onCopy: (stream: Stream) => void;
    onShare: (stream: Stream) => void;
    onDownload: (stream: Stream) => void;
    downloadBusy: boolean;
}) => {
    const rowMenuRef = useRef<MenuComponentRef>(null);
    const { name, title, description } = item;
    const quality = extractQuality(name, title);
    const size = extractSize(description || title || '');
    const streamType = getStreamType(item);
    const streamTypeIcon = streamType === 'Embed'
        ? 'code'
        : streamType === 'Direct'
            ? 'link'
            : 'help-circle';
    const hash = getStreamHash(item);
    const url = getStreamUrl(item);
    const isUrlOnly = Boolean(url && !hash && !item.magnet && !item.magnetLink);
    const actions = [
        { id: 'open', title: 'Open', image: 'play.fill' as const, imageColor: settingsIconColors.success },
        { id: 'start-over', title: 'Start from Beginning', image: 'backward.end.fill' as const, imageColor: settingsIconColors.configure },
        ...(torrentSource(item) || isDirectDownloadUrl(item.url) ? [{ id: 'download', title: 'Download', image: 'arrow.down.circle' as const, imageColor: settingsIconColors.action, attributes: { disabled: downloadBusy } }] : []),
        ...(hash || url ? [{ id: 'copy', title: hash ? 'Copy Hash' : 'Copy Url', image: 'doc.on.doc' as const, imageColor: settingsIconColors.configure }] : []),
        ...(isUrlOnly ? [{ id: 'share', title: 'Share', image: 'square.and.arrow.up' as const, imageColor: settingsIconColors.share }] : []),
    ];
    const handleMenuAction = ({ nativeEvent }: { nativeEvent: { event: string } }) => {
        if (nativeEvent.event === 'open') onOpen();
        if (nativeEvent.event === 'start-over') onOpen(true);
        if (nativeEvent.event === 'copy') onCopy(item);
        if (nativeEvent.event === 'share') onShare(item);
        if (nativeEvent.event === 'download') onDownload(item);
    };
    return (
        <RNView
            style={[
                styles.streamItemContainer,
                { width: cardWidth },
            ]}
        >
            <MenuView
                ref={rowMenuRef}
                title="Stream Actions"
                actions={actions}
                shouldOpenOnLongPress
                onPressAction={handleMenuAction}
            >
            <Pressable
                onLongPress={() => {
                    triggerActionHaptic();
                    if (Platform.OS === 'android') rowMenuRef.current?.show();
                }}
                onPress={() => onOpen()}
                accessibilityRole="button"
                accessibilityLabel={`Open ${name}`}
                style={styles.streamItem}
            >
                <RNView style={styles.streamContent}>
                    <RNView style={styles.streamHeader}>
                        <Text style={[styles.streamName, { color: colors.text }]} numberOfLines={2}>{name}</Text>
                        {quality ? (
                            <RNView style={[styles.qualityBadge, { backgroundColor: colors.primaryMuted, borderColor: colors.primaryBorder }]}>
                                <Feather name="tv" size={13} color={colors.text} />
                                <Text style={[styles.qualityText, { color: colors.text }]}>{quality}</Text>
                            </RNView>
                        ) : null}
                    </RNView>
                    {(title || description) ? (
                        <Text style={[styles.streamDescription, { color: title ? colors.text : colors.textMuted }]}>{title || description}</Text>
                    ) : null}
                    <RNView style={styles.streamFooter}>
                        {size ? (
                            <RNView style={styles.sizeBadge}>
                                <Feather name="hard-drive" size={12} color={colors.textMuted} />
                                <Text style={[styles.streamSize, { color: colors.textMuted }]}>{size}</Text>
                            </RNView>
                        ) : null}
                        <RNView style={styles.streamTypeLabel}>
                            {streamType === 'Torrent' ? (
                                <Ionicons name="magnet-outline" size={13} color={colors.textDim} />
                            ) : (
                                <Feather name={streamTypeIcon} size={13} color={colors.textDim} />
                            )}
                            <Text style={[styles.streamType, { color: colors.textMuted }]}>{streamType}</Text>
                        </RNView>
                    </RNView>
                </RNView>
            </Pressable>
            </MenuView>
            <MenuView
                title="Stream Actions"
                actions={actions}
                onPressAction={handleMenuAction}
                style={styles.actionMenu}
            >
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Stream actions"
                    hitSlop={8}
                    style={styles.actionButton}
                    onPressIn={triggerActionHaptic}
                    onPress={(event) => event.stopPropagation()}
                >
                    <Feather name="more-horizontal" size={20} color={colors.textMuted} />
                </Pressable>
            </MenuView>
            {!isLast ? <RNView style={[styles.streamDivider, { backgroundColor: colors.borderStrong }]} /> : null}
        </RNView>
    );
});

const StreamListScreen = () => {
    const { colors } = useTheme();
    const headerHeight = useHeaderHeight();
    const { width: screenWidth } = useWindowDimensions();
    const [pagerWidth, setPagerWidth] = useState(screenWidth);
    const { imdbid, tmdbid, type, title, name, poster, season, episode } = useLocalSearchParams<{ imdbid: string; tmdbid?: string; type: string; name: string; title: string; poster?: string; season?: string; episode?: string; }>();
    const [addons, setAddons] = useState<Addon[]>([]);
    const [selectedAddon, setSelectedAddon] = useState<Addon | null>(null);
    const [selectedAddonIndex, setSelectedAddonIndex] = useState(0);
    const [streams, setStreams] = useState<Stream[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const abortControllerRef = useRef<AbortController | null>(null);
    const currentAddonRef = useRef<string>('');
    const selectedAddonIndexRef = useRef(0);
    const streamsPagerRef = useRef<ScrollViewInstance>(null);
    const router = useRouter();
    const [downloadBusy, setDownloadBusy] = useState(false);
    const downloadPending = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const handleDownload = useCallback(async (stream: Stream) => {
        const source = torrentSource(stream);
        if ((!source && !isDirectDownloadUrl(stream.url)) || downloadPending.current) return;
        downloadPending.current = true;
        setDownloadBusy(true);
        try {
            const media = {
                title: name || title || stream.name, poster,
                type: type === 'series' ? 'series' as const : 'movie' as const, imdbid, tmdbid,
                season: type === 'series' ? season : undefined,
                episode: type === 'series' ? episode : undefined,
            };
            if (!source) {
                await directDownloads.start({ ...media, url: stream.url!, headers: stream.behaviorHints?.proxyHeaders?.request });
                if (mounted.current) showAlert('Download added', 'Find it in Library → Downloads. Keep Strmify open while downloading.', [
                    { text: 'OK' },
                    { text: 'Go to Downloads', onPress: () => router.navigate({ pathname: '/(tabs)/library', params: { section: 'downloads' } }) },
                ]);
                return;
            }
            torrentDownloads.enqueue({ ...media, source, fileIdx: stream.fileIdx });
            if (mounted.current) showAlert('Download', 'Torrent added to downloads.', [
                { text: 'OK' },
                { text: 'Go to Downloads', onPress: () => router.navigate({ pathname: '/(tabs)/library', params: { section: 'downloads' } }) },
            ]);
        } catch (error) {
            if (mounted.current) showAlert('Download failed', error instanceof Error ? error.message : 'Unable to start this download. Please retry.');
        } finally {
            downloadPending.current = false;
            if (mounted.current) setDownloadBusy(false);
        }
    }, [season, episode, name, title, poster, type, imdbid, tmdbid, router]);

    const fetchAddons = useCallback(async (): Promise<void> => {
        try {
            setLoading(true);
            const storedAddons = storageService.getItem(ADDONS_KEY);
            if (!storedAddons) { setAddons([]); return; }
            const addonsData = JSON.parse(storedAddons) as Record<string, Addon>;
            if (!addonsData || Object.keys(addonsData).length === 0) { setAddons([]); return; }
            const addonList = Object.values(addonsData);
            const filteredAddons = addonList.filter((addon: Addon) => addon?.types?.includes(type));
            setAddons(filteredAddons);
            if (filteredAddons.length > 0) {
                const firstAddon = filteredAddons[0];
                selectedAddonIndexRef.current = 0;
                setSelectedAddonIndex(0);
                setSelectedAddon(firstAddon);
                currentAddonRef.current = firstAddon.name;
                await fetchStreams(firstAddon);
            }
        } catch (error) { showAlert('Error', 'Failed to load addons'); setAddons([]); }
        finally { setLoading(false); }
    }, [type]);

    const fetchStreams = useCallback(async (addon: Addon): Promise<void> => {
        if (abortControllerRef.current) abortControllerRef.current.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        const requestAddonName = addon.name;
        setStreams([]); setLoading(true);
        try {
            const streamBaseUrl = addon?.streamBaseUrl || addon?.url || '';
            const streamUrl = type === 'series'
                ? `${streamBaseUrl}/stream/series/${imdbid}${season && episode ? `:${season}:${episode}` : ''}.json`
                : `${streamBaseUrl}/stream/${type}/${imdbid}.json`;
            const response = await fetch(streamUrl, { signal: controller.signal });
            if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`);
            const data = await response.json() as StreamResponse;
            if (currentAddonRef.current === requestAddonName && !controller.signal.aborted) { setStreams(data.streams || []); setLoading(false); }
        } catch (error: any) {
            if (error.name !== 'AbortError') { if (currentAddonRef.current === requestAddonName) { setStreams([]); setLoading(false); } }
        }
    }, [imdbid, type, season, episode]);

    useEffect(() => { fetchAddons(); }, [fetchAddons]);
    useEffect(() => () => { if (abortControllerRef.current) abortControllerRef.current.abort(); }, []);

    const selectAddon = useCallback((index: number) => {
        const addon = addons[index];
        if (!addon || selectedAddonIndexRef.current === index) return;
        triggerActionHaptic();
        selectedAddonIndexRef.current = index;
        setSelectedAddonIndex(index);
        setSelectedAddon(addon);
        currentAddonRef.current = addon.name;
        void fetchStreams(addon);
    }, [addons, fetchStreams]);

    const handleAddonPress = useCallback((item: Addon) => {
        const index = addons.findIndex((addon) => addon.name === item.name);
        if (index < 0) return;
        selectAddon(index);
        streamsPagerRef.current?.scrollTo({ x: index * pagerWidth, animated: true });
    }, [addons, pagerWidth, selectAddon]);

    const handleStreamsPagerEnd = useCallback((offsetX: number) => {
        const index = Math.min(
            addons.length - 1,
            Math.max(0, Math.round(offsetX / pagerWidth)),
        );
        selectAddon(index);
    }, [addons.length, pagerWidth, selectAddon]);

    const handleStreamSelected = useCallback(async (stream: Stream, index: number, startFromBeginning = false): Promise<void> => {
        triggerActionHaptic();
        const streamDataKey = `${STREAM_DATA_KEY_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2)}`;
        try {
            storageService.setItem(streamDataKey, JSON.stringify(streams));
            const savedResume = getPlaybackResume({ imdbid, tmdbid, type, season, episode });
            const resume = startFromBeginning ? { ...savedResume, positionSeconds: 0 } : savedResume;
            router.push({
                pathname: '/stream/player',
                params: {
                    streamDataKey,
                    selectedStreamIndex: index.toString(),
                    title,
                    imdbid,
                    tmdbid,
                    type,
                    season,
                    episode,
                    ...(resume ? {
                        positionSeconds: String(resume.positionSeconds),
                        playbackSettings: JSON.stringify({ ...resume.playbackSettings, positionSeconds: resume.positionSeconds }),
                    } : {}),
                },
            });
        } catch (error) {
            console.error('Failed to open selected stream:', error);
            showAlert('Playback', 'Unable to open this stream. Please try again.');
        }
    }, [streams, router, imdbid, tmdbid, type, season, episode, title]);

    const handleCopyStreamValue = useCallback(async (stream: Stream): Promise<void> => {
        triggerActionHaptic();
        const hash = getStreamHash(stream);
        const value = hash || getStreamUrl(stream);
        if (!value) {
            showAlert('Copy', 'This stream does not have a hash or URL to copy.');
            return;
        }
        try {
            await Clipboard.setStringAsync(value);
            showAlert('Copied', hash ? 'Stream hash copied.' : 'Stream URL copied.');
        } catch (error) {
            console.error('Failed to copy stream value:', error);
            showAlert('Copy', 'Unable to copy the stream value.');
        }
    }, []);

    const handleShareStreamUrl = useCallback(async (stream: Stream): Promise<void> => {
        triggerActionHaptic();
        const url = getStreamUrl(stream);
        if (!url || getStreamHash(stream) || stream.magnet || stream.magnetLink) {
            showAlert('Share', 'This stream does not have a shareable URL.');
            return;
        }
        try {
            await Share.share({ message: url, url });
        } catch (error) {
            console.error('Failed to share stream URL:', error);
            showAlert('Share', 'Unable to share the stream URL.');
        }
    }, []);

    const renderLoadingState = (message: string) => (
        <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={{ color: colors.textDim, fontSize: 14 }}>{message}</Text>
        </View>
    );

    const renderEmptyState = (message: string, icon?: React.ComponentProps<typeof Feather>['name']) => (
        <View style={styles.stateContainer}>
            {icon ? <Feather name={icon} size={36} color={colors.textDim} /> : null}
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '600', textAlign: 'center' }}>
                {message}
            </Text>
        </View>
    );

    const renderNoAddonsState = () => (
        <View style={styles.noAddonsStateContainer}>
            <RNView style={styles.noAddonsMessage}>
                <RNView style={[styles.emptyStateIcon, { backgroundColor: colors.primarySurface }]}>
                    <Feather name="box" size={36} color={colors.primary} />
                </RNView>
                <Text style={{ color: colors.text, fontSize: 17, fontWeight: '600', lineHeight: 22, textAlign: 'center' }}>
                    No add-ons configured
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 18, textAlign: 'center' }}>
                    Add an add-on to browse streams.
                </Text>
                <NativeButton
                    variant="filled"
                    onPress={() => {
                        triggerActionHaptic();
                        router.push('/settings/add');
                    }}
                    style={[styles.addAddonButton, { backgroundColor: colors.primary }]}
                >
                    <Ionicons name="add-outline" size={24} color={colors.onPrimary} style={styles.addAddonButtonIcon} />
                    <Text style={[styles.addAddonButtonText, { color: colors.onPrimary }]}>Add an add-on</Text>
                </NativeButton>
            </RNView>
        </View>
    );

    return (
        <SafeAreaView
            style={[
                styles.container,
                Platform.OS === 'ios' ? { paddingTop: headerHeight } : null,
            ]}
            edges={['left', 'right']}
        >
            <StatusBar />
            <Stack.Screen options={{
                headerShown: true,
                title,
                headerTitle: title,
                headerTitleAlign: 'center',
                headerTransparent: true,
                headerBackground: () => (
                    <RNView style={{ flex: 1, backgroundColor: 'transparent' }} />
                ),
                headerStyle: { backgroundColor: 'transparent' },
                headerShadowVisible: false,
            }} />
            {loading && addons.length === 0 ? renderLoadingState('Loading add-ons…') : addons.length > 0 ? (
                <>
                    <View style={[styles.sourceSection, { borderBottomColor: systemSeparatorGray }]}>
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.addonList}
                        >
                            {addons.map((item, index) => (
                                <AddonItem
                                    key={`${item.name}-${index}`}
                                    item={item}
                                    isSelected={item.name === selectedAddon?.name}
                                    colors={colors}
                                    onPress={handleAddonPress}
                                />
                            ))}
                        </ScrollView>
                    </View>
                    <ScrollView
                        ref={streamsPagerRef}
                        horizontal
                        pagingEnabled
                        nestedScrollEnabled
                        directionalLockEnabled
                        showsHorizontalScrollIndicator={false}
                        onLayout={(event) => setPagerWidth(event.nativeEvent.layout.width)}
                        onMomentumScrollEnd={(event) => handleStreamsPagerEnd(event.nativeEvent.contentOffset.x)}
                        style={styles.streamsPager}
                        contentContainerStyle={styles.streamsPagerContent}
                    >
                        {addons.map((addon, index) => (
                            <View key={`${addon.name}-${index}`} style={[styles.streamsPage, { width: pagerWidth }]}>
                                {index === selectedAddonIndex ? (
                                    loading ? renderLoadingState('Loading streams…') : streams.length > 0 ? (
                                        <ScrollView
                                            nestedScrollEnabled
                                            showsVerticalScrollIndicator={false}
                                            style={styles.scrollContainer}
                                            contentContainerStyle={styles.streamsContent}
                                        >
                                            {streams.map((item, streamIndex) => (
                                                <StreamItem
                                                    key={`${item.name}-${streamIndex}`}
                                                    item={item}
                                                    index={streamIndex}
                                                    colors={colors}
                                                    cardWidth={pagerWidth}
                                                    isLast={streamIndex === streams.length - 1}
                                                    onOpen={(startFromBeginning = false) => void handleStreamSelected(item, streamIndex, startFromBeginning)}
                                                    onCopy={handleCopyStreamValue}
                                                    onShare={handleShareStreamUrl}
                                                    onDownload={handleDownload}
                                                    downloadBusy={downloadBusy}
                                                />
                                            ))}
                                        </ScrollView>
                                    ) : renderEmptyState('No streams available from this add-on.', 'inbox')
                                ) : null}
                            </View>
                        ))}
                    </ScrollView>
                </>
            ) : renderNoAddonsState()}
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    sourceSection: { width: '100%', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
    addonList: { alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.md },
    addonItem: { minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
    addonName: { ...typography.subhead, fontWeight: '600' },
    streamsPager: { flex: 1 },
    streamsPagerContent: { flexGrow: 1 },
    streamsPage: { flex: 1 },
    scrollContainer: { flex: 1, alignSelf: 'stretch', width: '100%' },
    streamsContent: { paddingTop: 8, paddingBottom: 64 },
    streamItemContainer: { position: 'relative', paddingLeft: spacing.lg, paddingRight: spacing.md, paddingVertical: spacing.sm },
    streamItem: { width: '100%', paddingRight: spacing.xl },
    streamContent: { flex: 1, minWidth: 0 },
    streamHeader: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'flex-start', marginBottom: spacing.sm, gap: spacing.sm },
    actionMenu: { position: 'absolute', top: spacing.xs, right: spacing.md, zIndex: 1 },
    actionButton: { minWidth: 32, minHeight: 32, justifyContent: 'center', alignItems: 'center' },
    streamName: { ...typography.headline, flexShrink: 1 },
    qualityBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth },
    qualityText: { ...typography.caption, fontWeight: '600' },
    streamDescription: { ...typography.caption, marginBottom: spacing.md },
    streamFooter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    streamTypeLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    sizeBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    streamSize: { ...typography.caption, fontWeight: '500' },
    streamType: { ...typography.caption, textTransform: 'uppercase', fontWeight: '600', letterSpacing: 0.8 },
    streamDivider: { height: StyleSheet.hairlineWidth, width: '100%', marginVertical: spacing.sm },
    stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.sm },
    noAddonsStateContainer: {
        flex: 1,
        width: '100%',
        alignSelf: 'stretch',
        alignItems: 'center',
        justifyContent: 'center',
    },
    noAddonsMessage: {
        alignItems: 'center',
        gap: 8,
    },
    emptyStateIcon: {
        width: 72,
        height: 72,
        borderRadius: radius.capsule,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: -4,
    },
    addAddonButton: {
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.lg,
        borderRadius: radius.capsule,
        minWidth: 150,
        alignItems: 'center',
        alignSelf: 'center',
        flexDirection: 'row',
        justifyContent: 'center',
        marginTop: 12,
    },
    addAddonButtonText: { ...typography.headline },
    addAddonButtonIcon: { marginRight: 8 },
});

export default StreamListScreen;
