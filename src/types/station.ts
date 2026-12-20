import type { SupportedLocale } from '@/lib/i18n';

export interface RadioStation {
  changeuuid: string;
  stationuuid: string;
  serveruuid?: string;
  name: string;
  url: string;
  url_resolved: string;
  /** Alternate stream URLs (MP3 preferred) for format failover */
  urls?: string[];
  homepage: string;
  favicon: string;
  tags: string;
  country: string;
  countrycode: string;
  iso_3166_2?: string;
  state: string;
  language: string;
  languagecodes: string;
  votes: number;
  lastchangetime: string;
  lastchangetime_iso8601?: string;
  codec: string;
  bitrate: number;
  hls: number;
  lastcheckok: number;
  lastchecktime: string;
  lastchecktime_iso8601?: string;
  lastcheckoktime: string;
  lastcheckoktime_iso8601?: string;
  lastlocalchecktime?: string;
  lastlocalchecktime_iso8601?: string;
  clicktimestamp?: string;
  clicktimestamp_iso8601?: string;
  clickcount: number;
  clicktrend: number;
  ssl_error: number;
  geo_lat?: number;
  geo_long?: number;
  has_extended_info?: boolean;
}

export interface Country {
  name: string;
  iso_3166_1: string;
  stationcount: number;
}

export interface Language {
  name: string;
  iso_639: string;
  stationcount: number;
}

export interface Tag {
  name: string;
  stationcount: number;
}

export interface PlayerState {
  isPlaying: boolean;
  currentStation: RadioStation | null;
  volume: number;
  nowPlayingTrack?: string | null;
  queue?: RadioStation[];
  queueIndex?: number;
}

export interface AppSettings {
  quality: 'low' | 'medium' | 'high';
  autoPlay: boolean;
  showNotifications: boolean;
  hdOnly: boolean;
  minBitrate: number;
  eqEnabled: boolean;
  eqPreset: string;
  eqBands: number[];
  compactMode: boolean;
  /** Honor-system supporter unlock (unlimited track log + CSV). */
  supporter?: boolean;
  /** Find-song deep link provider. */
  searchProvider?: 'youtube-music' | 'spotify' | 'apple' | 'soundcloud';
  /** Tip row dismissed forever. */
  hideSupportTip?: boolean;
  /** UI language override ('auto' uses browser UI locale). */
  language?: SupportedLocale;
}