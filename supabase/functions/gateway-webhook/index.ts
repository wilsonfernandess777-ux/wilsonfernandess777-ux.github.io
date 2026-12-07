// MOVA · gateway-webhook
// Recebe os avisos da Kambatime («este pagamento foi pago / falhou / expirou / foi cancelado») e aprova o pagamento na MOVA.
//
// Endereço a pôr na Kambatime (o painel mostra-o pronto a copiar, em Configurações > Pagamentos online):
//     https://<projeto>.supabase.co/functions/v1/gateway-webhook?k=<código secreto>
//
// - A especificação da Kambatime NÃO descreve o corpo dos avisos nem a assinatura. Por isso:
//     · quem chama é identificado pelo código secreto no endereço (KAMBATIME_WEBHOOK_TOKEN, no Vault);
//     · se houver um segredo de assinatura guardado e o aviso trouxer um cabeçalho «…signature…», confere-se (HMAC-SHA256);
//     · o corpo é lido de forma tolerante (vários formatos) e cada aviso fica em public.gateway_events, para se ver o formato real.
// - Só se mexe em pagamentos que a MOVA criou (o id tem de existir em payments.provider_ref). Avisos repetidos são ignorados.
import { createClient } from "npm:@supabase/supabase-js@2";
import { candidateRefs, extractStatus, findSignature, safeEqual, signatureMatches } from "./parse.ts";

const H = { "Content-Type": "application/json", "Cache-Control": "no-store" };
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: H });
}
// deno-lint-ignore no-explicit-any
type Sb = any;

Deno.serve(async (req: Request) => {
  if (req.method === "GET" || req.method === "HEAD") return json({ ok: true, service: "mova-gateway-webhook" });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const sb: Sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const given = new URL(req.url).searchParams.get("k") ?? "";
  const tk = await sb.rpc("get_vault_secret", { p_name: "KAMBATIME_WEBHOOK_TOKEN" });
  if (given.length < 16 || tk.error || typeof tk.data !== "string" || !safeEqual(given, tk.data)) return json({ error: "unauthorized" }, 401);

  const raw = (await req.text()).slice(0, 65536);
  const log = (ok: boolean, note: string, ref: string | null = null, status: string | null = null) =>
    sb.from("gateway_events").insert([{ ok, provider_ref: ref, status, note, raw: raw.slice(0, 4000) }]);
  // limpeza: guardamos 60 dias
  sb.from("gateway_events").delete().lt("received_at", new Date(Date.now() - 60 * 86_400_000).toISOString()).then(() => {});

  // assinatura (se existir segredo guardado e o aviso trouxer o cabeçalho)
  const sg = findSignature(req.headers);
  if (sg) {
    const sec = await sb.rpc("get_vault_secret", { p_name: "KAMBATIME_WEBHOOK_SECRET" });
    if (typeof sec.data === "string" && sec.data && !(await signatureMatches(raw, sec.data, sg))) {
      await log(false, "Assinatura não confere com o segredo guardado.");
      return json({ error: "bad_signature" }, 401);
    }
  }

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    await log(false, "Corpo sem JSON válido.");
    return json({ error: "bad_request" }, 400);
  }
  const status = extractStatus(parsed);
  const cands = candidateRefs(parsed);
  if (!status) {
    await log(true, "Aviso sem estado final (ignorado).", cands[0] ?? null);
    return json({ ok: true, ignored: "no_status" });
  }
  if (cands.length === 0) {
    await log(false, "Aviso sem identificador do pagamento.", null, status);
    return json({ ok: true, ignored: "no_id" });
  }
  const known = await sb.from("payments").select("provider_ref").in("provider_ref", cands).limit(1);
  const ref: string | undefined = known.data && known.data[0] ? known.data[0].provider_ref : undefined;
  if (!ref) {
    await log(false, "Nenhum pagamento da MOVA com este identificador.", cands[0], status);
    return json({ ok: true, ignored: "unknown_payment" });
  }
  const r = await sb.rpc("gateway_settle", { p_ref: ref, p_status: status });
  if (r.error) {
    await log(false, "Erro ao atualizar: " + String(r.error.message ?? "").slice(0, 150), ref, status);
    return json({ error: "server_error" }, 500); // a Kambatime pode tentar de novo
  }
  await log(true, r.data > 0 ? "Pagamento " + status + " aplicado (" + r.data + ")." : "Já estava aplicado.", ref, status);
  return json({ ok: true, updated: r.data });
});
