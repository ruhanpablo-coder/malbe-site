// api/conta: cadastro, login (e-mail ou WhatsApp), reset e perfil.
// GoTrue é mockado via fetch; dados sempre com service role nas RPCs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/conta.js');

const ENV = {
  SUPABASE_URL: 'https://exemplo.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'servico',
  SUPABASE_ANON_KEY: 'anon',
};

let ipTeste = 0;
function reqFalso(corpo, { token, metodo = 'POST', ip } = {}) {
  return {
    method: metodo,
    headers: {
      origin: 'https://www.malbevinhos.com.br',
      'content-type': 'application/json',
      'x-forwarded-for': ip || `10.0.0.${++ipTeste}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: corpo,
  };
}

function resFalso() {
  const r = { codigo: null, corpo: null, cabecalhos: {} };
  r.setHeader = (k, v) => { r.cabecalhos[k] = v; };
  r.status = c => { r.codigo = c; return r; };
  r.json = c => { r.corpo = c; return r; };
  r.end = () => r;
  return r;
}

function fetchFalso(t, rotas) {
  const chamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes = {}) => {
    const u = String(url);
    chamadas.push({ url: u, opcoes });
    for (const [padrao, resposta] of rotas) {
      if (u.includes(padrao)) {
        return { ok: resposta.status < 400, status: resposta.status, json: async () => resposta.corpo, text: async () => JSON.stringify(resposta.corpo) };
      }
    }
    return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
  });
  return chamadas;
}

test('cadastrar com senha curta responde 400 sem chamar o GoTrue', async t => {
  const chamadas = fetchFalso(t, []);
  const res = resFalso();
  await handler(reqFalso({ acao: 'cadastrar', nome: 'Ana', whatsapp: '18999990000', email: 'a@b.com', senha: '1234567' }), res, ENV);
  assert.equal(res.codigo, 400);
  assert.equal(chamadas.length, 0);
});

test('cadastrar: signup com metadata origem site e vínculo com whatsapp normalizado', async t => {
  const chamadas = fetchFalso(t, [
    ['/auth/v1/signup', { status: 200, corpo: { access_token: 'tok', refresh_token: 'ref', user: { id: 'U1' } } }],
    ['/rest/v1/rpc/vincular_conta_site', { status: 200, corpo: { cliente_id: 'C9', vinculado: false } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'cadastrar', nome: 'Ana', whatsapp: '(18) 99815-4368', email: 'a@b.com', senha: 'segredo123' }), res, ENV);
  assert.equal(res.codigo, 200);
  const signup = chamadas.find(c => c.url.includes('/auth/v1/signup'));
  const corpoSignup = JSON.parse(signup.opcoes.body);
  assert.equal(corpoSignup.data.origem, 'site');
  assert.equal(corpoSignup.data.whatsapp, '18998154368');
  const vinculo = chamadas.find(c => c.url.includes('vincular_conta_site'));
  assert.equal(JSON.parse(vinculo.opcoes.body).p_whatsapp, '18998154368');
  assert.equal(res.corpo.access_token, 'tok');
});

test('entrar com e-mail usa grant_type=password', async t => {
  const chamadas = fetchFalso(t, [
    ['grant_type=password', { status: 200, corpo: { access_token: 'tok', refresh_token: 'ref', user: { id: 'U1', user_metadata: { nome: 'Ana' } } } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'entrar', login: 'a@b.com', senha: 'segredo123' }), res, ENV);
  assert.equal(res.codigo, 200);
  assert.ok(chamadas[0].url.includes('grant_type=password'));
  assert.equal(JSON.parse(chamadas[0].opcoes.body).email, 'a@b.com');
});

test('entrar com WhatsApp resolve a conta pelo vínculo no banco, nunca por metadata', async t => {
  const chamadas = fetchFalso(t, [
    ['/rest/v1/rpc/conta_por_whatsapp', { status: 200, corpo: 'U1' }],
    ['/auth/v1/admin/users/U1', { status: 200, corpo: { id: 'U1', email: 'ana@b.com' } }],
    ['grant_type=password', { status: 200, corpo: { access_token: 'tok', refresh_token: 'ref', user: { id: 'U1', user_metadata: {} } } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'entrar', login: '55 (18) 99815-4368', senha: 'segredo123' }), res, ENV);
  assert.equal(res.codigo, 200);
  const rpc = chamadas.find(c => c.url.includes('conta_por_whatsapp'));
  assert.equal(JSON.parse(rpc.opcoes.body).p_whatsapp, '18998154368');
  assert.ok(!chamadas.some(c => /admin\/users(\?|$)/.test(c.url)), 'não pode listar todos os usuários');
  const token = chamadas.find(c => c.url.includes('grant_type=password'));
  assert.equal(JSON.parse(token.opcoes.body).email, 'ana@b.com');
});

test('entrar com WhatsApp sem vínculo responde 401 sem tentar senha', async t => {
  const chamadas = fetchFalso(t, [
    ['/rest/v1/rpc/conta_por_whatsapp', { status: 200, corpo: null }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'entrar', login: '18 99999-9999', senha: 'segredo123' }), res, ENV);
  assert.equal(res.codigo, 401);
  assert.ok(!chamadas.some(c => c.url.includes('grant_type=password')));
});

test('entrar com credencial errada responde 401 com mensagem única', async t => {
  fetchFalso(t, [['grant_type=password', { status: 400, corpo: { error: 'invalid_grant' } }]]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'entrar', login: 'a@b.com', senha: 'errada123' }), res, ENV);
  assert.equal(res.codigo, 401);
  assert.equal(res.corpo.erro, 'E-mail, WhatsApp ou senha incorretos.');
});

test('recuperar responde 200 mesmo quando o GoTrue falha (não revela cadastro)', async t => {
  fetchFalso(t, [['/auth/v1/recover', { status: 400, corpo: { error: 'x' } }]]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'recuperar', email: 'a@b.com' }), res, ENV);
  assert.equal(res.codigo, 200);
});

test('perfil sem Bearer responde 401', async t => {
  const chamadas = fetchFalso(t, []);
  const res = resFalso();
  await handler(reqFalso({ acao: 'perfil' }), res, ENV);
  assert.equal(res.codigo, 401);
  assert.equal(chamadas.filter(c => c.url.includes('/rest/')).length, 0);
});

test('perfil lê SÓ o user_metadata: nada do banco (anti-sequestro)', async t => {
  const chamadas = fetchFalso(t, [
    ['/auth/v1/user', { status: 200, corpo: { id: 'U1', email: 'a@b.com', user_metadata: { nome: 'Ana', whatsapp: '18998154368', endereco: { cidade: 'Dracena' } } } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'perfil' }, { token: 'tok' }), res, ENV);
  assert.equal(res.codigo, 200);
  assert.equal(res.corpo.nome, 'Ana');
  assert.equal(res.corpo.endereco.cidade, 'Dracena');
  assert.equal(chamadas.filter(c => c.url.includes('/rest/')).length, 0, 'perfil não pode tocar o banco');
});

test('salvar_endereco grava no metadata (admin PUT) e espelha no cliente vinculado', async t => {
  const chamadas = fetchFalso(t, [
    ['/auth/v1/user', { status: 200, corpo: { id: 'U1', user_metadata: {} } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'salvar_endereco', endereco: { rua: 'Rua T', numero: '1', complemento: '', bairro: 'B', cidade: 'C', cep: '16000-000' } }, { token: 'tok' }), res, ENV);
  assert.equal(res.codigo, 200);
  const put = chamadas.find(c => (c.opcoes.method || 'GET') === 'PUT' && c.url.includes('/auth/v1/admin/users/U1'));
  assert.ok(put, 'faltou PUT admin para gravar o endereço no metadata');
  assert.equal(JSON.parse(put.opcoes.body).user_metadata.endereco.rua, 'Rua T');
  const rpc = chamadas.find(c => c.url.includes('salvar_endereco_conta'));
  assert.equal(JSON.parse(rpc.opcoes.body).p_user, 'U1');
});

test('cadastrar com autoconfirm desligado (id no topo da resposta) ainda vincula', async t => {
  const chamadas = fetchFalso(t, [
    ['/auth/v1/signup', { status: 200, corpo: { id: 'U7', email: 'a@b.com' } }],
    ['/rest/v1/rpc/vincular_conta_site', { status: 200, corpo: { cliente_id: 'C9', vinculado: false } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'cadastrar', nome: 'Ana', whatsapp: '18999990000', email: 'a@b.com', senha: 'segredo123' }), res, ENV);
  assert.equal(res.codigo, 200);
  assert.ok(chamadas.some(c => c.url.includes('vincular_conta_site')));
});

test('mesmo IP além do limite responde 429', async t => {
  fetchFalso(t, [['/auth/v1/recover', { status: 200, corpo: {} }]]);
  let ultimo = null;
  for (let i = 0; i < 11; i++) {
    const res = resFalso();
    await handler(reqFalso({ acao: 'recuperar', email: 'a@b.com' }, { ip: '10.9.9.9' }), res, ENV);
    ultimo = res;
  }
  assert.equal(ultimo.codigo, 429);
});

test('redefinir troca a senha com o token de recuperação (PUT no GoTrue)', async t => {
  const chamadas = fetchFalso(t, [
    ['/auth/v1/user', { status: 200, corpo: { id: 'U1', user_metadata: {} } }],
  ]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'redefinir', senha: 'novasenha1' }, { token: 'tok-recovery' }), res, ENV);
  assert.equal(res.codigo, 200);
  const put = chamadas.find(c => (c.opcoes.method || 'GET') === 'PUT' && c.url.includes('/auth/v1/user'));
  assert.ok(put, 'faltou PUT /auth/v1/user');
  assert.equal(JSON.parse(put.opcoes.body).password, 'novasenha1');
});

test('redefinir com senha curta responde 400', async t => {
  fetchFalso(t, [['/auth/v1/user', { status: 200, corpo: { id: 'U1' } }]]);
  const res = resFalso();
  await handler(reqFalso({ acao: 'redefinir', senha: 'curta' }, { token: 'tok' }), res, ENV);
  assert.equal(res.codigo, 400);
});
