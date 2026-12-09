// Função de acessos: classificação de origem, resumo do user-agent, filtro de
// bot e o handler que grava a linha anônima no Supabase (sem IP, com cidade
// decodificada dos headers da Vercel).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classificarOrigem, resumirUserAgent, ehBot, montarLinha, handler } = require('../api/acesso.js');

const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const UA_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

test('classificarOrigem reconhece instagram, google, whatsapp, direto e outro', () => {
  assert.equal(classificarOrigem('https://l.instagram.com/?u=x'), 'instagram');
  assert.equal(classificarOrigem('https://www.google.com/'), 'google');
  assert.equal(classificarOrigem('https://api.whatsapp.com/'), 'whatsapp');
  assert.equal(classificarOrigem(''), 'direto');
  assert.equal(classificarOrigem(undefined), 'direto');
  assert.equal(classificarOrigem('https://outro.site/pagina'), 'outro');
});

test('resumirUserAgent separa celular de computador e nomeia o navegador', () => {
  assert.deepEqual(resumirUserAgent(UA_IPHONE), { dispositivo: 'celular', navegador: 'Safari' });
  assert.deepEqual(resumirUserAgent(UA_MAC), { dispositivo: 'computador', navegador: 'Chrome' });
  assert.deepEqual(resumirUserAgent(''), { dispositivo: 'computador', navegador: null });
});

test('ehBot pega crawler e deixa navegador passar', () => {
  assert.equal(ehBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(ehBot(UA_MAC), false);
});

function reqFalso({ corpo, headers = {}, metodo = 'POST' } = {}) {
  return {
    method: metodo,
    headers: {
      origin: 'https://www.malbevinhos.com.br',
      'content-type': 'application/json',
      'user-agent': UA_MAC,
      'x-forwarded-for': '200.100.50.25, 10.0.0.1',
      'x-vercel-ip-city': 'S%C3%A3o%20Paulo',
      'x-vercel-ip-country-region': 'SP',
      'x-vercel-ip-country': 'BR',
      ...headers,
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

const ENV = { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave', ACESSO_SALT: 'sal' };

function fetchFalso(t) {
  const chamadas = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes) => {
    chamadas.push({ url: String(url), opcoes });
    return { ok: true, status: 201, json: async () => null };
  });
  return chamadas;
}

test('montarLinha decodifica a cidade e não guarda IP', () => {
  const linha = montarLinha(reqFalso({ corpo: { tipo: 'pageview', sessao: '00000000-0000-0000-0000-000000000001', referrer: 'https://www.google.com/' } }), ENV);
  assert.equal(linha.cidade, 'São Paulo');
  assert.equal(linha.uf, 'SP');
  assert.equal(linha.pais, 'BR');
  assert.equal(linha.origem, 'google');
  assert.equal(linha.dispositivo, 'computador');
  assert.ok(!JSON.stringify(linha).includes('200.100.50.25'), 'IP vazou para a linha');
});

test('visitante é estável no mesmo dia e muda com o dia', () => {
  const req = reqFalso({ corpo: { tipo: 'pageview' } });
  const a = montarLinha(req, ENV, new Date('2026-12-06T15:00:00Z'));
  const b = montarLinha(req, ENV, new Date('2026-12-06T18:00:00Z'));
  const c = montarLinha(req, ENV, new Date('2026-12-07T15:00:00Z'));
  assert.equal(a.visitante, b.visitante);
  assert.notEqual(a.visitante, c.visitante);
});

test('POST válido grava no Supabase e responde 204', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'carrinho', sessao: '00000000-0000-0000-0000-000000000001', vinho_id: 'alamos-malbec' } }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.ok(chamadas[0].url.endsWith('/rest/v1/acessos_site'));
  const corpo = JSON.parse(chamadas[0].opcoes.body);
  assert.equal(corpo.tipo, 'carrinho');
  assert.equal(corpo.vinho_id, 'alamos-malbec');
  assert.equal(corpo.cidade, 'São Paulo');
});

test('OPTIONS responde e não grava', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ metodo: 'OPTIONS' }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.equal(chamadas.length, 0);
});

test('bot não grava e recebe 204', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'pageview' }, headers: { 'user-agent': 'Googlebot/2.1' } }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.equal(chamadas.length, 0);
});

test('tipo inválido ou corpo sem tipo respondem 400 sem gravar', async t => {
  const chamadas = fetchFalso(t);
  for (const corpo of [{ tipo: 'hack' }, {}, 'não-json']) {
    const res = resFalso();
    await handler(reqFalso({ corpo }), res, ENV);
    assert.equal(res.codigo, 400, `corpo ${JSON.stringify(corpo)} não deu 400`);
  }
  assert.equal(chamadas.length, 0);
});

