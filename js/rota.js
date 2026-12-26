// O trabalho do dia: liga câmera e GPS, pergunta a captura.js se é hora, tranca a foto e guarda.
import { nova, ler, olhar, situacao, IMPEDEM, REGRA } from './captura.js';
import { novoCofre, novoCodigo, trancar, rotuloDaFoto } from './comum/cofre.js';
import { gravarExif } from './comum/exif.js';
import { lugar } from './cidades.js';
import { acharCidade } from './mapa.js';
import { simular } from './simular.js';
import { gerarArquivo } from './saida.js';
import { aquecer } from './tratar.js';
import * as guarda from './guarda.js';
import * as lente from './lente.js';
import * as aparelho from './aparelho.js';
import * as envio from './envio.js';

export let estado = { pronta: false, tela: 'inicio', rotas: [], aberta: null, ajustes: { veiculo: '', distancia: 15 }, rota: null, situacao: 'procurando', pontos: [], ponto: null, lugar: null, mapa: null, ultima: 0, aviso: '', erroCamera: '', erroGps: '', envio: envio.situacao };
const ouvintes = new Set();
export const observar = f => { ouvintes.add(f); return () => ouvintes.delete(f); };
export const mudar = p => { estado = { ...estado, ...p }; ouvintes.forEach(f => f()); };
let tempoAviso = 0;
export function avisar(aviso) { clearTimeout(tempoAviso); mudar({ aviso }); tempoAviso = setTimeout(() => mudar({ aviso: '' }), 6000); }

const pad = n => String(n).padStart(2, '0');
export const horaLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const RETOMAR = 4 * 3600e3; // rota esquecida aberta há mais tempo que isso é encerrada

let sessao = 0, cofre = null, video = null, cena = null, cap = nova(), visao = {}, amb = {}, espia = null, vigia = 0, teste = null, fila = Promise.resolve(), naFila = 0, mapaPedido = false, tentativa = 0;
const agora = () => (teste ? teste.agora() : performance.now());

// ---------- Começo e lista de rotas ----------
export async function preparar() {
  cofre = await guarda.lerItem('aparelho');
  if (!cofre) { cofre = { id: novoCodigo().slice(0, 4), ...(await novoCofre()) }; await guarda.gravarItem('aparelho', cofre); }
  const ajustes = { ...estado.ajustes, ...(await guarda.lerItem('ajustes')) };
  // O envio para a central só olha: se ele falhar ao abrir, o app segue como se não houvesse central.
  await envio.preparar(cofre, { mudou: e => mudar({ envio: e }), rotaMudou: () => { if (estado.tela === 'inicio') recarregar(); }, olhando: () => (estado.tela === 'captura' && estado.rota ? { ponto: estado.ponto, bateria: estado.aparelho ? estado.aparelho.bateria : undefined, rota: estado.rota.id, total: estado.rota.total, metros: Math.round(estado.rota.metros || 0) } : null) }).catch(e => console.warn('envio:', e));
  let rotas = await guarda.listarRotas();
  for (const r of rotas.filter(x => x.aberta)) if (r.simulada || Date.now() - new Date(r.fim).getTime() > RETOMAR || !r.total) await (r.total ? guarda.mudarRota(r.id, { aberta: false }) : descartar(r));
  rotas = await guarda.listarRotas();
  mudar({ pronta: true, ajustes, rotas, aberta: rotas.find(r => r.aberta && !r.simulada) || null });
  // O app fechou depois de começar e não sobrou rota para continuar: aquela chamada acabou.
  const c = envio.chamadaAtual();
  if (c && c.comecou && !estado.aberta) await envio.encerrarChamada();
  envio.acordar();
  const limpar = () => limparEnviadas().catch(e => console.warn('limpeza:', e.message));
  limpar(); setInterval(limpar, 600000);
  aquecer().catch(e => console.warn('detector:', e.message));
}
// Apaga do celular e, se a central já sabia da rota, deixa anotado para avisar que ela acabou.
const UM_DIA = 864e5;
// O que já chegou ao banco não é apagado pela pessoa: some sozinho um dia depois de a central confirmar que recebeu tudo.
export const noBanco = r => !!r.guardadaEm || (!r.enviada && !!r.enviadas && !envio.deOutro(r));
async function limparEnviadas() {
  const velhas = (await guarda.listarRotas()).filter(r => !r.aberta && r.guardadaEm && Date.now() - r.guardadaEm >= UM_DIA);
  for (const r of velhas) await guarda.apagarRota(r.id);
  if (velhas.length) await recarregar();
}
async function descartar(r) { await envio.esquecer(r).catch(() => {}); await guarda.apagarRota(r.id); }
// O veículo fica lembrado para a próxima vez. Nome e telefone, não: o próximo motorista pode ser outro.
export async function pedirLiberacao(ficha) { const motivo = await envio.pedir(ficha); if (!motivo) ajustar({ veiculo: ficha.veiculo.trim() }); return motivo; }
export const largar = () => envio.encerrarChamada();
const recarregar = async () => { const rotas = await guarda.listarRotas(); mudar({ rotas, aberta: rotas.find(r => r.aberta && !r.simulada) || null }); };
export function ajustar(p) { const ajustes = { ...estado.ajustes, ...p }; mudar({ ajustes }); guarda.gravarItem('ajustes', ajustes); }
export async function fecharAberta() { if (estado.aberta) await guarda.mudarRota(estado.aberta.id, { aberta: false }); await recarregar(); await envio.encerrarChamada(); envio.acordar(); }
export const gerar = (rota, aoAndar) => gerarArquivo(rota, cofre.chave, aoAndar);
export async function apagar(id) { const r = (await guarda.listarRotas()).find(x => x.id === id); if (r && noBanco(r)) { await recarregar(); avisar('Esta rota já está na central e não pode ser apagada.'); return; } if (r) await descartar(r); else await guarda.apagarRota(id); await recarregar(); envio.acordar(); }
export async function exportada(id) { await guarda.mudarRota(id, { exportadaEm: horaLocal() }); await recarregar(); }

