// Mapa sem internet: descobre a cidade pelo ponto do GPS e desenha as ruas em volta, com o trajeto já fotografado.
import { listarMapas, abrirMapa, dentro } from './cidades.js';
import { desenharCidade, projecao } from './desenho.js';
import { metros, FALHA } from './comum/geo.js';

const CORES = { mapaFora: '#071a2a', mapaTerra: '#102c42', mapaVerde: '#16402f', mapaAgua: '#1c5678', mapaAeroporto: '#1d3d56', mapaPista: '#38586f', mapaBorda: '#071a2a', mapaRodovia: '#a9742c', mapaAvenida: '#7c7347',
  mapaRua: '#365873', mapaRuaLonge: '#2c4a62', mapaBairro: '#54748c', mapaContorno: 'rgba(7,26,42,.9)', mapaNome: '#e6eef4', mapaNomeRua: '#b9c9d5', mapaNomeBairro: '#9fb9cc', mapaNomeAgua: '#8cc4e8' };

export async function acharCidade(ponto) {
  const tamanho = ([a, b, c, d]) => (c - a) * (d - b);
  const lista = (await listarMapas()).filter(({ caixa: q }) => q && ponto.lng >= q[0] && ponto.lng <= q[2] && ponto.lat >= q[1] && ponto.lat <= q[3]).sort((a, b) => tamanho(a.caixa) - tamanho(b.caixa));
  for (const c of lista) {
    const m = await abrirMapa(c.id);
    if (m.limite.some(l => dentro(ponto, l))) return m;
  }
  return null;
}

export function desenhar(tela, mapa, ponto, fotos) {
  const w = tela.clientWidth, h = tela.clientHeight, d = Math.min(2, window.devicePixelRatio || 1);
  if (!w || !h) return;
  if (tela.width !== Math.round(w * d) || tela.height !== Math.round(h * d)) { tela.width = Math.round(w * d); tela.height = Math.round(h * d); }
  const g = tela.getContext('2d'), centro = ponto || fotos[fotos.length - 1];
  g.setTransform(d, 0, 0, d, 0, 0);
  g.fillStyle = CORES.mapaFora; g.fillRect(0, 0, w, h);
  if (!centro) return;
  const proj = projecao(mapa, [fotos[0] || centro]), [x, y] = proj.ir(centro.lng, centro.lat), v = { x, y, z: 0.5 };
  if (mapa) desenharCidade(g, mapa, v, { w, h, d, cor: n => CORES[n] || '#fff', evitar: [[w / 2, h / 2, 16]] });
  g.setTransform(d, 0, 0, d, 0, 0);
  const caminho = fotos.concat([centro]), l = caminho.map(f => { const [a, b] = proj.ir(f.lng, f.lat); return [w / 2 + (a - x) * v.z, h / 2 + (b - y) * v.z]; });
  g.lineJoin = g.lineCap = 'round'; g.strokeStyle = 'rgba(245,183,0,.55)'; g.lineWidth = 5; g.beginPath();
  l.forEach(([a, b], i) => (i && metros(caminho[i - 1], caminho[i]) < FALHA ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke();
  l.pop();
  g.fillStyle = '#f5b700'; for (const [a, b] of l) if (a > -5 && b > -5 && a < w + 5 && b < h + 5) { g.beginPath(); g.arc(a, b, 3.2, 0, 7); g.fill(); }
  g.save(); g.translate(w / 2, h / 2);
  if (Number.isFinite(centro.rumo)) { g.rotate((centro.rumo * Math.PI) / 180); g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 30, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); g.fill(); }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 8.5, 0, 7); g.fill(); g.fillStyle = '#1a73bd'; g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill(); g.restore();
}
