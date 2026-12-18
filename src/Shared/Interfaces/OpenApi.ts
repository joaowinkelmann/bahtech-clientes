type Access = 'pub' | 'session' | 'bearer' | 'metrics' | 'webhook';

const security: Record<Access, Record<string, string[]>[]> = {
  pub: [],
  session: [{ bearer: [] }, { sessionCookie: [] }],
  bearer: [{ bearer: [] }],
  metrics: [{ metricsToken: [] }],
  webhook: [{ mercadoPagoSignature: [] }],
};

export function operation(
  tag: string, summary: string, description: string,
  access: Access, statuses: Record<number, string>, successMedia?: string[],
) {
  const responses = Object.fromEntries(Object.entries(statuses).map(([status, text]) => [status, { description: text }]));
  if (successMedia && responses['200']) {
    Object.assign(responses['200'], {
      content: Object.fromEntries(successMedia.map((type) => [type, { schema: { type: 'string' } }])),
    });
  }
  if (access === 'session') responses['401'] ??= { description: 'Sessão ausente ou inválida.' };
  return { tags: [tag], summary, description, security: security[access], responses };
}