// ---------- Câmera e GPS ----------
async function ligarCamera(qual) {
  mudar({ cameraPronta: false });
  try { await lente.ligar(video, qual); mudar({ erroCamera: '', cameraPronta: true }); } catch (e) {
    console.warn('câmera:', e.name, e.message);
    mudar({ erroCamera: e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'negada' : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'sem' : 'ocupada' });
  }
}
export async function trocarCamera() {
  const l = await lente.cameras().catch(() => []), i = l.indexOf(lente.qual());
  if (l.length < 2) { avisar('Este celular só mostrou uma câmera.'); return; }
  await ligarCamera(l[(i + 1) % l.length]);
}
// No app Android as posições chegam direto do GPS do aparelho. "feita" é a hora da medida, no relógio dele.
window.aoGps = p => {
  if (estado.tela !== 'captura' || estado.simulada) return;
  if (p.erro !== undefined) { mudar({ erroGps: p.erro }); return; }
  if (estado.erroGps) mudar({ erroGps: '' });
  const atraso = Math.max(0, aparelho.relogio() - p.feita);
  aoLer({ lat: p.lat, lng: p.lng, precisao: p.precisao, velocidade: p.velocidade, rumo: p.rumo, atraso, t: performance.now() - atraso });
};
// No navegador o relógio do GPS pode estar adiantado ou atrasado. A leitura mais rápida das últimas vinte serve de referência.
let idades = [];
function atrasoDe(p) {
  const a = Date.now() - p.timestamp;
  if (!Number.isFinite(a)) return 0;
  idades = [...idades.slice(-19), a];
  return a - Math.min(...idades);
}
function desligarGps() {
  if (aparelho.espiarGps) aparelho.espiarGps(false);
  if (espia !== null) navigator.geolocation.clearWatch(espia);
  espia = null;
}
function ligarGps() {
  desligarGps();
  if (aparelho.espiarGps) { aparelho.espiarGps(true); return; }
  if (!navigator.geolocation) { mudar({ erroGps: 'sem' }); return; }
  espia = navigator.geolocation.watchPosition(p => {
    const c = p.coords, atraso = atrasoDe(p);
    if (estado.erroGps) mudar({ erroGps: '' });
    aoLer({ lat: c.latitude, lng: c.longitude, precisao: c.accuracy, velocidade: c.speed, rumo: c.heading, atraso, t: performance.now() - atraso });
  }, e => { if (e.code === 1) mudar({ erroGps: 'negado' }); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}

export async function abrirCaptura({ simulada = false } = {}) {
  cap = nova(estado.ajustes.distancia); visao = {}; amb = {}; mapaPedido = false;
  mudar({ tela: 'captura', simulada, rota: null, pontos: [], ponto: null, lugar: null, mapa: null, ultima: 0, situacao: 'procurando', erroCamera: '', erroGps: '', cameraPronta: simulada, fim: false });
  aparelho.manterAcesa(true); aparelho.guardarParaSempre();
  const minha = ++sessao;
  vigia = setInterval(vigiar, 1000);
  await new Promise(r => setTimeout(r, 0));
  if (simulada) {
    const t = await simular({ aoLer, aoCena: i => { cena = i; mostrar(i); }, aoFim: () => { mudar({ fim: true }); avisar('A rota de teste acabou. Toque em Encerrar.'); } });
    if (minha !== sessao) { t.parar(); return; } // saiu antes de as fotos abrirem
    teste = t;
    if (estado.rota) t.andar(); // começou a rota antes de as fotos abrirem
  } else { ligarGps(); await ligarCamera(); }
  olharAparelho();
}
let mostrar = () => {};
export const aoMostrar = f => { mostrar = f; if (cena) f(cena); };
export const usarVideo = v => { video = v; };

function aoLer(l) {
  cap = ler(cap, l);
  if (cap.ponto === l) {
    if (!mapaPedido) { mapaPedido = true; acharCidade(l).then(mapa => mudar({ mapa, semMapa: !mapa })).catch(() => { mapaPedido = false; }); }
    mudar({ ponto: l, lugar: estado.mapa ? lugar(estado.mapa, l) : null });
  }
  if (cap.tirar && estado.rota && !IMPEDEM.includes(situacao(cap, agora(), amb))) tirar(l);
  atualizar();
}
const atualizar = () => { const s = situacao(cap, agora(), amb); if (s !== estado.situacao) mudar({ situacao: s }); };

// Uma vez por segundo: a câmera ainda vê? Está tampada ou escuro? A cada 10 segundos: bateria, calor e espaço.
let volta = 0;
function vigiar() {
  if (!estado.simulada) {
    const viva = lente.viva(video);
    amb.camera = viva ? 'ok' : 'parou';
    if (viva) { visao = olhar(visao, lente.claridade(video)); amb.tampada = visao.tampada; amb.escuro = visao.escuro; tentativa = 0; }
    else if (document.visibilityState === 'visible' && estado.erroCamera !== 'negada' && ++tentativa % 4 === 0) ligarCamera();
  }
  if (++volta % 10 === 0) olharAparelho();
  atualizar();
  mudar({});
}
async function olharAparelho() {
  const a = await aparelho.estadoDoAparelho().catch(() => ({}));
  amb.cheia = Number.isFinite(a.livre) && a.livre < REGRA.livre;
  amb.quente = Number.isFinite(a.temperatura) && a.temperatura >= REGRA.quente;
  if (!estado.simulada && a.gps === false) mudar({ erroGps: 'desligado' }); else if (a.gps && estado.erroGps === 'desligado') mudar({ erroGps: '' });
  mudar({ aparelho: a });
}
// A pessoa saiu para liberar a câmera ou ligar o GPS e voltou: tenta de novo sozinho.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || estado.tela !== 'captura' || estado.simulada) return;
  if (estado.erroGps) { mudar({ erroGps: '' }); ligarGps(); olharAparelho(); }
  if (estado.erroCamera) ligarCamera();
});

