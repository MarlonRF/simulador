/**
 * Um arquivo .zip com vários arquivos dentro, sem compactar (os dados vão como são). Basta para
 * juntar numa exportação só as tabelas, os parâmetros e as imagens; evita uma dependência.
 */

const TABELA_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(dados: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of dados) c = TABELA_CRC[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Monta o .zip. Os nomes podem ter pastas ("graficos/a.png") e acentos. */
export function criar_zip(arquivos: { nome: string; dados: Uint8Array }[], quando = new Date()): Uint8Array {
  const hora = (quando.getHours() << 11) | (quando.getMinutes() << 5) | (quando.getSeconds() >> 1);
  const dia = ((quando.getFullYear() - 1980) << 9) | ((quando.getMonth() + 1) << 5) | quando.getDate();
  const partes: Uint8Array[] = [], indice: Uint8Array[] = [];
  let posicao = 0;
  for (const { nome, dados } of arquivos) {
    const em_bytes = new TextEncoder().encode(nome), crc = crc32(dados);
    // os campos comuns ao cabeçalho do arquivo e à entrada do índice: versão 2.0, nome em UTF-8, sem compactação
    const comum = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 0, hora, dia].forEach((v, k) => comum.setUint16(2 * k, v, true));
    [crc, dados.length, dados.length].forEach((v, k) => comum.setUint32(10 + 4 * k, v, true));
    comum.setUint16(22, em_bytes.length, true);
    const cabecalho = new Uint8Array(30 + em_bytes.length);
    new DataView(cabecalho.buffer).setUint32(0, 0x04034b50, true);
    cabecalho.set(new Uint8Array(comum.buffer), 4);
    cabecalho.set(em_bytes, 30);
    const entrada = new Uint8Array(46 + em_bytes.length), visao = new DataView(entrada.buffer);
    visao.setUint32(0, 0x02014b50, true);
    visao.setUint16(4, 20, true);
    entrada.set(new Uint8Array(comum.buffer), 6);
    visao.setUint32(42, posicao, true);
    entrada.set(em_bytes, 46);
    partes.push(cabecalho, dados);
    indice.push(entrada);
    posicao += cabecalho.length + dados.length;
  }
  const tamanho_do_indice = indice.reduce((s, e) => s + e.length, 0), fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, arquivos.length, true);
  fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamanho_do_indice, true);
  fim.setUint32(16, posicao, true);
  const saida = new Uint8Array(posicao + tamanho_do_indice + 22);
  let cursor = 0;
  for (const parte of [...partes, ...indice, new Uint8Array(fim.buffer)]) {
    saida.set(parte, cursor);
    cursor += parte.length;
  }
  return saida;
}
