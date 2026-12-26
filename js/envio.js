// Envio automático para a central: enquanto o caminhão anda, cada foto é tratada (pessoas e veículos borrados) e sobe logo depois de gravada, e a posição vai a cada 10 segundos.
// Nada aqui segura a câmera: a foto primeiro fica guardada no celular (rota.js e guarda.js) e só depois entra nesta fila.
// Sem sinal, a fila espera e volta sozinha. O que já subiu fica anotado na própria rota ("enviadas"), então nada vai duas vezes.
// A central só recebe a foto tratada. Se o tratamento falhar, a foto espera aqui: nada sai sem borrão.
import { SERVIDOR } from '../config.js';
import * as guarda from './guarda.js';
import { fichaDaFoto, fecharRota, fotoTratada, nomeDaFoto } from './saida.js';

const ITEM = 'central'; // onde ficam, na memória do celular, o login do aparelho e a ligação com o órgão
const PRIMEIRA = 4000, TETO = 300000, TETO_ANDANDO = 30000; // espera entre tentativas quando a central falha: dobra a cada vez, até o teto
const SEM_REDE = 8000; // sem internet não é culpa da central: tenta sempre neste ritmo, para enviar assim que o sinal voltar, mesmo que o celular não avise
const DE_NOVO = 300000; // rota que a central recusou só é tentada outra vez depois disto
const INSISTE = 3; // "sem permissão" com o aparelho ainda ligado costuma ser passageiro: tenta estas vezes na espera curta antes de pôr a rota de lado
const RELER = [300, 1000, 2500]; // foto que não abriu: espera e tenta ler de novo antes de desistir dela
const POSICAO = 10000;
const PERGUNTA = 4000, SEGURA = 10000; // de quanto em quanto tempo pergunta se a central já liberou: na tela de espera, e com rota guardada esperando

// Só https. O endereço local sem https existe para os testes.
function conferir(s) {
  try {
    const u = new URL(s.url), local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    if (s.chave && (u.protocol === 'https:' || (u.protocol === 'http:' && local))) return { url: u.origin, chave: String(s.chave) };
  } catch (e) { /* vazio ou torto: fica sem envio */ }
  return null;
}
const cfg = conferir(SERVIDOR || {});

// "chamada" é quem está usando o aparelho agora: { id, veiculo, motorista, telefone, estado, comecou }. "encerrar" são as que acabaram e a central ainda não sabe.
// "auto" é o último jeito de liberar que a central informou: no automático, dá para começar sem internet.
const ZERO = { sessao: null, ligacao: null, fechar: [], chamada: null, encerrar: [], auto: false };
let cofre = null, mem = { ...ZERO }, aoMudar = () => {}, aoRota = () => {}, olhar = () => null;
export let situacao = { configurado: !!cfg, ligado: false, orgao: '', revogado: false, perdida: false, enviando: false, falha: '', recusou: false, pronto: false, feitas: 0, esperando: 0, chamada: null, segurando: false, negou: false };
function publicar(p) {
  const l = mem.ligacao;
  situacao = { ...situacao, ...p, ligado: !!l, orgao: l ? l.nome : '', revogado: !!(l && l.revogado), perdida: !!mem.perdida, chamada: mem.chamada };
  aoMudar(situacao);
}
const salvar = () => guarda.gravarItem(ITEM, { servidor: cfg.url, ...mem });
const pode = () => !!(cfg && cofre && mem.sessao && mem.ligacao && !mem.ligacao.revogado && !mem.perdida);

// A frase que a tela mostra. Vazia quando não há o que dizer.
export function frase(s) {
  if (s.revogado) return 'Aparelho desligado pela central';
  if (s.perdida) return 'A ligação com a central se perdeu';
  if (!s.ligado) return '';
  const n = s.esperando, fotos = `${n} ${n === 1 ? 'foto' : 'fotos'} esperando`;
  if (s.falha === 'tratar') return `Não consegui borrar rostos e placas${n ? `: ${fotos}` : ''}. Tentando de novo`;
  if (s.falha === 'rede') return n ? `Sem internet: ${fotos}` : 'Sem internet: o envio continua quando o sinal voltar';
  if (s.falha) return n ? `A central não respondeu: ${fotos}` : 'A central não respondeu. Tentando de novo';
  if (s.enviando) return n ? `Enviando ${s.feitas + 1} de ${s.feitas + n}` : s.pronto ? 'Tudo enviado' : 'Terminando de enviar';
  if (s.segurando) return `Esperando a central liberar para enviar${n ? `: ${n} ${n === 1 ? 'foto' : 'fotos'}` : ''}`;
  if (s.recusou) return 'A central não aceitou uma rota. Tentando de novo mais tarde';
  return s.pronto ? 'Tudo enviado' : 'Esperando para enviar';
}

