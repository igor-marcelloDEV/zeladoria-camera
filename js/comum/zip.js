// ZIP simples para levar uma rota inteira num arquivo só. As fotos já são JPEG,
// então vão sem compressão. Na leitura, aceita também arquivos comprimidos (deflate).

const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

export function crc32(bytes, inicio = 0) {
  let c = ~inicio >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABELA[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

function dataDos(d) {
  return { h: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), d: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

// itens: [{nome, dados: Uint8Array | Blob, quando?: Date}] (ou gerador assíncrono). escrever(Uint8Array) recebe os pedaços em ordem.
export async function gravarZip(itens, escrever) {
  const central = [];
  let pos = 0;
  const sai = async u8 => { await escrever(u8); pos += u8.length; };
  for await (const it of itens) {
    const dados = it.dados instanceof Uint8Array ? it.dados : new Uint8Array(await it.dados.arrayBuffer());
    const nome = new TextEncoder().encode(it.nome);
    const crc = crc32(dados);
    const q = dataDos(it.quando || new Date());
    const cab = new Uint8Array(30 + nome.length);
    const v = new DataView(cab.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
    v.setUint16(10, q.h, true); v.setUint16(12, q.d, true); v.setUint32(14, crc, true);
    v.setUint32(18, dados.length, true); v.setUint32(22, dados.length, true); v.setUint16(26, nome.length, true);
    cab.set(nome, 30);
    central.push({ nome, crc, tam: dados.length, pos, q });
    await sai(cab);
    await sai(dados);
  }
  const inicio = pos;
  for (const c of central) {
    const b = new Uint8Array(46 + c.nome.length);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(8, 0x0800, true);
    v.setUint16(12, c.q.h, true); v.setUint16(14, c.q.d, true); v.setUint32(16, c.crc, true);
    v.setUint32(20, c.tam, true); v.setUint32(24, c.tam, true); v.setUint16(28, c.nome.length, true); v.setUint32(42, c.pos, true);
    b.set(c.nome, 46);
    await sai(b);
  }
  const f = new Uint8Array(22);
  const v = new DataView(f.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, central.length, true); v.setUint16(10, central.length, true);
  v.setUint32(12, pos - inicio, true); v.setUint32(16, inicio, true);
  await sai(f);
  return { arquivos: central.length, bytes: pos };
}

// Abre sem carregar tudo na memória: devolve [{nome, tamanho, ler(): Promise<Uint8Array>}]
export async function abrirZip(blob) {
  const pedaco = async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
  const base = Math.max(0, blob.size - 65557);
  const fim = await pedaco(base, blob.size);
  let e = -1;
  for (let i = fim.length - 22; i >= 0; i--) if (fim[i] === 0x50 && fim[i + 1] === 0x4b && fim[i + 2] === 5 && fim[i + 3] === 6) { e = i; break; }
  if (e < 0) throw new Error('Este arquivo não é um ZIP completo.');
  const ve = new DataView(fim.buffer, fim.byteOffset + e);
  const total = ve.getUint16(10, true), tam = ve.getUint32(12, true), ini = ve.getUint32(16, true);
  const c = await pedaco(ini, ini + tam);
  const vc = new DataView(c.buffer, c.byteOffset, c.length);
  const lista = [];
  for (let i = 0, p = 0; i < total && p + 46 <= c.length; i++) {
    if (vc.getUint32(p, true) !== 0x02014b50) break;
    const metodo = vc.getUint16(p + 10, true), comp = vc.getUint32(p + 20, true), tamanho = vc.getUint32(p + 24, true);
    const n = vc.getUint16(p + 28, true), x = vc.getUint16(p + 30, true), k = vc.getUint16(p + 32, true), local = vc.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(c.subarray(p + 46, p + 46 + n));
    lista.push({
      nome, tamanho,
      async ler() {
        const h = await pedaco(local, local + 30);
        const vh = new DataView(h.buffer);
        const d = local + 30 + vh.getUint16(26, true) + vh.getUint16(28, true);
        const bruto = await pedaco(d, d + comp);
        if (metodo === 0) return bruto;
        if (metodo === 8) return new Uint8Array(await new Response(new Blob([bruto]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        throw new Error('Compressão não reconhecida em ' + nome);
      },
    });
    p += 46 + n + x + k;
  }
  return lista;
}
