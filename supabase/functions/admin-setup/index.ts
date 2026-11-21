// MOVA · admin-setup
// Cria a conta de administrador UMA única vez (primeiro acesso). Depois disso fica fechada para sempre.
//
// - Sem confirmação por e-mail nem por SMS e sem recuperação de palavra-passe (decisão do dono da MOVA).
// - Só aceita endereços @gmail.com. O telemóvel fica guardado apenas como dado (admins.phone).
// - A chave de serviço (SUPABASE_SERVICE_ROLE_KEY) é injetada pelo próprio Supabase na função.
//   Nunca está no código, no GitHub nem no Netlify.
// - A regra "só uma vez" é aplicada na base de dados (funções setup_is_open / claim_first_admin,
//   com bloqueio contra pedidos simultâneos e um trinco que sobrevive mesmo se o admin for apagado).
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

function normalizePhone(raw: string): string | null {
  let n = raw.replace(/[\s().-]/g, "");
  if (/^00\d+$/.test(n)) n = "+" + n.slice(2);
  if (/^9\d{8}$/.test(n)) n = "+244" + n; // número angolano sem indicativo
  else if (/^244\d{9}$/.test(n)) n = "+" + n;
  return /^\+?\d{9,15}$/.test(n) ? n : null;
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

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body.action === "status") {
    const { data, error } = await sb.rpc("setup_is_open");
    if (error) return json({ error: "server_error" }, 500);
    return json({ open: data === true });
  }

  if (body.action !== "create") return json({ error: "bad_request" }, 400);

  // ---- validação
  const email = String(body.email ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@gmail\.com$/.test(email)) return json({ error: "invalid_email" }, 400);
  const phone = normalizePhone(String(body.phone ?? ""));
  if (!phone) return json({ error: "invalid_phone" }, 400);
  const password = String(body.password ?? "");
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) return json({ error: "invalid_password" }, 400);

  // ---- a porta ainda está aberta?
  const open = await sb.rpc("setup_is_open");
  if (open.error) return json({ error: "server_error" }, 500);
  if (open.data !== true) return json({ error: "setup_closed" }, 409);

  // ---- cria a conta já confirmada (sem e-mail de confirmação)
  const created = await sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data?.user) {
    const msg = String(created.error?.message ?? "").toLowerCase();
    if (msg.includes("already") || msg.includes("registered")) return json({ error: "email_exists" }, 409);
    return json({ error: "create_failed" }, 400);
  }
  const userId = created.data.user.id;

  // ---- reivindica o lugar de administrador (atómico: só um pedido consegue)
  const claim = await sb.rpc("claim_first_admin", { p_user_id: userId, p_phone: phone });
  if (claim.error || claim.data !== true) {
    await sb.auth.admin.deleteUser(userId); // desfaz: não fica nenhuma conta solta
    return json({ error: claim.error ? "server_error" : "setup_closed" }, claim.error ? 500 : 409);
  }

  return json({ ok: true });
});
