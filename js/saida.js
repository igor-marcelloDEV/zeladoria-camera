// Gera o arquivo da rota: um ZIP com as fotos e o caminho trancados. Sem o código, só dá para ver de que celular ele veio.
// A tranca também acusa mudança: ninguém troca a hora ou o lugar de uma foto sem a central perceber.
// No Android o arquivo vai pedaço por pedaço para a pasta Download. No navegador, pela janela de salvar.
import { gravarZip } from './comum/zip.js';
import { paraBase64, trancar, rotuloDaFoto } from './comum/cofre.js';
import { umaFoto } from './guarda.js';

export const nomeDoArquivo = r => `rota-${r.inicio.slice(0, 16).replace('T', '-').replace(':', 'h')}${r.veiculo ? `-${r.veiculo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : ''}.zip`;

const texto = o => new TextEncoder().encode(JSON.stringify(o));
// O envio automático (envio.js) usa estas duas para mandar à central o mesmo fecho que vai no ZIP.
export const nomeDaFoto = n => `${String(n).padStart(4, '0')}.foto`;
export function fichaDaFoto(f) { const { dados, rota, ...resto } = f; return { ...resto, arquivo: `fotos/${nomeDaFoto(f.n)}` }; }
// O caminho da rota trancado: veículo, horas, percurso e a ficha de cada foto. "faltam" são as fotos que não abriram.
export function fecharRota(rota, chave, fotos, faltam = []) {
  const { id, veiculo, inicio, fim, metros, distancia, simulada } = rota;
  return trancar(chave, texto({ veiculo, inicio, fim, metros: Math.round(metros), distancia, simulada, fotos, ...(faltam.length ? { faltam } : {}) }), rotuloDaFoto(id, 0));
}
async function* pecas(rota, chave, aoAndar, aoFaltar) {
  const fotos = [], faltam = [];
  for (let n = 1; n <= rota.total; n++) {
    const f = await umaFoto(rota.id, n);
    if (!f) { faltam.push(n); continue; } // uma foto estragada não segura as outras, mas a falta vai anotada
    const ficha = fichaDaFoto(f);
    fotos.push(ficha);
    yield { nome: ficha.arquivo, dados: new Uint8Array(f.dados) };
    aoAndar(n / rota.total);
  }
  if (!fotos.length) throw new Error('As fotos desta rota não abriram. O arquivo não foi gerado.');
  aoFaltar(faltam.length);
  const { id, aparelho, cofre } = rota;
  yield { nome: 'rota.trancada', dados: await fecharRota(rota, chave, fotos, faltam) };
  yield { nome: 'rota.json', dados: texto({ formato: 'zeladoria-rota', versao: 1, id, aparelho, total: fotos.length, cofre }) };
}

export async function gerarArquivo(rota, chave, aoAndar = () => {}) {
  const nome = nomeDoArquivo(rota), nativo = window.Zeladoria;
  let faltam = 0;
  const conteudo = () => pecas(rota, chave, aoAndar, n => { faltam = n; });
  if (nativo) {
    const erro = nativo.abrirArquivo(nome);
    if (erro) throw new Error(erro);
    try {
      const { bytes } = await gravarZip(conteudo(), async u => { for (let i = 0; i < u.length; i += 393216) if (!nativo.escrever(paraBase64(u.subarray(i, i + 393216)))) throw new Error('O celular não deixou gravar o arquivo. Confira se há espaço livre.'); });
      const r = JSON.parse(nativo.fecharArquivo());
      if (r.erro || r.bytes !== bytes) throw new Error(r.erro || 'O arquivo saiu incompleto. Tente de novo.');
      return { nome, bytes, faltam, onde: r.onde, uri: r.uri };
    } catch (e) { nativo.cancelarArquivo(); throw e; }
  }
  // Junta em blocos de 8 MB, para o navegador poder tirar da memória o que já passou.
  const blocos = [];
  let partes = [], tam = 0;
  const { bytes } = await gravarZip(conteudo(), async u => { partes.push(u); tam += u.length; if (tam > 8e6) { blocos.push(new Blob(partes)); partes = []; tam = 0; } });
  const url = URL.createObjectURL(new Blob([...blocos, ...partes], { type: 'application/zip' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 600000);
  return { nome, bytes, faltam, onde: 'pasta de downloads' };
}
