import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useTorrentPreparationStats } from '@/hooks/useTorrentPreparationStats';
import { View, Text, Animated, ActivityIndicator, Image, Platform, PanResponder, Dimensions, AccessibilityInfo } from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { NativeButton } from '@vjdev1212/media-ui-kit';
import NativeProgressSlider from './native-progress-slider';
import TorrentPlaybackStats from './TorrentPlaybackStats';
import { showAlert } from '@/utils/platform';
import { parseSubtitleFile } from './subtitle';
import { styles } from './styles';
import { formatTime } from './utils';
import { MediaPlayerProps, PlaybackSettings } from './models';
import { extractAudioCodec, extractHDR, extractQuality, extractSize, extractSource, extractVideoCodec } from '@/utils/StreamItem';
import type { MenuAction } from '@expo/ui/community/menu';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { ResizeMode } from 'react-native-video';
import { GlassView } from 'expo-glass-effect';
import { useTheme } from '@/context/ThemeContext';

// ==================== CONSTANTS ====================
export const CONSTANTS = {
    CONTROLS_AUTO_HIDE_DELAY: 3000,
    CONTENT_FIT_LABEL_DELAY: 1000,
    PLAYBACK_SPEEDS: [0.25, 0.50, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0, 1.1, 1.15, 1.20, 1.25, 1.50, 1.75, 2.0],
    CONTENT_FIT_OPTIONS: ['contain', 'cover', 'fill'] as const,
    RN_VIDEO_CONTENT_FIT_OPTIONS: [ResizeMode.CONTAIN, ResizeMode.COVER, ResizeMode.STRETCH]
};

export type SubtitlePosition = number;

// ==================== TYPES ====================

interface Stream {
    name: string;
    title?: string;
    url?: string;
    embed?: string;
    infoHash?: string;
    magnet?: string;
    magnetLink?: string;
    description?: string;
}
export interface ExtendedMediaPlayerProps extends MediaPlayerProps {
    streams?: Stream[];
    currentStreamIndex?: number;
    onStreamChange?: (index: number) => void;
}

export interface SubtitleSource {
    fileId?: string;
    url?: string;
    language?: string;
    label: string;
}

export interface DownloadResponse {
    link: string;
}

// ==================== HOOKS ====================

export const usePlayerState = () => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isBuffering, setIsBuffering] = useState(true);
    const [isReady, setIsReady] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [dragPosition, setDragPosition] = useState(0);

    return {
        isPlaying, setIsPlaying,
        currentTime, setCurrentTime,
        duration, setDuration,
        isBuffering, setIsBuffering,
        isReady, setIsReady,
        isDragging, setIsDragging,
        dragPosition, setDragPosition
    };
};

export const useSubtitleState = () => {
    const [currentSubtitle, setCurrentSubtitle] = useState('');
    const [parsedSubtitles, setParsedSubtitles] = useState<any[]>([]);
    const [isLoadingSubtitles, setIsLoadingSubtitles] = useState(false);

    return {
        currentSubtitle, setCurrentSubtitle,
        parsedSubtitles, setParsedSubtitles,
        isLoadingSubtitles, setIsLoadingSubtitles
    };
};

export const useUIState = () => {
    const [showControls, setShowControls] = useState(true);
    const [preventAutoHide, setPreventAutoHide] = useState(false);

    return {
        showControls, setShowControls,
        preventAutoHide, setPreventAutoHide
    };
};

export const usePlayerSettings = (initialSettings?: PlaybackSettings) => {
    const [isMuted, setIsMuted] = useState(initialSettings?.isMuted ?? false);
    const [playbackSpeed, setPlaybackSpeed] = useState(initialSettings?.playbackSpeed ?? 1.0);
    const [selectedSubtitle, setSelectedSubtitle] = useState(
        initialSettings?.subtitleMode === 'custom' ? initialSettings.subtitleIndex : -1
    );
    const [selectedAudioTrack, setSelectedAudioTrack] = useState(initialSettings?.audioTrackIndex ?? -1);

    return {
        isMuted, setIsMuted,
        playbackSpeed, setPlaybackSpeed,
        selectedSubtitle, setSelectedSubtitle,
        selectedAudioTrack, setSelectedAudioTrack
    };
};

