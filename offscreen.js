// RadioX Offscreen Audio Player — playback, EQ, ICY metadata, Media Session

const EQ_FREQS = [60, 230, 910, 3600, 14000];
const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [8, 5, 0, 0, 0],
  treble: [0, 0, 0, 5, 8],
  vocal: [-2, 0, 4, 4, 0],
  rock: [5, 3, -1, 2, 5],
  electronic: [6, 4, 0, 2, 4],
  acoustic: [4, 2, 0, 2, 4],
};

const ICY_INITIAL_DELAY_MS = 6000;
const ICY_INTERVAL_MS = 25000;
const ICY_TIMEOUT_MS = 3000;
const ICY_MAX_BYTES = 98304; // 96 KiB
const MAX_RETRIES = 3;

let audio = null;
let audioContext = null;
let sourceNode = null;
let gainNode = null;
let fadeGainNode = null;
let eqFilters = [];
let graphReady = false;
let eqEnabled = true;
let currentEqBands = EQ_PRESETS.flat.slice();
let currentVolume = 0.8;
let retryCount = 0;
let playRequestId = 0;
let currentPlaybackId = null;
let currentStation = null;
let currentStreamUrl = null;
let lastPlayData = null;
let sessionAbort = null;
let metadataDelayTimer = null;
let metadataFetchAbort = null;
let metadataProbeInFlight = false;
let icyDisabledForSession = false;
let icySessionRequestId = 0;
let retryTimer = null;
let failoverTimer = null;
let pendingStreamUrl = null;
let icyStreamUrl = null;
let lastIcyTitle = null;
let stallTimer = null;
let lastPlaybackTime = 0;
let streamCandidates = [];
let streamCandidateIndex = 0;
let activePlayRequestId = 0;
let isUnloading = false;

function getIcyConfig() {
  const override = globalThis.__RADIOX_TEST_ICY_CONFIG__;
  if (!override || typeof override !== 'object') {
    return {
      initialDelayMs: ICY_INITIAL_DELAY_MS,
      intervalMs: ICY_INTERVAL_MS,
      timeoutMs: ICY_TIMEOUT_MS,
      maxBytes: ICY_MAX_BYTES,
    };
  }
  return {
    initialDelayMs: override.initialDelayMs ?? ICY_INITIAL_DELAY_MS,
    intervalMs: override.intervalMs ?? ICY_INTERVAL_MS,
    timeoutMs: override.timeoutMs ?? ICY_TIMEOUT_MS,
    maxBytes: override.maxBytes ?? ICY_MAX_BYTES,
  };
}

function normalizeVolume(vol) {
  const n = Number(vol);
  if (!Number.isFinite(n)) return 0.8;
  return Math.min(1, Math.max(0, n));
}

function mediaErrorLabel(code) {
  switch (code) {
    case 1:
      return 'MEDIA_ERR_ABORTED';
    case 2:
      return 'MEDIA_ERR_NETWORK';
    case 3:
      return 'MEDIA_ERR_DECODE';
    case 4:
      return 'MEDIA_ERR_SRC_NOT_SUPPORTED';
    default:
      return null;
  }
}

function getErrorMessage(err) {
  // <audio> 'error' event → MediaError on target
  const mediaErr = err?.target?.error || (err?.code != null && err?.message != null ? err : null);
  if (mediaErr && typeof mediaErr === 'object' && 'code' in mediaErr) {
    return mediaErr.message || mediaErrorLabel(mediaErr.code) || `Media error ${mediaErr.code}`;
  }
  if (err?.name === 'AbortError') return 'AbortError';
  if (typeof err?.message === 'string' && err.message) return err.message;
  if (typeof err === 'string') return err;
  if (err?.type === 'error' && err?.target) {
    const me = err.target.error;
    if (me) return me.message || mediaErrorLabel(me.code) || 'Media element error';
  }
  return 'Playback error';
}

function isRecoverableError(err) {
  const message = getErrorMessage(err);
  if (err?.name === 'AbortError') return false;
  if (/interrupted|AbortError/i.test(message)) return false;
  return true;
}

function isFormatError(err) {
  const message = getErrorMessage(err).toLowerCase();
  const code = err?.target?.error?.code;
  return (
    code === 4 ||
    message.includes('format error') ||
    message.includes('no supported source') ||
    message.includes('src_not_supported') ||
    message.includes('media_err_src_not_supported') ||
    message.includes('demuxer') ||
    message.includes('pipeline_error')
  );
}

