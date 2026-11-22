// MOVA · customer-signup
// Cria a conta de um cliente: Gmail + número de telemóvel + palavra-passe.
//
// - Sem confirmação por e-mail nem por SMS e sem recuperação de palavra-passe (como no admin).
// - Só aceita endereços @gmail.com. O número fica guardado em customers.phone (único) e não é usado para entrar.
// - A chave de serviço (SUPABASE_SERVICE_ROLE_KEY) é injetada pelo próprio Supabase na função.
//   Nunca está no código, no GitHub nem no Netlify.
// - Se algo falhar a meio, a conta de autenticação é apagada: não ficam contas soltas.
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
  if (body.action !== "create") return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- validação
  const email = String(body.email ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@gmail\.com$/.test(email)) return json({ error: "invalid_email" }, 400);
  const phone = normalizePhone(String(body.phone ?? ""));
  if (!phone) return json({ error: "invalid_phone" }, 400);
  const password = String(body.password ?? "");
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) return json({ error: "invalid_password" }, 400);

  // ---- número já registado?
  const dupPhone = await sb.from("customers").select("id").eq("phone", phone).limit(1);
  if (dupPhone.error) return json({ error: "server_error" }, 500);
  if (dupPhone.data && dupPhone.data.length > 0) return json({ error: "phone_exists" }, 409);

  // ---- cria a conta já confirmada (sem e-mail de confirmação)
  const created = await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { phone } });
  if (created.error || !created.data?.user) {
    const msg = String(created.error?.message ?? "").toLowerCase();
    if (msg.includes("already") || msg.includes("registered")) return json({ error: "email_exists" }, 409);
    return json({ error: "create_failed" }, 400);
  }
  const userId = created.data.user.id;

  // ---- ficha do cliente (o Gmail e o número são únicos na base de dados)
  const ins = await sb.from("customers").insert({ id: userId, email, phone });
  if (ins.error) {
    await sb.auth.admin.deleteUser(userId); // desfaz: não fica nenhuma conta solta
    if (ins.error.code === "23505") {
      const m = String(ins.error.message ?? "");
      return json({ error: m.includes("email") ? "email_exists" : "phone_exists" }, 409);
    }
    return json({ error: "server_error" }, 500);
  }

  return json({ ok: true });
});
