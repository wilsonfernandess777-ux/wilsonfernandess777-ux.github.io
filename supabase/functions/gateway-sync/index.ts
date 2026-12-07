// MOVA · gateway-sync
// Relógio: de minuto a minuto, pergunta à Kambatime pelos pagamentos que ainda estão por pagar e aprova os que já foram pagos.
// É a rede de segurança do aviso (gateway-webhook): funciona mesmo que o cliente feche a página e mesmo que o aviso não chegue.
// Chamada pelo servidor (pg_cron → private.gateway_sync_tick) com o mesmo código secreto do aviso (?k=…). Não tem sessão de utilizador.
import { createClient } from "npm:@supabase/supabase-js@2";
import { settleFromKambatime } from "./settle.ts";

const H = { "Content-Type": "application/json", "Cache-Control": "no-store" };
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: H });
}
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET" || req.method === "HEAD") return json({ ok: true, service: "mova-gateway-sync" });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  // deno-lint-ignore no-explicit-any
  const sb: any = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const given = new URL(req.url).searchParams.get("k") ?? "";
  const tk = await sb.rpc("get_vault_secret", { p_name: "KAMBATIME_WEBHOOK_TOKEN" });
  if (given.length < 16 || tk.error || typeof tk.data !== "string" || !same(given, tk.data)) return json({ error: "unauthorized" }, 401);

  const kv = await sb.rpc("get_vault_secret", { p_name: "KAMBATIME_API_KEY" });
  const key = typeof kv.data === "string" ? kv.data : "";
  if (!key) return json({ ok: true, skipped: "no_key" });

  const q = await sb.from("payments").select("provider_ref,amount")
    .eq("provider", "kambatime").neq("status", "confirmed").not("provider_ref", "is", null)
    .not("provider_status", "in", "(failed,expired,cancelled,paid)")
    .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
    .order("created_at", { ascending: false }).limit(60);
  if (q.error) return json({ error: "server_error" }, 500);
  const byRef = new Map<string, number>();
  for (const r of (q.data ?? []) as { provider_ref: string; amount: number }[]) byRef.set(r.provider_ref, (byRef.get(r.provider_ref) ?? 0) + Number(r.amount || 0));
  const res = await settleFromKambatime(sb, key, [...byRef].map(([ref, expected]) => ({ ref, expected: Math.round(expected * 100) / 100 })), "relogio");
  return json({ ok: true, checked: byRef.size, applied: res.filter((x) => x.applied > 0).length });
});
