/* ===== Configuração da loja: edite aqui ===== */
const LOJA = {
  whatsapp: "5518998154368",            // DDI + DDD + número, só dígitos
  instagram: "https://www.instagram.com/malbevinhos01/",
  cidade: "Entregas combinadas pelo WhatsApp",
  destaque: "",                         // id fixo do vinho em destaque; normalmente vazio: o gestão manda `destaque: true` no produtos.json
  aviso: "Espumantes e tintos para as festas: peça pelo WhatsApp e garanta antes do Natal.",   // faixa no topo do site; vazio = sem faixa
  avisoAte: "2026-12-24",               // último dia em que a faixa aparece (AAAA-MM-DD); vazio = sem prazo
  pagamento: "https://malbe-site.vercel.app/api/checkout",   // URL da função de pagamento na Vercel; vazio = sem botão "Pagar online"
  frete: "https://malbe-site.vercel.app/api/frete",           // URL da função de frete (Melhor Envio); vazio = sem cálculo de frete
  estoque: "https://malbe-site.vercel.app/api/estoque",       // URL da função que confere o estoque no gestão; vazio = sem conferência
  vantagens: [
    ["Pedido pelo WhatsApp", "Monte o carrinho e envie a mensagem pronta.", "chat"],
    ["Caixa fechada", "Leve 4 ou 6 garrafas do mesmo vinho.", "caixa"],
    ["Estoque limitado", "Lotes pequenos: acabou, só na próxima leva.", "garrafa"],
  ],
};

/* os vinhos ficam em produtos.json e são editados pelo painel (admin.html) */
let VINHOS = [];
/* ============================================ */

const fotoDe = v => v.foto || "img/marca/simbolo.png";
/* as fotos grandes (700px) só valem no zoom do card; círculo e vitrine usam variantes leves de img/mini e img/m */
const variante = (foto, pasta) => /^img\/[\w.-]+\.(png|jpe?g|webp)$/i.test(foto) ? foto.replace(/^img\//, "img/" + pasta + "/") : foto;
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const brl = v => v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const $ = s => document.querySelector(s);
const waLink = txt => `https://wa.me/${LOJA.whatsapp}${txt ? "?text="+encodeURIComponent(txt) : ""}`;
const guardar = (k,v) => { try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} };
const ler = (k,padrao) => { try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : padrao; }catch(e){ return padrao; } };

/* ===== Acessos anônimos: beacon para o painel do gestão. Sem cookie e sem
   localStorage; a sessão morre com a aba. Falha aqui nunca quebra o site. */
const ACESSO_URL = "https://malbe-site.vercel.app/api/acesso";
/* A sessão também vai no checkout, para o gestão saber qual visita virou
   pedido pago. Mesmo UUID da coleta: morre junto com a aba. */
let sessaoAtual = "";
function sessaoDoSite(){
  if(sessaoAtual) return sessaoAtual;
  try{
    sessaoAtual = sessionStorage.getItem("malbe-sessao") || "";
    if(!sessaoAtual){ sessaoAtual = crypto.randomUUID(); sessionStorage.setItem("malbe-sessao", sessaoAtual); }
  }catch(e){ sessaoAtual = crypto.randomUUID(); }
  return sessaoAtual;
}
function registrarAcesso(tipo, extra){
  try{
    const sessao = sessaoDoSite();
    const json = JSON.stringify({ tipo, sessao, referrer: document.referrer || "", ...extra });
    /* text/plain é tipo safelisted: sem preflight de CORS; a API parseia a string */
    if(!(navigator.sendBeacon && navigator.sendBeacon(ACESSO_URL, new Blob([json], {type:"text/plain"}))))
      fetch(ACESSO_URL, { method:"POST", keepalive:true, headers:{"Content-Type":"text/plain"}, body: json }).catch(()=>{});
  }catch(e){ /* coleta é opcional */ }
}

const ICONE_CARRINHO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17.5" cy="20" r="1.3"/></svg>';
const ICONE_LIXEIRA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 7V5h4v2M6.5 7l.8 12.1a1 1 0 0 0 1 .9h7.4a1 1 0 0 0 1-.9L17.5 7"/></svg>';
const ICONES = {
  chat:'<path d="M4 5h16v11H9l-5 4z"/>',
  caixa:'<path d="M3 8l9-4 9 4v9l-9 4-9-4z"/><path d="M3 8l9 4 9-4M12 12v9"/>',
  garrafa:'<path d="M10 2h4v4l1.5 3v12a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V9L10 6z"/><path d="M8.5 13h7"/>',
};

let carrinho = ler("malbe-carrinho", {});
if(!carrinho || typeof carrinho !== "object" || Array.isArray(carrinho)) carrinho = {};
for(const k of Object.keys(carrinho)){ const q = carrinho[k]; if(!Number.isInteger(q) || q < 1 || q > 999) delete carrinho[k]; }
let filtro = "todos";

/* volta do checkout da InfinitePay: o comprovante chega com transaction_nsu na URL */
if(new URLSearchParams(location.search).get("transaction_nsu")){
  carrinho = {};
  guardar("malbe-carrinho", carrinho);
  LOJA.aviso = "Pagamento recebido! Obrigado pela compra. Vamos combinar a entrega pelo WhatsApp.";
  LOJA.avisoAte = "";
  history.replaceState(null, "", location.pathname);
}

/* textos e links */
/* a faixa inteira abre o WhatsApp: quem clica no convite já cai na conversa */
/* a faixa sai de cena sozinha depois do prazo (data local, formato AAAA-MM-DD) */
if(LOJA.aviso && (!LOJA.avisoAte || new Date().toLocaleDateString("sv-SE") <= LOJA.avisoAte)){
  const a = document.createElement("a");
  a.id = "wa-aviso";
  a.target = "_blank"; a.rel = "noopener";
  const ponto = document.createElement("span");
  ponto.className = "ponto";
  ponto.setAttribute("aria-hidden", "true");
  const convite = document.createElement("span");
  convite.className = "convite";
  convite.append(ponto, document.createTextNode(LOJA.aviso));
  a.append(convite);
  $("#aviso").append(a);
}else{
  $("#aviso").hidden = true;
}
$("#rodape-cidade").textContent = LOJA.cidade;
$("#ano").textContent = new Date().getFullYear();
const ola = "Olá, Malbê! Vim pelo site e queria saber sobre os vinhos.";
["#wa-topo","#wa-rodape","#wa-redes","#wa-flutuante","#wa-aviso"].forEach(s => { const el = $(s); if(el) el.href = waLink(ola); });
$("#ig-rodape").href = $("#ig-redes").href = LOJA.instagram;
$("#vantagens").innerHTML = LOJA.vantagens.map(([t,d,i]) =>
  `<div class="vantagem"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">${ICONES[i]}</svg><div><strong>${t}</strong>${d ? `<span>${d}</span>` : ""}</div></div>`).join("");

