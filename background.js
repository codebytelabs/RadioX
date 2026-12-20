// RadioX Background Service Worker

const OFFSCREEN_BUILD = '2.8.0';
const DEFAULT_SETTINGS = {
  quality: 'high',
  autoPlay: false,
  showNotifications: true,
  hdOnly: false,
  minBitrate: 128,
  eqEnabled: true,
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0],
  compactMode: false,
  hideDonationBanner: false,
};

let currentStation = null;
let isPlaying = false;
let volume = 0.8;
let nowPlayingTrack = null;
let playbackId = null;
let playbackCounter = 0;

let hydrated = false;
let hydrationPromise = null;
let creatingOffscreenPromise = null;
let omniboxRequestId = 0;

function normalizeVolume(vol) {
  const n = Number(vol);
  if (!Number.isFinite(n)) return 0.8;
  return Math.min(1, Math.max(0, n));
}

function nextPlaybackId() {
  playbackCounter += 1;
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `pb-${Date.now()}-${playbackCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Mirror of trackLog.sanitizeTrackTitle — keep iHeart soup out of the player. */
function sanitizeTrackTitle(raw) {
  if (!raw) return null;
  let t = String(raw).trim();
  if (!t) return null;
  const attr =
    t.match(/\btext="([^"]{2,140})"/i) ||
    t.match(/\btitle="([^"]{2,140})"/i) ||
    t.match(/\bsong_title="([^"]{2,140})"/i);
  if (attr) t = attr[1].trim();
  t = t.split(/\s+(?:amgArtworkURL|song_spot|ads_url|itunes|artworkURL|length=)/i)[0].trim();
  t = t.replace(/^[\s\-–—_|"':]+|[\s\-–—_|"':]+$/g, '').trim();
  if (!t || t.length < 2 || t.length > 160) return null;
  if (/amgArtworkURL|song_spot|catalog\/track|ops=fit\(|i\.iheart\./i.test(t)) return null;
  if (/^https?:\/\//i.test(t) || /^\/\d+\//.test(t)) return null;
  if (/[=<>{}]/.test(t) && !/\s-\s/.test(t)) return null;
  if (/^[\d\s"':._\-]+$/.test(t)) return null;
  if (/^(live|on air|now playing|unknown|n\/?a|null)$/i.test(t)) return null;
  return t;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function broadcastMessage(msg) {
  try {
    const p = chrome.runtime.sendMessage(msg);
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    // no listeners
  }
}

async function restorePlayerState() {
  const result = await chrome.storage.local.get([
    'currentStation',
    'isPlaying',
    'volume',
    'nowPlayingTrack',
    'playbackId',
  ]);
  currentStation = result.currentStation || null;
  isPlaying = Boolean(result.isPlaying && currentStation);
  nowPlayingTrack = sanitizeTrackTitle(result.nowPlayingTrack) || null;
  playbackId = result.playbackId ?? null;
  if (result.volume !== undefined && result.volume !== null) {
    volume = normalizeVolume(result.volume);
  }
  if (isPlaying && currentStation) {
    chrome.action.setBadgeText({ text: '▶' });
    chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
  const { sleepTimer } = await chrome.storage.local.get('sleepTimer');
  if (sleepTimer && typeof sleepTimer.stopAt === 'number' && sleepTimer.timerId) {
    // Reconciled lazily by reconcileSleepTimer() inside ensureHydrated consumers / alarm checks.
  }
  hydrated = true;
}

function ensureHydrated() {
  if (hydrated) return Promise.resolve();
  if (!hydrationPromise) {
    hydrationPromise = restorePlayerState().catch((err) => {
      hydrationPromise = null;
      throw err;
    });
  }
  return hydrationPromise;
}

async function persistPlayerState() {
  await chrome.storage.local.set({
    currentStation,
    isPlaying,
    nowPlayingTrack,
    playbackId,
  });
}

async function broadcastPlayerState() {
  const { queue = [], queueIndex = 0 } = await chrome.storage.local.get(['queue', 'queueIndex']);
  broadcastMessage({
    type: 'PLAYER_STATE_UPDATED',
    data: {
      isPlaying,
      currentStation,
      volume: normalizeVolume(volume),
      nowPlayingTrack,
      queue,
      queueIndex: queueIndex ?? 0,
      playbackId,
    },
  });
}

void ensureHydrated();

try {
  chrome.runtime.setUninstallURL('https://radiox-chrome.vercel.app/feedback.html');
} catch {
  // ignored
}

async function initializeAbsentDefaults() {
  const keys = [
    'favorites',
    'recentStations',
    'customStations',
    'volume',
    'queue',
    'queueIndex',
    'settings',
  ];
  const existing = await chrome.storage.local.get(keys);
  const patch = {};
  if (!('favorites' in existing) || existing.favorites === undefined) patch.favorites = [];
  if (!('recentStations' in existing) || existing.recentStations === undefined) patch.recentStations = [];
  if (!('customStations' in existing) || existing.customStations === undefined) patch.customStations = [];
  if (!('volume' in existing) || existing.volume === undefined) patch.volume = 0.8;
  if (!('queue' in existing) || existing.queue === undefined) patch.queue = [];
  if (!('queueIndex' in existing) || existing.queueIndex === undefined) patch.queueIndex = 0;
  if (!('settings' in existing) || existing.settings === undefined) {
    patch.settings = { ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] };
  }
  if (Object.keys(patch).length > 0) {
    await chrome.storage.local.set(patch);
  }
}

chrome.runtime.onStartup?.addListener(async () => {
  await ensureHydrated();
  if (!(await hasOffscreenDocument())) {
    isPlaying = false;
    playbackId = null;
    await persistPlayerState();
    chrome.action.setBadgeText({ text: '' });
    await broadcastPlayerState();
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  await ensureHydrated();
  const reason = details?.reason;

  if (reason === 'install') {
    await initializeAbsentDefaults();
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
    } catch {
      // ignored
    }
    return;
  }

  if (reason === 'update') {
    await initializeAbsentDefaults();
    const { offscreenBuild } = await chrome.storage.local.get('offscreenBuild');
    let hasDoc = await hasOffscreenDocument();

    if (hasDoc && offscreenBuild !== OFFSCREEN_BUILD) {
      try {
        await chrome.offscreen.closeDocument();
      } catch {
        // stale offscreen may already be gone
      }
      await chrome.storage.local.remove('offscreenBuild');
      hasDoc = false;
    }

    if (!hasDoc) {
      isPlaying = false;
      playbackId = null;
      await persistPlayerState();
      chrome.action.setBadgeText({ text: '' });
      await broadcastPlayerState();
    }
  }
  // For chrome_update / shared_module_update / other reasons:
  // do NOT open welcome.html and do NOT wipe or migrate user data.
});

async function ensureOffscreenDocument() {
  const { offscreenBuild } = await chrome.storage.local.get('offscreenBuild');

  if (await hasOffscreenDocument()) {
    if (offscreenBuild === OFFSCREEN_BUILD) return;
    try {
      await chrome.offscreen.closeDocument();
    } catch {
      // continue and recreate
    }
    await chrome.storage.local.remove('offscreenBuild');
  }

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [chrome.offscreen.Reason?.AUDIO_PLAYBACK || 'AUDIO_PLAYBACK'],
    justification: 'Play internet radio streams in the background',
  });
  await chrome.storage.local.set({ offscreenBuild: OFFSCREEN_BUILD });
}

async function createOffscreenDocument() {
  if (!creatingOffscreenPromise) {
    creatingOffscreenPromise = ensureOffscreenDocument().finally(() => {
      creatingOffscreenPromise = null;
    });
  }
  return creatingOffscreenPromise;
}

async function hasOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL('offscreen.html');
  if (typeof chrome.runtime?.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl],
    });
    return Array.isArray(contexts) && contexts.some((ctx) => !ctx.documentUrl || ctx.documentUrl === offscreenUrl);
  }
  if (typeof globalThis.clients?.matchAll === 'function') {
    const matched = await globalThis.clients.matchAll();
    return Array.isArray(matched) && matched.some((c) => c.url === offscreenUrl);
  }
  return false;
}

async function sendToOffscreen(message) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
    }
  }
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return settings || {};
}

async function routeMediaCommand(command) {
  await ensureHydrated();
  switch (command) {
    case 'play':
      if (currentStation) await handleResume();
      break;
    case 'pause':
      await handlePause();
      break;
    case 'toggle-play':
      await handleTogglePlay();
      break;
    case 'stop-playback':
      await handleStop();
      break;
    case 'skip-next':
      await skipQueue(1);
      break;
    case 'skip-prev':
      await skipQueue(-1);
      break;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return;
  }

  if (message.source === 'offscreen') {
    (async () => {
      try {
        await ensureHydrated();

        if (message.type === 'MEDIA_COMMAND') {
          await routeMediaCommand(message.command);
          sendResponse({ success: true });
          return;
        }

        if (message.playbackId != null && message.playbackId !== playbackId) {
          sendResponse({ ignored: true });
          return;
        }

        if (message.type === 'STATUS') {
          switch (message.status) {
            case 'PLAYING':
              isPlaying = true;
              await persistPlayerState();
              chrome.action.setBadgeText({ text: '▶' });
              chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
              break;
            case 'PAUSED':
              isPlaying = false;
              await persistPlayerState();
              chrome.action.setBadgeText({ text: '' });
              break;
            case 'ENDED':
            case 'ERROR':
              isPlaying = false;
              playbackId = null;
              await persistPlayerState();
              chrome.action.setBadgeText({ text: '' });
              break;
          }
          broadcastMessage({
            source: 'offscreen',
            type: 'STATUS',
            status: message.status,
            message: message.message,
            playbackId: message.playbackId ?? playbackId,
          });
          await broadcastPlayerState();
        } else if (message.type === 'NOW_PLAYING') {
          const next = sanitizeTrackTitle(message.track);
          // Ignore empty/junk updates so a bad poll doesn't wipe the shown title
          if (!next || next === nowPlayingTrack) {
            sendResponse({ success: true });
            return;
          }
          nowPlayingTrack = next;
          await persistPlayerState();
          if (currentStation) {
            await appendTrackLog(nowPlayingTrack, currentStation);
          }
          broadcastMessage({
            type: 'NOW_PLAYING_UPDATE',
            track: nowPlayingTrack,
            station: message.station,
            playbackId: message.playbackId ?? playbackId,
          });
          await broadcastPlayerState();
        }
        sendResponse({ success: true });
      } catch (err) {
        console.error('Offscreen message error:', err);
        sendResponse({ error: err.message });
      }
    })();
    return true;
  }

  (async () => {
    try {
      await ensureHydrated();
      switch (message.type) {
        case 'PLAY':
          await handlePlay(message.data);
          sendResponse({ success: true });
          break;
        case 'STOP':
          await handleStop();
          sendResponse({ success: true });
          break;
        case 'PAUSE':
          await handlePause();
          sendResponse({ success: true });
          break;
        case 'RESUME':
          sendResponse(await handleResume());
          break;
        case 'SET_VOLUME':
          await handleSetVolume(message.data);
          sendResponse({ success: true });
          break;
        case 'SET_EQ':
          if (await hasOffscreenDocument()) {
            try {
              await sendToOffscreen({ target: 'offscreen', type: 'SET_EQ', data: message.data });
            } catch {
              // offscreen unavailable
            }
          }
          sendResponse({ success: true });
          break;
        case 'GET_STATE':
          sendResponse(await getPlayerState());
          break;
        case 'SET_QUEUE':
          await chrome.storage.local.set({
            queue: message.data?.queue || [],
            queueIndex: message.data?.index ?? 0,
          });
          await broadcastPlayerState();
          sendResponse({ success: true });
          break;
        case 'SKIP_NEXT':
          await skipQueue(1);
          sendResponse({ success: true });
          break;
        case 'SKIP_PREV':
          await skipQueue(-1);
          sendResponse({ success: true });
          break;
        case 'SET_SLEEP_TIMER':
          await setSleepTimer(message.data?.minutes ?? 0);
          sendResponse({ success: true });
          break;
        case 'GET_SLEEP_TIMER': {
          const timer = await reconcileSleepTimer();
          sendResponse({
            active: Boolean(timer && timer.stopAt > Date.now()),
            scheduledTime: timer?.stopAt ?? null,
          });
          break;
        }
        case 'ADD_FAVORITE':
          await addFavorite(message.data);
          sendResponse({ success: true });
          break;
        case 'REMOVE_FAVORITE':
          await removeFavorite(message.data);
          sendResponse({ success: true });
          break;
        case 'GET_FAVORITES':
          sendResponse(await getFavorites());
          break;
        case 'ADD_CUSTOM_STATION':
          await addCustomStation(message.data);
          sendResponse({ success: true });
          break;
        case 'GET_CUSTOM_STATIONS':
          sendResponse(await getCustomStations());
          break;
        case 'ADD_RECENT':
          await addRecent(message.data);
          sendResponse({ success: true });
          break;
        case 'GET_RECENT':
          sendResponse(await getRecent());
          break;
        case 'GET_TRACK_LOG':
          sendResponse(await getTrackLogEntries());
          break;
        case 'TOGGLE_SAVED_TRACK':
          sendResponse({ entries: await toggleSavedTrack(message.id) });
          break;
        case 'CLEAR_TRACK_LOG':
          await chrome.storage.local.set({ trackLog: [] });
          sendResponse({ success: true });
          break;
        case 'GET_STORAGE':
          sendResponse(await chrome.storage.local.get(message.key));
          break;
        case 'SET_STORAGE':
          await chrome.storage.local.set({ [message.key]: message.data });
          sendResponse({ success: true });
          break;
        case 'OPEN_EXTERNAL': {
          const url = typeof message.url === 'string' ? message.url.trim() : '';
          if (!/^https?:\/\//i.test(url)) {
            sendResponse({ success: false, error: 'invalid url' });
            break;
          }
          await chrome.tabs.create({ url, active: true });
          sendResponse({ success: true });
          break;
        }
        default:
          sendResponse({ success: false });
      }
    } catch (error) {
      console.error('Background error:', error);
      sendResponse({ error: error.message });
    }
  })();

  return true;
});

async function handlePlay(station) {
  await ensureHydrated();
  if (!station) {
    throw new Error('Missing station');
  }

  const nextId = nextPlaybackId();
  currentStation = station;
  playbackId = nextId;
  isPlaying = false;
  nowPlayingTrack = null;
  await persistPlayerState();

  try {
    await createOffscreenDocument();
  } catch (err) {
    if (playbackId === nextId) {
      isPlaying = false;
      playbackId = null;
      await persistPlayerState();
      chrome.action.setBadgeText({ text: '' });
      broadcastMessage({
        source: 'offscreen',
        type: 'STATUS',
        status: 'ERROR',
        playbackId: nextId,
        message: err?.message || 'Failed to create audio player',
      });
      await broadcastPlayerState();
    }
    throw err;
  }

  if (playbackId !== nextId) return;

  const settings = await getSettings();
  if (playbackId !== nextId) return;

  try {
    await sendToOffscreen({
      target: 'offscreen',
      type: 'PLAY',
      data: {
        playbackId: nextId,
        url: station.url_resolved || station.url,
        urls: station.urls || [],
        volume: normalizeVolume(volume),
        station,
        eqEnabled: settings.eqEnabled !== false,
        eqBands: settings.eqBands || [0, 0, 0, 0, 0],
      },
    });
  } catch (err) {
    if (playbackId === nextId) {
      isPlaying = false;
      playbackId = null;
      await persistPlayerState();
      chrome.action.setBadgeText({ text: '' });
      broadcastMessage({
        source: 'offscreen',
        type: 'STATUS',
        status: 'ERROR',
        playbackId: nextId,
        message: err?.message || 'Failed to reach audio player',
      });
      await broadcastPlayerState();
    }
    throw err;
  }

  if (playbackId !== nextId) return;

  await applyActiveSleepFadeIfNeeded();
  void incrementStationClicks(station.stationuuid);
  await addRecent(station);
  await broadcastPlayerState();

  try {
    if (settings.showNotifications && chrome.notifications?.create) {
      await chrome.notifications.create(`radiox-${Date.now()}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: 'Now Playing',
        message: `${station.name}${station.country ? ` · ${station.country}` : ''}`,
      });
    }
  } catch {
    // optional
  }
}