// ---------- Conversa com o servidor ----------
// tipo: 'rede' (não chegou lá), 'ocupado' (chegou, mas é para tentar depois), 'negado' (sem permissão), 'recusado' (pedido que ele não aceita), 'perdida' (o login do aparelho não vale mais)
function falha(tipo, status, corpo) { const e = new Error((corpo && (corpo.message || corpo.msg)) || tipo); e.tipo = tipo; e.status = status; return e; }

async function http(caminho, { corpo, token, prazo = 30000 } = {}) {
  const binario = corpo instanceof Uint8Array, corta = new AbortController(), tempo = setTimeout(() => corta.abort(), prazo);
  try {
    const r = await fetch(cfg.url + caminho, {
      method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: corta.signal,
      headers: { apikey: cfg.chave, 'Content-Type': binario && !/\.json$/.test(caminho) ? 'image/jpeg' : 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: binario ? corpo : JSON.stringify(corpo || {}),
    });
    const t = await r.text();
    let j = null;
    try { j = JSON.parse(t); } catch (e) { /* resposta sem JSON */ }
    // A guarda de arquivos do Supabase às vezes responde 400 e põe o número de verdade dentro do corpo.
    const dentro = j && /^\d{3}$/.test(String(j.statusCode)) ? Number(j.statusCode) : 0;
    return { status: dentro || r.status, j };
  } catch (e) { throw falha('rede'); } finally { clearTimeout(tempo); }
}

function guardarSessao(j) {
  mem.sessao = { acesso: j.access_token, renova: j.refresh_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return salvar();
}
// A renovação troca de valor a cada uso, por isso só uma por vez e gravada antes de qualquer outra coisa.
let renovando = null;
async function renovar() {
  const { status, j } = await http('/auth/v1/token?grant_type=refresh_token', { corpo: { refresh_token: mem.sessao.renova } });
  if (status === 200 && j && j.access_token) { await guardarSessao(j); return mem.sessao.acesso; }
  const motivo = j ? `${j.error_code || ''} ${j.error || ''} ${j.code || ''}` : '';
  if ((status === 400 || status === 401 || status === 403) && /refresh_token|invalid_grant|session_not_found|session_expired|user_not_found|user_banned/.test(motivo)) {
    mem.perdida = true; await salvar(); publicar({});
    throw falha('perdida', status, j);
  }
  throw falha('ocupado', status, j);
}
async function entrar() {
  const s = mem.sessao;
  if (!s || mem.perdida) throw falha('perdida');
  if (s.expira - Date.now() > 60000) return s.acesso;
  renovando = renovando || renovar().then(t => { renovando = null; return t; }, e => { renovando = null; throw e; });
  return renovando;
}
// O servidor disse que o passe venceu? A API responde 401. A guarda de arquivos responde 400 ou 403 com "jwt expired" no corpo.
// Acontece quando o relógio do celular volta atrás e o app acha que o passe ainda vale.
const venceu = ({ status, j }) => status === 401 || ((status === 400 || status === 403) && !!j && /jwt|jws|token|expired|exp\b/i.test(`${j.message || ''} ${j.msg || ''} ${j.error_description || ''}`));
// Chamada com o login do aparelho. Se o servidor disser que o login venceu antes da hora, renova e tenta mais uma vez.
async function chamar(caminho, corpo, prazo) {
  for (let vez = 0; ; vez++) {
    const r = await http(caminho, { corpo, token: await entrar(), prazo });
    if (!venceu(r) || vez) return r;
    mem.sessao.expira = 0;
  }
}
function aceito({ status, j }) {
  if (status >= 200 && status < 300) { if (situacao.falha) publicar({ falha: '' }); return j; } // respondeu: a rede voltou
  throw falha(status === 401 || status === 403 ? 'negado' : status === 408 || status === 425 || status === 429 || status >= 500 ? 'ocupado' : 'recusado', status, j);
}
const rpc = async (nome, args, prazo) => aceito(await chamar(`/rest/v1/rpc/${nome}`, args, prazo));
// Arquivo que já está lá conta como enviado: a resposta da primeira vez pode ter se perdido no caminho.
async function subir(caminho, dados) {
  // Prazo folgado para sinal fraco: uma foto de 400 kB tem uns 4 minutos. Cortar antes só faria recomeçar do zero.
  const r = await chamar(`/storage/v1/object/rotas/${caminho}`, dados, 60000 + dados.length / 2);
  if (r.status === 409 || (r.j && r.j.error === 'Duplicate')) { if (situacao.falha) publicar({ falha: '' }); return; }
  aceito(r);
}

// Pergunta ao servidor se este aparelho continua ligado. É assim que ele fica sabendo que a central o desligou.
async function conferirLigacao() {
  const j = await rpc('minha_ligacao', {});
  if (j && j.aparelho) mem.ligacao = { orgao: j.orgao, nome: j.orgao_nome, aparelho: j.aparelho, revogado: !!j.revogado };
  else mem.perdida = true;
  await salvar();
  publicar({});
}

// ---------- Ligar o aparelho a um órgão ----------
// Devolve '' se ligou, ou a frase que explica por que não.
export async function ligar(codigo, nome) {
  if (!cfg || !cofre) return 'O envio automático ainda não foi configurado neste app.';
  const c = String(codigo || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (c.length !== 8) return 'O código da central tem 8 letras e números.';
  try {
    // O que já foi gravado é do órgão de antes. Fica anotado, para não ir parar em outro se o aparelho trocar de central.
    if (mem.ligacao) for (const r of await guarda.listarRotas()) if (!r.orgao && !deOutro(r)) await guarda.mudarRota(r.id, { orgao: mem.ligacao.orgao });
    // Aparelho desligado pela central não volta com o mesmo login: entra de novo, como um aparelho novo.
    if (!mem.sessao || mem.perdida || (mem.ligacao && mem.ligacao.revogado)) {
      const { status, j } = await http('/auth/v1/signup', { corpo: {} });
      if (status !== 200 || !j || !j.access_token) return status >= 400 && status < 500 && status !== 429 ? 'A central não está aceitando aparelhos novos. Avise quem cuida do sistema.' : 'A central não respondeu. Tente de novo daqui a pouco.';
      mem = { ...ZERO };
      await guardarSessao(j);
      publicar({ falha: '', recusou: false, pronto: false, enviando: false, feitas: 0, esperando: 0 });
    }
    const { status, j } = await chamar('/rest/v1/rpc/ligar_aparelho', { codigo: c, apelido: cofre.id, nome: nome || '', ficha: null });
    if (status === 200 && j && j.aparelho) {
      mem.ligacao = { orgao: j.orgao, nome: j.orgao_nome, aparelho: j.aparelho, revogado: false };
      abertas.clear(); tentadas.clear(); problemas.clear(); negadas.clear();
      await salvar(); conferida = true; publicar({}); acordar();
      return '';
    }
    if (j && j.code === 'convite_invalido') return `Código errado, vencido ou já usado. Peça outro à central.${j.restam <= 3 ? ` ${j.restam === 1 ? 'Resta 1 tentativa' : `Restam ${j.restam} tentativas`}.` : ''}`;
    if (j && j.code === 'travado') return 'Códigos errados demais. Espere uma hora e peça um código novo à central.';
    return 'A central não aceitou. Tente de novo daqui a pouco.';
  } catch (e) { return e.tipo === 'rede' ? 'Sem internet. Ligue o Wi-Fi ou os dados do celular e tente de novo.' : 'Não consegui ligar à central. Tente de novo daqui a pouco.'; }
}

// ---------- Chamada: quem está usando o aparelho ----------
const dados = ({ id, veiculo, motorista, telefone }) => ({ id, veiculo, motorista, telefone });
const novoId = () => `c${Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('')}`;
// O que falta na ficha, ou ''. O servidor confere de novo.
export function conferirFicha({ veiculo, motorista, telefone }) {
  if (!String(veiculo || '').trim()) return 'Escreva o veículo. Por exemplo: caminhão 07.';
  if (String(motorista || '').trim().length < 3) return 'Escreva o nome do motorista.';
  const n = String(telefone || '').replace(/\D/g, '').length;
  return n < 10 || n > 13 ? 'Escreva o telefone com DDD.' : '';
}
// Manda a ficha para a central (e liga o aparelho antes, se ainda não estiver). Devolve '' se o pedido foi feito, ou a frase que explica por que não.
export async function pedir({ codigo, ...ficha }) {
  const falta = conferirFicha(ficha);
  if (falta) return falta;
  if (!pode()) { const motivo = await ligar(codigo, ficha.veiculo.trim()); if (motivo) return motivo; }
  await encerrarChamada();
  const c = { id: novoId(), veiculo: ficha.veiculo.trim(), motorista: ficha.motorista.trim(), telefone: ficha.telefone.trim(), estado: 'pedindo', comecou: false }; // "pedindo": a central ainda não respondeu nada, e a ficha continua na tela
  mem.chamada = c; await salvar(); publicar({ negou: false });
  try { await perguntar(); return ''; } catch (e) {
    if (mem.chamada !== c) return '';
    // Sem internet, só começa se a central estava no automático. O pedido sobe junto com as fotos, quando o sinal voltar.
    if (e.tipo !== 'negado' && e.tipo !== 'recusado' && mem.auto) { mem.chamada = { ...c, estado: 'liberada' }; await salvar(); publicar({}); return ''; }
    await encerrarChamada(); // o pedido pode ter chegado lá mesmo com a resposta perdida
    if (e.tipo === 'negado') { await conferirLigacao().catch(() => {}); if (!pode()) return ''; }
    return e.tipo === 'rede' ? 'Sem internet. A central precisa liberar o aparelho antes de começar.' : e.tipo === 'recusado' && e.message !== 'recusado' ? e.message : 'A central não respondeu. Tente de novo daqui a pouco.';
  }
}
const contarChamada = (c, mais) => rpc('chamada', { p: { ...dados(c), ...mais } }, 10000);
// Pergunta à central pela chamada de agora. Quem já começou a rota não é interrompido por aqui.
async function perguntar() {
  const c = mem.chamada;
  if (!c) return;
  const j = await contarChamada(c, { comecou: c.comecou });
  if (!j || !j.estado) throw falha('ocupado');
  if (mem.auto !== !!j.auto) mem.auto = !!j.auto;
  if (mem.chamada && mem.chamada.id === c.id && !mem.chamada.comecou) {
    if (j.estado === 'recusada' || j.encerrada) { mem.chamada = null; publicar({ negou: j.estado === 'recusada' }); } else mem.chamada = { ...mem.chamada, estado: j.estado };
  }
  if (mem.chamada && mem.chamada.id === c.id) mem.chamada = { ...mem.chamada, sabida: true };
  await salvar(); publicar({});
  if (mem.chamada && mem.chamada.estado === 'esperando') esperarResposta();
}
let pergunta = 0;
function esperarResposta() {
  clearTimeout(pergunta);
  pergunta = setTimeout(() => {
    if (!pode() || !mem.chamada || mem.chamada.estado !== 'esperando') return;
    if (document.visibilityState !== 'visible') return; // volta a perguntar quando a tela acender
    perguntar().then(() => { if (situacao.falha) publicar({ falha: '' }); }, e => { if (e.tipo === 'rede') publicar({ falha: 'rede' }); else if (e.tipo === 'negado') conferirLigacao().catch(() => {}); esperarResposta(); });
  }, PERGUNTA);
}
export const chamadaAtual = () => mem.chamada;
// A rota começou: a central fica sabendo na próxima conversa.
// Saiu da câmera sem nenhuma foto: volta a valer o que a central responder, inclusive se ela recusou nesse meio-tempo.
export async function naoComecou() { if (mem.chamada && mem.chamada.comecou) { mem.chamada = { ...mem.chamada, comecou: false, sabida: false }; await salvar(); publicar({}); } }
export async function comecouChamada() { if (mem.chamada && !mem.chamada.comecou) { mem.chamada = { ...mem.chamada, comecou: true }; await salvar(); publicar({}); } }
// Terminou de usar (encerrou a rota, desistiu ou trocou de motorista). Fica anotado e a central é avisada assim que der.
export async function encerrarChamada() {
  const c = mem.chamada;
  clearTimeout(pergunta);
  if (!c) return;
  mem.chamada = null; mem.encerrar = [...mem.encerrar, { ...dados(c), comecou: c.comecou }].slice(-200);
  await salvar(); publicar({}); acordar();
}
async function avisarEncerradas() {
  for (const c of mem.encerrar.slice()) {
    try { await contarChamada(c, { comecou: c.comecou, encerrada: true }); } catch (e) { if (e.tipo !== 'recusado') throw e; }
    mem.encerrar = mem.encerrar.filter(x => x.id !== c.id);
    await salvar();
  }
}

// ---------- A fila ----------
const abertas = new Set(), tentadas = new Set(), problemas = new Map(), negadas = new Map(), fichas = new Map(); // só desta vez que o app abriu: rotas já avisadas ao servidor, rotas cujo aviso pode ter chegado lá, rotas recusadas, recusas seguidas por falta de permissão e fichas das fotos já lidas
const seguras = new Set(); // rotas cuja chamada a central ainda não liberou
let conferida = false, rodando = false, denovo = false, voltou = false, relogio = 0, espera = 0;
const pausa = (ms = 0) => new Promise(r => setTimeout(r, ms)); // deixa a tela e a câmera trabalharem entre uma foto e outra
const FORMATO = 2; // 2: foto borrada (.jpg). A versão antiga do app mandava a foto trancada, que a central não abre mais: o que foi assim sobe de novo
export const orgaoAtual = () => (mem.ligacao ? mem.ligacao.orgao : undefined);
// Rota gravada para um órgão nunca vai para outro (regra 3 do CLAUDE.md): espera aqui, e dá para gerar o arquivo dela.
// A versão antiga não anotava o órgão: se a rota já tinha ido para outra ligação, na dúvida ela também espera.
export const deOutro = r => !!(mem.ligacao && (r.orgao ? r.orgao !== mem.ligacao.orgao : r.destino && r.destino !== mem.ligacao.aparelho));
const jaForam = r => (r.destino === mem.ligacao.aparelho && r.formato === FORMATO ? r.enviadas || 0 : 0);
// A rota que está andando vai primeiro, para a central ver ao vivo. Depois as antigas, da mais velha para a mais nova.
const pendentes = rotas => rotas.filter(r => !r.enviada && !deOutro(r)).sort((a, b) => (a.aberta !== b.aberta ? (a.aberta ? -1 : 1) : a.inicio < b.inicio ? -1 : 1));
// Em dia: nenhuma foto esperando e nenhuma rota encerrada por avisar. A rota que ainda anda não conta como pendência.
const emDia = rotas => rotas.every(r => r.aberta && jaForam(r) >= r.total);
const contar = rotas => rotas.reduce((s, r) => s + Math.max(0, r.total - jaForam(r)), 0);

// Tenta agora: ao abrir o app, quando a rede volta, quando a rota começa ou termina.
export function acordar() { espera = 0; if (rodando) voltou = true; tentar(); } // um motivo novo para tentar: a espera recomeça curta
function tentar() {
  if (!pode()) return;
  clearTimeout(relogio); relogio = 0;
  if (rodando) { denovo = true; return; }
  rodar();
}
// Uma foto acabou de ser guardada. Se a fila está esperando a rede voltar, não insiste a cada foto: só conta mais uma.
// Com uma tentativa no ar, só pede mais uma volta: a espera entre tentativas continua crescendo enquanto a rede não melhora.
export function chegou() {
  if (!pode()) return;
  if (rodando) { denovo = true; if (situacao.falha) publicar({ esperando: situacao.esperando + 1 }); return; }
  if (relogio && situacao.falha) publicar({ esperando: situacao.esperando + 1 }); else acordar();
}
function agendar(ms) { clearTimeout(relogio); relogio = setTimeout(() => { relogio = 0; tentar(); }, ms); }

async function rodar() {
  rodando = true;
  let erro = null;
  publicar({ enviando: true });
  voltou = false;
  try { do { denovo = false; await passada(); } while (denovo && pode()); } catch (e) { erro = e; }
  if (erro && erro.tipo === 'negado') try { await conferirLigacao(); } catch (e) { erro = e; }
  rodando = false;
  if (!pode()) { publicar({ enviando: false, falha: '' }); return; }
  if (!erro) {
    espera = 0;
    publicar({ enviando: false, falha: '', recusou: problemas.size > 0, segurando: olhar() ? seguras.has(olhar().rota) : seguras.size > 0, feitas: situacao.esperando ? situacao.feitas : 0 });
    if (seguras.size) agendar(SEGURA); else if (problemas.size) agendar(DE_NOVO);
    return;
  }
  if (!erro.tipo) console.warn('envio:', erro);
  espera = Math.min(espera ? espera * 2 : PRIMEIRA, erro.tipo === 'rede' ? SEM_REDE : olhar() ? TETO_ANDANDO : TETO);
  publicar({ enviando: false, falha: erro.tipo === 'rede' || erro.tipo === 'tratar' ? erro.tipo : 'central' });
  agendar(voltou && erro.tipo === 'rede' ? 200 : espera); // a internet voltou enquanto esta tentativa ainda falhava: não espera
}

async function passada() {
  const antes = pendentes(await guarda.listarRotas());
  publicar({ esperando: contar(antes), pronto: emDia(antes) }); // antes de qualquer conversa: rota recém-encerrada não aparece como "Tudo enviado"
  if (!conferida) { await conferirLigacao(); conferida = true; if (!pode()) return; }
  seguras.clear();
  await avisarEncerradas();
  if (mem.chamada && (!mem.chamada.sabida || mem.chamada.estado === 'esperando')) await perguntar(); // só enquanto a central não respondeu: não pergunta a cada foto
  await avisarApagadas();
  const todas = pendentes(await guarda.listarRotas()), rotas = todas.filter(r => !(Date.now() - problemas.get(r.id) < DE_NOVO));
  publicar({ esperando: contar(rotas), pronto: emDia(todas) });
  for (const r of rotas) {
    try { await enviarRota(r); problemas.delete(r.id); negadas.delete(r.id); } catch (e) {
      if (e.tipo === 'segura') { seguras.add(r.id); continue; } // a central ainda não liberou esta chamada: as fotos esperam aqui
      // Uma rota que a central não aceita não segura as outras.
      if (e.tipo === 'negado') {
        await conferirLigacao(); if (!pode()) return;
        if (await jaFechada(r)) { problemas.delete(r.id); negadas.delete(r.id); continue; }
        // O aparelho continua ligado: foi coisa passageira (passe trocado no meio, por exemplo). Tenta logo de novo, na espera curta.
        const vezes = (negadas.get(r.id) || 0) + 1; negadas.set(r.id, vezes); abertas.delete(r.id);
        if (vezes <= INSISTE) throw falha('ocupado', e.status);
      } else if (e.tipo !== 'recusado') throw e;
      console.warn('envio: a central recusou a rota', r.id, e.status, e.message);
      problemas.set(r.id, Date.now()); abertas.delete(r.id);
    }
    if (denovo) return;
  }
  await avisarApagadas(); // uma rota pode ter sido apagada do celular enquanto esta volta rodava
  const falta = pendentes(await guarda.listarRotas());
  publicar({ esperando: contar(falta.filter(r => !problemas.has(r.id))), pronto: emDia(falta) && !mem.fechar.length });
}
// Rotas apagadas do celular antes de terminar de subir: a central fica sabendo que não vem mais nada.
async function avisarApagadas() {
  for (const id of mem.fechar.slice()) {
    try { await rpc('fechar_rota', { rota: id, resumo: { descartada: true } }); } catch (e) { if (e.tipo !== 'recusado') throw e; }
    mem.fechar = mem.fechar.filter(x => x !== id);
    await salvar();
  }
}

// Lê a foto do celular. No Android uma leitura pode falhar uma vez à toa (memória ocupada): insiste antes de dar a foto por perdida.
async function lerFoto(id, n) {
  for (let vez = 0; ; vez++) {
    const f = await guarda.umaFoto(id, n).catch(e => { console.warn('envio: a foto', n, 'não abriu:', e && e.message); return null; });
    if (f || vez >= RELER.length) return f || null;
    await pausa(RELER[vez]);
  }
}
// A foto como pode sair daqui, já borrada. Nulo se ela não abre. Detector com defeito segura a fila: nada vai sem tratamento.
async function fotoPronta(r, n) {
  const f = await lerFoto(r.id, n);
  if (!f) return null;
  let limpa;
  try { limpa = await fotoTratada(f, cofre.chave); } catch (e) { console.warn('envio: tratamento:', e.message); throw falha('tratar'); }
  return limpa ? { ...f, dados: limpa } : null;
}
async function mandarFoto(pasta, r, n, f) {
  const dados = f.dados, { em, lat, lng, precisao, rumo, velocidade } = f;
  await subir(`${pasta}/${nomeDaFoto(n)}`, dados);
  // "total" diz à central quantas fotos o celular já tirou: ela mostra quantas ainda estão esperando aqui.
  await rpc('registrar_foto', { rota: r.id, n, meta: { em, lat, lng, precisao, rumo, velocidade, total: r.total, metros: n === r.total ? Math.round(r.metros) : undefined, terminou: !r.aberta || undefined }, bytes: dados.length });
}

// A central diz quantas fotos tem. A tela só diz "Já está na central" se forem todas.
// "guardadaEm" é a confirmação: todas as fotos, já borradas, e a ficha estão no banco. Só com ela a rota pode ser apagada sozinha, um dia depois (rota.js).
async function concluir(r, la, naCentral) {
  const inteira = la.tem_fecho === true && la.tratadas >= r.total;
  await guarda.mudarRota(r.id, { enviada: true, naCentral, ...(inteira ? { guardadaEm: Date.now() } : {}) });
  fichas.delete(r.id);
  aoRota();
}
// A central negou um arquivo: pode ser que a rota já esteja encerrada lá e a resposta tenha se perdido. Só pergunta, não encerra.
async function jaFechada(r) {
  if (r.aberta) return false;
  let la;
  try { la = await rpc('fechar_rota', { rota: r.id, resumo: { conferir: true } }); } catch (e) { if (e.tipo === 'recusado' || e.tipo === 'negado') return false; throw e; }
  if (!la || la.aberta !== false) return false;
  await concluir(r, la, Number.isFinite(la.tratadas) ? la.tratadas : la.recebidas); // só conta o que a central consegue abrir
  return true;
}

async function enviarRota(rota) {
  const { orgao, aparelho } = mem.ligacao, pasta = `${orgao}/${aparelho}/${rota.id}`;
  let r = rota;
  if (!abertas.has(r.id)) {
    if (r.chamada) {
      const atual = !!mem.chamada && mem.chamada.id === r.chamada.id, j = await contarChamada(r.chamada, { comecou: true, encerrada: !atual });
      if (j && j.estado === 'esperando') throw falha('segura');
      if (j && j.estado === 'recusada') throw falha('recusado');
    }
    const { id, veiculo, inicio, fim, metros, distancia, total, simulada } = r;
    // Antes de avisar a central, fica anotado para onde a rota vai: se ela for apagada do celular (ou o app fechar) com o aviso
    // ainda a caminho, "esquecer" sabe que precisa encerrá-la lá. Se o aparelho for ligado de novo como outro, ela recomeça do zero.
    tentadas.add(id);
    if (r.destino !== aparelho || r.formato !== FORMATO) r = await guarda.mudarRota(id, { destino: aparelho, orgao, formato: FORMATO, enviadas: 0, puladas: [], naCentral: undefined });
    if (!r) return;
    await rpc('abrir_rota', { r: { id, veiculo, inicio, fim, metros: Math.round(metros), distancia, total, simulada: !!simulada, terminou: !r.aberta, chamada: r.chamada ? r.chamada.id : undefined } });
    abertas.add(id);
    r = await guarda.mudarRota(id, {}); // a rota pode ter sido apagada enquanto o aviso ia: "esquecer" já deixou o recado para a central
    if (!r) { denovo = true; return; }
  }
  const lidas = fichas.get(r.id) || [];
  fichas.set(r.id, lidas);
  while (jaForam(r) < r.total) {
    const n = jaForam(r) + 1, f = await fotoPronta(r, n);
    // Foto que não abre de jeito nenhum fica anotada em "puladas": no fecho ela é tentada mais uma vez e, se não subir, entra em "faltam".
    if (f) { await mandarFoto(pasta, r, n, f); lidas[n] = fichaDaFoto(f); }
    r = await guarda.mudarRota(r.id, f ? { enviadas: n } : { enviadas: n, puladas: [...(r.puladas || []).filter(x => x !== n), n] });
    publicar({ feitas: situacao.feitas + 1, esperando: Math.max(0, situacao.esperando - 1) });
    if (!r) { fichas.delete(rota.id); return; } // a rota foi apagada no meio
    await pausa();
    if (denovo && !r.aberta) return; // chegou foto da rota que está andando: ela passa na frente
  }
  if (r.aberta) return;

  // Rota encerrada: última chance para as fotos puladas. A que abrir agora sobe; a que não abrir fica de fora.
  for (const n of (r.puladas || []).slice()) {
    const f = await fotoPronta(r, n);
    if (!f) continue;
    await mandarFoto(pasta, r, n, f); lidas[n] = fichaDaFoto(f);
    r = await guarda.mudarRota(r.id, { puladas: (r.puladas || []).filter(x => x !== n) });
    if (!r) { fichas.delete(rota.id); return; }
  }
  // Sobe o fecho (o mesmo que vai no arquivo) e avisa que terminou. No fecho, "fotos" são só as que estão mesmo na central.
  const fotos = [], faltam = [], fora = new Set(r.puladas || []);
  for (let n = 1; n <= r.total; n++) {
    let ficha = fora.has(n) ? null : lidas[n];
    if (!ficha && !fora.has(n)) { const f = await lerFoto(r.id, n); ficha = f ? fichaDaFoto(f) : null; if (n % 10 === 0) await pausa(); }
    if (ficha) fotos.push(ficha); else faltam.push(n);
  }
  if (fotos.length) await subir(`${pasta}/rota.json`, fecharRota(r, fotos, faltam));
  const la = await rpc('fechar_rota', { rota: r.id, resumo: { total: r.total, fim: r.fim, metros: Math.round(r.metros) } });
  await concluir(r, la || {}, la && Number.isFinite(la.recebidas) ? la.recebidas : r.total - fora.size);
}

// A rota vai ser apagada do celular. Se a central já sabia dela (ou pode ter ficado sabendo) e ainda não tinha tudo, fica na lista para ser encerrada lá.
export async function esquecer(r) {
  fichas.delete(r.id); problemas.delete(r.id); negadas.delete(r.id);
  const sabia = abertas.delete(r.id) || tentadas.has(r.id);
  if (!cfg || !mem.ligacao || r.enviada || (r.destino !== mem.ligacao.aparelho && !sabia) || mem.fechar.includes(r.id)) return;
  mem.fechar = [...mem.fechar, r.id].slice(-200);
  await salvar();
}

// ---------- Posição ----------
// Vai mesmo com o veículo parado, para a central saber que o aparelho está vivo. Posição perdida não entra em fila: a próxima já vale mais.
let mandando = false, ultimo = null;
export async function mandarPosicao() {
  const o = pode() && olhar();
  if (!o || mandando || seguras.has(o.rota)) return;
  ultimo = o.ponto || ultimo;
  const p = ultimo || {};
  mandando = true;
  try {
    await rpc('posicao', { p: { lat: p.lat, lng: p.lng, precisao: p.precisao, velocidade: p.velocidade, rumo: p.rumo, bateria: o.bateria, rota: o.rota, total: o.total, metros: o.metros } }, 8000);
    if (relogio && situacao.falha) acordar(); // a posição passou: a rede voltou
  } catch (e) {
    if (e.tipo === 'negado') conferirLigacao().catch(() => {});
  } finally { mandando = false; }
}

// ---------- Começo ----------
// "olhar" devolve { ponto, bateria, rota, total, metros } quando há rota andando, ou nulo.
export async function preparar(c, { mudou, rotaMudou, olhando } = {}) {
  cofre = c; aoMudar = mudou || aoMudar; aoRota = rotaMudou || aoRota; olhar = olhando || olhar;
  if (!cfg) return;
  const g = await guarda.lerItem(ITEM).catch(() => null);
  if (g && g.servidor === cfg.url) mem = { ...ZERO, sessao: g.sessao || null, ligacao: g.ligacao || null, fechar: g.fechar || [], chamada: g.chamada || null, encerrar: g.encerrar || [], auto: !!g.auto, ...(g.perdida ? { perdida: true } : {}) };
  publicar({});
  const retomar = () => { acordar(); if (mem.chamada && mem.chamada.estado === 'esperando') esperarResposta(); };
  window.addEventListener('online', retomar);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retomar(); });
  if (mem.chamada && mem.chamada.estado === 'esperando') esperarResposta(); // reaberto na tela de espera, talvez sem sinal
  setInterval(mandarPosicao, POSICAO);
}
