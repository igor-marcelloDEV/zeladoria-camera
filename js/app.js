import { html, render, useState, useLayoutEffect, useRef } from '../vendor/preact-htm.js';
import { DISTANCIAS, IMPEDEM } from './captura.js';
import { nomeCompleto } from './cidades.js';
import { desenhar } from './mapa.js';
import * as R from './rota.js';
import * as aparelho from './aparelho.js';
import { deOutro, frase } from './envio.js';
import { codigoDoEndereco } from './convite.js';

const TRACOS = {
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  zelo: 'M12 21c4-5 7-8 7-12a7 7 0 1 0-14 0c0 4 3 7 7 12ZM9 9.2l2.2 2.3L15.2 7', ok: 'M5 13l5 5L20 6', pausa: 'M9 5v14M15 5v14', alerta: 'M12 4l9 16H3l9-16ZM12 10v4M12 17v.1',
  satelite: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 3', baixar: 'M12 4v11M7 11l5 5 5-5M4 20h16', enviar: 'M21 3L10 14M21 3l-7 18-4-7-7-4 18-7Z',
  trocar: 'M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4', lua: 'M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10Z', apagar: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5', fechar: 'M6 6l12 12M18 6L6 18',
};
const Icone = ({ n, t = 22 }) => html`<svg width=${t} height=${t} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${TRACOS[n]} /></svg>`;

