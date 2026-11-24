// MOVA · customer-signup
// Conta do cliente com NÚMERO DE TELEMÓVEL + palavra-passe (sem Gmail).
//
// Ações:
//   create  { phone, password, name? }  -> cria a conta e a ficha do cliente.
//   login   { phone, password }         -> verifica o número e a palavra-passe e devolve a sessão.
//
// - Sem confirmação por e-mail nem por SMS e sem recuperação de palavra-passe (como no admin).
// - O Supabase Auth exige um identificador interno por conta. Para contas novas usamos um endereço
//   interno e invisível derivado do número (nunca é mostrado nem recebe mensagens). As contas antigas,
//   criadas com Gmail, continuam a funcionar: o número é procurado em customers.phone e a palavra-passe
//   é verificada contra o identificador que essa conta já tem.
// - A chave de serviço (SUPABASE_SERVICE_ROLE_KEY) e a chave pública (SUPABASE_ANON_KEY) são injetadas
//   pelo próprio Supabase na função. Nunca estão no código, no GitHub nem no Netlify.
// - Se algo falhar a meio, a conta de autenticação nova é apagada: não ficam contas soltas.
// - Resposta igual para "número inexistente" e "palavra-passe errada": não revela que números existem.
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

// Identificador interno (não é um e-mail real; domínio reservado que nunca existe).
function internalId(phone: string): string {
  return phone.replace(/\D/g, "") + "@clientes.mova.invalid";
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
  const action = body.action;
  if (action !== "create" && action !== "login") return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return json({ error: "server_misconfigured" }, 500);
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const phone = normalizePhone(String(body.phone ?? ""));
  if (!phone) return json({ error: "invalid_phone" }, 400);
  const password = String(body.password ?? "");

  // ---------------------------------------------------------------- entrar
  if (action === "login") {
    const bad = () => json({ error: "invalid_credentials" }, 401);
    if (!password || password.length > 200) return bad();
    const found = await sb.from("customers").select("id").eq("phone", phone).limit(1);
    if (found.error) return json({ error: "server_error" }, 500);
    if (!found.data || found.data.length === 0) return bad();
    const u = await sb.auth.admin.getUserById(found.data[0].id);
    const authEmail = u.data?.user?.email;
    if (u.error || !authEmail) return bad();

    let r: Response;
    try {
      r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email: authEmail, password }),
      });
    } catch {
      return json({ error: "server_error" }, 502);
    }
    if (r.status === 429) return json({ error: "too_many" }, 429);
    const d = await r.json().catch(() => null);
    if (!r.ok || !d?.access_token || !d?.refresh_token) return bad();
    return json({
      ok: true,
      session: {
        access_token: d.access_token,
        refresh_token: d.refresh_token,
        expires_in: d.expires_in ?? 3600,
        user: { id: found.data[0].id, phone },
      },
    });
  }

  // ---------------------------------------------------------------- criar conta
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) return json({ error: "invalid_password" }, 400);
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ").slice(0, 80);

  const dupPhone = await sb.from("customers").select("id").eq("phone", phone).limit(1);
  if (dupPhone.error) return json({ error: "server_error" }, 500);
  if (dupPhone.data && dupPhone.data.length > 0) return json({ error: "phone_exists" }, 409);

  const created = await sb.auth.admin.createUser({
    email: internalId(phone),
    password,
    email_confirm: true,
    user_metadata: { phone, full_name: name || null },
  });
  if (created.error || !created.data?.user) {
    const msg = String(created.error?.message ?? "").toLowerCase();
    if (msg.includes("already") || msg.includes("registered")) return json({ error: "phone_exists" }, 409);
    return json({ error: "create_failed", detail: msg.slice(0, 160) }, 400);
  }
  const userId = created.data.user.id;

  const ins = await sb.from("customers").insert({ id: userId, phone, full_name: name || null });
  if (ins.error) {
    await sb.auth.admin.deleteUser(userId); // desfaz: não fica nenhuma conta solta
    if (ins.error.code === "23505") return json({ error: "phone_exists" }, 409);
    return json({ error: "server_error" }, 500);
  }

  return json({ ok: true });
});
