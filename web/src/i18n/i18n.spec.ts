import { describe, expect, it } from 'bun:test';
import { detectLocale, loadLocale, translate } from './index';

describe('i18n', () => {
  it('usa o idioma salvo antes do navegador', () => {
    expect(detectLocale('de', ['ja-JP'])).toBe('de');
  });
  it('casa idioma do navegador exato ou pela língua base', () => {
    expect(detectLocale(null, ['zh-CN'])).toBe('zh-CN');
    expect(detectLocale(null, ['fr-CA', 'en'])).toBe('fr');
    expect(detectLocale(null, ['pt-PT'])).toBe('pt-BR');
    expect(detectLocale(null, ['ko-KR', 'es-MX'])).toBe('es');
  });
  it('idioma sem tradução cai em inglês; sem preferência, pt-BR', () => {
    expect(detectLocale(null, ['ko-KR'])).toBe('en');
    expect(detectLocale(null, [])).toBe('pt-BR');
    expect(detectLocale('xx', [])).toBe('pt-BR');
  });
  it('carrega o dicionário sob demanda e interpola', async () => {
    const ja = await loadLocale('ja');
    expect(translate(ja, 'table.total', { count: 3 })).toBe('3 件の顧客');
  });
});
