// MOVA · send-email
// Envia e-mails pelo Gmail do dono, de dois modos (o administrador escolhe no painel, em Automáticos):
//   1) SMTP (porta 465) com a palavra-passe de aplicação do Google; 2) um script do Google Apps Script (sem palavra-passe de aplicação).
//
//   { "action": "notify", "ids": ["…"] }   -> { ok, sent, failed }   (só a base de dados, com o segredo interno x-push-secret)
//   { "action": "code", "email": "…", "code": "123456" } -> { ok }   (só a base de dados: código de confirmação do e-mail de um cliente)
//   { "action": "test" }                   -> { ok, to } | { ok:false, error, message }   (administrador: envia um e-mail de teste para o próprio Gmail)
//
// - «notify» corre quando nasce um aviso novo dentro da app (gatilho notifications_email). Só envia os avisos de encomenda e pagamento:
//     administrador: nova encomenda, comprovativo recebido, pagamento recebido, cliente diz que não recebeu (para o Gmail dele);
//     cliente: compra registada, pagamento confirmado/recusado, a preparar, a caminho, entregue, cancelada (só se o e-mail do cliente foi CONFIRMADO com um código).
//   Ofertas e novidades NÃO vão por e-mail (precisam de consentimento e de «cancelar subscrição»).
// - A palavra-passe de aplicação vive no Vault (GMAIL_APP_PASSWORD); o Gmail (endereço) em public.auto_settings.mail_user. Nunca no código nem no site.
// - Cada envio fica em public.email_log (o painel mostra os últimos); um aviso já enviado não se repete.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Conn, type Mail, sendBatch } from "./smtp.ts";
import { sendViaScript } from "./script.ts";
import { sendWithFallback, type Sender } from "./route.ts";
import { renderCode, renderMail } from "./mail.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://wilsonfernandess777-ux.github.io").replace(/\/+$/, "");
const ADMIN_MAIL = new Set(["new_order", "proof", "payment_in", "received_no"]);
const CUSTOMER_MAIL = new Set(["placed", "payment_ok", "payment_bad", "preparing", "on_the_way", "delivered", "cancelled"]);

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
// deno-lint-ignore no-explicit-any
type Sb = any;

