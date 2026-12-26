// Desenho do mapa em canvas: cidade, bairros, ruas, nomes e ocorrências. Serve para a tela e para o PDF.
// As contas são em metros a partir do centro da cidade: x cresce para leste, y para baixo.
import { FALHA } from './comum/geo.js';

const KY = 110540, kx = lat => Math.cos((lat * Math.PI) / 180) * 111320;
const PX_MIN = 0.004, PX_MAX = 8;

export function projecao(mapa, pontos = []) {
  if (mapa && mapa.proj) return mapa.proj;
  let lng, lat;
  if (mapa) { const [a, b, c, d] = mapa.urbana; lng = (a + c) / 2; lat = (b + d) / 2; } else { lng = pontos.reduce((s, p) => s + p.lng, 0) / (pontos.length || 1); lat = pontos.reduce((s, p) => s + p.lat, 0) / (pontos.length || 1); }
  const k = kx(lat);
  const p = { ir: (x, y) => [(x - lng) * k, (lat - y) * KY], voltar: (x, y) => ({ lng: lng + x / k, lat: lat - y / KY }) };
  if (mapa) mapa.proj = p;
  return p;
}

// Traços agrupados em quadras de 1 km: só desenha o que aparece na tela.
function blocos(mapa) {
  if (mapa.blocos) return mapa.blocos;
  const { ir } = projecao(mapa);
  const juntar = (formas, chave, fechar) => {
    const m = new Map();
    for (const f of formas) {
      const [x, y] = ir(...f.p[0]), k = `${chave(f)}|${Math.round(x / 1000)}|${Math.round(y / 1000)}`;
      let b = m.get(k);
      if (!b) m.set(k, (b = { x1: 1e9, y1: 1e9, x2: -1e9, y2: -1e9, grupo: chave(f), traco: new Path2D() }));
      f.p.forEach((p, i) => { const [a, c] = ir(...p); if (i) b.traco.lineTo(a, c); else b.traco.moveTo(a, c); if (a < b.x1) b.x1 = a; if (a > b.x2) b.x2 = a; if (c < b.y1) b.y1 = c; if (c > b.y2) b.y2 = c; });
      if (fechar) b.traco.closePath();
    }
    return [...m.values()];
  };
  const ruas = juntar(mapa.ruas, r => r.c, false);
  return (mapa.blocos = {
    ruas: [0, 1, 2, 3, 4].map(c => ruas.filter(b => b.grupo === c)), limite: juntar(mapa.limite, () => 0, true), verde: juntar(mapa.verde, () => 0, true),
    agua: juntar(mapa.agua.filter(a => a.fechada), () => 0, true), corregos: juntar(mapa.agua.filter(a => !a.fechada), () => 0, false),
    aeroportos: mapa.aeroportos.map(a => ({ ...juntar([a], () => 0, true)[0], n: a.n, area: 0, meio: meioDe(a.p.map(p => ir(...p))) })), pistas: juntar(mapa.pistas, () => 0, false),
    bairros: mapa.bairros.map(b => { const poli = b.p.map(p => ir(...p)); return { ...juntar([b], () => 0, true)[0], n: b.n, area: b.area, poli, meio: meioDe(poli) }; }),
  });
}
const dentroDe = (p, x, y) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
// Centro de massa do bairro; se cair fora (bairro em forma de L), usa a linha do meio mais larga.
function meioDe(p) {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const f = p[j][0] * p[i][1] - p[i][0] * p[j][1]; a += f; x += (p[j][0] + p[i][0]) * f; y += (p[j][1] + p[i][1]) * f; }
  if (!a) return p[0];
  x /= 3 * a; y /= 3 * a;
  const cortes = []; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y)) cortes.push(((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]);
  cortes.sort((m, n) => m - n);
  let melhor = [x, 0]; for (let i = 0; i + 1 < cortes.length; i += 2) { if (cortes[i] <= x && x <= cortes[i + 1]) return [x, y]; const l = cortes[i + 1] - cortes[i]; if (l > melhor[1]) melhor = [(cortes[i] + cortes[i + 1]) / 2, l]; }
  return [melhor[0], y];
}

