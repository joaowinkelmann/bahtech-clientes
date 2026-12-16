import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import en from './en.json';
import ptBR from './pt-BR.json';

export const LOCALES = { 'pt-BR': ptBR, en } as const;
export type Locale = keyof typeof LOCALES;
/** pt-BR é a fonte da verdade; o i18n:check garante que os outros idiomas têm as mesmas chaves. */
export type MessageKey = keyof typeof ptBR;

type Vars = Record<string, string | number>;

export function translate(locale: Locale, key: MessageKey, vars?: Vars): string {
  const dict = LOCALES[locale] as Record<string, string>;
  const msg = dict[key] ?? (ptBR as Record<string, string>)[key] ?? key;
  return vars ? msg.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : msg;
}

const detect = (): Locale => {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('locale') : null;
  if (saved && saved in LOCALES) return saved as Locale;
  return typeof navigator !== 'undefined' && navigator.language.startsWith('pt') ? 'pt-BR' : 'en';
};

interface Ctx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey, vars?: Vars) => string;
}
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, set] = useState<Locale>(detect);
  const setLocale = useCallback((l: Locale) => {
    localStorage.setItem('locale', l);
    document.documentElement.lang = l;
    set(l);
  }, []);
  const value = useMemo(() => ({ locale, setLocale, t: (k: MessageKey, v?: Vars) => translate(locale, k, v) }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useT fora do I18nProvider');
  return ctx;
}
