/* Pedidos da conta logada: valida o JWT e chama pedidos_da_conta com a
   service role. Só pedidos com conta_id da própria conta (anti-sequestro). */
const { aplicarCors, rpc, usuarioDoToken } = require("./_lib.js");

async function handler(req, res, env = process.env) {
  if (aplicarCors(req, res)) return;
  if (req.method !== "GET") return res.status(405).json({ erro: "Use GET." });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_ANON_KEY) {
    return res.status(500).json({ erro: "Configuração ausente." });
  }
  const token = String((req.headers && req.headers.authorization) || "").replace(/^Bearer /, "");
  const usuario = await usuarioDoToken(token, env);
  if (!usuario) return res.status(401).json({ erro: "Entre na sua conta." });
  const r = await rpc("pedidos_da_conta", { p_user: usuario.id }, env);
  if (!r.ok) return res.status(500).json({ erro: "Não foi possível carregar seus pedidos." });
  return res.status(200).json({ pedidos: r.dados || [] });
}

module.exports = handler;
module.exports.default = handler;
