// Mapa de cada cidade: ruas com nome, bairros, rios e áreas verdes. Um arquivo por cidade em mapas/,
// feito por ferramentas/pacote-cidade.py. Aqui ficam a leitura e as perguntas do tipo "que rua é esta?".
import { temPonto, ruaMaisProxima, normalizarEndereco, lerCoordenadas } from './comum/geo.js';

export const CIDADE_MODELO = { id: 'varzea-grande-mt', nome: 'Várzea Grande', uf: 'MT', mapa: 'varzea-grande-mt' };
export const nomeCompleto = c => (c && c.uf ? `${c.nome} (${c.uf})` : (c && c.nome) || '');

const abertos = new Map();
let lista = null;
async function buscar(caminho) {
  const r = await fetch(caminho);
  if (!r.ok) throw new Error('Não consegui abrir o mapa desta cidade.');
  return r.json();
}
export const listarMapas = () => (lista = lista || buscar('mapas/lista.json').catch(() => { lista = null; return []; }));
export function abrirMapa(id) {
  if (!/^[a-z0-9-]{3,60}$/.test(id || '')) return Promise.resolve(null);
  if (!abertos.has(id)) abertos.set(id, buscar(`mapas/${id}.json`).then(preparar).catch(e => { abertos.delete(id); throw e; }));
  return abertos.get(id);
}

// Traçado em texto curto: cada número é a diferença para o ponto anterior (cerca de 1 m de precisão).
export function lerTracado(s) {
  const r = [];
  let i = 0, x = 0, y = 0;
  const numero = () => { let v = 0, k = 0, b; do { b = s.charCodeAt(i++) - 63; v |= (b & 31) << k; k += 5; } while (b >= 32 && i < s.length); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < s.length) { x += numero(); y += numero(); r.push([x / 1e5, y / 1e5]); }
  return r;
}
const cifrar = n => { let v = n < 0 ? ~(n << 1) : n << 1, s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
export function escreverTracado(pontos) {
  let s = '', x = 0, y = 0;
  for (const p of pontos) { const a = Math.round(p.lng * 1e5), b = Math.round(p.lat * 1e5); s += cifrar(a - x) + cifrar(b - y); x = a; y = b; }
  return s;
}
const caixaDe = p => { let a = 999, b = 999, c = -999, d = -999; for (const [x, y] of p) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; };
const areaDe = p => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return Math.abs(s / 2); };

export function preparar(d) {
  const forma = s => { const p = lerTracado(s); return { p, b: caixaDe(p) }; };
  return {
    id: d.id, nome: d.nome, uf: d.uf, km: d.km, fonte: d.fonte, urbana: d.urbana,
    ruas: d.tracos.map(([c, n, t, s]) => ({ ...forma(s), c, t, n: n < 0 ? '' : d.nomes[n] })),
    bairros: d.areas.map(([n, s]) => { const f = forma(s); return { ...f, n, area: areaDe(f.p) }; }).sort((a, b) => a.area - b.area),
    limite: d.limite.map(forma), verde: d.verde.map(forma), agua: d.agua.map(([fechada, s, n]) => ({ ...forma(s), fechada, n: n || '' })),
    aeroportos: (d.aeroportos || []).map(([n, s]) => ({ ...forma(s), n })), pistas: (d.pistas || []).map(forma),
  };
}

