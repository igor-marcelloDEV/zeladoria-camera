// Contas de lugar: distância, leitura de coordenadas coladas e comparação de endereços.

const R = 6371000;

// Metros. Com duas fotos mais longe que isso, o GPS ou o celular parou no meio e ninguém sabe por onde o veículo foi.
export const FALHA = 150;
const rad = g => (g * Math.PI) / 180;

export function metros(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function temPonto(l) {
  return !!l && Number.isFinite(l.lat) && Number.isFinite(l.lng)
    && Math.abs(l.lat) <= 90 && Math.abs(l.lng) <= 180
    && !(l.lat === 0 && l.lng === 0);
}

// Aceita "-23.55, -46.63", "-23,55 -46,63", 23°33'01.9"S 46°38'00.0"W e links do Google Maps.
export function lerCoordenadas(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const par = (a, b) => {
    const p = { lat: Number(a), lng: Number(b) };
    return temPonto(p) ? p : null;
  };
  let m = t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (m) return par(m[1], m[2]);
  m = t.match(/[@=/](-?\d{1,2}\.\d{3,}),\s*(?:%20|\+)?(-?\d{1,3}\.\d{3,})/);
  if (m) return par(m[1], m[2]);
  m = t.match(/(\d{1,2})°\s*(\d{1,2})['’′]\s*([\d.,]+)["”″]?\s*([NS])[\s,]+(\d{1,3})°\s*(\d{1,2})['’′]\s*([\d.,]+)["”″]?\s*([EWLO])/i);
  if (m) {
    const g = (d, mi, s, h) => (Number(d) + Number(mi) / 60 + Number(String(s).replace(',', '.')) / 3600) * (/[SWO]/i.test(h) ? -1 : 1);
    return par(g(m[1], m[2], m[3], m[4]), g(m[5], m[6], m[7], m[8]));
  }
  m = t.match(/^\(?\s*(-?\d{1,2}\.\d{2,})\s*[,; ]\s*(-?\d{1,3}\.\d{2,})\s*\)?$/);
  if (m) return par(m[1], m[2]);
  m = t.match(/^\(?\s*(-?\d{1,2},\d{2,})\s*[; ]\s*(-?\d{1,3},\d{2,})\s*\)?$/);
  if (m) return par(m[1].replace(',', '.'), m[2].replace(',', '.'));
  return null;
}

const TROCAS = [[/\b(rua|r)\b/g, 'r'], [/\b(avenida|av|aven)\b/g, 'av'], [/\b(travessa|tv|trav)\b/g, 'tv'],
  [/\b(praca|pc|pca)\b/g, 'pc'], [/\b(estrada|estr)\b/g, 'estr'], [/\b(rodovia|rod)\b/g, 'rod'],
  [/\b(numero|num|n|no|nº)\b/g, ' '], [/\b(em frente ao?|frente ao?|proximo ao?|perto d[eoa])\b/g, ' ']];

export function normalizarEndereco(t) {
  let s = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\s]/g, ' ');
  for (const [de, para] of TROCAS) s = s.replace(de, para);
  return s.replace(/\s+/g, ' ').trim();
}

// Só a rua, sem número nem complemento: serve para somar problemas por rua.
export function soRua(t) {
  const s = String(t || '').split(/[,;\-–—(]|\bn[ºo°.]?\s*\d|\bnumero\b|\bem frente\b|\bperto\b|\bpr[oó]ximo\b|\besquina\b/i)[0];
  return s.replace(/\s+\d+\s*$/, '').trim();
}

// Compara dois lugares pelo endereço. Há várias "Rua A" na mesma cidade, então o bairro também conta.
export function mesmoEndereco(a, b) {
  const x = normalizarEndereco(a && a.texto), y = normalizarEndereco(b && b.texto);
  if (!x || x !== y || !/\d/.test(x)) return false;
  return !a.bairro || !b.bairro || normalizarEndereco(a.bairro) === normalizarEndereco(b.bairro);
}

// O ponto "rua" é só o meio da rua escolhida na lista: serve para o mapa, não para dizer que dois buracos são o mesmo.
export const pontoExato = l => temPonto(l) && l.origem !== 'rua';

export function textoMetros(m) {
  if (!Number.isFinite(m)) return '';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} km`;
}

export function linkMapa(l, cidade) {
  if (pontoExato(l)) return `https://www.google.com/maps/search/?api=1&query=${l.lat.toFixed(6)}%2C${l.lng.toFixed(6)}`;
  return l && l.texto ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.texto, l.bairro, cidade && cidade.uf ? `${cidade.nome} ${cidade.uf}` : cidade && cidade.nome].filter(Boolean).join(', '))}` : '';
}

// Rua mais próxima dentro do mapa da cidade: [{n: nome, p: [[lng, lat], ...], b: [oeste, sul, leste, norte]}]
export function ruaMaisProxima(ponto, ruas, limite = 60) {
  if (!temPonto(ponto) || !Array.isArray(ruas)) return null;
  const kx = Math.cos(rad(ponto.lat)) * 111320;
  const ky = 110540;
  let melhor = null;
  const fx = limite / kx, fy = limite / ky;
  for (const r of ruas) {
    if (!r.n || (r.b && (ponto.lng < r.b[0] - fx || ponto.lng > r.b[2] + fx || ponto.lat < r.b[1] - fy || ponto.lat > r.b[3] + fy))) continue;
    for (let i = 1; i < r.p.length; i++) {
      const ax = (r.p[i - 1][0] - ponto.lng) * kx, ay = (r.p[i - 1][1] - ponto.lat) * ky;
      const bx = (r.p[i][0] - ponto.lng) * kx, by = (r.p[i][1] - ponto.lat) * ky;
      const dx = bx - ax, dy = by - ay;
      const c = dx * dx + dy * dy;
      const t = c ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / c)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d <= limite && (!melhor || d < melhor.metros)) melhor = { nome: r.n, metros: d, via: r };
    }
  }
  return melhor;
}
