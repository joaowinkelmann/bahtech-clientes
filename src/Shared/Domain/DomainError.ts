export interface FieldIssue {
  field: string;
  message: string;
}

/** Erro de regra de negócio. `details` carrega um item por campo inválido. */
export class DomainError extends Error {
  readonly details: FieldIssue[];
  constructor(message: string, readonly field?: string, details?: FieldIssue[]) {
    super(message);
    this.name = 'DomainError';
    this.details = details ?? (field ? [{ field, message }] : []);
  }

  static fromIssues(issues: FieldIssue[]): DomainError {
    const first = issues[0];
    return new DomainError(
      issues.length === 1 ? first.message : 'Dados inválidos',
      issues.length === 1 ? first.field : undefined,
      issues,
    );
  }
}

/** Recurso não encontrado. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** Conflito de unicidade (ex.: CPF já cadastrado). */
export class ConflictError extends Error {
  constructor(message: string, readonly field?: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** Ator sem permissão para a ação. */
export class ForbiddenError extends Error {
  constructor(message = 'Você não tem permissão para esta ação') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

/** Executa várias validações e junta os erros num único DomainError. */
export function collect<T extends Record<string, () => unknown>>(
  checks: T,
): { [K in keyof T]: ReturnType<T[K]> } {
  const out: Record<string, unknown> = {};
  const issues: FieldIssue[] = [];
  for (const [key, fn] of Object.entries(checks)) {
    try {
      out[key] = fn();
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      if (e.details.length) issues.push(...e.details.map((d) => ({ field: d.field || key, message: d.message })));
      else issues.push({ field: e.field ?? key, message: e.message });
    }
  }
  if (issues.length) throw DomainError.fromIssues(issues);
  return out as { [K in keyof T]: ReturnType<T[K]> };
}
