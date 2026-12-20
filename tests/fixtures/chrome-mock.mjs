import vm from 'node:vm';
import fs from 'node:fs';

function clone(v) {
  if (v === undefined) return undefined;
  return JSON.parse(JSON.stringify(v));
}

function createEvent() {
  const listeners = [];
  return {
    addListener(fn) { listeners.push(fn); },
    removeListener(fn) {
      const idx = listeners.indexOf(fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    hasListener(fn) { return listeners.includes(fn); },
    listeners,
    async dispatch(...args) {
      const results = [];
      for (const fn of [...listeners]) {
        results.push(fn(...args));
      }
      return results;
    },
  };
}

export function createChromeMock(initialStorage = {}, options = {}) {
  const store = clone(initialStorage) || {};
  const alarms = new Map();
  const createdTabs = [];
  const notifications = [];
  const badge = { text: '', color: '' };
  const sentMessages = [];
  let offscreenDocs = options.hasOffscreen ? [{ contextType: 'OFFSCREEN_DOCUMENT', documentUrl: 'chrome-extension://test-id/offscreen.html' }] : [];
  let createDocumentCalls = 0;
  let closeDocumentCalls = 0;

  const storageOnChanged = createEvent();
  const runtimeOnMessage = createEvent();
  const runtimeOnInstalled = createEvent();
  const alarmsOnAlarm = createEvent();
  const commandsOnCommand = createEvent();
  const omniboxOnInputChanged = createEvent();
  const omniboxOnInputEntered = createEvent();

  const local = {
    async get(keys, cb) {
      let out = {};
      if (keys == null) {
        out = clone(store);
      } else if (typeof keys === 'string') {
        if (keys in store) out[keys] = clone(store[keys]);
      } else if (Array.isArray(keys)) {
        for (const k of keys) {
          if (k in store) out[k] = clone(store[k]);
        }
      } else if (typeof keys === 'object') {
        for (const [k, defVal] of Object.entries(keys)) {
          out[k] = k in store ? clone(store[k]) : clone(defVal);
        }
      }
      if (typeof cb === 'function') cb(out);
      return out;
    },
    async set(obj, cb) {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        const oldValue = clone(store[k]);
        store[k] = clone(v);
        changes[k] = { oldValue, newValue: clone(v) };
      }
      storageOnChanged.dispatch(changes, 'local');
      if (typeof cb === 'function') cb();
    },
    async remove(keys, cb) {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes = {};
      for (const k of list) {
        if (k in store) {
          changes[k] = { oldValue: clone(store[k]), newValue: undefined };
          delete store[k];
        }
      }
      if (Object.keys(changes).length) storageOnChanged.dispatch(changes, 'local');
      if (typeof cb === 'function') cb();
    },
    async clear(cb) {
      for (const k of Object.keys(store)) delete store[k];
      if (typeof cb === 'function') cb();
    },
  };

  const chrome = {
    storage: { local, onChanged: storageOnChanged },
    runtime: {
      id: 'test-id',
      getURL(p) { return `chrome-extension://test-id/${String(p).replace(/^\//, '')}`; },
      onInstalled: runtimeOnInstalled,
      onMessage: runtimeOnMessage,
      setUninstallURL(url) { chrome._uninstallUrl = url; },
      async sendMessage(msg) {
        sentMessages.push(clone(msg));
        if (options.onSendMessage) {
          return await options.onSendMessage(msg, { chrome, store, offscreenDocs });
        }
        return undefined;
      },
      ...(options.omitGetContexts
        ? {}
        : {
            async getContexts(filter = {}) {
              if (options.onGetContexts) return options.onGetContexts(filter, offscreenDocs);
              if (filter.contextTypes && !filter.contextTypes.includes('OFFSCREEN_DOCUMENT')) return [];
              return clone(offscreenDocs);
            },
          }),
    },
    offscreen: {
      Reason: { AUDIO_PLAYBACK: 'AUDIO_PLAYBACK' },
      async createDocument(spec) {
        createDocumentCalls += 1;
        if (options.createDocumentDelayMs) {
          await new Promise((r) => setTimeout(r, options.createDocumentDelayMs));
        }
        if (offscreenDocs.length > 0) {
          throw new Error('Only a single offscreen document may be created.');
        }
        offscreenDocs.push({
          contextType: 'OFFSCREEN_DOCUMENT',
          documentUrl: chrome.runtime.getURL(spec.url || 'offscreen.html'),
        });
      },
      async closeDocument() {
        closeDocumentCalls += 1;
        offscreenDocs = [];
      },
    },
    action: {
      setBadgeText({ text }) { badge.text = text; },
      setBadgeBackgroundColor({ color }) { badge.color = color; },
    },
    tabs: {
      async create(opts) {
        createdTabs.push(clone(opts));
        return { id: createdTabs.length, ...clone(opts) };
      },
    },
    notifications: {
      async create(id, opts) {
        notifications.push({ id, ...clone(opts) });
        return id;
      },
    },
    alarms: {
      async create(name, info) {
        const when = info.when ?? (Date.now() + (info.delayInMinutes || 0) * 60_000);
        alarms.set(name, { name, scheduledTime: when });
      },
      async get(name) {
        return alarms.has(name) ? clone(alarms.get(name)) : undefined;
      },
      async getAll() {
        return [...alarms.values()].map(clone);
      },
      async clear(name) {
        return alarms.delete(name);
      },
      onAlarm: alarmsOnAlarm,
    },
    commands: {
      onCommand: commandsOnCommand,
    },
    omnibox: {
      onInputChanged: omniboxOnInputChanged,
      onInputEntered: omniboxOnInputEntered,
    },
  };

  return {
    chrome,
    store,
    alarms,
    createdTabs,
    notifications,
    badge,
    sentMessages,
    getOffscreenDocs: () => offscreenDocs,
    setOffscreenDocs: (docs) => { offscreenDocs = docs; },
    getCreateDocumentCalls: () => createDocumentCalls,
    getCloseDocumentCalls: () => closeDocumentCalls,
    async sendRuntimeMessage(msg, sender = {}) {
      return new Promise((resolve) => {
        let responded = false;
        const sendResponse = (val) => {
          if (!responded) {
            responded = true;
            resolve(val);
          }
        };
        let isAsync = false;
        for (const fn of [...runtimeOnMessage.listeners]) {
          const ret = fn(msg, sender, sendResponse);
          if (ret === true) isAsync = true;
        }
        if (!isAsync && !responded) {
          setTimeout(() => { if (!responded) resolve(undefined); }, 0);
        }
      });
    },
  };
}

export function loadClassicScript(filePath, globals = {}) {
  const code = fs.readFileSync(filePath, 'utf8');
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    AbortController,
    DOMException,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Promise,
    Set,
    Map,
    JSON,
    encodeURIComponent,
    decodeURIComponent,
    fetch,
    ...globals,
  });
  // Unref intervals created inside VM so Node exits cleanly.
  const origSetInterval = context.setInterval;
  context.setInterval = (...args) => {
    const t = origSetInterval(...args);
    if (t && typeof t.unref === 'function') t.unref();
    return t;
  };
  const origSetTimeout = context.setTimeout;
  context.setTimeout = (...args) => {
    const t = origSetTimeout(...args);
    if (t && typeof t.unref === 'function') t.unref();
    return t;
  };
  vm.runInContext(code, context, { filename: filePath });
  return context;
}
