import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONCRETE_LOCALES,
  resolveLocale,
  formatMessage,
  translateKey,
} from '../src/lib/i18n.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const LOCALES_DIR = path.join(ROOT, '_locales');

function withChromeI18n(getMessageImpl) {
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    ...(prevChrome || {}),
    i18n: {
      getMessage: getMessageImpl,
    },
  };
  return () => {
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
  };
}

function extractPlaceholders(str) {
  const matches = str.match(/\$\d+/g) || [];
  return [...new Set(matches)].sort();
}

test('resolveLocale handles auto, regional tags, unsupported locales, and manual overrides', () => {
  // Auto mode resolves from browserLang
  assert.equal(resolveLocale('auto', 'ja-JP'), 'ja');
  assert.equal(resolveLocale('auto', 'pt-PT'), 'pt_BR');
  assert.equal(resolveLocale('auto', 'pt-BR'), 'pt_BR');
  assert.equal(resolveLocale('auto', 'zh-Hans'), 'zh_CN');
  assert.equal(resolveLocale('auto', 'zh-TW'), 'zh_CN');
  assert.equal(resolveLocale('auto', 'es-MX'), 'es');
  assert.equal(resolveLocale('auto', 'de-DE'), 'de');
  assert.equal(resolveLocale('auto', 'fr-CA'), 'fr');
  assert.equal(resolveLocale('auto', 'ko-KR'), 'ko');
  assert.equal(resolveLocale('auto', 'it-IT'), 'it');
  assert.equal(resolveLocale('auto', 'ru-RU'), 'ru');
  assert.equal(resolveLocale('auto', 'hi-IN'), 'en');
  assert.equal(resolveLocale('auto', undefined), 'en');
  assert.equal(resolveLocale(undefined, 'ja-JP'), 'ja');

  // Manual overrides take precedence over browserLang
  assert.equal(resolveLocale('de', 'ja-JP'), 'de');
  assert.equal(resolveLocale('pt_BR', 'en-US'), 'pt_BR');
  assert.equal(resolveLocale('pt-PT', 'en-US'), 'pt_BR');
  assert.equal(resolveLocale('zh_CN', 'fr-FR'), 'zh_CN');
  assert.equal(resolveLocale('zh-TW', 'en-US'), 'zh_CN');
  assert.equal(resolveLocale('fr-CA', 'es-ES'), 'fr');
  assert.equal(resolveLocale('hi-IN', 'ja-JP'), 'en');
});

test('formatMessage substitutes positional placeholders cleanly', () => {
  assert.equal(formatMessage('Hello world'), 'Hello world');
  assert.equal(formatMessage('Hello world', []), 'Hello world');
  assert.equal(formatMessage('Stops $1', ['22:30']), 'Stops 22:30');
  assert.equal(
    formatMessage('$1 results for "$2"', [42, 'jazz']),
    '42 results for "jazz"'
  );
  assert.equal(formatMessage('$1 tracks', [200]), '200 tracks');
  assert.equal(formatMessage('Value $1 and $2', ['only-one']), 'Value only-one and ');
});

