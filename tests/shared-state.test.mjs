import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadTranspiledExports(relPath, extraMocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const module = { exports: {} };
  const requireFn = (specifier) => {
    if (specifier in extraMocks) return extraMocks[specifier];
    if (specifier === '@/lib/utils') {
      return {
        normalizeVolume: (vol) => {
          const n = Number(vol);
          if (!Number.isFinite(n)) return 0.8;
          return Math.min(1, Math.max(0, n));
        },
      };
    }
    return {};
  };

  const sandbox = {
    module,
    exports: module.exports,
    require: requireFn,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...extraMocks.__globals,
  };
  vm.runInNewContext(transpiled, sandbox, { filename: fullPath });
  return module.exports;
}

function extractFunctionFromTsx(relPath, fnName) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const sf = ts.createSourceFile(fullPath, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let matched = null;
  ts.forEachChild(sf, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === fnName) {
      matched = source.slice(node.getStart(sf), node.getEnd());
    }
  });
  if (!matched) {
    throw new Error(`Function "${fnName}" not found in ${relPath}`);
  }
  const transpiled = ts.transpileModule(matched, {
    fileName: `${fnName}.ts`,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(`${transpiled}\nmodule.exports = ${fnName};`, { module, exports: module.exports });
  return module.exports;
}

function makeStation(id, name = `Station ${id}`) {
  return {
    changeuuid: `c-${id}`,
    stationuuid: id,
    name,
    url: `https://example.com/${id}.mp3`,
    url_resolved: `https://example.com/${id}.mp3`,
    homepage: 'https://example.com',
    favicon: '',
    tags: 'jazz',
    country: 'US',
    countrycode: 'US',
    state: '',
    language: 'english',
    languagecodes: 'en',
    votes: 1,
    lastchangetime: '',
    codec: 'MP3',
    bitrate: 128,
    hls: 0,
    lastcheckok: 1,
    lastchecktime: '',
    lastcheckoktime: '',
    clickcount: 1,
    clicktrend: 0,
    ssl_error: 0,
  };
}

function createFakeChrome({ storage = {}, getStateResponse = null } = {}) {
  const local = { ...storage };
  const messageListeners = new Set();
  const storageListeners = new Set();
  const sentMessages = [];

  const chromeMock = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      sendMessage: async (msg) => {
        sentMessages.push(msg);
        if (msg?.type === 'GET_STATE') return getStateResponse;
        if (msg?.type === 'GET_FAVORITES') return local.favorites ?? [];
        if (msg?.type === 'GET_RECENT') return local.recentStations ?? [];
        return { success: true };
      },
      onMessage: {
        addListener: (fn) => messageListeners.add(fn),
        removeListener: (fn) => messageListeners.delete(fn),
      },
    },
    storage: {
      local: {
        get: async (keys, cb) => {
          const out = {};
          const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(local);
          for (const k of list) {
            if (k in local) out[k] = local[k];
          }
          if (typeof cb === 'function') cb(out);
          return out;
        },
        set: async (patch) => {
          const changes = {};
          for (const [k, v] of Object.entries(patch)) {
            changes[k] = { oldValue: local[k], newValue: v };
            local[k] = v;
          }
          for (const fn of storageListeners) fn(changes, 'local');
        },
      },
      onChanged: {
        addListener: (fn) => storageListeners.add(fn),
        removeListener: (fn) => storageListeners.delete(fn),
      },
    },
  };

  return {
    chromeMock,
    local,
    sentMessages,
    emitMessage: (msg) => {
      for (const fn of messageListeners) fn(msg, {}, () => {});
    },
    emitStorageChange: (changes, areaName = 'local') => {
      for (const fn of storageListeners) fn(changes, areaName);
    },
  };
}

