// MOVA · gateway-pay
// Pagamentos automáticos pela Kambatime (GPO). A chave da API vive no Vault (KAMBATIME_API_KEY) e só esta função a lê.
//
//   { "action": "start", "checkout_id": "…", "phone": "923456789"? }  -> cliente (sessão dele)
//        cria a cobrança da compra (Express: pedido no telemóvel; Referência: entidade + referência) e guarda-a nos pagamentos.
//        Resposta: { ok, state: "pending"|"paid", type: "mcx"|"reference", entity, reference, due_at, amount, phone }
//   { "action": "check", "checkout_id": "…" }                        -> cliente: pergunta à Kambatime se a compra já foi paga e aprova-a (não depende do aviso)
//   { "action": "test" }                                              -> administrador: confirma que a chave é aceite (não cria nenhum pagamento)
//   { "action": "simulate", "payment_ref": "<uuid>", "status": "paid"|"failed"|"expired"|"cancelled" } -> administrador, só com chave de teste
//
// - O valor é sempre o que está na base de dados (o cliente nunca o envia). O cliente só pode cobrar compras dele.
// - Repetir «start» não cria cobranças a mais: a referência volta igual; o pedido Express só se reenvia passados 2 minutos.
// - A aprovação chega por três vias: o aviso da Kambatime (gateway-webhook), a ação «check» (página aberta) e o relógio (gateway-sync).
import { createClient } from "npm:@supabase/supabase-js@2";
import { apiErrorText, clip, isUuid, kRequest, MIN_AMOUNT, money, normalizePhone, parseCharge } from "./kambatime.ts";
import { settleFromKambatime } from "./settle.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
// deno-lint-ignore no-explicit-any
type Sb = any;

// A plataforma já verificou a assinatura e a validade do token (verify_jwt = true); aqui só lemos quem é.
// Poupa uma ida ao serviço de autenticação em cada pedido.
function jwtSub(token: string): string {
  try {
    const part = token.split(".")[1] ?? "";
    const pl = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    if (pl.role !== "authenticated" || !isUuid(String(pl.sub ?? ""))) return "";
    if (typeof pl.exp === "number" && pl.exp * 1000 < Date.now()) return "";
    return String(pl.sub);
  } catch {
    return "";
  }
}

const GENERIC = "Não foi possível criar o pagamento agora. Tenta de novo daqui a instantes ou escolhe outro método.";
const RESEND_AFTER_MS = 120_000;

