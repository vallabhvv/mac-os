/**
 * UI State Store - Zustand store for transient UI state
 *
 * Stores UI state that should persist during the session but reset on app restart.
 * Designed to be easily extended with backend persistence middleware later.
 */

import { create } from 'zustand';
import type { MediaItem } from '../types/media';

interface UIState {
  // Movies page
  moviesSelectedCategory: string | null;  // null = home, 'all' = all, string = category id
  setMoviesSelectedCategory: (id: string | null) => void;
  moviesSelectedItem: MediaItem | null;  // Currently selected movie detail
  setMoviesSelectedItem: (item: MediaItem | null) => void;
  moviesSearchQuery: string;  // Current search query
  setMoviesSearchQuery: (query: string) => void;

  // Series page
  seriesSelectedCategory: string | null;
  setSeriesSelectedCategory: (id: string | null) => void;
  seriesSelectedItem: MediaItem | null;  // Currently selected series detail
  setSeriesSelectedItem: (item: MediaItem | null) => void;
  seriesSearchQuery: string;  // Current search query
  setSeriesSearchQuery: (query: string) => void;
  seriesSelectedSeason: number | undefined;  // Selected season for series detail
  setSeriesSelectedSeason: (season: number | undefined) => void;

  // Sync state - persists across Settings open/close
  channelSyncing: boolean;
  vodSyncing: boolean;
  tmdbMatching: boolean;
  cacheClearing: boolean;
  syncStatusMessage: string | null;
  syncProgress: { done: number; total: number } | null;
  setChannelSyncing: (value: boolean) => void;
  setVodSyncing: (value: boolean) => void;
  setTmdbMatching: (value: boolean) => void;
  setCacheClearing: (value: boolean) => void;
  setSyncStatusMessage: (msg: string | null) => void;
  setSyncProgress: (progress: { done: number; total: number } | null) => void;

  // Channel display settings
  channelSortOrder: 'alphabetical' | 'number' | 'provider';
  setChannelSortOrder: (value: 'alphabetical' | 'number' | 'provider') => void;
  channelSortOrderMigrated: boolean;
  setChannelSortOrderMigrated: (value: boolean) => void;
  categorySortOrder: 'default' | 'alphabetical';
  setCategorySortOrder: (value: 'default' | 'alphabetical') => void;
  epgView: 'traditional' | 'alternate';
  setEpgView: (value: 'traditional' | 'alternate') => void;
  epgThreeColumn: boolean;
  setEpgThreeColumn: (value: boolean) => void;
  epgThreeColumnRowLayout: boolean;
  setEpgThreeColumnRowLayout: (value: boolean) => void;
  epgVisibleHours: 'auto' | number;
  setEpgVisibleHours: (value: 'auto' | number) => void;
  epgClockFormat: '12h' | '24h';
  setEpgClockFormat: (value: '12h' | '24h') => void;
  epgShowDate: boolean;
  setEpgShowDate: (value: boolean) => void;
  includeAllChannelsToPlaylist: boolean;
  setIncludeAllChannelsToPlaylist: (value: boolean) => void;
  sidebarDragHotkey: 'Control' | 'Alt' | 'Shift' | 'Meta' | 'None';
  setSidebarDragHotkey: (value: 'Control' | 'Alt' | 'Shift' | 'Meta' | 'None') => void;

  // Navigation tab visibility (shared reactive state)
  navHiddenTabs: string[];
  setNavHiddenTabs: (tabs: string[]) => void;

  // EPG button visibility (shared reactive state)
  epgHiddenButtons: string[];
  setEpgHiddenButtons: (buttons: string[]) => void;
}

function getInitialEpgView(): 'traditional' | 'alternate' {
  try {
    if (typeof localStorage !== 'undefined') {
      const localData = localStorage.getItem('app-settings');
      if (localData) {
        const parsed = JSON.parse(localData);
        if (parsed.epgView === 'alternate' || parsed.epgView === 'traditional') {
          return parsed.epgView;
        }
      }
    }
  } catch {}
  return 'traditional';
}

function getInitialEpgThreeColumn(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const localData = localStorage.getItem('app-settings');
      if (localData) {
        const parsed = JSON.parse(localData);
        if (typeof parsed.epgThreeColumn === 'boolean') {
          return parsed.epgThreeColumn;
        }
        // Accept the old key so existing users who enabled it don't lose it.
        if (typeof parsed.epgSmarters === 'boolean') {
          return parsed.epgSmarters;
        }
      }
    }
  } catch {}
  return false;
}

export function getInitialEpgThreeColumnRowLayout(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const localData = localStorage.getItem('app-settings');
      if (localData) {
        const parsed = JSON.parse(localData);
        if (typeof parsed.epgThreeColumnRowLayout === 'boolean') {
          return parsed.epgThreeColumnRowLayout;
        }
      }
    }
  } catch {}
  return false;
}