export function dentro(ponto, f) {
  const { lng: x, lat: y } = ponto, [a, b, c, d] = f.b;
  if (x < a || x > c || y < b || y > d) return false;
  let r = false;
  for (let i = 0, p = f.p, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
  return r;
}

// Quando um bairro fica dentro de outro, vale o menor (a lista já vem do menor para o maior).
export const bairroDe = (mapa, ponto) => ((mapa && temPonto(ponto) && mapa.bairros.find(b => dentro(ponto, b))) || {}).n || '';

// Rua, bairro e tipo de via de um ponto.
export function lugar(mapa, ponto) {
  if (!mapa || !temPonto(ponto)) return { rua: '', bairro: '', rodovia: false, fora: false };
  const r = ruaMaisProxima(ponto, mapa.ruas);
  return { rua: r ? r.nome : '', bairro: bairroDe(mapa, ponto), rodovia: !!r && r.via.c === 0, fora: !mapa.limite.some(l => dentro(ponto, l)) };
}

// Completa um lugar a partir de um ponto. Troca só o texto que o próprio app escreveu ("auto"), nunca o que a pessoa digitou.
export function comPonto(mapa, valor, ponto, origem) {
  const l = lugar(mapa, ponto), meu = !valor || !valor.texto || valor.texto === valor.auto || !!lerCoordenadas(valor.texto);
  return { ...valor, texto: meu ? l.rua : valor.texto, auto: l.rua, bairro: l.bairro, lat: ponto.lat, lng: ponto.lng, origem };
}

// Foto pronta precisa de um lugar para o teste chegar ao mapa. É sempre o mesmo para cada foto.
export function lugarDeTeste(mapa, chave) {
  const [a, b, c, d] = mapa.urbana, perto = p => p[0] > a + (c - a) * 0.3 && p[0] < c - (c - a) * 0.3 && p[1] > b + (d - b) * 0.3 && p[1] < d - (d - b) * 0.3;
  const l = mapa.ruas.filter(r => r.n && (r.c === 2 || r.c === 3) && r.p.length > 3 && perto(r.p[r.p.length >> 1]));
  if (!l.length) return null;
  let h = 7;
  for (const x of chave) h = (h * 31 + x.charCodeAt(0)) >>> 0;
  const r = l[h % l.length], p = r.p[r.p.length >> 1], ponto = { lng: p[0], lat: p[1] };
  return { texto: r.n, auto: r.n, bairro: bairroDe(mapa, ponto), ...ponto, origem: 'exemplo' };
}

// Nomes para completar o endereço. A mesma rua pode existir em vários bairros, então cada par vira uma linha.
function catalogo(mapa) {
  if (mapa.catalogo) return mapa.catalogo;
  const m = new Map();
  for (const r of mapa.ruas) {
    if (!r.n) continue;
    const meio = r.p[r.p.length >> 1], ponto = { lng: meio[0], lat: meio[1] };
    const bairro = bairroDe(mapa, ponto);
    const k = `${r.n}|${bairro}`, tam = r.p.length + (r.b[2] - r.b[0] + r.b[3] - r.b[1]) * 1e4;
    const x = m.get(k);
    if (!x || x.tam < tam) m.set(k, { rua: r.n, bairro, ...ponto, tam, busca: ` ${normalizarEndereco(`${r.n} ${bairro}`)}` });
  }
  return (mapa.catalogo = [...m.values()].sort((a, b) => a.rua.localeCompare(b.rua, 'pt') || a.bairro.localeCompare(b.bairro, 'pt')));
}
export function sugerirBairros(mapa, texto, quantas = 3) {
  const q = normalizarEndereco(texto);
  if (!mapa || q.length < 3) return [];
  mapa.nomesDeBairro = mapa.nomesDeBairro || [...new Set(mapa.bairros.map(b => b.n))].map(n => ({ n, busca: ` ${normalizarEndereco(n)}` }));
  return mapa.nomesDeBairro.filter(b => b.busca.includes(` ${q}`)).sort((a, b) => a.busca.length - b.busca.length).slice(0, quantas).map(b => b.n);
}
export function sugerir(mapa, texto, quantas = 5) {
  if (!mapa) return [];
  const palavras = normalizarEndereco(texto).split(' ').filter(p => p && !/^\d+$/.test(p));
  if (palavras.join('').length < 3) return [];
  const l = catalogo(mapa).filter(x => palavras.every(p => x.busca.includes(` ${p}`)));
  const inicio = palavras[0].length > 2 ? palavras[0] : palavras[1] || palavras[0];
  return l.sort((a, b) => (normalizarEndereco(b.rua).includes(inicio) ? 1 : 0) - (normalizarEndereco(a.rua).includes(inicio) ? 1 : 0) || b.tam - a.tam).slice(0, quantas);
}
