/** Mensagem pronta para envio (assunto e corpos já renderizados). */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Porta de envio: um provedor (Resend, SES, SMTP da Cloudflare…) ou o log em desenvolvimento. */
export interface Mailer {
  readonly name: string;
  /** idempotencyKey: o id da fila. Se a resposta se perder e a fila tentar de novo, o provedor não manda duas vezes. */
  send(msg: EmailMessage, opts?: { idempotencyKey?: string }): Promise<void>;
}

/** Erro que não melhora tentando de novo (remetente sem domínio verificado, chave errada, e-mail inválido). */
export class PermanentEmailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentEmailError';
  }
}

export type OutboxStatus = 'pending' | 'sent' | 'failed';

export interface OutboxItem {
  id: string;
  /** Para relatórios e reenvio: magic_link, dunning, … */
  kind: string;
  message: EmailMessage;
  attempts: number;
  status: OutboxStatus;
  nextAttemptAt: Date;
  lastError: string | null;
  createdAt: Date;
  sentAt: Date | null;
}

/**
 * Fila transacional (outbox): a requisição só grava a mensagem; um worker envia com retry.
 * Se o provedor cair, nada se perde e o usuário não espera o envio.
 */
export interface OutboxStore {
  add(item: OutboxItem): Promise<void>;
  /** Reserva até `limit` mensagens vencidas (em Postgres com SKIP LOCKED: vários workers não pegam a mesma). */
  claim(limit: number, now: Date): Promise<OutboxItem[]>;
  markSent(id: string, at: Date): Promise<void>;
  markRetry(id: string, error: string, next: Date): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

/** Espera entre tentativas: 1 min, 5 min, 30 min, 2 h; depois desiste. */
export const RETRY_MINUTES = [1, 5, 30, 120];