type Row = {
  id: string; order_id: string; amount: number; status: string; provider: string | null; provider_kind: string | null; provider_ref: string | null;
  provider_status: string | null; gw_entity: string | null; gw_reference: string | null; gw_due_at: string | null; gw_phone: string | null;
  gw_attempts: number; gw_started_at: string | null;
  orders: { code: string; customer_id: string; contact_name: string | null; contact_phone: string | null } | { code: string; customer_id: string; contact_name: string | null; contact_phone: string | null }[] | null;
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
  if (!["start", "check", "test", "simulate"].includes(action)) return json({ error: "bad_request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb: Sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- quem chama
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "unauthorized" }, 401);
  const t0 = Date.now();
  const isCustomer = action === "start" || action === "check";
  let uid = isCustomer ? jwtSub(token) : "";
  if (!uid) {
    const who = await sb.auth.getUser(token);
    if (who.error || !who.data?.user) return json({ error: "unauthorized" }, 401);
    uid = who.data.user.id;
  }
  // a chave e a leitura da compra pedem-se ao mesmo tempo (menos uma espera)
  const keyP = sb.rpc("get_vault_secret", { p_name: "KAMBATIME_API_KEY" });
  const ckEarly = String(body.checkout_id ?? "");
  const qP = isCustomer && isUuid(ckEarly)
    ? sb.from("payments")
      .select("id,order_id,amount,status,provider,provider_kind,provider_ref,provider_status,gw_entity,gw_reference,gw_due_at,gw_phone,gw_attempts,gw_started_at,orders!inner(code,customer_id,contact_name,contact_phone)")
      .eq("checkout_id", ckEarly).eq("orders.customer_id", uid)
    : null;
  if (!isCustomer) {
    const adm = await sb.from("admins").select("user_id").eq("user_id", uid).limit(1);
    if (adm.error) return json({ error: "server_error" }, 500);
    if (!adm.data || adm.data.length === 0) return json({ error: "forbidden" }, 403);
  }

  // ---- chave
  const kv = await keyP;
  const apiKey = typeof kv.data === "string" ? kv.data : "";
  if (!apiKey) {
    return isCustomer
      ? json({ ok: false, error: "not_configured", message: "O pagamento automático não está disponível agora. Escolhe outro método ou fala com a MOVA." })
      : json({ ok: false, error: "not_configured", message: "Ainda não guardaste a chave da Kambatime." });
  }
  const settings = async () => {
    const s = await sb.from("gateway_settings").select("mode").eq("id", true).limit(1);
    return (s.data && s.data[0]) as { mode: "test" | "live" } | undefined;
  };
  const noteError = (msg: string | null, tested = false) =>
    sb.from("gateway_settings").update({ last_error: msg, ...(tested ? { tested_at: new Date().toISOString() } : {}), updated_at: new Date().toISOString() }).eq("id", true);

  // ---- teste da chave: sem corpo válido a API responde 422 se a chave é aceite e 401 se não é; nada é criado
  if (action === "test") {
    const r = await kRequest(fetch, apiKey, "POST", "/v1/references", {});
    if (r.network) {
      await noteError("Sem ligação à Kambatime (" + r.network + ").");
      return json({ ok: false, error: "network", message: "Não foi possível falar com a Kambatime agora. Tenta de novo daqui a instantes." });
    }
    if (r.status === 401 || r.status === 403) {
      await sb.from("gateway_settings").update({ tested_at: null, last_error: "Chave recusada (" + apiErrorText(r.status, r.data) + ")", updated_at: new Date().toISOString() }).eq("id", true);
      await sb.from("payment_methods").update({ is_active: false }).in("kind", ["gateway_mcx", "gateway_reference"]).eq("is_active", true);
      return json({ ok: false, error: "key_rejected", message: "A Kambatime não aceitou esta chave. Confirma que copiaste a chave inteira (e que é a de teste ou a real, conforme o modo escolhido)." });
    }
    if (r.status === 422 || r.status === 400 || r.status === 200 || r.status === 201) {
      await noteError(null, true);
      return json({ ok: true, message: "A Kambatime aceitou a chave." });
    }
    await noteError("Resposta inesperada: " + apiErrorText(r.status, r.data));
    return json({ ok: false, error: "unexpected", message: "A Kambatime respondeu com um erro inesperado (" + r.status + "). Tenta de novo; se continuar, fala com a Kambatime." });
  }

  // ---- simulação (só chave de teste)
  if (action === "simulate") {
    const ref = String(body.payment_ref ?? "");
    const st = String(body.status ?? "");
    if (!isUuid(ref) || !["paid", "failed", "expired", "cancelled"].includes(st)) return json({ error: "bad_request" }, 400);
    const cfg = await settings();
    if (!cfg || cfg.mode !== "test") return json({ ok: false, error: "live_mode", message: "A simulação só funciona com a chave de teste. Com a chave real, o pagamento tem de ser feito de verdade." });
    const r = await kRequest(fetch, apiKey, "POST", "/v1/sandbox/payments/" + ref + "/simulate", { status: st });
    if (r.network) return json({ ok: false, error: "network", message: "Não foi possível falar com a Kambatime agora." });
    if (r.status >= 200 && r.status < 300) return json({ ok: true, message: "Simulação enviada. O aviso da Kambatime deve chegar dentro de instantes." });
    if (r.status === 403) return json({ ok: false, error: "live_mode", message: "A Kambatime recusou a simulação: esta chave é a real, não a de teste." });
    if (r.status === 404) return json({ ok: false, error: "not_found", message: "A Kambatime não conhece este pagamento (foi criado com outra chave?)." });
    return json({ ok: false, error: "unexpected", message: "A Kambatime respondeu com um erro (" + apiErrorText(r.status, r.data) + ")." });
  }

  // ---- start / check: uma compra do cliente
  const ck = String(body.checkout_id ?? "");
  if (!isUuid(ck)) return json({ error: "bad_request" }, 400);
  if (!qP) return json({ error: "bad_request" }, 400);
  const q = await qP;
  if (q.error) return json({ error: "server_error" }, 500);
  const rows = (q.data ?? []) as Row[];
  if (rows.length === 0) return json({ ok: false, error: "not_found", message: "Não encontrámos esta compra na tua conta." }, 404);

  // ---- check: a Kambatime diz se já foi paga (assim a aprovação não depende do aviso)
  if (action === "check") {
    const pend = rows.filter((r) => r.provider === "kambatime" && r.status !== "confirmed" && r.provider_ref);
    if (rows.every((r) => r.status === "confirmed")) return json({ ok: true, state: "paid" });
    const byRef = new Map<string, number>();
    for (const r of pend) byRef.set(String(r.provider_ref), (byRef.get(String(r.provider_ref)) ?? 0) + Number(r.amount || 0));
    if (byRef.size > 0) await settleFromKambatime(sb, apiKey, [...byRef].map(([ref, expected]) => ({ ref, expected: money(expected) })), "cliente");
    const again = await sb.from("payments").select("status,provider_status").eq("checkout_id", ck);
    const all = (again.data ?? []) as { status: string; provider_status: string | null }[];
    if (all.length > 0 && all.every((x) => x.status === "confirmed")) return json({ ok: true, state: "paid" });
    const bad = all.find((x) => x.status !== "confirmed" && ["failed", "expired", "cancelled"].includes(String(x.provider_status)));
    return json({ ok: true, state: bad ? bad.provider_status : "pending" });
  }
  if (rows.some((r) => r.provider !== "kambatime")) return json({ ok: false, error: "not_gateway", message: "Esta compra não usa o pagamento automático." }, 400);
  const open = rows.filter((r) => r.status !== "confirmed");
  if (open.length === 0) return json({ ok: true, state: "paid" });

  const first = open[0];
  const kind = first.provider_kind === "reference" ? "reference" : "mcx";
  const total = money(open.reduce((s, r) => s + Number(r.amount || 0), 0));
  if (total < MIN_AMOUNT) return json({ ok: false, error: "too_small", message: "O pagamento automático só funciona a partir de " + MIN_AMOUNT + " Kz. Escolhe outro método." });
  const ord = (r: Row) => (Array.isArray(r.orders) ? r.orders[0] : r.orders);
  const codes = open.map((r) => ord(r)?.code).filter(Boolean).join(", ");

  const stored = (state = "pending") => ({
    ok: true, state, type: kind, amount: total, phone: first.gw_phone, entity: first.gw_entity, reference: first.gw_reference, due_at: first.gw_due_at,
  });
  // a mesma cobrança continua válida: não se cria outra
  if (first.provider_ref && (first.provider_status === null || first.provider_status === "pending")) {
    if (kind === "reference" && first.gw_reference && (!first.gw_due_at || Date.parse(first.gw_due_at) > Date.now())) return json(stored());
    if (kind === "mcx" && first.gw_started_at && Date.now() - Date.parse(first.gw_started_at) < RESEND_AFTER_MS) return json(stored());
  }

  // telemóvel (9 dígitos): o que o cliente escreveu, o da cobrança anterior ou o do contacto da encomenda
  const phone = normalizePhone(body.phone) ?? normalizePhone(first.gw_phone) ?? normalizePhone(ord(first)?.contact_phone);
  if (!phone) return json({ ok: false, error: "phone", message: "Escreve o teu número de telemóvel com 9 dígitos (ex.: 923 456 789)." });

  // reserva de 15 s: dois pedidos ao mesmo tempo não criam duas cobranças
  const claim = await sb.from("payments").update({ gw_started_at: new Date().toISOString() })
    .eq("checkout_id", ck).neq("status", "confirmed")
    .or("gw_started_at.is.null,gw_started_at.lt." + new Date(Date.now() - 15_000).toISOString()).select("id");
  if (claim.error) return json({ error: "server_error" }, 500);
  if (!claim.data || claim.data.length === 0) return json(stored());

  const attempt = Math.max(0, ...open.map((r) => Number(r.gw_attempts) || 0)) + 1;
  const payload = {
    amount: total,
    customer: { phone, name: clip(ord(first)?.contact_name, 100) || "Cliente MOVA" },
    description: clip("MOVA · " + codes, 120),
    reference: "MOVA-" + ck.slice(0, 8) + "-" + attempt,
  };
  const t1 = Date.now();
  const r = await kRequest(fetch, apiKey, "POST", kind === "mcx" ? "/v1/mcx" : "/v1/references", payload);
  const t2 = Date.now();
  const charge = r.status >= 200 && r.status < 300 ? parseCharge(r.data) : null;
  if (!charge) {
    await sb.from("payments").update({ gw_started_at: null }).eq("checkout_id", ck).neq("status", "confirmed");
    const why = r.network ? "Sem ligação à Kambatime (" + r.network + ")." : apiErrorText(r.status, r.data);
    await noteError("Falha ao criar cobrança " + kind + ": " + why);
    if (r.status === 401 || r.status === 403) {
      await sb.from("payment_methods").update({ is_active: false }).in("kind", ["gateway_mcx", "gateway_reference"]).eq("is_active", true);
      return json({ ok: false, error: "gateway", message: "O pagamento automático ficou indisponível. Escolhe outro método ou fala com a MOVA." });
    }
    return json({ ok: false, error: "gateway", message: GENERIC });
  }

  const [upd] = await Promise.all([
    sb.from("payments").update({
      provider_ref: charge.id, provider_status: charge.status || "pending", gw_entity: charge.entity, gw_reference: charge.reference,
      gw_due_at: charge.dueAt, gw_phone: phone, gw_attempts: attempt, gw_started_at: new Date().toISOString(),
    }).eq("checkout_id", ck).neq("status", "confirmed").select("id"),
    noteError(null),
  ]);
  if (upd.error) return json({ error: "server_error" }, 500);
  const ms = { before: t1 - t0, kambatime: t2 - t1, after: Date.now() - t2 };
  console.log("gateway-pay start " + kind + " " + JSON.stringify(ms));
  return json({ ok: true, state: "pending", type: kind, amount: total, phone, entity: charge.entity, reference: charge.reference, due_at: charge.dueAt, ms });
});
