// Lê e grava lugar, hora e rota dentro do arquivo JPEG.
// O Android apaga o GPS do EXIF quando a foto é escolhida pela galeria. Por isso a câmera do
// caminhão também grava os mesmos dados num comentário JPEG, que não é apagado.

const MARCA = 'ZELADORIA1:';

export function lerExif(buffer) {
  const v = new DataView(buffer);
  const r = { lat: null, lng: null, quando: null, extra: null };
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return r;
  let p = 2;
  while (p + 4 <= v.byteLength) {
    if (v.getUint8(p) !== 0xff) break;
    const m = v.getUint8(p + 1);
    if (m === 0xff) { p++; continue; }
    if (m === 0xda || m === 0xd9) break;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { p += 2; continue; }
    const tam = v.getUint16(p + 2);
    if (tam < 2 || p + 2 + tam > v.byteLength) break;
    if (m === 0xe1 && tam > 14 && v.getUint32(p + 4) === 0x45786966) {
      try { lerTiff(new DataView(buffer, p + 10, tam - 8), r); } catch { /* EXIF quebrado: segue sem ele */ }
    }
    if (m === 0xfe) {
      const t = new TextDecoder().decode(new Uint8Array(buffer, p + 4, tam - 2));
      if (t.startsWith(MARCA)) {
        try { r.extra = JSON.parse(t.slice(MARCA.length)); } catch { /* comentário de outro programa */ }
      }
    }
    p += 2 + tam;
  }
  const e = r.extra;
  if (e && Number.isFinite(e.lat) && Number.isFinite(e.lng)) { r.lat = e.lat; r.lng = e.lng; }
  if (e && typeof e.em === 'string') r.quando = e.em;
  if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng) || (r.lat === 0 && r.lng === 0)
    || Math.abs(r.lat) > 90 || Math.abs(r.lng) > 180) { r.lat = null; r.lng = null; }
  return r;
}

function lerTiff(v, r) {
  const le = v.getUint16(0) === 0x4949;
  if (v.getUint16(2, le) !== 42) return;
  const u16 = o => v.getUint16(o, le);
  const u32 = o => v.getUint32(o, le);
  const ifd = (o, f) => {
    const n = u16(o);
    for (let i = 0; i < n; i++) f(u16(o + 2 + i * 12), o + 2 + i * 12);
  };
  const texto = e => {
    const n = u32(e + 4);
    const o = n > 4 ? u32(e + 8) : e + 8;
    let s = '';
    for (let i = 0; i < n; i++) { const c = v.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); }
    return s;
  };
  const fracoes = e => {
    const o = u32(e + 8);
    return Array.from({ length: u32(e + 4) }, (_, i) => u32(o + i * 8) / u32(o + i * 8 + 4));
  };
  let exif = 0, gps = 0;
  ifd(u32(4), (t, e) => { if (t === 0x8769) exif = u32(e + 8); if (t === 0x8825) gps = u32(e + 8); });
  if (exif) {
    ifd(exif, (t, e) => {
      if (t !== 0x9003) return;
      const m = texto(e).match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
      if (m && m[1] !== '0000') r.quando = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
    });
  }
  if (gps) {
    const g = {};
    ifd(gps, (t, e) => {
      if (t === 1 || t === 3) g[t] = texto(e).toUpperCase();
      if (t === 2 || t === 4) g[t] = fracoes(e);
    });
    const grau = a => (a && a.length === 3 ? a[0] + a[1] / 60 + a[2] / 3600 : NaN);
    const lat = grau(g[2]) * (g[1] === 'S' ? -1 : 1);
    const lng = grau(g[4]) * (g[3] === 'W' ? -1 : 1);
    if (Number.isFinite(lat) && Number.isFinite(lng)) { r.lat = lat; r.lng = lng; }
  }
}