export const useEnhancedPlayerSettings = (initialSettings?: PlaybackSettings) => {
    const baseSettings = usePlayerSettings(initialSettings);
    const [subtitleDelay, setSubtitleDelay] = useState(initialSettings?.subtitleDelay ?? 0);
    const [subtitlePosition, setSubtitlePosition] = useState<number>(initialSettings?.subtitlePosition ?? 0);

    return {
        ...baseSettings,
        subtitleDelay,
        setSubtitleDelay,
        subtitlePosition,
        setSubtitlePosition
    };
};

export const useTimers = () => {
    const timersRef = useRef<{
        hideControls: ReturnType<typeof setTimeout> | null;
        buffering: ReturnType<typeof setTimeout> | null;
        contentFitLabel: ReturnType<typeof setTimeout> | null;
        progressDebounce: ReturnType<typeof setTimeout> | null;
        seekDebounce: ReturnType<typeof setTimeout> | null;
        bufferingTimeout: ReturnType<typeof setTimeout> | null;
        doubleTap: ReturnType<typeof setTimeout> | null;
    }>({
        hideControls: null,
        buffering: null,
        contentFitLabel: null,
        progressDebounce: null,
        seekDebounce: null,
        bufferingTimeout: null,
        doubleTap: null
    });

    const clearTimer = useCallback((timerName: keyof typeof timersRef.current) => {
        if (timersRef.current[timerName]) {
            clearTimeout(timersRef.current[timerName]!);
            timersRef.current[timerName] = null;
        }
    }, []);

    const setTimer = useCallback((
        timerName: keyof typeof timersRef.current,
        callback: () => void,
        delay: number
    ) => {
        clearTimer(timerName);
        timersRef.current[timerName] = setTimeout(callback, delay);
    }, [clearTimer]);

    const clearAllTimers = useCallback(() => {
        Object.keys(timersRef.current).forEach(key => {
            clearTimer(key as keyof typeof timersRef.current);
        });
    }, [clearTimer]);

    return { clearTimer, setTimer, clearAllTimers };
};

export const usePlayerAnimations = () => {
    const controlsOpacity = useRef(new Animated.Value(1)).current;
    const bufferOpacity = useRef(new Animated.Value(1)).current;
    const contentFitLabelOpacity = useRef(new Animated.Value(0)).current;

    return { controlsOpacity, bufferOpacity, contentFitLabelOpacity };
};

// ==================== UTILITIES ====================

export const loadSubtitle = async (
    subtitle: SubtitleSource,
    openSubtitlesClient?: any
): Promise<any[]> => {
    let subtitleContent = '';

    if (subtitle.fileId && openSubtitlesClient) {
        const response = await openSubtitlesClient.downloadSubtitle(String(subtitle.fileId));

        if ('error' in response || ('status' in response && response.status !== 200)) {
            throw new Error(response.message || 'Download failed');
        }

        const downloadResponse = response as DownloadResponse;
        if (!downloadResponse.link) {
            throw new Error('No download link');
        }

        const subResponse = await fetch(downloadResponse.link);
        if (!subResponse.ok) {
            throw new Error(`HTTP ${subResponse.status}`);
        }
        subtitleContent = await subResponse.text();
    } else if (subtitle.url && !subtitle.url.includes('opensubtitles.org')) {
        const response = await fetch(subtitle.url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        subtitleContent = await response.text();
    } else {
        throw new Error('No valid subtitle source');
    }

    return parseSubtitleFile(subtitleContent);
};

export const findActiveSubtitle = (
    currentTime: number,
    parsedSubtitles: any[]
): string => {
    if (parsedSubtitles.length === 0) return '';
    const active = parsedSubtitles.find(
        sub => currentTime >= sub.start && currentTime <= sub.end
    );
    return active?.text || '';
};

const subtitlePrefixEndCache = new WeakMap<object, number[]>();

export const findActiveSubtitleWithDelay = (
    currentTime: number,
    parsedSubtitles: any[],
    delay: number = 0
): string => {
    if (parsedSubtitles.length === 0) return '';
    const adjustedTime = currentTime + (delay / 1000);
    let prefixMaxEnds = subtitlePrefixEndCache.get(parsedSubtitles);
    if (!prefixMaxEnds) {
        let maxEnd = Number.NEGATIVE_INFINITY;
        prefixMaxEnds = parsedSubtitles.map(subtitle => {
            maxEnd = Math.max(maxEnd, subtitle.end);
            return maxEnd;
        });
        subtitlePrefixEndCache.set(parsedSubtitles, prefixMaxEnds);
    }

    let low = 0;
    let high = prefixMaxEnds.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (prefixMaxEnds[middle] >= adjustedTime) high = middle;
        else low = middle + 1;
    }

    const subtitle = parsedSubtitles[low];
    return subtitle && subtitle.start <= adjustedTime && subtitle.end >= adjustedTime
        ? subtitle.text || ''
        : '';
};

