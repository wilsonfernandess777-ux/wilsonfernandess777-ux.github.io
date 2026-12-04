// MOVA · notify-push
// Envia para o telemóvel (notificação push padrão «Web Push», sem serviços de terceiros) uma campanha que o administrador já criou no painel.
// As notificações dentro da app são criadas pela função admin_send_notification (base de dados); esta função só trata do push.
//
//   { "action": "key" }                        -> { ok, publicKey }          (qualquer pessoa: a chave PÚBLICA que o telemóvel precisa para se registar)
//   { "action": "status" }                     -> { ok, configured, devices } (administrador: quantos telemóveis estão registados)
//   { "action": "send", "campaign_id": "…" }   -> { ok, push, devices, delivered, removed }   push: sent | nobody | failed
//   { "action": "notify", "ids": ["…"] }       -> { ok, devices, delivered, removed }   (só a base de dados: avisos automáticos, ver abaixo)
//
// - «send» e «status» só podem ser chamados por um administrador autenticado (o token é verificado e o utilizador tem de existir em public.admins).
// - «notify» é chamado pela própria base de dados (pg_net) sempre que nasce um aviso novo dentro da app que não pertence a uma campanha:
//   compra registada, pagamento, estado da encomenda, cupão novo… Vem com o segredo interno PUSH_TRIGGER_SECRET (Vault) no cabeçalho x-push-secret.
// - O par de chaves do servidor (VAPID) é criado automaticamente na primeira vez. A chave PÚBLICA fica em public.push_config;
//   a PRIVADA vai direto para o Vault do Supabase (VAPID_PRIVATE_KEY) e nunca aparece no código, no site nem no GitHub.
// - Cada telemóvel fica em public.push_subscriptions, ligado à conta do cliente (o site grava-o quando o cliente ativa as notificações).
import { createClient } from "npm:@supabase/supabase-js@2";
import { generateVapidKeys, sendPush, type VapidKeys } from "./webpush.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Endereço público do site (GitHub Pages). Quando o domínio www.lojasmova.com estiver ligado, define o segredo SITE_URL.
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://wilsonfernandess777-ux.github.io").replace(/\/+$/, "");
const USERS_PER_QUERY = 150;
const PARALLEL = 15;

// Avisos que são para quem gere a loja (abrem o painel) e avisos de encomenda (abrem «Pedidos» se não trouxerem destino).
const ADMIN_KINDS = new Set(["new_order", "proof", "received_yes", "received_no"]);
const ORDER_KINDS = new Set(["placed", "payment_ok", "payment_bad", "preparing", "on_the_way", "delivered", "cancelled"]);

// Comparação sem pistas de tempo (o segredo interno nunca se compara com ===).
function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

// deno-lint-ignore no-explicit-any
type Sb = any;

// Chave pública do servidor; se ainda não existir, cria o par (a privada vai para o Vault) e devolve a que ficou guardada.
async function publicKey(sb: Sb): Promise<string | null> {
  const cur = await sb.from("push_config").select("public_key").eq("id", 1).limit(1);
  if (cur.error) return null;
  if (cur.data && cur.data.length > 0) return (cur.data[0] as { public_key: string }).public_key;
  const k = await generateVapidKeys();
  const saved = await sb.rpc("ensure_push_keys", { p_public: k.publicKey, p_private: JSON.stringify(k.privateJwk) });
  if (saved.error || typeof saved.data !== "string") return null;
  return saved.data;
}