const naTela = (v, w, h) => { const x = w / 2 / v.z, y = h / 2 / v.z; return q => q.x1 <= v.x + x && q.x2 >= v.x - x && q.y1 <= v.y + y && q.y2 >= v.y - y; };
export const limitar = z => Math.max(PX_MIN, Math.min(PX_MAX, z));
export function vistaPara(caixa, w, h, folga = 40, maximo = 4) {
  const [x1, y1, x2, y2] = caixa;
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, z: limitar(Math.min(maximo, (w - folga * 2) / Math.max(80, x2 - x1), (h - folga * 2) / Math.max(80, y2 - y1))) };
}
export function caixaDosPontos(proj, pontos) { const l = pontos.map(p => proj.ir(p.lng, p.lat)); return [Math.min(...l.map(p => p[0])), Math.min(...l.map(p => p[1])), Math.max(...l.map(p => p[0])), Math.max(...l.map(p => p[1]))]; }
export function caixaUrbana(mapa) { const { ir } = projecao(mapa), [a, b, c, d] = mapa.urbana, [x1, y2] = ir(a, b), [x2, y1] = ir(c, d); return [x1, y1, x2, y2]; }
export const caixaDoBairro = (mapa, nome) => { const l = blocos(mapa).bairros.filter(b => b.n === nome); return l.length ? [Math.min(...l.map(b => b.x1)), Math.min(...l.map(b => b.y1)), Math.max(...l.map(b => b.x2)), Math.max(...l.map(b => b.y2))] : null; };

// Caminho da câmera. Se o GPS falhou no meio, a linha é cortada em vez de atravessar quadras onde ninguém passou.
const caminhos = new WeakMap();
function caminhoDe(t, ir) {
  if (caminhos.has(t)) return caminhos.get(t);
  const c = new Path2D(); let antes = null;
  for (const p of t.pontos) { const q = ir(p.lng, p.lat); if (antes && Math.hypot(q[0] - antes[0], q[1] - antes[1]) < FALHA) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); antes = q; }
  caminhos.set(t, c);
  return c;
}

const LARGURA = [[2.2, 15, 20], [1.7, 13, 19], [1.1, 11, 17], [0.45, 8, 14], [0.4, 4, 5]]; // mínimo em px, metros, máximo em px