async function handlePause() {
  await ensureHydrated();
  const prevPlaybackId = playbackId;
  isPlaying = false;
  playbackId = null;
  // Keep currentStation, queue, volume, and last known nowPlayingTrack
  await persistPlayerState();
  chrome.action.setBadgeText({ text: '' });

  if (await hasOffscreenDocument()) {
    try {
      await sendToOffscreen({
        target: 'offscreen',
        type: 'PAUSE',
        data: { playbackId: prevPlaybackId },
      });
    } catch {
      // offscreen may have closed concurrently
    }
  }
  await broadcastPlayerState();
}

async function handleResume() {
  await ensureHydrated();
  if (!currentStation) {
    return { success: false, error: 'No station selected' };
  }

  const station = currentStation;
  const nextId = nextPlaybackId();
  playbackId = nextId;
  isPlaying = false;
  await persistPlayerState();

  try {
    await createOffscreenDocument();
  } catch (err) {
    if (playbackId === nextId) {
      isPlaying = false;
      playbackId = null;
      await persistPlayerState();
      chrome.action.setBadgeText({ text: '' });
      broadcastMessage({
        source: 'offscreen',
        type: 'STATUS',
        status: 'ERROR',
        playbackId: nextId,
        message: err?.message || 'Failed to create audio player',
      });
      await broadcastPlayerState();
    }
    throw err;
  }

  if (playbackId !== nextId) return { success: true };

  const settings = await getSettings();
  if (playbackId !== nextId) return { success: true };

  try {
    await sendToOffscreen({
      target: 'offscreen',
      type: 'PLAY',
      data: {
        playbackId: nextId,
        url: station.url_resolved || station.url,
        urls: station.urls || [],
        volume: normalizeVolume(volume),
        station,
        eqEnabled: settings.eqEnabled !== false,
        eqBands: settings.eqBands || [0, 0, 0, 0, 0],
      },
    });
  } catch (err) {
    if (playbackId === nextId) {
      isPlaying = false;
      playbackId = null;
      await persistPlayerState();
      chrome.action.setBadgeText({ text: '' });
      broadcastMessage({
        source: 'offscreen',
        type: 'STATUS',
        status: 'ERROR',
        playbackId: nextId,
        message: err?.message || 'Failed to reach audio player',
      });
      await broadcastPlayerState();
    }
    throw err;
  }

  if (playbackId === nextId) {
    await applyActiveSleepFadeIfNeeded();
    await broadcastPlayerState();
  }
  return { success: true };
}