async function vapidKeys(sb: Sb): Promise<VapidKeys | null> {
  const pub = await publicKey(sb);
  if (!pub) return null;
  const v = await sb.rpc("get_vault_secret", { p_name: "VAPID_PRIVATE_KEY" });
  if (v.error || typeof v.data !== "string") return null;
  try {
    return { publicKey: pub, privateJwk: JSON.parse(v.data) };
  } catch {
    return null;
  }
}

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
  const campaignId = String(body.campaign_id ?? "");
  const noteIds = Array.isArray(body.ids) ? (body.ids as unknown[]) : [];
  if (!["key", "status", "send", "notify"].includes(action) || (action === "send" && !UUID.test(campaignId))) return json({ error: "bad_request" }, 400);
  if (action === "notify" && (noteIds.length < 1 || noteIds.length > 100 || !noteIds.every((x) => typeof x === "string" && UUID.test(x)))) return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- a chave pública não é segredo: qualquer telemóvel a pode pedir para se registar
  if (action === "key") {
    const pub = await publicKey(sb);
    return pub ? json({ ok: true, publicKey: pub }) : json({ error: "server_error" }, 500);
  }

  // ---- notify: só a base de dados (segredo interno do Vault)
  if (action === "notify") {
    const given = (req.headers.get("x-push-secret") ?? "").trim();
    const sec = await sb.rpc("get_vault_secret", { p_name: "PUSH_TRIGGER_SECRET" });
    if (given.length < 32 || sec.error || typeof sec.data !== "string" || !safeEqual(given, sec.data)) return json({ error: "unauthorized" }, 401);

    type Note = { id: string; user_id: string; title: string; body: string | null; link: string | null; kind: string };
    const rows = await sb.from("notifications").select("id,user_id,title,body,link,kind").in("id", noteIds as string[]).is("campaign_id", null);
    if (rows.error) return json({ error: "server_error" }, 500);
    const notes = (rows.data ?? []) as Note[];
    const none = { ok: true, devices: 0, delivered: 0, removed: 0 };
    if (notes.length === 0) return json(none);

    type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };
    const users = [...new Set(notes.map((n) => n.user_id))];
    const byUser = new Map<string, Sub[]>();
    for (let i = 0; i < users.length; i += USERS_PER_QUERY) {
      const page = await sb.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth").in("user_id", users.slice(i, i + USERS_PER_QUERY));
      if (page.error) return json({ error: "server_error" }, 500);
      for (const r of (page.data ?? []) as Sub[]) {
        const l = byUser.get(r.user_id);
        if (l) l.push(r);
        else byUser.set(r.user_id, [r]);
      }
    }
    const jobs: { s: Sub; message: Record<string, unknown> }[] = [];
    for (const n of notes) {
      const where = ADMIN_KINDS.has(n.kind) ? "admin/" : n.link ?? (ORDER_KINDS.has(n.kind) ? "Pedidos.dc.html" : "Main.dc.html");
      const message = {
        title: n.title.slice(0, 120),
        body: (n.body && n.body.trim() ? n.body : n.title).slice(0, 300),
        url: SITE_URL + "/" + where,
        icon: SITE_URL + "/icons/icon-192.png",
        tag: "mova-n-" + n.id,
      };
      for (const s of byUser.get(n.user_id) ?? []) jobs.push({ s, message });
    }
    if (jobs.length === 0) return json(none);

    const keys = await vapidKeys(sb);
    if (!keys) return json({ error: "keys_unavailable" }, 500);
    const okIds = new Set<string>();
    const goneIds = new Set<string>();
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const j = jobs[next++];
        const r = await sendPush(j.s, j.message, keys, SITE_URL);
        if (r.ok) okIds.add(j.s.id);
        else if (r.gone) goneIds.add(j.s.id);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));
    const gone = [...goneIds];
    const ok = [...okIds];
    for (let i = 0; i < gone.length; i += 200) await sb.from("push_subscriptions").delete().in("id", gone.slice(i, i + 200));
    for (let i = 0; i < ok.length; i += 200) await sb.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).in("id", ok.slice(i, i + 200));
    return json({ ok: true, devices: jobs.length, delivered: ok.length, removed: gone.length });
  }

  // ---- o resto: só administrador
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "unauthorized" }, 401);
  const who = await sb.auth.getUser(token);
  if (who.error || !who.data?.user) return json({ error: "unauthorized" }, 401);
  const adm = await sb.from("admins").select("user_id").eq("user_id", who.data.user.id).limit(1);
  if (adm.error) return json({ error: "server_error" }, 500);
  if (!adm.data || adm.data.length === 0) return json({ error: "forbidden" }, 403);

  if (action === "status") {
    const n = await sb.from("push_subscriptions").select("id", { count: "exact", head: true });
    return json({ ok: true, configured: true, devices: n.error ? null : n.count ?? 0 });
  }

  // ---- send
  const camp = await sb.from("notification_campaigns").select("id,title,body,link,push_status").eq("id", campaignId).limit(1);
  if (camp.error) return json({ error: "server_error" }, 500);
  if (!camp.data || camp.data.length === 0) return json({ error: "not_found" }, 404);
  const c = camp.data[0] as { id: string; title: string; body: string | null; link: string | null; push_status: string };
  if (c.push_status !== "none") return json({ ok: true, push: c.push_status, already: true });

  const finish = async (push: string, extra: Record<string, unknown> = {}) => {
    const up = await sb.from("notification_campaigns").update({ push_status: push, push_message_id: null }).eq("id", c.id);
    if (up.error) return json({ error: "server_error" }, 500);
    return json({ ok: push === "sent" || push === "nobody", push, ...extra });
  };

  // quem recebeu a notificação desta campanha
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await sb.from("notifications").select("user_id").eq("campaign_id", c.id).order("user_id").range(from, from + 999);
    if (page.error) return json({ error: "server_error" }, 500);
    for (const r of page.data ?? []) ids.push((r as { user_id: string }).user_id);
    if (!page.data || page.data.length < 1000) break;
  }
  if (ids.length === 0) return finish("nobody", { devices: 0 });

  // os telemóveis registados dessas contas
  type Row = { id: string; endpoint: string; p256dh: string; auth: string };
  const subs: Row[] = [];
  for (let i = 0; i < ids.length; i += USERS_PER_QUERY) {
    const chunk = ids.slice(i, i + USERS_PER_QUERY);
    for (let from = 0; ; from += 1000) {
      const page = await sb.from("push_subscriptions").select("id,endpoint,p256dh,auth").in("user_id", chunk).order("id").range(from, from + 999);
      if (page.error) return json({ error: "server_error" }, 500);
      for (const r of page.data ?? []) subs.push(r as Row);
      if (!page.data || page.data.length < 1000) break;
    }
  }
  if (subs.length === 0) return finish("nobody", { devices: 0 });

  const keys = await vapidKeys(sb);
  if (!keys) return finish("failed", { devices: subs.length, detail: "chaves do push indisponíveis" });

  const text = c.body && c.body.trim() ? c.body : c.title;
  const message = {
    title: c.title.slice(0, 120),
    body: text.slice(0, 300),
    url: SITE_URL + "/" + (c.link ?? "Main.dc.html"),
    icon: SITE_URL + "/icons/icon-192.png",
    tag: "mova-" + c.id,
  };

  const okIds: string[] = [];
  const goneIds: string[] = [];
  let detail = "";
  let next = 0;
  const worker = async () => {
    while (next < subs.length) {
      const s = subs[next++];
      const r = await sendPush(s, message, keys, SITE_URL);
      if (r.ok) okIds.push(s.id);
      else if (r.gone) goneIds.push(s.id);
      else if (!detail) detail = ("HTTP " + r.status + " " + r.detail).trim().slice(0, 160);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, subs.length) }, worker));

  // limpeza: telemóveis que já não existem saem da lista; os que receberam ficam marcados
  for (let i = 0; i < goneIds.length; i += 200) await sb.from("push_subscriptions").delete().in("id", goneIds.slice(i, i + 200));
  for (let i = 0; i < okIds.length; i += 200) await sb.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).in("id", okIds.slice(i, i + 200));

  const stats = { devices: subs.length, delivered: okIds.length, removed: goneIds.length };
  if (okIds.length > 0) return finish("sent", stats);
  if (goneIds.length === subs.length) return finish("nobody", stats);
  return finish("failed", { ...stats, detail });
});
