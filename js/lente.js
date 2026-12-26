// Liga a câmera e tira a foto do quadro que está passando. No teste sem sair de casa, a fonte é uma foto pronta.
const LADO = 1600;
const tela = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const grande = tela(1, 1), pequena = tela(48, 27);
let fluxo = null;

export function desligar() { if (fluxo) fluxo.getTracks().forEach(t => t.stop()); fluxo = null; }
export const viva = video => !!fluxo && fluxo.getVideoTracks().some(t => t.readyState === 'live' && !t.muted) && video.videoWidth > 0;

export async function ligar(video, aparelho) {
  desligar();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Este navegador não deixa usar a câmera.');
  const quero = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  fluxo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...quero, ...(aparelho ? { deviceId: { exact: aparelho } } : { facingMode: { ideal: 'environment' } }) } });
  video.srcObject = fluxo;
  await video.play();
}
export const qual = () => (fluxo ? fluxo.getVideoTracks()[0].getSettings().deviceId : null);
export const cameras = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').map(d => d.deviceId);

const medida = f => (f.videoWidth ? [f.videoWidth, f.videoHeight] : [f.naturalWidth, f.naturalHeight]);

// Claridade média e quanto ela varia na imagem: dizem se está escuro e se algo cobre a lente.
export function claridade(fonte) {
  const g = pequena.getContext('2d');
  g.drawImage(fonte, 0, 0, 48, 27);
  const p = g.getImageData(0, 0, 48, 27).data;
  let s = 0, q = 0;
  for (let i = 0; i < p.length; i += 4) { const y = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]; s += y; q += y * y; }
  const n = p.length / 4, media = s / n;
  return { media, variacao: Math.sqrt(Math.max(0, q / n - media * media)) };
}

// toDataURL sai na hora. O canvas.toBlob espera o aparelho ficar ocioso, e com o veículo andando a foto já seria de outro lugar.
export function fotografar(fonte) {
  const [w, h] = medida(fonte);
  if (!w || !h) throw new Error('A câmera ainda não mostrou imagem.');
  const k = Math.min(1, LADO / Math.max(w, h));
  grande.width = Math.round(w * k); grande.height = Math.round(h * k);
  grande.getContext('2d').drawImage(fonte, 0, 0, grande.width, grande.height);
  return paraJpeg(grande, 0.8);
}
export function paraJpeg(c, qualidade) {
  const u = c.toDataURL('image/jpeg', qualidade), t = atob(u.slice(u.indexOf(',') + 1)), b = new Uint8Array(t.length);
  if (!u.startsWith('data:image/jpeg') || t.length < 200) throw new Error('A foto saiu vazia.');
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
  return b.buffer;
}
