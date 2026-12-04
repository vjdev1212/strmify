import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { TouchableOpacity, Animated, Platform } from "react-native";
import Video, { OnLoadData, OnProgressData, VideoRef, OnBufferData, ResizeMode, SelectedTrack, OnPlaybackStateChangedData } from "react-native-video";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { NativeButton } from "@vjdev1212/media-ui-kit";
import { MenuView } from '@expo/ui/community/menu';
import type { MenuComponentRef } from '@expo/ui/community/menu';
import { WebMenu } from "@vjdev1212/media-ui-kit";
import { styles } from "../coreplayer/styles";
import {
    usePlayerState,
    useSubtitleState,
    useUIState,
    useEnhancedPlayerSettings,
    useTimers,
    usePlayerAnimations,
    hideControls,
    CONSTANTS,
    loadSubtitle,
    handleSubtitleError,
    findActiveSubtitleWithDelay,
    performSeek,
    buildSettingsActions,
    buildSubtitleActionsLegacy,
    buildAudioActions,
    buildStreamActions,
    calculateSliderValues,
    ArtworkBackground,
    SubtitleDisplay,
    CenterControls,
    ProgressBar,
    PlayerLoadingScreen,
    SubtitleSource,
    SubtitlePosition,
    ErrorDisplay,
    ExtendedMediaPlayerProps
} from "../coreplayer";
import { View, Text } from '@vjdev1212/media-ui-kit';
import { GlassView } from 'expo-glass-effect';
import { SkipBanner } from "../introdb/skipBanner";
import { useIntroDB } from "../introdb/useIntroDb";
import { isPictureInPictureSupported } from "@/utils/MediaPlayer";
import type { PlaybackSettings } from "../coreplayer/models";

// Menu wrapper component - uses WebMenu on web, MenuView on native
const MenuWrapper: React.FC<any> = (props) => {
    if (Platform.OS === 'web') {
        return <WebMenu {...props} />;
    }
    return (
        <View
            collapsable={false}
            onTouchStartCapture={props.onOpenMenu}
            style={props.style}
        >
            <MenuView
                {...props}
                colorScheme="dark"
                style={undefined}
            />
        </View>
    );
};