async function handleTogglePlay() {
  await ensureHydrated();
  if (isPlaying) {
    await handlePause();
  } else if (currentStation) {
    await handleResume();
  }
}

async function handleStop() {
  await ensureHydrated();
  const prevPlaybackId = playbackId;
  isPlaying = false;
  playbackId = null;
  nowPlayingTrack = null;
  // Keep currentStation + queue so popup can resume / skip
  await persistPlayerState();
  chrome.action.setBadgeText({ text: '' });

  if (await hasOffscreenDocument()) {
    try {
      await sendToOffscreen({
        target: 'offscreen',
        type: 'STOP',
        data: { playbackId: prevPlaybackId },
      });
    } catch {
      // optional
    }
  }
  await broadcastPlayerState();
}

async function handleSetVolume(vol) {
  await ensureHydrated();
  volume = normalizeVolume(vol);
  await chrome.storage.local.set({ volume });
  if (await hasOffscreenDocument()) {
    try {
      await sendToOffscreen({ target: 'offscreen', type: 'SET_VOLUME', data: { volume } });
    } catch {
      // optional
    }
  }
  await broadcastPlayerState();
}

async function getPlayerState() {
  await ensureHydrated();
  const { queue, queueIndex } = await chrome.storage.local.get(['queue', 'queueIndex']);
  return {
    isPlaying,
    currentStation,
    volume: normalizeVolume(volume),
    nowPlayingTrack,
    queue: queue || [],
    queueIndex: queueIndex ?? 0,
    playbackId,
  };
}

