// Checkout: registra o pedido no gestão (preço e estoque validados no banco)
// antes de criar o link da InfinitePay, com webhook, validade e log completo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/checkout.js');

process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-teste';
process.env.INFINITEPAY_API_KEY = 'inf-teste';
process.env.FUNCOES_URL = 'https://malbe-site.vercel.app';

function resFalsa() {
  const res = {
    cab: {}, codigo: null, corpo: null,
    setHeader(k, v) { this.cab[k] = v; },
    status(c) { this.codigo = c; return this; },
    json(o) { this.corpo = o; return this; },
    end() { return this; },
  };
  return res;
}

const REQ = {
  method: 'POST',
  headers: { origin: 'https://www.malbevinhos.com.br' },
  body: { itens: { 'vinho-teste': 2 }, nome: 'Cliente X', telefone: '(47) 99999-1234' },
};

const RPC_OK = {
  pedido_id: 'PED1',
  total_centavos: 1000,
  itens: [{ descricao: 'Vinho Teste', quantidade: 2, preco_centavos: 500 }],
};

function fetchFalso(t, { rpcResposta, infiniteResposta } = {}) {
  const chamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes = {}) => {
    const u = String(url);
    chamadas.push({ url: u, corpo: opcoes.body ? JSON.parse(opcoes.body) : null });
    if (u.includes('/rpc/criar_pedido_site')) {
      const r = rpcResposta || { status: 200, corpo: RPC_OK };
      return { ok: r.status < 400, status: r.status, json: async () => r.corpo };
    }
    if (u.includes('infinitepay.io/links')) {
      const r = infiniteResposta || { status: 200, corpo: { url: 'https://pay.infinitepay.io/abc' } };
      return { ok: r.status < 400, status: r.status, json: async () => r.corpo };
    }
    return { ok: true, status: 204, json: async () => null };
  });
  return chamadas;
}

test('pedido criado no banco e link com webhook, validade e pagamento único', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalsa();
  await handler(REQ, res);
  assert.equal(res.codigo, 200);
  assert.ok(res.corpo.url.startsWith('https://pay.infinitepay.io/'));

  const rpc = chamadas.find(c => c.url.includes('/rpc/criar_pedido_site'));
  assert.deepEqual(rpc.corpo.p_itens, [{ slug: 'vinho-teste', quantidade: 2 }]);
  assert.equal(rpc.corpo.p_cliente_nome, 'Cliente X');

  const inf = chamadas.find(c => c.url.includes('infinitepay.io/links'));
  // preço vem da RPC (banco), nunca do navegador nem do produtos.json
  assert.deepEqual(inf.corpo.items, [{ quantity: 2, price: 500, description: 'Vinho Teste' }]);
  assert.deepEqual(inf.corpo.webhook, {
    url: 'https://malbe-site.vercel.app/api/webhook-infinitepay',
    events: ['paid', 'refunded', 'canceled'],
  });
  assert.equal(inf.corpo.options.single_payment, true);
  assert.ok(new Date(inf.corpo.options.valid_until) > new Date(), 'valid_until precisa estar no futuro');

  const patch = chamadas.find(c => c.url.includes('/pedidos?id=eq.PED1'));
  assert.equal(patch.corpo.checkout_url, 'https://pay.infinitepay.io/abc');

  const log = chamadas.find(c => c.url.includes('/integracao_logs'));
  assert.equal(log.corpo.direcao, 'checkout');
  assert.deepEqual(log.corpo.response, { url: 'https://pay.infinitepay.io/abc' });
  assert.equal(log.corpo.request.items[0].price, 500);
});

test('erro do banco (estoque) vira 400 sem chamar a InfinitePay', async t => {
  const chamadas = fetchFalso(t, { rpcResposta: { status: 400, corpo: { message: 'Estoque insuficiente de Vinho Teste.' } } });
  const res = resFalsa();
  await handler(REQ, res);
  assert.equal(res.codigo, 400);
  assert.equal(res.corpo.erro, 'Estoque insuficiente de Vinho Teste.');
  assert.ok(!chamadas.some(c => c.url.includes('infinitepay.io')), 'não pode chamar a InfinitePay');
});