export const MediaPlayer: React.FC<ExtendedMediaPlayerProps> = ({
    videoUrl,
    title,
    isLoadingStream = false,
    loadingMessage,
    torrentInfoHash,
    torrentFileName,
    back: onBack,
    resumePlaybackSettings,
    pictureInPictureEnabled = true,
    artwork,
    poster,
    subtitles = [],
    openSubtitlesClient,
    updateProgress,
    onPlaybackError,
    streams = [],
    currentStreamIndex = 0,
    onStreamChange,
    tvShow
}) => {
    const videoRef = useRef<VideoRef>(null);
    const shouldAutoHideControls = useRef(true);
    const isSeeking = useRef(false);
    const isHideControlsScheduled = useRef(false);
    const controlsDismissedByTap = useRef(false);
    const controlsVisibleRef = useRef(true);
    const wasPlayingBeforeSeek = useRef(false);
    const lastKnownTimeRef = useRef<number>(0);
    const restoredResumeKeyRef = useRef<string | null>(null);
    const hasReportedErrorRef = useRef(false);
    const seekTimeoutRef = useRef<any>(null);
    const progressUpdateTimerRef = useRef<any>(null);

    // Use common hooks
    const playerState = usePlayerState();
    const subtitleState = useSubtitleState();
    const uiState = useUIState();
    const settings = useEnhancedPlayerSettings(resumePlaybackSettings);
    const timers = useTimers();
    const animations = usePlayerAnimations();

    // Extract stable references from hooks to avoid dependency issues
    const setShowControls = uiState.setShowControls;
    const controlsOpacity = animations.controlsOpacity;
    const bufferOpacity = animations.bufferOpacity;
    const contentFitLabelOpacity = animations.contentFitLabelOpacity;
    const clearTimer = timers.clearTimer;
    const setTimer = timers.setTimer;
    const clearAllTimers = timers.clearAllTimers;

    useEffect(() => {
        if (isLoadingStream) {
            playerState.setIsReady(false);
            playerState.setIsBuffering(true);
            restoredResumeKeyRef.current = null;
        }
    }, [isLoadingStream, playerState.setIsReady, playerState.setIsBuffering]);

    const audioMenuRef = useRef<MenuComponentRef>(null);
    const subtitleMenuRef = useRef<MenuComponentRef>(null);
    const settingsMenuRef = useRef<MenuComponentRef>(null);
    const streamMenuRef = useRef<MenuComponentRef>(null);

    // Local state
    const [contentFit, setContentFit] = useState<ResizeMode>(
        resumePlaybackSettings?.contentFit === 'contain'
            ? ResizeMode.CONTAIN
            : resumePlaybackSettings?.contentFit === 'stretch'
                ? ResizeMode.STRETCH
                : ResizeMode.COVER
    );
    const [showContentFitLabel, setShowContentFitLabel] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const isPausedRef = useRef(false);
    const [videoError, setVideoError] = useState<string | null>(null);
    const [availableAudioTracks, setAvailableAudioTracks] = useState<any[]>([]);
    const [availableTextTracks, setAvailableTextTracks] = useState<any[]>([]);
    const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(
        resumePlaybackSettings?.audioTrackIndex ?? -1
    );
    const [selectedTextTrack, setSelectedTextTrack] = useState<number>(
        resumePlaybackSettings?.subtitleMode === 'embedded' ? resumePlaybackSettings.subtitleIndex : -1
    );
    const [useEmbeddedSubtitles, setUseEmbeddedSubtitles] = useState(
        resumePlaybackSettings?.subtitleMode === 'embedded'
    );

    isPausedRef.current = isPaused;

    const playbackSettings = useMemo<PlaybackSettings>(() => ({
        isMuted: settings.isMuted,
        playbackSpeed: settings.playbackSpeed,
        contentFit: contentFit === ResizeMode.CONTAIN
            ? 'contain'
            : contentFit === ResizeMode.STRETCH
                ? 'stretch'
                : 'cover',
        audioTrackIndex: selectedAudioTrack,
        subtitleMode: useEmbeddedSubtitles
            ? 'embedded'
            : settings.selectedSubtitle >= 0
                ? 'custom'
                : 'off',
        subtitleIndex: useEmbeddedSubtitles ? selectedTextTrack : settings.selectedSubtitle,
        subtitlePosition: settings.subtitlePosition,
        subtitleDelay: settings.subtitleDelay
    }), [
        settings.isMuted,
        settings.playbackSpeed,
        settings.selectedSubtitle,
        settings.subtitlePosition,
        settings.subtitleDelay,
        contentFit,
        selectedAudioTrack,
        useEmbeddedSubtitles,
        selectedTextTrack
    ]);
    const playbackSettingsRef = useRef(playbackSettings);
    playbackSettingsRef.current = playbackSettings;
    const resumePositionSeconds = resumePlaybackSettings?.positionSeconds ?? 0;

    const useCustomSubtitles = subtitles.length > 0 && !useEmbeddedSubtitles;
    const canUsePictureInPicture =
        pictureInPictureEnabled && isPictureInPictureSupported();

    const showControlsTemporarily = useCallback(() => {
        controlsDismissedByTap.current = false;
        controlsVisibleRef.current = true;
        setShowControls(true);
        controlsOpacity.stopAnimation();
        Animated.timing(controlsOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();

        clearTimer('hideControls');
        isHideControlsScheduled.current = false;

        if (shouldAutoHideControls.current) {
            isHideControlsScheduled.current = true;
            setTimer('hideControls', () => {
                if (shouldAutoHideControls.current) {
                    controlsVisibleRef.current = false;
                    hideControls(setShowControls, controlsOpacity);
                }
                isHideControlsScheduled.current = false;
            }, CONSTANTS.CONTROLS_AUTO_HIDE_DELAY);
        }
    }, [controlsOpacity, clearTimer, setTimer, setShowControls]);

    useEffect(() => {
        lastKnownTimeRef.current = playerState.currentTime;
    }, [playerState.currentTime]);

    const progressOnUnmountRef = useRef({ updateProgress, duration: playerState.duration });
    progressOnUnmountRef.current = { updateProgress, duration: playerState.duration };

    // Callback or duration changes must not cancel the active seek-unlock timer.
    useEffect(() => {
        return () => {
            const latest = progressOnUnmountRef.current;
            if (latest.updateProgress) {
                latest.updateProgress({
                    positionSeconds: lastKnownTimeRef.current,
                    durationSeconds: latest.duration,
                    playbackSettings: playbackSettingsRef.current
                });
            }
            clearAllTimers();
            if (seekTimeoutRef.current) {
                clearTimeout(seekTimeoutRef.current);
            }
            if (progressUpdateTimerRef.current) {
                clearInterval(progressUpdateTimerRef.current);
            }
        };
    }, [clearAllTimers]);

    // Load custom subtitles (OpenSubtitles)
    useEffect(() => {
        if (!useCustomSubtitles || settings.selectedSubtitle < 0 || settings.selectedSubtitle >= subtitles.length) {
            if (!useEmbeddedSubtitles) {
                subtitleState.setParsedSubtitles([]);
                subtitleState.setCurrentSubtitle('');
            }
            return;
        }

        let isMounted = true;

        const loadSub = async () => {
            subtitleState.setIsLoadingSubtitles(true);
            try {
                const parsed = await loadSubtitle(subtitles[settings.selectedSubtitle] as SubtitleSource, openSubtitlesClient);
                if (isMounted) {
                    subtitleState.setParsedSubtitles(parsed);
                }
            } catch (error: any) {
                if (isMounted) {
                    handleSubtitleError(error);
                    subtitleState.setParsedSubtitles([]);
                }
            } finally {
                if (isMounted) {
                    subtitleState.setIsLoadingSubtitles(false);
                    subtitleState.setCurrentSubtitle('');
                }
            }
        };

        loadSub();

        return () => {
            isMounted = false;
        };
    }, [settings.selectedSubtitle, subtitles, openSubtitlesClient, useCustomSubtitles, useEmbeddedSubtitles]);

    // Update subtitle display with delay support
    useEffect(() => {
        if (!useCustomSubtitles || subtitleState.parsedSubtitles.length === 0) {
            if (!useEmbeddedSubtitles) {
                subtitleState.setCurrentSubtitle('');
            }
            return;
        }

        const text = findActiveSubtitleWithDelay(
            playerState.currentTime,
            subtitleState.parsedSubtitles,
            settings.subtitleDelay
        );
        subtitleState.setCurrentSubtitle(text);
    }, [subtitleState.parsedSubtitles, playerState.currentTime, settings.subtitleDelay, useCustomSubtitles, useEmbeddedSubtitles, subtitleState.setCurrentSubtitle]);

    // Playback position update interval
    useEffect(() => {
        if (!updateProgress || !playerState.isReady || playerState.duration <= 0) return;

        progressUpdateTimerRef.current = setInterval(() => {
            if (lastKnownTimeRef.current > 0 && playerState.duration > 0) {
                updateProgress({
                    positionSeconds: lastKnownTimeRef.current,
                    durationSeconds: playerState.duration,
                    playbackSettings: playbackSettingsRef.current
                });
            }
        }, 1 * 60 * 1000);

        return () => {
            if (progressUpdateTimerRef.current) {
                clearInterval(progressUpdateTimerRef.current);
            }
        };
    }, [playerState.isReady, playerState.duration, updateProgress]);

    useEffect(() => {
        if (!updateProgress || !playerState.isReady || playerState.currentTime <= 1 || playerState.duration <= 0) {
            return;
        }
        updateProgress({
            positionSeconds: lastKnownTimeRef.current,
            durationSeconds: playerState.duration,
            playbackSettings
        });
    }, [playbackSettings, playerState.isReady, playerState.duration, updateProgress]);

    // Keep controls visible while transitioning to a paused state, while allowing the active hide timer to finish.
    useEffect(() => {
        if (!playerState.isReady || !isPaused || controlsDismissedByTap.current) return;

        controlsOpacity.stopAnimation();
        controlsOpacity.setValue(1);
        controlsVisibleRef.current = true;
        setShowControls(true);
    }, [controlsOpacity, isPaused, playerState.isReady, setShowControls]);

    useEffect(() => {
        if (playerState.isReady && !isPaused && uiState.showControls && !controlsDismissedByTap.current) {
            showControlsTemporarily();
        }
    }, [isPaused, playerState.isReady, showControlsTemporarily, uiState.showControls]);

    useEffect(() => {
        playerState.setIsPlaying(playerState.isReady && !isPaused);
    }, [isPaused, playerState.isReady, playerState.setIsPlaying]);

    const showContentFitLabelTemporarily = useCallback(() => {
        setShowContentFitLabel(true);
        Animated.timing(contentFitLabelOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();

        clearTimer('contentFitLabel');
        setTimer('contentFitLabel', () => {
            Animated.timing(contentFitLabelOpacity, { toValue: 0, duration: 300, useNativeDriver: true })
                .start(() => setShowContentFitLabel(false));
        }, CONSTANTS.CONTENT_FIT_LABEL_DELAY);
    }, [contentFitLabelOpacity, clearTimer, setTimer]);

    // Video event handlers
    const handleLoad = useCallback((data: OnLoadData) => {
        playerState.setIsReady(true);
        playerState.setDuration(data.duration);
        playerState.setIsBuffering(false);
        setVideoError(null);
        hasReportedErrorRef.current = false;

        console.log('OnLoad Data', data);

        Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();

        const resumeKey = `${videoUrl}:${resumePositionSeconds}`;
        if (
            resumePositionSeconds > 0 &&
            data.duration > 0 &&
            Number.isFinite(data.duration) &&
            restoredResumeKeyRef.current !== resumeKey
        ) {
            const resumeTime = Math.min(resumePositionSeconds, data.duration);
            restoredResumeKeyRef.current = resumeKey;
            isSeeking.current = true;
            wasPlayingBeforeSeek.current = false;
            videoRef.current?.seek(resumeTime);
            playerState.setCurrentTime(resumeTime);
            lastKnownTimeRef.current = resumeTime;
            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
            seekTimeoutRef.current = setTimeout(() => {
                isSeeking.current = false;
            }, 500);
        }

        if (data.audioTracks && Array.isArray(data.audioTracks) && data.audioTracks.length > 0) {
            setAvailableAudioTracks(data.audioTracks);
            if (selectedAudioTrack < 0 || selectedAudioTrack >= data.audioTracks.length) {
                setSelectedAudioTrack(0);
                settings.setSelectedAudioTrack(0);
            }
        }
        if (data.textTracks && Array.isArray(data.textTracks) && data.textTracks.length > 0) {
            setAvailableTextTracks(data.textTracks);
            if (useEmbeddedSubtitles && selectedTextTrack >= data.textTracks.length) {
                setSelectedTextTrack(-1);
                setUseEmbeddedSubtitles(false);
            }
        }
    }, [bufferOpacity, playerState, selectedAudioTrack, selectedTextTrack, useEmbeddedSubtitles, settings, videoUrl, resumePositionSeconds]);

    const handleAudioTracks = useCallback((data: { audioTracks: any[] }) => {
        if (data.audioTracks && Array.isArray(data.audioTracks) && data.audioTracks.length > 0) {
            setAvailableAudioTracks(data.audioTracks);
            if (selectedAudioTrack < 0 || selectedAudioTrack >= data.audioTracks.length) {
                setSelectedAudioTrack(0);
                settings.setSelectedAudioTrack(0);
            }
        }
    }, [selectedAudioTrack, settings]);

    const handleTextTracks = useCallback((data: { textTracks: any[] }) => {
        if (data.textTracks && Array.isArray(data.textTracks) && data.textTracks.length > 0) {
            setAvailableTextTracks(data.textTracks);
            if (useEmbeddedSubtitles && selectedTextTrack >= data.textTracks.length) {
                setSelectedTextTrack(-1);
                setUseEmbeddedSubtitles(false);
            }
        }
    }, [selectedTextTrack, useEmbeddedSubtitles]);

    const handleProgress = useCallback((data: OnProgressData) => {
        if (!playerState.isDragging && !isSeeking.current) {
            if (!isPausedRef.current && data.currentTime > playerState.currentTime && playerState.isBuffering) {
                playerState.setIsBuffering(false);
                Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();
            }
            playerState.setCurrentTime(data.currentTime);
        }
    }, [bufferOpacity, playerState]);

    const handlePlaybackStateChanged = useCallback((data: OnPlaybackStateChangedData) => {
        playerState.setIsPlaying(data.isPlaying);
    }, [playerState]);

    const handleBuffer = useCallback((data: OnBufferData) => {
        if (!data.isBuffering || (!isSeeking.current && !playerState.isDragging)) {
            playerState.setIsBuffering(data.isBuffering);
            Animated.timing(bufferOpacity, {
                toValue: data.isBuffering ? 1 : 0,
                duration: 200,
                useNativeDriver: true
            }).start();
        }
    }, [bufferOpacity, playerState]);

    const handleError = useCallback((error: any) => {
        playerState.setIsBuffering(false);
        playerState.setIsReady(false);

        if (onPlaybackError && !hasReportedErrorRef.current) {
            hasReportedErrorRef.current = true;
            const errorMessage = error?.error?.message || error?.message || 'Unable to load video';
            onPlaybackError({ error: errorMessage });
            setIsPaused(true);
        } else if (!onPlaybackError) {
            const errorMessage = error?.error?.message || error?.message || 'Unable to load video. The file may be corrupted or in an unsupported format.';
            setVideoError(errorMessage);
            setIsPaused(true);
        }
    }, [onPlaybackError, playerState]);

    const handleLoadStart = useCallback(() => {
        if (!isSeeking.current && !playerState.isReady) {
            playerState.setIsBuffering(true);
            Animated.timing(bufferOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
        }
    }, [bufferOpacity, playerState]);

    const handleEnd = useCallback(() => {
        setIsPaused(true);
        playerState.setIsPlaying(false);
    }, [playerState]);

    const handlePictureInPicture = useCallback(() => {
        videoRef.current?.enterPictureInPicture();
    }, []);

    const handleRestorePictureInPicture = useCallback(() => {
        videoRef.current?.restoreUserInterfaceForPictureInPictureStopCompleted(true);
    }, []);

    const seekTo = useCallback((seconds: number) => {
        if (!playerState.isReady || playerState.duration <= 0 || !videoRef.current) return;

        if (seekTimeoutRef.current) {
            clearTimeout(seekTimeoutRef.current);
        }

        const clampedTime = performSeek(seconds, playerState.duration);

        wasPlayingBeforeSeek.current = !isPaused;

        if (!isPaused) {
            setIsPaused(true);
        }

        playerState.setIsBuffering(true);
        Animated.timing(bufferOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();

        isSeeking.current = true;

        videoRef.current.seek(clampedTime);
        playerState.setCurrentTime(clampedTime);

        seekTimeoutRef.current = setTimeout(() => {
            isSeeking.current = false;
            playerState.setIsBuffering(false);
            Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();

            if (wasPlayingBeforeSeek.current) {
                setIsPaused(false);
            }
        }, 300);

        showControlsTemporarily();
    }, [playerState, isPaused, showControlsTemporarily, bufferOpacity]);

    // ---- IntroDB segment skipping ----
    const { activeSegment, skip: skipSegment } = useIntroDB({
        imdbId: tvShow?.imdbId ?? null,
        season: tvShow?.season ?? null,
        episode: tvShow?.episode ?? null,
        currentTime: playerState.currentTime,
        onSkip: seekTo,
    });

    const togglePlayPause = useCallback(() => {
        if (!playerState.isReady) return;
        const nextPaused = playerState.isBuffering ? !isPausedRef.current : playerState.isPlaying;
        isPausedRef.current = nextPaused;
        setIsPaused(nextPaused);
        playerState.setIsPlaying(!nextPaused);
        showControlsTemporarily();
    }, [playerState, showControlsTemporarily]);

    const skipTime = useCallback((seconds: number) => {
        if (!playerState.isReady) return;
        seekTo(playerState.currentTime + seconds);
    }, [playerState.currentTime, seekTo, playerState.isReady]);

    const cycleContentFit = useCallback(() => {
        const currentIndex = CONSTANTS.RN_VIDEO_CONTENT_FIT_OPTIONS.indexOf(contentFit);
        setContentFit(CONSTANTS.RN_VIDEO_CONTENT_FIT_OPTIONS[(currentIndex + 1) % CONSTANTS.CONTENT_FIT_OPTIONS.length]);
        showContentFitLabelTemporarily();
        showControlsTemporarily();
    }, [contentFit, showControlsTemporarily, showContentFitLabelTemporarily]);

    const handleOverlayPress = useCallback(() => {
        shouldAutoHideControls.current = true;
        clearTimer('hideControls');
        isHideControlsScheduled.current = false;

        if (controlsVisibleRef.current) {
            controlsDismissedByTap.current = true;
            controlsVisibleRef.current = false;
            hideControls(setShowControls, controlsOpacity);
        } else {
            controlsVisibleRef.current = true;
            showControlsTemporarily();
        }
    }, [clearTimer, showControlsTemporarily, controlsOpacity, setShowControls]);

    const handleSliderChange = useCallback((value: number) => {
        if (!playerState.isReady || playerState.duration <= 0) return;
        playerState.setIsDragging(true);
        playerState.setDragPosition(value);
    }, [playerState]);

    const handleSliderComplete = useCallback((value: number) => {
        if (playerState.isReady && playerState.duration > 0 && videoRef.current) {
            if (seekTimeoutRef.current) {
                clearTimeout(seekTimeoutRef.current);
            }

            const newTime = value * playerState.duration;
            wasPlayingBeforeSeek.current = !isPaused;

            if (!isPaused) {
                setIsPaused(true);
            }

            playerState.setIsBuffering(true);
            Animated.timing(bufferOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();

            isSeeking.current = true;

            videoRef.current.seek(newTime);
            playerState.setCurrentTime(newTime);

            seekTimeoutRef.current = setTimeout(() => {
                isSeeking.current = false;

                if (wasPlayingBeforeSeek.current) {
                    setIsPaused(false);
                } else {
                    playerState.setIsBuffering(false);
                    Animated.timing(bufferOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();
                }
            }, 150);
        }
        playerState.setIsDragging(false);
    }, [playerState, isPaused, bufferOpacity]);

    const handlePlaybackSpeedSelect = useCallback((speed: number) => {
        settings.setPlaybackSpeed(speed);
        showControlsTemporarily();
    }, [showControlsTemporarily, settings]);

    // Unchanged — still uses offset-index scheme matching buildSubtitleActionsLegacy ids
    const handleSubtitleTrackSelect = useCallback((index: number) => {
        if (index === -1) {
            settings.setSelectedSubtitle(-1);
            setSelectedTextTrack(-1);
            setUseEmbeddedSubtitles(false);
            subtitleState.setParsedSubtitles([]);
            subtitleState.setCurrentSubtitle('');
        } else if (index < subtitles.length) {
            settings.setSelectedSubtitle(index);
            setSelectedTextTrack(-1);
            setUseEmbeddedSubtitles(false);
        } else {
            const embeddedIndex = index - subtitles.length;
            settings.setSelectedSubtitle(-1);
            setSelectedTextTrack(embeddedIndex);
            setUseEmbeddedSubtitles(true);
            subtitleState.setParsedSubtitles([]);
            subtitleState.setCurrentSubtitle('');
        }
    }, [subtitles.length, settings, subtitleState]);

    const handleSubtitlePositionSelect = useCallback((position: SubtitlePosition) => {
        settings.setSubtitlePosition(position);
        showControlsTemporarily();
    }, [settings, showControlsTemporarily]);

    const handleSubtitleDelaySelect = useCallback((delayMs: number) => {
        settings.setSubtitleDelay(delayMs);
        showControlsTemporarily();
    }, [settings, showControlsTemporarily]);

    const handleAudioSelect = useCallback((index: number) => {
        settings.setSelectedAudioTrack(index);
        setSelectedAudioTrack(index);
    }, [settings]);

    const handleStreamSelect = useCallback((index: number) => {
        if (onStreamChange) {
            onStreamChange(index);
        }
        showControlsTemporarily();
    }, [onStreamChange, showControlsTemporarily]);

    const getContentFitIcon = useCallback((): "fit-screen" | "crop" | "fullscreen" => {
        switch (contentFit) {
            case ResizeMode.CONTAIN: return 'fit-screen';
            case ResizeMode.COVER: return 'crop';
            case ResizeMode.STRETCH: return 'fullscreen';
            default: return 'crop';
        }
    }, [contentFit]);

    const adaptTextTracks = useCallback((tracks: any[]): any[] => {
        if (!tracks || !Array.isArray(tracks)) return [];
        return tracks.map((track, index) => ({
            ...track,
            id: track.index ?? index,
            label: track.title || track.language || `Track ${index + 1}`,
            language: track.language,
            name: track.title || track.language || `Track ${index + 1}`
        }));
    }, []);

    const adaptAudioTracks = useCallback((tracks: any[]): any[] => {
        if (!tracks || !Array.isArray(tracks)) return [];
        return tracks.map((track, index) => ({
            ...track,
            id: track.index ?? index,
            label: track.title || track.language || `Track ${index + 1}`,
            language: track.language,
            name: track.title || track.language || `Track ${index + 1}`
        }));
    }, []);

    const settingsActions = useMemo(() => buildSettingsActions(settings.playbackSpeed), [settings.playbackSpeed]);

    // Uses buildSubtitleActionsLegacy — offset-index ids, handleSubtitleTrackSelect(number) unchanged
    const subtitleActions = useMemo(() => {
        const adaptedTracks = adaptTextTracks(availableTextTracks);
        let currentSelection = -1;
        if (useEmbeddedSubtitles && selectedTextTrack >= 0) {
            currentSelection = subtitles.length + selectedTextTrack;
        } else if (!useEmbeddedSubtitles && settings.selectedSubtitle >= 0) {
            currentSelection = settings.selectedSubtitle;
        }
        return buildSubtitleActionsLegacy(
            subtitles as SubtitleSource[],
            currentSelection,
            !useEmbeddedSubtitles,
            adaptedTracks,
            settings.subtitlePosition,
            settings.subtitleDelay,
            selectedTextTrack
        );
    }, [subtitles, settings.selectedSubtitle, useEmbeddedSubtitles, availableTextTracks, settings.subtitlePosition, settings.subtitleDelay, selectedTextTrack, adaptTextTracks]);

    const audioActions = useMemo(() => {
        const adaptedTracks = adaptAudioTracks(availableAudioTracks);
        return buildAudioActions(adaptedTracks, selectedAudioTrack);
    }, [availableAudioTracks, selectedAudioTrack, adaptAudioTracks]);

    const streamActions = useMemo(() => buildStreamActions(streams, currentStreamIndex), [streams, currentStreamIndex]);

    const { displayTime, sliderValue } = useMemo(() => calculateSliderValues(
        playerState.isDragging,
        playerState.dragPosition,
        playerState.currentTime,
        playerState.duration
    ), [playerState.isDragging, playerState.dragPosition, playerState.currentTime, playerState.duration]);

    const handleBack = useCallback(() => {
        setIsPaused(true);
        clearAllTimers();
        controlsOpacity.stopAnimation();
        onBack({
            message: '',
            positionSeconds: lastKnownTimeRef.current,
            durationSeconds: playerState.duration,
            playbackSettings: playbackSettingsRef.current,
            player: "native"
        });
    }, [playerState.duration, onBack, clearAllTimers, controlsOpacity]);

    const handleRetry = useCallback(() => {
        setVideoError(null);
        hasReportedErrorRef.current = false;
        playerState.setIsReady(false);
        playerState.setIsBuffering(true);
        if (videoRef.current) {
            videoRef.current.seek(0);
        }
        setIsPaused(false);
    }, [playerState]);

    // Unchanged — parses numeric ids from "subtitle-track-{N}" as before
    const handleMenuOpen = useCallback(() => {
        shouldAutoHideControls.current = false;
        clearTimer('hideControls');
        controlsOpacity.stopAnimation();
        controlsOpacity.setValue(1);
        controlsVisibleRef.current = true;
        setShowControls(true);
    }, [clearTimer, controlsOpacity, setShowControls]);

    const handleMenuClose = useCallback(() => {
        if (shouldAutoHideControls.current) return;
        shouldAutoHideControls.current = true;
        showControlsTemporarily();
    }, [showControlsTemporarily]);

    const handleMenuAction = useCallback((id: string) => {
        try {
            if (id.startsWith('speed-')) {
                const speed = parseFloat(id.split('-')[1]);
                if (!isNaN(speed)) handlePlaybackSpeedSelect(speed);
            } else if (id === 'subtitle-track-off') {
                handleSubtitleTrackSelect(-1);
            } else if (id.startsWith('subtitle-track-')) {
                const index = parseInt(id.split('subtitle-track-')[1]);
                if (!isNaN(index)) handleSubtitleTrackSelect(index);
            } else if (id.startsWith('position-')) {
                const position = parseInt(id.split('-')[1]);
                if (!isNaN(position)) handleSubtitlePositionSelect(position);
            } else if (id.startsWith('delay_')) {
                const delayMs = parseInt(id.replace('delay_', ''));
                if (!isNaN(delayMs)) handleSubtitleDelaySelect(delayMs);
            } else if (id.startsWith('audio-')) {
                const index = parseInt(id.split('-')[1]);
                if (!isNaN(index)) handleAudioSelect(index);
            } else if (id.startsWith('stream-')) {
                const index = parseInt(id.split('-')[1]);
                if (!isNaN(index)) handleStreamSelect(index);
            }
        } finally {
            handleMenuClose();
        }
    }, [handlePlaybackSpeedSelect, handleSubtitleTrackSelect, handleSubtitlePositionSelect, handleSubtitleDelaySelect, handleAudioSelect, handleStreamSelect, handleMenuClose, subtitles.length]);

    const handleWebAction = useCallback((id: string) => handleMenuAction(id), [handleMenuAction]);
    const handleNativeAction = useCallback(({ nativeEvent }: any) => handleMenuAction(nativeEvent.event), [handleMenuAction]);

    const handleMuteToggle = useCallback(() => {
        settings.setIsMuted(!settings.isMuted);
        showControlsTemporarily();
    }, [settings, showControlsTemporarily]);

    const handleSliderStart = useCallback(() => {
        playerState.setIsDragging(true);
        showControlsTemporarily();
    }, [showControlsTemporarily, playerState]);

    const handleSkipBackward = useCallback(() => skipTime(-10), [skipTime]);
    const handleSkipForward = useCallback(() => skipTime(30), [skipTime]);

    const goToFullscreen = useCallback(async () => {
        videoRef.current?.presentFullscreenPlayer();
        showControlsTemporarily();
    }, [showControlsTemporarily]);

    const videoSelectedTextTrack: SelectedTrack | undefined = useMemo(() => {
        if (useEmbeddedSubtitles && selectedTextTrack >= 0) {
            return { type: 'index', value: selectedTextTrack } as SelectedTrack;
        }
        return undefined;
    }, [useEmbeddedSubtitles, selectedTextTrack]);
    const videoSource = useMemo(() => ({
        uri: videoUrl,
        metadata: {
            title,
            subtitle: tvShow ? `Season ${tvShow.season} \u00b7 Episode ${tvShow.episode}` : 'Strmify',
            imageUri: poster || undefined,
        },
    }), [videoUrl, title, poster, tvShow?.season, tvShow?.episode]);
    const videoSelectedAudioTrack: SelectedTrack | undefined = useMemo(() => (
        selectedAudioTrack >= 0 ? { type: 'index', value: selectedAudioTrack } as SelectedTrack : undefined
    ), [selectedAudioTrack]);

    if (videoError) {
        return (
            <ErrorDisplay
                error={videoError}
                onBack={handleBack}
                onRetry={handleRetry}
            />
        );
    }

    return (
        <View style={styles.container}>
            {!isLoadingStream && videoUrl ? (
                <Video
                    ref={videoRef}
                    source={videoSource}
                    style={styles.video}
                    paused={isPaused}
                    muted={settings.isMuted}
                    rate={settings.playbackSpeed}
                    resizeMode={contentFit}
                    onLoad={handleLoad}
                    onProgress={handleProgress}
                    onPlaybackStateChanged={handlePlaybackStateChanged}
                    onBuffer={handleBuffer}
                    onError={handleError}
                    onLoadStart={handleLoadStart}
                    onEnd={handleEnd}
                    onAudioTracks={handleAudioTracks}
                    onTextTracks={handleTextTracks}
                    progressUpdateInterval={250}
                    selectedAudioTrack={videoSelectedAudioTrack}
                    selectedTextTrack={videoSelectedTextTrack}
                    controls={false}
                    showNotificationControls
                    enterPictureInPictureOnLeave={pictureInPictureEnabled}
                    onRestoreUserInterfaceForPictureInPictureStop={handleRestorePictureInPicture}
                    playInBackground={false}
                    playWhenInactive={false}
                    allowsExternalPlayback={true}
                />
            ) : null}

            <ArtworkBackground
                artwork={artwork}
                isBuffering={false}
                hasStartedPlaying={!isLoadingStream && playerState.isReady}
            />

            {!isLoadingStream && playerState.isReady ? (
                <TouchableOpacity style={styles.touchArea} activeOpacity={1} onPress={handleOverlayPress} />
            ) : null}

            {useCustomSubtitles && subtitleState.currentSubtitle && (
                <SubtitleDisplay
                    subtitle={subtitleState.currentSubtitle}
                    position={settings.subtitlePosition}
                />
            )}

            {/* IntroDB skip banner */}
            {tvShow && (
                <SkipBanner
                    activeSegment={activeSegment}
                    onSkip={skipSegment}
                />
            )}

            {!isLoadingStream && playerState.isReady && uiState.showControls && (
                <Animated.View style={[styles.controlsOverlay, { opacity: controlsOpacity }]} pointerEvents="box-none">
                    <View pointerEvents="box-none" style={styles.topControls}>
                        <NativeButton variant="text" style={styles.backButton} onPress={handleBack} accessibilityLabel="Go back" seedColor="#ffffff">
                            <Ionicons name="chevron-back" size={28} color="white" />
                        </NativeButton>

                        <View pointerEvents="none" style={styles.titleContainer}>
                          <View style={styles.titleRow}>
                            <Text style={[styles.titleText, { flexShrink: 1 }]} numberOfLines={1}>{title}</Text>
                          </View>
                          {torrentFileName && <Text style={styles.torrentFileName} numberOfLines={1}>{torrentFileName}</Text>}
                        </View>

                        <GlassView pointerEvents="box-none" glassEffectStyle="clear" style={styles.topRightControls}>
                            {canUsePictureInPicture && playerState.isReady && (
                                <NativeButton variant="text" style={styles.controlButton} onPress={handlePictureInPicture} accessibilityLabel="Picture in picture" seedColor="#ffffff">
                                    <MaterialIcons name="picture-in-picture-alt" size={24} color="white" />
                                </NativeButton>
                            )}

                            {streams.length > 1 && (
                                <MenuWrapper
                                    style={{ zIndex: 1000 }}
                                    ref={streamMenuRef}
                                    title="Select Stream"
                                    onPressAction={Platform.OS === 'web' ? handleWebAction : handleNativeAction}
                                    actions={streamActions}
                                    shouldOpenOnLongPress={false}
                                    onOpenMenu={handleMenuOpen}
                                    onCloseMenu={handleMenuClose}
                                >
                                    <TouchableOpacity style={styles.controlButton} onPress={() => {
                                        if (Platform.OS === 'android') streamMenuRef.current?.show();
                                    }}>
                                        <MaterialIcons name="ondemand-video" size={24} color="white" />
                                    </TouchableOpacity>
                                </MenuWrapper>
                            )}

                            <NativeButton variant="text" style={styles.controlButton} onPress={handleMuteToggle} accessibilityLabel={settings.isMuted ? "Unmute" : "Mute"} seedColor="#ffffff">
                                <Ionicons name={settings.isMuted ? "volume-mute" : "volume-high"} size={24} color="white" />
                            </NativeButton>
                            <NativeButton variant="text" style={styles.controlButton} onPress={cycleContentFit} accessibilityLabel="Change video aspect ratio" seedColor="#ffffff">
                                <MaterialIcons name={getContentFitIcon()} size={24} color="white" />
                            </NativeButton>

                            {availableAudioTracks.length > 0 && (
                                <MenuWrapper
                                    style={{ zIndex: 1000 }}
                                    title="Audio Track"
                                    ref={audioMenuRef}
                                    onPressAction={Platform.OS === 'web' ? handleWebAction : handleNativeAction}
                                    actions={audioActions}
                                    shouldOpenOnLongPress={false}
                                    onOpenMenu={handleMenuOpen}
                                    onCloseMenu={handleMenuClose}
                                >
                                    <TouchableOpacity style={styles.controlButton} onPress={() => {
                                        if (Platform.OS === 'android') audioMenuRef.current?.show();
                                    }}>
                                        <MaterialIcons name="multitrack-audio" size={24} color="white" />
                                    </TouchableOpacity>
                                </MenuWrapper>
                            )}

                            {(subtitles.length > 0 || availableTextTracks.length > 0) && (
                                <MenuWrapper
                                    style={{ zIndex: 1000 }}
                                    title="Subtitles"
                                    ref={subtitleMenuRef}
                                    onPressAction={Platform.OS === 'web' ? handleWebAction : handleNativeAction}
                                    actions={subtitleActions}
                                    shouldOpenOnLongPress={false}
                                    onOpenMenu={handleMenuOpen}
                                    onCloseMenu={handleMenuClose}
                                >
                                    <TouchableOpacity style={styles.controlButton} onPress={() => {
                                        if (Platform.OS === 'android') subtitleMenuRef.current?.show();
                                    }}>
                                        <MaterialIcons name="closed-caption" size={24} color="white" />
                                    </TouchableOpacity>
                                </MenuWrapper>
                            )}

                            <MenuWrapper
                                style={{ zIndex: 1000 }}
                                title="Settings"
                                ref={settingsMenuRef}
                                onPressAction={Platform.OS === 'web' ? handleWebAction : handleNativeAction}
                                actions={settingsActions}
                                shouldOpenOnLongPress={false}
                                onOpenMenu={handleMenuOpen}
                                onCloseMenu={handleMenuClose}
                            >
                                <TouchableOpacity style={styles.controlButton} onPress={() => {
                                    if (Platform.OS === 'android') settingsMenuRef.current?.show();
                                }}>
                                    <MaterialIcons name="settings" size={24} color="white" />
                                </TouchableOpacity>
                            </MenuWrapper>
                        </GlassView>
                    </View>

                    <CenterControls
                        isPlaying={playerState.isPlaying}
                        isReady={playerState.isReady}
                        isBuffering={playerState.isBuffering}
                        onPlayPause={togglePlayPause}
                        onSkipBackward={handleSkipBackward}
                        onSkipForward={handleSkipForward}
                    />

                    {playerState.isReady && (
                        <ProgressBar
                            torrentInfoHash={torrentInfoHash}
                            currentTime={displayTime}
                            duration={playerState.duration}
                            sliderValue={sliderValue}
                            isReady={playerState.isReady}
                            onValueChange={handleSliderChange}
                            onSlidingStart={handleSliderStart}
                            onSlidingComplete={handleSliderComplete}
                            showSpeed={settings.playbackSpeed !== 1.0}
                            playbackSpeed={settings.playbackSpeed}
                        />
                    )}
                </Animated.View>
            )}

            {(isLoadingStream || !playerState.isReady) && (
                <PlayerLoadingScreen
                    title={title}
                    message={loadingMessage}
                    torrentInfoHash={torrentInfoHash}
                    onBack={handleBack}
                />
            )}
        </View>
    );
};