function notifyBackground(type, data = {}, playbackId = currentPlaybackId) {
  const payload = { source: 'offscreen', type, ...data };
  if (playbackId !== undefined && playbackId !== null) {
    payload.playbackId = playbackId;
  }
  chrome.runtime.sendMessage(payload).catch(() => {});
}

function sendMediaCommand(command) {
  chrome.runtime.sendMessage({ source: 'offscreen', type: 'MEDIA_COMMAND', command }).catch(() => {});
}

function clearRetryTimers() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (failoverTimer) {
    clearTimeout(failoverTimer);
    failoverTimer = null;
  }
}

function unloadAudio() {
  if (!audio) return;
  isUnloading = true;
  try {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  } finally {
    isUnloading = false;
  }
}

function cancelActiveSession() {
  playRequestId++;
  retryCount = 0;
  clearRetryTimers();
  if (sessionAbort) {
    sessionAbort.abort();
    sessionAbort = null;
  }
  pendingStreamUrl = null;
  stopMetadataPoll();
  stopStallWatch();
  cancelFade();
  unloadAudio();
}

function initAudioGraph() {
  if (graphReady) return;
  audio = new Audio();
  audio.preload = 'none';

  audioContext = new AudioContext();
  sourceNode = audioContext.createMediaElementSource(audio);
  gainNode = audioContext.createGain();
  fadeGainNode = audioContext.createGain();
  fadeGainNode.gain.value = 1;

  eqFilters = EQ_FREQS.map((freq) => {
    const filter = audioContext.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.value = freq;
    filter.Q.value = 1.4;
    filter.gain.value = 0;
    return filter;
  });

  let node = sourceNode;
  eqFilters.forEach((f) => {
    node.connect(f);
    node = f;
  });
  node.connect(gainNode);
  gainNode.connect(fadeGainNode);
  fadeGainNode.connect(audioContext.destination);

  gainNode.gain.value = currentVolume;
  applyEq(currentEqBands, eqEnabled);
  graphReady = true;

  audio.addEventListener('error', (e) => {
    if (isUnloading || activePlayRequestId !== playRequestId) return;
    handleAudioError(e, activePlayRequestId, currentPlaybackId);
  });
  audio.addEventListener('playing', () => {
    if (isUnloading || activePlayRequestId !== playRequestId || !audio?.src) return;
    const requestId = activePlayRequestId;
    const playbackId = currentPlaybackId;
    retryCount = 0;
    lastPlaybackTime = audio.currentTime;
    if (audioContext?.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
    notifyBackground('STATUS', { status: 'PLAYING' }, playbackId);
    startStallWatch(requestId, playbackId);
    const probeUrl = pendingStreamUrl || icyStreamUrl || currentStreamUrl;
    if (probeUrl && currentStation && !icyDisabledForSession && isDirectAudioUrl(probeUrl)) {
      pendingStreamUrl = null;
      startMetadataPoll(probeUrl, currentStation, requestId, playbackId);
    } else {
      pendingStreamUrl = null;
    }
  });
  audio.addEventListener('pause', () => {
    if (isUnloading || activePlayRequestId !== playRequestId || !audio?.src) return;
    const playbackId = currentPlaybackId;
    cancelActiveSession();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    notifyBackground('STATUS', { status: 'PAUSED' }, playbackId);
  });
  audio.addEventListener('ended', () => {
    if (isUnloading || activePlayRequestId !== playRequestId) return;
    const playbackId = currentPlaybackId;
    cancelActiveSession();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    notifyBackground('STATUS', { status: 'ENDED' }, playbackId);
  });
  audio.addEventListener('timeupdate', () => {
    if (audio && !audio.paused) lastPlaybackTime = audio.currentTime;
  });
}

function getAudio() {
  if (!graphReady) initAudioGraph();
  return audio;
}

function applyEq(bands, enabled) {
  if (enabled !== undefined) {
    eqEnabled = enabled !== false;
  }
  if (bands !== undefined && bands !== null) {
    currentEqBands = bands.slice(0, EQ_FREQS.length);
  }
  const values = currentEqBands || EQ_PRESETS.flat;
  eqFilters.forEach((filter, i) => {
    filter.gain.value = eqEnabled ? (values[i] ?? 0) : 0;
  });
}

function cancelFade() {
  if (!fadeGainNode || !audioContext) return;
  const g = fadeGainNode.gain;
  const now = audioContext.currentTime || 0;
  try {
    if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
    if (typeof g.setValueAtTime === 'function') g.setValueAtTime(1, now);
    else g.value = 1;
  } catch {
    g.value = 1;
  }
}

function applyFade(data = {}) {
  initAudioGraph();
  if (!fadeGainNode || !audioContext) return;
  if (!data.active) {
    cancelFade();
    return;
  }
  const durationMs = Math.max(0, Number(data.durationMs) || 0);
  const g = fadeGainNode.gain;
  const now = audioContext.currentTime || 0;
  try {
    if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
    if (durationMs <= 0) {
      if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, now);
      else g.value = 0;
      return;
    }
    const startVal = Number.isFinite(g.value) ? Math.min(1, Math.max(0, g.value)) : 1;
    if (typeof g.setValueAtTime === 'function') g.setValueAtTime(startVal, now);
    if (typeof g.linearRampToValueAtTime === 'function') {
      g.linearRampToValueAtTime(0, now + durationMs / 1000);
    } else {
      g.value = 0;
    }
  } catch {
    g.value = 0;
  }
}

