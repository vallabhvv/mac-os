/** Lightweight media metadata used by the VOD/playback details views. */
export interface MediaMetaPreview {
  id: string;
  type: string;
  name: string;
  poster?: string;
  posterShape?: 'square' | 'poster' | 'landscape';
  background?: string;
  logo?: string;
  description?: string;
  releaseInfo?: string;
  runtime?: string;
  genres?: string[];
  imdbRating?: string;
  year?: number;
  trailer?: string;
  links?: { name: string; category: string; url: string }[];
}

export interface MediaMeta extends MediaMetaPreview {
  cast?: string[];
  director?: string[];
  writer?: string[];
  awards?: string;
  released?: string;
  country?: string;
  language?: string;
  originalLanguage?: string;
  videos?: MediaVideo[];
}

export interface MediaVideo {
  id: string;
  title: string;
  released: string;
  season?: number;
  episode?: number;
  thumbnail?: string;
  description?: string;
  overview?: string;
}