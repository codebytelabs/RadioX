import { useState, useEffect, useCallback } from 'react';
import type { RadioStation } from '@/types/station';

export const FAVORITES_CAP = 200;

export function extractStationArrayChange(
  changes: Record<string, chrome.storage.StorageChange>,
  key: 'favorites' | 'recentStations',
  areaName?: string
): RadioStation[] | undefined {
  if (areaName && areaName !== 'local') return undefined;
  const change = changes[key];
  if (!change) return undefined;
  return Array.isArray(change.newValue) ? (change.newValue as RadioStation[]) : [];
}

export function addFavoriteStation(prev: RadioStation[], station: RadioStation): RadioStation[] {
  const exists = prev.some((f) => f.stationuuid === station.stationuuid);
  if (exists) return prev;
  return [station, ...prev].slice(0, FAVORITES_CAP);
}

export function removeFavoriteStation(prev: RadioStation[], stationId: string): RadioStation[] {
  return prev.filter((f) => f.stationuuid !== stationId);
}

export function useChromeStorage<T>(key: string, defaultValue: T): [T, (value: T) => Promise<void>] {
  const [value, setValue] = useState<T>(defaultValue);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return;
    }

    chrome.storage.local.get(key, (result: Record<string, unknown>) => {
      if (result[key] !== undefined) {
        setValue(result[key] as T);
      }
    });

    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName && areaName !== 'local') return;
      if (changes[key]) {
        setValue((changes[key].newValue !== undefined ? changes[key].newValue : defaultValue) as T);
      }
    };

    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [key, defaultValue]);

  const setStoredValue = useCallback(
    async (newValue: T) => {
      setValue(newValue);
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ [key]: newValue });
      }
    },
    [key]
  );

  return [value, setStoredValue];
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<RadioStation[]>([]);
  const [loaded, setLoaded] = useState(false);

  const loadFavorites = useCallback(async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      setLoaded(true);
      return;
    }
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_FAVORITES' });
      if (Array.isArray(response)) {
        setFavorites(response as RadioStation[]);
      }
    } catch (e) {
      console.error('Failed to load favorites:', e);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        if (!cancelled) setLoaded(true);
        return;
      }
      try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_FAVORITES' });
        if (!cancelled && Array.isArray(response)) {
          setFavorites(response as RadioStation[]);
        }
      } catch (e) {
        console.error('Failed to load favorites:', e);
      }
      if (!cancelled) setLoaded(true);
    })();

    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      const updated = extractStationArrayChange(changes, 'favorites', areaName);
      if (updated !== undefined) {
        setFavorites(updated);
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(onStorage);
    }
    return () => {
      cancelled = true;
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(onStorage);
      }
    };
  }, []);

  const addFavorite = useCallback(async (station: RadioStation) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    await chrome.runtime.sendMessage({ type: 'ADD_FAVORITE', data: station });
    setFavorites((prev) => addFavoriteStation(prev, station));
  }, []);

  const removeFavorite = useCallback(async (stationId: string) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    await chrome.runtime.sendMessage({ type: 'REMOVE_FAVORITE', data: stationId });
    setFavorites((prev) => removeFavoriteStation(prev, stationId));
  }, []);

  const isFavorite = useCallback(
    (stationId: string) => favorites.some((f) => f.stationuuid === stationId),
    [favorites]
  );

  return { favorites, addFavorite, removeFavorite, isFavorite, loaded, loadFavorites };
}

export function useRecentStations() {
  const [recent, setRecent] = useState<RadioStation[]>([]);

  const loadRecent = useCallback(async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
      if (Array.isArray(response)) {
        setRecent(response as RadioStation[]);
      }
    } catch (e) {
      console.error('Failed to load recent:', e);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
      try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_RECENT' });
        if (!cancelled && Array.isArray(response)) {
          setRecent(response as RadioStation[]);
        }
      } catch (e) {
        console.error('Failed to load recent:', e);
      }
    })();

    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      const updated = extractStationArrayChange(changes, 'recentStations', areaName);
      if (updated !== undefined) {
        setRecent(updated);
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(onStorage);
    }
    return () => {
      cancelled = true;
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(onStorage);
      }
    };
  }, []);

  return { recent, loadRecent };
}
