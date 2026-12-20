import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChromeMock, loadClassicScript } from './fixtures/chrome-mock.mjs';
import { startFixtureServer } from './fixtures/fixture-server.mjs';
import { SAMPLE_STATIONS } from './fixtures/stations.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OFFSCREEN_PATH = path.resolve(__dirname, '..', 'offscreen.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(predicate, timeoutMs = 4000, stepMs = 15) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await wait(stepMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

function createHarness(options = {}) {
  const chromeMock = createChromeMock({}, options.chromeOptions || {});
  const audioInstances = [];
  const audioContextInstances = [];
  const actionHandlers = new Map();
  const fetchEvents = [];

  const mediaSession = {
    metadata: null,
    playbackState: 'none',
    setActionHandler(name, fn) {
      actionHandlers.set(name, fn);
    },
  };

  class FakeMediaMetadata {
    constructor(init) {
      Object.assign(this, init);
    }
  }

  class FakeAudio {
    constructor() {
      this._src = '';
      this._hasSrc = false;
      this._streamAbort = null;
      this._listeners = new Map();
      this.preload = 'auto';
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
      this.playCalls = 0;
      this.pauseCalls = 0;
      this.loadCalls = 0;
      this.removeSrcCalls = 0;
      this.removedWithoutLoad = false;
      audioInstances.push(this);
    }

    get src() {
      return this._src;
    }

    set src(val) {
      this._src = String(val ?? '');
      this._hasSrc = this._src.length > 0;
    }

    removeAttribute(name) {
      if (name === 'src') {
        this.removeSrcCalls += 1;
        this._src = '';
        this._hasSrc = false;
        this.removedWithoutLoad = true;
      }
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }

    emit(type, event = { type, target: this }) {
      const list = this._listeners.get(type) || [];
      for (const fn of [...list]) fn(event);
    }

    _abortAudioStream() {
      if (this._streamAbort) {
        this._streamAbort.abort();
        this._streamAbort = null;
      }
    }

    pause() {
      this.pauseCalls += 1;
      if (!this.paused) {
        this.paused = true;
        // Mirrors Chromium: pause() alone does NOT abort the live stream connection.
        this.emit('pause');
      }
    }

    load() {
      this.loadCalls += 1;
      this.paused = true;
      this.removedWithoutLoad = false;
      // Mirrors Chromium: removeAttribute('src') + load() closes live network I/O.
      this._abortAudioStream();
    }

    async play() {
      this.playCalls += 1;
      if (options.onAudioPlay) {
        const override = await options.onAudioPlay(this);
        if (override === 'handled') return;
      }
      if (!this._src) {
        const err = new Error('No source');
        err.name = 'NotSupportedError';
        throw err;
      }
      // Open real loopback HTTP stream for audio path if requested (default: true).
      if (options.realAudioStream !== false && /^http:\/\/127\.0\.0\.1:/.test(this._src)) {
        this._abortAudioStream();
        const ac = new AbortController();
        this._streamAbort = ac;
        const targetUrl = this._src;
        fetch(targetUrl, { signal: ac.signal })
          .then((res) => {
            if (!res.ok) {
              if (!ac.signal.aborted && this._streamAbort === ac) {
                this.emit('error', {
                  type: 'error',
                  target: { error: { code: 4, message: `HTTP ${res.status}` } },
                });
              }
              res.body?.cancel?.().catch(() => {});
              return;
            }
            const reader = res.body?.getReader?.();
            if (!reader) return;
            const pump = () => {
              if (ac.signal.aborted) {
                reader.cancel().catch(() => {});
                return;
              }
              reader.read().then(({ done }) => {
                if (done || ac.signal.aborted) return;
                pump();
              }).catch(() => {});
            };
            pump();
          })
          .catch(() => {});
      }
      this.paused = false;
      this.currentTime = Math.max(this.currentTime, 0.1);
      setTimeout(() => {
        if (!this.paused && this._src) this.emit('playing');
      }, 5);
    }

    cleanup() {
      this._abortAudioStream();
    }
  }

  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.destination = { type: 'destination' };
      this.gainNodes = [];
      this.filters = [];
      this.resumeCalls = 0;
      audioContextInstances.push(this);
    }

    createMediaElementSource() {
      return { connect() {} };
    }

    createGain() {
      const node = { gain: { value: 1 }, connect() {} };
      this.gainNodes.push(node);
      return node;
    }

    createBiquadFilter() {
      const filter = {
        type: '',
        frequency: { value: 0 },
        Q: { value: 0 },
        gain: { value: 0 },
        connect() {},
      };
      this.filters.push(filter);
      return filter;
    }

    async resume() {
      this.resumeCalls += 1;
      this.state = 'running';
    }
  }

  const wrappedFetch = async (input, init = {}) => {
    const urlStr = String(input);
    const headers = init.headers || {};
    const isIcy = Boolean(headers['Icy-MetaData'] || headers['icy-metadata']);
    const event = {
      url: urlStr,
      isIcy,
      headers,
      startedAt: Date.now(),
      aborted: false,
      cancelled: false,
      bytesRead: 0,
      status: null,
    };
    fetchEvents.push(event);
    if (init.signal) {
      if (init.signal.aborted) event.aborted = true;
      else init.signal.addEventListener('abort', () => { event.aborted = true; }, { once: true });
    }
    if (options.fetchOverride) {
      const custom = await options.fetchOverride(input, init, event);
      if (custom !== undefined) return custom;
    }
    const res = await fetch(input, init);
    event.status = res.status;
    if (!res.body) return res;
    const origGetReader = res.body.getReader.bind(res.body);
    const origCancel = res.body.cancel.bind(res.body);
    res.body.cancel = (...args) => {
      event.cancelled = true;
      return origCancel(...args);
    };
    res.body.getReader = (...args) => {
      const reader = origGetReader(...args);
      const rCancel = reader.cancel.bind(reader);
      const rRead = reader.read.bind(reader);
      reader.cancel = (...cArgs) => {
        event.cancelled = true;
        return rCancel(...cArgs);
      };
      reader.read = async (...rArgs) => {
        const chunk = await rRead(...rArgs);
        if (chunk?.value) event.bytesRead += chunk.value.byteLength;
        return chunk;
      };
      return reader;
    };
    return res;
  };

  const globals = {
    chrome: chromeMock.chrome,
    Audio: FakeAudio,
    AudioContext: FakeAudioContext,
    MediaMetadata: FakeMediaMetadata,
    navigator: { mediaSession },
    fetch: wrappedFetch,
  };
  if (options.icyConfig) {
    globals.__RADIOX_TEST_ICY_CONFIG__ = options.icyConfig;
  }

  loadClassicScript(OFFSCREEN_PATH, globals);

  return {
    chromeMock,
    audioInstances,
    audioContextInstances,
    mediaSession,
    actionHandlers,
    fetchEvents,
    getAudio: () => audioInstances[0],
    getAudioContext: () => audioContextInstances[0],
    send(type, data) {
      return chromeMock.sendRuntimeMessage({ target: 'offscreen', type, data });
    },
    messagesOf(type) {
      return chromeMock.sentMessages.filter((m) => m.type === type);
    },
    cleanup() {
      for (const a of audioInstances) a.cleanup();
    },
  };
}

