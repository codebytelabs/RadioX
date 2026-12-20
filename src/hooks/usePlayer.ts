import { useState, useEffect, useCallback, useRef } from 'react';
import type { PlayerState, RadioStation } from '@/types/station';
import { normalizeVolume } from '@/lib/utils';

export type PlaybackId = string | number | null;

export interface PlayerSyncState {
  isPlaying: boolean;
  currentStation: RadioStation | null;
  nowPlayingTrack: string | null;
  volume: number;
  isLoading: boolean;
  error: string | null;
  queueLength: number;
  queueIndex: number;
  playbackId: PlaybackId;
}

export interface PlayerStateSnapshot extends Partial<PlayerState> {
  playbackId?: PlaybackId;
  queueLength?: number;
}

export interface PlayerMessage extends PlayerStateSnapshot {
  source?: string;
  type?: string;
  status?: string;
  track?: string | null;
  message?: string;
  state?: PlayerStateSnapshot;
  data?: PlayerStateSnapshot;
}

export interface PlayerReduceResult {
  next: PlayerSyncState;
  clearTimeout: boolean;
  changed: boolean;
}

export const INITIAL_PLAYER_STATE: PlayerSyncState = {
  isPlaying: false,
  currentStation: null,
  nowPlayingTrack: null,
  volume: 0.8,
  isLoading: false,
  error: null,
  queueLength: 0,
  queueIndex: 0,
  playbackId: null,
};

const MAX_SEEN_STALE_IDS = 32;

