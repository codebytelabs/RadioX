export type SupportedLocale =
  | 'auto'
  | 'en'
  | 'ja'
  | 'es'
  | 'de'
  | 'fr'
  | 'pt_BR'
  | 'ko'
  | 'zh_CN'
  | 'it'
  | 'ru';

export type ConcreteLocale = Exclude<SupportedLocale, 'auto'>;

export const LOCALE_OPTIONS: ReadonlyArray<{ id: SupportedLocale; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'es', label: 'Español' },
  { id: 'de', label: 'Deutsch' },
  { id: 'fr', label: 'Français' },
  { id: 'pt_BR', label: 'Português (BR)' },
  { id: 'ko', label: '한국어' },
  { id: 'zh_CN', label: '简体中文' },
  { id: 'it', label: 'Italiano' },
  { id: 'ru', label: 'Русский' },
];

export const CONCRETE_LOCALES: readonly ConcreteLocale[] = [
  'en',
  'ja',
  'es',
  'de',
  'fr',
  'pt_BR',
  'ko',
  'zh_CN',
  'it',
  'ru',
];

type MessageMap = Record<string, { message: string }>;

const cache = new Map<ConcreteLocale, MessageMap>();

/** Resolve a user preference or browser UI language tag to a supported concrete locale. */
export function resolveLocale(
  preferred?: string | null,
  browserLang?: string | null
): ConcreteLocale {
  const pick = preferred && preferred !== 'auto' ? preferred : browserLang || 'en';
  const normalized = String(pick).trim().replace(/-/g, '_');
  const lower = normalized.toLowerCase();

  if ((CONCRETE_LOCALES as readonly string[]).includes(normalized)) {
    return normalized as ConcreteLocale;
  }
  if (lower.startsWith('pt')) return 'pt_BR';
  if (lower.startsWith('zh')) return 'zh_CN';

  const base = lower.split('_')[0];
  if ((CONCRETE_LOCALES as readonly string[]).includes(base)) {
    return base as ConcreteLocale;
  }
  return 'en';
}

export function formatMessage(template: string, subs?: readonly (string | number)[]): string {
  if (!subs || subs.length === 0) return template;
  return template.replace(/\$(\d+)/g, (_match, idxStr) => {
    const idx = Number(idxStr) - 1;
    return idx >= 0 && idx < subs.length ? String(subs[idx]) : '';
  });
}

export async function loadLocaleMessages(locale: ConcreteLocale): Promise<MessageMap | null> {
  if (cache.has(locale)) return cache.get(locale)!;
  if (typeof fetch !== 'function') return null;

  try {
    const url =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL(`_locales/${locale}/messages.json`)
        : `/_locales/${locale}/messages.json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as MessageMap;
    cache.set(locale, data);
    return data;
  } catch {
    return null;
  }
}

export function translateKey(
  key: string,
  fallback: string,
  subs: readonly (string | number)[] | undefined,
  preferred: SupportedLocale,
  loadedMessages: MessageMap | null
): string {
  // Manual override uses loaded _locales/<locale>/messages.json first
  if (preferred !== 'auto' && loadedMessages?.[key]?.message) {
    return formatMessage(loadedMessages[key].message, subs);
  }

  // Auto mode uses Chrome's native zero-latency chrome.i18n.getMessage
  if (preferred === 'auto' && typeof chrome !== 'undefined' && typeof chrome.i18n?.getMessage === 'function') {
    const strSubs = subs?.map((s) => String(s));
    const nativeMsg = chrome.i18n.getMessage(key, strSubs);
    if (nativeMsg) return nativeMsg;
  }

  // Fallback to loaded dictionary or English fallback string
  if (loadedMessages?.[key]?.message) {
    return formatMessage(loadedMessages[key].message, subs);
  }
  return formatMessage(fallback, subs);
}
