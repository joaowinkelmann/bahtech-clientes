import { Cep } from '../Domain/Cep';

export interface CepResult {
  cep: string;
  street: string;
  district: string;
  city: string;
  state: string;
}

/** Porta: consulta de endereço por CEP. */
export interface CepLookup {
  find(cep: string): Promise<CepResult | null>;
}

/** Valida o CEP e guarda resultados em cache (CEP muda raramente). */
export class CachedCepLookup implements CepLookup {
  private cache = new Map<string, { at: number; value: CepResult | null }>();
  // Guarda o resultado por 24hrs em cache
  constructor(private readonly inner: CepLookup, private readonly ttlMs = 24 * 3600_000, private readonly max = 5000) {}

  async find(raw: string) {
    const cep = Cep.create(raw).value;
    const hit = this.cache.get(cep);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.value;
    const value = await this.inner.find(cep);
    if (this.cache.size >= this.max) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(cep, { at: Date.now(), value });
    return value;
  }
}
