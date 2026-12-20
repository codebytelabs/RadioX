import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChromeMock, loadClassicScript } from './fixtures/chrome-mock.mjs';
import { SAMPLE_STATIONS, makeUpgradeSnapshot } from './fixtures/stations.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = path.resolve(__dirname, '../background.js');

const flush = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function loadWorker(initialStorage = {}, options = {}, extraGlobals = {}) {
  const mock = createChromeMock(initialStorage, options);
  const fetchCalls = [];
  const defaultFetch = async (url) => {
    fetchCalls.push(String(url));
    return {
      ok: true,
      async json() {
        return [];
      },
    };
  };
  loadClassicScript(WORKER_PATH, {
    chrome: mock.chrome,
    fetch: extraGlobals.fetch || defaultFetch,
    ...extraGlobals,
  });
  return { ...mock, fetchCalls };
}

test('update_preserves_volume_zero_and_queue_index', async () => {
  const snapshot = makeUpgradeSnapshot();
  const w = loadWorker(snapshot, { hasOffscreen: false });

  await w.chrome.runtime.onInstalled.dispatch({ reason: 'update', previousVersion: '2.7.0' });
  await flush();

  assert.equal(w.store.volume, 0);
  assert.equal(w.store.queueIndex, 1);
  assert.deepEqual(w.store.queue, snapshot.queue);
  assert.deepEqual(w.store.favorites, snapshot.favorites);
  assert.deepEqual(w.store.recentStations, snapshot.recentStations);
  assert.deepEqual(w.store.customStations, snapshot.customStations);
  assert.deepEqual(w.store.trackLog, snapshot.trackLog);
  assert.deepEqual(w.store.settings, snapshot.settings);
  assert.equal(w.store.supporter, false);
  assert.equal(w.store.rx_sessionCount, 12);
  assert.equal(w.store.rx_listenSeconds, 4200);
  assert.equal(w.store.rx_supportPromptState, 'shown');
  assert.equal(w.store.rx_reviewPromptState, 'dismissed');

  // Transient playback state reconciled to stopped, selection preserved
  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.playbackId, null);
  assert.equal(w.badge.text, '');
  assert.deepEqual(w.store.currentStation, snapshot.currentStation);
  assert.equal(w.createdTabs.length, 0);

  const state = await w.sendRuntimeMessage({ type: 'GET_STATE' });
  assert.equal(state.volume, 0);
  assert.equal(state.queueIndex, 1);
  assert.equal(state.isPlaying, false);
  assert.equal(state.playbackId, null);
  assert.deepEqual(state.currentStation, snapshot.currentStation);
});

test('install_welcomes_once', async () => {
  const w = loadWorker({});

  await w.chrome.runtime.onInstalled.dispatch({ reason: 'install' });
  await flush();

  assert.equal(w.createdTabs.length, 1);
  assert.equal(w.createdTabs[0].url, 'chrome-extension://test-id/welcome.html');
  assert.deepEqual(w.store.favorites, []);
  assert.deepEqual(w.store.recentStations, []);
  assert.deepEqual(w.store.customStations, []);
  assert.equal(w.store.volume, 0.8);
  assert.deepEqual(w.store.queue, []);
  assert.equal(w.store.queueIndex, 0);
  assert.equal(typeof w.store.settings, 'object');
});

test('chrome_update_does_not_welcome_or_wipe', async () => {
  const snapshot = makeUpgradeSnapshot();
  const w = loadWorker(snapshot, { hasOffscreen: true });

  await w.chrome.runtime.onInstalled.dispatch({ reason: 'chrome_update' });
  await flush();

  assert.equal(w.createdTabs.length, 0);
  assert.equal(w.store.volume, 0);
  assert.equal(w.store.queueIndex, 1);
  assert.deepEqual(w.store.recentStations, snapshot.recentStations);
  assert.deepEqual(w.store.favorites, snapshot.favorites);
  assert.deepEqual(w.store.settings, snapshot.settings);
  assert.equal(w.store.isPlaying, true);
  assert.equal(w.getCloseDocumentCalls(), 0);
});

