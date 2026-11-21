// Validação da configuração pública, sem escrever ficheiros nem fazer pedidos de rede.
export function jwtRole(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role || null;
  } catch {
    return null;
  }
}

export function readPublicConfig(env, filePublic = {}) {
  const url = (env.SUPABASE_URL || filePublic.supabaseUrl || '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_PUBLISHABLE_KEY || filePublic.supabasePublishableKey || '').trim();
  const missing = [!url && 'SUPABASE_URL', !key && 'SUPABASE_PUBLISHABLE_KEY'].filter(Boolean);

  if (/^https:\/\/[a-z0-9-]+\.supabase\.com$/.test(url)) {
    throw new Error('SUPABASE_URL termina em .supabase.com. Confirma o endereço do projeto: os endereços desta integração terminam em .supabase.co.');
  }
  if (url && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) {
    throw new Error('SUPABASE_URL tem de ter o formato https://<projeto>.supabase.co');
  }
  if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
    throw new Error('SUPABASE_PUBLISHABLE_KEY parece uma chave SECRETA. Só a chave pública (sb_publishable_… ou anon) pode ir para o site.');
  }
  if (key && !key.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') {
    throw new Error('SUPABASE_PUBLISHABLE_KEY não parece uma chave pública do Supabase (sb_publishable_… ou JWT com role "anon").');
  }

  // A configuração incompleta mantém o painel bloqueado, sem impedir o site estático.
  return { config: missing.length ? {} : { supabaseUrl: url, supabaseKey: key }, missing };
}
