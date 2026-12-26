// Acha pessoas e veículos numa foto, dentro do próprio celular. Roda à parte (Worker) para não travar a câmera.
// Modelo YOLOX (Apache-2.0) no ONNX Runtime Web (MIT). Nada daqui vai para a internet.
/* global importScripts, ort */
importScripts('ort.wasm.min.js');
ort.env.wasm.numThreads = 1; // mais de uma exigiria cabeçalhos que o GitHub Pages e o app Android não mandam
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = self.location.href.replace(/[^/]*$/, '');

// MINIMO é baixo de propósito: na dúvida, borra. Quem decide o que vale é tratar.js.
const LADO = 416, MINIMO = 0.07, REPETIDA = 0.65;
const QUEM = { 0: 'pessoa', 1: 'veiculo', 2: 'veiculo', 3: 'veiculo', 5: 'veiculo', 6: 'veiculo', 7: 'veiculo' }; // bicicleta, carro, moto, ônibus, trem (às vezes é um ônibus) e caminhão
let sessao = null;
const abrir = () => (sessao = sessao || ort.InferenceSession.create('yolox_nano.onnx', { executionProviders: ['wasm'] }).catch(e => { sessao = null; throw e; }));

// "pontos" são os pixels (RGBA) de um quadro de 416 x 416, com a foto encostada no canto de cima. O modelo pede azul, verde e vermelho, nesta ordem.
async function achar(pontos) {
  const s = await abrir(), n = LADO * LADO, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { x[i] = pontos[4 * i + 2]; x[n + i] = pontos[4 * i + 1]; x[2 * n + i] = pontos[4 * i]; }
  const saida = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, LADO, LADO]) }), d = saida[s.outputNames[0]].data;
  const achados = [];
  let k = 0;
  for (const passo of [8, 16, 32]) for (let gy = 0; gy < LADO / passo; gy++) for (let gx = 0; gx < LADO / passo; gx++, k += 85) {
    if (d[k + 4] < MINIMO) continue;
    for (const c of Object.keys(QUEM)) {
      const nota = d[k + 4] * d[k + 5 + Number(c)];
      if (nota < MINIMO) continue;
      const w = Math.exp(d[k + 2]) * passo, h = Math.exp(d[k + 3]) * passo;
      achados.push({ quem: QUEM[c], nota, x: (d[k] + gx) * passo - w / 2, y: (d[k + 1] + gy) * passo - h / 2, w, h });
    }
  }
  achados.sort((a, b) => b.nota - a.nota);
  const ficam = [];
  for (const a of achados) if (!ficam.some(b => b.quem === a.quem && sobra(a, b) > REPETIDA)) ficam.push(a);
  return ficam;
}
function sobra(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / (a.w * a.h + b.w * b.h - w * h) : 0;
}
let fila = Promise.resolve();
self.onmessage = ({ data: { id, pontos } }) => {
  fila = fila.then(() => achar(pontos)).then(achados => self.postMessage({ id, achados }), e => self.postMessage({ id, erro: String((e && e.message) || e) }));
};
