// api/meus-pedidos: lista pedidos da conta (conta_id do JWT), nunca sem token.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/meus-pedidos.js');

const ENV = { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'servico', SUPABASE_ANON_KEY: 'anon' };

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
      if (u.includes(padrao)) return { ok: resposta.status < 400, status: resposta.status, json: async () => resposta.corpo };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });
  return chamadas;
}

test('sem Bearer responde 401 e não consulta o banco', async t => {
  const chamadas = fetchFalso(t, []);
  const res = resFalso();
  await handler({ method: 'GET', headers: { origin: 'https://www.malbevinhos.com.br' } }, res, ENV);
  assert.equal(res.codigo, 401);
  assert.equal(chamadas.filter(c => c.url.includes('/rest/')).length, 0);
});

test('com Bearer chama pedidos_da_conta com o id do token', async t => {
  const chamadas = fetchFalso(t, [
    ['/auth/v1/user', { status: 200, corpo: { id: 'U1', user_metadata: {} } }],
    ['/rest/v1/rpc/pedidos_da_conta', { status: 200, corpo: [{ id: 'P1' }] }],
  ]);
  const res = resFalso();
  await handler({ method: 'GET', headers: { origin: 'https://www.malbevinhos.com.br', authorization: 'Bearer tok' } }, res, ENV);
  assert.equal(res.codigo, 200);
  const rpc = chamadas.find(c => c.url.includes('pedidos_da_conta'));
  assert.equal(JSON.parse(rpc.opcoes.body).p_user, 'U1');
  assert.deepEqual(res.corpo.pedidos, [{ id: 'P1' }]);
});
