import assert from 'node:assert/strict';
import test from 'node:test';
import { readPublicConfig } from '../scripts/public-config.mjs';

const url = 'https://example.supabase.co';
// Valores fictícios, sem acesso a qualquer serviço.
const publicKey = ['sb', 'publishable', 'example'].join('_');
const secretKey = ['sb', 'secret', 'example'].join('_');
const roleToken = role => 'example.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.example';

test('a ausência de configuração permite publicar com o painel desativado', () => {
  const result = readPublicConfig({});
  assert.deepEqual(result.config, {});
  assert.deepEqual(result.missing, ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY']);
});

test('uma configuração parcial não expõe parâmetros incompletos', () => {
  for (const env of [{ SUPABASE_URL: url }, { SUPABASE_PUBLISHABLE_KEY: publicKey }]) {
    const result = readPublicConfig(env);
    assert.deepEqual(result.config, {});
    assert.equal(result.missing.length, 1);
  }
});

test('espaços vazios equivalem a variáveis ausentes', () => {
  assert.deepEqual(readPublicConfig({ SUPABASE_URL: ' ', SUPABASE_PUBLISHABLE_KEY: ' ' }).config, {});
});

test('uma configuração pública completa é preservada e normalizada', () => {
  const result = readPublicConfig({ SUPABASE_URL: ' ' + url + '/ ', SUPABASE_PUBLISHABLE_KEY: publicKey });
  assert.deepEqual(result.config, { supabaseUrl: url, supabaseKey: publicKey });
  assert.deepEqual(result.missing, []);
});

test('o domínio incorreto continua a falhar mesmo sem chave', () => {
  assert.throws(() => readPublicConfig({ SUPABASE_URL: 'https://example.supabase.com' }), /termina em/);
});

test('URLs inseguras ou de outros domínios continuam a falhar', () => {
  for (const value of ['http://example.supabase.co', 'https://example.com', url + '/path']) {
    assert.throws(() => readPublicConfig({ SUPABASE_URL: value }), /tem de ter o formato/);
  }
});

test('chaves secretas são recusadas mesmo sem URL', () => {
  for (const key of [secretKey, roleToken('service_role')]) {
    assert.throws(() => readPublicConfig({ SUPABASE_PUBLISHABLE_KEY: key }), /SECRETA/);
  }
});

test('chaves inválidas continuam a falhar mesmo sem URL', () => {
  for (const key of ['invalid', 'example.invalid.example', roleToken('authenticated')]) {
    assert.throws(() => readPublicConfig({ SUPABASE_PUBLISHABLE_KEY: key }), /não parece uma chave pública/);
  }
});

test('a chave pública anon legada continua compatível', () => {
  const result = readPublicConfig({ SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: roleToken('anon') });
  assert.deepEqual(result.missing, []);
  assert.ok(result.config.supabaseKey);
});

test('o ficheiro público fornece a configuração quando faltam variáveis', () => {
  const result = readPublicConfig({}, { supabaseUrl: ' ' + url + '/ ', supabasePublishableKey: publicKey });
  assert.deepEqual(result.config, { supabaseUrl: url, supabaseKey: publicKey });
  assert.deepEqual(result.missing, []);
});

test('as variáveis de ambiente têm prioridade sobre o ficheiro público', () => {
  const result = readPublicConfig(
    { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: publicKey },
    { supabaseUrl: 'invalid', supabasePublishableKey: secretKey }
  );
  assert.deepEqual(result.config, { supabaseUrl: url, supabaseKey: publicKey });
  assert.deepEqual(result.missing, []);
});

test('cada variável ausente usa o valor correspondente do ficheiro público', () => {
  for (const [env, filePublic] of [
    [{ SUPABASE_URL: url }, { supabaseUrl: 'invalid', supabasePublishableKey: publicKey }],
    [{ SUPABASE_PUBLISHABLE_KEY: publicKey }, { supabaseUrl: url, supabasePublishableKey: secretKey }]
  ]) {
    const result = readPublicConfig(env, filePublic);
    assert.deepEqual(result.config, { supabaseUrl: url, supabaseKey: publicKey });
    assert.deepEqual(result.missing, []);
  }
});

test('um ficheiro público incompleto mantém o painel desativado', () => {
  for (const filePublic of [{ supabaseUrl: url }, { supabasePublishableKey: publicKey }]) {
    const result = readPublicConfig({}, filePublic);
    assert.deepEqual(result.config, {});
    assert.equal(result.missing.length, 1);
  }
});

test('valores inválidos e chaves secretas do ficheiro público são recusados', () => {
  assert.throws(() => readPublicConfig({}, { supabaseUrl: 'https://example.supabase.com' }), /termina em/);
  assert.throws(() => readPublicConfig({}, { supabasePublishableKey: 'invalid' }), /não parece uma chave pública/);
  for (const key of [secretKey, roleToken('service_role')]) {
    assert.throws(() => readPublicConfig({}, { supabasePublishableKey: key }), /SECRETA/);
  }
});

test('valores inválidos nas variáveis não são ocultados por um ficheiro válido', () => {
  const filePublic = { supabaseUrl: url, supabasePublishableKey: publicKey };
  assert.throws(() => readPublicConfig({ SUPABASE_URL: 'invalid' }, filePublic), /tem de ter o formato/);
  assert.throws(() => readPublicConfig({ SUPABASE_PUBLISHABLE_KEY: secretKey }, filePublic), /SECRETA/);
});
