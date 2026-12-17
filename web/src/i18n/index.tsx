import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import ptBR from './pt-BR.json';

/** Idiomas suportados, com o nome no próprio idioma (o seletor mostra assim). */
export const LOCALES = {
  'pt-BR': 'Português (Brasil)',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
  nl: 'Nederlands',
  pl: 'Polski',
  ja: '日本語',
  'zh-CN': '简体中文',
} as const;
export type Locale = keyof typeof LOCALES;
/** pt-BR é a fonte da verdade; o i18n:check garante que os outros idiomas têm as mesmas chaves. */
export type MessageKey = keyof typeof ptBR;

type Dict = Record<string, string>;
type Vars = Record<string, string | number>;

// pt-BR vem no bundle (é o fallback); os demais idiomas viram chunks carregados sob demanda.
const loaders: Record<Exclude<Locale, 'pt-BR'>, () => Promise<{ default: Dict }>> = {
  en: () => import('./en.json'),
  es: () => import('./es.json'),
  fr: () => import('./fr.json'),
  de: () => import('./de.json'),
  it: () => import('./it.json'),
  nl: () => import('./nl.json'),
  pl: () => import('./pl.json'),
  ja: () => import('./ja.json'),
  'zh-CN': () => import('./zh-CN.json'),
};
const cache: Partial<Record<Locale, Dict>> = { 'pt-BR': ptBR };

export async function loadLocale(locale: Locale): Promise<Dict> {
  if (cache[locale]) return cache[locale]!;
  const load = locale === 'pt-BR' ? undefined : loaders[locale];
  const dict = load ? (await load()).default : ptBR;
  cache[locale] = dict;
  return dict;
}

export function translate(dict: Dict, key: MessageKey, vars?: Vars): string {
  const msg = dict[key] ?? (ptBR as Dict)[key] ?? key;
  return vars ? msg.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : msg;
}

/** Escolhe o idioma salvo; senão o primeiro do navegador que for suportado (exato ou pela língua base). */
export function detectLocale(saved: string | null, preferred: readonly string[]): Locale {
  if (saved && saved in LOCALES) return saved as Locale;
  const codes = Object.keys(LOCALES) as Locale[];
  for (const p of preferred) {
    const exact = codes.find((c) => c.toLowerCase() === p.toLowerCase());
    if (exact) return exact;
    const base = codes.find((c) => c.split('-')[0] === p.split('-')[0].toLowerCase());
    if (base) return base;
  }
  // Idioma do navegador sem tradução: inglês é a aposta mais legível; sem preferência, pt-BR.
  return preferred.length ? 'en' : 'pt-BR';
}

export const initialLocale = (): Locale =>
  detectLocale(
    typeof localStorage !== 'undefined' ? localStorage.getItem('locale') : null,
    typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [],
  );

/** Idioma do navegador (o que "Automático" usa). */
export const browserLocale = (): Locale =>
  detectLocale(null, typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []);

export type LocalePreference = Locale | 'auto';

interface Ctx {
  locale: Locale;
  /** 'auto' quando a pessoa não escolheu: segue o navegador. */
  preference: LocalePreference;
  setLocale: (l: LocalePreference) => void;
  t: (key: MessageKey, vars?: Vars) => string;
}
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ locale: Locale; dict: Dict }>(() => {
    const locale = initialLocale();
    return { locale, dict: cache[locale] ?? ptBR };
  });

  const apply = useCallback(async (l: Locale) => {
    const dict = await loadLocale(l);
    document.documentElement.lang = l;
    setState({ locale: l, dict });
  }, []);

  // Idioma detectado fora do bundle: carrega o chunk na primeira renderização.
  useEffect(() => {
    if (state.dict === ptBR && state.locale !== 'pt-BR') void apply(state.locale);
    else document.documentElement.lang = state.locale;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [preference, setPreference] = useState<LocalePreference>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('locale') : null;
    return saved && saved in LOCALES ? (saved as Locale) : 'auto';
  });
  const setLocale = useCallback(
    (l: LocalePreference) => {
      if (l === 'auto') localStorage.removeItem('locale');
      else localStorage.setItem('locale', l);
      setPreference(l);
      void apply(l === 'auto' ? browserLocale() : l);
    },
    [apply],
  );
  const value = useMemo(
    () => ({ locale: state.locale, preference, setLocale, t: (k: MessageKey, v?: Vars) => translate(state.dict, k, v) }),
    [state, preference, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useT fora do I18nProvider');
  return ctx;
}
