/* Coleta anônima de acessos do site. O beacon de js/site.js faz POST aqui;
   a linha vai para acessos_site no Supabase com a service role. O IP nunca é
   gravado: vira o hash diário `visitante` (IP+UA+dia+ACESSO_SALT). Bots e
   excesso de eventos respondem 204 sem gravar — beacon não lê resposta.
   Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ACESSO_SALT. */
const crypto = require("node:crypto");
const { aplicarCors } = require("./_lib.js");

const TIPOS = new Set(["pageview", "carrinho", "pedido_whatsapp", "busca"]);
const LIMITE_TERMO = 60;
const LIMITE_CORPO = 1024;
const LIMITE_HORA = 60;

/* Além de bot/crawler/spider, os agentes de IA e de monitoração que não
   carregam a palavra "bot" no nome e por isso passavam limpos. */
const BOT = /bot|crawler|spider|crawling|preview|fetch|scan|curl|wget|httpclient|headless|chatgpt|claude|anthropic|perplexity|gemini|meta-external|bytespider|lighthouse|ptst|uptime|pingdom|statuscake|datadog|python-requests|go-http-client|okhttp|axios|java\/|libwww|postman|insomnia/i;
function ehBot(ua) {
  return BOT.test(String(ua || ""));
}

const ORIGENS = [
  [/instagram/i, "instagram"],
  [/google/i, "google"],
  [/whatsapp|wa\.me/i, "whatsapp"],
  [/facebook|fb\.me/i, "instagram"],
];
/* Navegador dentro de app não manda referrer: quem chega pelo link da bio do
   Instagram cairia em "direto" com `navegador: "Instagram"` gravado ao lado.
   Sem referrer, o próprio app responde de onde a visita veio. */
const ORIGEM_DO_APP = {
  Instagram: "instagram", Facebook: "instagram",
  TikTok: "tiktok", Pinterest: "pinterest",
};
function classificarOrigem(referrer, navegador) {
  const r = String(referrer || "").trim();
  if (!r) return ORIGEM_DO_APP[navegador] || "direto";
  for (const [padrao, nome] of ORIGENS) if (padrao.test(r)) return nome;
  return "outro";
}

