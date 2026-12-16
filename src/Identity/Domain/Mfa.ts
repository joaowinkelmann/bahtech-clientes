export interface MfaFactor {
  subject: string;
  /** Segredo TOTP cifrado (AES-256-GCM): iv.tag.ciphertext em base64url. */
  secretEnc: string;
  enabled: boolean;
  /** Último passo TOTP aceito: o mesmo código não vale duas vezes. */
  lastStep: number;
  /** SHA-256 dos códigos de recuperação ainda não usados. */
  recoveryHashes: string[];
  enabledAt: Date | null;
}

export interface MfaStore {
  get(subject: string): Promise<MfaFactor | null>;
  save(f: MfaFactor): Promise<void>;
  remove(subject: string): Promise<void>;
}