/* filtros */
let tipos = ["todos"];
/* "Tinto" -> "Tintos", "Rosé" -> "Rosés", "Vinho Branco" -> "Vinhos Brancos" */
const plural = p => /[szx]$/i.test(p) ? p : /[rn]$/i.test(p) ? p + "es" : /m$/i.test(p) ? p.slice(0, -1) + "ns" : p + "s";
const nomeFiltro = t => t === "todos" ? "Todos" : t.split(" ").map(p => /^(de|da|do|e)$/i.test(p) ? p : plural(p)).join(" ");
/* o vinho do card de destaque, escolhido uma vez e reusado pelos círculos */
const vinhoDestaque = () => {
  const tem = v => v.disponivel !== false;
  return VINHOS.find(x => x.destaque && tem(x)) || VINHOS.find(x => x.id === LOJA.destaque && tem(x)) || VINHOS.find(x => tem(x) && x.foto) || VINHOS.find(tem);
};
/* cada categoria mostra a garrafa de um vinho daquele tipo — nunca a que já está no destaque */
const fotoTipo = t => {
  const destacado = (vinhoDestaque() || {}).id;
  const c = VINHOS.filter(v => v.tipo === t && v.foto);
  return ((c.find(v => v.disponivel !== false && v.id !== destacado) || c.find(v => v.id !== destacado) || c.find(v => v.disponivel !== false) || c[0]) || {}).foto;
};
/* "Todos" junta uma garrafa de cada tipo (até três) */
/* marca a linha quando ela transborda, para o desvanecido da borda aparecer */
function medirRolagem(){
  const el = $("#filtros");
  const rola = el.scrollWidth - el.clientWidth > 4;
  el.classList.toggle("rolavel", rola);
  el.classList.toggle("no-fim", rola && el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
}
$("#filtros").addEventListener("scroll", medirRolagem, {passive: true});
addEventListener("resize", medirRolagem);
function desenharFiltros(){
  $("#filtros").removeAttribute("aria-busy");
  $("#filtros").hidden = false;
  $("#filtros").innerHTML = tipos.map(t => {
    const fotos = (t === "todos" ? tipos.slice(1, 4).map(fotoTipo) : [fotoTipo(t)]).filter(Boolean);
    const img = fotos.length ? fotos.map(f => `<img src="${esc(variante(f, "mini"))}" alt="" loading="lazy" decoding="async">`).join("") : `<img class="selo" src="img/marca/simbolo.png" alt="">`;
    return `<button class="filtro" data-t="${esc(t)}" aria-pressed="${t===filtro}"><span class="circulo${fotos.length > 1 ? " trio" : ""}">${img}</span>${esc(nomeFiltro(t))}</button>`;
  }).join("");
  medirRolagem();
}

/* vinho em destaque no topo: o marcado no gestão (destaque no produtos.json), senão a configuração, senão o primeiro disponível com foto */
function desenharDestaque(){
  $("#destaque").classList.remove("esqueleto");
  $("#destaque").removeAttribute("aria-busy");
  const v = vinhoDestaque();
  if(!v){ $("#destaque").hidden = true; $(".topo-abertura").classList.add("sem-destaque"); return; }
  const qtd = carrinho[v.id] || 0;
  $("#destaque").hidden = false;
  $(".topo-abertura").classList.remove("sem-destaque");
  $("#destaque").innerHTML = `<div class="foto"><img src="${esc(variante(fotoDe(v), "m"))}" alt="Garrafa de ${esc(v.nome)}" decoding="async" fetchpriority="high"></div>
    <div>
      <span class="etiqueta">Destaque</span>
      <span class="vinicola">${esc(v.vinicola)}</span>
      <h2>${esc(v.nome)}</h2>
      <span class="uva">${esc(v.uva)}</span>
      ${v.descricao ? `<p class="desc" title="Toque para ler tudo">${esc(v.descricao)}</p>` : ""}
      <div class="preco">${v.preco ? brl(v.preco) : "Preço sob consulta"}</div>
      <div class="preco-caixa">${v.preco ? `Caixa com ${v.caixa}: ${brl(v.preco*v.caixa)}` : `Caixa com ${v.caixa} garrafas`}</div>
      <button class="add ${qtd?"no-carrinho":""}" data-id="${esc(v.id)}">${ICONE_CARRINHO}${qtd ? `No carrinho (${qtd})` : "Adicionar"}</button>
    </div>`;
}
$("#destaque").addEventListener("click", e => {
  const b = e.target.closest(".add");
  if(b){ adicionar(b.dataset.id); return; }
  const d = e.target.closest(".desc");
  if(d) d.classList.toggle("aberta");
});
$("#filtros").addEventListener("click", e => {
  const b = e.target.closest("button");
  if(!b) return;
  filtro = b.dataset.t;
  desenharFiltros(); desenharGrade();
  /* a vitrine começa no título: o filtro escolhido continua à vista */
  $("#vinhos").scrollIntoView({block:"start"});
});

/* vitrine */
const semAcento = s => s.normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
/* selo de doçura: iniciante decide por doce vs seco antes de decidir por uva */
const docura = v => /demi.sec/i.test(`${v.nome} ${v.uva}`) ? "Demi-sec" : /doce/i.test(`${v.nome} ${v.uva} ${v.descricao}`) ? "Doce" : "";
function desenharGrade(){
  $("#grade").removeAttribute("aria-busy");
  const q = semAcento($("#busca").value.trim());
  const lista = VINHOS.filter(v => (filtro==="todos" || v.tipo===filtro) && (!q || semAcento(`${v.nome} ${v.vinicola} ${v.uva} ${v.tipo}`).includes(q)));
  /* a vitrine diz o que está mostrando e quantos sobraram */
  const recortada = !!q || filtro !== "todos";
  $("#titulo-vitrine").textContent = q ? "Resultados da busca" : filtro === "todos" ? "Nossos vinhos" : nomeFiltro(filtro);
  $("#resumo-vitrine").textContent = !VINHOS.length ? "" : recortada ? `${lista.length} de ${VINHOS.length} rótulos` : `${VINHOS.length} ${VINHOS.length === 1 ? "rótulo" : "rótulos"}`;
  $("#limpar-filtro").hidden = !recortada;
  $("#grade").innerHTML = lista.length ? lista.map(v => {
    const qtd = carrinho[v.id] || 0;
    const tem = v.disponivel !== false;
    return `<article class="produto${tem ? "" : " indisponivel"}">
      <div class="foto"><span class="selo-tipo">${tem ? esc(v.tipo) : "Indisponível"}</span>${tem && docura(v) ? `<span class="selo-doce">${docura(v)}</span>` : ""}<img src="${esc(variante(fotoDe(v), "m"))}" alt="${v.foto ? "Garrafa de "+esc(v.nome) : "Foto em breve"}" loading="lazy" decoding="async" class="${v.foto?"":"sem-foto"}"></div>
      <div class="info">
        <span class="vinicola">${esc(v.vinicola)}</span>
        <h3>${esc(v.nome)}</h3>
        <span class="uva">${esc(v.uva)}</span>
        ${v.descricao ? `<p class="desc" title="Toque para ler tudo">${esc(v.descricao)}</p>` : ""}
        <div class="precos">
          <div class="preco">${v.preco ? brl(v.preco) : "Preço sob consulta"}</div>
          <div class="preco-caixa">${v.preco ? `Caixa com ${v.caixa||6}: ${brl(v.preco*(v.caixa||6))}` : `Caixa com ${v.caixa||6} garrafas`}</div>
        </div>
        ${tem ? `<button class="add ${qtd?"no-carrinho":""}" data-id="${esc(v.id)}">${ICONE_CARRINHO}${qtd ? `No carrinho (${qtd})` : "Adicionar"}</button>` : `<button class="add" disabled>Indisponível</button>`}
      </div>
    </article>`;
  }).join("") : `<div class="vazio">Nenhum vinho encontrado para essa busca. Tente o nome da uva ou da vinícola.</div>`;
}
/* a vitrine só rola para a busca quando ela começa, não a cada tecla */
let buscavaAntes = false;
/* O termo só é registrado depois que a pessoa para de digitar: a cada tecla
   mandaria "m", "ma", "mal"… e estouraria o limite de eventos por hora. O
   mesmo termo não repete na sessão. */
const TEMPO_BUSCA = 1200;
let relogioBusca = 0;
const termosEnviados = new Set();
function registrarBusca(){
  const termo = $("#busca").value.replace(/\s+/g, " ").trim().slice(0, 60);
  if(termo.length < 2) return;
  const chave = termo.toLowerCase();
  if(termosEnviados.has(chave)) return;
  termosEnviados.add(chave);
  registrarAcesso("busca", { termo });
}
$("#busca").addEventListener("input", () => {
  desenharGrade();
  const buscando = !!$("#busca").value;
  if(buscando && !buscavaAntes) $("#vinhos").scrollIntoView({block:"start"});
  buscavaAntes = buscando;
  clearTimeout(relogioBusca);
  relogioBusca = setTimeout(registrarBusca, TEMPO_BUSCA);
});
$("#limpar-filtro").addEventListener("click", () => {
  filtro = "todos";
  $("#busca").value = "";
  buscavaAntes = false;
  desenharFiltros(); desenharGrade();
});
$("#grade").addEventListener("click", e => {
  const r = e.target.closest("[data-recarregar]");
  if(r){ location.reload(); return; }
  const b = e.target.closest(".add");
  if(b){ adicionar(b.dataset.id); return; }
  const d = e.target.closest(".desc");
  if(d) d.classList.toggle("aberta");
});

/* carrinho */
/* total só aparece se todos os vinhos do pedido tiverem preço */
const comprar = id => VINHOS.some(v => v.id===id && v.disponivel !== false);
function totalPedido(ids){
  const vs = ids.map(id => VINHOS.find(v => v.id===id)).filter(Boolean);
  if(vs.some(v => !v.preco)) return null;
  return vs.reduce((s,v) => s + v.preco*carrinho[v.id], 0);
}
function mudar(id, d){
  if(!comprar(id) && d > 0) return;
  carrinho[id] = Math.min(999, Math.max(0, (carrinho[id]||0) + d));
  if(!carrinho[id]) delete carrinho[id];
  guardar("malbe-carrinho", carrinho);
  limparFrete();   /* o peso mudou: a cotação anterior não vale mais */
  agendarConferencia();   /* e o estoque precisa ser conferido de novo */
  desenharCarrinho(); desenharGrade(); desenharDestaque();
}
/* abre o carrinho só na primeira garrafa: quem monta um pedido maior não precisa
   fechar o painel entre um clique e outro — o contador do topo e o próprio botão
   ("No carrinho (2)") já confirmam que entrou */
function adicionar(id){
  const primeira = !Object.keys(carrinho).length;
  registrarAcesso("carrinho", { vinho_id: id });
  mudar(id, 1);
  if(primeira) abrir();
}
/* ===== Estoque no gestão =====
   produtos.json só diz se o vinho está à venda; quantas garrafas sobraram vive
   no malbê gestão. Antes de abrir o WhatsApp ou o pagamento a gente pergunta
   se o pedido cabe. A conferência também roda sozinha quando o carrinho muda,
   para a resposta já estar pronta no clique. Nada fica reservado: o estoque é
   validado de novo no banco quando o pedido nasce (criar_pedido_site). */
const itensDoCarrinho = () => Object.keys(carrinho).filter(comprar);
const chaveCarrinho = () => itensDoCarrinho().sort().map(id => `${id}:${carrinho[id]}`).join("|");
let estoqueChave = "";    /* carrinho já conferido; vazio = conferência pendente */
let estoqueFaltas = [];   /* [{ id, nome, disponivel }] da última conferência */
let estoqueRelogio = 0;

/* [] = cabe · lista = falta garrafa · null = não deu para conferir */
async function perguntarEstoque(ids){
  if(!LOJA.estoque || !ids.length) return [];
  const r = await fetch(LOJA.estoque, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({ itens: Object.fromEntries(ids.map(id => [id, carrinho[id]])) }),
  }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  /* sem rede ou função fora do ar: a venda segue, o banco confere depois */
  if(!r || !r.ok || !d.conferido) return null;
  return Array.isArray(d.faltas) ? d.faltas : [];
}

async function conferirEstoque(){
  const chave = chaveCarrinho();
  if(!chave){ estoqueChave = ""; estoqueFaltas = []; mostrarFaltas(); return []; }
  const faltas = await perguntarEstoque(itensDoCarrinho());
  /* o carrinho mudou durante a consulta: a resposta velha não vale */
  if(chave !== chaveCarrinho()) return estoqueFaltas;
  estoqueChave = faltas === null ? "" : chave;
  estoqueFaltas = faltas || [];
  mostrarFaltas();
  return faltas;
}

function agendarConferencia(){
  estoqueChave = "";
  clearTimeout(estoqueRelogio);
  estoqueRelogio = setTimeout(conferirEstoque, 600);
}

/* o aviso fica no rodapé, encostado nos botões, e marca os itens que faltam */
function mostrarFaltas(){
  const el = $("#estoque-aviso");
  if(!el) return;
  for(const item of document.querySelectorAll("#itens .item")){
    const falta = estoqueFaltas.find(f => f.id === item.dataset.item);
    item.classList.toggle("em-falta", !!falta);
    const antigo = item.querySelector(".alerta");
    if(antigo) antigo.remove();
    if(!falta) continue;
    const span = document.createElement("span");
    span.className = "alerta";
    span.textContent = falta.disponivel === 1 ? "Só resta 1" : falta.disponivel ? `Só restam ${falta.disponivel}` : "Esgotado por enquanto";
    item.querySelector(".nome").append(span);
  }
  if(!estoqueFaltas.length){ el.hidden = true; el.innerHTML = ""; return; }
  const linha = f => `<li><strong>${esc(f.nome)}</strong> — ${f.disponivel === 1 ? "resta 1 garrafa" : f.disponivel ? `restam ${f.disponivel} garrafas` : "esgotado por enquanto"}</li>`;
  el.hidden = false;
  el.innerHTML = `<strong>O estoque mudou</strong><ul>${estoqueFaltas.map(linha).join("")}</ul>
    <button type="button" id="ajustar-estoque">Ajustar o pedido</button>`;
}

/* um clique conserta o carrinho: cada vinho cai para o que ainda tem */
$("#estoque-aviso").addEventListener("click", e => {
  if(!e.target.closest("#ajustar-estoque")) return;
  for(const f of estoqueFaltas){
    if(f.disponivel > 0) carrinho[f.id] = f.disponivel; else delete carrinho[f.id];
  }
  guardar("malbe-carrinho", carrinho);
  estoqueFaltas = [];
  limparFrete();
  desenharCarrinho(); desenharGrade(); desenharDestaque();
  agendarConferencia();
});

/* true = pode seguir. Confere na hora se a resposta não estiver fresca. */
async function estoqueLiberado(botao){
  if(estoqueChave === chaveCarrinho()){
    if(!estoqueFaltas.length) return true;
    mostrarFaltas();
    $("#estoque-aviso").scrollIntoView({ block: "nearest" });
    return false;
  }
  const rotulo = botao.innerHTML;
  botao.disabled = true;
  botao.textContent = "Conferindo o estoque…";
  const faltas = await conferirEstoque();
  botao.innerHTML = rotulo;
  botao.disabled = !itensDoCarrinho().length;
  if(faltas && faltas.length){ $("#estoque-aviso").scrollIntoView({ block: "nearest" }); return false; }
  return true;
}

function desenharCarrinho(){
  const ids = Object.keys(carrinho).filter(comprar);
  const total = totalPedido(ids);
  const garrafas = ids.reduce((s,id) => s + carrinho[id], 0);
  /* a conversão real do site: o pedido montado que abre a conversa */
  registrarAcesso("pedido_whatsapp", { garrafas });
  $("#contador").textContent = garrafas;
  $("#abrir-carrinho").setAttribute("aria-label", garrafas ? `Abrir carrinho, ${garrafas} ${garrafas === 1 ? "garrafa" : "garrafas"}` : "Abrir carrinho, vazio");
  $("#resumo-itens").textContent = garrafas ? `${garrafas} ${garrafas === 1 ? "garrafa" : "garrafas"}` : "Carrinho vazio";
  /* carrinho vazio não mostra formulário, total nem botão desligado: só o caminho de volta */
  const vazio = !ids.length;
  $("#frete").hidden = vazio || !LOJA.frete;
  $("#dados").hidden = vazio;
  $("#rodape-pedido").hidden = vazio;
  const totalFinal = total === null ? null : total + (freteEscolhido ? freteEscolhido.valor : 0);
  const valor = !ids.length ? "—" : totalFinal === null ? "Sob consulta" : brl(totalFinal);
  /* com frete escolhido o rodapé abre a conta em vez de encaixar "com frete" no número */
  const linhas = freteEscolhido && total !== null ? [
    `<div class="linha"><span>Vinhos</span><span>${brl(total)}</span></div>`,
    `<div class="linha"><span>Frete · ${esc(freteEscolhido.servico)}</span><span>${brl(freteEscolhido.valor)}</span></div>`,
  ] : [];
  $("#resumo").innerHTML = linhas.join("") + `<div class="total"><span>Total</span><span id="total">${esc(valor)}</span></div>`;
  $("#enviar").disabled = !ids.length;
  /* pagar online exige que todo item do pedido tenha preço */
  $("#pagar").disabled = !ids.length || total === null;
  $("#itens").innerHTML = ids.length ? ids.map(id => {
    const v = VINHOS.find(x => x.id===id);
    const q = carrinho[id];
    return `<div class="item" data-item="${esc(id)}">
      <img src="${esc(variante(fotoDe(v), "mini"))}" alt="" loading="lazy">
      <div class="nome">
        <span class="vinicola">${esc(v.vinicola)}</span>
        <strong>${esc(v.nome)}</strong>
        <small>${v.preco ? brl(v.preco)+" a garrafa" : "Preço sob consulta"}</small>
        <button class="remover" type="button" data-remover="${esc(id)}" aria-label="Tirar ${esc(v.nome)} do pedido">${ICONE_LIXEIRA}Remover</button>
      </div>
      <div class="controle">
        <div class="qtd"><button data-id="${esc(id)}" data-d="-1" aria-label="Tirar uma garrafa de ${esc(v.nome)}">−</button><span>${q}</span><button data-id="${esc(id)}" data-d="1" aria-label="Adicionar uma garrafa de ${esc(v.nome)}">+</button></div>
        ${v.preco ? `<span class="soma">${brl(v.preco * q)}</span>` : ""}
      </div>
    </div>`;
  }).join("") : `<div class="carrinho-vazio"><span class="simbolo">${ICONE_CARRINHO}</span><strong>Seu carrinho está vazio</strong>Escolha um vinho na vitrine para começar o pedido.<button type="button" id="ir-vitrine">Ver os vinhos</button></div>`;
  mostrarFaltas();
}
$("#itens").addEventListener("click", e => {
  const b = e.target.closest("button[data-d]");
  if(b){ mudar(b.dataset.id, +b.dataset.d); return; }
  const r = e.target.closest("button[data-remover]");
  if(r){ mudar(r.dataset.remover, -(carrinho[r.dataset.remover] || 0)); return; }
  if(e.target.closest("#ir-vitrine")) verVitrine();
});
/* volta para a vitrine sem perder o que já está no carrinho */
function verVitrine(){ fechar(); $("#vinhos").scrollIntoView({ behavior: "smooth", block: "start" }); }
$("#continuar").addEventListener("click", verVitrine);

/* painel aberto: a página atrás não rola nem recebe Tab (o fundo fica de fora para
   continuar fechando no clique) */
function abrir(){ $("#carrinho").classList.add("aberto"); $("#fundo").classList.add("aberto"); $("#carrinho").removeAttribute("aria-hidden"); $("#carrinho").removeAttribute("inert"); document.documentElement.classList.add("travado"); travarFora("carrinho", "fundo"); $("#fechar-carrinho").focus(); if(estoqueChave !== chaveCarrinho()) conferirEstoque(); }
function fechar(){ $("#carrinho").classList.remove("aberto"); $("#fundo").classList.remove("aberto"); $("#carrinho").setAttribute("aria-hidden","true"); $("#carrinho").setAttribute("inert",""); document.documentElement.classList.remove("travado"); soltarFora("carrinho", "fundo"); $("#abrir-carrinho").focus(); }
$("#abrir-carrinho").addEventListener("click", abrir);
$("#fechar-carrinho").addEventListener("click", fechar);
$("#fundo").addEventListener("click", fechar);
document.addEventListener("keydown", e => { if(e.key==="Escape" && $("#carrinho").classList.contains("aberto")) fechar(); });

/* o aviso de idade segura o Tab dentro do diálogo enquanto estiver aberto */
document.addEventListener("keydown", e => {
  if(e.key !== "Tab" || $("#idade").hidden) return;
  const focos = [$("#sou-maior"), $("#idade .sair")];
  const i = focos.indexOf(document.activeElement);
  e.preventDefault();
  focos[e.shiftKey ? (i <= 0 ? focos.length - 1 : i - 1) : (i === focos.length - 1 ? 0 : i + 1)].focus();
});

$("#nome").value = ler("malbe-nome", "");
$("#telefone").value = ler("malbe-telefone", "");
/* erro de formulário mostrado dentro do carrinho, junto dos campos */
function avisoForm(msg, campo){
  const p = $("#form-erro");
  p.textContent = msg || "";
  p.hidden = !msg;
  if(campo) campo.focus();
}
/* nome e WhatsApp são obrigatórios para pagar online; devolve null se faltar */
function contato(){
  avisoForm("");
  const nome = $("#nome").value.trim();
  const telefone = $("#telefone").value.trim();
  guardar("malbe-nome", nome); guardar("malbe-telefone", telefone);
  if(nome.length < 2){ avisoForm("Informe seu nome para continuar.", $("#nome")); return null; }
  const digitos = telefone.replace(/\D/g, "");
  if(digitos.length < 10 || digitos.length > 13){ avisoForm("Informe seu WhatsApp com DDD para combinar a entrega.", $("#telefone")); return null; }
  return { nome, telefone };
}
function mensagemPedido(ids){
  const nome = $("#nome").value.trim();
  guardar("malbe-nome", nome);
  const linhas = ids.map(id => {
    const v = VINHOS.find(x=>x.id===id), q = carrinho[id];
    return `▫️ ${q}x ${v.nome}${v.preco ? `\n      ${brl(v.preco)} cada · subtotal ${brl(v.preco*q)}` : `\n      preço sob consulta`}`;
  });
  const total = totalPedido(ids);
  const garrafas = ids.reduce((s,id) => s + carrinho[id], 0);
  /* a conversão real do site: o pedido montado que abre a conversa */
  registrarAcesso("pedido_whatsapp", { garrafas });
  return [
    `🍷 *Novo pedido · Malbê Vinhos*`,
    ``,
    `Olá, Malbê! 👋${nome ? ` Sou *${nome}*.` : ""}`,
    `Quero fazer este pedido:`,
    ``,
    `🛒 *Itens*`,
    ...linhas,
    ``,
    `📦 ${garrafas} ${garrafas === 1 ? "garrafa" : "garrafas"}`,
    /* o frete escolhido e o endereço vão junto: a conversa já começa resolvida */
    ...(freteEscolhido ? [`🚚 ${freteEscolhido.servico} · ${brl(freteEscolhido.valor)}`] : []),
    ...(freteEscolhido && enderecoDigitado() ? [`📍 ${enderecoDigitado()}`] : []),
    total === null ? `💰 *Total:* a confirmar (há item sob consulta)`
      : freteEscolhido ? `💰 *Total: ${brl(total + freteEscolhido.valor)}* (vinhos ${brl(total)} + frete ${brl(freteEscolhido.valor)})`
      : `💰 *Total: ${brl(total)}*`,
    ``,
    `✅ Podem confirmar a forma de pagamento e a entrega?`,
  ].join("\n");
}

$("#enviar").addEventListener("click", async () => {
  const ids = itensDoCarrinho();
  if(!ids.length) return;
  /* conferência já pronta: o clique ainda vale para abrir aba nova. Depois de
     um await o bloqueador de pop-up barra, então aí a conversa abre na mesma
     aba — o carrinho fica guardado e a pessoa volta com ele montado. */
  const fresco = estoqueChave === chaveCarrinho();
  if(!await estoqueLiberado($("#enviar"))) return;
  const msg = mensagemPedido(itensDoCarrinho());
  if(fresco) window.open(waLink(msg), "_blank", "noopener");
  else location.href = waLink(msg);
});

/* pagamento online: a função na Vercel cria o link na InfinitePay com os preços do servidor */
if(LOJA.pagamento){
  const botao = $("#pagar");
  botao.hidden = false;
  const rotulo = botao.innerHTML;
  botao.addEventListener("click", async () => {
    const ids = Object.keys(carrinho).filter(comprar);
    if(!ids.length) return;
    const c = contato();
    if(!c) return;
    if(!await estoqueLiberado(botao)) return;
    const corpo = { itens: Object.fromEntries(ids.map(id => [id, carrinho[id]])), nome: c.nome, telefone: c.telefone, sessao: sessaoDoSite() };
    if(freteEscolhido){
      const endereco = enderecoEntrega();
      if(!endereco) return;
      corpo.frete = freteEscolhido.servico;
      corpo.cep = $("#cep").value.replace(/\D/g, "");
      corpo.endereco = endereco;
    }
    botao.disabled = true;
    botao.textContent = "Gerando pagamento…";
    /* logado, o pedido ganha dono (Meus pedidos); tokenConta é declarado abaixo (função içada) */
    const tokenPagamento = typeof tokenConta === "function" ? await tokenConta().catch(() => null) : null;
    const r = await fetch(LOJA.pagamento, {
      method: "POST",
      headers: {"Content-Type": "application/json", ...(tokenPagamento ? { Authorization: "Bearer " + tokenPagamento } : {})},
      body: JSON.stringify(corpo),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if(r && r.ok && d.url){ location.href = d.url; return; }
    botao.innerHTML = rotulo;
    botao.disabled = false;
    avisoForm(d.erro || "Não deu para gerar o pagamento agora. Tente de novo ou peça pelo WhatsApp.");
  });
}

/* frete: a função na Vercel cota no Melhor Envio com peso e medidas do servidor.
   A opção escolhida entra no total e vai junto no pagamento online (o servidor
   recota — o navegador só diz qual serviço quer); endereço vira obrigatório. */
if(LOJA.frete){
  $("#frete").hidden = false;
  const campo = $("#cep"), saida = $("#frete-opcoes"), botao = $("#calcular-frete");
  let opcoes = [];
  campo.value = ler("malbe-cep", "");
  campo.addEventListener("input", () => {
    const d = campo.value.replace(/\D/g, "").slice(0, 8);
    campo.value = d.length > 5 ? `${d.slice(0,5)}-${d.slice(5)}` : d;
    limparFrete(); desenharCarrinho();
  });
  const enderecoGuardado = ler("malbe-endereco", {});
  for(const k of ["rua","numero","complemento","bairro","cidade"]){
    if(typeof enderecoGuardado[k] === "string") $("#"+k).value = enderecoGuardado[k];
  }
  saida.addEventListener("change", e => {
    const n = +e.target.value;
    freteEscolhido = opcoes[n] || null;
    $("#endereco").hidden = !freteEscolhido;
    desenharCarrinho();
  });
  botao.addEventListener("click", async () => {
    const cep = campo.value.replace(/\D/g, "");
    if(cep.length !== 8){ saida.textContent = "Digite um CEP válido."; return; }
    const ids = Object.keys(carrinho).filter(comprar);
    if(!ids.length){ saida.textContent = "Adicione um vinho ao carrinho primeiro."; return; }
    guardar("malbe-cep", campo.value);
    botao.disabled = true;
    saida.textContent = "Calculando…";
    const r = await fetch(LOJA.frete, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({ cep, itens: Object.fromEntries(ids.map(id => [id, carrinho[id]])) }),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    botao.disabled = false;
    if(r && r.ok && Array.isArray(d.opcoes) && d.opcoes.length){
      opcoes = d.opcoes;
      saida.innerHTML = d.opcoes.map((o, n) =>
        `<label class="frete-opcao"><span><input type="radio" name="frete-opcao" value="${n}"> ${esc(o.servico)}${o.prazo_dias ? ` · até ${o.prazo_dias} dias úteis` : ""}</span><span>${brl(o.valor)}</span></label>`
      ).join("") + `<label class="frete-opcao"><span><input type="radio" name="frete-opcao" value="-1" checked> Combinar a entrega pelo WhatsApp</span><span></span></label>`;
    } else {
      opcoes = [];
      saida.textContent = d.aviso || d.erro || "Não deu para cotar agora. Combine a entrega pelo WhatsApp.";
    }
  });
}
/* opção de frete escolhida ({ servico, valor }) ou null = combinar pelo WhatsApp */
let freteEscolhido = null;
function limparFrete(){
  freteEscolhido = null;
  const saida = $("#frete-opcoes");
  if(saida && saida.querySelector("input")) saida.innerHTML = "";
  const be = $("#endereco");
  if(be) be.hidden = true;
}
/* endereço do jeito que está nos campos, em uma linha; vazio se não tem rua */
function enderecoDigitado(){
  const v = id => ($("#"+id) ? $("#"+id).value.trim() : "");
  if(!v("rua")) return "";
  return [[v("rua"), v("numero")].filter(Boolean).join(", "), v("complemento"), v("bairro"), v("cidade")].filter(Boolean).join(" · ");
}

/* endereço de entrega obrigatório quando há frete; devolve null se faltar algo */
function enderecoEntrega(){
  const pegar = id => $("#"+id).value.trim();
  const endereco = { rua: pegar("rua"), numero: pegar("numero"), complemento: pegar("complemento"), bairro: pegar("bairro"), cidade: pegar("cidade") };
  guardar("malbe-endereco", endereco);
  for(const [k, rotulo] of [["rua","a rua"],["numero","o número"],["bairro","o bairro"],["cidade","a cidade"]]){
    if(!endereco[k]){ avisoForm(`Informe ${rotulo} para a entrega.`, $("#"+k)); return null; }
  }
  return endereco;
}

/* aviso de idade: enquanto está aberto, o resto da página não rola nem recebe foco */
const jaInerte = new Set();
function travarFora(...fora){
  for(const el of document.body.children){
    if(fora.includes(el.id)) continue;
    if(el.hasAttribute("inert")) jaInerte.add(el); else el.setAttribute("inert", "");
  }
}
function soltarFora(...fora){
  for(const el of document.body.children){
    if(fora.includes(el.id) || jaInerte.has(el)) continue;
    el.removeAttribute("inert");
  }
  jaInerte.clear();
}
if(!ler("malbe-maior", false)){
  $("#idade").hidden = false;
  document.documentElement.classList.add("travado");
  travarFora("idade");
  $("#sou-maior").focus();
}
$("#sou-maior").addEventListener("click", () => {
  guardar("malbe-maior", true);
  $("#idade").hidden = true;
  document.documentElement.classList.remove("travado");
  soltarFora("idade");
  /* quem usa teclado ou leitor de tela entra na loja pelo começo, não solto no body */
  $("#titulo-abertura").focus();
});
/* "não, sair": volta para onde a pessoa estava, em vez de jogá-la num buscador */
$("#nao-sou-maior").addEventListener("click", e => {
  if(history.length > 1 && document.referrer){ e.preventDefault(); history.back(); }
});

/* foto nova, ainda sem variante leve em img/mini ou img/m: usa o arquivo original */
document.addEventListener("error", e => {
  const img = e.target;
  if(img.tagName !== "IMG") return;
  const m = (img.getAttribute("src") || "").match(/^img\/(?:mini|m)\/(.+)$/);
  if(m) img.src = "img/" + m[1];
}, true);

/* fotos quadradas (da Mistral) ganham zoom para a garrafa ocupar o card */
document.addEventListener("load", e => {
  const img = e.target;
  if(img.tagName === "IMG" && img.closest(".produto .foto, .filtro .circulo, .destaque .foto") && img.naturalWidth / img.naturalHeight > .8) img.classList.add("quadrada");
}, true);

/* garante tipos certos: texto vira texto, preço e caixa viram número (ou somem) */
function limpar(v){
  const txt = x => typeof x === "string" ? x : "";
  const preco = typeof v.preco === "number" && Number.isFinite(v.preco) && v.preco > 0 ? v.preco : null;
  const caixa = Number.isInteger(v.caixa) && v.caixa > 0 && v.caixa <= 24 ? v.caixa : 6;
  const foto = /^(img\/[\w.-]+|https:\/\/cdn\.mistral\.com\.br\/[\w./-]+)$/.test(txt(v.foto)) ? v.foto : "";
  return { id: txt(v.id), nome: txt(v.nome), vinicola: txt(v.vinicola), uva: txt(v.uva), tipo: txt(v.tipo) || "Vinho",
           descricao: txt(v.descricao), preco, caixa, foto, disponivel: v.disponivel !== false, destaque: v.destaque === true };
}

/* carrega os vinhos ativos de produtos.json; no-cache revalida (304) em vez de baixar de novo toda vez */
fetch("produtos.json", {cache: "no-cache"})
  .then(r => { if(!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => {
    VINHOS = (Array.isArray(d.produtos) ? d.produtos : []).filter(v => v && v.ativo !== false).map(limpar).filter(v => v.id && v.nome);
    VINHOS.sort((a, b) => (b.disponivel !== false) - (a.disponivel !== false));
    tipos = ["todos", ...new Set(VINHOS.map(v => v.tipo))];
    desenharFiltros(); desenharGrade(); desenharCarrinho(); desenharDestaque();
    /* dados estruturados: preço e disponibilidade dos vinhos no Google */
    const ld = document.createElement("script");
    ld.type = "application/ld+json";
    ld.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListElement: VINHOS.map((v, n) => ({
        "@type": "ListItem",
        position: n + 1,
        item: {
          "@type": "Product",
          name: v.nome,
          brand: { "@type": "Brand", name: v.vinicola },
          description: v.descricao || undefined,
          image: v.foto ? `https://www.malbevinhos.com.br/${v.foto}` : undefined,
          offers: v.preco ? {
            "@type": "Offer",
            price: v.preco.toFixed(2),
            priceCurrency: "BRL",
            availability: v.disponivel !== false ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
          } : undefined,
        },
      })),
    });
    document.head.append(ld);
  })
  .catch(() => {
    $("#destaque").hidden = true;
    $(".topo-abertura").classList.add("sem-destaque");
    $("#filtros").hidden = true;
    $("#grade").removeAttribute("aria-busy");
    $("#resumo-vitrine").textContent = "";
    $("#grade").innerHTML = `<div class="vazio"><p>Não foi possível carregar os vinhos agora. Pode ser a conexão.</p><div class="acoes-erro"><button class="btn btn-bordo" type="button" data-recarregar>Tentar de novo</button><a class="btn btn-wa" href="${waLink(ola)}" target="_blank" rel="noopener">Falar pelo WhatsApp</a></div></div>`;
  });
desenharCarrinho();
registrarAcesso("pageview");

/* ===== Conta do cliente ===== */
const CONTA_URL = "https://malbe-site.vercel.app/api/conta";
const PEDIDOS_URL = "https://malbe-site.vercel.app/api/meus-pedidos";

const contaLer = () => ler("malbe-conta", null);
const contaGuardar = c => guardar("malbe-conta", c);
function contaSair(){ try{ localStorage.removeItem("malbe-conta"); }catch(e){} atualizarBotaoConta(); }

function expDoToken(tok){
  // JWT usa base64url: sem o replace o atob estoura e todo tokenConta viraria refresh
  try{ return JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000; }catch(e){ return 0; }
}

async function apiConta(corpo, token){
  const r = await fetch(CONTA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(corpo),
  }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r && r.ok, status: r ? r.status : 0, dados: d };
}

function guardarSessaoConta(d){
  contaGuardar({ access_token: d.access_token, refresh_token: d.refresh_token, nome: d.nome || "", expira_em: expDoToken(d.access_token || "") });
  atualizarBotaoConta();
}

/* token válido, renovando quando falta pouco; null = deslogado */
async function tokenConta(){
  const c = contaLer();
  if(!c || !c.access_token) return null;
  if(Date.now() < (c.expira_em || 0) - 5 * 60 * 1000) return c.access_token;
  const r = await apiConta({ acao: "renovar", refresh_token: c.refresh_token });
  if(!r.ok){ contaSair(); return null; }
  guardarSessaoConta(r.dados);
  return r.dados.access_token;
}

function atualizarBotaoConta(){
  const c = contaLer();
  const rotulo = $("#conta-rotulo");
  if(rotulo) rotulo.textContent = c && c.nome ? c.nome.split(" ")[0] : "Entrar";
}

function abrirConta(tela){
  $("#conta").classList.add("aberto"); $("#fundo").classList.add("aberto");
  $("#conta").removeAttribute("inert"); $("#conta").setAttribute("aria-hidden", "false");
  document.documentElement.classList.add("travado"); travarFora("conta", "fundo");
  desenharConta(tela || (contaLer() ? "menu" : "entrar"));
}
function fecharConta(){
  $("#conta").classList.remove("aberto");
  $("#conta").setAttribute("aria-hidden", "true"); $("#conta").setAttribute("inert", "");
  document.documentElement.classList.remove("travado"); soltarFora("conta", "fundo");
  if(!$("#carrinho").classList.contains("aberto")) $("#fundo").classList.remove("aberto");
}

const campoConta = (id, rotulo, extra) => `<label for="${id}">${rotulo}</label><input id="${id}" ${extra || ""}>`;

function desenharConta(tela){
  const corpo = $("#conta-corpo");
  const titulo = $("#conta-titulo");
  if(tela === "entrar"){
    titulo.textContent = "Entrar";
    corpo.innerHTML = `
      ${campoConta("conta-login", "E-mail ou WhatsApp", 'autocomplete="username"')}
      ${campoConta("conta-senha", "Senha", 'type="password" autocomplete="current-password"')}
      <p class="erro-conta" id="conta-erro" hidden></p>
      <button class="acao" id="conta-entrar">Entrar</button>
      <button class="link-conta" data-tela="cadastrar">Criar conta</button>
      <button class="link-conta" data-tela="esqueci">Esqueci a senha</button>`;
    $("#conta-entrar").addEventListener("click", entrarConta);
  } else if(tela === "cadastrar"){
    titulo.textContent = "Criar conta";
    corpo.innerHTML = `
      ${campoConta("conta-nome", "Seu nome", 'autocomplete="name"')}
      ${campoConta("conta-zap", "Seu WhatsApp", 'type="tel" inputmode="numeric" placeholder="(18) 99999-0000"')}
      ${campoConta("conta-email", "Seu e-mail", 'type="email" autocomplete="email" placeholder="para recuperar a senha"')}
      ${campoConta("conta-senha", "Senha (mínimo 8)", 'type="password" autocomplete="new-password"')}
      <p class="erro-conta" id="conta-erro" hidden></p>
      <button class="acao" id="conta-cadastrar">Criar conta</button>
      <button class="link-conta" data-tela="entrar">Já tenho conta</button>`;
    $("#conta-cadastrar").addEventListener("click", cadastrarConta);
  } else if(tela === "esqueci"){
    titulo.textContent = "Recuperar senha";
    corpo.innerHTML = `
      ${campoConta("conta-email", "Seu e-mail de cadastro", 'type="email" autocomplete="email"')}
      <p class="ok-conta" id="conta-ok" hidden></p>
      <button class="acao" id="conta-recuperar">Enviar link por e-mail</button>
      <button class="link-conta" data-tela="entrar">Voltar</button>`;
    $("#conta-recuperar").addEventListener("click", async () => {
      await apiConta({ acao: "recuperar", email: $("#conta-email").value.trim() });
      const ok = $("#conta-ok"); ok.hidden = false;
      ok.textContent = "Se esse e-mail tiver cadastro, o link de redefinição chega em instantes.";
    });
  } else if(tela === "redefinir"){
    titulo.textContent = "Nova senha";
    corpo.innerHTML = `
      ${campoConta("conta-senha", "Nova senha (mínimo 8)", 'type="password" autocomplete="new-password"')}
      <p class="erro-conta" id="conta-erro" hidden></p>
      <button class="acao" id="conta-redefinir">Salvar nova senha</button>`;
    $("#conta-redefinir").addEventListener("click", async () => {
      const r = await apiConta({ acao: "redefinir", senha: $("#conta-senha").value }, tokenRecuperacao);
      if(r.ok){ desenharConta("entrar"); $("#conta-titulo").textContent = "Senha trocada — entre de novo"; }
      else erroConta(r.dados.erro || "Link expirado. Peça a recuperação de novo.");
    });
  } else if(tela === "dados"){
    titulo.textContent = "Meus dados";
    corpo.innerHTML = `<p class="erro-conta" id="conta-erro" hidden></p><p>Carregando…</p>`;
    (async () => {
      const token = await tokenConta(); if(!token) return desenharConta("entrar");
      const r = await apiConta({ acao: "perfil" }, token);
      const e = (r.dados && r.dados.endereco) || {};
      corpo.innerHTML = `
        ${campoConta("conta-rua", "Rua")}${campoConta("conta-numero", "Número")}
        ${campoConta("conta-complemento", "Complemento")}${campoConta("conta-bairro", "Bairro")}
        ${campoConta("conta-cidade", "Cidade")}${campoConta("conta-cep", "CEP", 'inputmode="numeric"')}
        <p class="erro-conta" id="conta-erro" hidden></p><p class="ok-conta" id="conta-ok" hidden></p>
        <button class="acao" id="conta-salvar">Salvar endereço</button>
        <button class="link-conta" data-tela="menu">Voltar</button>`;
      for(const k of ["rua","numero","complemento","bairro","cidade","cep"]) $("#conta-" + k).value = e[k] || "";
      $("#conta-salvar").addEventListener("click", async () => {
        const endereco = Object.fromEntries(["rua","numero","complemento","bairro","cidade","cep"].map(k => [k, $("#conta-" + k).value.trim()]));
        const t = await tokenConta(); if(!t) return desenharConta("entrar");
        const s = await apiConta({ acao: "salvar_endereco", endereco }, t);
        if(s.ok){ const ok = $("#conta-ok"); ok.hidden = false; ok.textContent = "Endereço salvo."; }
        else erroConta("Não foi possível salvar agora.");
      });
    })();
  } else if(tela === "pedidos"){
    titulo.textContent = "Meus pedidos";
    corpo.innerHTML = `<p>Carregando…</p>`;
    (async () => {
      const token = await tokenConta(); if(!token) return desenharConta("entrar");
      const r = await fetch(PEDIDOS_URL, { headers: { Authorization: "Bearer " + token } }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      const pedidos = d.pedidos || [];
      corpo.innerHTML = (pedidos.length ? pedidos.map(p => `
        <div class="pedido-conta">
          <b>${esc(new Date(p.criado_em).toLocaleDateString("pt-BR"))} · ${brl((p.total_centavos || 0) / 100)}</b>
          ${(p.itens || []).map(i => `${i.quantidade}× ${esc(i.nome)}`).join("<br>")}
          <div style="margin-top:8px">
            ${p.pagamento_status === "pago" ? "✅ pago" : p.pagamento_status === "aguardando_pagamento" && p.checkout_url ? `<a href="${esc(p.checkout_url)}">Pagar agora</a>` : esc(p.pagamento_status || p.status || "")}
            <button class="link-conta" data-repetir='${esc(JSON.stringify((p.itens || []).filter(i => i.slug).map(i => ({ slug: i.slug, quantidade: i.quantidade }))))}'>Repetir pedido</button>
          </div>
        </div>`).join("") : `<p>Nenhum pedido feito com a sua conta ainda.</p>`)
        + `<button class="link-conta" data-tela="menu">Voltar</button>`;
    })();
  } else {
    const c = contaLer() || {};
    titulo.textContent = "Minha conta";
    corpo.innerHTML = `
      <p>Olá, <b>${esc(c.nome || "")}</b>!</p>
      <button class="acao" data-tela="pedidos">Meus pedidos</button>
      <button class="acao" data-tela="dados">Meus dados</button>
      <button class="link-conta" id="conta-sair">Sair</button>`;
    $("#conta-sair").addEventListener("click", () => { contaSair(); fecharConta(); });
  }
}

function erroConta(msg){ const e = $("#conta-erro"); if(e){ e.hidden = false; e.textContent = msg; } }

async function entrarConta(){
  const b = $("#conta-entrar"); b.disabled = true;
  const r = await apiConta({ acao: "entrar", login: $("#conta-login").value.trim(), senha: $("#conta-senha").value });
  b.disabled = false;
  if(!r.ok) return erroConta(r.dados.erro || "Não deu para entrar agora.");
  guardarSessaoConta(r.dados);
  preencherCheckoutDaConta();
  desenharConta("menu");
}

async function cadastrarConta(){
  const b = $("#conta-cadastrar"); b.disabled = true;
  const r = await apiConta({ acao: "cadastrar", nome: $("#conta-nome").value.trim(), whatsapp: $("#conta-zap").value, email: $("#conta-email").value.trim(), senha: $("#conta-senha").value });
  b.disabled = false;
  if(!r.ok) return erroConta(r.dados.erro || "Não deu para criar a conta agora.");
  guardarSessaoConta(r.dados);
  preencherCheckoutDaConta();
  desenharConta("menu");
}

/* checkout pré-preenchido com os dados da própria conta */
async function preencherCheckoutDaConta(){
  const token = await tokenConta(); if(!token) return;
  const r = await apiConta({ acao: "perfil" }, token);
  if(!r.ok) return;
  if(r.dados.nome && !$("#nome").value) $("#nome").value = r.dados.nome;
  if(r.dados.whatsapp && !$("#telefone").value) $("#telefone").value = r.dados.whatsapp;
  const e = r.dados.endereco || {};
  for(const k of ["rua","numero","complemento","bairro","cidade"]){
    const campo = document.getElementById(k);
    if(campo && !campo.value && e[k]) campo.value = e[k];
  }
  const cep = $("#cep"); if(cep && !cep.value && e.cep) cep.value = e.cep;
}

/* repetir pedido: enche o carrinho com os mesmos itens */
$("#conta-corpo").addEventListener("click", e => {
  const t = e.target.closest("[data-tela]");
  if(t){ desenharConta(t.dataset.tela); return; }
  const rep = e.target.closest("[data-repetir]");
  if(rep){
    try{
      for(const item of JSON.parse(rep.dataset.repetir)){
        if(VINHOS.some(v => v.id === item.slug)) carrinho[item.slug] = (carrinho[item.slug] || 0) + item.quantidade;
      }
      guardar("malbe-carrinho", carrinho);
      desenharCarrinho(); desenharGrade();
      fecharConta(); abrir();
    }catch(err){ /* itens antigos fora do catálogo */ }
  }
});

$("#abrir-conta").addEventListener("click", () => abrirConta());
$("#fechar-conta").addEventListener("click", fecharConta);
$("#fundo").addEventListener("click", fecharConta);

/* link do e-mail de recuperação: #access_token=...&type=recovery */
let tokenRecuperacao = null;
if(location.hash.includes("type=recovery")){
  const m = location.hash.match(/access_token=([^&]+)/);
  if(m){ tokenRecuperacao = m[1]; history.replaceState(null, "", location.pathname); abrirConta("redefinir"); }
}

atualizarBotaoConta();
if(contaLer()) preencherCheckoutDaConta();
