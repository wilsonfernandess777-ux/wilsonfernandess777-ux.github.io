// MOVA · envio de e-mails pelo Google Apps Script do próprio Gmail do dono (sem palavra-passe de aplicação).
// O servidor faz POST ao endereço da aplicação web do Google, com um segredo; o script envia com MailApp a partir do Gmail do dono.
// O pedido do Google responde com um redirecionamento (302) para o resultado: o fetch segue-o sozinho.
import type { Batch, Mail } from "./smtp.ts";

export type ScriptBatch = Batch & { quota?: number };

export async function sendViaScript(
  url: string, secret: string, fromName: string, mails: Mail[], fetchFn: typeof fetch = fetch, timeoutMs = 25000,
): Promise<ScriptBatch> {
  const failAll = (error: Batch["error"], detail: string, msg: string): ScriptBatch => ({
    ok: false,
    error,
    detail,
    results: mails.map((m) => ({ to: m.to, ok: false, error: msg })),
  });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret, name: fromName, mails: mails.map((m) => ({ to: m.to, subject: m.subject, text: m.text, html: m.html })) }),
      redirect: "follow",
      signal: ctl.signal,
    });
    const txt = await res.text();
    let d: Record<string, unknown> | null = null;
    try {
      const j = JSON.parse(txt);
      d = j && typeof j === "object" ? j as Record<string, unknown> : null;
    } catch { /* o Google devolveu uma página (sem acesso público ou sem autorização) */ }
    if (!d) return failAll("connect", ("HTTP " + res.status + " " + txt.replace(/\s+/g, " ").slice(0, 80)).trim(), "O Google não deixou aceder ao script.");
    if (d.ok !== true) {
      const why = String(d.error ?? "").slice(0, 200);
      return failAll(why === "secret" ? "auth" : "protocol", why, why === "secret" ? "O script não aceitou o segredo." : "O script respondeu com um erro.");
    }
    const list = Array.isArray(d.results) ? d.results as { ok?: boolean; error?: string }[] : [];
    const results = mails.map((m, i) => {
      const r = list[i];
      return r && r.ok === true ? { to: m.to, ok: true } : { to: m.to, ok: false, error: String(r?.error ?? "Não enviado.").slice(0, 200) };
    });
    return { ok: results.every((r) => r.ok), results, quota: typeof d.quota === "number" ? d.quota : undefined };
  } catch (e) {
    const timeout = (e as Error)?.name === "AbortError";
    return failAll("connect", timeout ? "timeout" : String((e as Error)?.message ?? e).slice(0, 200), "Sem ligação ao Google.");
  } finally {
    clearTimeout(timer);
  }
}
