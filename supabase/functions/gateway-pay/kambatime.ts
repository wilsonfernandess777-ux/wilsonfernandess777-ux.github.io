// MOVA · cliente da API da Kambatime (GPO · Gateway de Pagamentos). Só funções simples, sem estado, para se poderem testar.
// Documentação: https://api.kambatime.com/openapi.yaml  (servidor https://api.kambatime.com/api, chave em «Authorization: Bearer …»)
//   POST /v1/mcx         pedido de pagamento Multicaixa Express (o cliente confirma com o PIN no telemóvel)
//   POST /v1/references  referência Multicaixa (entidade + referência)
//   GET  /v1/payments/{id}  estado de um pagamento (paid, pending, failed, expired, cancelled)
//   POST /v1/sandbox/payments/{uuid}/simulate   só com a chave de teste

export const API_BASE = "https://api.kambatime.com/api";
export const MIN_AMOUNT = 100; // Kz (GPO_MIN_AMOUNT)

/** Telemóvel angolano com 9 dígitos (923456789). Aceita +244, 00244 e espaços. */
export function normalizePhone(input: unknown): string | null {
  let d = String(input ?? "").replace(/\D/g, "");
  if (d.startsWith("00244")) d = d.slice(5);
  else if (d.startsWith("244") && d.length === 12) d = d.slice(3);
  return /^9\d{8}$/.test(d) ? d : null;
}

export function money(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

export function clip(s: unknown, max: number): string {
  return String(s ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max);
}

export type Charge = { id: string; status: string; entity: string | null; reference: string | null; dueAt: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(s: unknown): boolean {
  return typeof s === "string" && UUID.test(s);
}

/** PaymentResponse da Kambatime → o que guardamos. Devolve null se não trouxer um id. */
export function parseCharge(data: unknown): Charge | null {
  const d = (data && typeof data === "object" ? data : null) as Record<string, unknown> | null;
  const src = (d && d.data && typeof d.data === "object" && !("id" in d) ? d.data : d) as Record<string, unknown> | null;
  if (!src || typeof src.id !== "string" || !src.id) return null;
  const txt = (v: unknown) => (v == null || v === "" ? null : String(v).slice(0, 120));
  let due: string | null = null;
  if (typeof src.due_date === "string") {
    const t = Date.parse(src.due_date);
    if (!Number.isNaN(t)) due = new Date(t).toISOString();
  }
  return { id: src.id.slice(0, 120), status: typeof src.status === "string" ? src.status : "pending", entity: txt(src.entity), reference: txt(src.reference), dueAt: due };
}

/** Texto técnico (só para o administrador ver) a partir de uma resposta de erro. */
export function apiErrorText(status: number, data: unknown): string {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const parts: string[] = ["HTTP " + status];
  if (typeof d.message === "string") parts.push(d.message);
  if (typeof d.error === "string") parts.push(d.error);
  if (d.errors && typeof d.errors === "object") {
    for (const [k, v] of Object.entries(d.errors as Record<string, unknown>)) parts.push(k + ": " + (Array.isArray(v) ? v.join(", ") : String(v)));
  }
  return clip(parts.join(" · "), 300);
}

export type ApiResult = { status: number; data: unknown; network?: string };

/** Chamada à API com tempo limite. Nunca lança: devolve { network } se a ligação falhar. */
export async function kRequest(
  fetchFn: typeof fetch, key: string, method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 15000,
): Promise<ApiResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(API_BASE + path, {
      method,
      headers: { Authorization: "Bearer " + key, Accept: "application/json", "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      signal: ctl.signal,
    });
    let data: unknown = null;
    try {
      data = await res.json();
    } catch { /* resposta sem JSON */ }
    return { status: res.status, data };
  } catch (e) {
    return { status: 0, data: null, network: (e as Error)?.name === "AbortError" ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}
