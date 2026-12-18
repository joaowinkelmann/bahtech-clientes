/** Tokens de link mágico. Só o hash fica guardado; consumir apaga (uso único). */
export interface MagicLinkStore {
  create(hash: string, userId: string, expiresAt: Date, createdAt: Date): Promise<void>;
  /** Apaga e devolve o dono se o token existe e não venceu; senão null. */
  consume(hash: string, now: Date): Promise<{ userId: string; createdAt: Date } | null>;
}

export const sha256 = (s: string) => new Bun.CryptoHasher('sha256').update(s).digest('hex');

export function newMagicToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}