function connectGmail(): Promise<Conn> {
  return Deno.connectTls({ hostname: "smtp.gmail.com", port: 465 }) as unknown as Promise<Conn>;
}
const MSG: Record<string, string> = {
  auth: "O Gmail não aceitou a palavra-passe. Confirma que é a palavra-passe de aplicação (16 letras) e que a verificação em 2 passos está ligada na conta Google.",
  connect: "Não foi possível ligar ao Gmail agora. Tenta de novo dentro de instantes.",
  protocol: "O Gmail respondeu com um erro. Tenta de novo; se continuar, cria uma palavra-passe de aplicação nova.",
};
const MSG_SCRIPT: Record<string, string> = {
  auth: "O script do Google não aceitou o segredo. Copia o código de novo do painel, cola-o no script e implementa uma versão nova (Implementar › Gerir implementações › Editar › Nova versão).",
  connect: "O Google não deixou aceder ao script. Na implementação, «Quem tem acesso» tem de ser «Qualquer pessoa», «Executar como» tem de ser «Eu», e tens de autorizar o script uma vez.",
  protocol: "O script do Google respondeu com um erro. Confirma que colaste o código completo e implementaste de novo.",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const action = String(body.action ?? "");
  const noteIds = Array.isArray(body.ids) ? (body.ids as unknown[]) : [];
  if (!["notify", "code", "test"].includes(action)) return json({ error: "bad_request" }, 400);
  const codeEmail = String(body.email ?? "").trim().toLowerCase();
  const code = String(body.code ?? "");
  if (action === "code" && (!EMAIL.test(codeEmail) || codeEmail.length > 120 || !/^\d{6}$/.test(code))) return json({ error: "bad_request" }, 400);
  if (action === "notify" && (noteIds.length < 1 || noteIds.length > 100 || !noteIds.every((x) => typeof x === "string" && UUID.test(x)))) return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb: Sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- quem chama
  if (action === "notify" || action === "code") {
    const given = (req.headers.get("x-push-secret") ?? "").trim();
    const sec = await sb.rpc("get_vault_secret", { p_name: "PUSH_TRIGGER_SECRET" });
    if (given.length < 32 || sec.error || typeof sec.data !== "string" || !safeEqual(given, sec.data)) return json({ error: "unauthorized" }, 401);
  } else {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "unauthorized" }, 401);
    const who = await sb.auth.getUser(token);
    if (who.error || !who.data?.user) return json({ error: "unauthorized" }, 401);
    const adm = await sb.from("admins").select("user_id").eq("user_id", who.data.user.id).limit(1);
    if (adm.error) return json({ error: "server_error" }, 500);
    if (!adm.data || adm.data.length === 0) return json({ error: "forbidden" }, 403);
  }

  // ---- definições
  const st = await sb.from("auto_settings").select("mail_user,mail_transport,email_admin_enabled,email_customers_enabled").eq("id", true).limit(1);
  const cfg = st.data && st.data[0] as { mail_user: string | null; mail_transport: string | null; email_admin_enabled: boolean; email_customers_enabled: boolean } | undefined;
  const pw = await sb.rpc("get_vault_secret", { p_name: "GMAIL_APP_PASSWORD" });
  const password = typeof pw.data === "string" ? pw.data : "";
  const su = await sb.rpc("get_vault_secret", { p_name: "GMAIL_SCRIPT_URL" });
  const ss = await sb.rpc("get_vault_secret", { p_name: "GMAIL_SCRIPT_SECRET" });
  const scriptUrl = typeof su.data === "string" ? su.data : "";
  const scriptSecret = typeof ss.data === "string" ? ss.data : "";
  const useScript = !!(scriptUrl && scriptSecret);
  if (!cfg || !cfg.mail_user || (!password && !useScript)) {
    return action === "test" ? json({ ok: false, error: "not_configured", message: "Ainda não guardaste o Gmail e a forma de envio (palavra-passe de aplicação ou código do Google)." }) : json({ ok: true, skipped: "not_configured" });
  }
  // Dois métodos podem estar guardados ao mesmo tempo: o principal envia primeiro e o outro fica de reserva.
  const smtp = { user: cfg.mail_user, password, fromName: "MOVA", connect: connectGmail, helo: new URL(SITE_URL).hostname };
  const hasSmtp = !!password;
  const smtpSend: Sender = (mails: Mail[]) => sendBatch(smtp, mails);
  const scriptSend: Sender = (mails: Mail[]) => sendViaScript(scriptUrl, scriptSecret, "MOVA", mails);
  const primaryIsScript = cfg.mail_transport === "script" ? useScript : !hasSmtp;
  const primary = primaryIsScript ? scriptSend : smtpSend;
  const backup = primaryIsScript ? (hasSmtp ? smtpSend : null) : (useScript ? scriptSend : null);
  const nameOf = (isScript: boolean) => (isScript ? "script" : "smtp");
  const send = (mails: Mail[]) => sendWithFallback(mails, primary, backup);

  // ---- código de confirmação do e-mail de um cliente (o código nunca fica guardado em claro nem no registo)
  if (action === "code") {
    const r = await send([{ to: codeEmail, ...renderCode(code, SITE_URL) }]);
    await sb.from("email_log").insert([{ notification_id: null, to_email: codeEmail, subject: "MOVA · Código de confirmação", status: r.ok ? "sent" : "failed", error: r.ok ? null : (r.results[0]?.error ?? r.detail ?? "erro").slice(0, 300) }]);
    return json({ ok: r.ok });
  }

  // ---- teste: um e-mail para o próprio Gmail do administrador
  if (action === "test") {
    const m = renderMail({
      title: "E-mail de teste da MOVA",
      body: "Se estás a ler isto, o Gmail está bem ligado. A partir de agora recebes aqui os avisos de novas encomendas e pagamentos.",
      link: null, kind: "info",
    }, { siteUrl: SITE_URL, admin: true });
    const r = await send([{ to: cfg.mail_user, ...m }]);
    if (r.ok) {
      await sb.from("auto_settings").update({ mail_tested_at: new Date().toISOString() }).eq("id", true);
      return json({ ok: true, to: cfg.mail_user, via: nameOf(r.usedBackup ? !primaryIsScript : primaryIsScript), quota: r.usedBackup ? null : (r.quota ?? null), backup: r.usedBackup });
    }
    // Falhou em todos os métodos: explica o do método principal (e o da reserva, se houver).
    const why = (isScript: boolean) => (isScript ? MSG_SCRIPT : MSG)[r.error ?? "protocol"];
    return json({ ok: false, error: r.error ?? "protocol", message: why(primaryIsScript) + (r.results[0]?.error && r.error === "protocol" ? " (" + r.results[0].error + ")" : "") + (backup ? " Também falhou o método de reserva." : "") });
  }

  // ---- notify
  type Note = { id: string; user_id: string; title: string; body: string | null; link: string | null; kind: string };
  const rows = await sb.from("notifications").select("id,user_id,title,body,link,kind").in("id", noteIds as string[]).is("campaign_id", null);
  if (rows.error) return json({ error: "server_error" }, 500);
  const notes = ((rows.data ?? []) as Note[]).filter((n) => ADMIN_MAIL.has(n.kind) || CUSTOMER_MAIL.has(n.kind));
  if (notes.length === 0) return json({ ok: true, sent: 0, failed: 0 });
  const done = await sb.from("email_log").select("notification_id").in("notification_id", notes.map((n) => n.id)).eq("status", "sent");
  const already = new Set(((done.data ?? []) as { notification_id: string }[]).map((r) => r.notification_id));
  const users = [...new Set(notes.map((n) => n.user_id))];
  const adm = await sb.from("admins").select("user_id").in("user_id", users);
  const isAdmin = new Set(((adm.data ?? []) as { user_id: string }[]).map((r) => r.user_id));
  const cus = await sb.from("customers").select("id,email,email_verified_at").in("id", users);
  const custMail = new Map(((cus.data ?? []) as { id: string; email: string | null; email_verified_at: string | null }[]).map((r) => [r.id, r.email_verified_at ? (r.email ?? "").trim() : ""]));
  const adminMail = new Map<string, string>();
  for (const id of users) {
    if (!isAdmin.has(id)) continue;
    const u = await sb.auth.admin.getUserById(id);
    const e = u?.data?.user?.email;
    if (typeof e === "string" && EMAIL.test(e)) adminMail.set(id, e);
  }

  const mails: Mail[] = [];
  const owners: Note[] = [];
  for (const n of notes) {
    if (already.has(n.id)) continue;
    if (isAdmin.has(n.user_id)) {
      if (!ADMIN_MAIL.has(n.kind) || !cfg.email_admin_enabled) continue;
      const to = adminMail.get(n.user_id);
      if (!to) continue;
      mails.push({ to, ...renderMail(n, { siteUrl: SITE_URL, admin: true }) });
    } else {
      if (!CUSTOMER_MAIL.has(n.kind) || !cfg.email_customers_enabled) continue;
      const to = custMail.get(n.user_id) ?? "";
      if (!EMAIL.test(to)) continue;
      mails.push({ to, ...renderMail(n, { siteUrl: SITE_URL, admin: false }) });
    }
    owners.push(n);
  }
  if (mails.length === 0) return json({ ok: true, sent: 0, failed: 0 });

  const r = await send(mails);
  const log = r.results.map((x, i) => ({
    notification_id: owners[i].id,
    to_email: x.to,
    subject: mails[i].subject.slice(0, 200),
    status: x.ok ? "sent" : "failed",
    error: x.ok ? null : (x.error ?? "erro").slice(0, 300),
  }));
  await sb.from("email_log").insert(log);
  return json({ ok: true, sent: log.filter((l) => l.status === "sent").length, failed: log.filter((l) => l.status === "failed").length });
});