async function skipQueue(direction) {
  await ensureHydrated();
  const { queue, queueIndex } = await chrome.storage.local.get(['queue', 'queueIndex']);
  if (!queue?.length) return;
  const newIndex = (queueIndex ?? 0) + direction;
  if (newIndex < 0 || newIndex >= queue.length) return;
  await chrome.storage.local.set({ queueIndex: newIndex });
  await handlePlay(queue[newIndex]);
}

const SLEEP_FADE_MS = 15_000;
const SLEEP_LEGACY_ALARM = 'sleep-timer';
const SLEEP_FADE_PREFIX = 'sleep-timer-fade:';
const SLEEP_STOP_PREFIX = 'sleep-timer-stop:';
let sleepTimerSeq = 0;

function makeSleepTimerId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  sleepTimerSeq += 1;
  return `sleep-${Date.now()}-${sleepTimerSeq}`;
}

async function clearSleepAlarms() {
  await chrome.alarms.clear(SLEEP_LEGACY_ALARM);
  if (typeof chrome.alarms.getAll === 'function') {
    const all = await chrome.alarms.getAll();
    for (const a of all || []) {
      if (a?.name?.startsWith(SLEEP_FADE_PREFIX) || a?.name?.startsWith(SLEEP_STOP_PREFIX)) {
        await chrome.alarms.clear(a.name);
      }
    }
  }
}

