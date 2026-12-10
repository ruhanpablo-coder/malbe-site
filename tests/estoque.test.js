// Conferência de estoque antes do pedido: pergunta ao gestão quantas garrafas
// cabem e devolve o que falta. Quando não dá para conferir, a venda segue.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/estoque.js');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-teste';

function resFalsa() {
  return {
    cab: {}, codigo: null, corpo: null,
    setHeader(k, v) { this.cab[k] = v; },
    status(c) { this.codigo = c; return this; },
    json(o) { this.corpo = o; return this; },
    end() { return this; },
  };
}

const req = itens => ({ method: 'POST', headers: { origin: 'https://www.malbevinhos.com.br' }, body: { itens } });

function rpcFalsa(t, resposta) {
  const chamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes = {}) => {
    chamadas.push({ url: String(url), corpo: opcoes.body ? JSON.parse(opcoes.body) : null });
    return { ok: resposta.status < 400, status: resposta.status, json: async () => resposta.corpo };
  });
  return chamadas;
}

test('carrinho que cabe no estoque passa', async t => {
  const chamadas = rpcFalsa(t, { status: 200, corpo: { 'vinho-a': { nome: 'Vinho A', disponivel: 12 } } });
  const res = resFalsa();
  await handler(req({ 'vinho-a': 6 }), res);
  assert.equal(res.codigo, 200);
  assert.deepEqual(res.corpo, { ok: true, conferido: true, faltas: [] });
  assert.ok(chamadas[0].url.includes('/rpc/estoque_site'));
  assert.deepEqual(chamadas[0].corpo, { p_slugs: ['vinho-a'] });
});

test('falta garrafa: devolve o nome e quantas restam', async t => {
  rpcFalsa(t, { status: 200, corpo: { 'vinho-a': { nome: 'Vinho A', disponivel: 2 } } });
  const res = resFalsa();
  await handler(req({ 'vinho-a': 6 }), res);
  assert.equal(res.corpo.ok, false);
  assert.deepEqual(res.corpo.faltas, [{ id: 'vinho-a', nome: 'Vinho A', disponivel: 2 }]);
});

test('vinho que saiu do catálogo conta como esgotado', async t => {
  rpcFalsa(t, { status: 200, corpo: {} });
  const res = resFalsa();
  await handler(req({ 'vinho-sumido': 1 }), res);
  assert.equal(res.corpo.ok, false);
  assert.deepEqual(res.corpo.faltas, [{ id: 'vinho-sumido', nome: 'vinho-sumido', disponivel: 0 }]);
});

test('gestão fora do ar não trava a venda', async t => {
  rpcFalsa(t, { status: 500, corpo: { message: 'boom' } });
  const res = resFalsa();
  await handler(req({ 'vinho-a': 6 }), res);
  assert.equal(res.codigo, 200);
  assert.deepEqual(res.corpo, { ok: true, conferido: false, faltas: [] });
});

test('quantidade inválida é recusada', async t => {
  rpcFalsa(t, { status: 200, corpo: {} });
  const res = resFalsa();
  await handler(req({ 'vinho-a': 0 }), res);
  assert.equal(res.codigo, 400);
});

test('carrinho vazio é recusado', async t => {
  rpcFalsa(t, { status: 200, corpo: {} });
  const res = resFalsa();
  await handler(req({}), res);
  assert.equal(res.codigo, 400);
});

test('só POST', async t => {
  rpcFalsa(t, { status: 200, corpo: {} });
  const res = resFalsa();
  await handler({ method: 'GET', headers: {}, body: null }, res);
  assert.equal(res.codigo, 405);
});