function makeStation(url, name = 'Fixture FM', uuid = 'st-fixture-1') {
  return {
    ...SAMPLE_STATIONS[0],
    stationuuid: uuid,
    name,
    url,
    url_resolved: url,
  };
}

test('pause_leaves_zero_stream_or_metadata_requests', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    icyConfig: { initialDelayMs: 30, intervalMs: 250, timeoutMs: 1000, maxBytes: 98304 },
  });
  try {
    const url = `${server.baseUrl}/icy.mp3?title=Artist%20-%20Track%20One`;
    await h.send('PLAY', {
      playbackId: 'pb-pause-1',
      url,
      urls: [url],
      volume: 0.7,
      station: makeStation(url),
    });

    await waitFor(() => h.messagesOf('NOW_PLAYING').length >= 1, 2000);
    const audio = h.getAudio();
    assert.ok(audio.src.length > 0);
    const playingMsg = h.messagesOf('STATUS').find((m) => m.status === 'PLAYING');
    assert.equal(playingMsg?.playbackId, 'pb-pause-1');
    const npMsg = h.messagesOf('NOW_PLAYING')[0];
    assert.equal(npMsg?.playbackId, 'pb-pause-1');
    assert.equal(npMsg?.track, 'Artist - Track One');

    await h.send('PAUSE', { playbackId: 'pb-pause-1' });
    await wait(120);

    // Must unload <audio> so Chromium closes live network I/O.
    assert.equal(audio.src, '', 'audio.src must be cleared on PAUSE');
    assert.ok(audio.removeSrcCalls >= 1, 'removeAttribute("src") must be called on PAUSE');
    assert.ok(audio.loadCalls >= 2, 'audio.load() must be called on PAUSE to stop buffering');
    assert.equal(h.mediaSession.playbackState, 'paused');

    const pausedMsg = h.messagesOf('STATUS').filter((m) => m.status === 'PAUSED').at(-1);
    assert.equal(pausedMsg?.playbackId, 'pb-pause-1');

    // No open connections and no further requests/bytes while paused.
    assert.equal(server.stats.activeConnections, 0, 'expected zero active server connections after PAUSE');
    const reqCountAtPause = server.stats.requests.length;
    const bytesAtPause = server.stats.bytesSent;
    await wait(350);
    assert.equal(server.stats.requests.length, reqCountAtPause, 'no new requests while paused');
    assert.equal(server.stats.bytesSent, bytesAtPause, 'no new bytes sent while paused');
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('empty_or_hung_icy_is_bounded', async () => {
  const server = await startFixtureServer();
  const hEmpty = createHarness({
    icyConfig: { initialDelayMs: 20, intervalMs: 5000, timeoutMs: 8000, maxBytes: 98304 },
  });
  let hHung = null;
  try {
    // Subtest 1: /icy-empty.mp3 bounded at <= 96 KiB
    const emptyUrl = `${server.baseUrl}/icy-empty.mp3`;
    await hEmpty.send('PLAY', {
      playbackId: 'pb-empty-1',
      url: emptyUrl,
      urls: [emptyUrl],
      volume: 0.5,
      station: makeStation(emptyUrl, 'Empty ICY FM', 'st-empty'),
    });

    await waitFor(() => {
      const icyReq = hEmpty.fetchEvents.find((e) => e.isIcy);
      return icyReq && (icyReq.aborted || icyReq.cancelled);
    }, 5000);
    await wait(80);

    const icyEvent = hEmpty.fetchEvents.find((e) => e.isIcy);
    const icyServerReq = server.stats.requests.find((r) => r.isIcy && r.path === '/icy-empty.mp3');
    console.log(
      `[ICY empty trace] clientBytesRead=${icyEvent?.bytesRead} serverBytesSent=${icyServerReq?.bytes} aborted=${icyEvent?.aborted} cancelled=${icyEvent?.cancelled}`
    );
    assert.ok(icyEvent, 'expected an ICY probe request');
    assert.ok(icyEvent.bytesRead <= 98304 + 2048, `expected bounded read near 96 KiB cap, got ${icyEvent.bytesRead}`);
    assert.ok(icyEvent.cancelled || icyEvent.aborted, 'ICY body must be cancelled/aborted at cap');
    assert.equal(hEmpty.messagesOf('NOW_PLAYING').length, 0);

    await hEmpty.send('STOP', { playbackId: 'pb-empty-1' });
    await wait(60);
    assert.equal(server.stats.activeConnections, 0);

    // Subtest 2: /icy-hung.mp3 aborted on timeout (3s prod default; shortened via test config)
    hHung = createHarness({
      realAudioStream: false,
      icyConfig: { initialDelayMs: 20, intervalMs: 5000, timeoutMs: 250, maxBytes: 98304 },
      fetchOverride: async (input, init, event) => {
        // Let the non-ICY Range normalize probe pass quickly so we measure the real hung ICY socket timeout.
        if (!event.isIcy && String(input).includes('/icy-hung.mp3')) {
          return new Response(new Uint8Array(0), {
            status: 200,
            headers: { 'Content-Type': 'audio/mpeg' },
          });
        }
        return undefined;
      },
    });
    const hungUrl = `${server.baseUrl}/icy-hung.mp3`;
    await hHung.send('PLAY', {
      playbackId: 'pb-hung-1',
      url: hungUrl,
      urls: [hungUrl],
      volume: 0.5,
      station: makeStation(hungUrl, 'Hung ICY FM', 'st-hung'),
    });

    await waitFor(() => {
      const icyReq = hHung.fetchEvents.find((e) => e.isIcy);
      return icyReq && icyReq.aborted;
    }, 2000);
    const hungIcyReq = hHung.fetchEvents.find((e) => e.isIcy);
    const probeDuration = Date.now() - hungIcyReq.startedAt;
    console.log(`[ICY hung trace] probeDurationMs=${probeDuration} aborted=${hungIcyReq.aborted}`);
    assert.ok(probeDuration >= 200 && probeDuration < 1000, `hung ICY probe should abort near timeout (250ms), took ${probeDuration}ms`);

    await hHung.send('STOP', { playbackId: 'pb-hung-1' });
    await wait(60);
    assert.equal(server.stats.activeConnections, 0);
  } finally {
    hEmpty.cleanup();
    hHung?.cleanup();
    await server.close();
  }
});

test('switch_rejects_late_metadata_and_retries', async () => {
  const server = await startFixtureServer();
  let releaseLateIcy = null;
  const lateIcyStarted = new Promise((resolve) => {
    releaseLateIcy = resolve;
  });
  let resolveDelayedBody = null;
  let delayedChunkRead = false;

  const h = createHarness({
    icyConfig: { initialDelayMs: 15, intervalMs: 5000, timeoutMs: 2000, maxBytes: 98304 },
    fetchOverride: async (input, init, event) => {
      const urlStr = String(input);
      if (event.isIcy && urlStr.includes('/station-a')) {
        releaseLateIcy();
        const metaint = 16;
        const title = "StreamTitle='Station A - STALE TITLE';";
        const blocks = Math.ceil(title.length / 16);
        const frame = new Uint8Array(metaint + 1 + blocks * 16);
        frame[metaint] = blocks;
        const encoded = new TextEncoder().encode(title);
        frame.set(encoded, metaint + 1);
        const body = new ReadableStream({
          start(controller) {
            resolveDelayedBody = () => {
              delayedChunkRead = true;
              try {
                controller.enqueue(frame);
                controller.close();
              } catch {
                // already closed/aborted
              }
            };
          },
          cancel() {
            event.cancelled = true;
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg', 'icy-metaint': String(metaint) },
        });
      }
      if (!event.isIcy && urlStr.includes('/station-a')) {
        return new Response(new Uint8Array(0), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      }
      return undefined;
    },
  });

  try {
    const urlA = `${server.baseUrl}/station-a.mp3`;
    const urlB = `${server.baseUrl}/icy.mp3?title=Station%20B%20-%20FRESH%20TITLE`;

    await h.send('PLAY', {
      playbackId: 'pb-a',
      url: urlA,
      urls: [urlA],
      volume: 0.6,
      station: makeStation(urlA, 'Station A', 'st-a'),
    });

    await lateIcyStarted;

    // Trigger an error retry timer on Station A right before switching.
    h.getAudio().emit('error', {
      type: 'error',
      target: { error: { code: 2, message: 'MEDIA_ERR_NETWORK' } },
    });

    // Switch to Station B.
    await h.send('PLAY', {
      playbackId: 'pb-b',
      url: urlB,
      urls: [urlB],
      volume: 0.6,
      station: makeStation(urlB, 'Station B', 'st-b'),
    });

    // Release Station A's late metadata AFTER switching to Station B.
    if (resolveDelayedBody) resolveDelayedBody();
    await waitFor(() => h.messagesOf('NOW_PLAYING').some((m) => m.playbackId === 'pb-b'), 2000);
    const playCallsOnB = h.getAudio().playCalls;

    // Wait past Station A's 2000ms retry timer deadline to prove it was cancelled on switch.
    await wait(2150);
    assert.equal(h.getAudio().playCalls, playCallsOnB, 'cancelled Station A retry timer must not fire after switch');

    const npMessages = h.messagesOf('NOW_PLAYING');
    assert.ok(npMessages.length >= 1);
    assert.equal(npMessages.some((m) => m.track.includes('STALE TITLE')), false, 'stale Station A title leaked');
    assert.equal(npMessages.some((m) => m.playbackId === 'pb-a'), false, 'old playbackId emitted title after switch');
    assert.ok(npMessages.some((m) => m.playbackId === 'pb-b' && m.track === 'Station B - FRESH TITLE'));

    // Also confirm Station A's delayed ICY probe was aborted/cancelled on switch.
    const stationAIcy = h.fetchEvents.find((e) => e.isIcy && e.url.includes('/station-a'));
    assert.ok(stationAIcy.aborted || stationAIcy.cancelled, 'old ICY fetch must be aborted/cancelled on switch');
    void delayedChunkRead;

    // Ensure no retry hijacked Station B back to Station A.
    assert.ok(h.getAudio().src.includes('/icy.mp3'), 'Station A retry must not overwrite Station B src');

    await h.send('STOP', { playbackId: 'pb-b' });
    await wait(60);
    assert.equal(server.stats.activeConnections, 0);
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('resume_live_edge_keeps_eq_and_volume', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    icyConfig: { initialDelayMs: 5000, intervalMs: 25000, timeoutMs: 3000, maxBytes: 98304 },
  });
  try {
    const url = `${server.baseUrl}/direct.mp3`;
    const bands = [6, 3, -2, 1, 4];
    await h.send('PLAY', {
      playbackId: 'pb-eq-1',
      url,
      urls: [url],
      volume: 0.35,
      eqEnabled: true,
      eqBands: bands,
      station: makeStation(url, 'EQ FM', 'st-eq'),
    });

    await waitFor(() => h.messagesOf('STATUS').some((m) => m.status === 'PLAYING' && m.playbackId === 'pb-eq-1'), 1500);
    await h.send('PAUSE', { playbackId: 'pb-eq-1' });
    assert.equal(h.getAudio().src, '');

    // Adjust volume and EQ while paused.
    const nextBands = [8, 5, 0, -1, 2];
    await h.send('SET_VOLUME', { volume: 0.42 });
    await h.send('SET_EQ', { bands: nextBands, enabled: true });

    const reqsBeforeResume = server.stats.requests.length;
    await h.send('RESUME', { playbackId: 'pb-eq-2' });
    await waitFor(() => h.messagesOf('STATUS').some((m) => m.status === 'PLAYING' && m.playbackId === 'pb-eq-2'), 1500);

    const ctx = h.getAudioContext();
    assert.equal(ctx.gainNodes[0].gain.value, 0.42);
    assert.deepEqual(ctx.filters.map((f) => f.gain.value), nextBands);
    assert.ok(server.stats.requests.length > reqsBeforeResume, 'RESUME must reconnect at the live edge');
    assert.equal(h.getAudio().src, url);

    await h.send('STOP', { playbackId: 'pb-eq-2' });
    await wait(60);
    assert.equal(server.stats.activeConnections, 0);
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('single_connection_station_keeps_playing', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    icyConfig: { initialDelayMs: 25, intervalMs: 60, timeoutMs: 1000, maxBytes: 98304 },
  });
  try {
    const url = `${server.baseUrl}/icy-single.mp3`;
    await h.send('PLAY', {
      playbackId: 'pb-single-1',
      url,
      urls: [url],
      volume: 0.8,
      station: makeStation(url, 'Single Conn FM', 'st-single'),
    });

    await waitFor(() => h.fetchEvents.filter((e) => e.isIcy).length >= 1, 1500);
    await wait(250);

    const icyEvents = h.fetchEvents.filter((e) => e.isIcy);
    assert.equal(icyEvents.length, 1, `must stop probing after HTTP 503 rejection, saw ${icyEvents.length} ICY probes`);
    assert.equal(icyEvents[0].status, 503);
    assert.equal(h.messagesOf('STATUS').some((m) => m.status === 'ERROR'), false, 'ICY 503 must not emit audio ERROR');
    assert.equal(h.getAudio().paused, false, 'audio must continue playing cleanly');
    assert.equal(h.getAudio().src, url);

    await h.send('STOP', { playbackId: 'pb-single-1' });
    await wait(60);
    assert.equal(server.stats.activeConnections, 0);
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('missing_icy_header_stops_probing_for_session', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    icyConfig: { initialDelayMs: 25, intervalMs: 60, timeoutMs: 1000, maxBytes: 98304 },
  });
  try {
    const url = `${server.baseUrl}/icy-no-header.mp3`;
    await h.send('PLAY', {
      playbackId: 'pb-nohdr-1',
      url,
      urls: [url],
      volume: 0.8,
      station: makeStation(url, 'No Header FM', 'st-nohdr'),
    });

    await waitFor(() => h.fetchEvents.filter((e) => e.isIcy).length >= 1, 1500);
    await wait(260);

    const icyEvents = h.fetchEvents.filter((e) => e.isIcy);
    assert.equal(icyEvents.length, 1, `must stop probing after missing icy-metaint, saw ${icyEvents.length} ICY probes`);
    assert.ok(icyEvents[0].cancelled || icyEvents[0].aborted, 'must cancel/abort body when icy-metaint missing');
    assert.equal(h.getAudio().paused, false);

    await h.send('STOP', { playbackId: 'pb-nohdr-1' });
    await wait(60);
    assert.equal(server.stats.activeConnections, 0);
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('media_session_routes_through_worker_commands', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    realAudioStream: false,
    icyConfig: { initialDelayMs: 5000, intervalMs: 25000, timeoutMs: 3000, maxBytes: 98304 },
  });
  try {
    const url = `${server.baseUrl}/direct.mp3`;
    await h.send('PLAY', {
      playbackId: 'pb-ms-1',
      url,
      urls: [url],
      volume: 0.8,
      station: makeStation(url, 'MediaSession FM', 'st-ms'),
    });

    await waitFor(() => h.actionHandlers.has('play') && h.actionHandlers.has('pause'), 1500);
    const playCallsBefore = h.getAudio().playCalls;
    const pauseCallsBefore = h.getAudio().pauseCalls;

    await h.actionHandlers.get('play')();
    await h.actionHandlers.get('pause')();
    await h.actionHandlers.get('previoustrack')();
    await h.actionHandlers.get('nexttrack')();

    // Handlers must NOT mutate <audio> directly.
    assert.equal(h.getAudio().playCalls, playCallsBefore, 'mediaSession play must not call audio.play() directly');
    assert.equal(h.getAudio().pauseCalls, pauseCallsBefore, 'mediaSession pause must not call audio.pause() directly');

    const mediaCommands = h.messagesOf('MEDIA_COMMAND').map((m) => m.command);
    assert.deepEqual(mediaCommands, ['toggle-play', 'pause', 'skip-prev', 'skip-next']);
    assert.ok(h.messagesOf('MEDIA_COMMAND').every((m) => m.source === 'offscreen'));

    await h.send('STOP', { playbackId: 'pb-ms-1' });
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('icy_bounded_byte_trace_closes_second_stream_after_title', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    realAudioStream: false,
    icyConfig: { initialDelayMs: 25, intervalMs: 220, timeoutMs: 2000, maxBytes: 98304 },
  });
  try {
    const url = `${server.baseUrl}/icy.mp3?title=Trace%20Artist%20-%20Song%201&title2=Trace%20Artist%20-%20Song%202&rotateAfter=1`;
    await h.send('PLAY', {
      playbackId: 'pb-trace-1',
      url,
      urls: [url],
      volume: 0.7,
      station: makeStation(url, 'Trace FM', 'st-trace'),
    });

    await waitFor(() => h.messagesOf('NOW_PLAYING').length >= 1, 1500);
    await wait(80);

    // After first title is extracted, NO second ICY stream may remain open!
    assert.equal(server.stats.activeConnections, 0, 'ICY socket must close immediately after first usable title');
    const firstIcy = h.fetchEvents.find((e) => e.isIcy);
    assert.ok(firstIcy.cancelled || firstIcy.aborted);
    assert.ok(firstIcy.bytesRead <= 4096, `expected tiny first ICY probe, read ${firstIcy.bytesRead} bytes`);
    const icyServerReq = server.stats.requests.find((r) => r.isIcy);
    console.log(
      `[ICY trace] path=${icyServerReq?.path} clientBytesRead=${firstIcy.bytesRead} serverBytesSent=${icyServerReq?.bytes} activeAfterTitle=${server.stats.activeConnections}`
    );

    // Pause before next scheduled interval and confirm zero further ICY probes.
    const countAfterFirst = h.fetchEvents.filter((e) => e.isIcy).length;
    await h.send('PAUSE', { playbackId: 'pb-trace-1' });
    await wait(320);
    assert.equal(h.fetchEvents.filter((e) => e.isIcy).length, countAfterFirst, 'no ICY probes after PAUSE');
    assert.equal(server.stats.activeConnections, 0);
  } finally {
    h.cleanup();
    await server.close();
  }
});

test('redirect_and_pls_resolve_and_hls_rejected_without_icy', async () => {
  const server = await startFixtureServer();
  const h = createHarness({
    realAudioStream: false,
    icyConfig: { initialDelayMs: 20, intervalMs: 60, timeoutMs: 1000, maxBytes: 98304 },
  });
  try {
    // 1. PLS playlist resolves to /direct.mp3
    const plsUrl = `${server.baseUrl}/station.pls`;
    await h.send('PLAY', {
      playbackId: 'pb-pls-1',
      url: plsUrl,
      urls: [plsUrl],
      volume: 0.7,
      station: makeStation(plsUrl, 'PLS FM', 'st-pls'),
    });
    await waitFor(() => h.messagesOf('STATUS').some((m) => m.status === 'PLAYING' && m.playbackId === 'pb-pls-1'), 1500);
    assert.equal(h.getAudio().src, `${server.baseUrl}/direct.mp3`);

    // 2. 302 redirect resolves to /direct.mp3
    const redirectUrl = `${server.baseUrl}/redirect.mp3`;
    await h.send('PLAY', {
      playbackId: 'pb-redir-1',
      url: redirectUrl,
      urls: [redirectUrl],
      volume: 0.7,
      station: makeStation(redirectUrl, 'Redirect FM', 'st-redir'),
    });
    await waitFor(() => h.messagesOf('STATUS').some((m) => m.status === 'PLAYING' && m.playbackId === 'pb-redir-1'), 1500);
    assert.equal(h.getAudio().src, `${server.baseUrl}/direct.mp3`);

    // 3. HLS (.m3u8) is excluded and triggers zero ICY probes
    const icyBeforeHls = h.fetchEvents.filter((e) => e.isIcy).length;
    const hlsUrl = `${server.baseUrl}/stream.m3u8`;
    await h.send('PLAY', {
      playbackId: 'pb-hls-1',
      url: hlsUrl,
      urls: [hlsUrl],
      volume: 0.7,
      station: makeStation(hlsUrl, 'HLS FM', 'st-hls'),
    });
    await wait(120);
    assert.equal(h.fetchEvents.filter((e) => e.isIcy).length, icyBeforeHls, 'must never start ICY for HLS');
    const hlsErr = h.messagesOf('STATUS').find((m) => m.playbackId === 'pb-hls-1' && m.status === 'ERROR');
    assert.ok(hlsErr, 'unsupported HLS-only station must emit ERROR');
  } finally {
    h.cleanup();
    await server.close();
  }
});