test('corpo acima de 1 KB responde 413 sem gravar', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'pageview', referrer: 'x'.repeat(2000) } }), res, ENV);
  assert.equal(res.codigo, 413);
  assert.equal(chamadas.length, 0);
});

test('corpo string JSON (beacon text/plain) é aceito e gravado', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: JSON.stringify({ tipo: 'pageview', sessao: '00000000-0000-0000-0000-000000000001' }) }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.equal(chamadas.length, 1);
  assert.equal(JSON.parse(chamadas[0].opcoes.body).tipo, 'pageview');
});

test('corpo string com JSON quebrado responde 400 sem gravar', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: '{quebrado' }), res, ENV);
  assert.equal(res.codigo, 400);
  assert.equal(chamadas.length, 0);
});

test('sem ACESSO_SALT não grava nada (hash sem sal é reversível ao IP)', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'pageview' } }), res, { ...ENV, ACESSO_SALT: undefined });
  assert.equal(res.codigo, 204);
  assert.equal(chamadas.length, 0);
});

test('sessao que não é UUID vira null em vez de estourar o insert', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'pageview', sessao: 'lixo' } }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.equal(JSON.parse(chamadas[0].opcoes.body).sessao, null);
});

test('insert que falha não derruba a resposta', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 500, text: async () => 'erro' }));
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'pageview' } }), res, ENV);
  assert.equal(res.codigo, 204);
});

/* Robô e agente (07/12/2026): agente desconhecido é identificado pelo nome que
   declara, e acesso automatizado de fora do Brasil é marcado. */
const SESSAO = '00000000-0000-0000-0000-000000000001';
const UA_DESCONHECIDO = 'MeuAgenteNovo/2.3';

test('ehBot pega agente de IA e de monitoração sem a palavra bot', () => {
  for (const ua of ['ChatGPT-User/1.0', 'Claude-User/1.0', 'Perplexity-User/1.0',
    'Chrome-Lighthouse', 'python-requests/2.31.0', 'Go-http-client/2.0', 'okhttp/4.9']) {
    assert.equal(ehBot(ua), true, ua);
  }
  assert.equal(ehBot(UA_MAC), false);
});

test('navegador conhecido não tem agente gravado nem vira robô', () => {
  const l = montarLinha(reqFalso({ corpo: { tipo: 'pageview', sessao: SESSAO } }), ENV);
  assert.equal(l.agente, null);
  assert.equal(l.robo, false);
});

test('agente desconhecido de fora do Brasil é robô e tem o nome gravado', () => {
  const req = reqFalso({ corpo: { tipo: 'pageview', sessao: SESSAO },
    headers: { 'user-agent': UA_DESCONHECIDO, 'x-vercel-ip-country': 'US' } });
  const l = montarLinha(req, ENV);
  assert.equal(l.agente, UA_DESCONHECIDO);
  assert.equal(l.robo, true);
});

test('agente desconhecido sem país também é robô', () => {
  const req = reqFalso({ corpo: { tipo: 'pageview', sessao: SESSAO },
    headers: { 'user-agent': UA_DESCONHECIDO, 'x-vercel-ip-country': undefined } });
  assert.equal(montarLinha(req, ENV).robo, true);
});

test('agente desconhecido do Brasil conta como gente', () => {
  const req = reqFalso({ corpo: { tipo: 'pageview', sessao: SESSAO },
    headers: { 'user-agent': UA_DESCONHECIDO, 'x-vercel-ip-country': 'BR' } });
  const l = montarLinha(req, ENV);
  assert.equal(l.agente, UA_DESCONHECIDO);
  assert.equal(l.robo, false);
});

test('user-agent longo é cortado em 200 caracteres', () => {
  const longo = 'Agente/' + 'x'.repeat(500);
  const req = reqFalso({ corpo: { tipo: 'pageview', sessao: SESSAO },
    headers: { 'user-agent': longo, 'x-vercel-ip-country': 'US' } });
  assert.equal(montarLinha(req, ENV).agente.length, 200);
});

/* Navegador dentro de app (Instagram, Facebook, TikTok, Pinterest no iOS) não
   traz token de Safari nem de Chrome. Sem reconhecê-los, `navegador` saía nulo:
   o User-Agent inteiro era gravado (impressão digital de gente real) e, fora do
   Brasil, a visita era marcada como robô. */