export function desenharCidade(g, mapa, v, { w, h, d = 1, cor, contagem = null, foco = '', trilhas = null, nomes = true, evitar = [] }) {
  const b = blocos(mapa), visivel = naTela(v, w, h);
  g.setTransform(d * v.z, 0, 0, d * v.z, d * (w / 2 - v.x * v.z), d * (h / 2 - v.y * v.z));
  g.lineCap = g.lineJoin = 'round';
  const px = n => n / v.z;
  g.fillStyle = cor('mapaTerra'); for (const q of b.limite) g.fill(q.traco);
  g.fillStyle = cor('mapaVerde'); for (const q of b.verde) if (visivel(q)) g.fill(q.traco);
  g.fillStyle = cor('mapaAeroporto'); for (const q of b.aeroportos) if (visivel(q)) g.fill(q.traco);
  g.strokeStyle = cor('mapaPista'); g.lineWidth = Math.max(px(2.5), 45); for (const q of b.pistas) if (visivel(q)) g.stroke(q.traco);
  g.fillStyle = cor('mapaAgua'); for (const q of b.agua) if (visivel(q)) g.fill(q.traco, 'evenodd');
  g.strokeStyle = cor('mapaAgua'); g.lineWidth = Math.max(px(0.8), 5); if (v.z > 0.02) for (const q of b.corregos) if (visivel(q)) g.stroke(q.traco);
  if (contagem) {
    const max = Math.max(1, ...contagem.values());
    g.fillStyle = cor('mapaCalor');
    for (const q of b.bairros) { const n = contagem.get(q.n); if (n && visivel(q)) { g.globalAlpha = 0.2 + 0.55 * (n / max); g.fill(q.traco); } }
    g.globalAlpha = 1;
  }
  const largura = c => Math.max(px(LARGURA[c][0]), Math.min(px(LARGURA[c][2]), LARGURA[c][1]));
  for (const c of [3, 2, 1, 0]) if (largura(c) * v.z > 3) { g.strokeStyle = cor('mapaBorda'); g.lineWidth = largura(c) + px(1.6); for (const q of b.ruas[c]) if (visivel(q)) g.stroke(q.traco); }
  if (v.z > 0.06) { g.strokeStyle = cor('mapaBorda'); g.lineWidth = largura(4); g.setLineDash([px(4), px(4)]); for (const q of b.ruas[4]) if (visivel(q)) g.stroke(q.traco); g.setLineDash([]); }
  for (const c of [3, 2, 1, 0]) {
    const l = largura(c); g.strokeStyle = cor(c === 0 ? 'mapaRodovia' : c < 3 ? 'mapaAvenida' : l * v.z > 3 ? 'mapaRua' : 'mapaRuaLonge'); g.lineWidth = l;
    for (const q of b.ruas[c]) if (visivel(q)) g.stroke(q.traco);
  }
  if (trilhas) {
    const { ir } = projecao(mapa), novas = trilhas.filter(t => t.recente), velhas = trilhas.filter(t => !t.recente), risca = (l, c, n) => { g.strokeStyle = cor(c); g.lineWidth = px(n); for (const t of l) g.stroke(caminhoDe(t, ir)); };
    g.setLineDash([px(7), px(5)]); risca(velhas, 'trilhaVelha', 2.4); g.setLineDash([]);
    risca(novas, 'trilhaBorda', 6); risca(novas, 'amarelo', 3.2);
  }
  if (contagem || foco || v.z > 0.045) {
    g.globalAlpha = v.z > 0.4 ? 0.55 : 1; g.strokeStyle = cor('mapaBairro'); g.lineWidth = px(1); g.setLineDash([px(5), px(4)]);
    for (const q of b.bairros) if (visivel(q) && q.n !== foco) g.stroke(q.traco);
    g.setLineDash([]); g.globalAlpha = 1;
  }
  if (foco) { g.strokeStyle = cor('mapaFoco'); g.lineWidth = px(3.5); for (const q of b.bairros) if (q.n === foco) g.stroke(q.traco); }
  g.strokeStyle = cor('mapaBairro'); g.lineWidth = px(1.6); for (const q of b.limite) g.stroke(q.traco);
  g.setTransform(d, 0, 0, d, 0, 0);
  if (nomes) desenharNomes(g, mapa, v, { w, h, cor, contagem, foco, evitar });
}