// Devolve um novo ArrayBuffer: o mesmo JPEG, com EXIF (GPS e hora) e o comentário da rota.
export function gravarExif(buffer, d) {
  const jpeg = new Uint8Array(buffer);
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Não é um JPEG');
  const app1 = montarApp1(d);
  const com = montarComentario(d);
  const novo = new Uint8Array(jpeg.length + app1.length + com.length);
  novo.set(jpeg.subarray(0, 2), 0);
  novo.set(app1, 2);
  novo.set(com, 2 + app1.length);
  novo.set(jpeg.subarray(2), 2 + app1.length + com.length);
  return novo.buffer;
}

function montarComentario(d) {
  const corpo = new TextEncoder().encode(MARCA + JSON.stringify(d));
  const s = new Uint8Array(corpo.length + 4);
  new DataView(s.buffer).setUint16(0, 0xfffe);
  new DataView(s.buffer).setUint16(2, corpo.length + 2);
  s.set(corpo, 4);
  return s;
}

function montarApp1(d) {
  const temGps = Number.isFinite(d.lat) && Number.isFinite(d.lng);
  const data = String(d.em || '').match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/);
  const nGps = temGps ? 4 : 0;
  const nIfd0 = (data ? 1 : 0) + (temGps ? 1 : 0);
  const oIfd0 = 8;
  const oExif = oIfd0 + 2 + nIfd0 * 12 + 4;
  const oDataTxt = oExif + (data ? 2 + 12 + 4 : 0);
  const oGps = oDataTxt + (data ? 20 : 0);
  const oLat = oGps + (temGps ? 2 + nGps * 12 + 4 : 0);
  const fim = oLat + (temGps ? 48 : 0);
  const b = new Uint8Array(10 + fim);
  const v = new DataView(b.buffer);
  v.setUint16(0, 0xffe1); v.setUint16(2, 8 + fim);
  b.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
  const t = new DataView(b.buffer, 10);
  t.setUint16(0, 0x4d4d); t.setUint16(2, 42); t.setUint32(4, oIfd0);
  const entrada = (o, tag, tipo, n, valor) => { t.setUint16(o, tag); t.setUint16(o + 2, tipo); t.setUint32(o + 4, n); if (valor !== undefined) t.setUint32(o + 8, valor); };
  t.setUint16(oIfd0, nIfd0);
  let e = oIfd0 + 2;
  if (data) { entrada(e, 0x8769, 4, 1, oExif); e += 12; }
  if (temGps) { entrada(e, 0x8825, 4, 1, oGps); e += 12; }
  t.setUint32(e, 0);
  if (data) {
    t.setUint16(oExif, 1);
    entrada(oExif + 2, 0x9003, 2, 20, oDataTxt);
    t.setUint32(oExif + 14, 0);
    const s = `${data[1]}:${data[2]}:${data[3]} ${data[4]}:${data[5]}:${data[6]}`;
    for (let i = 0; i < 19; i++) t.setUint8(oDataTxt + i, s.charCodeAt(i));
  }
  if (temGps) {
    t.setUint16(oGps, 4);
    entrada(oGps + 2, 1, 2, 2); t.setUint8(oGps + 10, d.lat < 0 ? 83 : 78);
    entrada(oGps + 14, 2, 5, 3, oLat);
    entrada(oGps + 26, 3, 2, 2); t.setUint8(oGps + 34, d.lng < 0 ? 87 : 69);
    entrada(oGps + 38, 4, 5, 3, oLat + 24);
    t.setUint32(oGps + 50, 0);
    const gms = (x, o) => {
      const milesimos = Math.round(Math.abs(x) * 3600 * 10000);
      const g = Math.floor(milesimos / 36000000);
      const m = Math.floor((milesimos - g * 36000000) / 600000);
      const s = milesimos - g * 36000000 - m * 600000;
      [[g, 1], [m, 1], [s, 10000]].forEach(([a, c], i) => { t.setUint32(o + i * 8, a); t.setUint32(o + i * 8 + 4, c); });
    };
    gms(d.lat, oLat); gms(d.lng, oLat + 24);
  }
  return b;
}