export function isThreeColumnRowActive(epgThreeColumn: boolean, epgThreeColumnRowLayout: boolean): boolean {
  return Boolean(epgThreeColumn && epgThreeColumnRowLayout);
}

export function isVerticalPreviewLayoutActive(isAltLayout: boolean, isThreeColumnRow: boolean): boolean {
  return Boolean(isAltLayout && !isThreeColumnRow);
}

export const useUIStore = create<UIState>((set) => ({
  // Movies
  moviesSelectedCategory: null,
  setMoviesSelectedCategory: (id) => set({ moviesSelectedCategory: id }),
  moviesSelectedItem: null,
  setMoviesSelectedItem: (item) => set({ moviesSelectedItem: item }),
  moviesSearchQuery: '',
  setMoviesSearchQuery: (query) => set({ moviesSearchQuery: query }),

  // Series
  seriesSelectedCategory: null,
  setSeriesSelectedCategory: (id) => set({ seriesSelectedCategory: id }),
  seriesSelectedItem: null,
  setSeriesSelectedItem: (item) => set({ seriesSelectedItem: item }),
  seriesSearchQuery: '',
  setSeriesSearchQuery: (query) => set({ seriesSearchQuery: query }),
  seriesSelectedSeason: undefined,
  setSeriesSelectedSeason: (season) => set({ seriesSelectedSeason: season }),

  // Sync state
  channelSyncing: false,
  vodSyncing: false,
  tmdbMatching: false,
  cacheClearing: false,
  syncStatusMessage: null,
  syncProgress: null,
  setChannelSyncing: (value) => set({ channelSyncing: value }),
  setVodSyncing: (value) => set({ vodSyncing: value }),
  setTmdbMatching: (value) => set({ tmdbMatching: value }),
  setCacheClearing: (value) => set({ cacheClearing: value }),
  setSyncStatusMessage: (msg) => set({ syncStatusMessage: msg }),
  setSyncProgress: (progress) => set({ syncProgress: progress }),

  // Channel display settings
  channelSortOrder: 'provider',
  setChannelSortOrder: (value) => set({ channelSortOrder: value }),
  channelSortOrderMigrated: false,
  setChannelSortOrderMigrated: (value) => set({ channelSortOrderMigrated: value }),
  categorySortOrder: 'default',
  setCategorySortOrder: (value) => set({ categorySortOrder: value }),
  epgView: getInitialEpgView(),
  setEpgView: (value) => {
    try {
      if (typeof localStorage !== 'undefined') {
        const existing = localStorage.getItem('app-settings');
        const parsed = existing ? JSON.parse(existing) : {};
        localStorage.setItem('app-settings', JSON.stringify({ ...parsed, epgView: value }));
      }
    } catch {}
    set({ epgView: value });
  },
  epgThreeColumn: getInitialEpgThreeColumn(),
  setEpgThreeColumn: (value) => {
    try {
      if (typeof localStorage !== 'undefined') {
        const existing = localStorage.getItem('app-settings');
        const parsed = existing ? JSON.parse(existing) : {};
        localStorage.setItem('app-settings', JSON.stringify({ ...parsed, epgThreeColumn: value }));
      }
    } catch {}
    set({ epgThreeColumn: value });
  },
  epgThreeColumnRowLayout: getInitialEpgThreeColumnRowLayout(),
  setEpgThreeColumnRowLayout: (value) => {
    try {
      if (typeof localStorage !== 'undefined') {
        const existing = localStorage.getItem('app-settings');
        const parsed = existing ? JSON.parse(existing) : {};
        localStorage.setItem('app-settings', JSON.stringify({ ...parsed, epgThreeColumnRowLayout: value }));
      }
    } catch {}
    set({ epgThreeColumnRowLayout: value });
  },
  epgVisibleHours: 'auto',
  setEpgVisibleHours: (value) => set({ epgVisibleHours: value }),
  epgClockFormat: '12h',
  setEpgClockFormat: (value) => set({ epgClockFormat: value }),
  epgShowDate: false,
  setEpgShowDate: (value) => set({ epgShowDate: value }),
  includeAllChannelsToPlaylist: false,
  setIncludeAllChannelsToPlaylist: (value) => set({ includeAllChannelsToPlaylist: value }),
  sidebarDragHotkey: (typeof window !== 'undefined' ? (localStorage.getItem('sidebar_drag_hotkey') as any) : null) || 'Control',
  setSidebarDragHotkey: (value) => {
    if (typeof window !== 'undefined') localStorage.setItem('sidebar_drag_hotkey', value);
    set({ sidebarDragHotkey: value });
  },

  // Navigation tab visibility
  navHiddenTabs: [],
  setNavHiddenTabs: (tabs) => set({ navHiddenTabs: tabs }),

  // EPG button visibility
  epgHiddenButtons: [],
  setEpgHiddenButtons: (buttons) => set({ epgHiddenButtons: buttons }),
}));

