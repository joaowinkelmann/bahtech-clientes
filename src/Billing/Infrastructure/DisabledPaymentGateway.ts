import { DomainError } from '../../Shared/Domain/DomainError';
import type { PaymentGateway } from '../Domain/Billing';

/** Produção sem credenciais do Mercado Pago: cobrança desligada (nunca cai no gateway fake). */
export class DisabledPaymentGateway implements PaymentGateway {
  readonly name = 'disabled';
  readonly publicKey = null;
  async createOrder(): Promise<never> {
    throw new DomainError('Pagamentos não configurados neste ambiente', 'provider');
  }
  async getOrder() {
    return null;
  }
}
