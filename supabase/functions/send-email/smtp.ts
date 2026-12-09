// MOVA · Cliente SMTP mínimo para o Gmail (porta 465, TLS desde o início). Sem bibliotecas de terceiros.
// A ligação é entregue por quem chama (Deno.connectTls no Supabase; um servidor falso nos testes).
export type Conn = { read(p: Uint8Array): Promise<number | null>; write(p: Uint8Array): Promise<number>; close(): void };
export type Mail = { to: string; subject: string; text: string; html: string };
export type Opts = { user: string; password: string; fromName: string; connect: () => Promise<Conn>; timeoutMs?: number; helo?: string };
export type Result = { to: string; ok: boolean; error?: string };
export type Batch = { ok: boolean; error?: "connect" | "auth" | "protocol"; detail?: string; results: Result[] };

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(s: string | Uint8Array): string {
  const bytes = typeof s === "string" ? enc.encode(s) : s;
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function word(s: string): string {
  return "=?UTF-8?B?" + b64(s.replace(/[\r\n]+/g, " ")) + "?=";
}
function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim();
}

// Quoted-printable (RFC 2045): texto legível nas duas partes da mensagem, como fazem os clientes de e-mail normais.
export function qp(s: string): string {
  const bytes = enc.encode(s.replace(/\r\n|\r|\n/g, "\n"));
  const hex = (b: number) => "=" + (b < 16 ? "0" : "") + b.toString(16).toUpperCase();
  let out = "";
  let line = "";
  const flush = (hard: boolean) => {
    if (hard) {
      if (line.endsWith(" ")) line = line.slice(0, -1) + "=20";
      else if (line.endsWith("\t")) line = line.slice(0, -1) + "=09";
      out += line + "\r\n";
    } else out += line + "=\r\n";
    line = "";
  };
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 10) { flush(true); continue; }
    const tok = b === 32 || b === 9 || (b >= 33 && b <= 126 && b !== 61) ? String.fromCharCode(b) : hex(b);
    if (line.length + tok.length > 72) flush(false);
    line += tok;
  }
  if (line) {
    if (line.endsWith(" ")) line = line.slice(0, -1) + "=20";
    else if (line.endsWith("\t")) line = line.slice(0, -1) + "=09";
    out += line + "\r\n";
  }
  return out;
}

// Sem «Message-ID» inventado: o Gmail cria um verdadeiro (um domínio falso é sinal de spam).
export function buildMessage(user: string, fromName: string, m: Mail): string {
  const boundary = "mova_" + crypto.randomUUID().replace(/-/g, "");
  const head = [
    "From: " + word(fromName) + " <" + user + ">",
    "To: <" + oneLine(m.to) + ">",
    "Reply-To: <" + user + ">",
    "Subject: " + word(m.subject),
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
  ].join("\r\n");
  const part = (type: string, body: string) =>
    "--" + boundary + "\r\nContent-Type: " + type + '; charset="UTF-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n' + qp(body);
  const msg = head + "\r\n\r\n" + part("text/plain", m.text) + part("text/html", m.html) + "--" + boundary + "--\r\n";
  return msg.replace(/^\./gm, ".."); // «dot-stuffing»: uma linha só com ponto terminaria a mensagem
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: number | undefined;
  const timer = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new Error(what + ": demorou demasiado.")), ms) as unknown as number;
  });
  return Promise.race([p, timer]).finally(() => clearTimeout(t));
}

type SmtpErr = Error & { code?: number };
function smtpErr(code: number, text: string): SmtpErr {
  const e = new Error(text) as SmtpErr;
  e.code = code;
  return e;
}

type Session = { c: Conn; ms: number; buf: string };

