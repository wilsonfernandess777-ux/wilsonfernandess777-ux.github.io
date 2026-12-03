// MOVA · notify-push
// Envia para o telemóvel (notificação push padrão «Web Push», sem serviços de terceiros) uma campanha que o administrador já criou no painel.
// As notificações dentro da app são criadas pela função admin_send_notification (base de dados); esta função só trata do push.
//
//   { "action": "key" }                        -> { ok, publicKey }          (qualquer pessoa: a chave PÚBLICA que o telemóvel precisa para se registar)
//   { "action": "status" }                     -> { ok, configured, devices } (administrador: quantos telemóveis estão registados)
//   { "action": "send", "campaign_id": "…" }   -> { ok, push, devices, delivered, removed }   push: sent | nobody | failed
//
// - «send» e «status» só podem ser chamados por um administrador autenticado (o token é verificado e o utilizador tem de existir em public.admins).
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
  if (!["key", "status", "send"].includes(action) || (action === "send" && !UUID.test(campaignId))) return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- a chave pública não é segredo: qualquer telemóvel a pode pedir para se registar
  if (action === "key") {
    const pub = await publicKey(sb);
    return pub ? json({ ok: true, publicKey: pub }) : json({ error: "server_error" }, 500);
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
