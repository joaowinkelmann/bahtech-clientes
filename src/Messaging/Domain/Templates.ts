import type { EmailMessage } from './Email';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Layout único dos e-mails: HTML simples, inline, que funciona em qualquer cliente de e-mail. */
function layout(title: string, body: string, action?: { label: string; href: string }, note?: string) {
  const button = action
    ? `<p style="margin:28px 0"><a href="${esc(action.href)}" style="background:#2f4fd8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;display:inline-block">${esc(action.label)}</a></p>`
    : '';
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f6f7f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1a1d29">
<div style="max-width:520px;margin:0 auto;padding:40px 24px"><div style="background:#fff;border:1px solid #e3e6ec;border-radius:16px;padding:32px">
<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>${body}${button}${note ? `<p style="color:#7a8091;font-size:13px;line-height:1.6;margin:0">${esc(note)}</p>` : ''}
</div><p style="color:#7a8091;font-size:12px;margin-top:16px">Bahtech Clientes</p></div></body></html>`;
}

export function magicLinkEmail(p: { to: string; name: string; link: string; minutes: number }): EmailMessage {
  const subject = 'Seu link de acesso ao Bahtech Clientes';
  const text = `Olá, ${p.name}.\n\nUse este link para entrar (vale ${p.minutes} minutos e funciona uma vez):\n${p.link}\n\nSe não foi você que pediu, ignore este e-mail: ninguém entra sem abrir o link.`;
  const html = layout(
    'Entrar no Bahtech Clientes',
    `<p style="margin:0;line-height:1.6">Olá, ${esc(p.name)}. Clique no botão para entrar. O link vale ${p.minutes} minutos e funciona uma vez.</p>`,
    { label: 'Entrar', href: p.link },
    'Se não foi você que pediu, ignore este e-mail: ninguém entra sem abrir o link.',
  );
  return { to: p.to, subject, text, html };
}

export function trialInvitationEmail(p: { to: string; link: string; minutes: number }): EmailMessage {
  const subject = 'Confirme seu cadastro no Bahtech Clientes';
  const note = `O link vale ${p.minutes} minutos e funciona uma vez. Se você não pediu a avaliação, ignore este e-mail.`;
  return {
    to: p.to, subject,
    text: `Confirme seu e-mail para iniciar a avaliação gratuita:\n${p.link}\n\n${note}`,
    html: layout(subject, '<p>Confirme seu e-mail para iniciar a avaliação gratuita.</p>', { label: 'Concluir cadastro', href: p.link }, note),
  };
}

export function emailChangeMessage(p: { to: string; link: string; minutes: number }): EmailMessage {
  const subject = 'Confirme o novo e-mail do Bahtech Clientes';
  const note = `O link vale ${p.minutes} minutos. Entre na mesma conta para confirmar. Se não pediu a alteração, ignore a mensagem.`;
  return {
    to: p.to, subject,
    text: `Confirme o novo endereço de login:\n${p.link}\n\n${note}`,
    html: layout(subject, '<p>Confirme o novo endereço de login.</p>', { label: 'Confirmar e-mail', href: p.link }, note),
  };
}
