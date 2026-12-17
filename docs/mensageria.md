# Mensageria: como o Bah Tech envia e-mail

Estudo rápido (dez/2026) para o login por link mágico, pensando também nos próximos e-mails
(recuperação de inadimplentes, avisos de cobrança).

## Desenho

```
requisição ──► email_outbox (mesma transação do negócio) ──► worker (5 s) ──► Mailer ──► provedor
                         ▲                                        │
                         └──── retry 1 / 5 / 30 / 120 min ◄───────┘  depois disso: failed
```

- **Outbox transacional.** A rota só grava a mensagem e responde. Se o provedor cair, nada se perde e o
  usuário não espera o envio. Cada `queue()` já dispara uma drenagem; o intervalo cobre o resto.
- **Várias réplicas.** O worker reserva itens com `UPDATE … FOR UPDATE SKIP LOCKED` e adia a próxima
  tentativa em 1 min antes de enviar: duas réplicas nunca mandam o mesmo e-mail ao mesmo tempo.
- **Provedor plugável (porta `Mailer`).** `log` (dev/demo, imprime no log do container), `resend`
  (HTTP, sem SDK), `disabled`. Trocar de provedor é um adapter novo de ~20 linhas.
- **Templates em código** (`src/Messaging/Domain/Templates.ts`), com texto puro + HTML escapado.
  Para o e-mail de recuperação de inadimplentes, o plano é guardar assunto/corpo editáveis pelo
  superadmin no banco, com variáveis fixas (`{nome}`, `{plano}`, `{link}`) e pré-visualização.

## Provedores

| | Grátis | Pago | Observação |
|---|---|---|---|
| **Resend** | 3.000/mês (100/dia) | US$ 20 por 50 mil | API simples, bom DX. **Recomendado agora.** |
| **Cloudflare Email Service** | não tem | Workers Paid (US$ 5) | Beta. Envio por binding de Worker, REST ou SMTP. Bom se a stack for para Workers. |
| **Postmark** | 100/mês | US$ 15 por 10 mil | Melhor reputação de entrega para transacional. |
| **Amazon SES** | depende da conta | US$ 0,10 por mil | Mais barato em volume, mais trabalho de setup (sandbox, IAM). |

Fontes: [Cloudflare Email Service – preços](https://developers.cloudflare.com/email-service/platform/pricing/),
[Cloudflare – envio](https://developers.cloudflare.com/email-routing/email-sending/),
[Resend vs Postmark vs Mailgun (2026)](https://dev.to/devtoolpicks/resend-vs-postmark-vs-mailgun-for-solo-developers-in-2026-5gfl),
[SES vs Resend](https://www.courier.com/integrations/compare/amazon-ses-vs-resend),
[Postmark vs Resend](https://postmarkapp.com/compare/resend-alternative).
Preços mudam: confira antes de contratar.

## Recomendação

1. **Agora:** Resend no plano grátis, com domínio próprio verificado. Basta `RESEND_API_KEY` e
   `MAIL_FROM` no `.env`.
2. **Se o app for para Cloudflare Workers:** adapter do Cloudflare Email Service (o domínio já está lá).
3. **Volume alto (campanhas de recuperação):** SES pelo custo, mantendo o transacional no Resend.

## DNS do domínio remetente

- **SPF** (`TXT`): incluir o provedor (`include:` que ele indicar).
- **DKIM**: os `CNAME`/`TXT` que o provedor gera.
- **DMARC** (`TXT _dmarc`): começar com `p=none; rua=mailto:…` e subir para `quarantine` depois de
  ver os relatórios.
- Remetente em subdomínio (`mail.exemplo.com.br`) para não misturar reputação com o e-mail pessoal.