function setVolume(vol) {
  currentVolume = normalizeVolume(vol);
  if (gainNode) gainNode.gain.value = currentVolume;
  else if (audio) audio.volume = currentVolume;
}

/** Next.js aggregator hosts — broken logos return 404 HTML + font preload Link headers. */
const HTML_TRAP_HOST =
  /^(?:www\.)?(?:radio\.(?:fr|de|net|at|es|pl|it|pt)|rinse\.fm|mytuner-radio\.com|tunein\.com)$/i;

function isAllowedMediaImageUrl(src) {
  try {
    if (!src || src === 'null' || src === 'undefined') return false;
    const u = new URL(src);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const path = u.pathname || '/';
    if (path === '/' || path === '') return false;
    if (HTML_TRAP_HOST.test(u.hostname)) return false;
    if (/\.(m3u8?|pls|asx|html?|php)(\?|$)/i.test(path)) return false;
    if (/\.(png|jpe?g|gif|webp|ico|svg|avif)(\?|$)/i.test(path)) return true;
    if (
      u.hostname.includes('googleusercontent.com') ||
      u.hostname.includes('google.com') ||
      u.hostname.includes('duckduckgo.com') ||
      u.hostname.includes('gstatic.com')
    ) {
      return true;
    }
    return /\/(images?|img|logo|favicon|static|media)\b/i.test(path);
  } catch {
    return false;
  }
}

