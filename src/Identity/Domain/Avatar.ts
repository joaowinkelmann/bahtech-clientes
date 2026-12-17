/** Foto de perfil. O navegador já reduz para 256 px em WebP; o limite é folgado para JPEG/PNG. */
export const MAX_AVATAR_BYTES = 200_000;

export type AvatarType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface Avatar {
  /** Id do usuário ou "superadmin" (que não existe na tabela users). */
  subject: string;
  contentType: AvatarType;
  bytes: Uint8Array;
  updatedAt: Date;
}

/** Porta de armazenamento: Postgres hoje, um bucket (ex.: Cloudflare R2) depois sem mudar o caso de uso. */
export interface AvatarStore {
  get(subject: string): Promise<Avatar | null>;
  /** Só a data de atualização, para montar a URL versionada sem carregar a imagem. */
  version(subject: string): Promise<Date | null>;
  save(avatar: Avatar): Promise<void>;
  remove(subject: string): Promise<void>;
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

/** Tipo real pelos bytes iniciais. SVG e qualquer outra coisa ficam de fora (SVG pode carregar script). */
export function sniffImage(b: Uint8Array): AvatarType | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}
