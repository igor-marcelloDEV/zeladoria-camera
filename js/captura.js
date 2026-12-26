// Decide quando fotografar. Só contas: recebe as leituras do GPS e responde se é hora de tirar uma foto.
import { metros } from './comum/geo.js';

export const REGRA = {
  precisao: 35, // metros. Leitura pior que isso não diz em que rua o veículo está
  semGps: 12000, // milissegundos sem leitura boa até avisar
  anda: 0.7, para: 0.4, // metros por segundo
  parado: 6000, // milissegundos devagar até valer como parado: lombada e esquina não interrompem
  salto: 45, // metros por segundo. Mais que isso é erro do GPS
  atraso: 1500, // milissegundos. Posição que chega mais velha que isso já não é a da imagem de agora
  fotos: 2000, // por rota: o arquivo continua fácil de copiar. Depois disso começa outra
  livre: 300e6, // bytes livres no celular para continuar fotografando
  quente: 47, // graus na bateria
};
export const DISTANCIAS = [10, 15, 25, 50];

export const nova = (distancia = 15) => ({ distancia, andando: false, devagar: 0, velocidade: 0, ponto: null, ancora: null, foto: null, metros: 0, somado: null, saltos: 0, ruim: 0, tarde: 0, tirar: false });

// Nem todo aparelho informa a velocidade. Aí ela sai da distância até um ponto de segundos atrás,
// e só conta se passar do erro do próprio GPS: parado, o ponto também passeia alguns metros.
function rapidez(c, l) {
  if (Number.isFinite(l.velocidade) && l.velocidade >= 0) return { v: l.velocidade, ancora: null };
  const a = c.ancora || l, s = (l.t - a.t) / 1000, d = metros(a, l);
  if (s > 0.5 && d > Math.max(4, l.precisao / 2)) return { v: d / s, ancora: l };
  if (s > 15) return { v: 0, ancora: l };
  return { v: s > 8 ? 0 : c.velocidade, ancora: a };
}

// l: { lat, lng, precisao, velocidade, t, atraso }, com t em milissegundos de um relógio que só anda para a frente.
// "atraso" é quanto a posição demorou para chegar. Se o celular engasgar, a foto espera a próxima, para não ir com o lugar errado.
export function ler(c, l) {
  const fica = { ...c, tirar: false };
  if (!(l.precisao <= REGRA.precisao)) return { ...fica, ruim: l.precisao || 9999 };
  if (c.ponto && l.t <= c.ponto.t) return fica;
  if (c.ponto && c.saltos < 3 && metros(c.ponto, l) > 60 + REGRA.salto * (l.t - c.ponto.t) / 1000) return { ...fica, saltos: c.saltos + 1 };

  const { v, ancora } = rapidez(c, l);
  let { andando, devagar, somado, metros: total } = c;
  if (v >= REGRA.anda) { andando = true; devagar = 0; }
  else if (v >= REGRA.para) devagar = 0;
  else { devagar = devagar || l.t; if (l.t - devagar >= REGRA.parado) andando = false; }

  const passo = somado && !c.saltos ? metros(somado, l) : 0;
  if (andando && passo >= 5) { total += passo; somado = l; } else if (!somado || !andando || c.saltos) somado = l;

  const minimo = ancora ? Math.max(c.distancia, l.precisao / 2) : c.distancia;
  const tarde = l.atraso > REGRA.atraso ? c.tarde + 1 : 0;
  const tirar = andando && !tarde && (!c.foto || metros(c.foto, l) >= minimo);
  return { ...c, andando, devagar, velocidade: v, ponto: l, ancora, somado, metros: total, saltos: 0, ruim: 0, tarde, foto: tirar ? l : c.foto, tirar };
}

// Câmera tampada é imagem lisa, clara ou escura. Só avisa depois de três leituras seguidas.
export function olhar(o, { media, variacao }) {
  const liso = variacao < 5 ? (o.liso || 0) + 1 : 0, escuras = media < 32 ? (o.escuras || 0) + 1 : media > 42 ? 0 : o.escuras || 0;
  return { liso, escuras, tampada: liso >= 3, escuro: escuras >= 3 };
}

// Situação do aparelho, da mais grave para a menos grave. "Agora" usa o mesmo relógio das leituras.
export function situacao(c, agora, { cheia, camera = 'ok', quente, tampada, escuro } = {}) {
  if (cheia) return 'cheia';
  if (camera !== 'ok') return 'camera';
  if (quente) return 'quente';
  if (tampada) return 'tampada';
  if (!c.ponto || agora - c.ponto.t > REGRA.semGps) return c.ruim > 500 ? 'aproximada' : c.ponto ? 'semgps' : 'procurando';
  if (!c.andando) return 'parado';
  if (c.tarde >= 5) return 'lento';
  return escuro ? 'escuro' : 'fotografando';
}
// Nestas situações a foto não serve ou não cabe, então o app espera.
export const IMPEDEM = ['cheia', 'camera', 'quente', 'tampada'];
