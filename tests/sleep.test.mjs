import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createChromeMock, loadClassicScript } from './fixtures/chrome-mock.mjs';
import { SAMPLE_STATIONS } from './fixtures/stations.mjs';

const BG_PATH = path.resolve(import.meta.dirname, '..', 'background.js');
const OFFSCREEN_PATH = path.resolve(import.meta.dirname, '..', 'offscreen.js');

function bootWorker(initialStorage = {}, options = {}) {
  const offscreenMessages = [];
  const mock = createChromeMock(initialStorage, {
    hasOffscreen: options.hasOffscreen ?? true,
    onSendMessage: async (msg) => {
      if (msg?.target === 'offscreen') {
        offscreenMessages.push(msg);
        return { success: true };
      }
      return options.onSendMessage ? options.onSendMessage(msg) : undefined;
    },
  });
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;

  loadClassicScript(BG_PATH, {
    chrome: mock.chrome,
    crypto: globalThis.crypto,
    fetch: async () => ({ ok: true, json: async () => [] }),
    setTimeout: origSetTimeout,
    clearTimeout: origClearTimeout,
    setInterval: origSetInterval,
    clearInterval: origClearInterval,
  });

  return { mock, offscreenMessages };
}

function bootOffscreen() {
  const sent = [];
  const gainNodes = [];
  let audioEl = null;

  class FakeAudioParam {
    constructor(val = 1) {
      this.value = val;
      this.events = [];
    }
    setValueAtTime(v, t) {
      this.value = v;
      this.events.push({ type: 'set', v, t });
    }
    linearRampToValueAtTime(v, t) {
      this.events.push({ type: 'linearRamp', v, t });
    }
    cancelScheduledValues(t) {
      this.events.push({ type: 'cancel', t });
    }
  }

  class FakeGainNode {
    constructor() {
      this.gain = new FakeAudioParam(1);
      this.connected = [];
      gainNodes.push(this);
    }
    connect(target) {
      this.connected.push(target);
      return target;
    }
  }

  class FakeBiquadFilter {
    constructor() {
      this.type = 'peaking';
      this.frequency = { value: 0 };
      this.Q = { value: 1 };
      this.gain = { value: 0 };
    }
    connect(target) { return target; }
  }

  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 10;
      this.destination = { id: 'destination' };
    }
    createMediaElementSource() { return { connect(t) { return t; } }; }
    createGain() { return new FakeGainNode(); }
    createBiquadFilter() { return new FakeBiquadFilter(); }
    async resume() { this.state = 'running'; }
  }

  class FakeAudio {
    constructor() {
      audioEl = this;
      this.src = '';
      this.paused = true;
      this.currentTime = 0;
      this.volume = 1;
      this.listeners = new Map();
    }
    addEventListener(name, fn) {
      if (!this.listeners.has(name)) this.listeners.set(name, []);
      this.listeners.get(name).push(fn);
    }
    emit(name, ev = {}) {
      for (const fn of this.listeners.get(name) || []) fn(ev);
    }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() {}
    pause() { this.paused = true; this.emit('pause'); }
    async play() { this.paused = false; this.emit('playing'); }
  }

  const mock = createChromeMock({}, {
    hasOffscreen: true,
    onSendMessage: async (msg) => { sent.push(msg); return { success: true }; },
  });

  loadClassicScript(OFFSCREEN_PATH, {
    chrome: mock.chrome,
    Audio: FakeAudio,
    AudioContext: FakeAudioContext,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    navigator: { mediaSession: { playbackState: 'none', setActionHandler() {} } },
    MediaMetadata: class { constructor(o) { Object.assign(this, o); } },
    fetch: async () => ({
      ok: true,
      status: 200,
      url: 'http://127.0.0.1:1/direct.mp3',
      headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'audio/mpeg' : null) },
      body: { cancel: async () => {} },
    }),
  });

  return { mock, sent, gainNodes, getAudio: () => audioEl };
}

test('sleep_deadline_survives_worker_restart', async () => {
  const { mock } = bootWorker({
    currentStation: SAMPLE_STATIONS[0],
    isPlaying: true,
    volume: 0.7,
    playbackId: 'pb-1',
  });

  await mock.sendRuntimeMessage({ type: 'SET_SLEEP_TIMER', data: { minutes: 30 } });
  const before = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(before.active, true);
  assert.ok(before.scheduledTime > Date.now() + 29 * 60_000);
  assert.ok(mock.store.sleepTimer?.timerId);
  assert.equal(mock.store.sleepTimer?.stopAt, before.scheduledTime);

  // Restart a fresh worker reading the persisted store.
  const { mock: restarted } = bootWorker(mock.store);
  const after = await restarted.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(after.active, true);
  assert.equal(after.scheduledTime, before.scheduledTime);
});

