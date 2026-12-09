// MOVA · Envio com reserva: tenta primeiro o método principal; o que falhar (erro de ligação, limite do dia, etc.)
// é reenviado pelo método de reserva, se existir. Puro e testável: quem chama entrega as duas funções de envio.
import type { Batch, Mail } from "./smtp.ts";

export type Sender = (mails: Mail[]) => Promise<Batch & { quota?: number }>;
export type Routed = Batch & { quota?: number; usedBackup: boolean; backupFixed: number };

export async function sendWithFallback(mails: Mail[], primary: Sender, backup: Sender | null): Promise<Routed> {
  const first = await primary(mails);
  if (first.ok || !backup) return { ...first, usedBackup: false, backupFixed: 0 };
  const idx: number[] = [];
  first.results.forEach((r, i) => { if (!r.ok) idx.push(i); });
  if (idx.length === 0) return { ...first, usedBackup: false, backupFixed: 0 };
  const retry = await backup(idx.map((i) => mails[i]));
  const results = first.results.slice();
  let fixed = 0;
  idx.forEach((i, k) => {
    const r = retry.results[k];
    if (r) {
      results[i] = r;
      if (r.ok) fixed++;
    }
  });
  const ok = results.every((r) => r.ok);
  return {
    ok,
    error: ok ? undefined : (retry.error ?? first.error),
    detail: ok ? undefined : (retry.detail ?? first.detail),
    results,
    quota: first.quota,
    usedBackup: true,
    backupFixed: fixed,
  };
}
