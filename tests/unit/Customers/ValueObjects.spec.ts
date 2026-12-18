import { describe, expect, it } from 'bun:test';
import { Cpf } from '../../../src/Customers/Domain/Cpf';
import { Phone } from '../../../src/Customers/Domain/Phone';
import { Cep } from '../../../src/Customers/Domain/Cep';
import { Uf } from '../../../src/Customers/Domain/Uf';
import { DomainError } from '../../../src/Shared/Domain/DomainError';

describe('Cpf', () => {
  it('aceita CPF válido com ou sem máscara e normaliza para dígitos', () => {
    expect(Cpf.isValid('529.982.247-25')).toBe(true);
    expect(Cpf.isValid('52998224725')).toBe(true);
    expect(Cpf.create('529.982.247-25').value).toBe('52998224725');
    expect(Cpf.create('52998224725').value).toBe('52998224725');
  });

  it('formata com máscara', () => {
    expect(Cpf.create('52998224725').formatted).toBe('529.982.247-25');
  });

  it('mascara para exibição a quem não pode ver dados completos', () => {
    expect(Cpf.create('52998224725').masked).toBe('***.982.247-**');
  });

  it.each(['', '123', '52998224724', '11111111111', '000.000.000-00', 'abc.def.ghi-jk', 'a52998224725', '529982247250'])(
    'rejeita CPF inválido: "%s"',
    (raw) => {
      expect(Cpf.isValid(raw)).toBe(false);
      expect(() => Cpf.create(raw)).toThrow(DomainError);
    },
  );
});

describe('Phone', () => {
  it('aceita celular com 11 dígitos e fixo com 10', () => {
    expect(Phone.create('(51) 92004-4576').value).toBe('51920044576');
    expect(Phone.create('51 3333-4444').value).toBe('5133334444');
  });

  it('formata celular e fixo', () => {
    expect(Phone.create('51920044576').formatted).toBe('(51) 92004-4576');
    expect(Phone.create('5133334444').formatted).toBe('(51) 3333-4444');
  });

  it.each(['', '123', '00920044576', '5192004457600', '51820044576'])('rejeita telefone inválido: "%s"', (raw) => {
    expect(() => Phone.create(raw)).toThrow(DomainError);
  });
});

describe('Cep', () => {
  it('normaliza e formata', () => {
    const cep = Cep.create('90010-150');
    expect(cep.value).toBe('90010150');
    expect(cep.formatted).toBe('90010-150');
  });

  it.each(['', '9001015', '900101500', '00000000', 'abcde-fgh'])('rejeita CEP inválido: "%s"', (raw) => {
    expect(() => Cep.create(raw)).toThrow(DomainError);
  });
});

describe('Uf', () => {
  it('aceita siglas válidas sem diferenciar caixa', () => {
    expect(Uf.create('rs').value).toBe('RS');
  });

  it('rejeita siglas inexistentes', () => {
    expect(() => Uf.create('XX')).toThrow(DomainError);
  });
});
