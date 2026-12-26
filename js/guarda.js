// Memória do celular: rotas e fotos, sempre já trancadas.
// No app Android cada foto é um arquivo na pasta privada do app. O navegador embutido apaga o que é dele quando o celular fica sem espaço.
// No navegador comum, as fotos ficam no IndexedDB. Quem usa este arquivo não precisa saber qual dos dois está valendo.
import { abrirCofre, deBase64, paraBase64 } from './comum/cofre.js';

const nativo = window.Zeladoria || null;
const ordenar = l => l.sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
const falhou = (motivo = '') => { const e = new Error(motivo || 'A memória do celular não aceitou a gravação.'); if (motivo === 'cheia') e.name = 'QuotaExceededError'; return e; };

// ---------- No Android ----------
// O total da rota não fica anotado em lugar nenhum: é a última foto gravada. Assim a contagem nunca discorda das fotos.
function doAndroid(z) {
  const gravou = motivo => { if (motivo) throw falhou(motivo); };
  const ficha = r => { const { total, bytes, metros, fim, ...resto } = r; return JSON.stringify(resto); };
  const inteira = x => ({ ...x.rota, total: x.total, bytes: x.bytes, metros: x.ultima ? x.ultima.andou : 0, fim: x.ultima ? x.ultima.em : x.rota.inicio });
  const uma = id => { const t = z.lerRota(id); return t ? inteira(JSON.parse(t)) : null; };
  return {
    async lerItem(k) {
      const t = z.lerItem(k), v = t ? JSON.parse(t) : undefined;
      return k === 'aparelho' && v ? { ...v, chave: await abrirCofre(v.codigo, v.ficha) } : v;
    },
    async gravarItem(k, v) { const { chave, ...resto } = v; gravou(z.gravarItem(k, JSON.stringify(resto))); },
    async listarRotas() { return ordenar(JSON.parse(z.listarRotas()).map(uma).filter(Boolean)); },
    async criarRota(r) { gravou(z.gravarRota(r.id, ficha(r), true)); return r; },
    async mudarRota(id, m) { const r = uma(id); if (!r) return undefined; const n = { ...r, ...m }; gravou(z.gravarRota(id, ficha(n), false)); return n; },
    async umaFoto(rota, n) {
      const t = z.lerFoto(rota, n);
      if (!t) return undefined;
      const i = t.indexOf('\n'), { andou, ...meta } = JSON.parse(t.slice(0, i));
      return { ...meta, rota, dados: deBase64(t.slice(i + 1)).buffer };
    },
    async guardarFoto({ dados, rota, ...meta }, metros) {
      gravou(z.gravarFoto(rota, meta.n, JSON.stringify({ ...meta, andou: metros }), paraBase64(new Uint8Array(dados))));
      return uma(rota);
    },
    async apagarRota(id) { z.apagarRota(id); },
  };
}

// ---------- No navegador ----------
// A foto e a contagem da rota entram na mesma gravação: se o celular desligar no meio, ou entram as duas ou nenhuma.
function doNavegador() {
  let banco = null;
  function abrir() {
    banco = banco || new Promise((ok, erro) => {
      const r = indexedDB.open('zeladoria-camera', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('rotas', { keyPath: 'id' });
        r.result.createObjectStore('fotos', { keyPath: ['rota', 'n'] });
        r.result.createObjectStore('itens');
      };
      r.onsuccess = () => { r.result.onclose = () => { banco = null; }; ok(r.result); };
      r.onerror = () => { banco = null; erro(r.error); };
    });
    return banco;
  }
  async function operar(lojas, modo, f) {
    const d = await abrir();
    return new Promise((ok, erro) => {
      const t = d.transaction(lojas, modo, { durability: 'strict' }), saida = {};
      t.oncomplete = () => ok(saida.valor);
      t.onabort = () => erro(t.error || falhou());
      const pegar = (loja, chave, depois) => { t.objectStore(loja).get(chave).onsuccess = e => depois(e.target.result); };
      f(t, saida, pegar);
    });
  }
  return {
    lerItem: k => operar(['itens'], 'readonly', (t, s, pegar) => pegar('itens', k, v => { s.valor = v; })),
    gravarItem: (k, v) => operar(['itens'], 'readwrite', t => { t.objectStore('itens').put(v, k); }),
    listarRotas: async () => ordenar(await operar(['rotas'], 'readonly', (t, s) => { t.objectStore('rotas').getAll().onsuccess = e => { s.valor = e.target.result; }; })),
    criarRota: r => operar(['rotas'], 'readwrite', (t, s) => { t.objectStore('rotas').add(r); s.valor = r; }),
    mudarRota: (id, m) => operar(['rotas'], 'readwrite', (t, s, pegar) => pegar('rotas', id, r => { if (r) t.objectStore('rotas').put(s.valor = { ...r, ...m }); })),
    umaFoto: (rota, n) => operar(['fotos'], 'readonly', (t, s, pegar) => pegar('fotos', [rota, n], v => { s.valor = v; })),
    // "add" recusa um número repetido, então uma foto nunca cobre outra.
    guardarFoto: (foto, metros) => operar(['rotas', 'fotos'], 'readwrite', (t, s, pegar) => pegar('rotas', foto.rota, r => {
      t.objectStore('fotos').add(foto);
      t.objectStore('rotas').put(s.valor = { ...r, total: foto.n, bytes: r.bytes + foto.dados.byteLength, metros, fim: foto.em });
    })),
    apagarRota: id => operar(['rotas', 'fotos'], 'readwrite', t => {
      t.objectStore('fotos').delete(IDBKeyRange.bound([id, 0], [id, Infinity]));
      t.objectStore('rotas').delete(id);
    }),
  };
}

export const { lerItem, gravarItem, listarRotas, criarRota, mudarRota, umaFoto, guardarFoto, apagarRota } = nativo ? doAndroid(nativo) : doNavegador();
