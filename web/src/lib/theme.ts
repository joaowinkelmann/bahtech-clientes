import { useEffect, useState } from 'react';

export type ThemePref = 'light' | 'dark';

/** Tema escuro só quando a feature está liberada (plano Pro+). Sem direito, força o claro. */
export function useTheme(allowed: boolean) {
  const [pref, setPref] = useState<ThemePref>(() => {
    const saved = localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const effective: ThemePref = allowed ? pref : 'light';
  useEffect(() => {
    document.documentElement.dataset.theme = effective;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', effective === 'dark' ? '#16181f' : '#f6f7f9');
  }, [effective]);
  useEffect(() => () => void (document.documentElement.dataset.theme = 'light'), []);
  const toggle = () => {
    const next = effective === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    setPref(next);
  };
  return { theme: effective, toggle };
}
