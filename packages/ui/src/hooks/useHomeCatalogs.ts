/**
 * Discovery rows for the Movies / Series home page (hero, popular, new
 * releases, featured), powered by TMDB. Without a TMDB key the lists are
 * empty, except the hero which falls back to the provider's own popular items.
 */
import type { MediaItem } from '../types/media';
import {
  useActiveTmdbToken,
  usePopularMovies,
  usePopularSeries,
  useNowPlayingMovies,
  useOnTheAirSeries,
  useTopRatedMovies,
  useTopRatedSeries,
  useFeaturedContent,
} from './useTmdbLists';

type HomeType = 'movie' | 'series';
type HomeList = { items: MediaItem[]; loading: boolean };

function pick(
  type: HomeType,
  movies: { movies: unknown[]; loading: boolean },
  series: { series: unknown[]; loading: boolean },
): HomeList {
  return type === 'movie'
    ? { items: movies.movies as MediaItem[], loading: movies.loading }
    : { items: series.series as MediaItem[], loading: series.loading };
}

export function useHomePopular(type: HomeType): HomeList {
  const token = useActiveTmdbToken();
  const movies = usePopularMovies(type === 'movie' ? token : null);
  const series = usePopularSeries(type === 'series' ? token : null);
  return pick(type, movies, series);
}

export function useHomeNew(type: HomeType): HomeList {
  const token = useActiveTmdbToken();
  const movies = useNowPlayingMovies(type === 'movie' ? token : null);
  const series = useOnTheAirSeries(type === 'series' ? token : null);
  return pick(type, movies, series);
}

export function useHomeFeatured(type: HomeType): HomeList {
  const token = useActiveTmdbToken();
  const movies = useTopRatedMovies(type === 'movie' ? token : null);
  const series = useTopRatedSeries(type === 'series' ? token : null);
  return pick(type, movies, series);
}

export function useHomeHero(type: HomeType): HomeList {
  const token = useActiveTmdbToken();
  const { items, loading } = useFeaturedContent(token, type === 'movie' ? 'movies' : 'series', 5);
  return { items: items as MediaItem[], loading };
}
