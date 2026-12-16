import type { CepLookup, CepResult } from '../Application/CepLookup';

export class ViaCepLookup implements CepLookup {
  constructor(private readonly baseUrl: string, private readonly fetcher: typeof fetch = fetch) {}

  async find(cep: string): Promise<CepResult | null> {
    const res = await this.fetcher(`${this.baseUrl}/${cep}/json/`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const d = (await res.json()) as Record<string, string | boolean>;
    if (d.erro) return null;
    return {
      cep,
      street: String(d.logradouro ?? ''),
      district: String(d.bairro ?? ''),
      city: String(d.localidade ?? ''),
      state: String(d.uf ?? ''),
    };
  }
}
