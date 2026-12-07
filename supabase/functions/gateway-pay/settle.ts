// MOVA · confirmação dos pagamentos perguntando à Kambatime (GET /v1/payments/{id}).
// Serve de segurança ao aviso (webhook): mesmo que o aviso não chegue, o pagamento fica aprovado em segundos (página aberta)
// ou em menos de um minuto (relógio do servidor). Só se confia no que a Kambatime responde para o id que NÓS guardámos.
import { kRequest } from "./kambatime.ts";

// deno-lint-ignore no-explicit-any
type Sb = any;
export type Group = { ref: string; expected: number };
export type Outcome = { ref: string; status: string | null; applied: number; note: string };

export function finalStatus(text: unknown): "paid" | "failed" | "expired" | "cancelled" | null {
  const t = String(text ?? "").trim().toLowerCase();
  if (["paid", "approved", "completed", "success", "succeeded", "confirmed", "settled"].includes(t)) return "paid";
  if (["failed", "declined", "rejected", "error", "refused"].includes(t)) return "failed";
  if (t === "expired") return "expired";
  if (["cancelled", "canceled"].includes(t)) return "cancelled";
  return null;
}

export async function settleFromKambatime(sb: Sb, key: string, groups: Group[], source: string): Promise<Outcome[]> {
  const out: Outcome[] = [];
  for (let i = 0; i < groups.length; i += 8) {
    const part = groups.slice(i, i + 8);
    const res = await Promise.all(part.map(async (g): Promise<Outcome> => {
      const r = await kRequest(fetch, key, "GET", "/v1/payments/" + encodeURIComponent(g.ref), undefined, 8000);
      if (r.network) return { ref: g.ref, status: null, applied: 0, note: "sem ligação" };
      if (r.status !== 200) return { ref: g.ref, status: null, applied: 0, note: "HTTP " + r.status };
      const d = (r.data && typeof r.data === "object" ? r.data : {}) as Record<string, unknown>;
      const src = (d.data && typeof d.data === "object" && !("status" in d) ? d.data : d) as Record<string, unknown>;
      const st = finalStatus(src.status);
      if (!st) return { ref: g.ref, status: String(src.status ?? "") || null, applied: 0, note: "ainda pendente" };
      if (st === "paid") {
        const amt = Number(src.amount);
        if (!(amt >= g.expected - 0.5)) {
          await sb.from("gateway_events").insert([{
            ok: false, provider_ref: g.ref, status: st, note: "Pago na Kambatime com valor diferente do pedido (" + String(src.amount) + " em vez de " + g.expected + "). Confirma à mão se estiver certo.",
            raw: JSON.stringify({ source, amount: src.amount ?? null, status: src.status ?? null }).slice(0, 500),
          }]);
          return { ref: g.ref, status: st, applied: 0, note: "valor diferente" };
        }
      }
      const s = await sb.rpc("gateway_settle", { p_ref: g.ref, p_status: st });
      const n = s.error ? 0 : Number(s.data) || 0;
      if (n > 0 || s.error) {
        await sb.from("gateway_events").insert([{
          ok: !s.error, provider_ref: g.ref, status: st,
          note: s.error ? "Erro ao atualizar: " + String(s.error.message ?? "").slice(0, 150) : "Pagamento " + st + " aplicado (" + n + ") pela verificação junto da Kambatime.",
          raw: JSON.stringify({ source, status: src.status ?? null, amount: src.amount ?? null }).slice(0, 500),
        }]);
      }
      return { ref: g.ref, status: st, applied: n, note: s.error ? "erro" : "ok" };
    }));
    out.push(...res);
  }
  return out;
}