test('late_alarm_never_extends_deadline', async () => {
  const pastStopAt = Date.now() - 5_000;
  const { mock, offscreenMessages } = bootWorker({
    currentStation: SAMPLE_STATIONS[0],
    isPlaying: true,
    volume: 0.6,
    playbackId: 'pb-1',
    sleepTimer: { timerId: 't-old', stopAt: pastStopAt },
  });

  // Triggering the stop alarm late must stop immediately and clear state, never extend.
  await mock.chrome.alarms.onAlarm.dispatch({ name: 'sleep-timer-stop:t-old' });
  await new Promise((r) => setTimeout(r, 30));

  const timer = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(timer.active, false);
  assert.equal(mock.store.sleepTimer, undefined);
  assert.equal(mock.store.isPlaying, false);
  assert.equal(mock.store.volume, 0.6);
  assert.ok(offscreenMessages.some((m) => m.type === 'STOP'));

  // Obsolete alarm ID must be ignored when a newer timer is armed.
  await mock.sendRuntimeMessage({ type: 'SET_SLEEP_TIMER', data: { minutes: 60 } });
  const active = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(active.active, true);
  offscreenMessages.length = 0;
  await mock.chrome.alarms.onAlarm.dispatch({ name: 'sleep-timer-stop:t-obsolete' });
  await mock.chrome.alarms.onAlarm.dispatch({ name: 'sleep-timer-fade:t-obsolete' });
  await new Promise((r) => setTimeout(r, 30));
  const stillActive = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(stillActive.active, true);
  assert.equal(stillActive.scheduledTime, active.scheduledTime);
  assert.equal(offscreenMessages.filter((m) => m.type === 'STOP').length, 0);
});

test('cancel_during_fade_restores_volume', async () => {
  // 1. Worker cancels fade and preserves stored volume
  const { mock: worker, offscreenMessages } = bootWorker({
    currentStation: SAMPLE_STATIONS[0],
    isPlaying: true,
    volume: 0.75,
    playbackId: 'pb-1',
  });
  await worker.sendRuntimeMessage({ type: 'SET_SLEEP_TIMER', data: { minutes: 1 } });
  const timerId = worker.store.sleepTimer.timerId;
  await worker.chrome.alarms.onAlarm.dispatch({ name: `sleep-timer-fade:${timerId}` });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(offscreenMessages.some((m) => m.type === 'SET_FADE' && m.data?.active === true));

  offscreenMessages.length = 0;
  await worker.sendRuntimeMessage({ type: 'SET_SLEEP_TIMER', data: { minutes: 0 } });
  assert.ok(offscreenMessages.some((m) => m.type === 'SET_FADE' && m.data?.active === false));
  assert.equal(worker.store.volume, 0.75);

  // 2. Offscreen uses a separate fadeGainNode and never mutates user gainNode/currentVolume
  const keepAlive = setInterval(() => {}, 25);
  try {
  const { mock: off, gainNodes } = bootOffscreen();
  await off.sendRuntimeMessage({
    target: 'offscreen',
    type: 'PLAY',
    data: { playbackId: 'pb-1', url: 'http://127.0.0.1:1/direct.mp3', volume: 0.75, station: SAMPLE_STATIONS[0] },
  });
  assert.ok(gainNodes.length >= 2, 'Expected separate user gainNode and fadeGainNode');
  const userGain = gainNodes[0];
  const fadeGain = gainNodes[1];
  assert.equal(userGain.gain.value, 0.75);
  assert.equal(fadeGain.gain.value, 1);

  await off.sendRuntimeMessage({
    target: 'offscreen',
    type: 'SET_FADE',
    data: { active: true, durationMs: 15000 },
  });
  assert.equal(userGain.gain.value, 0.75);
  assert.ok(fadeGain.gain.events.some((e) => e.type === 'linearRamp' && e.v === 0));

  // Changing user volume during fade keeps fadeGainNode active and updates userGain independently
  await off.sendRuntimeMessage({ target: 'offscreen', type: 'SET_VOLUME', data: { volume: 0.5 } });
  assert.equal(userGain.gain.value, 0.5);

  // Cancelling fade restores fadeGainNode to 1 without altering userGain
  await off.sendRuntimeMessage({ target: 'offscreen', type: 'SET_FADE', data: { active: false } });
  assert.equal(fadeGain.gain.value, 1);
  assert.equal(userGain.gain.value, 0.5);
  } finally {
    clearInterval(keepAlive);
  }
});

test('station_switch_does_not_reset_deadline', async () => {
  const { mock } = bootWorker({
    currentStation: SAMPLE_STATIONS[0],
    isPlaying: true,
    volume: 0.8,
    playbackId: 'pb-1',
  });

  await mock.sendRuntimeMessage({ type: 'SET_SLEEP_TIMER', data: { minutes: 45 } });
  const initial = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });

  await mock.sendRuntimeMessage({ type: 'PLAY', data: SAMPLE_STATIONS[1] });
  const afterSwitch = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(afterSwitch.active, true);
  assert.equal(afterSwitch.scheduledTime, initial.scheduledTime);
});

test('legacy_sleep_alarm_migrates_without_extending', async () => {
  const legacyWhen = Date.now() + 120_000;
  const { mock } = bootWorker({
    currentStation: SAMPLE_STATIONS[0],
    isPlaying: true,
    volume: 0.65,
    playbackId: 'pb-1',
  });
  await mock.chrome.alarms.create('sleep-timer', { when: legacyWhen });

  const state = await mock.sendRuntimeMessage({ type: 'GET_SLEEP_TIMER' });
  assert.equal(state.active, true);
  assert.equal(state.scheduledTime, legacyWhen);
  assert.equal(mock.store.sleepTimer?.stopAt, legacyWhen);
  assert.equal(await mock.chrome.alarms.get('sleep-timer'), undefined);
});
