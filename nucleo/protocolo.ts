/**
 * O protocolo entre a tela e uma fonte de quadros. A tela não sabe quem simula: pode ser um
 * modelo em TypeScript no navegador ou um motor externo (Python, outra ferramenta) atrás de uma
 * ponte. Tudo o que cruza a fronteira é dado puro, nunca função. A descrição para quem for ligar
 * outro motor está em PROTOCOLO.md.
 */
import type { Grafico, ItemLegenda, Modelo, Painel, Parametro, Referencia, Retrato, Valores } from "./contrato.ts";

/** Muda quando as mensagens ou o formato binário mudarem de forma incompatível. */
export const VERSAO = 1;

/** Tudo o que a tela precisa saber de um modelo para montar controles, painéis e eixos. */
export interface Descricao {
  nome: string;
  parametros: Record<string, Parametro>;
  paineis?: Painel[];
  passos?: number;
  passos_por_segundo?: number;
  passos_por_marca?: number;
  legenda?: ItemLegenda[];
  /** Os gráficos da tela; sem eles, um de linhas por série. */
  graficos?: Grafico[];
  /** As séries da tabela ao lado da animação; sem isso, todas. */
  monitores?: string[];
  referencias_de_parametro?: Record<string, Referencia[]>;
  /** O rótulo de cada passo, de 0 a `passos`, para o eixo dos gráficos. Só em modelos com fim. */
  rotulos?: string[];
}

export type PedidoDeQuadro =
  /** Com `sem_desenho`, os quadros da rodada trazem só as séries, com o retrato vazio (o conjunto não desenha). */
  | { tipo: "reiniciar"; geracao: number; modelo: string; valores: Valores; semente: number; sem_desenho?: boolean }
  | { tipo: "passo"; geracao: number };
export type Pedido = { tipo: "listar" } | PedidoDeQuadro;

/** A resposta a "listar". */
export interface Lista { tipo: "modelos"; versao: number; modelos: Record<string, Descricao> }

/** O mundo de cada painel no fim do passo t. `geracao` identifica a rodada: muda a cada reinício. */
export interface Quadro {
  tipo: "quadro";
  geracao: number;
  t: number;
  /** O que o relógio mostra neste passo (um horário, um ano, "passo 12"). */
  rotulo: string;
  /** A rodada chegou ao último passo do modelo. */
  fim: boolean;
  paineis: { retrato: Retrato; series: Record<string, number> }[];
}

/** A descrição de um modelo escrito em TypeScript. */
export function descrever(modelo: Modelo<any>): Descricao {
  const { nome, parametros, paineis, passos, passos_por_segundo, passos_por_marca, legenda, graficos, monitores, referencias_de_parametro } = modelo;
  const rotulos = passos !== undefined && modelo.rotulo_do_passo
    ? Array.from({ length: passos + 1 }, (_, t) => modelo.rotulo_do_passo!(t)) : undefined;
  // passa pelo JSON para sair como dado puro, sem os campos indefinidos
  return JSON.parse(JSON.stringify({ nome, parametros, paineis, passos, passos_por_segundo, passos_por_marca, legenda, graficos, monitores, referencias_de_parametro, rotulos }));
}

// ---------------------------------------------------------------- o quadro em binário
// [4 bytes: tamanho do cabeçalho][cabeçalho em JSON][vetores crus, um depois do outro]
// Cada vetor começa num múltiplo de 4 bytes. Números em little-endian. No cabeçalho, o retrato
// de cada painel troca os vetores por `vetores`: o nome e o comprimento de cada um, na ordem
// em que aparecem. O tipo de cada vetor é fixo pelo nome. Os atributos da ficha vêm depois, na
// ordem da lista `atributos` do cabeçalho, sempre em ponto flutuante de 32 bits.

const VETORES = { x: Float32Array, y: Float32Array, cor: Uint32Array, marca: Uint8Array, angulo: Float32Array, ligacoes: Uint32Array };
type NomeDeVetor = keyof typeof VETORES;
const multiplo_de_4 = (n: number) => (n + 3) & ~3;

/** Converte um quadro para o formato binário (uma cópia). */
export function gravar_quadro(quadro: Quadro): ArrayBuffer {
  const blocos: Uint8Array[] = [];
  const paineis = quadro.paineis.map(({ retrato, series }) => {
    const resto: Record<string, unknown> = { ...retrato }, vetores: Record<string, number> = {};
    const guardar = (vetor: Float32Array | Uint32Array | Uint8Array) => blocos.push(new Uint8Array(vetor.buffer, vetor.byteOffset, vetor.byteLength));
    for (const nome of Object.keys(VETORES) as NomeDeVetor[]) {
      const vetor = retrato[nome];
      delete resto[nome];
      if (!vetor) continue;
      vetores[nome] = vetor.length;
      guardar(vetor);
    }
    if (retrato.atributos) resto.atributos = retrato.atributos.map(({ valores, ...descricao }) => (guardar(valores), { ...descricao, n: valores.length }));
    return { series, retrato: { ...resto, vetores } };
  });
  const cabecalho = new TextEncoder().encode(JSON.stringify({ ...quadro, paineis }));
  let tamanho = multiplo_de_4(4 + cabecalho.length);
  for (const bloco of blocos) tamanho += multiplo_de_4(bloco.length);
  const saida = new Uint8Array(tamanho);
  new DataView(saida.buffer).setUint32(0, cabecalho.length, true);
  saida.set(cabecalho, 4);
  let cursor = multiplo_de_4(4 + cabecalho.length);
  for (const bloco of blocos) {
    saida.set(bloco, cursor);
    cursor += multiplo_de_4(bloco.length);
  }
  return saida.buffer;
}

/**
 * Lê um quadro em binário. Os vetores do resultado apontam para `dados`, sem cópia. Lança um
 * erro se o conteúdo não couber no que foi recebido.
 */
export function ler_quadro(dados: ArrayBuffer): Quadro {
  const fim_do_cabecalho = 4 + new DataView(dados).getUint32(0, true);
  if (fim_do_cabecalho > dados.byteLength) throw new RangeError("quadro truncado: o cabeçalho não cabe nos dados recebidos");
  const quadro = JSON.parse(new TextDecoder().decode(new Uint8Array(dados, 4, fim_do_cabecalho - 4)));
  let cursor = multiplo_de_4(fim_do_cabecalho);
  for (const painel of quadro.paineis) {
    const { vetores, ...resto } = painel.retrato;
    for (const [nome, comprimento] of Object.entries(vetores as Record<string, number>)) {
      const Tipo = VETORES[nome as NomeDeVetor];
      if (!Tipo) throw new RangeError(`vetor desconhecido no quadro: ${nome}`);
      if (cursor + comprimento * Tipo.BYTES_PER_ELEMENT > dados.byteLength) throw new RangeError(`quadro truncado no vetor ${nome}`);
      resto[nome] = new Tipo(dados, cursor, comprimento);
      cursor += multiplo_de_4(comprimento * Tipo.BYTES_PER_ELEMENT);
    }
    if (resto.atributos) {
      resto.atributos = resto.atributos.map(({ n, ...descricao }: { n: number }) => {
        if (cursor + 4 * n > dados.byteLength) throw new RangeError("quadro truncado nos atributos");
        const valores = new Float32Array(dados, cursor, n);
        cursor += 4 * n;
        return { ...descricao, valores };
      });
    }
    painel.retrato = resto;
  }
  return quadro;
}