test('translateKey supports auto chrome.i18n, manual dictionary override, and fallback', () => {
  const dict = {
    settingsSleepStopsAt: { message: 'Arrêt à $1' },
    searchResultsCount: { message: '$1 résultats pour « $2 »' },
  };

  // Manual override prefers loaded dictionary over chrome.i18n
  const restoreManual = withChromeI18n(() => 'FROM_CHROME');
  try {
    assert.equal(
      translateKey('settingsSleepStopsAt', 'Stops $1', ['23:00'], 'fr', dict),
      'Arrêt à 23:00'
    );
    assert.equal(
      translateKey('searchResultsCount', '$1 results for "$2"', [5, 'rock'], 'fr', dict),
      '5 résultats pour « rock »'
    );
    // Missing key in manual dictionary falls back to formatted fallback
    assert.equal(
      translateKey('missingKey', 'Fallback $1', ['val'], 'fr', dict),
      'Fallback val'
    );
  } finally {
    restoreManual();
  }

  // Auto mode uses chrome.i18n.getMessage synchronously
  let captured = null;
  const restoreAuto = withChromeI18n((key, subs) => {
    captured = { key, subs };
    if (key === 'searchResultsCount') return `${subs[0]}件の結果: "${subs[1]}"`;
    return '';
  });
  try {
    assert.equal(
      translateKey('searchResultsCount', '$1 results for "$2"', [12, 'lofi'], 'auto', dict),
      '12件の結果: "lofi"'
    );
    assert.deepEqual(captured, { key: 'searchResultsCount', subs: ['12', 'lofi'] });

    // Empty native response falls back to loaded dictionary, then fallback string
    assert.equal(
      translateKey('settingsSleepStopsAt', 'Stops $1', ['01:15'], 'auto', dict),
      'Arrêt à 01:15'
    );
    assert.equal(
      translateKey('unknownKey', 'Stops $1', ['01:15'], 'auto', null),
      'Stops 01:15'
    );
  } finally {
    restoreAuto();
  }

  // No chrome global at all falls back cleanly
  const prevChrome = globalThis.chrome;
  delete globalThis.chrome;
  try {
    assert.equal(
      translateKey('settingsTitle', 'Settings', undefined, 'auto', null),
      'Settings'
    );
  } finally {
    if (prevChrome !== undefined) globalThis.chrome = prevChrome;
  }
});

test('all 10 _locales messages.json files are valid with full key and placeholder parity', () => {
  assert.equal(CONCRETE_LOCALES.length, 10);

  const enPath = path.join(LOCALES_DIR, 'en', 'messages.json');
  assert.equal(fs.existsSync(enPath), true, '_locales/en/messages.json must exist');
  const enMessages = JSON.parse(fs.readFileSync(enPath, 'utf8'));
  const enKeys = Object.keys(enMessages).sort();
  assert.ok(enKeys.length > 0, '_locales/en/messages.json must not be empty');

  const missingLocales = [];
  const errors = [];

  for (const locale of CONCRETE_LOCALES) {
    const filePath = path.join(LOCALES_DIR, locale, 'messages.json');
    if (!fs.existsSync(filePath)) {
      missingLocales.push(locale);
      continue;
    }

    let messages;
    try {
      messages = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
      errors.push(`${locale}: invalid JSON (${err.message})`);
      continue;
    }

    const keys = Object.keys(messages).sort();
    const missingKeys = enKeys.filter((k) => !(k in messages));
    const extraKeys = keys.filter((k) => !(k in enMessages));
    if (missingKeys.length > 0) {
      errors.push(`${locale}: missing keys: ${missingKeys.join(', ')}`);
    }
    if (extraKeys.length > 0) {
      errors.push(`${locale}: extra keys: ${extraKeys.join(', ')}`);
    }

    for (const key of enKeys) {
      if (!(key in messages)) continue;
      const entry = messages[key];
      if (!entry || typeof entry.message !== 'string' || entry.message.trim().length === 0) {
        errors.push(`${locale}.${key}: message must be a non-empty string`);
        continue;
      }

      const enPlaceholders = extractPlaceholders(enMessages[key].message);
      const locPlaceholders = extractPlaceholders(entry.message);
      if (enPlaceholders.join(',') !== locPlaceholders.join(',')) {
        errors.push(
          `${locale}.${key}: placeholders mismatch (expected ${enPlaceholders.join(', ') || 'none'}, got ${locPlaceholders.join(', ') || 'none'})`
        );
      }
    }

    const extName = messages.extName?.message ?? '';
    const extDesc = messages.extDescription?.message ?? '';
    if (extName.length > 45) {
      errors.push(`${locale}.extName: length ${extName.length} exceeds 45 chars`);
    }
    if (extDesc.length > 132) {
      errors.push(`${locale}.extDescription: length ${extDesc.length} exceeds 132 chars`);
    }
  }

  assert.deepEqual(missingLocales, [], `Missing locale files: ${missingLocales.join(', ')}`);
  assert.deepEqual(errors, [], errors.join('\n'));
});