function getMediaArtwork(station) {
  try {
    const favicon = station.favicon || '';
    if (favicon && isAllowedMediaImageUrl(favicon)) {
      return [{ src: favicon, sizes: '128x128', type: 'image/png' }];
    }

    const homepage = station.homepage || station.url_resolved || station.url || '';
    if (!homepage) return [];
    let hostname;
    try {
      hostname = new URL(homepage).hostname;
    } catch {
      return [];
    }
    if (HTML_TRAP_HOST.test(hostname)) {
      // Prefer a real brand host when homepage is an aggregator
      hostname = hostname.replace(/^www\./, '');
    }
    const src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=128`;
    if (!isAllowedMediaImageUrl(src)) return [];

    return [{ src, sizes: '128x128', type: 'image/png' }];
  } catch {
    return [];
  }
}

function isDirectAudioUrl(url) {
  if (!url) return false;
  const u = url.toLowerCase();
  if (u.includes('.m3u8')) return false;
  return true;
}

function scoreStreamUrl(url, bitrate = 0) {
  const u = url.toLowerCase();
  if (u.includes('.m3u8')) return -10000;
  let s = u.startsWith('https') ? 5 : 0;
  if (u.includes('flv') || u.includes('.flv')) s -= 80;
  if (u.includes('aacp') || u.includes('aac+')) s -= 40;
  if (/(^|[-_/])aac([_-]|$)|\.aac(\?|$)/.test(u)) s -= 15;
  if (u.includes('mp3') || u.includes('mpeg')) s += 30;
  if (/(^|[-_/.])(ogg|opus)([-_/.?]|$)/.test(u) || u.endsWith('.ogg')) s -= 20;
  // Bitrate tiebreak: prefer higher known bitrate; treat 0 as ~96
  const br = bitrate > 0 ? bitrate : 96;
  s += Math.min(40, br / 8);
  return s;
}

async function resolvePlaylistUrls(url, requestId, sessionSignal) {
  if (requestId !== playRequestId || sessionSignal?.aborted) return [];
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8')) return [];
  if (!lower.includes('.m3u') && !lower.includes('.pls') && !lower.includes('.asx')) {
    return [url];
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const onAbort = () => controller.abort();
  sessionSignal?.addEventListener('abort', onAbort, { once: true });
  const found = [];

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (requestId !== playRequestId || sessionSignal?.aborted) {
      response.body?.cancel?.().catch(() => {});
      return [];
    }
    const text = await response.text();
    if (requestId !== playRequestId || sessionSignal?.aborted) return [];

    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (/^https?:\/\//i.test(trimmed)) {
        found.push(trimmed);
        continue;
      }
      const plsMatch = trimmed.match(/^File\d=(.+)$/i);
      if (plsMatch) found.push(plsMatch[1].trim());
    }
  } catch (err) {
    if (requestId === playRequestId && !sessionSignal?.aborted) {
      console.warn('Playlist resolve failed:', getErrorMessage(err));
    }
  } finally {
    clearTimeout(timeout);
    sessionSignal?.removeEventListener('abort', onAbort);
  }

  if (requestId !== playRequestId || sessionSignal?.aborted) return [];
  return found.filter((u) => isDirectAudioUrl(u)).sort((a, b) => scoreStreamUrl(b) - scoreStreamUrl(a));
}

/** Follow redirects; drop HTML/JSON that cause Format error. Soft-fail if probe flaky. */
async function normalizePlayableUrl(url, requestId, sessionSignal) {
  if (requestId !== playRequestId || sessionSignal?.aborted) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  const onAbort = () => controller.abort();
  sessionSignal?.addEventListener('abort', onAbort, { once: true });
  let response = null;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      signal: controller.signal,
      redirect: 'follow',
    });
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    try {
      response.body?.cancel?.().catch?.(() => {});
    } catch {
      // ignore
    }
    if (requestId !== playRequestId || sessionSignal?.aborted) return null;
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('mpegurl')) {
      return null;
    }
    if (response.ok || response.status === 206) return response.url || url;
    // Some Icecast endpoints reject Range — still hand URL to <audio>
    return url;
  } catch {
    if (requestId !== playRequestId || sessionSignal?.aborted) return null;
    return url;
  } finally {
    clearTimeout(timeout);
    sessionSignal?.removeEventListener('abort', onAbort);
    try {
      response?.body?.cancel?.().catch?.(() => {});
    } catch {
      // ignore
    }
    controller.abort();
  }
}

async function buildStreamCandidates(data, requestId, sessionSignal) {
  const raw = [];
  const push = (u) => {
    if (u && typeof u === 'string') raw.push(u.trim());
  };
  push(data.url);
  (data.urls || []).forEach(push);
  (data.station?.urls || []).forEach(push);
  push(data.station?.url_resolved);
  push(data.station?.url);

  const expanded = [];
  for (const u of raw) {
    if (requestId !== playRequestId || sessionSignal?.aborted) return [];
    const resolved = await resolvePlaylistUrls(u, requestId, sessionSignal);
    if (requestId !== playRequestId || sessionSignal?.aborted) return [];
    if (resolved.length) expanded.push(...resolved);
    else if (isDirectAudioUrl(u)) expanded.push(u);
  }

  if (requestId !== playRequestId || sessionSignal?.aborted) return [];
  const unique = [...new Set(expanded)].filter(isDirectAudioUrl);
  const br = data.station?.bitrate || data.bitrate || 0;
  unique.sort((a, b) => scoreStreamUrl(b, br) - scoreStreamUrl(a, br));
  return unique;
}

function updateMediaSession(station, trackTitle) {
  if (!('mediaSession' in navigator) || !station) return;

  const title = trackTitle || station.name;
  const artist = trackTitle ? station.name : (station.country || 'RadioX');

  try {
    const artwork = getMediaArtwork(station).filter((img) => isAllowedMediaImageUrl(img.src));
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: 'Internet Radio',
      ...(artwork.length > 0 ? { artwork } : {}),
    });
  } catch (e) {
    console.warn('Media session metadata failed:', e);
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album: 'Internet Radio',
      });
    } catch {
      // text-only metadata — never pass chrome-extension:// artwork
    }
  }

  navigator.mediaSession.playbackState = audio && !audio.paused ? 'playing' : 'paused';

  try {
    navigator.mediaSession.setActionHandler('play', () => {
      sendMediaCommand('toggle-play');
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      sendMediaCommand('pause');
    });
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      sendMediaCommand('skip-prev');
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      sendMediaCommand('skip-next');
    });
  } catch {
    // Some handlers may not be supported
  }
}

function parseIcyMetaBlock(bytes) {
  const text = new TextDecoder('utf-8').decode(bytes);
  const match =
    text.match(/StreamTitle='([^']*)'/) ||
    text.match(/StreamTitle="([^"]*)"/) ||
    text.match(/StreamTitle=([^;]+)/);
  const raw = match?.[1]?.trim() || null;
  return sanitizeIcyTitle(raw);
}

/** Clean iHeart / broken ICY titles — never show amgArtworkURL soup in the player. */
function sanitizeIcyTitle(raw) {
  if (!raw) return null;
  let t = String(raw).trim();
  if (!t) return null;

  const attr =
    t.match(/\btext="([^"]{2,140})"/i) ||
    t.match(/\btitle="([^"]{2,140})"/i) ||
    t.match(/\bsong_title="([^"]{2,140})"/i);
  if (attr) t = attr[1].trim();

  // Cut attribute soup after a real title fragment
  t = t.split(/\s+(?:amgArtworkURL|song_spot|ads_url|itunes|artworkURL|length=)/i)[0].trim();
  t = t.replace(/^[\s\-–—_|"':]+|[\s\-–—_|"':]+$/g, '').trim();

  if (!t || t.length < 2 || t.length > 160) return null;
  if (/^https?:\/\//i.test(t)) return null;
  if (/^\/\d+\//.test(t) || /catalog\/track/i.test(t)) return null;
  if (/amgArtworkURL|song_spot|ops=fit\(|i\.iheart\./i.test(t)) return null;
  if (/[=<>{}]/.test(t)) return null;
  if (/^[\d\s"':._\-]+$/.test(t)) return null;
  if (/^(live|on air|now playing|unknown|n\/?a|null)$/i.test(t)) return null;

  return t;
}

function concatUint8(arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  arrays.forEach((a) => {
    out.set(a, offset);
    offset += a.length;
  });
  return out;
}

function emitIcyTitle(title, station, requestId, playbackId) {
  if (!title || !currentStation) return;
  if (requestId !== playRequestId || playbackId !== currentPlaybackId) return;
  if (title === lastIcyTitle) return;
  lastIcyTitle = title;
  notifyBackground('NOW_PLAYING', { track: title, station }, playbackId);
  updateMediaSession(station, title);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const t = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isIcySessionActive(requestId, playbackId, sessionSignal) {
  return (
    requestId === playRequestId &&
    playbackId === currentPlaybackId &&
    !sessionSignal?.aborted &&
    !icyDisabledForSession
  );
}

/** Single bounded ICY probe — stops after first usable title, timeout, or byte cap. */
async function probeIcyMetadata(streamUrl, sessionSignal, requestId, playbackId, cfg) {
  if (!isDirectAudioUrl(streamUrl)) {
    return { title: null, disableSession: true };
  }
  if (!isIcySessionActive(requestId, playbackId, sessionSignal)) {
    return { title: null, disableSession: false, cancelled: true };
  }

  const probeController = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    probeController.abort();
  }, cfg.timeoutMs);

  const onSessionAbort = () => probeController.abort();
  sessionSignal?.addEventListener('abort', onSessionAbort, { once: true });

  let response = null;
  let reader = null;

  try {
    response = await fetch(streamUrl, {
      method: 'GET',
      headers: { 'Icy-MetaData': '1' },
      signal: probeController.signal,
    });

    if (!isIcySessionActive(requestId, playbackId, sessionSignal)) {
      return { title: null, disableSession: false, cancelled: true };
    }

    // Station rejected the additional ICY connection (e.g. 401/403/429/503) — stop probing.
    if (!response.ok) {
      return { title: null, disableSession: true };
    }

    const metaInt = Number.parseInt(response.headers.get('icy-metaint') || '', 10);
    if (!Number.isFinite(metaInt) || metaInt <= 0 || !response.body) {
      return { title: null, disableSession: true };
    }

    reader = response.body.getReader();
    let buf = new Uint8Array(0);
    let bytesExamined = 0;

    const pull = async (needed) => {
      while (buf.length < needed) {
        if (bytesExamined >= cfg.maxBytes) return false;
        if (probeController.signal.aborted || !isIcySessionActive(requestId, playbackId, sessionSignal)) {
          return false;
        }
        const { done, value } = await reader.read();
        if (done || !value || value.byteLength === 0) return false;
        const remaining = cfg.maxBytes - bytesExamined;
        if (remaining <= 0) return false;
        const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        bytesExamined += chunk.byteLength;
        buf = concatUint8([buf, chunk]);
      }
      return true;
    };

    while (
      !probeController.signal.aborted &&
      isIcySessionActive(requestId, playbackId, sessionSignal)
    ) {
      if (!(await pull(metaInt + 1))) break;
      const metaLength = buf[metaInt] * 16;
      buf = buf.slice(metaInt + 1);
      if (metaLength <= 0) continue;
      if (!(await pull(metaLength))) break;
      const metaBytes = buf.slice(0, metaLength);
      buf = buf.slice(metaLength);
      const title = parseIcyMetaBlock(metaBytes);
      if (title) {
        return { title, disableSession: false };
      }
    }

    return { title: null, disableSession: false };
  } catch {
    if (!isIcySessionActive(requestId, playbackId, sessionSignal)) {
      return { title: null, disableSession: false, cancelled: true };
    }
    if (timedOut) {
      return { title: null, disableSession: false };
    }
    // Connection refused / network rejection on secondary ICY connection — stop probing.
    return { title: null, disableSession: true };
  } finally {
    clearTimeout(timeout);
    sessionSignal?.removeEventListener('abort', onSessionAbort);
    try {
      if (reader) reader.cancel().catch(() => {});
      else response?.body?.cancel?.().catch?.(() => {});
    } catch {
      // ignore
    }
    try {
      probeController.abort();
    } catch {
      // ignore
    }
  }
}

function stopMetadataPollTimersOnly() {
  if (metadataDelayTimer) {
    clearTimeout(metadataDelayTimer);
    metadataDelayTimer = null;
  }
  if (metadataFetchAbort) {
    metadataFetchAbort.abort();
    metadataFetchAbort = null;
  }
  metadataProbeInFlight = false;
}

function stopMetadataPoll() {
  stopMetadataPollTimersOnly();
  icySessionRequestId = 0;
  lastIcyTitle = null;
}

function startMetadataPoll(url, station, requestId = activePlayRequestId, playbackId = currentPlaybackId) {
  if (!isDirectAudioUrl(url)) return;
  if (requestId !== playRequestId || playbackId !== currentPlaybackId) return;
  if (icyDisabledForSession) return;
  if (
    icySessionRequestId === requestId &&
    (metadataProbeInFlight || metadataDelayTimer || metadataFetchAbort)
  ) {
    return;
  }

  stopMetadataPollTimersOnly();
  icyStreamUrl = url;
  icySessionRequestId = requestId;

  const cfg = getIcyConfig();
  const ac = new AbortController();
  metadataFetchAbort = ac;

  const scheduleNext = (delayMs) => {
    if (
      ac.signal.aborted ||
      icyDisabledForSession ||
      requestId !== playRequestId ||
      playbackId !== currentPlaybackId
    ) {
      return;
    }
    metadataDelayTimer = setTimeout(() => {
      metadataDelayTimer = null;
      void runProbe();
    }, delayMs);
  };

  const runProbe = async () => {
    if (
      ac.signal.aborted ||
      icyDisabledForSession ||
      requestId !== playRequestId ||
      playbackId !== currentPlaybackId
    ) {
      return;
    }
    metadataProbeInFlight = true;
    let result = null;
    try {
      result = await probeIcyMetadata(url, ac.signal, requestId, playbackId, cfg);
    } finally {
      metadataProbeInFlight = false;
    }
    if (
      ac.signal.aborted ||
      requestId !== playRequestId ||
      playbackId !== currentPlaybackId
    ) {
      return;
    }
    if (result?.disableSession) {
      icyDisabledForSession = true;
      stopMetadataPollTimersOnly();
      return;
    }
    if (result?.title) {
      emitIcyTitle(result.title, station, requestId, playbackId);
    }
    scheduleNext(cfg.intervalMs);
  };

  // Wait until audio connection is stable — parallel fetch breaks some Icecast servers.
  scheduleNext(cfg.initialDelayMs);
}

function startStallWatch(requestId = activePlayRequestId, playbackId = currentPlaybackId) {
  stopStallWatch();
  let lastCheck = lastPlaybackTime;
  stallTimer = setInterval(() => {
    if (requestId !== playRequestId || !audio || audio.paused) return;

    // Live streams often keep currentTime at 0 — only detect stalls when time advances
    if (audio.currentTime > 0 && audio.currentTime === lastCheck) {
      console.warn('Stream stall detected, retrying...');
      handleAudioError({ message: 'Stream stalled' }, requestId, playbackId);
    }
    lastCheck = audio.currentTime;
  }, 15000);
}

function stopStallWatch() {
  if (stallTimer) {
    clearInterval(stallTimer);
    stallTimer = null;
  }
}

function handleAudioError(e, requestId = activePlayRequestId, playbackId = currentPlaybackId) {
  if (requestId !== playRequestId) return;
  const detail = getErrorMessage(e);
  if (/interrupted|AbortError/i.test(detail)) {
    // Station switch race — not a real failure
    return;
  }
  console.warn('Audio error:', detail);

  if (!isRecoverableError(e)) {
    cancelActiveSession();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    notifyBackground('STATUS', { status: 'ERROR', message: detail || 'Playback failed' }, playbackId);
    return;
  }

  // Format / unsupported source → next candidate, not same URL again
  if (isFormatError(e) && streamCandidateIndex + 1 < streamCandidates.length) {
    streamCandidateIndex += 1;
    retryCount = 0;
    console.warn('Trying another stream format…');
    if (failoverTimer) clearTimeout(failoverTimer);
    const sessionSignal = sessionAbort?.signal;
    failoverTimer = setTimeout(() => {
      failoverTimer = null;
      if (requestId !== playRequestId) return;
      playCandidate(requestId, playbackId, sessionSignal).catch((err) => {
        if (requestId !== playRequestId) return;
        const msg = getErrorMessage(err);
        if (!/interrupted|AbortError/i.test(msg)) {
          console.warn('Candidate failover failed:', msg);
        }
      });
    }, 150);
    return;
  }

  if (retryCount >= MAX_RETRIES || !audio?.src) {
    cancelActiveSession();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    notifyBackground('STATUS', { status: 'ERROR', message: detail || 'Playback failed' }, playbackId);
    return;
  }

  retryCount++;
  const src = audio.src;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(async () => {
    retryTimer = null;
    if (requestId !== playRequestId || !audio || audio.src !== src) return;
    try {
      await audio.play();
    } catch (err) {
      if (requestId !== playRequestId) return;
      const msg = getErrorMessage(err);
      if (isRecoverableError(err) && !/interrupted/i.test(msg)) {
        console.warn('Retry failed:', msg);
      }
    }
  }, 2000);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.target !== 'offscreen') return;

  (async () => {
    try {
      switch (message.type) {
        case 'PLAY':
          await playStream(message.data);
          sendResponse({ success: true });
          break;
        case 'STOP':
          stopStream(message.data?.playbackId);
          sendResponse({ success: true });
          break;
        case 'PAUSE':
          pauseStream(message.data?.playbackId);
          sendResponse({ success: true });
          break;
        case 'RESUME':
          await resumeStream(message.data);
          sendResponse({ success: true });
          break;
        case 'SET_VOLUME': {
          const vol = message.data?.volume ?? message.data;
          setVolume(vol);
          sendResponse({ success: true });
          break;
        }
        case 'SET_EQ':
          applyEq(message.data?.bands, message.data?.enabled);
          sendResponse({ success: true });
          break;
        case 'SET_FADE':
          applyFade(message.data);
          sendResponse({ success: true });
          break;
        default:
          sendResponse({ success: false });
      }
    } catch (error) {
      const msg = getErrorMessage(error);
      if (!/interrupted|AbortError/i.test(msg)) {
        console.warn('Offscreen error:', msg);
      }
      sendResponse({ error: msg });
    }
  })();

  return true;
});

async function playCandidate(requestId, playbackId, sessionSignal) {
  while (streamCandidateIndex < streamCandidates.length) {
    if (requestId !== playRequestId || sessionSignal?.aborted) return;

    const rawUrl = streamCandidates[streamCandidateIndex];
    const streamUrl = await normalizePlayableUrl(rawUrl, requestId, sessionSignal);
    if (requestId !== playRequestId || sessionSignal?.aborted) return;
    if (!streamUrl || !isDirectAudioUrl(streamUrl)) {
      streamCandidateIndex += 1;
      continue;
    }

    unloadAudio();
    try {
      await sleep(40, sessionSignal);
    } catch {
      return;
    }
    if (requestId !== playRequestId || sessionSignal?.aborted) return;

    audio.src = streamUrl;
    currentStreamUrl = streamUrl;
    pendingStreamUrl = streamUrl;
    updateMediaSession(currentStation, null);

    try {
      await audio.play();
      if (requestId !== playRequestId || sessionSignal?.aborted) return;
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      return;
    } catch (err) {
      if (requestId !== playRequestId || sessionSignal?.aborted || !isRecoverableError(err)) return;
      if (isFormatError(err) && streamCandidateIndex + 1 < streamCandidates.length) {
        console.warn('Trying next stream URL after format error:', streamUrl);
        streamCandidateIndex += 1;
        continue;
      }
      handleAudioError(err, requestId, playbackId);
      return;
    }
  }

  if (requestId !== playRequestId || sessionSignal?.aborted) return;
  cancelActiveSession();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'none';
  }
  notifyBackground(
    'STATUS',
    {
      status: 'ERROR',
      message: 'No supported stream format for this station',
    },
    playbackId
  );
}

async function playStream(data = {}) {
  cancelActiveSession();
  const requestId = playRequestId;
  activePlayRequestId = requestId;
  currentPlaybackId = data.playbackId ?? null;
  const playbackId = currentPlaybackId;
  const ac = new AbortController();
  sessionAbort = ac;

  icyDisabledForSession = false;
  icyStreamUrl = null;
  currentStreamUrl = null;
  lastIcyTitle = null;
  initAudioGraph();
  currentStation = data.station || { name: 'Radio', country: '' };
  lastPlayData = { ...data };

  setVolume(data.volume ?? currentVolume);
  applyEq(data.eqBands ?? currentEqBands, data.eqEnabled ?? eqEnabled);

  streamCandidates = await buildStreamCandidates(data, requestId, ac.signal);
  if (requestId !== playRequestId || ac.signal.aborted) return;
  streamCandidateIndex = 0;

  if (!streamCandidates.length) {
    cancelActiveSession();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    notifyBackground(
      'STATUS',
      {
        status: 'ERROR',
        message: 'Could not resolve stream URL',
      },
      playbackId
    );
    return;
  }

  if (audioContext.state === 'suspended') {
    await audioContext.resume();
    if (requestId !== playRequestId || ac.signal.aborted) return;
  }

  await playCandidate(requestId, playbackId, ac.signal);
}

function pauseStream(requestedPlaybackId) {
  if (
    requestedPlaybackId != null &&
    currentPlaybackId != null &&
    requestedPlaybackId !== currentPlaybackId
  ) {
    return;
  }
  const playbackId = requestedPlaybackId ?? currentPlaybackId;
  cancelActiveSession();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'paused';
  }
  notifyBackground('STATUS', { status: 'PAUSED' }, playbackId);
}

async function resumeStream(data = {}) {
  const playbackId = data?.playbackId ?? currentPlaybackId;
  if (audio && audio.src && !audio.paused && activePlayRequestId === playRequestId) {
    return;
  }
  const source =
    lastPlayData ||
    (currentStation
      ? {
          url: currentStreamUrl || currentStation.url_resolved || currentStation.url,
          urls: currentStation.urls,
          station: currentStation,
        }
      : null);
  if (!source) {
    cancelActiveSession();
    return;
  }
  await playStream({
    ...source,
    playbackId,
    volume: currentVolume,
    eqBands: currentEqBands,
    eqEnabled,
  });
}

function stopStream(requestedPlaybackId) {
  if (
    requestedPlaybackId != null &&
    currentPlaybackId != null &&
    requestedPlaybackId !== currentPlaybackId
  ) {
    return;
  }
  cancelActiveSession();
  currentPlaybackId = null;
  currentStreamUrl = null;
  pendingStreamUrl = null;
  icyStreamUrl = null;
  lastIcyTitle = null;
  streamCandidates = [];
  streamCandidateIndex = 0;
  lastPlayData = null;

  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'none';
  }
}
