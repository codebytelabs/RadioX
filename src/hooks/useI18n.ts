import { useCallback, useEffect, useState } from 'react';
import {
  loadLocaleMessages,
  resolveLocale,
  translateKey,
  type SupportedLocale,
} from '@/lib/i18n';

type MessageMap = Record<string, { message: string }>;

/**
 * Lightweight React hook for RadioX i18n.
 * - `auto` uses chrome.i18n.getMessage() synchronously (zero flicker).
 * - Explicit language selection in Settings loads `_locales/<locale>/messages.json`
 *   and syncs across popup and Side Panel via chrome.storage.onChanged.
 */
export function useI18n() {
  const [preferred, setPreferred] = useState<SupportedLocale>('auto');
  const [messages, setMessages] = useState<MessageMap | null>(null);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    chrome.storage.local.get('settings', (res) => {
      const lang = (res.settings as { language?: SupportedLocale } | undefined)?.language;
      if (lang) setPreferred(lang);
    });
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area?: string
    ) => {
      if (area && area !== 'local') return;
      if (changes.settings?.newValue) {
        const nextLang = (changes.settings.newValue as { language?: SupportedLocale }).language || 'auto';
        setPreferred(nextLang);
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (preferred === 'auto') {
      // Only needed as fallback when running outside chrome.i18n (e.g. vite dev)
      if (typeof chrome !== 'undefined' && typeof chrome.i18n?.getMessage === 'function') {
        return;
      }
    }
    const browserLang =
      (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage?.()) ||
      (typeof navigator !== 'undefined' ? navigator.language : 'en');
    const concrete = resolveLocale(preferred, browserLang);
    loadLocaleMessages(concrete).then((dict) => {
      if (!cancelled) setMessages(dict);
    });
    return () => {
      cancelled = true;
    };
  }, [preferred]);

  const t = useCallback(
    (key: string, fallback: string, subs?: readonly (string | number)[]) =>
      translateKey(key, fallback, subs, preferred, messages),
    [preferred, messages]
  );

  return { t, language: preferred };
}
