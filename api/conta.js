/* Conta do cliente no site: cadastro, login (e-mail ou WhatsApp), renovação,
   reset por e-mail, perfil e endereço. O navegador nunca fala com o banco:
   auth via GoTrue (anon key) e dados via RPCs com a service role.
   Anti-sequestro: perfil/endereço vêm do user_metadata e do cliente VINCULADO
   só no que a própria conta gravou (endereco_da_conta/salvar_endereco_conta).
   Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY. */
const { aplicarCors, rpc, usuarioDoToken } = require("./_lib.js");

const SENHA_MINIMA = 8;
const REDIRECT_RESET = "https://www.malbevinhos.com.br/#redefinir";

function normalizarWhatsapp(texto) {
  let n = String(texto || "").replace(/\D/g, "");
  if (n.startsWith("55") && n.length >= 12 && n.length <= 13) n = n.slice(2);
  return n;
}

function cabecalhosAnon(env) {
  return { apikey: env.SUPABASE_ANON_KEY, "Content-Type": "application/json" };
}

async function gotrue(caminho, corpo, env, cab) {
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1${caminho}`, {
    method: "POST",
    headers: cab || cabecalhosAnon(env),
    body: JSON.stringify(corpo),
  });
  let dados = null;
  try { dados = await r.json(); } catch (e) { /* sem corpo */ }
  return { ok: r.ok, status: r.status, dados };
}

/* Procura a conta pelo WhatsApp normalizado no admin (paginado; base pequena). */
async function emailPorWhatsapp(zap, env) {
  const cab = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` };
  for (let pagina = 1; pagina <= 20; pagina++) {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?page=${pagina}&per_page=200`, { headers: cab });
    if (!r.ok) return null;
    const dados = await r.json().catch(() => null);
    const usuarios = dados?.users || [];
    const achado = usuarios.find(u => normalizarWhatsapp(u.user_metadata?.whatsapp) === zap);
    if (achado) return achado.email || null;
    if (usuarios.length < 200) return null;
  }
  return null;
}

const ERRO_LOGIN = "E-mail, WhatsApp ou senha incorretos.";

async function handler(req, res, env = process.env) {
  if (aplicarCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_ANON_KEY) {
    return res.status(500).json({ erro: "Configuração ausente." });
  }
  const corpo = (req.body && typeof req.body === "object") ? req.body : {};
  const acao = corpo.acao;

  if (acao === "cadastrar") {
    const nome = String(corpo.nome || "").trim();
    const zap = normalizarWhatsapp(corpo.whatsapp);
    const email = String(corpo.email || "").trim().toLowerCase();
    const senha = String(corpo.senha || "");
    if (nome.length < 2) return res.status(400).json({ erro: "Informe seu nome." });
    if (zap.length < 10) return res.status(400).json({ erro: "Informe um WhatsApp válido com DDD." });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ erro: "Informe um e-mail válido." });
    if (senha.length < SENHA_MINIMA) return res.status(400).json({ erro: `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.` });
    const r = await gotrue("/signup", { email, password: senha, data: { origem: "site", nome, whatsapp: zap } }, env);
    if (!r.ok) {
      const ja = /already|registered/i.test(JSON.stringify(r.dados || {}));
      return res.status(400).json({ erro: ja ? "Já existe uma conta com esse e-mail. Use Entrar ou Esqueci a senha." : "Não foi possível criar a conta agora." });
    }
    const userId = r.dados?.user?.id;
    if (userId) await rpc("vincular_conta_site", { p_user: userId, p_nome: nome, p_whatsapp: zap }, env);
    return res.status(200).json({ access_token: r.dados?.access_token || null, refresh_token: r.dados?.refresh_token || null, nome });
  }

  if (acao === "entrar") {
    const login = String(corpo.login || "").trim();
    const senha = String(corpo.senha || "");
    let email = login.toLowerCase();
    const digitos = normalizarWhatsapp(login);
    if (!login.includes("@") && digitos.length >= 10) {
      email = await emailPorWhatsapp(digitos, env);
      if (!email) return res.status(401).json({ erro: ERRO_LOGIN });
    }
    const r = await gotrue("/token?grant_type=password", { email, password: senha }, env);
    if (!r.ok) return res.status(401).json({ erro: ERRO_LOGIN });
    return res.status(200).json({
      access_token: r.dados.access_token,
      refresh_token: r.dados.refresh_token,
      nome: r.dados.user?.user_metadata?.nome || "",
    });
  }

  if (acao === "renovar") {
    const r = await gotrue("/token?grant_type=refresh_token", { refresh_token: String(corpo.refresh_token || "") }, env);
    if (!r.ok) return res.status(401).json({ erro: "Sessão expirada. Entre de novo." });
    return res.status(200).json({ access_token: r.dados.access_token, refresh_token: r.dados.refresh_token, nome: r.dados.user?.user_metadata?.nome || "" });
  }

  if (acao === "recuperar") {
    await gotrue("/recover", { email: String(corpo.email || "").trim().toLowerCase(), gotrue_meta_security: {}, redirect_to: REDIRECT_RESET }, env).catch(() => {});
    // sempre 200: não revela se o e-mail tem cadastro
    return res.status(200).json({ ok: true });
  }

  // daqui para baixo, só com JWT
  const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
  const usuario = await usuarioDoToken(token, env);
  if (!usuario) return res.status(401).json({ erro: "Entre na sua conta." });

  if (acao === "perfil") {
    const endereco = await rpc("endereco_da_conta", { p_user: usuario.id }, env);
    return res.status(200).json({
      nome: usuario.user_metadata?.nome || "",
      whatsapp: usuario.user_metadata?.whatsapp || "",
      email: usuario.email || "",
      endereco: endereco.ok ? (endereco.dados || {}) : {},
    });
  }

  if (acao === "redefinir") {
    const senha = String(corpo.senha || "");
    if (senha.length < SENHA_MINIMA) return res.status(400).json({ erro: `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.` });
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      method: "PUT",
      headers: { ...cabecalhosAnon(env), Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: senha }),
    });
    if (!r.ok) return res.status(400).json({ erro: "Link expirado. Peça a recuperação de novo." });
    return res.status(200).json({ ok: true });
  }

  if (acao === "salvar_endereco") {
    const e = (corpo.endereco && typeof corpo.endereco === "object") ? corpo.endereco : {};
    const limpo = Object.fromEntries(["rua", "numero", "complemento", "bairro", "cidade", "cep"].map(c => [c, String(e[c] || "").slice(0, 120)]));
    const r = await rpc("salvar_endereco_conta", { p_user: usuario.id, p: limpo }, env);
    if (!r.ok) return res.status(500).json({ erro: "Não foi possível salvar o endereço." });
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ erro: "Ação desconhecida." });
}

module.exports = handler;
module.exports.default = handler;
module.exports.handler = handler;
