// Tranca as fotos da rota com um código, para ninguém abrir rostos e placas no caminho entre o caminhão e a central.
// AES-GCM com a chave tirada do código por PBKDF2. Tudo do próprio navegador, sem biblioteca.
const LETRAS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sem 0, 1, I, L e O, que se confundem
const VOLTAS = 210000;
const bytes = t => new TextEncoder().encode(t);
export const paraBase64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 24576) s += btoa(String.fromCharCode.apply(null, u8.subarray(i, i + 24576))); return s; };
export const deBase64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));

export function novoCodigo() {
  let r = '';
  while (r.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(24))) if ((b & 31) < LETRAS.length && r.length < 12) r += LETRAS[b & 31];
  return arrumarCodigo(r);
}
// Aceita minúsculas, espaços e traços fora do lugar. Devolve '' se não tiver a forma de um código.
export function arrumarCodigo(t) {
  const s = String(t || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return s.length === 12 && Array.from(s).every(c => LETRAS.includes(c)) ? s.match(/.{4}/g).join('-') : '';
}

async function chaveDe(codigo, sal, voltas) {
  const c = arrumarCodigo(codigo);
  if (!c) throw new Error('O código tem 12 letras e números, como K7QF-2MXA-9TRB.');
  const base = await crypto.subtle.importKey('raw', bytes(c), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: voltas }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// O rótulo prende a foto à rota e ao número dela: trocar uma foto de lugar também dá erro ao abrir.
export async function trancar(chave, dados, rotulo) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(rotulo) }, chave, dados));
  const r = new Uint8Array(12 + c.length);
  r.set(iv); r.set(c, 12);
  return r;
}
export async function destrancar(chave, dados, rotulo) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: dados.subarray(0, 12), additionalData: bytes(rotulo) }, chave, dados.subarray(12)));
  } catch (e) { throw new Error('Não consegui abrir: o arquivo foi alterado ou o código é outro.'); }
}
export const rotuloDaFoto = (rota, n) => `${rota}/${n}`;

// A ficha vai junto com a rota, sem o código. A prova deixa a central conferir o código antes de abrir as fotos.
export async function novoCofre() {
  const codigo = novoCodigo(), sal = crypto.getRandomValues(new Uint8Array(16)), chave = await chaveDe(codigo, sal, VOLTAS);
  return { codigo, chave, ficha: { v: 1, sal: paraBase64(sal), voltas: VOLTAS, prova: paraBase64(await trancar(chave, bytes('zeladoria'), 'prova')) } };
}
export async function abrirCofre(codigo, ficha) {
  const voltas = Number(ficha && ficha.voltas);
  if (!ficha || ficha.v !== 1 || !(voltas >= 1e5 && voltas <= 2e6)) throw new Error('Esta rota usa uma tranca que esta versão não conhece.');
  const chave = await chaveDe(codigo, deBase64(ficha.sal), voltas);
  try { await destrancar(chave, deBase64(ficha.prova), 'prova'); } catch (e) { throw new Error('Este não é o código do celular que fez a rota.'); }
  return chave;
}
