import OpenSubtitlesClient, { SubtitleResult } from "@/clients/opensubtitles";
import type { PlaybackSettings, Subtitle } from "@/components/coreplayer/models";
import { StorageKeys, storageService } from "@/utils/StorageService";
import {
  getPlatformSpecificPlayers,
  Players
} from "@/utils/MediaPlayer";
import { showAlert } from "@/utils/platform";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, Linking, View, Text, StyleSheet, StatusBar, Pressable, BackHandler } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { rqbitClient, torrentInfoHash, torrentSource } from "@/clients/rqbit";
import { samePlaybackMedia } from '@/utils/PlaybackResume';
import * as ScreenOrientation from 'expo-screen-orientation';

interface PlaybackPositionEvent {
  positionSeconds: number;
  durationSeconds: number;
  playbackSettings?: PlaybackSettings;
}

interface PlaybackErrorEvent {
  error?: unknown;
  message?: unknown;
  code?: string | number;
}

const getPlaybackErrorMessage = (event: PlaybackErrorEvent): string => {
  if (typeof event.error === 'string' && event.error.trim()) return event.error.trim();
  if (
    event.error &&
    typeof event.error === 'object' &&
    'message' in event.error &&
    typeof event.error.message === 'string' &&
    event.error.message.trim()
  ) {
    return event.error.message.trim();
  }
  if (typeof event.message === 'string' && event.message.trim()) return event.message.trim();
  return 'The selected stream could not be played.';
};

interface BackEvent {
  message: string;
  code?: string;
  positionSeconds: number;
  durationSeconds: number;
  playbackSettings?: PlaybackSettings;
  player: "native" | "ksplayer",
}

interface WatchHistoryItem {
  torrentFileName?: string;
  title: string;
  videoUrl: string;
  streamInfoHash?: string;
  streamFileIdx?: number;
  imdbid: string;
  tmdbid?: string;
  type: string;
  season: string;
  episode: string;
  positionSeconds: number;
  durationSeconds: number;
  playbackSettings?: PlaybackSettings;
  artwork: string;
  timestamp: number;
}

interface Stream {
  name: string;
  title?: string;
  url?: string;
  embed?: string;
  infoHash?: string;
  magnet?: string;
  magnetLink?: string;
  description?: string;
  fileIdx?: number;
  sources?: string[];
}

const isTorrentStream = (stream: Stream): boolean => !!torrentSource(stream) && (
  !stream.url || stream.url.startsWith('magnet:') || /\.torrent(?:$|[?#])/i.test(stream.url)
);

const WATCH_HISTORY_KEY = StorageKeys.WATCH_HISTORY_KEY;
const MAX_HISTORY_ITEMS = 30;
const DEFAULT_MEDIA_PLAYER_KEY = StorageKeys.DEFAULT_MEDIA_PLAYER_KEY;

const firstParamValue = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const parseStreams = (serializedStreams: string): Stream[] => {
  const trimmedStreams = serializedStreams.trim();
  if (!trimmedStreams.startsWith('[')) {
    throw new Error('Stream data is not a JSON array');
  }

  const parsed: unknown = JSON.parse(trimmedStreams);
  if (
    !Array.isArray(parsed) ||
    parsed.some((stream) => !stream || typeof stream !== 'object' || typeof stream.name !== 'string')
  ) {
    throw new Error('Stream data has an invalid format');
  }
  return parsed as Stream[];
};

const parsePositiveNumberParam = (value: string | string[] | undefined): number => {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsedValue = Number(rawValue);
  return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : 0;
};

const isContentFit = (value: unknown): value is PlaybackSettings['contentFit'] =>
  value === 'contain' || value === 'cover' || value === 'stretch';

const isSubtitleMode = (value: unknown): value is PlaybackSettings['subtitleMode'] =>
  value === 'off' || value === 'custom' || value === 'embedded';

const parsePlaybackSettingsParam = (
  value: string | string[] | undefined
): PlaybackSettings | undefined => {
  const rawValue = Array.isArray(value) ? value[0] : value;
  if (!rawValue) return undefined;

  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Expected an object');
    }
    const value = parsed as Record<string, unknown>;
    if (
      typeof value.isMuted !== 'boolean' ||
      typeof value.playbackSpeed !== 'number' ||
      !Number.isFinite(value.playbackSpeed) ||
      value.playbackSpeed <= 0 ||
      value.playbackSpeed > 2 ||
      !isContentFit(value.contentFit) ||
      typeof value.audioTrackIndex !== 'number' ||
      !Number.isInteger(value.audioTrackIndex) ||
      value.audioTrackIndex < -1 ||
      !isSubtitleMode(value.subtitleMode) ||
      typeof value.subtitleIndex !== 'number' ||
      !Number.isInteger(value.subtitleIndex) ||
      value.subtitleIndex < -1 ||
      typeof value.subtitlePosition !== 'number' ||
      !Number.isFinite(value.subtitlePosition) ||
      typeof value.subtitleDelay !== 'number' ||
      !Number.isFinite(value.subtitleDelay) ||
      (
        value.positionSeconds !== undefined &&
        (
          typeof value.positionSeconds !== 'number' ||
          !Number.isFinite(value.positionSeconds) ||
          value.positionSeconds < 0
        )
      )
    ) {
      throw new Error('Invalid playback settings');
    }
    return {
      positionSeconds: typeof value.positionSeconds === 'number' ? value.positionSeconds : undefined,
      isMuted: value.isMuted,
      playbackSpeed: value.playbackSpeed,
      contentFit: value.contentFit,
      audioTrackIndex: value.audioTrackIndex,
      subtitleMode: value.subtitleMode,
      subtitleIndex: value.subtitleIndex,
      subtitlePosition: value.subtitlePosition,
      subtitleDelay: value.subtitleDelay
    };
  } catch (error) {
    console.warn('Ignoring invalid playback settings in continue watching:', error);
    return undefined;
  }
};
const SUBTITLE_LANGUAGES_KEY = StorageKeys.SUBTITLE_LANGUAGES_KEY;