export const hideControls = (
    setShowControls: (show: boolean) => void,
    controlsOpacity: Animated.Value
) => {
    controlsOpacity.stopAnimation();
    Animated.timing(controlsOpacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true
    }).start(({ finished }) => {
        if (finished) setShowControls(false);
    });
};

export const calculateSliderValues = (
    isDragging: boolean,
    dragPosition: number,
    currentTime: number,
    duration: number
) => {
    const displayTime = isDragging ? dragPosition * duration : currentTime;
    const sliderValue = isDragging ? dragPosition : (duration > 0 ? currentTime / duration : 0);
    return { displayTime, sliderValue };
};

export const performSeek = (seconds: number, duration: number): number => {
    if (duration <= 0) return 0;
    return Math.max(0, Math.min(duration, seconds));
};

export const calculateProgress = (currentTime: number, duration: number): number => {
    if (duration <= 0) return 0;
    return Math.min((currentTime / duration) * 100, 100);
};

export const handleSubtitleError = (error: any) => {
    console.error('Subtitle load error:', error);
    showAlert("Subtitle Error", `Failed to load: ${error.message}`);
};

export const handlePlaybackError = (error: any, message: string = "Unable to load the video") => {
    console.error('Playback error:', error);
    showAlert("Playback Error", message);
};

// ==================== MENU ACTION BUILDERS ====================

export const buildSettingsActions = (currentSpeed: number): MenuAction[] => {
    const speedActions = CONSTANTS.PLAYBACK_SPEEDS.map(speed => ({
        id: `speed-${speed}`,
        title: `${speed}x`,
        state: currentSpeed === speed ? ('on' as const) : undefined,
    }));

    return [
        {
            id: 'settings-playback-speed',
            title: 'Playback Speed',
            image: Platform.select({ ios: 'speedometer', default: undefined }),
            subactions: speedActions,
        }
    ];
};

export const buildSubtitlePositionActions = (currentPosition: SubtitlePosition): MenuAction[] => {
    const positions = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    return positions.map(pos => ({
        id: `position-${pos}`,
        title: pos === 0 ? 'Default' : `+${pos}`,
        state: currentPosition === pos ? ('on' as const) : undefined,
    }));
};

export const buildSubtitleDelayActions = (currentDelay: number): MenuAction[] => {
    const delays = [-15000, -14000, -13000, -12000, -11000, -10000, -9000, -8000, -7000, -6000, -5000, -4000, -3000, -2000, -1500, -1000, -750, -500, -250, -100, 0, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000, 14000, 15000];
    return delays.map(delayMs => {
        const delaySec = delayMs / 1000;
        const isDefault = delayMs === 0;
        const prefix = delayMs > 0 ? '+' : '';
        return {
            id: `delay_${delayMs}`,
            title: isDefault ? 'Default' : `${prefix}${delaySec.toFixed(Math.abs(delaySec) < 1 ? 2 : 1)}s`,
            state: currentDelay === delayMs ? ('on' as const) : undefined,
        };
    });
};

