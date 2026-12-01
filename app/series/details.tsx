import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, PosterOverlayColors, StatusBar, Text, ThemeOverrideProvider, View } from '@vjdev1212/media-ui-kit';
import { SeasonEpisodeList } from '@vjdev1212/media-ui-kit';
import {
  BottomSpacing,
  MediaCastAndCrews,
  MediaContentDescription,
  MediaContentDetailsList,
  MediaContentHeader,
  MediaContentPoster,
  MediaLogo,
  PlayButton,
  PosterList,
  WatchTrailerButton,
} from '@vjdev1212/media-ui-kit';
import type { PosterListSource } from '@vjdev1212/media-ui-kit';
import { PersonDetailsScreen } from '@vjdev1212/media-ui-kit';
import { LibraryButton } from '@vjdev1212/media-ui-kit';
import { libraryService } from '@/utils/LibraryService';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { spacing, typography } from '@/constants/theme';
import { isHapticsSupported, showAlert } from '@/utils/platform';
import { LinearGradient } from 'expo-linear-gradient';

const EXPO_PUBLIC_TMDB_API_KEY = process.env.EXPO_PUBLIC_TMDB_API_KEY;

const SeriesDetails = () => {
  const { tmdbid } = useLocalSearchParams();
  const [data, setData] = useState<any>(null);
  const [imdbid, setImdbId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [cast, setCast] = useState<any[]>([]);
  const [trailerKey, setTrailerKey] = useState<string | null>(null);
  const [selectedPersonId, setSelectedPersonId] = useState<number | null>(null);
  const { width, height } = useWindowDimensions();
  const isPortrait = height > width;
  const [season, setSeason] = useState<number>(1);
  const [episode, setEpisode] = useState<number>(1);
  const { colors } = useTheme();
  const scrollY = useSharedValue(0);
  const handleScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });

  useEffect(() => {
    const fetchDetails = async () => {
      try {
        const response = await fetch(
          `https://api.themoviedb.org/3/tv/${tmdbid}?api_key=${EXPO_PUBLIC_TMDB_API_KEY}`
        );
        const result = await response.json();
        if (result) {
          const seasonPromises = result.seasons.map(async (season: any) => {
            const episodes = await getEpisodes(season.season_number);
            return episodes.episodes.map((episode: any) => ({
              season: season.season_number,
              episode: episode.episode_number,
              number: episode.episode_number,
              thumbnail: `https://image.tmdb.org/t/p/w500/${episode.still_path}`,
              name: episode.name,
              firstAired: episode.air_date,
              overview: episode.overview,
            }));
          });

          const [[externalIds, castAndCrews, trailer], videosBySeason] = await Promise.all([
            Promise.all([getExternalIds(), getCastandCrew(), getTrailer()]),
            Promise.all(seasonPromises),
          ]);
          setCast(castAndCrews);
          setImdbId(externalIds.imdb_id);
          setTrailerKey(trailer);
          const logo = `https://images.metahub.space/logo/medium/${externalIds.imdb_id}/img`;
          const videosArray = videosBySeason.flat();

          const seriesData = {
            name: result.name,
            background: `https://image.tmdb.org/t/p/w1280${result.backdrop_path}`,
            poster: `https://image.tmdb.org/t/p/w500${result.poster_path}`,
            logo: logo,
            genre: result.genres.map((genre: any) => genre.name),
            released: result.first_air_date,
            country: result.origin_country,
            languages: result.spoken_languages,
            status: result.status,
            runtime: result.episode_run_time?.[0] || null,
            imdbRating: result.vote_average?.toFixed(1),
            releaseInfo: result.first_air_date,
            description: result.overview,
            videos: videosArray,
          };
          setData(seriesData);
        }
      } catch (error) {
        console.error('Error fetching series details:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchDetails();
  }, [tmdbid]);

  const getExternalIds = async () => {
    const externalIdsResponse = await fetch(
      `https://api.themoviedb.org/3/tv/${tmdbid}/external_ids?api_key=${EXPO_PUBLIC_TMDB_API_KEY}`
    );
    const externalIdsResult = await externalIdsResponse.json();
    return externalIdsResult;
  }

  const getEpisodes = async (season: string) => {
    const episodesResponse = await fetch(
      `https://api.themoviedb.org/3/tv/${tmdbid}/season/${season}?api_key=${EXPO_PUBLIC_TMDB_API_KEY}`
    );
    const episodesResult = await episodesResponse.json();
    return episodesResult;
  }

  const getCastandCrew = async () => {
    const castAndCrewsResponse = await fetch(
      `https://api.themoviedb.org/3/tv/${tmdbid}/credits?api_key=${EXPO_PUBLIC_TMDB_API_KEY}`
    );
    const castAndCrewResult = await castAndCrewsResponse.json();
    return castAndCrewResult.cast || [];
  }

  const getTrailer = async () => {
    try {
      const videosResponse = await fetch(
        `https://api.themoviedb.org/3/tv/${tmdbid}/videos?api_key=${EXPO_PUBLIC_TMDB_API_KEY}`
      );
      const videosResult = await videosResponse.json();

      if (!videosResult.results || videosResult.results.length === 0) {
        return null;
      }

      // Filter official trailers/teasers from YouTube
      const officialTrailers = videosResult.results.filter(
        (video: any) =>
          video.site === 'YouTube' &&
          (video.type === 'Trailer') &&
          video.official === true
      );

      if (officialTrailers.length > 0) {
        const latestTrailer = officialTrailers[0];
        return latestTrailer.key;
      }

      const fallbackTeasers = videosResult.results.filter(
        (video: any) =>
          video.site === 'YouTube' &&
          (video.type === 'Teaser') &&
          video.official === true
      );

      if (fallbackTeasers.length > 0) {
        const latestFallback = fallbackTeasers[0];
        return latestFallback.key;
      }

      return null;
    } catch (error) {
      console.error('Error fetching trailer:', error);
      return null;
    }
  };

  const handleEpisodeSelect = useCallback((selectedSeason: number, selectedEpisode: number) => {
    if (!data) return;
    setSeason(selectedSeason);
    setEpisode(selectedEpisode);
    router.push({
      pathname: '/stream/list',
      params: {
        imdbid,
        tmdbid,
        type: 'series',
        name: data.name,
        poster: data.poster,
        title: `${data.name} S${String(selectedSeason).padStart(2, '0')}E${String(selectedEpisode).padStart(2, '0')}`,
        season: selectedSeason,
        episode: selectedEpisode,
      },
    });
  }, [data, imdbid, tmdbid]);

  const handlePosterItemPress = useCallback((posterTmdbId: number, type: 'movie' | 'series') => {
    if (isHapticsSupported()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: `/${type}/details`, params: { tmdbid: posterTmdbId } });
  }, []);

  const handlePosterSeeAllPress = useCallback((
    apiUrl: string,
    title: string,
    type: 'movie' | 'series' | 'any',
    minimumPopularity?: number,
    sources?: PosterListSource[],
  ) => {
    if (isHapticsSupported()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (type === 'any') {
      router.push({
        pathname: '/movie/list',
        params: {
          apiUrl,
          title,
          mediaType: 'any',
          movieApiUrl: sources?.find((source) => source.type === 'movie')?.apiUrl ?? '',
          seriesApiUrl: sources?.find((source) => source.type === 'series')?.apiUrl ?? '',
          ...(minimumPopularity !== undefined ? { minimumPopularity: String(minimumPopularity) } : {}),
        },
      });
      return;
    }
    router.push({ pathname: `/${type}/list`, params: { apiUrl, title } });
  }, []);

  if (loading) {
    return (
      <View style={styles.centeredContainer}>
        <ActivityIndicator size="large" style={styles.activityIndicator} color={colors.primary} />
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.centeredContainer}>
        <Text style={styles.centeredText}>No series details available</Text>
      </View>
    );
  }

  const handlePlayPress = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/stream/list',
      params: {
        imdbid: imdbid,
        tmdbid: tmdbid,
        type: 'series',
        name: data.name,
        poster: data.poster,
        title: getFormattedName(data, season, episode),
        season: 1,
        episode: 1
      },
    });
  };


  const getFormattedName = (data: any, season: number, episode: number): string | number | (string | number)[] | null | undefined => {
    return `${data.name} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
  }

  const actionButtons = (
    <View style={styles.buttonsContainer}>
      <LibraryButton
        item={{
          id: `series-${tmdbid}`,
          tmdbid: tmdbid as string,
          type: 'series',
          title: data.name,
          poster: data.poster,
          backdrop: data.background,
          year: data.released?.split('-')[0],
          rating: data.imdbRating,
          genres: data.genre,
        }}
        service={libraryService}
        glass
        onPressFeedback={() => {
          if (isHapticsSupported()) return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        }}
      />
      <PlayButton onPress={handlePlayPress} />
      <WatchTrailerButton trailerKey={trailerKey} glass />
    </View>
  );

  return (
    <Animated.ScrollView
      showsVerticalScrollIndicator={false}
      removeClippedSubviews={false}
      style={styles.container}
      onScroll={handleScroll}
      scrollEventThrottle={16}
    >
      <StatusBar />
      <View style={[styles.rootContainer, {
        flexDirection: isPortrait ? 'column' : 'row-reverse',
        marginTop: isPortrait ? 0 : '5%',
        justifyContent: 'center',
      }]}>
        <View style={[styles.posterContainer, {
          width: isPortrait ? '100%' : '50%',
          padding: isPortrait ? null : '2%'
        }]}>
          <MediaContentPoster background={data.background} isPortrait={isPortrait} scrollY={scrollY} />
          <LinearGradient
            pointerEvents="none"
            colors={['transparent', 'rgba(0, 0, 0, 0.3)', 'rgba(0, 0, 0, 0.92)']}
            locations={[0, 0.4, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.posterGradient}
          />
          <ThemeOverrideProvider colorScheme="dark" colors={PosterOverlayColors}>
            <View pointerEvents="box-none" style={styles.posterContentOverlay}>
              <MediaLogo logo={data.logo} title={data.name} />
              <MediaContentDescription description={data.description} placement="poster" />
            </View>
          </ThemeOverrideProvider>
        </View>

        <View style={[styles.detailsContainer, {
          width: isPortrait ? '100%' : '50%',
          paddingHorizontal: isPortrait ? null : 5,
          zIndex: 10
        }]}>
          {!isPortrait && (
            <MediaContentHeader
              name={data.name}
              genre={data.genre || data.genres}
              released={data.released}
              runtime={data.runtime}
              imdbRating={data.imdbRating}
              releaseInfo={data.releaseInfo}
            />
          )}
          {actionButtons}
          {!isPortrait && <BottomSpacing space={80} />}
        </View>
      </View>
      <View>
        <View style={{ justifyContent: 'center' }}>
          <SeasonEpisodeList videos={data.videos} onEpisodeSelect={handleEpisodeSelect} />
        </View>
      </View>
      <View style={styles.castContainer}>
        <MediaCastAndCrews cast={cast} onPersonPress={setSelectedPersonId} />
      </View>
      <PersonDetailsScreen
        visible={selectedPersonId !== null}
        personId={selectedPersonId}
        apiKey={EXPO_PUBLIC_TMDB_API_KEY}
        onClose={() => setSelectedPersonId(null)}
        onCreditPress={(credit) => router.push({
          pathname: credit.media_type === 'movie' ? '/movie/details' : '/series/details',
          params: { tmdbid: String(credit.id) },
        })}
      />
      {
        isPortrait && (
          <MediaContentDetailsList type='tv' released={data.released} country={data.country} languages={data.languages} genre={data.genre || data.genres} runtime={data.runtime} imdbRating={data.imdbRating} />
        )
      }
      <View style={styles.recommendationsContainer}>
        <PosterList apiUrl={`https://api.themoviedb.org/3/tv/${tmdbid}/recommendations`} title='Recommended' type='series' compact onItemPress={handlePosterItemPress} onAddToWatchlist={(poster) => libraryService.addToLibrary({ id: `${poster.type}-${poster.tmdbid}`, tmdbid: String(poster.tmdbid), type: poster.type, title: poster.name, poster: poster.poster, backdrop: poster.background, year: poster.year, rating: poster.imdbRating, genres: [] })} onActionError={showAlert} onSeeAllPress={handlePosterSeeAllPress} />
      </View>
      <View style={styles.recommendationsContainer}>
        <PosterList apiUrl={`https://api.themoviedb.org/3/tv/${tmdbid}/similar`} title='Similar to this' type='series' compact onItemPress={handlePosterItemPress} onAddToWatchlist={(poster) => libraryService.addToLibrary({ id: `${poster.type}-${poster.tmdbid}`, tmdbid: String(poster.tmdbid), type: poster.type, title: poster.name, poster: poster.poster, backdrop: poster.background, year: poster.year, rating: poster.imdbRating, genres: [] })} onActionError={showAlert} onSeeAllPress={handlePosterSeeAllPress} />
      </View>
      <BottomSpacing space={50} />
    </Animated.ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  rootContainer: {
    flex: 1,
    flexDirection: 'column',
  },
  posterContainer: {
    flexDirection: 'column',
    alignItems: 'center',
    position: 'relative',
  },
  posterGradient: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  posterContentOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    justifyContent: 'flex-end',
    paddingVertical: spacing.md,
  },
  landscapePosterContainer: {
  },
  detailsContainer: {
  },
  landscapeDetailsContainer: {
    flexWrap: 'wrap',
  },
  buttonsContainer: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.mdLg,
    marginTop: spacing.md,
  },
  activityIndicator: {
    marginBottom: 10,
  },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  centeredText: {
    ...typography.headline,
    textAlign: 'center',
  },
  castContainer: {
    marginHorizontal: 0,
  },
  recommendationsContainer: {
  },
  divider: {
    textAlign: 'center',
    fontSize: 20,
    paddingBottom: 10
  }
});

export default SeriesDetails;
