import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Valida o header x-signature dos webhooks do Mercado Pago:
 * HMAC-SHA256(secret, "id:<data.id minúsculo>;request-id:<x-request-id>;ts:<ts>;") === v1.
 * Partes ausentes saem do manifest, como manda a documentação. Recusa notificações velhas (replay).
 */
export function verifyMercadoPagoSignature(p: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
  secret: string;
  nowMs?: number;
  toleranceMs?: number;
}): boolean {
  if (!p.xSignature || !p.secret) return false;
  const parts = Object.fromEntries(p.xSignature.split(',').map((kv) => kv.trim().split('=', 2) as [string, string]));
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  const tsMs = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts);
  if (!Number.isFinite(tsMs) || Math.abs((p.nowMs ?? Date.now()) - tsMs) > (p.toleranceMs ?? 15 * 60_000)) return false;
  let manifest = '';
  if (p.dataId) manifest += `id:${p.dataId.toLowerCase()};`;
  if (p.xRequestId) manifest += `request-id:${p.xRequestId};`;
  manifest += `ts:${ts};`;
  const expected = createHmac('sha256', p.secret).update(manifest).digest();
  return timingSafeEqual(expected, Buffer.from(v1, 'hex'));
}