// Selectors for cleaner component code
export const useMoviesCategory = () => useUIStore((s) => s.moviesSelectedCategory);
export const useSetMoviesCategory = () => useUIStore((s) => s.setMoviesSelectedCategory);
export const useMoviesSelectedItem = () => useUIStore((s) => s.moviesSelectedItem);
export const useSetMoviesSelectedItem = () => useUIStore((s) => s.setMoviesSelectedItem);
export const useMoviesSearchQuery = () => useUIStore((s) => s.moviesSearchQuery);
export const useSetMoviesSearchQuery = () => useUIStore((s) => s.setMoviesSearchQuery);

export const useSeriesCategory = () => useUIStore((s) => s.seriesSelectedCategory);
export const useSetSeriesCategory = () => useUIStore((s) => s.setSeriesSelectedCategory);
export const useSeriesSelectedItem = () => useUIStore((s) => s.seriesSelectedItem);
export const useSetSeriesSelectedItem = () => useUIStore((s) => s.setSeriesSelectedItem);
export const useSeriesSearchQuery = () => useUIStore((s) => s.seriesSearchQuery);
export const useSetSeriesSearchQuery = () => useUIStore((s) => s.setSeriesSearchQuery);
export const useSeriesSelectedSeason = () => useUIStore((s) => s.seriesSelectedSeason);
export const useSetSeriesSelectedSeason = () => useUIStore((s) => s.setSeriesSelectedSeason);

// Sync state selectors
export const useChannelSyncing = () => useUIStore((s) => s.channelSyncing);
export const useSetChannelSyncing = () => useUIStore((s) => s.setChannelSyncing);
export const useVodSyncing = () => useUIStore((s) => s.vodSyncing);
export const useSetVodSyncing = () => useUIStore((s) => s.setVodSyncing);
export const useTmdbMatching = () => useUIStore((s) => s.tmdbMatching);
export const useSetTmdbMatching = () => useUIStore((s) => s.setTmdbMatching);
export const useCacheClearing = () => useUIStore((s) => s.cacheClearing);
export const useSetCacheClearing = () => useUIStore((s) => s.setCacheClearing);
export const useSyncStatusMessage = () => useUIStore((s) => s.syncStatusMessage);
export const useSetSyncStatusMessage = () => useUIStore((s) => s.setSyncStatusMessage);
export const useSyncProgress = () => useUIStore((s) => s.syncProgress);
export const useSetSyncProgress = () => useUIStore((s) => s.setSyncProgress);

// Channel display settings selectors
export const useChannelSortOrder = () => useUIStore((s) => s.channelSortOrder);
export const useSetChannelSortOrder = () => useUIStore((s) => s.setChannelSortOrder);
export const useChannelSortOrderMigrated = () => useUIStore((s) => s.channelSortOrderMigrated);
export const useSetChannelSortOrderMigrated = () => useUIStore((s) => s.setChannelSortOrderMigrated);
export const useCategorySortOrder = () => useUIStore((s) => s.categorySortOrder);
export const useSetCategorySortOrder = () => useUIStore((s) => s.setCategorySortOrder);
export const useEpgView = () => useUIStore((s) => s.epgView);
export const useSetEpgView = () => useUIStore((s) => s.setEpgView);
export const useEpgThreeColumn = () => useUIStore((s) => s.epgThreeColumn);
export const useSetEpgThreeColumn = () => useUIStore((s) => s.setEpgThreeColumn);
export const useEpgThreeColumnRowLayout = () => useUIStore((s) => s.epgThreeColumnRowLayout);
export const useSetEpgThreeColumnRowLayout = () => useUIStore((s) => s.setEpgThreeColumnRowLayout);
export const useEpgVisibleHours = () => useUIStore((s) => s.epgVisibleHours);
export const useSetEpgVisibleHours = () => useUIStore((s) => s.setEpgVisibleHours);
export const useEpgClockFormat = () => useUIStore((s) => s.epgClockFormat);
export const useSetEpgClockFormat = () => useUIStore((s) => s.setEpgClockFormat);
export const useEpgShowDate = () => useUIStore((s) => s.epgShowDate);
export const useSetEpgShowDate = () => useUIStore((s) => s.setEpgShowDate);
export const useIncludeAllChannelsToPlaylist = () => useUIStore((s) => s.includeAllChannelsToPlaylist);
export const useSetIncludeAllChannelsToPlaylist = () => useUIStore((s) => s.setIncludeAllChannelsToPlaylist);
export const useSidebarDragHotkey = () => useUIStore((s) => s.sidebarDragHotkey);
export const useSetSidebarDragHotkey = () => useUIStore((s) => s.setSidebarDragHotkey);