export const metrosAgora = () => cap.metros;

// ---------- Rota ----------
const novaRota = () => {
  const inicio = horaLocal(), { distancia } = estado.ajustes, c = envio.chamadaAtual(), veiculo = c ? c.veiculo : estado.ajustes.veiculo;
  return { id: `r${inicio.replace(/\D/g, '')}-${novoCodigo().slice(0, 4).toLowerCase()}`, inicio, fim: inicio, veiculo: veiculo.trim(), distancia, aparelho: cofre.id, orgao: envio.orgaoAtual(), simulada: estado.simulada, metros: 0, total: 0, bytes: 0, aberta: true, ...(c ? { chamada: { id: c.id, veiculo: c.veiculo, motorista: c.motorista, telefone: c.telefone } } : {}) };
};
export async function comecar(continuar) {
  // Com central, só começa quem foi liberado. A tela já não mostra o botão; isto é para o caso de a resposta mudar no meio.
  const c = envio.chamadaAtual();
  if (!continuar && envio.situacao.configurado && !(c && c.estado === 'liberada')) { avisar('A central ainda não liberou este aparelho.'); return; }
  if (!continuar && estado.aberta) { await guarda.mudarRota(estado.aberta.id, { aberta: false }); await recarregar(); }
  await envio.comecouChamada();
  const rota = continuar || await guarda.criarRota(novaRota());
  cap = { ...cap, metros: rota.metros, foto: null };
  const pontos = [];
  if (continuar) for (let n = Math.max(1, rota.total - 200); n <= rota.total; n++) { const f = await guarda.umaFoto(rota.id, n); if (f && Number.isFinite(f.lat)) pontos.push({ lat: f.lat, lng: f.lng }); }
  mudar({ rota, pontos, fim: false });
  if (teste) teste.andar();
  envio.acordar(); envio.mandarPosicao();
}