// Nomes de avenidas, ruas e bairros, sem um cair em cima do outro.
export function desenharNomes(g, mapa, v, { w, h, cor, contagem = null, foco = '', evitar = [] }) {
  const visivel = naTela(v, w, h);
  const { ir } = projecao(mapa), usados = evitar.map(([x, y, r]) => [x - r, y - r, x + r, y + r]), tela = (x, y) => [w / 2 + (x - v.x) * v.z, h / 2 + (y - v.y) * v.z];
  const cabe = (x, y, a, b) => { const c = [x - a / 2, y - b / 2, x + a / 2, y + b / 2]; if (usados.some(u => c[0] < u[2] && c[2] > u[0] && c[1] < u[3] && c[3] > u[1])) return false; usados.push(c); return true; };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const contorno = cor('mapaContorno');
  const texto = (t, c, largo = 4) => { g.lineWidth = largo; g.strokeStyle = contorno; g.strokeText(t, 0, 0); g.fillStyle = c; g.fillText(t, 0, 0); };
  for (const q of blocos(mapa).aeroportos) {
    if (!visivel(q) || (q.x2 - q.x1) * v.z < 34 || contagem) continue;
    const [x, y] = tela(...q.meio), nome = v.z > 0.12 ? q.n : 'Aeroporto';
    g.font = '600 13px "Barlow Semi Condensed", Barlow, sans-serif';
    if (!cabe(x, y, g.measureText(nome).width + 8, 17)) continue;
    g.save(); g.translate(x, y); texto(nome, cor('mapaNomeRua')); g.restore();
  }
  // De longe entram só alguns bairros, os maiores, para dar para se achar.
  const longe = v.z <= 0.035 && !contagem;
  if (longe || v.z > 0.035 || contagem) {
    const l = blocos(mapa).bairros.filter(q => visivel(q) && (contagem ? contagem.get(q.n) || v.z > 0.05 : true)).sort((a, b) => (contagem ? (contagem.get(b.n) || 0) - (contagem.get(a.n) || 0) : 0) || b.area - a.area);
    const vistos = new Set();
    for (const q of l) {
      if (vistos.has(q.n)) continue;
      const [x, meioY] = tela(...q.meio), n = contagem ? contagem.get(q.n) : 0, nome = q.n.replace(/^(Loteamento|Residencial|Parque Residencial) /, '');
      g.font = `${n || q.n === foco ? 700 : 600} ${n ? 14 : 13}px "Barlow Semi Condensed", Barlow, sans-serif`;
      const larg = g.measureText(nome).width;
      if (!n && q.n !== foco && larg > (q.x2 - q.x1) * v.z * (longe ? 2.2 : 1.15)) continue;
      // Se o meio do bairro já tem nome ou ponto, tenta um pouco acima ou abaixo, sem sair do bairro.
      const y = (n ? [0, 28, -28, 52, -52] : [0]).filter(k => !k || (evitar.length && Math.abs(k) < 30) || dentroDe(q.poli, q.meio[0], q.meio[1] + k / v.z)).map(k => meioY + k)
        .find(k => x >= larg / 2 && k >= 8 && x <= w - larg / 2 && k <= h - 8 && cabe(x, k, larg + (longe ? 26 : 8), n ? 34 : longe ? 40 : 17));
      if (y === undefined) {
        if (n && x > 10 && x < w - 10 && meioY > 10 && meioY < h - 10 && cabe(x, meioY, 16, 20)) { vistos.add(q.n); g.save(); g.translate(x, meioY); g.font = '700 17px "Barlow Semi Condensed", Barlow, sans-serif'; texto(String(n), cor('texto')); g.restore(); }
        continue;
      }
      vistos.add(q.n);
      g.save(); g.translate(x, y); if (n) { g.translate(0, -8); g.font = '700 19px "Barlow Semi Condensed", Barlow, sans-serif'; texto(String(n), cor('texto')); g.font = '600 13px "Barlow Semi Condensed", Barlow, sans-serif'; g.translate(0, 17); } texto(nome, n || q.n === foco ? cor('texto') : cor('mapaNomeBairro')); g.restore();
      if (usados.length > 60) break;
    }
  }
  const minimo = v.z > 0.32 ? 3 : v.z > 0.16 ? 2 : 1, repetidos = new Map();
  let feitos = 0;
  const rios = (mapa.rios = mapa.rios || mapa.agua.filter(a => !a.fechada && a.n && /^(Rio|Ribeirão|Córrego|Lago)/i.test(a.n)).map(a => ({ ...a, c: -1 })));
  const linhas = v.z < 0.05 ? rios : [...rios, ...mapa.ruas];
  for (let c = -1; c <= minimo && feitos < 90; c++) for (const r of linhas) {
    if (r.c !== c || !r.n) continue;
    const q = (r.m = r.m || (() => { const [x1, y2] = ir(r.b[0], r.b[1]), [x2, y1] = ir(r.b[2], r.b[3]); return { x1, y1, x2, y2 }; })());
    if (!visivel(q) || Math.hypot(q.x2 - q.x1, q.y2 - q.y1) * v.z < 60) continue;
    g.font = `${c < 3 ? 600 : 500} 13px Barlow, sans-serif`;
    const larg = (r.larg = r.larg || g.measureText(r.n).width), pts = r.p.map(p => tela(...ir(...p)));
    // Só o pedaço que está na tela conta, para o nome aparecer mesmo com a rua cortada pela borda.
    let total = 0; const s = [0]; for (let i = 1; i < pts.length; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); s.push(total); }
    if (total < larg + 16) continue;
    const em = t => { let i = 1; while (i < s.length - 1 && s[i] < t) i++; const k = (t - s[i - 1]) / (s[i] - s[i - 1] || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]; };
    for (const f of [0.5, 0.25, 0.75, 0.12, 0.88]) {
      const t = total * f; if (t < larg / 2 || t > total - larg / 2) continue;
      const [x, y] = em(t); if (x < 20 || y < 12 || x > w - 20 || y > h - 12) continue;
      const a = em(t - larg / 2), z = em(t + larg / 2); if (Math.hypot(z[0] - a[0], z[1] - a[1]) < larg * 0.95) continue;
      if ((repetidos.get(r.n) || []).some(([m, n]) => Math.hypot(m - x, n - y) < 260)) break;
      let ang = Math.atan2(z[1] - a[1], z[0] - a[0]); if (Math.abs(ang) > Math.PI / 2) ang += Math.PI;
      if (!cabe(x, y, Math.abs(Math.cos(ang)) * larg + 16, Math.abs(Math.sin(ang)) * larg + 16)) continue;
      g.save(); g.translate(x, y); g.rotate(ang); texto(r.n, cor(c < 0 ? 'mapaNomeAgua' : c < 3 ? 'mapaNome' : 'mapaNomeRua'), 3.5); g.restore();
      repetidos.set(r.n, [...(repetidos.get(r.n) || []), [x, y]]); feitos++; break;
    }
  }
}

