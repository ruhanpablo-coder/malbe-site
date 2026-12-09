/* Função serverless (Vercel) que confere o estoque no malbê gestão ANTES do
   pedido: o navegador manda os slugs e as quantidades do carrinho e recebe de
   volta o que não cabe. Nada é reservado — o estoque continua sendo validado
   no banco quando o pedido nasce (criar_pedido_site no checkout).

   Resposta: { ok, conferido, faltas: [{ id, nome, disponivel }] }
   - conferido=false quando não deu para perguntar ao gestão; nesse caso o site
     segue o pedido em vez de travar a venda por causa da conferência.
   Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. */

const { rpc, aplicarCors } = require("./_lib.js");

module.exports = async (req, res) => {
  if (aplicarCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });

  const env = process.env;
  const pedido = (req.body && typeof req.body === "object") ? req.body : {};
  const itens = (pedido.itens && typeof pedido.itens === "object" && !Array.isArray(pedido.itens)) ? pedido.itens : {};
  const slugs = Object.keys(itens);
  if (!slugs.length) return res.status(400).json({ erro: "Carrinho vazio." });
  if (slugs.length > 50) return res.status(400).json({ erro: "Carrinho grande demais." });
  for (const slug of slugs) {
    const qtd = itens[slug];
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 999) return res.status(400).json({ erro: "Quantidade inválida." });
  }

  // Sem integração configurada a venda não trava: segue sem conferência.
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(200).json({ ok: true, conferido: false, faltas: [] });
  }

  const r = await rpc("estoque_site", { p_slugs: slugs }, env).catch(() => null);
  const estoque = r && r.ok && r.dados && typeof r.dados === "object" && !Array.isArray(r.dados) ? r.dados : null;
  if (!estoque) return res.status(200).json({ ok: true, conferido: false, faltas: [] });

  const faltas = [];
  for (const slug of slugs) {
    const info = estoque[slug];
    const disponivel = info && Number.isInteger(info.disponivel) ? info.disponivel : 0;
    const nome = info && typeof info.nome === "string" && info.nome ? info.nome : slug;
    if (!info || disponivel < itens[slug]) faltas.push({ id: slug, nome, disponivel });
  }

  return res.status(200).json({ ok: faltas.length === 0, conferido: true, faltas });
};
