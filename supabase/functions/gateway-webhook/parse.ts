// MOVA · leitura tolerante dos avisos (webhook) da Kambatime.
// A especificação (openapi.yaml) não descreve o corpo dos avisos nem a assinatura, por isso lemos vários formatos
// possíveis e guardamos tudo em public.gateway_events para se confirmar o formato real no modo de teste.

export type Status = "paid" | "failed" | "expired" | "cancelled";

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Identificadores possíveis do pagamento, do mais provável para o menos provável (o servidor usa o primeiro que existir na base). */
export function candidateRefs(body: unknown): string[] {
  const root = obj(body);
  if (!root) return [];
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === "string" && v.length >= 8 && v.length <= 120 && !out.includes(v)) out.push(v);
  };
  const scopes: Array<Record<string, unknown> | null> = [];
  const data = obj(root.data), payment = obj(root.payment), object = obj(root.object);
  scopes.push(obj(data?.payment), data, payment, obj(object?.payment), object, root);
  for (const s of scopes) {
    if (!s) continue;
    add(s.payment_id); add(s.payment_uuid); add(s.uuid); add(s.transaction_id); add(s.id);
  }
  return out;
}

/** «paid», «payment.paid», «PAID», «success»… → paid; «failed», «declined»… → failed; «expired»; «cancelled»/«canceled». */
export function mapStatus(text: unknown): Status | null {
  const t = String(text ?? "").toLowerCase();
  if (!t) return null;
  if (/(^|[^a-z])(unpaid|not_paid)([^a-z]|$)/.test(t)) return null;
  if (/expire/.test(t)) return "expired";
  if (/cancel/.test(t)) return "cancelled";
  if (/fail|declin|reject|refus|denied|error/.test(t)) return "failed";
  if (/(^|[^a-z])(paid|success|succeeded|completed|approved|settled|confirmed)([^a-z]|$)/.test(t) || /paid/.test(t)) return "paid";
  return null;
}

/** Estado do aviso: primeiro os campos de estado, depois o nome do evento. */
export function extractStatus(body: unknown): Status | null {
  const root = obj(body);
  if (!root) return null;
  const data = obj(root.data), payment = obj(root.payment);
  const scopes = [obj(data?.payment), data, payment, root];
  for (const s of scopes) {
    if (!s) continue;
    for (const k of ["status", "state", "payment_status"]) {
      const m = mapStatus(s[k]);
      if (m) return m;
    }
  }
  for (const k of ["event", "type", "event_type", "name"]) {
    const m = mapStatus(root[k]);
    if (m) return m;
  }
  return null;
}

/** Procura um cabeçalho de assinatura (o nome não está documentado). */
export function findSignature(headers: Headers): string | null {
  for (const [k, v] of headers.entries()) {
    if (/signature/i.test(k) && v) return v.trim();
  }
  return null;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function toB64(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}

export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

/** HMAC-SHA256 do corpo, em hexadecimal ou base64, com ou sem o prefixo «sha256=». */
export async function signatureMatches(rawBody: string, secret: string, given: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const g = given.replace(/^sha256=/i, "").trim();
  return safeEqual(g.toLowerCase(), toHex(mac)) || safeEqual(g, toB64(mac));
}