export const buildSubtitleActions = (
    subtitles: SubtitleSource[],
    selectedCustomIndex: number,
    availableEmbeddedTracks: any[],
    subtitlePosition: SubtitlePosition,
    subtitleDelay: number,
    selectedEmbeddedIndex: number = -1
): MenuAction[] => {
    const noneSelected = selectedCustomIndex === -1 && selectedEmbeddedIndex === -1;

    const offAction: MenuAction = {
        id: 'subtitle-track-off',
        title: 'Off · No subtitles',
        state: noneSelected ? ('on' as const) : undefined,
    };

    const embeddedActions: MenuAction[] = availableEmbeddedTracks.map((track, i) => ({
        id: `subtitle-track-embedded-${i}`,
        title: `${track.label || track.name || `Track ${i + 1}`} · ${track.language ? track.language.toUpperCase() : 'Embedded'}`,
        state: selectedEmbeddedIndex === i ? ('on' as const) : undefined,
    }));

    const customActions: MenuAction[] = subtitles.map((sub, i) => ({
        id: `subtitle-track-custom-${i}`,
        title: `${sub.label} · ${sub.language ? `OpenSubtitles · ${sub.language.toUpperCase()}` : 'OpenSubtitles'}`,
        state: selectedCustomIndex === i && selectedEmbeddedIndex === -1 ? ('on' as const) : undefined,
    }));

    const trackActions: MenuAction[] = [offAction, ...embeddedActions, ...customActions];
    const positionActions = buildSubtitlePositionActions(subtitlePosition);
    const delayActions = buildSubtitleDelayActions(subtitleDelay);

    return [
        {
            id: 'subtitle-tracks',
            title: 'Tracks',
            image: Platform.select({ ios: 'text.bubble', default: undefined }),
            subactions: trackActions,
        },
        {
            id: 'subtitle-position',
            title: 'Position',
            image: Platform.select({ ios: 'arrow.up.and.down', default: undefined }),
            subactions: positionActions,
        },
        {
            id: 'subtitle-delay',
            title: 'Sync',
            image: Platform.select({ ios: 'clock', default: undefined }),
            subactions: delayActions,
        }
    ];
};

export const buildSubtitleActionsLegacy = (
    subtitles: SubtitleSource[],
    selectedIndex: number,
    useCustomSubtitles: boolean,
    availableSubtitleTracks: any[],
    subtitlePosition: SubtitlePosition,
    subtitleDelay: number,
    selectedTextTrackId: number = -1
): MenuAction[] => {
    const noneSelected = selectedIndex === -1 && selectedTextTrackId === -1;

    const offAction: MenuAction = {
        id: 'subtitle-track-off',
        title: 'Off',
        state: noneSelected ? ('on' as const) : undefined,
    };

    const customActions: MenuAction[] = useCustomSubtitles
        ? subtitles.map((sub, i) => ({
            id: `subtitle-track-${i}`,
            title: `${sub.label} · ${sub.language ? `OpenSubtitles · ${sub.language.toUpperCase()}` : 'OpenSubtitles'}`,
            state: selectedIndex === i && selectedTextTrackId === -1 ? ('on' as const) : undefined,
        }))
        : [];

    const embeddedActions: MenuAction[] = availableSubtitleTracks.map((track, i) => {
        const offsetIndex = subtitles.length + i;
        return {
            id: `subtitle-track-${offsetIndex}`,
            title: `${track.label || track.name || `Track ${i + 1}`}${track.language ? ` · ${track.language.toUpperCase()}` : ''}`,
            state: selectedTextTrackId === i ? ('on' as const) : undefined,
        };
    });

    const trackActions: MenuAction[] = [offAction, ...customActions, ...embeddedActions];
    const positionActions = buildSubtitlePositionActions(subtitlePosition);
    const delayActions = buildSubtitleDelayActions(subtitleDelay);

    return [
        {
            id: 'subtitle-tracks',
            title: 'Tracks',
            image: Platform.select({ ios: 'text.bubble', default: undefined }),
            subactions: trackActions,
        },
        {
            id: 'subtitle-position',
            title: 'Position',
            image: Platform.select({ ios: 'arrow.up.and.down', default: undefined }),
            subactions: positionActions,
        },
        {
            id: 'subtitle-delay',
            title: 'Sync',
            image: Platform.select({ ios: 'clock', default: undefined }),
            subactions: delayActions,
        }
    ];
};

