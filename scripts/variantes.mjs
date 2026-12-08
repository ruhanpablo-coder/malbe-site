// Gera as versões leves das fotos dos vinhos:
//   img/mini/  180px de altura — círculos dos filtros e miniaturas do carrinho
//   img/m/     460px de altura — cards da vitrine e card de destaque
// O site pede sempre a versão leve; se ela não existir (foto recém-baixada),
// um listener de erro em js/site.js devolve o arquivo original, então nada quebra.
// Uso: npm i --no-save sharp && node scripts/variantes.mjs
import { readFile, mkdir, stat, writeFile } from "node:fs/promises";
import { join, extname } from "node:path";
import sharp from "sharp";

const RAIZ = new URL("../img/", import.meta.url).pathname;
const TAMANHOS = [["mini", 180], ["m", 460]];
const EXTENSOES = new Set([".png", ".jpg", ".jpeg", ".webp"]);

// PNG sem paleta: reduzir para 256 cores economizava só ~47 KB no catálogo inteiro
// e deixava artefato visível em rótulos com degradê (gran-cordero, saint-felicien).
// A única perda aqui é o redimensionamento, que o navegador faria de todo jeito.
const comprimir = (img, ext) =>
  ext === ".png" ? img.png({ compressionLevel: 9, effort: 10 })
  : ext === ".webp" ? img.webp({ quality: 90 })
  : img.jpeg({ quality: 88, mozjpeg: true });

const bytes = async p => { try { return (await stat(p)).size; } catch { return 0; } };
const nascimento = async p => { try { return (await stat(p)).mtimeMs; } catch { return 0; } };

for (const [pasta] of TAMANHOS) await mkdir(join(RAIZ, pasta), { recursive: true });

// só as fotos que o catálogo usa: nada de og.jpg, selo e companhia
const catalogo = JSON.parse(await readFile(new URL("../produtos.json", import.meta.url), "utf8"));
const fotos = [...new Set((catalogo.produtos || [])
  .map(p => p.foto || "")
  .filter(f => /^img\/[\w.-]+$/.test(f) && EXTENSOES.has(extname(f).toLowerCase()))
  .map(f => f.slice(4)))];

let geradas = 0, antes = 0, depois = 0;
for (const nome of fotos) {
  const origem = join(RAIZ, nome);
  const ext = extname(nome).toLowerCase();
  for (const [pasta, altura] of TAMANHOS) {
    const destino = join(RAIZ, pasta, nome);
    // só refaz se a variante não existe ou é mais velha que o original
    if (await nascimento(destino) >= await nascimento(origem)) continue;
    const buf = await comprimir(sharp(origem).resize({ height: altura, withoutEnlargement: true }), ext).toBuffer();
    await writeFile(destino, buf);
    antes += await bytes(origem);
    depois += buf.length;
    geradas++;
    console.log(`${pasta}/${nome}: ${(buf.length / 1024).toFixed(1)} KB`);
  }
}
console.log(geradas ? `${geradas} variante(s) gerada(s)` : "nenhuma variante a gerar: tudo em dia");
