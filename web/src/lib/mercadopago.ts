/** Carrega o SDK JS v2 do Mercado Pago sob demanda (só quando há chave pública). */
type Brick = { unmount: () => void };
interface MercadoPagoSdk {
  bricks(): { create(kind: 'cardPayment', container: string, settings: unknown): Promise<Brick> };
}
declare global {
  interface Window {
    MercadoPago?: new (publicKey: string, opts?: { locale?: string }) => MercadoPagoSdk;
  }
}

let loading: Promise<void> | null = null;
function loadSdk() {
  if (window.MercadoPago) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://sdk.mercadopago.com/js/v2';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('sdk'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export interface CardFormData {
  token: string;
  payment_method_id: string;
  installments: number;
}

/** Card Payment Brick: os dados do cartão ficam em iframes do Mercado Pago; nós só recebemos o token. */
export async function mountCardBrick(opts: {
  publicKey: string;
  containerId: string;
  amount: number;
  email: string;
  locale: string;
  onSubmit: (data: CardFormData, paymentTypeId: 'credit_card' | 'debit_card') => Promise<void>;
  onError: (e: unknown) => void;
}): Promise<Brick> {
  await loadSdk();
  const mp = new window.MercadoPago!(opts.publicKey, { locale: opts.locale === 'en' ? 'en-US' : 'pt-BR' });
  return mp.bricks().create('cardPayment', opts.containerId, {
    initialization: { amount: opts.amount, payer: { email: opts.email } },
    customization: { visual: { hideFormTitle: true }, paymentMethods: { maxInstallments: 1 } },
    callbacks: {
      onReady: () => {},
      onSubmit: (data: CardFormData, additional?: { paymentTypeId?: string }) =>
        opts.onSubmit(data, additional?.paymentTypeId === 'debit_card' ? 'debit_card' : 'credit_card'),
      onError: opts.onError,
    },
  });
}