export const buildStreamActions = (streams: Stream[], currentIndex: number): MenuAction[] => {
    return streams.map((stream, index) => {
        const name = stream.name || "";
        const title = stream.title || stream.description || "";
        const quality = extractQuality(name, title);
        const size = extractSize(title);
        const source = extractSource(title);
        const videoCodec = extractVideoCodec(title);
        const audioCodec = extractAudioCodec(title);
        const hdr = extractHDR(title);
        const audioChannels = extractAudioCodec(title);

        const parts: string[] = [];
        if (quality) parts.push(quality);
        if (size) parts.push(size);
        if (hdr) parts.push(hdr);
        if (audioCodec) parts.push(audioCodec);
        if (audioChannels) parts.push(audioChannels);
        if (source) parts.push(source);
        if (videoCodec) parts.push(videoCodec);

        const displayName = parts.length > 0 ? parts.join(" • ") : name;

        return {
            id: `stream-${index}`,
            title: `${displayName} · ${name}`,
            image: Platform.select({ ios: 'play.circle', default: undefined }),
            state: index === currentIndex ? ('on' as const) : 'off',
            attributes: { disabled: false },
        };
    });
};

export const buildAudioActions = (audioTracks: any[], selectedTrackId: number) => {
    return audioTracks.map((track) => ({
        id: `audio-${track.id}`,
        title: track.label || track.name || `Track ${track.id}`,
        state: selectedTrackId === track.id ? ('on' as const) : undefined,
    }));
};

// ==================== COMPONENTS ====================

export const WaitingLobby: React.FC<{
    hasStartedPlaying: boolean;
    opacity: Animated.Value;
    error?: boolean;
}> = ({ hasStartedPlaying, opacity, error }) => {
    if (hasStartedPlaying || error) return null;
    return (
        <Animated.View style={[styles.bufferingContainer, { opacity }]} pointerEvents="none">
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.bufferingText}>{"Loading..."}</Text>
        </Animated.View>
    );
};

export const ArtworkBackground: React.FC<{
    artwork?: string;
    isBuffering: boolean;
    hasStartedPlaying?: boolean;
    error?: boolean;
}> = ({ artwork, isBuffering, hasStartedPlaying = true, error }) => {
    if (!artwork || hasStartedPlaying || error) return null;
    return (
        <View style={styles.artworkContainer}>
            <Image source={{ uri: artwork }} style={styles.artworkImage} resizeMode="cover" />
            <View style={styles.artworkOverlay} />
            {isBuffering && (
                <View style={styles.artworkLoadingOverlay}>
                    <ActivityIndicator size="large" color="#FFFFFF" />
                    <Text style={styles.bufferingText}>Loading...</Text>
                </View>
            )}
        </View>
    );
};

export const SubtitleDisplay: React.FC<{
    subtitle: string;
    position?: SubtitlePosition;
    error?: boolean;
}> = ({ subtitle, position = 0, error }) => {
    if (!subtitle || error) return null;

    const getPositionStyle = (): any => {
        const baseBottom = 25;
        const offsetPerLevel = 5;
        return { top: undefined, bottom: baseBottom + (position * offsetPerLevel) };
    };

    return (
        <View style={[styles.subtitleContainer, getPositionStyle()]} pointerEvents="none">
            <View style={styles.subtitleBackground}>
                <BlurView intensity={60} tint="light" style={styles.blurView}>
                    <LinearGradient
                        colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0.6)']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.gradientOverlay}
                    >
                        <Text style={styles.subtitleText}>{subtitle}</Text>
                    </LinearGradient>
                </BlurView>
            </View>
        </View>
    );
};

