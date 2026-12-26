// Tratamento da foto antes de sair do celular: acha pessoas e veículos (ia/achar.js) e borra tudo o que achou.
// Sem tratamento não há envio: se o detector não abrir, a foto espera guardada. A original nunca sai daqui.
import { gravarExif, lerExif } from './comum/exif.js';
import { paraJpeg } from './lente.js';

const LADO = 416, PRAZO = 90000; // a primeira foto espera o detector abrir, o que em celular simples demora
const PARTE = 0.56; // além da foto inteira, olha a metade esquerda e a direita de perto: quem está longe também é achado
const FOLGA = 0.08, QUADROS = { pessoa: 6, veiculo: 8 }; // quantos quadradinhos cabem no lado maior do borrão: poucos, para rosto e placa não serem lidos

// Na dúvida, borra: pessoa e veículo pequeno entram com nota baixa. Mas "veículo" enorme com nota baixa costuma ser asfalto, e borrar esconderia
// o buraco: quanto maior a área, mais certeza se pede. Medido com 220 fotos de rua (testes/avaliacao/LEIA-ME.md).
export function vale(q, fracao) { return q.quem === 'pessoa' || q.nota >= (fracao > 0.9 ? 0.6 : 0.07 + 0.13 * Math.max(0, Math.min(1, (fracao - 0.05) / 0.25))); }
const tela = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
let operario = null, conta = 0;
const esperas = new Map();

function largarOperario(motivo) {
  if (operario) operario.terminate();
  operario = null;
  const l = Array.from(esperas.values()); esperas.clear();
  l.forEach(e => e.erro(new Error(motivo)));
}
function achar(pontos) {
  if (!operario) {
    const este = operario = new Worker('ia/achar.js');
    // Deu erro: larga este e a próxima foto abre outro. O motor que falhou ao abrir (sinal caiu no meio) guarda a falha e nunca mais funcionaria.
    este.onmessage = ({ data }) => { if (este !== operario) return; if (data.erro) { largarOperario(data.erro); return; } const e = esperas.get(data.id); if (e) { esperas.delete(data.id); e.ok(data.achados); } };
    este.onerror = x => { if (x.preventDefault) x.preventDefault(); if (este === operario) largarOperario('O detector não abriu.'); };
  }
  return new Promise((ok, erro) => {
    const id = ++conta, tempo = setTimeout(() => largarOperario('O detector demorou demais.'), PRAZO), fim = f => v => { clearTimeout(tempo); f(v); };
    esperas.set(id, { ok: fim(ok), erro: fim(erro) });
    operario.postMessage({ id, pontos }, [pontos.buffer]);
  });
}
// Abre o detector antes da primeira foto. No navegador, isto também o deixa guardado para os dias sem internet.
// Espera o sw.js assumir a página: só o que passa por ele fica guardado.
export async function aquecer() {
  const sw = navigator.serviceWorker;
  if (sw && !window.Zeladoria && window.isSecureContext && !sw.controller) await Promise.race([new Promise(ok => sw.addEventListener('controllerchange', ok, { once: true })), new Promise(ok => setTimeout(ok, 30000))]);
  await achar(new Uint8ClampedArray(LADO * LADO * 4));
}

async function procurar(foto) {
  const { width: w, height: h } = foto, meio = Math.round(w * PARTE), cortes = w >= h * 0.9 ? [[0, 0, w, h], [0, 0, meio, h], [w - meio, 0, meio, h]] : [[0, 0, w, h], [0, 0, w, Math.round(h * PARTE)], [0, h - Math.round(h * PARTE), w, Math.round(h * PARTE)]];
  const c = tela(LADO, LADO), g = c.getContext('2d'), todos = [];
  for (const [x, y, a, b] of cortes) {
    const k = LADO / Math.max(a, b);
    g.fillStyle = '#727272'; g.fillRect(0, 0, LADO, LADO);
    g.drawImage(foto, x, y, a, b, 0, 0, a * k, b * k);
    for (const q of await achar(g.getImageData(0, 0, LADO, LADO).data)) if (vale(q, (q.w * q.h) / (k * k * w * h))) todos.push({ quem: q.quem, x: x + q.x / k, y: y + q.y / k, w: q.w / k, h: q.h / k });
  }
  return todos;
}
// Troca cada área por poucos quadrados de cor. Sai sempre da foto original, para um borrão por cima do outro não a deixar mais nítida.
export function borrar(foto, areas) {
  const g = foto.getContext('2d'), original = tela(foto.width, foto.height);
  original.getContext('2d').drawImage(foto, 0, 0);
  for (const a of areas) {
    const x = Math.max(0, Math.floor(a.x - a.w * FOLGA)), y = Math.max(0, Math.floor(a.y - a.h * FOLGA));
    const w = Math.min(foto.width, Math.ceil(a.x + a.w * (1 + FOLGA))) - x, h = Math.min(foto.height, Math.ceil(a.y + a.h * (1 + FOLGA))) - y;
    if (w < 1 || h < 1) continue;
    const lado = Math.max(w, h) / QUADROS[a.quem], p = tela(Math.max(1, Math.round(w / lado)), Math.max(1, Math.round(h / lado))), q = p.getContext('2d');
    q.imageSmoothingQuality = 'high';
    q.drawImage(original, x, y, w, h, 0, 0, p.width, p.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(p, 0, 0, p.width, p.height, x, y, w, h);
  }
  return areas.length;
}

// Recebe o JPEG original e devolve outro, borrado, com o mesmo lugar e a mesma hora dentro.
// Erro com "estragada" quer dizer que a foto não abre. Qualquer outro erro é do detector: vale tentar de novo.
export async function tratar(jpeg) {
  const url = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })), i = new Image();
  let foto;
  try {
    i.src = url; await i.decode();
    foto = tela(i.naturalWidth, i.naturalHeight); foto.getContext('2d').drawImage(i, 0, 0);
  } catch (e) { throw Object.assign(new Error('A foto não abre.'), { estragada: true }); } finally { URL.revokeObjectURL(url); }
  borrar(foto, await procurar(foto));
  const { extra } = lerExif(jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.byteLength));
  return new Uint8Array(gravarExif(paraJpeg(foto, 0.82), extra || {}));
}