function createFakeReact(extra = {}) {
  const states = [];
  const refs = [];
  const effects = [];
  let sIdx = 0;
  let rIdx = 0;

  return {
    reset() {
      sIdx = 0;
      rIdx = 0;
    },
    getStates: () => states,
    runEffects: async () => {
      const cleanups = [];
      for (const eff of effects) {
        const c = eff();
        if (typeof c === 'function') cleanups.push(c);
      }
      await new Promise((r) => setImmediate(r));
      return cleanups;
    },
    react: {
      useState(init) {
        const i = sIdx++;
        if (!(i in states)) {
          states[i] = typeof init === 'function' ? init() : init;
        }
        const setState = (val) => {
          states[i] = typeof val === 'function' ? val(states[i]) : val;
        };
        return [states[i], setState];
      },
      useRef(init) {
        const i = rIdx++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useEffect: (fn) => {
        effects.push(fn);
      },
      ...extra,
    },
  };
}

test('second_surface_reflects_worker_state_and_saved_edits', async () => {
  const stationA = makeStation('a', 'Alpha FM');
  const stationB = makeStation('b', 'Beta Jazz');
  const stationC = makeStation('c', 'Gamma Chill');

  const env = createFakeChrome({
    getStateResponse: {
      isPlaying: true,
      currentStation: stationA,
      volume: 0,
      nowPlayingTrack: 'Opening Track',
      queue: [stationA, stationB],
      queueIndex: 0,
      playbackId: 'pb-1',
    },
  });

  const playerMod = loadTranspiledExports('src/hooks/usePlayer.ts', {
    react: createFakeReact().react,
    __globals: { chrome: env.chromeMock },
  });

  assert.equal(typeof playerMod.reducePlayerSnapshot, 'function', 'reducePlayerSnapshot should be exported');
  assert.equal(typeof playerMod.reducePlayerMessage, 'function', 'reducePlayerMessage should be exported');
  assert.equal(typeof playerMod.reducePlayerStorageChanges, 'function', 'reducePlayerStorageChanges should be exported');

  // Hydrate initial state from worker GET_STATE (preserving volume 0 and playbackId)
  const seenStaleIds = new Set();
  let state = playerMod.reducePlayerSnapshot(
    playerMod.INITIAL_PLAYER_STATE,
    await env.chromeMock.runtime.sendMessage({ type: 'GET_STATE' }),
    { seenStaleIds }
  ).next;

  assert.equal(state.isPlaying, true);
  assert.equal(state.currentStation.stationuuid, 'a');
  assert.equal(state.volume, 0, 'volume 0 must not fall back to 0.8');
  assert.equal(state.nowPlayingTrack, 'Opening Track');
  assert.equal(state.queueLength, 2);
  assert.equal(state.queueIndex, 0);
  assert.equal(state.playbackId, 'pb-1');

  // Storage change from other view or media keys updates station, queue, volume, track, playbackId
  let res = playerMod.reducePlayerStorageChanges(
    state,
    {
      currentStation: { oldValue: stationA, newValue: stationB },
      isPlaying: { oldValue: true, newValue: false },
      volume: { oldValue: 0, newValue: 0.45 },
      nowPlayingTrack: { oldValue: 'Opening Track', newValue: 'Next Track' },
      queue: { oldValue: [stationA, stationB], newValue: [stationA, stationB, stationC] },
      queueIndex: { oldValue: 0, newValue: 1 },
      playbackId: { oldValue: 'pb-1', newValue: 'pb-2' },
    },
    'local',
    seenStaleIds
  );
  state = res.next;

  assert.equal(state.currentStation.stationuuid, 'b');
  assert.equal(state.isPlaying, false);
  assert.equal(state.volume, 0.45);
  assert.equal(state.nowPlayingTrack, 'Next Track');
  assert.equal(state.queueLength, 3);
  assert.equal(state.queueIndex, 1);
  assert.equal(state.playbackId, 'pb-2');

  // Stale STATUS and NOW_PLAYING_UPDATE for pb-1 must be ignored
  const staleStatus = playerMod.reducePlayerMessage(
    state,
    { source: 'offscreen', type: 'STATUS', status: 'PLAYING', playbackId: 'pb-1' },
    seenStaleIds
  );
  assert.equal(staleStatus.changed, false);
  assert.equal(staleStatus.next.isPlaying, false);

  const staleTrack = playerMod.reducePlayerMessage(
    state,
    { type: 'NOW_PLAYING_UPDATE', track: 'Stale Old Song', playbackId: 'pb-1' },
    seenStaleIds
  );
  assert.equal(staleTrack.changed, false);
  assert.equal(staleTrack.next.nowPlayingTrack, 'Next Track');

  // Valid PLAYING broadcast for current playbackId is accepted
  const freshPlay = playerMod.reducePlayerMessage(
    state,
    { source: 'offscreen', type: 'STATUS', status: 'PLAYING', playbackId: 'pb-2' },
    seenStaleIds
  );
  state = freshPlay.next;
  assert.equal(freshPlay.changed, true);
  assert.equal(state.isPlaying, true);
  assert.equal(freshPlay.clearTimeout, true);

  // Worker PLAYER_STATE_UPDATED broadcast with a new playbackId is accepted
  const workerUpdate = playerMod.reducePlayerMessage(
    state,
    {
      type: 'PLAYER_STATE_UPDATED',
      state: {
        currentStation: stationC,
        isPlaying: false,
        volume: 0.6,
        nowPlayingTrack: 'Worker Track',
        queueLength: 4,
        queueIndex: 2,
        playbackId: 'pb-3',
      },
    },
    seenStaleIds
  );
  state = workerUpdate.next;
  assert.equal(state.currentStation.stationuuid, 'c');
  assert.equal(state.isPlaying, false);
  assert.equal(state.volume, 0.6);
  assert.equal(state.nowPlayingTrack, 'Worker Track');
  assert.equal(state.queueLength, 4);
  assert.equal(state.queueIndex, 2);
  assert.equal(state.playbackId, 'pb-3');

  // Numeric playbackId: newer accepted, older ignored
  let numState = { ...state, playbackId: 2, isPlaying: false };
  const olderNum = playerMod.reducePlayerMessage(
    numState,
    { source: 'offscreen', type: 'STATUS', status: 'PLAYING', playbackId: 1 },
    seenStaleIds
  );
  assert.equal(olderNum.changed, false);
  const newerNum = playerMod.reducePlayerMessage(
    numState,
    { source: 'offscreen', type: 'STATUS', status: 'PLAYING', playbackId: 3 },
    seenStaleIds
  );
  assert.equal(newerNum.changed, true);
  assert.equal(newerNum.next.isPlaying, true);
  assert.equal(newerNum.next.playbackId, 3);

  // Live storage.onChanged sync in useFavorites() and useRecentStations()
  const favReact = createFakeReact();
  const favMod = loadTranspiledExports('src/hooks/useChromeStorage.ts', {
    react: favReact.react,
    __globals: { chrome: env.chromeMock },
  });
  assert.equal(favMod.FAVORITES_CAP, 200, 'favorites cap must match background.js (200)');

  const favHook = favMod.useFavorites();
  const favCleanups = await favReact.runEffects();
  env.emitStorageChange({ favorites: { oldValue: [], newValue: [stationB] } }, 'local');
  favReact.reset();
  const favHookAfter = favMod.useFavorites();
  assert.deepEqual(favHookAfter.favorites.map((s) => s.stationuuid), ['b']);
  favCleanups.forEach((c) => c());
  assert.ok(favHook);

  // Optimistic add respects 200 cap
  const many = Array.from({ length: 200 }, (_, i) => makeStation(`s-${i}`));
  const capped = favMod.addFavoriteStation(many, makeStation('s-new'));
  assert.equal(capped.length, 200);
  assert.equal(capped[0].stationuuid, 's-new');

  const recReact = createFakeReact();
  const recMod = loadTranspiledExports('src/hooks/useChromeStorage.ts', {
    react: recReact.react,
    __globals: { chrome: env.chromeMock },
  });
  recMod.useRecentStations();
  const recCleanups = await recReact.runEffects();
  env.emitStorageChange({ recentStations: { oldValue: [], newValue: [stationC, stationA] } }, 'local');
  recReact.reset();
  const recHookAfter = recMod.useRecentStations();
  assert.deepEqual(recHookAfter.recent.map((s) => s.stationuuid), ['c', 'a']);
  recCleanups.forEach((c) => c());
});

test('sidepanel_does_not_multiply_engagement_counters', () => {
  const appSource = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');

  // Verify bumpSession is strictly gated to popup surface
  assert.match(
    appSource,
    /if\s*\(\s*surface\s*!==\s*'popup'\s*\)\s*return;\s*bumpSession\(\)/,
    'bumpSession must only run when surface === "popup"'
  );

  // Verify addListenSeconds interval is strictly gated to popup surface
  assert.match(
    appSource,
    /if\s*\(\s*surface\s*===\s*'popup'\s*&&\s*player\.isPlaying\s*\)\s*\{[\s\S]*?addListenSeconds\(15\)/,
    'addListenSeconds(15) must only run when surface === "popup" && player.isPlaying'
  );

  // Verify open-in-side-panel button is gated to popup surface and chrome.sidePanel.open
  assert.match(
    appSource,
    /surface\s*===\s*'popup'\s*&&[\s\S]*?typeof\s+chrome\.sidePanel\?\.open\s*===\s*'function'/,
    'Open in side panel button must only render in popup with sidePanel API'
  );

  // Verify no await before chrome.sidePanel.open call (preserves user gesture)
  const handlerMatch = appSource.match(/const handleOpenSidePanel[\s\S]*?\};/);
  assert.ok(handlerMatch, 'handleOpenSidePanel must exist in App.tsx');
  assert.doesNotMatch(handlerMatch[0], /\bawait\b/, 'handleOpenSidePanel must not await before sidePanel.open');
  assert.match(handlerMatch[0], /chrome\.sidePanel\.open\(\{\s*windowId\s*\}\)/);
});

test('keyboard_shortcut_guard_ignores_interactive_elements', () => {
  const shouldIgnoreGlobalShortcut = extractFunctionFromTsx('src/App.tsx', 'shouldIgnoreGlobalShortcut');

  const makeEl = (tagName, { attrs = {}, isContentEditable = false, closestMatch = false } = {}) => ({
    tagName,
    isContentEditable,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    closest: () => (closestMatch ? {} : null),
  });

  // Must ignore interactive / editable targets
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('INPUT')), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('TEXTAREA')), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('SELECT')), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('BUTTON')), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('A')), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('SPAN', { attrs: { role: 'slider' } })), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('DIV', { attrs: { role: 'dialog' } })), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('DIV', { attrs: { contenteditable: 'true' } })), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('DIV', { isContentEditable: true })), true);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('SPAN', { closestMatch: true })), true);

  // Must allow non-interactive page surface targets
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('BODY')), false);
  assert.equal(shouldIgnoreGlobalShortcut(makeEl('DIV')), false);
  assert.equal(shouldIgnoreGlobalShortcut(null), false);
});