async function sendSleepFade(active, durationMs = 0, timerId = null, stopAt = null) {
  if (!(await hasOffscreenDocument())) return;
  try {
    await sendToOffscreen({
      target: 'offscreen',
      type: 'SET_FADE',
      data: {
        active: Boolean(active),
        playbackId,
        durationMs: Math.max(0, durationMs),
        timerId,
        stopAt,
      },
    });
  } catch {
    // offscreen may have closed concurrently
  }
}

async function clearSleepTimerState() {
  await clearSleepAlarms();
  await chrome.storage.local.remove('sleepTimer');
  await sendSleepFade(false);
}

async function applyActiveSleepFadeIfNeeded() {
  const { sleepTimer } = await chrome.storage.local.get('sleepTimer');
  if (!sleepTimer?.timerId || typeof sleepTimer.stopAt !== 'number') return;
  const remaining = sleepTimer.stopAt - Date.now();
  if (remaining <= 0) {
    await clearSleepTimerState();
    if (isPlaying || playbackId) {
      await handleStop();
    }
    broadcastMessage({ type: 'SLEEP_TIMER_ENDED' });
    return;
  }
  if (remaining <= SLEEP_FADE_MS) {
    await sendSleepFade(true, remaining, sleepTimer.timerId, sleepTimer.stopAt);
  }
}

