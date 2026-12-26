// O que muda entre o app Android e o navegador: bateria, espaço livre, brilho da tela e compartilhar.
const nativo = window.Zeladoria;
export const noAndroid = !!nativo;
const pedir = nome => (nativo && nativo[nome] ? (...a) => nativo[nome](...a) : null);

export async function estadoDoAparelho() {
  if (nativo) return JSON.parse(nativo.estado());
  const e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  const b = navigator.getBattery ? await navigator.getBattery().catch(() => null) : null;
  return { livre: e && e.quota ? e.quota - e.usage : null, bateria: b ? Math.round(b.level * 100) : null, carregando: b ? b.charging : null, temperatura: null };
}

// Tela acesa durante a rota. No navegador a trava cai sozinha quando a pessoa sai da página, por isso é pedida de novo na volta.
let trava = null, querAcesa = false;
async function acender() { if (querAcesa && navigator.wakeLock && document.visibilityState === 'visible') try { trava = await navigator.wakeLock.request('screen'); } catch (e) { /* o navegador recusou: a rota segue */ } }
document.addEventListener('visibilitychange', acender);
export function manterAcesa(sim) {
  querAcesa = sim;
  if (nativo) nativo.manterAcesa(sim); else if (sim) acender(); else if (trava) { trava.release(); trava = null; }
}
export const escurecer = pedir('escurecer') || (() => {});
export const compartilhar = pedir('compartilhar');
export const espiarGps = nativo && nativo.temGps && nativo.temGps() ? sim => nativo.espiarGps(sim) : null;
export const relogio = pedir('relogio');
export const abrirPermissoes = pedir('abrirPermissoes');
export const abrirLocalizacao = pedir('abrirLocalizacao');
export const guardarParaSempre = () => { if (!nativo && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); };