const MediaPlayerScreen: React.FC = () => {
  const router = useRouter();
  const { colors } = useTheme();

  const {
    streams: streamsParam,
    streamDataKey: streamDataKeyParam,
    selectedStreamIndex,
    videoUrl: directVideoUrl,
    streamInfoHash: streamInfoHashParam,
    streamFileIdx: streamFileIdxParam,
    title,
    tmdbid,
    imdbid,
    type,
    season,
    episode,
    positionSeconds: watchHistoryPositionSeconds,
    playbackSettings: playbackSettingsParam
  } = useLocalSearchParams();

  const [subtitles, setSubtitles] = useState<Subtitle[]>([]);
  const [isLoadingSubtitles, setIsLoadingSubtitles] = useState(true);
  const [openSubtitlesClient, setOpenSubtitlesClient] = useState<OpenSubtitlesClient | null>(null);
  const parsedPlaybackSettings = parsePlaybackSettingsParam(playbackSettingsParam);
  const resumePositionSeconds =
    parsedPlaybackSettings?.positionSeconds ?? parsePositiveNumberParam(watchHistoryPositionSeconds);
  const historyInfoHash = firstParamValue(streamInfoHashParam);
  const requestedHistoryFileIdx = Number.parseInt(firstParamValue(streamFileIdxParam) ?? '', 10);
  const historyFileIdx = Number.isInteger(requestedHistoryFileIdx) && requestedHistoryFileIdx >= 0
    ? requestedHistoryFileIdx
    : undefined;
  const resumePlaybackSettings = parsedPlaybackSettings
    ? { ...parsedPlaybackSettings, positionSeconds: resumePositionSeconds }
    : resumePositionSeconds > 0
      ? {
          positionSeconds: resumePositionSeconds,
          isMuted: false,
          playbackSpeed: 1,
          contentFit: 'cover' as const,
          audioTrackIndex: -1,
          subtitleMode: 'off' as const,
          subtitleIndex: -1,
          subtitlePosition: 0,
          subtitleDelay: 0
        }
      : undefined;
  const isLocalDownload = String(imdbid ?? '').startsWith('rqbit:');
  const artwork = isLocalDownload ? '' : `https://images.metahub.space/background/medium/${imdbid}/img`;
  const poster = isLocalDownload ? '' : `https://images.metahub.space/poster/medium/${imdbid}/img`;

  const [streams, setStreams] = useState<Stream[]>([]);
  const [currentStreamIndex, setCurrentStreamIndex] = useState<number>(0);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [isLoadingStream, setIsLoadingStream] = useState<boolean>(true);
  const [streamError, setStreamError] = useState<string>('');
  const [players, setPlayers] = useState<{ name: string; scheme: string; encodeUrl: boolean }[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [isTorrent, setIsTorrent] = useState<boolean>(false);
  const [currentTorrentFileIdx, setCurrentTorrentFileIdx] = useState<number | undefined>();
  const [torrentFileName, setTorrentFileName] = useState<string>();
  const [currentTorrentInfoHash, setCurrentTorrentInfoHash] = useState<string>();
  const streamRequest = useRef(0);
  const exiting = useRef(false);
  const [isExiting, setIsExiting] = useState(false);
  const externalReturnTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const releaseTorrent = useRef<(() => Promise<void>) | null>(null);
  const clearPlaybackTorrent = useCallback(() => {
    const release = releaseTorrent.current;
    releaseTorrent.current = null;
    if (release) void release().catch(() => {
      showAlert('Torrent cache', 'Unable to pause the cached stream. It will be retried when you next prepare a torrent.');
    });
  }, []);

  const requestExit = useCallback(() => {
    if (exiting.current) return;
    exiting.current = true;
    streamRequest.current += 1;
    clearTimeout(externalReturnTimer.current);
    setIsExiting(true);
  }, []);

  useEffect(() => {
    if (!isExiting) return;
    // Commit the player unmount before removing its landscape native screen.
    clearPlaybackTorrent();
    const frame = requestAnimationFrame(() => {
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)');
    });
    return () => cancelAnimationFrame(frame);
  }, [isExiting, router, clearPlaybackTorrent]);

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      requestExit();
      return true;
    });
    return () => subscription.remove();
  }, [requestExit]));

  const [currentPlayerType, setCurrentPlayerType] = useState<"native" | "ksplayer">(
    Platform.OS === "ios" ? "ksplayer" : "native"
  );

  const [statusText, setStatusText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [returnCountdown, setReturnCountdown] = useState<number | null>(null);
  const navigation = useNavigation();

  useEffect(() => {
    const update = (state: string | null | undefined) => {
      void rqbitClient.setPlaybackActive(state === 'active').catch(() => {
        showAlert('Torrent cache', 'Unable to update the torrent playback session. Return to the stream list and retry.');
      });
    };
    update(AppState.currentState);
    const subscription = AppState.addEventListener('change', update);
    return () => subscription.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') return;

      let isFocused = true;
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE)
        .then(() => {
          if (isFocused) StatusBar.setHidden(true, 'slide');
        })
        .catch(error => console.warn('Failed to lock player landscape orientation:', error));

      return () => {
        isFocused = false;
        StatusBar.setHidden(false, 'slide');
        ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
          .catch(error => console.warn('Failed to restore portrait orientation:', error));
      };
    }, [])
  );

  useEffect(() => {
    if (!streamError) {
      setReturnCountdown(null);
      return;
    }

    setReturnCountdown(10);
  }, [streamError]);

  useEffect(() => {
    if (!streamError || returnCountdown === null) return;

    const timer = setTimeout(() => {
      if (returnCountdown === 1) {
        requestExit();
        return;
      }

      setReturnCountdown(returnCountdown - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [returnCountdown, requestExit, streamError]);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (Platform.OS !== 'web') {
        navigation.setOptions({ gestureEnabled: false });
      }

      if (cancelled) return;

      if (historyInfoHash) {
        const historyStream: Stream = {
          name: `${String(title || 'Continue watching')} (continue watching)`,
          infoHash: historyInfoHash,
          fileIdx: historyFileIdx,
        };
        const historyStreams = [historyStream];
        setStreams(historyStreams);
        setCurrentStreamIndex(0);
        initializePlayerAndSelect(historyStreams, 0);
        initializeClient();
        return;
      }

      if (directVideoUrl) {
        setVideoUrl(directVideoUrl as string);
        setIsLoadingStream(false);
        initializeClient();
        return;
      }

      const streamDataKey = firstParamValue(streamDataKeyParam);
      const serializedStreams = streamDataKey
        ? storageService.getItem(streamDataKey)
        : firstParamValue(streamsParam);

      if (streamDataKey || serializedStreams) {
        try {
          if (!serializedStreams) {
            throw new Error('Stream data is missing. Return to the stream list and select a stream again.');
          }
          const parsedStreams = parseStreams(serializedStreams);
          if (streamDataKey) storageService.removeItem(streamDataKey);
          setStreams(parsedStreams);
          const requestedIndex = Number.parseInt(firstParamValue(selectedStreamIndex) ?? '0', 10);
          const initialIndex = Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < parsedStreams.length
            ? requestedIndex
            : 0;
          setCurrentStreamIndex(initialIndex);
          void initializePlayerAndSelect(parsedStreams, initialIndex);
        } catch (error) {
          console.error('Failed to load stream data:', error);
          const message =
            error instanceof Error && error.message.startsWith('Stream data')
              ? error.message
              : 'Stream data is invalid. Return to the stream list and select a stream again.';
          setStreamError(message);
          showAlert('Playback', message);
          setIsLoadingStream(false);
        }
      } else {
        const message = 'Stream data is unavailable. Return to the stream list and select a stream again.';
        setStreamError(message);
        showAlert('Playback', message);
        setIsLoadingStream(false);
      }

      initializeClient();
    };

    init();

    return () => {
      cancelled = true;
      exiting.current = true;
      streamRequest.current += 1;
      clearTimeout(externalReturnTimer.current);
      clearPlaybackTorrent();
    };
  }, []);

  useEffect(() => {
    if (openSubtitlesClient) fetchSubtitles();
  }, [imdbid, type, season, episode, openSubtitlesClient]);

  const initializePlayerAndSelect = async (parsedStreams: Stream[], streamIndex: number) => {
    const platformPlayers = getPlatformSpecificPlayers();
    setPlayers(platformPlayers);

    const savedPlayer = loadDefaultPlayer() || Players.Default;
    setSelectedPlayer(savedPlayer);

    if (savedPlayer === Players.Default || isTorrentStream(parsedStreams[streamIndex])) {
      // Embedded downloads have no background service; keep torrent playback in-app.
      setSelectedPlayer(Players.Default);
      await loadStream(streamIndex, parsedStreams);
    } else {
      await handleExternalPlayer(parsedStreams[streamIndex], savedPlayer, platformPlayers);
    }
  };

  const loadDefaultPlayer = () => {
    try {
      const savedDefault = storageService.getItem(DEFAULT_MEDIA_PLAYER_KEY);
      return savedDefault ? JSON.parse(savedDefault) : 'Default';
    } catch (error) {
      console.error('Error loading default player:', error);
      return null;
    }
  };

  const getInfoHashFromStream = (stream: Stream): string | null => {
    const source = torrentSource(stream);
    return source ? torrentInfoHash(source) : null;
  };


  const loadStream = async (
    streamIndex: number,
    streamList?: Stream[]
  ) => {
    const streamsToUse = streamList || streams;
    if (!streamsToUse[streamIndex]) return;
    const request = ++streamRequest.current;
    clearPlaybackTorrent();

    setIsLoadingStream(true);
    setStreamError('');
    setCurrentPlayerType(Platform.OS === "ios" ? "ksplayer" : "native");
    setIsTorrent(false);
    setCurrentTorrentFileIdx(undefined);
    setTorrentFileName(undefined);
    setCurrentTorrentInfoHash(undefined);

    const stream = streamsToUse[streamIndex];
    const { url, fileIdx } = stream;
    const source = torrentSource(stream);
    const torrent = isTorrentStream(stream);

    try {
      let finalVideoUrl: string = url || '';

      if (torrent) {
        setIsTorrent(true);
        setStatusText('Preparing torrent on this device...');
        setCurrentTorrentInfoHash(torrentInfoHash(source!) ?? undefined);
        const prepared = await rqbitClient.prepareTorrent(
          source!, fileIdx,
          season ? Number(season) : null,
          episode ? Number(episode) : null,
          infoHash => {
            if (request === streamRequest.current) setCurrentTorrentInfoHash(infoHash);
          },
          true,
        );
        if (request !== streamRequest.current) {
          void prepared.release().catch(() => {
            showAlert('Torrent cache', 'The cached stream could not be paused. It will be retried on the next torrent preparation.');
          });
          return;
        }
        releaseTorrent.current = prepared.release;
        setCurrentTorrentFileIdx(prepared.fileIdx);
        setTorrentFileName(prepared.playbackFileName);
        setCurrentTorrentInfoHash(prepared.infoHash);
        finalVideoUrl = prepared.url;
      } else {
        if (!url) throw new Error('This stream has no playable URL or torrent source.');
        finalVideoUrl = url;
        setIsTorrent(false);
      }

      if (!finalVideoUrl) throw new Error('Unable to generate video URL');

      setVideoUrl(finalVideoUrl);
      setIsLoadingStream(false);
    } catch (error) {
      if (request !== streamRequest.current) return;
      console.error('Error loading stream:', error);
      setStreamError(error instanceof Error ? error.message : 'Failed to load stream');
      setIsLoadingStream(false);
    }
  };

  const handleExternalPlayer = async (
    stream: Stream,
    playerName: string,
    playersList?: any[]
  ) => {
    if (isProcessing) return;

    setIsProcessing(true);
    const { url, fileIdx } = stream;
    const source = torrentSource(stream);
    const torrent = isTorrentStream(stream);

    try {
      let videoUrl: string = url || '';

      if (torrent) {
        showAlert('Torrent Playback', 'Play torrents inside Strmify so streaming can pause when the app leaves the foreground.');
        return;
      }

      if (!videoUrl) {
        setStatusText('Error: Unable to generate video URL');
        showAlert('Error', 'Unable to generate a valid video URL');
        return;
      }

      const playersToUse = playersList || players;
      const player = playersToUse.find((p: any) => p.name === playerName);

      if (!player) {
        setStatusText('Error: Invalid Media Player selection');
        showAlert('Error', 'Invalid Media Player selection');
        return;
      }

      const urlJs = new URL(videoUrl);
      const filename = urlJs.pathname.split('/').pop() || '';
      const streamUrl = player.encodeUrl ? encodeURIComponent(videoUrl) : videoUrl;
      const playerUrl = player.scheme.replace('STREAMURL', streamUrl).replace('STREAMTITLE', filename);

      setStatusText('Opening in external player...');
      await Linking.openURL(playerUrl);
      if (exiting.current) return;

      externalReturnTimer.current = setTimeout(requestExit, 1000);
    } catch (error) {
      console.error('Error opening external player:', error);
      setStatusText('Error: Failed to open external player');
      showAlert('Error', 'Failed to open the external player');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleStreamChange = (newIndex: number) => {
    if (newIndex >= 0 && newIndex < streams.length) {
      setCurrentStreamIndex(newIndex);
      if (selectedPlayer === Players.Default) {
        void loadStream(newIndex);
      }
    }
  };

  const handlePlaybackError = (event: PlaybackErrorEvent) => {
    clearPlaybackTorrent();
    const errorMessage = getPlaybackErrorMessage(event);
    console.warn('Playback failed:', {
      player: currentPlayerType,
      code: event.code,
      message: errorMessage,
    });
    setStreamError(
      `Unable to play this stream. ${errorMessage}. Return to the stream list and try another stream.`
    );
    setIsLoadingStream(false);
  };

  const initializeClient = async () => {
    // Local download IDs are not IMDb IDs; never send their hashes to metadata services.
    if (isLocalDownload) {
      setIsLoadingSubtitles(false);
      return;
    }
    try {
      const customApiKey = storageService.getItem(StorageKeys.OPENSUBTITLES_API_KEY);
      const client = new OpenSubtitlesClient(customApiKey);
      setOpenSubtitlesClient(client);
    } catch (error) {
      console.error('Failed to initialize OpenSubtitles client:', error);
      setOpenSubtitlesClient(null);
      setSubtitles([]);
      setIsLoadingSubtitles(false);
    }
  };

  const fetchSubtitles = async () => {
    if (!openSubtitlesClient) {
      setIsLoadingSubtitles(false);
      return;
    }

    try {
      setIsLoadingSubtitles(true);

      const subtitleLanguagesConfig = storageService.getItem(SUBTITLE_LANGUAGES_KEY);
      let subtitleLanguages: string[] = ['en'];
      if (subtitleLanguagesConfig) {
        subtitleLanguages = JSON.parse(subtitleLanguagesConfig);
      }

      const isEpisode = type === 'series' && season && episode;

      if (imdbid) {
        const imdbParams: import("@/clients/opensubtitles").SubtitleSearchParams = {
          imdb_id: imdbid as string,
          languages: subtitleLanguages.join(','),
          format: 'srt',
          ai_translated: 'include',
          machine_translated: 'include',
          trusted_sources: 'include',
          hearing_impaired: 'include',
        };

        if (isEpisode) {
          imdbParams.type = 'episode';
          imdbParams.season_number = parseInt(season as string, 10);
          imdbParams.episode_number = parseInt(episode as string, 10);
        } else {
          imdbParams.type = 'movie';
        }

        const imdbResponse = await openSubtitlesClient.searchSubtitles(imdbParams);

        if (imdbResponse.success && imdbResponse.data.length > 0) {
          const sortedData = imdbResponse.data.sort((a: any, b: any) => b.download_count - a.download_count);
          const transformedSubtitles: Subtitle[] = sortedData.map((subtitle: SubtitleResult) => ({
            fileId: subtitle.file_id,
            language: subtitle.language,
            url: subtitle.url,
            label: `${subtitle.name}`,
          }));
          setSubtitles(transformedSubtitles);
          setIsLoadingSubtitles(false);
          return;
        }
      }

      const searchQuery = (title as string)
        .replace(/[:|,;.!?'"\/\\@#$%^&*_+=\[\]{}<>~`-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      const response = await openSubtitlesClient.searchByFileName(
        searchQuery,
        subtitleLanguages,
        {
          format: 'srt',
          ai_translated: 'include',
          machine_translated: 'include',
          trusted_sources: 'include',
          hearing_impaired: 'include',
        }
      );

      if (response.success) {
        if (response.data.length === 0) {
          setSubtitles([]);
          setIsLoadingSubtitles(false);
          return;
        }
        const sortedData = response.data.sort((a: any, b: any) => b.download_count - a.download_count);
        const transformedSubtitles: Subtitle[] = sortedData.map((subtitle: SubtitleResult) => ({
          fileId: subtitle.file_id,
          language: subtitle.language,
          url: subtitle.url,
          label: `${subtitle.name}`,
        }));
        setSubtitles(transformedSubtitles);
      } else {
        console.error('Failed to fetch subtitles:', response.error);
        setSubtitles([]);
      }
    } catch (error) {
      console.error('Error fetching subtitles:', error);
      setSubtitles([]);
    } finally {
      setIsLoadingSubtitles(false);
    }
  };

  const saveToWatchHistory = ({ positionSeconds, durationSeconds, playbackSettings }: PlaybackPositionEvent) => {
    if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds)) return;

    const elapsedSeconds = Math.max(0, Math.floor(positionSeconds));
    const totalSeconds = Math.max(0, Math.floor(durationSeconds));
    if (totalSeconds <= 0) return;

    const savedPositionSeconds = Math.min(elapsedSeconds, totalSeconds);
    const savedPlaybackSettings = playbackSettings
      ? { ...playbackSettings, positionSeconds: savedPositionSeconds }
      : undefined;

    try {
      const existingHistoryJson = storageService.getItem(WATCH_HISTORY_KEY);
      let history: WatchHistoryItem[] = existingHistoryJson ? JSON.parse(existingHistoryJson) : [];
      const existingIndex = history.findIndex(item =>
        samePlaybackMedia(item, { imdbid, tmdbid, type, season, episode })
      );

      if (elapsedSeconds <= 1) {
        if (playbackSettings && existingIndex !== -1) {
          history[existingIndex] = {
            ...history[existingIndex],
            playbackSettings: {
              ...playbackSettings,
              positionSeconds:
                history[existingIndex].playbackSettings?.positionSeconds ??
                history[existingIndex].positionSeconds
            },
            timestamp: Date.now()
          };
          storageService.setItem(WATCH_HISTORY_KEY, JSON.stringify(history));
        }
        return;
      }

      const isCompleted = savedPositionSeconds >= totalSeconds * 0.95;

      if (isCompleted) {
        history = history.filter(item =>
          !samePlaybackMedia(item, { imdbid, tmdbid, type, season, episode })
        );
        storageService.setItem(WATCH_HISTORY_KEY, JSON.stringify(history));
        return;
      }

      const historyItem: WatchHistoryItem = {
        title: title as string,
        videoUrl: videoUrl as string,
        streamInfoHash: isTorrent
          ? currentTorrentInfoHash ?? getInfoHashFromStream(streams[currentStreamIndex]) ?? undefined
          : undefined,
        streamFileIdx: isTorrent ? currentTorrentFileIdx : undefined,
        torrentFileName: isTorrent ? torrentFileName : undefined,
        positionSeconds: savedPositionSeconds,
        durationSeconds: totalSeconds,
        playbackSettings: savedPlaybackSettings,
        artwork,
        imdbid: imdbid as string,
        tmdbid: tmdbid as string | undefined,
        type: type as string,
        season: season as string,
        episode: episode as string,
        timestamp: Date.now()
      };

      if (existingIndex !== -1) {
        history[existingIndex] = {
          title: title as string,
          videoUrl: videoUrl as string,
          streamInfoHash: isTorrent
            ? currentTorrentInfoHash ?? getInfoHashFromStream(streams[currentStreamIndex]) ?? undefined
            : undefined,
          streamFileIdx: isTorrent ? currentTorrentFileIdx : undefined,
          torrentFileName: isTorrent ? torrentFileName : undefined,
          artwork,
          imdbid: imdbid as string,
          tmdbid: tmdbid as string | undefined,
          type: type as string,
          season: season as string,
          episode: episode as string,
          positionSeconds: savedPositionSeconds,
          durationSeconds: totalSeconds,
          playbackSettings: savedPlaybackSettings ?? history[existingIndex].playbackSettings,
          timestamp: Date.now()
        };
        const [updatedItem] = history.splice(existingIndex, 1);
        history.unshift(updatedItem);
      } else {
        history.unshift(historyItem);
      }

      // Collapse older stream-specific duplicates into the just-saved media entry.
      history = history.filter((item, index) => index === 0 || !samePlaybackMedia(item, { imdbid, tmdbid, type, season, episode }));
      if (history.length > MAX_HISTORY_ITEMS) {
        history = history.slice(0, MAX_HISTORY_ITEMS);
      }

      storageService.setItem(WATCH_HISTORY_KEY, JSON.stringify(history));
    } catch (error) {
      console.error('Failed to save watch history:', error);
    }
  };

  const handleBack = async (event: BackEvent): Promise<void> => {
    if (exiting.current) return;
    saveToWatchHistory(event);
    requestExit();
  };

  const handleUpdateProgress = async (event: PlaybackPositionEvent): Promise<void> => {
    saveToWatchHistory(event);
  };

  function getPlayer() {
    if (Platform.OS === "ios" && currentPlayerType === "ksplayer") {
      return require("../../components/ksplayer").MediaPlayer;
    }
    return require("../../components/nativeplayer").MediaPlayer;
  }

  const Player = getPlayer();

  if (isExiting) return <View style={{ flex: 1, backgroundColor: '#000000' }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {streamError ? (
        <View style={[styles.errorContainer, { backgroundColor: colors.background }]}>
          <MaterialIcons name="error-outline" size={64} color={colors.danger} />
          <Text style={[styles.errorTitle, { color: colors.text }]}>Playback failed</Text>
          <Text style={[styles.errorMessage, { color: colors.textMuted }]} selectable>
            {streamError}
          </Text>
          <Text style={[styles.errorMessage, { color: colors.textMuted }]} accessibilityLiveRegion="polite">
            Returning to the previous screen in {returnCountdown ?? 5} seconds...
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Return to stream list"
            onPress={requestExit}
            style={[styles.backButton, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.backButtonText, { color: colors.onPrimary }]}>Back to streams</Text>
          </Pressable>
        </View>
      ) : (
        <Player
          key={`${currentPlayerType}:${String(imdbid)}:${String(type)}:${String(season)}:${String(episode)}:${resumePositionSeconds}`}
          videoUrl={videoUrl}
          isLoadingStream={isLoadingStream}
          loadingMessage={statusText}
          torrentInfoHash={isTorrent ? currentTorrentInfoHash : undefined}
          torrentFileName={isTorrent && !isLoadingStream ? torrentFileName : undefined}
          isTorrent={isTorrent}
          title={title as string}
          back={handleBack}
          resumePlaybackSettings={resumePlaybackSettings}
          artwork={artwork as string}
          poster={poster}
          subtitles={subtitles}
          openSubtitlesClient={openSubtitlesClient}
          isLoadingSubtitles={isLoadingSubtitles}
          updateProgress={handleUpdateProgress}
          onPlaybackError={handlePlaybackError}
          streams={streams}
          currentStreamIndex={currentStreamIndex}
          onStreamChange={handleStreamChange}
          tvShow={
            type === 'series' && imdbid && season && episode
              ? {
                imdbId: imdbid as string,
                season: parseInt(season as string, 10),
                episode: parseInt(episode as string, 10),
              }
              : undefined
          }
        />
      )}
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 16,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 400,
  },
  backButton: {
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
});

export default MediaPlayerScreen;