async function reconcileSleepTimer() {
  const { sleepTimer } = await chrome.storage.local.get('sleepTimer');
  let active = sleepTimer?.timerId && typeof sleepTimer.stopAt === 'number' ? sleepTimer : null;

  const legacy = await chrome.alarms.get(SLEEP_LEGACY_ALARM);
  if (legacy) {
    await chrome.alarms.clear(SLEEP_LEGACY_ALARM);
    if (!active && typeof legacy.scheduledTime === 'number') {
      const migrated = { timerId: makeSleepTimerId(), stopAt: legacy.scheduledTime };
      await chrome.storage.local.set({ sleepTimer: migrated });
      active = migrated;
      const rem = migrated.stopAt - Date.now();
      if (rem > 0) {
        await chrome.alarms.create(`${SLEEP_STOP_PREFIX}${migrated.timerId}`, { when: migrated.stopAt });
        if (rem > SLEEP_FADE_MS) {
          await chrome.alarms.create(`${SLEEP_FADE_PREFIX}${migrated.timerId}`, { when: migrated.stopAt - SLEEP_FADE_MS });
        }
      }
    }
  }

  if (!active) return null;

  const remaining = active.stopAt - Date.now();
  if (remaining <= 0) {
    await clearSleepTimerState();
    if (isPlaying || playbackId) {
      await handleStop();
    }
    broadcastMessage({ type: 'SLEEP_TIMER_ENDED' });
    return null;
  }

  if (remaining <= SLEEP_FADE_MS && (isPlaying || playbackId)) {
    await sendSleepFade(true, remaining, active.timerId, active.stopAt);
  }
  return active;
}