const UA_INSTAGRAM_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 302.1.0.35.111 (iPhone14,5; iOS 17_1; pt_BR; pt-BR; scale=3.00; 1170x2532; 123456)';
const UA_FACEBOOK_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.1;FBID/phone;FBLC/pt_BR]';
const UA_TIKTOK_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_32.5.0 JsSdk/2.0 NetType/WIFI BytedanceWebview/d8a21c6';

test('navegador dentro de app é reconhecido, não vira robô nem tem o UA gravado', () => {
  for (const ua of [UA_INSTAGRAM_IOS, UA_FACEBOOK_IOS, UA_TIKTOK_IOS]) {
    const { navegador } = resumirUserAgent(ua);
    assert.ok(navegador, `navegador nulo para ${ua.slice(0, 60)}`);
    const req = reqFalso({ corpo: { tipo: 'pageview', sessao: SESSAO },
      headers: { 'user-agent': ua, 'x-vercel-ip-country': 'US' } });
    const l = montarLinha(req, ENV);
    assert.equal(l.agente, null, 'UA de gente foi gravado');
    assert.equal(l.robo, false, 'visita de gente marcada como robô');
    assert.equal(l.dispositivo, 'celular');
  }
});

// Origem por navegador: dentro do app do Instagram não vem referrer, e a
// visita caía em "direto" mesmo com o app identificado ao lado.
test('sem referrer, o navegador do app diz a origem', () => {
  assert.equal(classificarOrigem('', 'Instagram'), 'instagram');
  assert.equal(classificarOrigem('', 'Facebook'), 'instagram');
  assert.equal(classificarOrigem('', 'TikTok'), 'tiktok');
  assert.equal(classificarOrigem('', 'Pinterest'), 'pinterest');
  assert.equal(classificarOrigem('', 'Chrome'), 'direto');
  assert.equal(classificarOrigem('', null), 'direto');
  // Referrer, quando existe, continua mandando.
  assert.equal(classificarOrigem('https://www.google.com/', 'Instagram'), 'google');
});

const UA_INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 302.0.0.23.113';

test('visita de dentro do Instagram grava origem instagram', () => {
  const linha = montarLinha(reqFalso({ corpo: { tipo: 'pageview' }, headers: { 'user-agent': UA_INSTAGRAM } }), ENV);
  assert.equal(linha.navegador, 'Instagram');
  assert.equal(linha.origem, 'instagram');
  assert.equal(linha.robo, false);
});

test('pedido_whatsapp grava as garrafas e recusa número fora da faixa', () => {
  const linha = montarLinha(reqFalso({ corpo: { tipo: 'pedido_whatsapp', garrafas: 6 } }), ENV);
  assert.equal(linha.tipo, 'pedido_whatsapp');
  assert.equal(linha.garrafas, 6);
  assert.equal(linha.termo, null);
  for (const g of [0, -2, 1000, 'seis', null, 1.5e9]) {
    assert.equal(montarLinha(reqFalso({ corpo: { tipo: 'pedido_whatsapp', garrafas: g } }), ENV).garrafas, null, `garrafas ${g}`);
  }
  assert.equal(montarLinha(reqFalso({ corpo: { tipo: 'pedido_whatsapp', garrafas: 3.7 } }), ENV).garrafas, 3);
});

test('busca grava o termo limpo e corta em 60 caracteres', () => {
  const linha = montarLinha(reqFalso({ corpo: { tipo: 'busca', termo: '  Malbec   argentino \n' } }), ENV);
  assert.equal(linha.termo, 'Malbec argentino');
  assert.equal(linha.garrafas, null);
  const longo = montarLinha(reqFalso({ corpo: { tipo: 'busca', termo: 'a'.repeat(100) } }), ENV);
  assert.equal(longo.termo.length, 60);
});

// O campo de busca é texto livre: de vez em quando entra ali o que a pessoa
// ia mandar no WhatsApp. Isso não pode virar linha na tabela anônima.
test('termo com telefone, e-mail ou CPF não é gravado', () => {
  for (const termo of ['18998154368', '(18) 99815-4368', 'alguem@exemplo.com', '123.456.789-00', 'x']) {
    assert.equal(montarLinha(reqFalso({ corpo: { tipo: 'busca', termo } }), ENV).termo, null, termo);
  }
});

test('busca sem termo aproveitável responde 204 sem gravar', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'busca', termo: 'a' } }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.equal(chamadas.length, 0);
});

test('busca válida grava e responde 204', async t => {
  const chamadas = fetchFalso(t);
  const res = resFalso();
  await handler(reqFalso({ corpo: { tipo: 'busca', termo: 'espumante' } }), res, ENV);
  assert.equal(res.codigo, 204);
  assert.equal(JSON.parse(chamadas[0].opcoes.body).termo, 'espumante');
});
