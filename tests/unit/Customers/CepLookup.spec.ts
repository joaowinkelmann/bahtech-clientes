import { describe, expect, it } from 'bun:test';
import { CachedCepLookup } from '../../../src/Customers/Application/CepLookup';
import { ViaCepLookup } from '../../../src/Customers/Infrastructure/ViaCepLookup';
import { DomainError } from '../../../src/Shared/Domain/DomainError';

const fakeFetch = (body: unknown, calls: string[] = []) =>
  (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;

describe('CEP', () => {
  it('mapeia resposta do ViaCEP', async () => {
    const lookup = new ViaCepLookup('https://viacep.test/ws', fakeFetch({ logradouro: 'Rua A', bairro: 'Centro', localidade: 'Porto Alegre', uf: 'RS' }));
    expect(await lookup.find('90010150')).toEqual({ cep: '90010150', street: 'Rua A', district: 'Centro', city: 'Porto Alegre', state: 'RS' });
  });

  it('CEP inexistente retorna null', async () => {
    expect(await new ViaCepLookup('x', fakeFetch({ erro: true })).find('99999999')).toBeNull();
  });

  it('valida antes de chamar e usa cache', async () => {
    const calls: string[] = [];
    const c = new CachedCepLookup(new ViaCepLookup('https://v/ws', fakeFetch({ localidade: 'X', uf: 'RS' }, calls)));
    await expect(c.find('123')).rejects.toBeInstanceOf(DomainError);
    await c.find('90010-150');
    await c.find('90010150');
    expect(calls).toEqual(['https://v/ws/90010150/json/']);
  });
});