test('update_closes_stale_offscreen_build', async () => {
  const snapshot = { ...makeUpgradeSnapshot(), offscreenBuild: '2.2.0' };
  const w = loadWorker(snapshot, { hasOffscreen: true });

  await w.chrome.runtime.onInstalled.dispatch({ reason: 'update', previousVersion: '2.7.0' });
  await flush();

  assert.equal(w.getCloseDocumentCalls(), 1);
  assert.equal(w.store.offscreenBuild, undefined);
  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.playbackId, null);
  assert.equal(w.badge.text, '');
  assert.equal(w.store.volume, 0);
  assert.deepEqual(w.store.currentStation, snapshot.currentStation);
});

test('cold_worker_toggles_existing_session', async () => {
  const station = SAMPLE_STATIONS[0];
  const w = loadWorker(
    {
      currentStation: station,
      isPlaying: true,
      volume: 0.4,
      nowPlayingTrack: 'Miles Davis - So What',
      playbackId: 'pb-existing-1',
    },
    { hasOffscreen: true },
  );

  // Immediately fire media command before any GET_STATE
  await w.chrome.commands.onCommand.dispatch('toggle-play');
  await flush();

  const pauseMsg = w.sentMessages.find((m) => m.target === 'offscreen' && m.type === 'PAUSE');
  assert.ok(pauseMsg, 'expected PAUSE sent to offscreen');
  assert.equal(pauseMsg.data?.playbackId, 'pb-existing-1');
  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.playbackId, null);
  assert.equal(w.store.nowPlayingTrack, 'Miles Davis - So What');
  assert.equal(w.badge.text, '');

  // Now toggle again -> resumes at live edge with PLAY and a fresh playbackId
  await w.chrome.commands.onCommand.dispatch('toggle-play');
  await flush();

  const playMsg = w.sentMessages.find((m) => m.target === 'offscreen' && m.type === 'PLAY');
  assert.ok(playMsg, 'expected PLAY sent to offscreen for live-edge resume');
  assert.equal(playMsg.data?.url, station.url_resolved);
  assert.equal(playMsg.data?.volume, 0.4);
  assert.ok(playMsg.data?.playbackId);
  assert.notEqual(playMsg.data?.playbackId, 'pb-existing-1');
});

test('resume_without_offscreen_reconnects_once', async () => {
  const station = SAMPLE_STATIONS[0];
  const w = loadWorker(
    {
      currentStation: station,
      isPlaying: false,
      volume: 0.5,
      recentStations: [station],
      settings: { showNotifications: true, eqEnabled: true, eqBands: [3, 1, 0, -1, 2] },
    },
    { hasOffscreen: false },
  );

  const res = await w.sendRuntimeMessage({ type: 'RESUME' });
  await flush();

  assert.equal(res.success, true);
  assert.equal(w.getCreateDocumentCalls(), 1);
  const playMsgs = w.sentMessages.filter((m) => m.target === 'offscreen' && m.type === 'PLAY');
  assert.equal(playMsgs.length, 1);
  assert.equal(playMsgs[0].data.url, station.url_resolved);
  assert.equal(playMsgs[0].data.volume, 0.5);
  assert.equal(playMsgs[0].data.eqEnabled, true);
  assert.deepEqual(playMsgs[0].data.eqBands, [3, 1, 0, -1, 2]);
  assert.ok(playMsgs[0].data.playbackId);
  assert.equal(w.store.playbackId, playMsgs[0].data.playbackId);

  // No duplicate recent, notification, or station click count on RESUME
  assert.equal(w.store.recentStations.length, 1);
  assert.equal(w.notifications.length, 0);
  assert.equal(w.fetchCalls.length, 0);
  // isPlaying stays false until offscreen reports PLAYING
  assert.equal(w.store.isPlaying, false);
  assert.equal(w.badge.text, '');
});

test('concurrent_play_creates_one_document', async () => {
  const w = loadWorker(
    { volume: 0.7, settings: { eqEnabled: true, eqBands: [0, 0, 0, 0, 0] } },
    { hasOffscreen: false, createDocumentDelayMs: 40 },
  );

  const [r1, r2] = await Promise.all([
    w.sendRuntimeMessage({ type: 'PLAY', data: SAMPLE_STATIONS[0] }),
    w.sendRuntimeMessage({ type: 'PLAY', data: SAMPLE_STATIONS[1] }),
  ]);
  await flush();

  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  assert.equal(w.getCreateDocumentCalls(), 1);
  assert.equal(w.getOffscreenDocs().length, 1);
});