test('InfinitePay 422 vira 502 e o body do erro fica no log', async t => {
  const chamadas = fetchFalso(t, { infiniteResposta: { status: 422, corpo: { message: 'invalid' } } });
  const res = resFalsa();
  await handler(REQ, res);
  assert.equal(res.codigo, 502);
  const log = chamadas.find(c => c.url.includes('/integracao_logs'));
  assert.deepEqual(log.corpo.response, { message: 'invalid' });
  assert.equal(log.corpo.status_http, 422);
});

test('body inválido continua recusado', async t => {
  fetchFalso(t);
  const res = resFalsa();
  await handler({ ...REQ, body: { itens: { x: 0 } } }, res);
  assert.equal(res.codigo, 400);
});

test('sem nome recusa com 400 antes de chamar o banco', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalsa();
  await handler({ ...REQ, body: { itens: { 'vinho-teste': 1 }, nome: ' ', telefone: '47999991234' } }, res);
  assert.equal(res.codigo, 400);
  assert.match(res.corpo.erro, /nome/i);
  assert.ok(!chamadas.some(c => c.url.includes('/rpc/')), 'não devia chamar o banco');
});

test('sem WhatsApp válido recusa com 400', async t => {
  fetchFalso(t);
  for (const telefone of [undefined, '', '1234', 'abcdefghijk']) {
    const res = resFalsa();
    await handler({ ...REQ, body: { itens: { 'vinho-teste': 1 }, nome: 'Cliente X', telefone } }, res);
    assert.equal(res.codigo, 400, `telefone ${JSON.stringify(telefone)} devia ser recusado`);
    assert.match(res.corpo.erro, /whatsapp/i);
  }
});

test('telefone vai para o banco só com dígitos', async t => {
  const chamadas = fetchFalso(t);
  await handler(REQ, resFalsa());
  const rpc = chamadas.find(c => c.url.includes('/rpc/criar_pedido_site'));
  assert.equal(rpc.corpo.p_cliente_telefone, '47999991234');
});

/* ===== frete no checkout ===== */
process.env.MELHOR_ENVIO_TOKEN = 'me-teste';
process.env.FRETE_CEP_ORIGEM = '17702370';

const REQ_FRETE = { ...REQ, body: { ...REQ.body, frete: 'Correios PAC', cep: '01310-100',
  endereco: { rua: 'Av. Paulista', numero: '1000', complemento: '', bairro: 'Bela Vista', cidade: 'São Paulo' } } };

function fetchComFrete(t, { meResposta } = {}) {
  const chamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes = {}) => {
    const u = String(url);
    chamadas.push({ url: u, metodo: opcoes.method, corpo: opcoes.body ? JSON.parse(opcoes.body) : null });
    if (u.includes('/rpc/criar_pedido_site')) return { ok: true, status: 200, json: async () => RPC_OK };
    if (u.includes('melhorenvio.com.br')) {
      const r = meResposta || [{ name: 'PAC', company: { name: 'Correios' }, price: '26.31', delivery_time: 7 }];
      return { ok: true, status: 200, json: async () => r };
    }
    if (u.includes('infinitepay.io/links')) return { ok: true, status: 200, json: async () => ({ url: 'https://pay.infinitepay.io/abc' }) };
    return { ok: true, status: 204, json: async () => null };
  });
  return chamadas;
}

test('frete recotado no servidor entra como item e é gravado no pedido', async t => {
  const chamadas = fetchComFrete(t);
  const res = resFalsa();
  await handler(REQ_FRETE, res);
  assert.equal(res.codigo, 200);
  const link = chamadas.find(c => c.url.includes('infinitepay.io/links'));
  const itemFrete = link.corpo.items.find(i => /frete/i.test(i.description));
  assert.equal(itemFrete.price, 2631);
  assert.equal(itemFrete.quantity, 1);
  const patch = chamadas.find(c => c.url.includes('/rest/v1/pedidos') && c.metodo === 'PATCH' && c.corpo && c.corpo.custo_entrega !== undefined);
  assert.equal(patch.corpo.custo_entrega, 2631);
  assert.equal(patch.corpo.entrega_cep, '01310100');
  assert.equal(patch.corpo.entrega_rua, 'Av. Paulista');
});