async function reply(s: Session): Promise<{ code: number; text: string }> {
  for (;;) {
    const lines = s.buf.split("\r\n");
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\d{3}( |$)/.test(lines[i])) {
        s.buf = lines.slice(i + 1).join("\r\n");
        return { code: parseInt(lines[i].slice(0, 3), 10), text: lines.slice(0, i + 1).join(" | ") };
      }
    }
    const chunk = new Uint8Array(4096);
    const n = await withTimeout(s.c.read(chunk), s.ms, "Gmail");
    if (n === null) throw new Error("A ligação ao Gmail fechou.");
    s.buf += dec.decode(chunk.subarray(0, n), { stream: true });
  }
}
async function cmd(s: Session, line: string, expect: number[]): Promise<string> {
  await withTimeout(s.c.write(enc.encode(line + "\r\n")), s.ms, "Gmail");
  const r = await reply(s);
  if (!expect.includes(r.code)) throw smtpErr(r.code, r.text);
  return r.text;
}

function friendly(e: unknown): string {
  const err = e as SmtpErr;
  const c = err.code ?? 0;
  if (c === 550 || c === 551 || c === 553 || c === 501) return "O Gmail recusou este endereço de destino.";
  if (c === 452 || c === 421 || c === 450) return "O Gmail atingiu o limite de envios por agora. Tenta mais tarde.";
  return String(err.message ?? e).slice(0, 200);
}

// Envia várias mensagens numa só ligação. Nunca lança: devolve o resultado de cada uma.
export async function sendBatch(o: Opts, mails: Mail[]): Promise<Batch> {
  const ms = o.timeoutMs ?? 20000;
  const failAll = (error: Batch["error"], detail: string, msg: string): Batch => ({
    ok: false,
    error,
    detail,
    results: mails.map((m) => ({ to: m.to, ok: false, error: msg })),
  });
  let conn: Conn;
  try {
    conn = await withTimeout(o.connect(), 15000, "Ligação");
  } catch (e) {
    return failAll("connect", String((e as Error).message ?? e).slice(0, 200), "Sem ligação ao Gmail.");
  }
  const s: Session = { c: conn, ms, buf: "" };
  const results: Result[] = [];
  try {
    const hello = await reply(s);
    if (hello.code !== 220) throw smtpErr(hello.code, hello.text);
    await cmd(s, "EHLO " + (o.helo || "mova.local"), [250]);
    try {
      await cmd(s, "AUTH PLAIN " + b64("\0" + o.user + "\0" + o.password), [235]);
    } catch (e) {
      const c = (e as SmtpErr).code ?? 0;
      if (c === 535 || c === 534 || c === 530) {
        try { conn.close(); } catch { /* já fechada */ }
        return failAll("auth", String((e as Error).message).slice(0, 200), "O Gmail não aceitou a palavra-passe.");
      }
      throw e;
    }
    let dead = false;
    for (const m of mails) {
      if (dead) {
        results.push({ to: m.to, ok: false, error: "Interrompido por um erro anterior." });
        continue;
      }
      try {
        await cmd(s, "MAIL FROM:<" + o.user + ">", [250]);
        await cmd(s, "RCPT TO:<" + oneLine(m.to) + ">", [250, 251]);
        await cmd(s, "DATA", [354]);
        await withTimeout(s.c.write(enc.encode(buildMessage(o.user, o.fromName, m) + "\r\n.\r\n")), s.ms, "Gmail");
        const r = await reply(s);
        if (r.code !== 250) throw smtpErr(r.code, r.text);
        results.push({ to: m.to, ok: true });
      } catch (e) {
        results.push({ to: m.to, ok: false, error: friendly(e) });
        try { await cmd(s, "RSET", [250]); } catch { dead = true; }
      }
    }
    try { await cmd(s, "QUIT", [221]); } catch { /* já não importa */ }
    try { conn.close(); } catch { /* já fechada */ }
    return { ok: results.every((r) => r.ok), results };
  } catch (e) {
    try { conn.close(); } catch { /* já fechada */ }
    const rest = mails.slice(results.length).map((m) => ({ to: m.to, ok: false, error: friendly(e) }));
    return { ok: false, error: "protocol", detail: String((e as Error).message ?? e).slice(0, 200), results: [...results, ...rest] };
  }
}