test('stale_playback_id_callbacks_ignored', async () => {
  const w = loadWorker({}, { hasOffscreen: true });

  await w.sendRuntimeMessage({ type: 'PLAY', data: SAMPLE_STATIONS[0] });
  const firstState = await w.sendRuntimeMessage({ type: 'GET_STATE' });
  const firstId = firstState.playbackId;
  assert.ok(firstId);

  // Replay the same station -> gets a fresh playbackId
  await w.sendRuntimeMessage({ type: 'PLAY', data: SAMPLE_STATIONS[0] });
  const secondState = await w.sendRuntimeMessage({ type: 'GET_STATE' });
  const secondId = secondState.playbackId;
  assert.ok(secondId);
  assert.notEqual(secondId, firstId);

  // Stale PLAYING and NOW_PLAYING from firstId must be ignored
  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'STATUS',
    status: 'PLAYING',
    playbackId: firstId,
  });
  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'NOW_PLAYING',
    track: 'Stale Artist - Stale Song',
    playbackId: firstId,
  });
  await flush();

  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.nowPlayingTrack, null);
  assert.equal(w.badge.text, '');

  // Matching playbackId is accepted
  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'STATUS',
    status: 'PLAYING',
    playbackId: secondId,
  });
  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'NOW_PLAYING',
    track: 'Fresh Artist - Fresh Song',
    playbackId: secondId,
  });
  await flush();

  assert.equal(w.store.isPlaying, true);
  assert.equal(w.store.nowPlayingTrack, 'Fresh Artist - Fresh Song');
  assert.equal(w.badge.text, '▶');

  // After PAUSE, old secondId callback must also be ignored and track retained
  await w.sendRuntimeMessage({ type: 'PAUSE' });
  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'STATUS',
    status: 'PLAYING',
    playbackId: secondId,
  });
  await flush();
  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.nowPlayingTrack, 'Fresh Artist - Fresh Song');
  assert.equal(w.badge.text, '');

  // After STOP, nowPlayingTrack is cleared
  await w.sendRuntimeMessage({ type: 'STOP' });
  await flush();
  assert.equal(w.store.nowPlayingTrack, null);
});

test('omnibox_renders_literal_ampersand_and_tags', async () => {
  const xmlStation = SAMPLE_STATIONS[1]; // R&B <Live> "Hits" & More
  const w = loadWorker({}, {}, {
    fetch: async () => ({
      ok: true,
      async json() {
        return [
          xmlStation,
          null,
          { stationuuid: '', name: 'Bad Row' },
          { stationuuid: 'ok-1', name: "Bob's <Jazz> & Soul", country: "Cote d'Ivoire", tags: 'a&b<c>"d"\'e' },
        ];
      },
    }),
  });

  let suggested = null;
  await w.chrome.omnibox.onInputChanged.dispatch('r&b', (items) => {
    suggested = items;
  });
  await flush();

  assert.ok(Array.isArray(suggested));
  assert.equal(suggested.length, 2);
  assert.equal(suggested[0].content, `rx-station:${xmlStation.stationuuid}`);
  assert.equal(
    suggested[0].description,
    'Play: <match>R&amp;B &lt;Live&gt; &quot;Hits&quot; &amp; More</match> - <dim>UK &amp; Ireland (r&amp;b &lt;soul&gt; &amp; funk)</dim>',
  );
  assert.equal(
    suggested[1].description,
    'Play: <match>Bob&apos;s &lt;Jazz&gt; &amp; Soul</match> - <dim>Cote d&apos;Ivoire (a&amp;b&lt;c&gt;&quot;d&quot;&apos;e)</dim>',
  );
});

test('omnibox_ignores_stale_async_query', async () => {
  const resolvers = [];
  const w = loadWorker({}, {}, {
    fetch: () => new Promise((resolve) => {
      resolvers.push(resolve);
    }),
  });

  const calls = [];
  const p1 = w.chrome.omnibox.onInputChanged.dispatch('old', (items) => calls.push({ q: 'old', items }));
  const p2 = w.chrome.omnibox.onInputChanged.dispatch('new', (items) => calls.push({ q: 'new', items }));

  // Resolve newer query first
  resolvers[1]({
    ok: true,
    async json() { return [SAMPLE_STATIONS[0]]; },
  });
  await p2;
  // Then resolve older query
  resolvers[0]({
    ok: true,
    async json() { return [SAMPLE_STATIONS[1]]; },
  });
  await p1;
  await flush();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].q, 'new');
  assert.equal(calls[0].items[0].content, `rx-station:${SAMPLE_STATIONS[0].stationuuid}`);
});