function toPlaybackId(value: unknown): PlaybackId {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function recordStalePlaybackId(seenStaleIds: Set<string | number> | undefined, oldId: PlaybackId, nextId: PlaybackId) {
  if (!seenStaleIds || oldId === null || oldId === nextId) return;
  seenStaleIds.add(oldId);
  if (seenStaleIds.size > MAX_SEEN_STALE_IDS) {
    const first = seenStaleIds.values().next().value;
    if (first !== undefined) seenStaleIds.delete(first);
  }
}

export function isStalePlaybackId(
  incoming: unknown,
  current: PlaybackId,
  seenStaleIds?: Set<string | number>
): boolean {
  const incomingId = toPlaybackId(incoming);
  if (incomingId === null) return false;
  if (seenStaleIds?.has(incomingId) && incomingId !== current) return true;
  if (current === null) return false;
  if (incomingId === current) return false;
  if (typeof incomingId === 'number' && typeof current === 'number') {
    return incomingId < current;
  }
  return true;
}

function isSameState(a: PlayerSyncState, b: PlayerSyncState): boolean {
  return (
    a.isPlaying === b.isPlaying &&
    a.currentStation === b.currentStation &&
    a.nowPlayingTrack === b.nowPlayingTrack &&
    a.volume === b.volume &&
    a.isLoading === b.isLoading &&
    a.error === b.error &&
    a.queueLength === b.queueLength &&
    a.queueIndex === b.queueIndex &&
    a.playbackId === b.playbackId
  );
}

export function reducePlayerSnapshot(
  prev: PlayerSyncState,
  snapshot: PlayerStateSnapshot | null | undefined,
  options?: { seenStaleIds?: Set<string | number> }
): PlayerReduceResult {
  if (!snapshot || typeof snapshot !== 'object') {
    return { next: prev, clearTimeout: false, changed: false };
  }

  let next = prev;
  let shouldClearTimeout = false;

  if ('playbackId' in snapshot) {
    const nextId = toPlaybackId(snapshot.playbackId);
    if (nextId !== prev.playbackId) {
      recordStalePlaybackId(options?.seenStaleIds, prev.playbackId, nextId);
      next = { ...next, playbackId: nextId };
    }
  }

  if ('currentStation' in snapshot) {
    const station = (snapshot.currentStation ?? null) as RadioStation | null;
    const prevId = prev.currentStation?.stationuuid ?? null;
    const nextStationId = station?.stationuuid ?? null;
    next = { ...next, currentStation: station };
    if (station === null) {
      next = { ...next, isPlaying: false, isLoading: false, nowPlayingTrack: null };
      shouldClearTimeout = true;
    } else if (nextStationId !== prevId) {
      next = { ...next, error: null };
    }
  }

  if ('volume' in snapshot) {
    next = { ...next, volume: normalizeVolume(snapshot.volume) };
  }

  if ('nowPlayingTrack' in snapshot) {
    const raw = snapshot.nowPlayingTrack;
    next = { ...next, nowPlayingTrack: typeof raw === 'string' && raw ? raw : null };
  }

  if ('queue' in snapshot) {
    next = { ...next, queueLength: Array.isArray(snapshot.queue) ? snapshot.queue.length : 0 };
  } else if (typeof snapshot.queueLength === 'number' && Number.isFinite(snapshot.queueLength)) {
    next = { ...next, queueLength: Math.max(0, snapshot.queueLength) };
  }

  if ('queueIndex' in snapshot) {
    next = {
      ...next,
      queueIndex: typeof snapshot.queueIndex === 'number' && Number.isFinite(snapshot.queueIndex)
        ? snapshot.queueIndex
        : 0,
    };
  }

  if ('isPlaying' in snapshot) {
    const playing = Boolean(snapshot.isPlaying && next.currentStation);
    next = { ...next, isPlaying: playing };
    if (playing) {
      next = { ...next, isLoading: false, error: null };
      shouldClearTimeout = true;
    }
  }

  return {
    next,
    clearTimeout: shouldClearTimeout,
    changed: !isSameState(prev, next),
  };
}

export function reducePlayerMessage(
  prev: PlayerSyncState,
  message: PlayerMessage | null | undefined,
  seenStaleIds?: Set<string | number>
): PlayerReduceResult {
  if (!message || typeof message !== 'object') {
    return { next: prev, clearTimeout: false, changed: false };
  }

  if (message.type === 'PLAYER_STATE_UPDATED') {
    const payload = message.state ?? message.data ?? message;
    return reducePlayerSnapshot(prev, payload, { seenStaleIds });
  }

  if (message.type === 'SLEEP_TIMER_ENDED') {
    const next: PlayerSyncState = {
      ...prev,
      isPlaying: false,
      isLoading: false,
      currentStation: null,
      nowPlayingTrack: null,
    };
    return { next, clearTimeout: true, changed: !isSameState(prev, next) };
  }

  if (message.type === 'NOW_PLAYING_UPDATE') {
    if (isStalePlaybackId(message.playbackId, prev.playbackId, seenStaleIds)) {
      return { next: prev, clearTimeout: false, changed: false };
    }
    const incomingId = toPlaybackId(message.playbackId);
    const nextPlaybackId = incomingId !== null ? incomingId : prev.playbackId;
    if (incomingId !== null && prev.playbackId !== null && incomingId !== prev.playbackId) {
      recordStalePlaybackId(seenStaleIds, prev.playbackId, incomingId);
    }
    const next: PlayerSyncState = {
      ...prev,
      nowPlayingTrack: typeof message.track === 'string' && message.track ? message.track : null,
      playbackId: nextPlaybackId,
    };
    return { next, clearTimeout: false, changed: !isSameState(prev, next) };
  }

  if (message.source === 'offscreen' || message.type === 'STATUS') {
    if (isStalePlaybackId(message.playbackId, prev.playbackId, seenStaleIds)) {
      return { next: prev, clearTimeout: false, changed: false };
    }
    const incomingId = toPlaybackId(message.playbackId);
    const nextPlaybackId = incomingId !== null ? incomingId : prev.playbackId;
    if (incomingId !== null && prev.playbackId !== null && incomingId !== prev.playbackId) {
      recordStalePlaybackId(seenStaleIds, prev.playbackId, incomingId);
    }

    let next = prev;
    switch (message.status) {
      case 'PLAYING':
        next = {
          ...prev,
          isPlaying: true,
          isLoading: false,
          error: null,
          playbackId: nextPlaybackId,
        };
        return { next, clearTimeout: true, changed: !isSameState(prev, next) };
      case 'PAUSED':
      case 'ENDED':
        next = {
          ...prev,
          isPlaying: false,
          isLoading: false,
          playbackId: nextPlaybackId,
        };
        return { next, clearTimeout: true, changed: !isSameState(prev, next) };
      case 'ERROR':
        next = {
          ...prev,
          isPlaying: false,
          isLoading: false,
          error: message.message || 'Playback error',
          playbackId: nextPlaybackId,
        };
        return { next, clearTimeout: true, changed: !isSameState(prev, next) };
      default:
        return { next: prev, clearTimeout: false, changed: false };
    }
  }

  return { next: prev, clearTimeout: false, changed: false };
}

export function reducePlayerStorageChanges(
  prev: PlayerSyncState,
  changes: Record<string, chrome.storage.StorageChange>,
  areaName?: string,
  seenStaleIds?: Set<string | number>
): PlayerReduceResult {
  if (areaName && areaName !== 'local') {
    return { next: prev, clearTimeout: false, changed: false };
  }

  let next = prev;
  let shouldClearTimeout = false;
  const stationChanged = 'currentStation' in changes;

  if (changes.playbackId) {
    const nextId = toPlaybackId(changes.playbackId.newValue);
    if (nextId !== prev.playbackId) {
      recordStalePlaybackId(seenStaleIds, prev.playbackId, nextId);
      next = { ...next, playbackId: nextId };
    }
  }

  if (changes.currentStation) {
    const station = (changes.currentStation.newValue ?? null) as RadioStation | null;
    const prevId = prev.currentStation?.stationuuid ?? null;
    const nextStationId = station?.stationuuid ?? null;
    next = { ...next, currentStation: station };
    if (station === null) {
      next = { ...next, isPlaying: false, isLoading: false, nowPlayingTrack: null };
      shouldClearTimeout = true;
    } else if (nextStationId !== prevId) {
      next = { ...next, error: null };
    }
  }

  if (changes.isPlaying) {
    const playing = Boolean(changes.isPlaying.newValue && next.currentStation);
    next = { ...next, isPlaying: playing };
    if (playing) {
      next = { ...next, isLoading: false, error: null };
      shouldClearTimeout = true;
    } else if (changes.isPlaying.oldValue === true && !stationChanged) {
      // Only stop loading on an active playing -> paused/stopped transition.
      // When starting a new PLAY, worker writes isPlaying: false before offscreen responds.
      next = { ...next, isLoading: false };
      shouldClearTimeout = true;
    }
  }

  if (changes.volume) {
    next = { ...next, volume: normalizeVolume(changes.volume.newValue) };
  }

  if (changes.nowPlayingTrack) {
    const v = changes.nowPlayingTrack.newValue;
    next = { ...next, nowPlayingTrack: typeof v === 'string' && v ? v : null };
  }

  if (changes.queue) {
    const q = changes.queue.newValue;
    next = { ...next, queueLength: Array.isArray(q) ? q.length : 0 };
  }

  if (changes.queueIndex) {
    const idx = changes.queueIndex.newValue;
    next = { ...next, queueIndex: typeof idx === 'number' && Number.isFinite(idx) ? idx : 0 };
  }

  return {
    next,
    clearTimeout: shouldClearTimeout,
    changed: !isSameState(prev, next),
  };
}

export function usePlayer() {
  const [state, setState] = useState<PlayerSyncState>(INITIAL_PLAYER_STATE);
  const stateRef = useRef<PlayerSyncState>(INITIAL_PLAYER_STATE);
  const seenStaleIdsRef = useRef<Set<string | number>>(new Set());
  const eventSeqRef = useRef(0);
  const playTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitState = useCallback((next: PlayerSyncState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const updateState = useCallback(
    (updater: (prev: PlayerSyncState) => PlayerSyncState) => {
      const next = updater(stateRef.current);
      if (!isSameState(stateRef.current, next)) {
        commitState(next);
      }
    },
    [commitState]
  );

  const clearPlayTimeout = useCallback(() => {
    if (playTimeoutRef.current) {
      clearTimeout(playTimeoutRef.current);
      playTimeoutRef.current = null;
    }
    if (hintTimeoutRef.current) {
      clearTimeout(hintTimeoutRef.current);
      hintTimeoutRef.current = null;
    }
  }, []);

  const applyResult = useCallback(
    (result: PlayerReduceResult) => {
      if (result.clearTimeout) clearPlayTimeout();
      if (result.changed) commitState(result.next);
    },
    [clearPlayTimeout, commitState]
  );

  const startPlayTimeout = useCallback(() => {
    clearPlayTimeout();
    // Soft hint at 8s
    hintTimeoutRef.current = setTimeout(() => {
      updateState((prev) => (prev.isLoading ? { ...prev, error: 'Still connecting…' } : prev));
    }, 8000);
    // Hard error at 15s
    playTimeoutRef.current = setTimeout(() => {
      updateState((prev) =>
        prev.isLoading
          ? { ...prev, isLoading: false, error: 'Stream failed to start — try another station' }
          : prev
      );
    }, 15000);
  }, [clearPlayTimeout, updateState]);

  useEffect(() => {
    let cancelled = false;
    const seqBefore = eventSeqRef.current;

    const initState = async () => {
      if (typeof chrome === 'undefined') return;
      try {
        if (chrome.runtime?.sendMessage) {
          const workerState = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
          if (!cancelled && workerState && typeof workerState === 'object' && eventSeqRef.current === seqBefore) {
            applyResult(
              reducePlayerSnapshot(stateRef.current, workerState as PlayerStateSnapshot, {
                seenStaleIds: seenStaleIdsRef.current,
              })
            );
            return;
          }
        }
      } catch {
        // background not ready — fall back to storage
      }

      if (cancelled || eventSeqRef.current !== seqBefore || !chrome.storage?.local) return;
      try {
        const stored = await chrome.storage.local.get([
          'currentStation',
          'isPlaying',
          'volume',
          'nowPlayingTrack',
          'queue',
          'queueIndex',
          'playbackId',
        ]);
        if (!cancelled && eventSeqRef.current === seqBefore) {
          applyResult(
            reducePlayerSnapshot(stateRef.current, stored as PlayerStateSnapshot, {
              seenStaleIds: seenStaleIdsRef.current,
            })
          );
        }
      } catch {
        // storage unavailable
      }
    };

    initState();

    const onMessage = (message: PlayerMessage) => {
      eventSeqRef.current += 1;
      applyResult(reducePlayerMessage(stateRef.current, message, seenStaleIdsRef.current));
    };

    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      const relevant =
        'currentStation' in changes ||
        'isPlaying' in changes ||
        'volume' in changes ||
        'nowPlayingTrack' in changes ||
        'queue' in changes ||
        'queueIndex' in changes ||
        'playbackId' in changes;
      if (!relevant) return;
      eventSeqRef.current += 1;
      applyResult(
        reducePlayerStorageChanges(stateRef.current, changes, areaName, seenStaleIdsRef.current)
      );
    };

    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener(onMessage);
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(onStorage);
    }

    return () => {
      cancelled = true;
      if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
        chrome.runtime.onMessage.removeListener(onMessage);
      }
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(onStorage);
      }
      clearPlayTimeout();
    };
  }, [applyResult, clearPlayTimeout]);

  const setQueue = useCallback(
    async (queue: RadioStation[], index: number) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
      eventSeqRef.current += 1;
      await chrome.runtime.sendMessage({ type: 'SET_QUEUE', data: { queue, index } });
      updateState((prev) => ({ ...prev, queueLength: queue.length, queueIndex: index }));
    },
    [updateState]
  );

  const play = useCallback(
    async (station: RadioStation, list?: RadioStation[]) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        updateState((prev) => ({ ...prev, error: 'Extension context not available' }));
        return;
      }

      eventSeqRef.current += 1;
      updateState((prev) => ({
        ...prev,
        isLoading: true,
        error: null,
        currentStation: station,
        nowPlayingTrack: null,
      }));

      if (list?.length) {
        const idx = list.findIndex((s) => s.stationuuid === station.stationuuid);
        await setQueue(list, idx >= 0 ? idx : 0);
      }

      try {
        startPlayTimeout();
        const res = await chrome.runtime.sendMessage({ type: 'PLAY', data: station });
        if (res && typeof res === 'object' && 'playbackId' in res) {
          const nextId = toPlaybackId((res as { playbackId?: unknown }).playbackId);
          if (nextId !== null && nextId !== stateRef.current.playbackId) {
            recordStalePlaybackId(seenStaleIdsRef.current, stateRef.current.playbackId, nextId);
            updateState((prev) => ({ ...prev, playbackId: nextId }));
          }
        }
        // isPlaying flips true only when offscreen sends PLAYING status
      } catch {
        clearPlayTimeout();
        updateState((prev) => ({
          ...prev,
          error: 'Failed to start playback',
          isLoading: false,
          isPlaying: false,
        }));
      }
    },
    [setQueue, startPlayTimeout, clearPlayTimeout, updateState]
  );

  const stop = useCallback(async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    try {
      eventSeqRef.current += 1;
      clearPlayTimeout();
      await chrome.runtime.sendMessage({ type: 'STOP' });
      updateState((prev) => ({
        ...prev,
        isPlaying: false,
        isLoading: false,
        nowPlayingTrack: null,
        error: null,
      }));
      // Keep currentStation + queue so user can resume / skip
    } catch (err) {
      console.error('Stop error:', err);
    }
  }, [clearPlayTimeout, updateState]);

  const togglePlay = useCallback(async () => {
    if (!stateRef.current.currentStation) return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;

    eventSeqRef.current += 1;
    if (stateRef.current.isPlaying) {
      clearPlayTimeout();
      await chrome.runtime.sendMessage({ type: 'PAUSE' });
      updateState((prev) => ({ ...prev, isPlaying: false, isLoading: false }));
    } else {
      updateState((prev) => ({ ...prev, isLoading: true, error: null }));
      startPlayTimeout();
      try {
        await chrome.runtime.sendMessage({ type: 'RESUME' });
      } catch {
        clearPlayTimeout();
        updateState((prev) => ({
          ...prev,
          isLoading: false,
          isPlaying: false,
          error: 'Failed to resume playback',
        }));
      }
      // wait for PLAYING status from offscreen
    }
  }, [clearPlayTimeout, startPlayTimeout, updateState]);

  const skipNext = useCallback(async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    eventSeqRef.current += 1;
    updateState((prev) => ({ ...prev, isLoading: true, error: null }));
    startPlayTimeout();
    try {
      await chrome.runtime.sendMessage({ type: 'SKIP_NEXT' });
      const nextState = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
      if (nextState && typeof nextState === 'object') {
        applyResult(
          reducePlayerSnapshot(stateRef.current, nextState as PlayerStateSnapshot, {
            seenStaleIds: seenStaleIdsRef.current,
          })
        );
      }
    } catch {
      clearPlayTimeout();
      updateState((prev) => ({ ...prev, isLoading: false, error: 'Failed to skip station' }));
    }
  }, [applyResult, clearPlayTimeout, startPlayTimeout, updateState]);

  const skipPrev = useCallback(async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    eventSeqRef.current += 1;
    updateState((prev) => ({ ...prev, isLoading: true, error: null }));
    startPlayTimeout();
    try {
      await chrome.runtime.sendMessage({ type: 'SKIP_PREV' });
      const nextState = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
      if (nextState && typeof nextState === 'object') {
        applyResult(
          reducePlayerSnapshot(stateRef.current, nextState as PlayerStateSnapshot, {
            seenStaleIds: seenStaleIdsRef.current,
          })
        );
      }
    } catch {
      clearPlayTimeout();
      updateState((prev) => ({ ...prev, isLoading: false, error: 'Failed to skip station' }));
    }
  }, [applyResult, clearPlayTimeout, startPlayTimeout, updateState]);

  const setVolume = useCallback(
    async (vol: number) => {
      const clamped = normalizeVolume(vol);
      eventSeqRef.current += 1;
      updateState((prev) => ({ ...prev, volume: clamped }));
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          await chrome.runtime.sendMessage({ type: 'SET_VOLUME', data: clamped });
        } catch {
          // ignore
        }
      }
    },
    [updateState]
  );

  return {
    isPlaying: state.isPlaying,
    currentStation: state.currentStation,
    nowPlayingTrack: state.nowPlayingTrack,
    volume: state.volume,
    isLoading: state.isLoading,
    error: state.error,
    queueLength: state.queueLength,
    queueIndex: state.queueIndex,
    playbackId: state.playbackId,
    play,
    stop,
    togglePlay,
    skipNext,
    skipPrev,
    setVolume,
    setQueue,
  };
}
