import { t } from 'elysia';
import { AuthError } from '../../Identity/Application/AuthService';
import { ConflictError, DomainError, ForbiddenError, NotFoundError } from '../Domain/DomainError';

/** Mapeia erros de domínio para HTTP. Nunca vaza stack em produção. */
export function toHttpError(e: unknown): { status: number; body: Record<string, unknown> } | null {
  if (e instanceof DomainError) return { status: 422, body: { error: e.message, details: e.details } };
  if (e instanceof ConflictError) return { status: 409, body: { error: e.message, details: e.field ? [{ field: e.field, message: e.message }] : [] } };
  if (e instanceof NotFoundError) return { status: 404, body: { error: e.message } };
  if (e instanceof ForbiddenError) return { status: 403, body: { error: e.message } };
  if (e instanceof AuthError) return { status: e.status, body: { error: e.message } };
  return null;
}

export const AddressBody = t.Object({
  cep: t.String({ maxLength: 9 }),
  city: t.String({ maxLength: 120 }),
  state: t.String({ maxLength: 2 }),
  street: t.String({ maxLength: 200 }),
  district: t.String({ maxLength: 120 }),
  number: t.String({ maxLength: 20 }),
  complement: t.Optional(t.Nullable(t.String({ maxLength: 120 }))),
});

export const CustomerBody = t.Object({
  name: t.String({ maxLength: 200 }),
  cpf: t.String({ maxLength: 14 }),
  phone: t.String({ maxLength: 20 }),
  email: t.Optional(t.Nullable(t.String({ maxLength: 254 }))),
  address: AddressBody,
});

/**
 * IP do cliente. Atrás do proxy (TRUST_PROXY=true) vem do X-Real-IP que o nginx define;
 * sem isso, todo mundo seria 127.0.0.1 e o limitador por IP viraria global.
 */
export function clientIp(
  c: { config: { trustProxy: boolean } },
  request: Request,
  server: { requestIP(r: Request): { address: string } | null } | null | undefined,
): string | null {
  if (c.config.trustProxy) {
    const real = request.headers.get('x-real-ip')?.trim();
    if (real && /^[0-9a-f.:]{3,45}$/i.test(real)) return real;
  }
  return server?.requestIP(request)?.address ?? null;
}
