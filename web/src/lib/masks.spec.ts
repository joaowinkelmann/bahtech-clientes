import { describe, expect, it } from 'bun:test';
import { maskCep, maskCpf, maskPhone } from './masks';

describe('máscaras', () => {
  it('cpf progressivo', () => {
    expect(maskCpf('529')).toBe('529');
    expect(maskCpf('5299822')).toBe('529.982.2');
    expect(maskCpf('52998224725999')).toBe('529.982.247-25');
  });
  it('telefone fixo e celular', () => {
    expect(maskPhone('5133334444')).toBe('(51) 3333-4444');
    expect(maskPhone('51920044576')).toBe('(51) 92004-4576');
  });
  it('cep', () => {
    expect(maskCep('90010150')).toBe('90010-150');
  });
});
