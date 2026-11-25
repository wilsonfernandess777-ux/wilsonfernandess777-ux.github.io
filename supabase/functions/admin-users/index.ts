// MOVA · admin-users
// Ações do administrador sobre contas de clientes que só a chave de serviço pode fazer.
//
//   block   { user_id }  -> bloqueia a conta (o cliente deixa de conseguir entrar)
//   unblock { user_id }  -> volta a permitir a entrada
//   delete  { user_id }  -> remove a conta e os dados pessoais dela (favoritos, notificações, ficha).
//                           Recusa se o cliente tem encomendas: o histórico de encomendas e pagamentos não se perde;
//                           nesse caso o administrador deve bloquear.
//
// - Só um administrador autenticado pode chamar: o token é verificado e o utilizador tem de existir em public.admins.
// - O alvo tem de ser um cliente (public.customers) e nunca um administrador.
// - A chave de serviço (SUPABASE_SERVICE_ROLE_KEY) é injetada pelo próprio Supabase. Nunca está no código público.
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
  const targetId = String(body.user_id ?? "");
  if (!["block", "unblock", "delete"].includes(action) || !UUID.test(targetId)) return json({ error: "bad_request" }, 400);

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

  // ---- o alvo tem de ser um cliente e nunca um administrador
  const isAdmin = await sb.from("admins").select("user_id").eq("user_id", targetId).limit(1);
  if (isAdmin.error) return json({ error: "server_error" }, 500);
  if (isAdmin.data && isAdmin.data.length > 0) return json({ error: "target_is_admin" }, 403);
  const cust = await sb.from("customers").select("id").eq("id", targetId).limit(1);
  if (cust.error) return json({ error: "server_error" }, 500);
  if (!cust.data || cust.data.length === 0) return json({ error: "not_customer" }, 404);

  if (action === "block" || action === "unblock") {
    const r = await sb.auth.admin.updateUserById(targetId, { ban_duration: action === "block" ? "876000h" : "none" });
    if (r.error) return json({ error: "server_error" }, 500);
    return json({ ok: true, blocked: action === "block" });
  }

  // delete
  const orders = await sb.from("orders").select("id", { count: "exact", head: true }).eq("customer_id", targetId);
  if (orders.error) return json({ error: "server_error" }, 500);
  if ((orders.count ?? 0) > 0) return json({ error: "has_orders", orders: orders.count }, 409);
  const del = await sb.auth.admin.deleteUser(targetId);
  if (del.error) return json({ error: "server_error" }, 500);
  return json({ ok: true, deleted: true });
});
