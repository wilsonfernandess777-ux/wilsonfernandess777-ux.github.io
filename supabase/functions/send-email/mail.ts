// MOVA · Texto dos e-mails (puro, sem rede). Português, com o roxo da MOVA.
export type Note = { title: string; body: string | null; link: string | null; kind: string };

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

export function renderMail(n: Note, o: { siteUrl: string; admin: boolean }): { subject: string; text: string; html: string } {
  const title = n.title.slice(0, 120);
  const body = (n.body && n.body.trim() ? n.body : "").slice(0, 400);
  const link = o.admin
    ? "admin/" + (n.link && /^admin\/#[a-z0-9\/-]*$/i.test(n.link) ? n.link.slice(6) : "")
    : n.link && /^[A-Za-z0-9._?=\/-]+$/.test(n.link) ? n.link : "Pedidos.dc.html";
  const url = o.siteUrl.replace(/\/+$/, "") + "/" + link;
  const label = o.admin ? "Abrir no painel" : "Ver a minha encomenda";
  const foot = o.admin
    ? "Aviso automático da MOVA para o administrador. Podes desligá-lo no painel, em Automáticos."
    : "Recebeste este e-mail porque deixaste o teu e-mail numa encomenda na MOVA.";
  const html =
    '<!doctype html><html lang="pt"><body style="margin:0;background:#F7F6FA;font-family:Arial,Helvetica,sans-serif;color:#211A2D">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F6FA;padding:24px 12px"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:20px;overflow:hidden">' +
    '<tr><td style="background:#5415D9;padding:22px 28px;color:#FFFFFF;font-size:24px;font-weight:800;letter-spacing:-0.5px">MOVA</td></tr>' +
    '<tr><td style="padding:28px"><h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#180D32">' + esc(title) + "</h1>" +
    (body ? '<p style="margin:0 0 22px;font-size:15px;line-height:1.55;color:#211A2D">' + esc(body) + "</p>" : "") +
    '<a href="' + esc(url) + '" style="display:inline-block;background:#5415D9;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:999px">' + label + "</a></td></tr>" +
    '<tr><td style="padding:18px 28px;background:#F7F6FA;color:#85808E;font-size:12px;line-height:1.5">MOVA · Tudo perto. Tudo chega.<br>' + esc(foot) + "</td></tr>" +
    "</table></td></tr></table></body></html>";
  const text = title + "\n\n" + (body ? body + "\n\n" : "") + label + ": " + url + "\n\n— MOVA · Tudo perto. Tudo chega.\n" + foot + "\n";
  return { subject: "MOVA · " + title, text, html };
}

// E-mail com o código de confirmação (6 números, válido 10 minutos).
export function renderCode(code: string): { subject: string; text: string; html: string } {
  const html =
    '<!doctype html><html lang="pt"><body style="margin:0;background:#F7F6FA;font-family:Arial,Helvetica,sans-serif;color:#211A2D">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F6FA;padding:24px 12px"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:20px;overflow:hidden">' +
    '<tr><td style="background:#5415D9;padding:22px 28px;color:#FFFFFF;font-size:24px;font-weight:800;letter-spacing:-0.5px">MOVA</td></tr>' +
    '<tr><td style="padding:28px"><h1 style="margin:0 0 12px;font-size:20px;color:#180D32">O teu código de confirmação</h1>' +
    '<p style="margin:0 0 18px;font-size:15px;line-height:1.55">Escreve este código na MOVA para confirmares o teu e-mail:</p>' +
    '<p style="margin:0 0 20px;font-size:34px;font-weight:800;letter-spacing:8px;color:#5415D9">' + esc(code) + "</p>" +
    '<p style="margin:0;font-size:13px;color:#85808E">Vale 10 minutos. Se não foste tu, ignora este e-mail.</p></td></tr>' +
    '<tr><td style="padding:18px 28px;background:#F7F6FA;color:#85808E;font-size:12px">MOVA · Tudo perto. Tudo chega.</td></tr>' +
    "</table></td></tr></table></body></html>";
  const text = "O teu código de confirmação da MOVA: " + code + "\n\nVale 10 minutos. Se não foste tu, ignora este e-mail.\n\n— MOVA · Tudo perto. Tudo chega.\n";
  return { subject: "MOVA · O teu código: " + code, text, html };
}
