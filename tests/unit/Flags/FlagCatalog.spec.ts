import { describe, expect, it } from 'bun:test';
import { FLAG_KEYS } from '../../../src/Flags/Domain/FeatureFlag';
import en from '../../../web/src/i18n/en.json';
import pt from '../../../web/src/i18n/pt-BR.json';

describe('Catálogo de flags x traduções', () => {
  it.each(FLAG_KEYS)('%s tem descrição em todos os idiomas da tela', (key) => {
    expect(pt).toHaveProperty([`flags.desc.${key}`]);
    expect(en).toHaveProperty([`flags.desc.${key}`]);
  });

  it('não há descrição de flag que não exista no catálogo', () => {
    const described = Object.keys(pt).filter((k) => k.startsWith('flags.desc.')).map((k) => k.slice('flags.desc.'.length));
    expect(described.sort()).toEqual([...FLAG_KEYS].sort());
  });
});

describe('Catálogo x flags/flags.flagd.json (flags como código)', () => {
  it('o arquivo do flagd define exatamente as flags do catálogo, todas booleanas', async () => {
    const file = await Bun.file(new URL('../../../flags/flags.flagd.json', import.meta.url)).json();
    expect(Object.keys(file.flags).sort()).toEqual([...FLAG_KEYS].sort());
    for (const f of Object.values<any>(file.flags)) {
      expect(Object.values(f.variants).every((v) => typeof v === 'boolean')).toBe(true);
      expect(f.variants).toHaveProperty(f.defaultVariant);
    }
  });
});