test('frete escolhido some na recotação: 400 e nenhum link criado', async t => {
  const chamadas = fetchComFrete(t, { meResposta: [{ name: 'SEDEX', company: { name: 'Correios' }, price: '29.60', delivery_time: 3 }] });
  const res = resFalsa();
  await handler(REQ_FRETE, res);
  assert.equal(res.codigo, 400);
  assert.ok(!chamadas.some(c => c.url.includes('infinitepay.io/links')), 'não devia criar o link');
});

test('frete sem endereço completo recusa com 400 antes do banco', async t => {
  const chamadas = fetchComFrete(t);
  const res = resFalsa();
  await handler({ ...REQ, body: { ...REQ_FRETE.body, endereco: { rua: 'X', numero: '', bairro: 'Y', cidade: 'Z' } } }, res);
  assert.equal(res.codigo, 400);
  assert.match(res.corpo.erro, /endereço/i);
  assert.ok(!chamadas.some(c => c.url.includes('/rpc/')), 'não devia chamar o banco');
});

test('sem frete nada muda: link só com os itens e nenhum PATCH de frete', async t => {
  const chamadas = fetchComFrete(t);
  const res = resFalsa();
  await handler(REQ, res);
  assert.equal(res.codigo, 200);
  const link = chamadas.find(c => c.url.includes('infinitepay.io/links'));
  assert.ok(!link.corpo.items.some(i => /frete/i.test(i.description)));
  assert.ok(!chamadas.some(c => c.corpo && c.corpo.custo_entrega !== undefined));
});

test('com Bearer válido a RPC recebe p_auth_user; sem Bearer, a chave não vai', async t => {
  const chamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes = {}) => {
    const u = String(url);
    chamadas.push({ url: u, corpo: opcoes.body ? JSON.parse(opcoes.body) : null });
    if (u.includes('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'U9', user_metadata: {} }) };
    if (u.includes('/rpc/criar_pedido_site')) return { ok: true, status: 200, json: async () => RPC_OK };
    if (u.includes('infinitepay.io/links')) return { ok: true, status: 200, json: async () => ({ url: 'https://pay.infinitepay.io/abc' }) };
    return { ok: true, status: 204, json: async () => null };
  });
  const res = resFalsa();
  await handler({ ...REQ, headers: { ...REQ.headers, authorization: 'Bearer tok' } }, res);
  assert.equal(res.codigo, 200);
  const rpc = chamadas.find(c => c.url.includes('/rpc/criar_pedido_site'));
  assert.equal(rpc.corpo.p_auth_user, 'U9');

  chamadas.length = 0;
  const res2 = resFalsa();
  await handler(REQ, res2);
  const rpc2 = chamadas.find(c => c.url.includes('/rpc/criar_pedido_site'));
  assert.ok(!('p_auth_user' in rpc2.corpo), 'fluxo anônimo não pode mandar p_auth_user');
});

// Sessão do site: liga a visita ao pedido pago no painel de acessos. Medição
// nunca pode derrubar uma compra, então valor inválido vira null.
test('sessão UUID vai para a RPC; valor inválido vira null', async t => {
  const sessao = '8c2f6d1e-0a4b-4f3c-9d55-7b1e2a6c4f90';
  const comSessao = fetchFalso(t);
  await handler({ ...REQ, body: { ...REQ.body, sessao } }, resFalsa());
  assert.equal(comSessao.find(c => c.url.includes('/rpc/criar_pedido_site')).corpo.p_sessao, sessao);

  t.mock.restoreAll();
  const invalida = fetchFalso(t);
  const res = resFalsa();
  await handler({ ...REQ, body: { ...REQ.body, sessao: 'malbe; drop table' } }, res);
  assert.equal(res.codigo, 200, 'sessão inválida não pode derrubar o checkout');
  assert.equal(invalida.find(c => c.url.includes('/rpc/criar_pedido_site')).corpo.p_sessao, null);

  t.mock.restoreAll();
  const sem = fetchFalso(t);
  await handler(REQ, resFalsa());
  assert.equal(sem.find(c => c.url.includes('/rpc/criar_pedido_site')).corpo.p_sessao, null);
});
