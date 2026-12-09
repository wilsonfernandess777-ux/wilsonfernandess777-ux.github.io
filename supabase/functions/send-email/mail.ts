// MOVA · Texto dos e-mails (puro, sem rede). Português, com o roxo da MOVA e o logo no cabeçalho.
// E-mails de serviço (encomenda, pagamento, código): curtos, claros, sem imagens a mais e sempre com a versão em texto.
export type Note = { title: string; body: string | null; link: string | null; kind: string };

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

// Estrutura comum: cabeçalho escuro com o logo, fio laranja, conteúdo e rodapé.
function shell(o: { siteUrl: string; label: string; preheader: string; content: string; foot: string }): string {
  const site = o.siteUrl.replace(/\/+$/, "");
  const logo = site
    ? '<img src="' + esc(site + "/brand/mova-email-logo.png") + '" width="180" alt="MOVA" style="display:block;margin:0 auto;border:0;outline:none;width:180px;max-width:100%;height:auto;color:#FFFFFF;font-size:28px;font-weight:800;line-height:1.2">'
    : '<span style="font-size:28px;font-weight:800;color:#FFFFFF;letter-spacing:-0.5px">MOVA</span>';
  return (
    '<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>MOVA</title></head>' +
    '<body style="margin:0;padding:0;background:#F2F0F8;font-family:' + FONT + ';color:#211A2D">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F2F0F8;font-size:1px;line-height:1px">' + esc(o.preheader) + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F0F8"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#FFFFFF;border-radius:24px;overflow:hidden;border:1px solid #E6E0F3">' +
    '<tr><td align="center" style="background:#180D32;padding:26px 24px 22px">' + logo + "</td></tr>" +
    '<tr><td style="height:4px;line-height:4px;font-size:0;background:#FF8A00">&nbsp;</td></tr>' +
    '<tr><td style="padding:30px 30px 10px">' +
    '<p style="margin:0 0 10px;font-size:11px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#5415D9">' + esc(o.label) + "</p>" +
    o.content + "</td></tr>" +
    '<tr><td style="padding:20px 30px 26px;background:#FAF9FD;border-top:1px solid #EFEBF8;color:#85808E;font-size:12px;line-height:1.6">' +
    '<strong style="color:#4A4258">MOVA</strong> · Huambo, Angola · Tudo perto. Tudo chega.<br>' + esc(o.foot) + "</td></tr>" +
    "</table></td></tr></table></body></html>"
  );
}

export function renderMail(n: Note, o: { siteUrl: string; admin: boolean }): { subject: string; text: string; html: string } {
  const title = n.title.slice(0, 120);
  const body = (n.body && n.body.trim() ? n.body : "").slice(0, 400);
  const link = o.admin
    ? "admin/" + (n.link && /^admin\/#[a-z0-9\/-]*$/i.test(n.link) ? n.link.slice(6) : "")
    : n.link && /^[A-Za-z0-9._?=\/-]+$/.test(n.link) ? n.link : "Pedidos.dc.html";
  const url = o.siteUrl.replace(/\/+$/, "") + "/" + link;
  const label = o.admin ? "Abrir no painel" : "Ver a minha encomenda";
  const tag = o.admin ? "Aviso do painel" : "A tua encomenda";
  const help = o.admin ? "" : "Precisas de ajuda? Responde a este e-mail ou abre «Ajuda» na MOVA.";
  const foot = o.admin
    ? "Aviso automático da MOVA para o administrador. Podes desligá-lo no painel, em Automáticos."
    : "Recebeste este e-mail porque fizeste uma encomenda na MOVA com este e-mail. É um aviso de serviço, não é publicidade.";
  const content =
    '<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;letter-spacing:-0.01em;color:#180D32">' + esc(title) + "</h1>" +
    (body ? '<p style="margin:0 0 22px;font-size:15.5px;line-height:1.6;color:#33293F">' + esc(body) + "</p>" : "") +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px"><tr><td style="border-radius:999px;background:#5415D9">' +
    '<a href="' + esc(url) + '" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px">' + label + "</a></td></tr></table>" +
    (help ? '<p style="margin:0 0 18px;font-size:13px;line-height:1.55;color:#6A6477">' + esc(help) + "</p>" : "");
  const html = shell({ siteUrl: o.siteUrl, label: tag, preheader: body || title, content, foot });
  const text = "MOVA · " + tag + "\n\n" + title + "\n\n" + (body ? body + "\n\n" : "") + label + ": " + url + "\n\n" + (help ? help + "\n\n" : "") +
    "— MOVA · Huambo, Angola · Tudo perto. Tudo chega.\n" + foot + "\n";
  return { subject: "MOVA · " + title, text, html };
}

// E-mail com o código de confirmação (6 números, válido 10 minutos). Sem ligações: só o código.
export function renderCode(code: string, siteUrl = ""): { subject: string; text: string; html: string } {
  const content =
    '<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;letter-spacing:-0.01em;color:#180D32">Confirma o teu e-mail na MOVA</h1>' +
    '<p style="margin:0 0 18px;font-size:15.5px;line-height:1.6;color:#33293F">Escreve este código na MOVA para confirmares o teu e-mail e entrares na tua conta:</p>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td style="background:#F4F0FF;border:1px solid #D9CCFA;border-radius:16px;padding:16px 28px">' +
    '<span style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:36px;line-height:1.1;font-weight:800;letter-spacing:10px;color:#5415D9">' + esc(code) + "</span></td></tr></table>" +
    '<p style="margin:0 0 8px;font-size:13.5px;line-height:1.55;color:#4A4258"><strong>Vale 10 minutos.</strong> Nunca partilhes este código: a MOVA nunca o pede por telefone ou mensagem.</p>' +
    '<p style="margin:0 0 18px;font-size:13px;line-height:1.55;color:#6A6477">Se não foste tu, ignora este e-mail. A tua conta continua segura.</p>';
  const html = shell({
    siteUrl, label: "Código de confirmação", preheader: "O teu código MOVA é " + code + ". Vale 10 minutos.", content,
    foot: "Recebeste este e-mail porque alguém usou o teu endereço para criar uma conta na MOVA. É um aviso de serviço, não é publicidade.",
  });
  const text = "MOVA · Código de confirmação\n\nO teu código MOVA: " + code + "\n\nEscreve-o na MOVA para confirmares o teu e-mail. Vale 10 minutos.\nNunca partilhes este código: a MOVA nunca o pede por telefone ou mensagem.\n\nSe não foste tu, ignora este e-mail.\n\n— MOVA · Huambo, Angola · Tudo perto. Tudo chega.\n";
  return { subject: "O teu código MOVA: " + code, text, html };
}