const NAVEGADORES = [
  [/edg\//i, "Edge"],
  [/opr\//i, "Opera"],
  [/samsungbrowser/i, "Samsung Internet"],
  [/firefox\//i, "Firefox"],
  [/chrome\//i, "Chrome"],
  [/safari\//i, "Safari"],
  /* Navegador dentro de app: no iOS não traz token de Safari nem de Chrome.
     Precisa ser reconhecido, senão passaria por agente desconhecido — e aí o
     UA de gente real seria gravado e a visita de fora do BR viraria robô. */
  [/instagram/i, "Instagram"],
  [/fban|fbios|fbav/i, "Facebook"],
  [/musical_ly|bytedancewebview|tiktok/i, "TikTok"],
  [/pinterest/i, "Pinterest"],
  [/line\/|snapchat|twitter|micromessenger/i, "app"],
  /* Rede de segurança: tem motor de navegador, então é navegador de alguém. */
  [/applewebkit\/|gecko\//i, "webview"],
];
function resumirUserAgent(ua) {
  const texto = String(ua || "");
  const dispositivo = /mobile|iphone|android|ipad/i.test(texto) ? "celular" : "computador";
  for (const [padrao, nome] of NAVEGADORES) if (padrao.test(texto)) return { dispositivo, navegador: nome };
  return { dispositivo, navegador: null };
}

/* O campo de busca é texto livre: de vez em quando alguém digita ali o que
   ia mandar no WhatsApp. Termo com cara de telefone, e-mail ou CPF não é
   gravado — a tabela precisa seguir anônima. */
const PESSOAL = /@|\d{3}\.?\d{3}\.?\d{3}-?\d{2}|(?:\D*\d){8,}/;
function limparTermo(valor) {
  const termo = String(valor == null ? "" : valor).replace(/\s+/g, " ").trim().slice(0, LIMITE_TERMO);
  if (termo.length < 2 || PESSOAL.test(termo)) return null;
  return termo;
}

/* dia em Brasília, para o hash girar junto com o "hoje" das telas */
function diaBrasil(agora) {
  return agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

/* garrafas do pedido montado: inteiro de 1 a 999, como o carrinho do site */
function garrafasDe(valor) {
  const n = Math.trunc(Number(valor));
  return Number.isFinite(n) && n >= 1 && n <= 999 ? n : null;
}

function decodificar(valor) {
  try { return valor ? decodeURIComponent(valor) : null; } catch (e) { return valor || null; }
}

/* O beacon manda text/plain (tipo safelisted: sem preflight de CORS); o corpo
   chega string e é JSON do mesmo jeito. Inválido devolve null. */
function lerCorpo(req) {
  const bruto = req.body;
  if (bruto && typeof bruto === "object") return bruto;
  if (typeof bruto === "string") {
    try { return JSON.parse(bruto); } catch (e) { return null; }
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function montarLinha(req, env, agora = new Date()) {
  const h = req.headers || {};
  const corpo = lerCorpo(req) || {};
  const ua = h["user-agent"] || "";
  const ip = String(h["x-forwarded-for"] || "").split(",")[0].trim();
  const visitante = crypto.createHash("sha256")
    .update(`${ip}|${ua}|${diaBrasil(agora)}|${env.ACESSO_SALT || ""}`)
    .digest("hex").slice(0, 32);
  const { dispositivo, navegador } = resumirUserAgent(ua);
  const pais = h["x-vercel-ip-country"] || null;
  /* Navegador reconhecido nunca tem o User-Agent gravado: UA completo somado a
     cidade aproximada seria impressão digital de visitante real. Só o agente
     desconhecido é identificado, que é quem a tela precisa nomear. */
  const agente = navegador ? null : String(ua).slice(0, 200) || null;
  /* As duas condições juntas, nunca uma só: brasileiro com VPN mantém
     assinatura de Chrome ou Safari e segue contando como gente. */
  const robo = navegador === null && pais !== "BR";
  return {
    sessao: UUID.test(String(corpo.sessao || "")) ? corpo.sessao : null,
    visitante,
    tipo: corpo.tipo,
    vinho_id: corpo.tipo === "carrinho" ? String(corpo.vinho_id || "") || null : null,
    termo: corpo.tipo === "busca" ? limparTermo(corpo.termo) : null,
    garrafas: corpo.tipo === "pedido_whatsapp" ? garrafasDe(corpo.garrafas) : null,
    referrer: String(corpo.referrer || "").slice(0, 300) || null,
    origem: classificarOrigem(corpo.referrer, navegador),
    dispositivo,
    navegador,
    cidade: decodificar(h["x-vercel-ip-city"]),
    uf: decodificar(h["x-vercel-ip-country-region"]),
    pais,
    agente,
    robo,
  };
}

/* contagem por visitante na hora corrente; memória da instância basta */
let janela = "";
let contagens = new Map();
function estourouLimite(visitante, agora) {
  const chave = agora.toISOString().slice(0, 13);
  if (chave !== janela) { janela = chave; contagens = new Map(); }
  const n = (contagens.get(visitante) || 0) + 1;
  contagens.set(visitante, n);
  return n > LIMITE_HORA;
}

async function handler(req, res, env = process.env) {
  if (aplicarCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return res.status(500).json({ erro: "Configuração ausente." });
  /* Sem sal o hash diário é reversível ao IP por força bruta: melhor perder
     coleta do que gravar pseudo-anônimo. */
  if (!env.ACESSO_SALT) { console.error("acesso: ACESSO_SALT ausente; nada gravado"); return res.status(204).end(); }

  const corpo = lerCorpo(req);
  if (!corpo || !TIPOS.has(corpo.tipo)) return res.status(400).json({ erro: "Tipo inválido." });
  if (JSON.stringify(corpo).length > LIMITE_CORPO) return res.status(413).json({ erro: "Corpo grande demais." });
  if (ehBot((req.headers || {})["user-agent"])) return res.status(204).end();

  const agora = new Date();
  const linha = montarLinha(req, env, agora);
  /* Busca sem termo aproveitável não vira linha: só inflaria a tabela. */
  if (linha.tipo === "busca" && !linha.termo) return res.status(204).end();
  if (estourouLimite(linha.visitante, agora)) return res.status(204).end();

  try {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/acessos_site`, {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(linha),
    });
    if (!r.ok) console.error("acessos_site: insert falhou", r.status, await r.text().catch(() => ""));
  } catch (e) { console.error("acessos_site: insert sem rede", e.message); }
  return res.status(204).end();
}

module.exports = handler;
module.exports.default = handler;
Object.assign(module.exports, { classificarOrigem, resumirUserAgent, ehBot, montarLinha, limparTermo, garrafasDe, handler });