async function setSleepTimer(minutes) {
  await ensureHydrated();
  await clearSleepAlarms();
  if (minutes > 0) {
    const timerId = makeSleepTimerId();
    const stopAt = Date.now() + minutes * 60_000;
    await chrome.storage.local.set({ sleepTimer: { timerId, stopAt } });
    await chrome.alarms.create(`${SLEEP_STOP_PREFIX}${timerId}`, { when: stopAt });
    const remaining = stopAt - Date.now();
    if (remaining > SLEEP_FADE_MS) {
      await chrome.alarms.create(`${SLEEP_FADE_PREFIX}${timerId}`, { when: stopAt - SLEEP_FADE_MS });
      await sendSleepFade(false, 0, timerId, stopAt);
    } else if (remaining > 0) {
      await sendSleepFade(true, remaining, timerId, stopAt);
    }
  } else {
    await chrome.storage.local.remove('sleepTimer');
    await sendSleepFade(false);
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const name = String(alarm?.name || '');
  if (!name.startsWith(SLEEP_FADE_PREFIX) && !name.startsWith(SLEEP_STOP_PREFIX) && name !== SLEEP_LEGACY_ALARM) {
    return;
  }
  await ensureHydrated();

  if (name === SLEEP_LEGACY_ALARM) {
    await reconcileSleepTimer();
    return;
  }

  const { sleepTimer } = await chrome.storage.local.get('sleepTimer');
  if (!sleepTimer?.timerId || typeof sleepTimer.stopAt !== 'number') {
    return;
  }

  if (name.startsWith(SLEEP_FADE_PREFIX)) {
    const alarmId = name.slice(SLEEP_FADE_PREFIX.length);
    if (alarmId !== sleepTimer.timerId) return;
    const remaining = sleepTimer.stopAt - Date.now();
    if (remaining <= 0) {
      await clearSleepTimerState();
      if (isPlaying || playbackId) {
        await handleStop();
      }
      broadcastMessage({ type: 'SLEEP_TIMER_ENDED' });
      return;
    }
    if (isPlaying || playbackId) {
      await sendSleepFade(true, Math.min(SLEEP_FADE_MS, remaining), sleepTimer.timerId, sleepTimer.stopAt);
    }
    return;
  }

  if (name.startsWith(SLEEP_STOP_PREFIX)) {
    const alarmId = name.slice(SLEEP_STOP_PREFIX.length);
    if (alarmId !== sleepTimer.timerId) return;
    await clearSleepTimerState();
    if (isPlaying || playbackId) {
      await handleStop();
    }
    broadcastMessage({ type: 'SLEEP_TIMER_ENDED' });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  try {
    await routeMediaCommand(command);
  } catch (err) {
    console.error('Command error:', command, err);
  }
});

async function addFavorite(station) {
  const { favorites = [] } = await chrome.storage.local.get('favorites');
  if (!favorites.find((f) => f.stationuuid === station.stationuuid)) {
    await chrome.storage.local.set({ favorites: [station, ...favorites].slice(0, 200) });
  }
}

async function removeFavorite(stationId) {
  const { favorites = [] } = await chrome.storage.local.get('favorites');
  await chrome.storage.local.set({ favorites: favorites.filter((f) => f.stationuuid !== stationId) });
}

async function getFavorites() {
  const { favorites } = await chrome.storage.local.get('favorites');
  return favorites || [];
}

async function addCustomStation(station) {
  const { customStations = [] } = await chrome.storage.local.get('customStations');
  await chrome.storage.local.set({ customStations: [station, ...customStations].slice(0, 50) });
}

async function getCustomStations() {
  const { customStations } = await chrome.storage.local.get('customStations');
  return customStations || [];
}

async function addRecent(station) {
  const { recentStations = [] } = await chrome.storage.local.get('recentStations');
  const updated = [station, ...recentStations.filter((r) => r.stationuuid !== station.stationuuid)].slice(0, 50);
  await chrome.storage.local.set({ recentStations: updated });
}

async function getRecent() {
  const { recentStations } = await chrome.storage.local.get('recentStations');
  return recentStations || [];
}

const TRACK_LOG_CAP = 200;
const TRACK_DUP_MS = 60_000;

function shouldSkipTrack(title, stationName) {
  const t = String(title || '').trim();
  if (!t || t.length < 3) return true;
  if (/^(live|on air|now playing|unknown|n\/a|null)$/i.test(t)) return true;
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nt = norm(t);
  const ns = norm(stationName || '');
  if (!nt) return true;
  if (nt === ns) return true;
  if (ns && (nt.includes(ns) || ns.includes(nt)) && Math.abs(nt.length - ns.length) < 8) return true;
  return false;
}

async function appendTrackLog(title, station) {
  if (shouldSkipTrack(title, station?.name)) return;
  const { trackLog = [] } = await chrome.storage.local.get('trackLog');
  const now = Date.now();
  const last = trackLog[0];
  if (
    last &&
    last.title === title.trim() &&
    last.stationUuid === station.stationuuid &&
    now - last.ts < TRACK_DUP_MS
  ) {
    return;
  }
  const entry = {
    id: `${station.stationuuid}:${now}:${title.trim().slice(0, 40)}`,
    title: title.trim(),
    stationName: station.name,
    stationUuid: station.stationuuid,
    favicon: station.favicon || '',
    homepage: station.homepage || '',
    ts: now,
    saved: false,
  };
  await chrome.storage.local.set({ trackLog: [entry, ...trackLog].slice(0, TRACK_LOG_CAP) });
}

async function getTrackLogEntries() {
  const { trackLog } = await chrome.storage.local.get('trackLog');
  return Array.isArray(trackLog) ? trackLog : [];
}

async function toggleSavedTrack(id) {
  const log = await getTrackLogEntries();
  const next = log.map((e) => (e.id === id ? { ...e, saved: !e.saved } : e));
  await chrome.storage.local.set({ trackLog: next });
  return next;
}

async function incrementStationClicks(stationUuid) {
  if (!stationUuid || stationUuid.startsWith('custom-') || stationUuid.startsWith('iprd-') || stationUuid.startsWith('irs-')) return;
  try {
    await fetch(`https://de1.api.radio-browser.info/json/url/${stationUuid}`, { cache: 'no-cache' });
  } catch {
    // stats only
  }
}

if (chrome.omnibox) {
  chrome.omnibox.onInputChanged.addListener(async (text, suggest) => {
    const requestId = ++omniboxRequestId;
    const q = String(text ?? '').trim();
    if (!q) {
      suggest([]);
      return;
    }
    try {
      const res = await fetch(`https://de1.api.radio-browser.info/json/stations/byname/${encodeURIComponent(q)}?limit=5`);
      if (requestId !== omniboxRequestId) return;
      if (!res || res.ok === false) {
        suggest([]);
        return;
      }
      const list = await res.json();
      if (requestId !== omniboxRequestId) return;
      if (!Array.isArray(list)) {
        suggest([]);
        return;
      }
      const suggestions = list
        .filter(
          (s) =>
            s &&
            typeof s === 'object' &&
            typeof s.stationuuid === 'string' &&
            s.stationuuid.trim() &&
            typeof s.name === 'string' &&
            s.name.trim(),
        )
        .slice(0, 5)
        .map((s) => {
          const name = escapeXml(s.name.trim());
          const country = escapeXml(typeof s.country === 'string' && s.country.trim() ? s.country.trim() : 'Global');
          const rawTags = typeof s.tags === 'string' && s.tags.trim() ? s.tags.trim().slice(0, 30) : 'Radio';
          const tags = escapeXml(rawTags);
          return {
            content: `rx-station:${s.stationuuid}`,
            description: `Play: <match>${name}</match> - <dim>${country} (${tags})</dim>`,
          };
        });
      suggest(suggestions);
    } catch {
      if (requestId === omniboxRequestId) suggest([]);
    }
  });

  chrome.omnibox.onInputEntered.addListener(async (text) => {
    if (typeof text === 'string' && text.startsWith('rx-station:')) {
      const uuid = text.slice('rx-station:'.length).trim();
      if (!uuid) return;
      try {
        const res = await fetch(`https://de1.api.radio-browser.info/json/stations/byuuid/${encodeURIComponent(uuid)}`);
        if (!res || res.ok === false) return;
        const list = await res.json();
        const station = Array.isArray(list) ? list[0] : null;
        if (station && typeof station === 'object' && (station.url_resolved || station.url)) {
          await handlePlay(station);
        }
      } catch {
        // error
      }
    }
  });
}