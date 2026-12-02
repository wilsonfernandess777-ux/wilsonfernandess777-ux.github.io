// MOVA · notify-push
// Envia para o telemóvel (notificação push, via OneSignal) uma campanha que o administrador já criou no painel.
// As notificações dentro da app são criadas pela função admin_send_notification (base de dados); esta função só trata do push.
//
//   { "action": "status" }                     -> { ok, configured }   (a chave do OneSignal está ligada?)
//   { "action": "send", "campaign_id": "…" }   -> { ok, push }         push: sent | nobody | not_configured | failed
//
// - Só um administrador autenticado pode chamar (o token é verificado e o utilizador tem de existir em public.admins).
// - A chave do OneSignal nunca está neste código nem no site. Lê-se de ONESIGNAL_API_KEY (Edge Functions > Secrets) ou,
//   se não existir, do Vault do Supabase (segredo ONESIGNAL_REST_API_KEY) através de public.get_vault_secret (só service_role).
//   Sem chave, as notificações continuam a chegar dentro da app e o push fica "por ligar".
// - O telemóvel de cada cliente é identificado pelo id da conta (external_id), que a app define quando o cliente ativa o push.
import { createClient } from "npm:@supabase/supabase-js@2";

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
// Identificador PÚBLICO da app no OneSignal (não é segredo; também está no site).
const ONESIGNAL_APP_ID = Deno.env.get("ONESIGNAL_APP_ID") ?? "2b7bb45e-f5f6-4f62-a7c0-897cd90d036d";
// Endereço público do site (GitHub Pages). Quando o domínio www.lojasmova.com estiver ligado, define o segredo SITE_URL.
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://wilsonfernandess777-ux.github.io").replace(/\/+$/, "");
const CHUNK = 2000;

export function pushPayload(campaign: { title: string; body: string | null; link: string | null }, ids: string[]) {
  const title = campaign.title;
  const body = campaign.body && campaign.body.trim() ? campaign.body : campaign.title;
  return {
    app_id: ONESIGNAL_APP_ID,
    target_channel: "push",
    include_aliases: { external_id: ids },
    headings: { en: title, pt: title },
    contents: { en: body, pt: body },
    url: SITE_URL + "/" + (campaign.link ?? "Main.dc.html"),
    chrome_web_icon: SITE_URL + "/icons/icon-192.png",
  };
}

// Interpreta a resposta do OneSignal.
export function readResult(status: number, data: Record<string, unknown> | null): { ok: boolean; id: string; nobody: boolean; detail: string } {
  const id = data && typeof data.id === "string" ? data.id : "";
  const errs = data && Array.isArray(data.errors) ? data.errors.map((e) => (typeof e === "string" ? e : JSON.stringify(e))) : [];
  const detail = errs.join(" ").slice(0, 200);
  if (status >= 200 && status < 300 && id) return { ok: true, id, nobody: false, detail: "" };
  const nobody = status >= 200 && status < 300 && /not subscribed|no subscribed|no users|invalid_aliases|external_id/i.test(detail || "all included players are not subscribed");
  return { ok: false, id: "", nobody, detail };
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
  if (!["status", "send"].includes(action) || (action === "send" && !UUID.test(campaignId))) return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- quem chama tem de ser administrador
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "unauthorized" }, 401);
  const who = await sb.auth.getUser(token);
  if (who.error || !who.data?.user) return json({ error: "unauthorized" }, 401);
  const adm = await sb.from("admins").select("user_id").eq("user_id", who.data.user.id).limit(1);
  if (adm.error) return json({ error: "server_error" }, 500);
  if (!adm.data || adm.data.length === 0) return json({ error: "forbidden" }, 403);

  // chave do OneSignal: segredo da função ou, se não existir, o Vault do Supabase
  let apiKey = (Deno.env.get("ONESIGNAL_API_KEY") ?? "").trim();
  if (!apiKey) {
    const v = await sb.rpc("get_vault_secret", { p_name: "ONESIGNAL_REST_API_KEY" });
    if (!v.error && typeof v.data === "string") apiKey = v.data.trim();
  }
  if (action === "status") return json({ ok: true, configured: apiKey.length > 0 });

  // ---- send
  const camp = await sb.from("notification_campaigns").select("id,title,body,link,push_status").eq("id", campaignId).limit(1);
  if (camp.error) return json({ error: "server_error" }, 500);
  if (!camp.data || camp.data.length === 0) return json({ error: "not_found" }, 404);
  const c = camp.data[0] as { id: string; title: string; body: string | null; link: string | null; push_status: string };
  if (c.push_status !== "none") return json({ ok: true, push: c.push_status, already: true });

  const finish = async (push: string, messageId: string | null, extra: Record<string, unknown> = {}) => {
    const up = await sb.from("notification_campaigns").update({ push_status: push, push_message_id: messageId }).eq("id", c.id);
    if (up.error) return json({ error: "server_error" }, 500);
    return json({ ok: push === "sent" || push === "nobody" || push === "not_configured", push, ...extra });
  };

  if (!apiKey) return finish("not_configured", null);

  // quem recebeu a notificação desta campanha
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await sb.from("notifications").select("user_id").eq("campaign_id", c.id).order("user_id").range(from, from + 999);
    if (page.error) return json({ error: "server_error" }, 500);
    for (const r of page.data ?? []) ids.push((r as { user_id: string }).user_id);
    if (!page.data || page.data.length < 1000) break;
  }
  if (ids.length === 0) return finish("nobody", null);

  let messageId = "";
  let nobody = true;
  let detail = "";
  for (let i = 0; i < ids.length; i += CHUNK) {
    try {
      const res = await fetch("https://api.onesignal.com/notifications?c=push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Key " + apiKey },
        body: JSON.stringify(pushPayload(c, ids.slice(i, i + CHUNK))),
        signal: AbortSignal.timeout(20000),
      });
      let data: Record<string, unknown> | null = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      const r = readResult(res.status, data);
      if (r.ok) {
        messageId = messageId || r.id;
        nobody = false;
      } else if (!r.nobody) {
        nobody = false;
        detail = r.detail || "HTTP " + res.status;
      }
    } catch {
      nobody = false;
      detail = "sem ligação ao OneSignal";
    }
  }
  if (messageId) return finish("sent", messageId);
  if (nobody) return finish("nobody", null);
  return finish("failed", null, { detail });
});