// Ocorrências: as muito próximas viram um ponto só, com a quantidade.
export function desenharPontos(g, proj, v, pontos, { w, h, cor, icone, tipoDe, apagada, raio = 16 }) {
  const grupos = [];
  for (const o of pontos) {
    const [a, b] = proj.ir(o.local.lng, o.local.lat), x = w / 2 + (a - v.x) * v.z, y = h / 2 + (b - v.y) * v.z;
    if (x < -30 || y < -30 || x > w + 30 || y > h + 30) continue;
    const j = grupos.find(q => Math.hypot(q.x - x, q.y - y) < raio * 1.5); if (j) j.l.push(o); else grupos.push({ x, y, l: [o] });
  }
  const folha = cor('folha');
  for (const q of grupos) {
    const t = tipoDe(q.l[0]), mistura = q.l.some(z => tipoDe(z) !== t);
    g.globalAlpha = q.l.every(apagada) ? 0.55 : 1; g.beginPath(); g.arc(q.x, q.y, raio, 0, 7); g.fillStyle = cor(mistura ? 'azul' : t); g.fill(); g.lineWidth = raio * 0.16; g.strokeStyle = folha; g.stroke();
    if (q.l.length > 1) { g.fillStyle = folha; g.font = `700 ${Math.round(raio * 0.94)}px Barlow, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(q.l.length), q.x, q.y + 1); } else { const k = raio / 21.4; g.save(); g.translate(q.x - 12 * k, q.y - 12 * k); g.scale(k, k); g.lineWidth = 2.4; g.strokeStyle = folha; g.lineCap = g.lineJoin = 'round'; g.stroke(new Path2D(icone(t))); g.restore(); }
    g.globalAlpha = 1;
  }
  return grupos;
}