export const CenterControls: React.FC<{
    isPlaying: boolean;
    isReady: boolean;
    isBuffering: boolean;
    onPlayPause: () => void;
    onSkipBackward: () => void;
    onSkipForward: () => void;
}> = ({ isPlaying, isReady, isBuffering, onPlayPause, onSkipBackward, onSkipForward }) => {
    if (!isReady) return null;

    return (
        <View pointerEvents="box-none" style={styles.centerControls}>
            <NativeButton variant="text" style={styles.skipButton} onPress={onSkipBackward} accessibilityLabel="Skip backward" seedColor="#ffffff">
                <GlassView glassEffectStyle="clear" style={styles.glassIcon}>
                    <MaterialIcons name="replay-10" size={36} color={"#ffffff"} />
                </GlassView>
            </NativeButton>

            {isBuffering ? (
                <GlassView glassEffectStyle="clear" style={styles.glassIcon}>
                    <View style={styles.bufferingButton}>
                        <ActivityIndicator size="large" color="#ffffff" />
                    </View>
                </GlassView>
            ) : (
                <GlassView glassEffectStyle="clear" style={styles.glassIcon}>
                    <NativeButton variant="text" style={styles.playButton} onPress={onPlayPause} accessibilityLabel={isPlaying ? 'Pause' : 'Play'} seedColor="#ffffff">
                        <Ionicons name={isPlaying ? "pause" : "play"} size={60} color="#ffffff" />
                    </NativeButton>
                </GlassView>
            )}

            <NativeButton variant="text" style={styles.skipButton} onPress={onSkipForward} accessibilityLabel="Skip forward" seedColor="#ffffff">
                <GlassView glassEffectStyle="clear" style={styles.glassIcon}>
                    <MaterialIcons name="forward-30" size={36} color={"#ffffff"} />
                </GlassView>
            </NativeButton>
        </View>
    );
};

export const ProgressBar: React.FC<{
    torrentInfoHash?: string;
    currentTime: number;
    duration: number;
    sliderValue: number;
    isReady: boolean;
    onValueChange: (value: number) => void;
    onSlidingStart: () => void;
    onSlidingComplete: (value: number) => void;
    showSpeed?: boolean;
    playbackSpeed?: number;
}> = ({ torrentInfoHash, currentTime, duration, sliderValue, isReady, onValueChange, onSlidingStart, onSlidingComplete }) => {
    const [reduceTransparency, setReduceTransparency] = useState(false);

    useEffect(() => {
        let isMounted = true;
        const subscription = AccessibilityInfo.addEventListener(
            'reduceTransparencyChanged',
            setReduceTransparency
        );

        AccessibilityInfo.isReduceTransparencyEnabled()
            .then((enabled) => {
                if (isMounted) setReduceTransparency(enabled);
            })
            .catch((error: unknown) => {
                console.warn('Failed to check reduced transparency for player controls:', error);
            });

        return () => {
            isMounted = false;
            subscription.remove();
        };
    }, []);

    const progressContent = (
        <View style={styles.sliderRow}>
            <Text style={styles.timeText}>{formatTime(currentTime)}</Text>
            <NativeProgressSlider
                value={sliderValue}
                isReady={isReady}
                onValueChange={onValueChange}
                onSlidingStart={onSlidingStart}
                onSlidingComplete={onSlidingComplete}
            />
            <Text style={styles.timeText}>{formatTime(duration)}</Text>
        </View>
    );

    return (
        <View pointerEvents="box-none" style={styles.bottomControls}>
            {torrentInfoHash && <TorrentPlaybackStats infoHash={torrentInfoHash} />}
            <View pointerEvents="box-none" style={[styles.progressContainerWithMargin, torrentInfoHash ? { paddingTop: 2 } : undefined]}>
                {reduceTransparency ? (
                    <View pointerEvents="box-none" style={[styles.glassContainer, styles.solidGlassSurface]}>
                        {progressContent}
                    </View>
                ) : (
                    <GlassView pointerEvents="box-none" glassEffectStyle="clear" style={styles.glassContainer}>
                        {progressContent}
                    </GlassView>
                )}
            </View>
        </View>
    );
};