test('media_command_from_offscreen_routes_canonically', async () => {
  const queue = [SAMPLE_STATIONS[0], SAMPLE_STATIONS[1]];
  const w = loadWorker(
    {
      queue,
      queueIndex: 0,
      currentStation: queue[0],
      isPlaying: true,
      volume: 0.6,
      playbackId: 'pb-media-1',
    },
    { hasOffscreen: true },
  );

  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'MEDIA_COMMAND',
    command: 'pause',
  });
  await flush();

  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.playbackId, null);
  assert.ok(w.sentMessages.some((m) => m.target === 'offscreen' && m.type === 'PAUSE' && m.data?.playbackId === 'pb-media-1'));

  await w.sendRuntimeMessage({
    source: 'offscreen',
    type: 'MEDIA_COMMAND',
    command: 'skip-next',
  });
  await flush();

  assert.equal(w.store.queueIndex, 1);
  assert.equal(w.store.currentStation.stationuuid, queue[1].stationuuid);
  const playMsg = w.sentMessages.find((m) => m.target === 'offscreen' && m.type === 'PLAY');
  assert.ok(playMsg);
  assert.equal(playMsg.data.station.stationuuid, queue[1].stationuuid);
});

async function withEventLoop(promise) {
  const keep = setInterval(() => {}, 50);
  try {
    return await promise;
  } finally {
    clearInterval(keep);
  }
}

test('offscreen_send_failure_clears_playing_badge', async () => {
  const w = loadWorker(
    {
      currentStation: SAMPLE_STATIONS[0],
      isPlaying: true,
      volume: 0.5,
      playbackId: 'pb-old',
    },
    {
      hasOffscreen: true,
      onSendMessage: async (msg) => {
        if (msg.target === 'offscreen' && msg.type === 'PLAY') {
          throw new Error('Could not establish connection. Receiving end does not exist.');
        }
      },
    },
  );
  w.badge.text = '▶';

  const res = await withEventLoop(w.sendRuntimeMessage({ type: 'PLAY', data: SAMPLE_STATIONS[1] }));
  await flush();

  assert.ok(res.error);
  assert.equal(w.store.isPlaying, false);
  assert.equal(w.store.playbackId, null);
  assert.equal(w.badge.text, '');
  assert.ok(w.sentMessages.some((m) => m.type === 'STATUS' && m.status === 'ERROR'));
});

test('has_offscreen_falls_back_to_clients_match_all', async () => {
  const station = SAMPLE_STATIONS[0];
  let matchAllCalls = 0;
  const w = loadWorker(
    {
      currentStation: station,
      isPlaying: true,
      playbackId: 'pb-legacy-1',
    },
    { omitGetContexts: true, hasOffscreen: false },
    {
      clients: {
        async matchAll() {
          matchAllCalls += 1;
          return [{ url: 'chrome-extension://test-id/offscreen.html' }];
        },
      },
    },
  );

  await w.sendRuntimeMessage({ type: 'PAUSE' });
  await flush();

  assert.ok(matchAllCalls >= 1);
  assert.ok(w.sentMessages.some((m) => m.target === 'offscreen' && m.type === 'PAUSE'));
});

test('omnibox_handles_network_failure_and_enters_station', async () => {
  const wFail = loadWorker({}, {}, {
    fetch: async () => {
      throw new Error('offline');
    },
  });
  let suggested = null;
  await wFail.chrome.omnibox.onInputChanged.dispatch('jazz', (items) => {
    suggested = items;
  });
  await flush();
  assert.ok(Array.isArray(suggested));
  assert.equal(suggested.length, 0);

  const wEnter = loadWorker({}, { hasOffscreen: true }, {
    fetch: async (url) => {
      if (String(url).includes('/byuuid/')) {
        return { ok: true, async json() { return [SAMPLE_STATIONS[0]]; } };
      }
      return { ok: true, async json() { return []; } };
    },
  });
  await wEnter.chrome.omnibox.onInputEntered.dispatch(`rx-station:${SAMPLE_STATIONS[0].stationuuid}`);
  await flush();

  const playMsg = wEnter.sentMessages.find((m) => m.target === 'offscreen' && m.type === 'PLAY');
  assert.ok(playMsg);
  assert.equal(playMsg.data.station.stationuuid, SAMPLE_STATIONS[0].stationuuid);
});