// A imagem é tirada na hora. Trancar e gravar vêm em seguida, uma foto por vez e em ordem.
export function tirar(l, manual) {
  if (naFila > 4) { avisar('O celular está lento e pulou uma foto.'); return; }
  const recente = l || (cap.ponto && agora() - cap.ponto.t < REGRA.semGps ? cap.ponto : null), em = horaLocal();
  let jpeg;
  try { jpeg = lente.fotografar(teste ? cena : video); } catch (e) { if (manual) avisar(e.message); return; }
  naFila++;
  const { metros } = cap;
  fila = fila.then(() => gravar(jpeg, recente, em, metros)).catch(e => {
    if (e && e.name === 'QuotaExceededError') amb.cheia = true; else avisar('Uma foto não foi guardada. Se repetir, encerre a rota e abra o app de novo.');
  }).then(() => { naFila--; });
}
async function gravar(jpeg, l, em, metros) {
  const r = estado.rota, n = r.total + 1, arredonda = (x, k) => (Number.isFinite(x) ? Math.round(x * k) / k : undefined);
  const meta = l ? { lat: arredonda(l.lat, 1e6), lng: arredonda(l.lng, 1e6), precisao: arredonda(l.precisao, 1), rumo: arredonda(l.rumo, 1), velocidade: arredonda(l.velocidade, 10) } : {};
  const dados = await trancar(cofre.chave, new Uint8Array(gravarExif(jpeg, { em, lat: meta.lat, lng: meta.lng, rota: r.id, n })), rotuloDaFoto(r.id, n));
  const rota = await guarda.guardarFoto({ rota: r.id, n, em, ...meta, dados: dados.buffer }, metros);
  mudar({ rota, ultima: Date.now(), pontos: l ? [...estado.pontos, { lat: l.lat, lng: l.lng }] : estado.pontos });
  if (n >= REGRA.fotos) await trocarDeRota();
  envio.chegou(); // a foto já está guardada: daqui em diante o envio corre por fora e não segura a próxima
}
// Rota cheia: fecha esta e segue em outra, sem parar de fotografar.
async function trocarDeRota() {
  await guarda.mudarRota(estado.rota.id, { aberta: false });
  cap = { ...cap, metros: 0 };
  mudar({ rota: await guarda.criarRota(novaRota()) });
}

export async function sair() {
  sessao++;
  clearInterval(vigia);
  desligarGps();
  if (teste) teste.parar();
  await fila;
  teste = null; cena = null;
  lente.desligar(); aparelho.manterAcesa(false); aparelho.escurecer(false);
  const { rota } = estado;
  if (rota) await (rota.total ? guarda.mudarRota(rota.id, { aberta: false }) : descartar(rota));
  await recarregar();
  // Encerrou a rota: a chamada acaba junto. Saiu sem nenhuma foto: ela continua valendo, para tentar de novo.
  const c = envio.chamadaAtual();
  if (rota && c && estado.rotas.some(r => r.chamada && r.chamada.id === c.id)) await envio.encerrarChamada(); else if (rota) await envio.naoComecou();
  mudar({ tela: 'inicio', rota: null, recente: rota && rota.total ? rota.id : null });
  envio.acordar();
}