export const SeekFeedback: React.FC<{
    show: boolean;
    direction: 'forward' | 'backward';
    seconds: number;
}> = React.memo(({ show, direction, seconds }) => {
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const scaleAnim = useRef(new Animated.Value(0.8)).current;

    useEffect(() => {
        if (show) {
            Animated.parallel([
                Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
                Animated.spring(scaleAnim, { toValue: 1, tension: 100, friction: 8, useNativeDriver: true })
            ]).start(() => {
                setTimeout(() => {
                    Animated.parallel([
                        Animated.timing(fadeAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
                        Animated.timing(scaleAnim, { toValue: 0.8, duration: 300, useNativeDriver: true })
                    ]).start();
                }, 800);
            });
        }
    }, [show, fadeAnim, scaleAnim]);

    if (!show) return null;

    return (
        <Animated.View
            style={[
                styles.seekFeedback,
                {
                    opacity: fadeAnim,
                    transform: [{ scale: scaleAnim }],
                    left: direction === 'backward' ? '20%' : undefined,
                    right: direction === 'forward' ? '20%' : undefined,
                }
            ]}
            pointerEvents="none"
        >
            <View style={styles.seekFeedbackContent}>
                <Ionicons name={direction === 'forward' ? 'play-forward' : 'play-back'} size={32} color="white" />
                <Text style={styles.seekFeedbackText}>{seconds}s</Text>
            </View>
        </Animated.View>
    );
});

export const ErrorDisplay: React.FC<{
    error: string | null;
    onBack: () => void;
    onRetry?: () => void;
}> = ({ error, onBack, onRetry }) => {
    const { colors } = useTheme();
    if (!error) return null;
    return (
        <View style={styles.errorContainer}>
            <MaterialIcons name="error-outline" size={64} color={colors.danger} />
            <Text style={styles.errorTitle}>Playback Error</Text>
            <Text style={styles.errorText}>{error}</Text>
        </View>
    );
};

export const PlayerLoadingScreen: React.FC<{
    title: string;
    message?: string;
    torrentInfoHash?: string;
    onBack: () => void;
}> = ({ title, message, torrentInfoHash, onBack }) => {
    const { colors } = useTheme();
    const torrentStats = useTorrentPreparationStats(torrentInfoHash);

    return (
        <View style={styles.playerLoadingOverlay} pointerEvents="box-none">
            <View style={styles.topControls}>
                <NativeButton
                    variant="text"
                    style={styles.backButton}
                    onPress={onBack}
                    accessibilityLabel="Go back"
                    seedColor="#ffffff"
                >
                    <Ionicons name="chevron-back" size={28} color="white" />
                </NativeButton>
                <View style={styles.titleContainer}>
                    <Text style={styles.titleText} numberOfLines={1}>{title}</Text>
                </View>
            </View>
            <View style={styles.playerLoadingContent}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={[styles.playerLoadingMessage, { color: '#FFFFFF' }]}>
                    {torrentStats || message || 'Loading stream. Please wait...'}
                </Text>
            </View>
        </View>
    );
};

// ==================== BRIGHTNESS / VOLUME OVERLAY ====================

const GESTURE_SENSITIVITY = 250;

export const BrightnessVolumeOverlay: React.FC<{
    brightness: number;
    volume: number;
    onBrightnessChange: (value: number) => void;
    onVolumeChange: (value: number) => void;
}> = ({ brightness, volume, onBrightnessChange, onVolumeChange }) => {
    const leftPillOpacity = useRef(new Animated.Value(0)).current;
    const rightPillOpacity = useRef(new Animated.Value(0)).current;

    const brightnessAnim = useRef(new Animated.Value(brightness)).current;
    const volumeAnim = useRef(new Animated.Value(volume)).current;

    const brightnessRef = useRef(brightness);
    const volumeRef = useRef(volume);
    brightnessRef.current = brightness;
    volumeRef.current = volume;

    // ── State for displaying percentage text ─────────────────────────────────
    const [brightnessPercent, setBrightnessPercent] = useState(Math.round(brightness * 100));
    const [volumePercent, setVolumePercent] = useState(Math.round(volume * 100));

    const leftLastDy = useRef(0);
    const rightLastDy = useRef(0);

    const hideLeftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hideRightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showPill = (pillOpacity: Animated.Value) => {
        Animated.timing(pillOpacity, {
            toValue: 1,
            duration: 150,
            useNativeDriver: true,
        }).start();
    };

    const schedulePillHide = (
        pillOpacity: Animated.Value,
        timerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>
    ) => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            Animated.timing(pillOpacity, {
                toValue: 0,
                duration: 300,
                useNativeDriver: true,
            }).start();
        }, 800);
    };

    // ── Left zone: brightness ────────────────────────────────────────────────
    const leftPanResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: () => {
                leftLastDy.current = 0;
                showPill(leftPillOpacity);
            },
            onPanResponderMove: (_, g) => {
                const deltaDy = g.dy - leftLastDy.current;
                leftLastDy.current = g.dy;

                const delta = -(deltaDy / GESTURE_SENSITIVITY);
                const next = Math.max(0, Math.min(1, brightnessRef.current + delta));
                brightnessAnim.setValue(next);
                onBrightnessChange(next);
                setBrightnessPercent(Math.round(next * 100));
                showPill(leftPillOpacity);
                if (hideLeftTimer.current) clearTimeout(hideLeftTimer.current);
            },
            onPanResponderRelease: () => {
                schedulePillHide(leftPillOpacity, hideLeftTimer);
            },
            onPanResponderTerminate: () => {
                schedulePillHide(leftPillOpacity, hideLeftTimer);
            },
        })
    ).current;

    // ── Right zone: volume ───────────────────────────────────────────────────
    const rightPanResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: () => {
                rightLastDy.current = 0;
                showPill(rightPillOpacity);
            },
            onPanResponderMove: (_, g) => {
                const deltaDy = g.dy - rightLastDy.current;
                rightLastDy.current = g.dy;

                const delta = -(deltaDy / GESTURE_SENSITIVITY);
                const next = Math.max(0, Math.min(1, volumeRef.current + delta));
                volumeAnim.setValue(next);
                onVolumeChange(next);
                setVolumePercent(Math.round(next * 100));
                showPill(rightPillOpacity);
                if (hideRightTimer.current) clearTimeout(hideRightTimer.current);
            },
            onPanResponderRelease: () => {
                schedulePillHide(rightPillOpacity, hideRightTimer);
            },
            onPanResponderTerminate: () => {
                schedulePillHide(rightPillOpacity, hideRightTimer);
            },
        })
    ).current;

    useEffect(() => {
        brightnessAnim.setValue(brightness);
        setBrightnessPercent(Math.round(brightness * 100));
    }, [brightness]);

    useEffect(() => {
        volumeAnim.setValue(volume);
        setVolumePercent(Math.round(volume * 100));
    }, [volume]);

    const barFill = (anim: Animated.Value) =>
        anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

    return (
        <>
            {/* ── Left touch zone: brightness ── */}
            <View style={styles.gestureZoneLeft} {...leftPanResponder.panHandlers}>
                <Animated.View style={[styles.gesturePill, { opacity: leftPillOpacity }]}>
                    <Ionicons
                        name={brightness < 0.15 ? 'sunny-outline' : 'sunny'}
                        size={16}
                        color="#fff"
                        style={styles.pillIcon}
                    />
                    <View style={styles.pillTrack}>
                        <Animated.View style={[styles.pillFill, { height: barFill(brightnessAnim) }]} />
                    </View>
                    <Text style={styles.pillPercent}>{brightnessPercent}%</Text>
                </Animated.View>
            </View>

            {/* ── Right touch zone: volume ── */}
            <View style={styles.gestureZoneRight} {...rightPanResponder.panHandlers}>
                <Animated.View style={[styles.gesturePill, { opacity: rightPillOpacity }]}>
                    <Ionicons
                        name={volume === 0 ? 'volume-mute' : volume < 0.4 ? 'volume-low' : 'volume-high'}
                        size={16}
                        color="#fff"
                        style={styles.pillIcon}
                    />
                    <View style={styles.pillTrack}>
                        <Animated.View style={[styles.pillFill, { height: barFill(volumeAnim) }]} />
                    </View>
                    <Text style={styles.pillPercent}>{volumePercent}%</Text>
                </Animated.View>
            </View>
        </>
    );
};