const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const km = m => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
const mega = b => (b < 1e6 ? 'menos de 1 MB' : b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1).replace('.', ',')} GB`);
const quando = s => `${s.slice(8, 10)}/${s.slice(5, 7)} às ${s.slice(11, 16)}`;

function useEstado() {
  const [, bate] = useState(0);
  useLayoutEffect(() => R.observar(() => bate(n => n + 1)), []); // antes de pintar: a memória pode responder logo, e o aviso se perderia
  return R.estado;
}

// ---------- Tela de início ----------
const emHoras = r => { const h = Math.ceil((r.guardadaEm + 864e5 - Date.now()) / 36e5); return h <= 1 ? 'em menos de 1 hora' : `em até ${Math.min(24, h)} horas`; };
function Rota({ r, destaque, central }) {
  const [andamento, setAndamento] = useState(null), [pronto, setPronto] = useState(null), [erro, setErro] = useState(''), [confirma, setConfirma] = useState(false);
  const gerar = async () => {
    setErro(''); setPronto(null); setAndamento(0);
    let ultimo = 0;
    try { const p = await R.gerar(r, x => { if (x - ultimo > 0.01 || x === 1) { ultimo = x; setAndamento(x); } }); setPronto(p); await R.exportada(r.id); } catch (e) { setErro(e.message || 'Não consegui gerar o arquivo.'); }
    setAndamento(null);
  };
  return html`<li class=${destaque ? 'rota nova' : 'rota'}>
    <h3>${quando(r.inicio)}${r.veiculo ? `, ${r.veiculo}` : ''}</h3>
    <p>${plural(r.total, 'foto', 'fotos')} em ${km(r.metros)}, ${mega(r.bytes)}${r.simulada ? '. Rota de teste' : ''}${r.enviada && !(r.naCentral < r.total) ? '. Já está na central' : r.enviada ? `. Na central: ${r.naCentral} de ${r.total}` : central && r.enviadas ? `. Na central: ${Math.max(0, r.enviadas - (r.puladas || []).length)} de ${r.total}` : ''}${r.exportadaEm && !pronto ? `. Arquivo gerado em ${quando(r.exportadaEm)}` : ''}</p>
    ${!r.enviada && deOutro(r) && html`<p class="miudo">Esta rota é de outra central e não vai para a de agora. Gere o arquivo para entregar a quem é dona dela.</p>`}
    ${andamento !== null && html`<div class="progresso" role="progressbar" aria-label="Gerando o arquivo" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(andamento * 100)}><i style=${{ width: `${Math.round(andamento * 100)}%` }}></i></div>`}
    ${erro && html`<p class="ruim" role="alert">${erro}</p>`}
    ${pronto && html`<div class="pronto" role="status"><p><strong>Arquivo pronto</strong> na ${pronto.onde}: <span class="nome">${pronto.nome}</span></p>
      ${pronto.faltam > 0 && html`<p class="ruim">${plural(pronto.faltam, 'foto não abriu e ficou', 'fotos não abriram e ficaram')} de fora.</p>`}
      <ol><li>Na central, toque em <strong>Trazer arquivo da rota</strong>.</li><li>Escolha este arquivo.</li></ol></div>`}
    ${confirma ? html`<div class="confirma"><p>${r.enviada && r.naCentral < r.total ? `A central só recebeu ${r.naCentral} de ${plural(r.total, 'foto', 'fotos')} desta rota. Gere o arquivo antes de apagar, ou as outras se perdem.` : r.exportadaEm ? 'Apagar esta rota do celular?' : 'Esta rota ainda não virou arquivo. Se apagar, as fotos se perdem.'}</p>
        <button type="button" class="bt ruim" onClick=${() => R.apagar(r.id)}>Apagar as fotos</button><button type="button" class="bt" onClick=${() => setConfirma(false)}>Manter</button></div>`
    : r.guardadaEm ? html`<p class="miudo">Some deste celular sozinha, ${emHoras(r)}.</p>`
    : html`<div class="lado">
        <button type="button" class=${r.exportadaEm ? 'bt' : 'bt forte'} disabled=${andamento !== null} onClick=${gerar}><${Icone} n="baixar" />${andamento !== null ? 'Gerando…' : r.exportadaEm ? 'Gerar de novo' : 'Gerar arquivo'}</button>
        ${pronto && pronto.uri && html`<button type="button" class="bt" onClick=${() => aparelho.compartilhar(pronto.uri)}><${Icone} n="enviar" />Compartilhar</button>`}
        ${!R.noBanco(r) && html`<button type="button" class="bt" disabled=${andamento !== null} onClick=${() => setConfirma(true)}><${Icone} n="apagar" />Apagar</button>`}</div>`}
  </li>`;
}

// Com a central, o app começa por aqui: quem dirige preenche a ficha, a central libera e só então a câmera abre.
// Se o celular ainda não está ligado a um órgão, o código do QR vai junto com a ficha, sem passo separado.
function Ficha({ e }) {
  const s = e.envio, falta = !s.ligado || s.revogado || s.perdida;
  const [veiculo, setVeiculo] = useState(e.ajustes.veiculo), [motorista, setMotorista] = useState(''), [telefone, setTelefone] = useState('');
  const [codigo, setCodigo] = useState(''), [lido, setLido] = useState(false), [erro, setErro] = useState(''), [indo, setIndo] = useState(false);
  useLayoutEffect(() => {
    const ler = () => { const c = lerEndereco(); if (c) { setCodigo(c); setLido(true); setErro(''); } };
    ler(); window.addEventListener('hashchange', ler);
    return () => window.removeEventListener('hashchange', ler);
  }, []);
  const enviar = async x => {
    x.preventDefault();
    if (indo) return;
    setErro(''); setIndo(true);
    const motivo = await R.pedirLiberacao({ codigo, veiculo, motorista, telefone });
    setIndo(false); setErro(motivo);
    if (motivo && /[Cc]ódigo/.test(motivo)) setLido(false); // mostra o campo, para corrigir ou digitar outro
  };
  return html`<form class="ficha" onSubmit=${enviar} novalidate>
    <h1>Quem vai dirigir?</h1>
    <p>${s.ligado && !falta ? html`Preencha para a central de <strong>${s.orgao}</strong> liberar este aparelho.` : 'Preencha para a central liberar este aparelho.'}</p>
    ${s.negou && html`<p class="ruim" role="alert">A central não liberou o pedido anterior. Fale com ela antes de pedir de novo.</p>`}
    ${falta && (lido ? html`<p class="lido" role="status"><strong>QR code lido.</strong> Agora é só preencher.</p>`
      : html`<label class="campo"><span>Código da central</span><input type="text" class="codigo" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck=${false} placeholder="Ex.: K7QF2MXA" value=${codigo} onInput=${x => setCodigo(x.target.value)} /><small>Ou aponte a câmera do celular para o QR code da central.</small></label>`)}
    <label class="campo"><span>Veículo</span><input type="text" name="veiculo" maxlength="40" autocomplete="off" required placeholder="Ex.: caminhão 07" value=${veiculo} onInput=${x => setVeiculo(x.target.value)} /></label>
    <label class="campo"><span>Motorista</span><input type="text" name="motorista" maxlength="80" autocomplete="off" autocapitalize="words" required placeholder="Nome e sobrenome" value=${motorista} onInput=${x => setMotorista(x.target.value)} /></label>
    <label class="campo"><span>Telefone para contato</span><input type="tel" name="telefone" maxlength="20" autocomplete="off" required placeholder="(65) 99999-0000" value=${telefone} onInput=${x => setTelefone(x.target.value)} /></label>
    ${erro && html`<p class="ruim" role="alert">${erro}</p>`}
    <button type="submit" class="bt sol grande" disabled=${indo}>${indo ? 'Enviando…' : 'Pedir liberação'}</button>
    <p class="miudo">Os três são obrigatórios. A central usa o nome e o telefone para falar com quem está no veículo.</p>
  </form>`;
}
function Espera({ s }) {
  const c = s.chamada;
  return html`<div class="espera-central"><h1>Esperando a central liberar</h1>
    <p role="status">${s.falha === 'rede' ? 'Sem internet. Assim que o sinal voltar, o app pergunta de novo.' : 'Deixe esta tela aberta. Ela muda sozinha quando a central responder.'}</p>
    <p class="quem"><strong>${c.veiculo}</strong><br />${c.motorista}<br />${c.telefone}</p>
    <button type="button" class="bt" onClick=${R.largar}>Cancelar pedido</button></div>`;
}

// O código lido do QR só vai com a ficha, quando a pessoa toca no botão. Sai do endereço logo, para não ser usado de novo ao recarregar.
function lerEndereco() {
  const c = codigoDoEndereco(location.hash);
  if (c) history.replaceState(null, '', location.pathname + location.search);
  return c;
}
// Situação do envio. O celular é ligado ao órgão pela ficha, com o código do QR.
function Central({ s }) {
  const parou = s.revogado || s.perdida, situacao = frase(s);
  return html`<section class="central"><h2>Central</h2>
    ${!s.configurado ? html`<p>O envio automático ainda não foi configurado neste app. Por enquanto, cada rota vai para a central pelo arquivo.</p>` : html`
      ${s.ligado && html`<div class=${parou ? 'ligacao parou' : s.falha || s.recusou ? 'ligacao espera' : 'ligacao'} role="status"><span>Ligado a <strong>${s.orgao}</strong></span><strong class="envio">${situacao}</strong></div>`}
      ${s.ligado && !parou && html`<p>As fotos sobem sozinhas enquanto o veículo anda, com pessoas e veículos já borrados. Sem internet, ficam guardadas aqui e sobem assim que o sinal voltar, com o app aberto.</p>`}
      ${parou && html`<p>As fotos continuam guardadas neste celular e ainda saem pelo arquivo. Para voltar a enviar sozinho, leia um QR code novo da central.</p>`}
      ${!s.ligado && html`<p>Este celular ainda não está ligado a uma central. Isso acontece junto com o pedido de liberação.</p>`}`}
  </section>`;
}

function Inicio({ e }) {
  const { veiculo, distancia } = e.ajustes, guardadas = e.rotas.filter(r => !r.aberta), s = e.envio, c = s.chamada, bom = s.ligado && !s.revogado && !s.perdida;
  // Rota aberta (o app fechou no meio) vem antes de tudo: ou continua, ou encerra.
  const passo = !s.configurado || e.aberta ? 'pronto' : !bom || !c || c.estado === 'pedindo' ? 'ficha' : c.estado === 'liberada' ? 'pronto' : 'espera';
  return html`<div class="inicio">
    <header><${Icone} n="zelo" t=${28} /><div><strong>Câmera do caminhão</strong><span>Zeladoria urbana</span></div></header>
    <main>
      <section class="comecar">
        ${passo === 'ficha' ? html`<${Ficha} e=${e} />` : passo === 'espera' ? html`<${Espera} s=${s} />` : html`<h1>Fotografe as ruas com o veículo andando</h1>
        <p>Prenda o celular deitado no para-brisa. O app fotografa sozinho, espera quando o veículo para e ${e.envio.configurado ? 'funciona mesmo sem internet' : 'não usa internet'}.</p>
        ${e.aberta && html`<div class="aberta"><p><strong>Há uma rota aberta</strong>, das ${e.aberta.inicio.slice(11, 16)}, com ${plural(e.aberta.total, 'foto', 'fotos')}.</p>
          <div class="lado"><button type="button" class="bt sol" onClick=${() => R.abrirCaptura().then(() => R.comecar(e.aberta))}>Continuar esta rota</button><button type="button" class="bt" onClick=${R.fecharAberta}>Encerrar</button></div></div>`}
        ${!s.configurado ? html`<label class="campo"><span>Veículo</span><input type="text" maxlength="40" autocomplete="off" placeholder="Ex.: caminhão 07" value=${veiculo} onInput=${x => R.ajustar({ veiculo: x.target.value })} /></label>`
          : c && !e.aberta && html`<div class="liberado" role="status"><p><strong>Liberado pela central</strong><br />${c.veiculo} · ${c.motorista}</p><button type="button" class="bt" onClick=${R.largar}>Trocar motorista</button></div>`}
        ${(!s.configurado || !e.aberta) && html`<fieldset><legend>Uma foto a cada</legend><div class="opcoes">${DISTANCIAS.map(d => html`<label key=${d}><input type="radio" name="distancia" checked=${d === distancia} onChange=${() => R.ajustar({ distancia: d })} /><span>${d} m</span></label>`)}</div></fieldset>
        <button type="button" class=${e.aberta ? 'bt grande' : 'bt sol grande'} onClick=${() => R.abrirCaptura()}><${Icone} n="camera" t=${26} />Abrir a câmera</button>
        <button type="button" class="bt grande vazado" onClick=${() => R.abrirCaptura({ simulada: true })}>Testar sem sair de casa</button>`}`}
      </section>
      <${Central} s=${e.envio} />
      <section class="guardadas"><h2>Rotas neste celular</h2>
        ${guardadas.length ? html`<ul>${guardadas.map(r => html`<${Rota} key=${r.id} r=${r} destaque=${r.id === e.recente} central=${e.envio.ligado} />`)}</ul>` : html`<p>Nenhuma ainda. Cada rota encerrada aparece aqui, pronta para levar à central.</p>`}
      </section>
    </main></div>`;
}

// ---------- Tela da câmera ----------
const SITUACOES = {
  fotografando: ['ok', 'Fotografando'], parado: ['pausa', 'Veículo parado', 'Volta a fotografar quando andar.'], procurando: ['satelite', 'Procurando o GPS', 'Leva até um minuto, a céu aberto.'],
  semgps: ['satelite', 'Sem sinal de GPS', 'Continua sozinho quando o sinal voltar.'], aproximada: ['satelite', 'Localização só aproximada', 'Nas permissões do app, ligue a localização precisa.'],
  escuro: ['alerta', 'Fotografando no escuro', 'As fotos podem não mostrar os problemas.'], tampada: ['alerta', 'Câmera tampada', 'Limpe o vidro e veja se algo cobre a lente.'], camera: ['alerta', 'A câmera parou', 'Tentando ligar de novo.'], lento: ['alerta', 'O celular está lento', 'Feche outros aplicativos. As fotos esperam, para não errar a rua.'],
  quente: ['alerta', 'Celular quente demais', 'Espera esfriar para continuar. Tire do sol.'], cheia: ['alerta', 'Memória cheia', 'Encerre, gere os arquivos e apague rotas antigas.'],
};
const ERROS = { negada: 'O app está sem permissão para usar a câmera.', sem: 'Não encontrei câmera neste aparelho.', ocupada: 'Outro app está usando a câmera. Feche-o e tente de novo.' };

// O que fazer quando o GPS não vem: título curto, explicação e botão, se o app puder abrir a tela certa.
const GPS = {
  negado: ['sem permissão', aparelho.abrirPermissoes ? 'Sem o GPS o app não sabe em que rua está.' : 'Sem o GPS o app não sabe em que rua está. Libere a localização nas configurações do navegador.', 'Permissões', aparelho.abrirPermissoes],
  desligado: ['desligado', 'A localização do celular está desligada. Ligue para o app saber em que rua está.', 'Ligar localização', aparelho.abrirLocalizacao],
  impreciso: ['só aproximado', 'O app recebeu só a localização aproximada. Nas permissões, ligue a localização precisa.', 'Permissões', aparelho.abrirPermissoes],
  sem: ['não tem', 'Este aparelho não informa a localização.'],
};

function Mapa({ e }) {
  // Uma vez por segundo basta. Desenha na hora só quando o mapa chega ou o quadro muda de tamanho.
  const tela = useRef(null), ultimo = useRef({});
  useLayoutEffect(() => {
    const c = tela.current, u = ultimo.current, feito = { em: Date.now(), mapa: e.mapa, tamanho: `${c.clientWidth}x${c.clientHeight}` };
    if (e.escura || (feito.em - u.em < 900 && feito.mapa === u.mapa && feito.tamanho === u.tamanho)) return;
    ultimo.current = feito; desenhar(c, e.mapa, e.ponto, e.pontos);
  });
  return html`<div class="mapa"><canvas ref=${tela} role="img" aria-label="Mapa das ruas em volta, com o trajeto fotografado"></canvas>${e.mapa ? html`<small>© OpenStreetMap</small>` : e.semMapa ? html`<small>Sem mapa desta cidade. O trajeto é gravado do mesmo jeito.</small>` : null}</div>`;
}

const VAZIO = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; // sem isto o Android mostra um símbolo de vídeo antes da imagem

function Captura({ e }) {
  const video = useRef(null), foto = useRef(null), [confirma, setConfirma] = useState(false);
  useLayoutEffect(() => { R.usarVideo(video.current); R.aoMostrar(i => { if (foto.current && foto.current.src !== i.src) foto.current.src = i.src; }); return () => R.aoMostrar(() => {}); }, []);
  const rodando = !!e.rota, s = e.situacao, [icone, titulo, dica] = SITUACOES[s], impede = IMPEDEM.includes(s);
  const l = e.lugar, onde = l && (l.rua || l.bairro) ? html`<strong>${l.rua || 'Rua sem nome no mapa'}</strong>${l.bairro ? `, ${l.bairro}` : ''}` : e.ponto ? `Precisão de ${Math.round(e.ponto.precisao)} m` : '';
  const livre = e.aparelho && e.aparelho.livre, gps = GPS[e.erroGps];
  const faz = e.ultima ? Math.round((Date.now() - e.ultima) / 1000) : null;
  const escurecer = sim => { aparelho.escurecer(sim); R.mudar({ escura: sim }); };
  return html`<div class="captura">
    <div class=${e.escura ? 'visor escondido' : 'visor'}>
      ${e.simulada ? html`<img ref=${foto} alt="Foto pronta no lugar da câmera" />` : html`<video ref=${video} poster=${VAZIO} muted playsinline autoplay></video>`}
      ${!rodando && !e.simulada && !e.erroCamera && html`<div class="horizonte"><span>Deixe o horizonte nesta linha</span></div>`}
      ${e.simulada && html`<p class="etiqueta">Teste com fotos prontas</p>`}
      ${rodando && e.envio.ligado && html`<p class=${e.envio.falha || e.envio.revogado || e.envio.perdida ? 'sinal espera' : 'sinal'} role="status">Central: ${frase(e.envio).toLowerCase()}</p>`}
      ${e.erroCamera && html`<div class="falha" role="alert"><p>${ERROS[e.erroCamera]}</p>${e.erroCamera === 'negada' && (aparelho.abrirPermissoes ? html`<button type="button" class="bt sol" onClick=${() => aparelho.abrirPermissoes()}>Abrir permissões</button>` : html`<p>Libere a câmera nas configurações do navegador e abra de novo.</p>`)}</div>`}
    </div>
    <div class="controles">
      ${rodando ? html`<div class=${`situacao ${impede ? 'grave' : s === 'fotografando' ? 'boa' : 'espera'}`} role="status"><i><${Icone} n=${icone} t=${26} /></i><div><strong>${titulo}</strong><p>${dica || onde}</p></div></div>
          <dl><div><dt>fotos</dt><dd id="total">${e.rota.total.toLocaleString('pt-BR')}</dd></div><div><dt>percurso</dt><dd>${km(R.metrosAgora())}</dd></div><div><dt>última foto</dt><dd>${faz === null ? 'nenhuma' : faz < 2 ? 'agora' : faz < 60 ? `há ${faz} s` : `há ${Math.floor(faz / 60)} min`}</dd></div></dl>`
    : html`<ul class="conferir">
          <li class=${e.erroCamera ? 'nao' : e.cameraPronta ? 'sim' : ''}><strong>Câmera</strong><span>${e.erroCamera ? 'sem imagem' : e.simulada ? 'fotos prontas' : e.cameraPronta ? 'ligada' : 'ligando'}</span></li>
          <li class=${gps ? 'nao' : e.ponto ? 'sim' : ''}><strong>GPS</strong><span>${gps ? gps[0] : e.ponto ? `erro de ${Math.round(e.ponto.precisao)} m` : 'procurando'}</span></li>
          <li class=${e.mapa ? 'sim' : ''}><strong>Cidade</strong><span>${e.mapa ? nomeCompleto(e.mapa) : e.semMapa ? 'sem mapa, mas funciona' : 'esperando o GPS'}</span></li>
          <li class=${livre ? 'sim' : ''}><strong>Memória</strong><span>${livre ? `cabem cerca de ${(Math.floor(Math.max(0, livre - 3e8) / 4e8) * 1000 || 500).toLocaleString('pt-BR')} fotos` : 'conferindo'}</span></li></ul>
          ${gps && html`<p class="ruim">${gps[1]}</p>`}`}
      <${Mapa} e=${e} />
      ${confirma ? html`<div class="confirma"><p>Encerrar a rota com ${plural(e.rota.total, 'foto', 'fotos')}?</p><button type="button" class="bt sol" onClick=${R.sair}>Encerrar</button><button type="button" class="bt" onClick=${() => setConfirma(false)}>Continuar</button></div>`
    : rodando ? html`<div class="lado tres">
          <button type="button" class="bt" onClick=${() => R.tirar(null, true)}><${Icone} n="camera" />Foto agora</button>
          <button type="button" class="bt" onClick=${() => escurecer(true)}><${Icone} n="lua" />Escurecer</button>
          <button type="button" class=${e.fim ? 'bt sol' : 'bt'} onClick=${() => (e.rota.total ? setConfirma(true) : R.sair())}><${Icone} n="fechar" />Encerrar</button></div>`
    : html`<div class="lado"><button type="button" class="bt sol grande" disabled=${!!e.erroCamera || !e.cameraPronta} onClick=${() => R.comecar()}>Começar rota</button>
          ${!e.simulada && html`<button type="button" class="bt" onClick=${R.trocarCamera}><${Icone} n="trocar" />Trocar câmera</button>`}
          ${gps && gps[3] && html`<button type="button" class="bt" onClick=${() => gps[3]()}>${gps[2]}</button>`}
          <button type="button" class="bt" onClick=${R.sair}>Voltar</button></div>`}
    </div>
    ${e.escura && html`<button type="button" class=${`noite ${impede ? 'grave' : ''}`} onClick=${() => escurecer(false)}><span class=${`p${new Date().getMinutes() % 5}`}><strong>${titulo}</strong><br />${rodando ? plural(e.rota.total, 'foto', 'fotos') : ''}<small>Toque para acender</small></span></button>`}
  </div>`;
}

function App() {
  const e = useEstado();
  return html`${!e.pronta ? html`<p class="abrindo">Abrindo…</p>` : e.tela === 'captura' ? html`<${Captura} e=${e} />` : html`<${Inicio} e=${e} />`}
    <div class=${`aviso ${e.pronta && e.tela === 'captura' ? 'alto' : ''}`} role="status">${e.aviso && html`<span>${e.aviso}</span>`}</div>`;
}

// Botão voltar do Android: com rota andando, não faz nada; na tela da câmera, volta ao início; no início, sai do app.
window.voltar = () => { const { tela, rota, escura } = R.estado; if (escura) { aparelho.escurecer(false); R.mudar({ escura: false }); } else if (rota) R.avisar('Para sair, toque em Encerrar.'); else if (tela === 'captura') R.sair(); else return false; return true; };

const lugar = document.getElementById('app');
lugar.textContent = '';
render(html`<${App} />`, lugar);
R.preparar().catch(e => { lugar.textContent = `Não consegui abrir a memória do celular. Saia do modo anônimo e tente de novo. (${(e && e.message) || e})`; });
if (!aparelho.noAndroid && window.isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
