/**
 * O contrato entre um modelo e o aplicativo. O modelo declara os parâmetros, como criar o mundo,
 * o que acontece a cada passo, como desenhar e que gráficos mostrar; o aplicativo monta os
 * controles, anima, traça os gráficos e roda em lote. Um modelo não conhece a tela: roda igual no
 * navegador e no Node.
 */
import type { Sorteio } from "./sorteio.ts";

/**
 * Um controle da tela. `grupo` reúne os controles em blocos; `ajuda` é a explicação que aparece
 * ao apontar para o controle.
 * - numero: um deslizante com caixa para digitar.
 * - chave: liga e desliga.
 * - momentos: em quais passos algo acontece (uma caixa por passo, de 0 a `passos` do modelo).
 * - formula: uma conta digitada (ver nucleo/formula.ts). `variaveis` diz o que cada nome
 *   significa; `prontas` são fórmulas que a tela oferece para preencher o campo.
 * - escolha: uma lista de opções. Em `opcoes`, a chave é o valor guardado e o texto é o que a
 *   tela mostra.
 */
export type Parametro = { rotulo: string; grupo?: string; ajuda?: string } & (
  | { tipo: "numero"; min: number; max: number; passo: number; inicial: number }
  | { tipo: "chave"; inicial: boolean }
  | { tipo: "momentos"; inicial: number[] }
  | { tipo: "formula"; variaveis: Record<string, string>; prontas?: { rotulo: string; formula: string }[]; inicial: string }
  | { tipo: "escolha"; opcoes: Record<string, string>; inicial: string }
);

export type Valor = number | boolean | string | number[];

/** O valor escolhido para cada parâmetro, pelo nome. */
export type Valores = Record<string, Valor>;

/** Um retângulo do fundo, em unidades do mundo (o rio, a área inundada). */
export interface Faixa { x0: number; y0: number; x1: number; y1: number; cor: number; alfa: number }

/** Um disco do fundo, em unidades do mundo (um lugar do mapa), com o nome embaixo, se tiver. */
export interface Disco { x: number; y: number; raio: number; cor: number; alfa: number; rotulo?: string }

/** Um traço do fundo, em unidades do mundo (uma estrada), na cor das ligações. */
export interface Traco { x0: number; y0: number; x1: number; y1: number }

export type Forma = "casa" | "circulo" | "seta";

/** As marcas brancas que podem ir sobre um agente; 0 é sem marca. */
export const MARCAS = ["", "?", "✓", "✗"] as const;

/** Uma coluna de dados dos agentes, para a ficha que aparece ao apontar para um deles no mapa. */
export interface Atributo {
  nome: string;
  valores: Float32Array;
  /** Quando os valores são códigos (0, 1, 2...): o texto de cada código. */
  nomes?: string[];
}

/**
 * O desenho do mundo num passo. As posições estão em unidades do mundo, com y para cima. Entre
 * dois passos a vista interpola posições, cores e faixas, desde que o número de agentes e de
 * faixas não mude.
 */
export interface Retrato {
  /** Os limites do mundo: [x mínimo, y mínimo, x máximo, y máximo]. */
  mundo: [number, number, number, number];
  /** Quem sai por um lado entra pelo outro: a vista interpola o movimento cruzando a borda. */
  bordas_emendadas?: boolean;
  forma: Forma;
  /** A largura de um agente, em unidades do mundo. */
  tamanho: number;
  x: Float32Array;
  y: Float32Array;
  /** A cor de cada agente, como 0xRRGGBB. */
  cor: Uint32Array;
  /** O índice em MARCAS da marca de cada agente. */
  marca?: Uint8Array;
  /** A direção de cada agente, em radianos (para a forma "seta"). */
  angulo?: Float32Array;
  /** As ligações entre agentes, em pares de índices: [i0, j0, i1, j1, ...]. */
  ligacoes?: Uint32Array;
  fundo?: Faixa[];
  /** Os traços do fundo, desenhados sobre as faixas. */
  tracos?: Traco[];
  /**
   * Os discos do fundo, sobre os traços e sob os agentes. Entre dois passos a vista interpola o
   * centro e o raio, desde que o número de discos não mude.
   */
  discos?: Disco[];
  /** Os dados de cada agente, para a ficha. Com muitos agentes o aplicativo os descarta (ver nucleo/rodada.ts). */
  atributos?: Atributo[];
}

/**
 * Um mundo ao lado dos outros, com a mesma semente e alguns parâmetros fixados. Serve para
 * comparar comunidades idênticas que diferem numa só condição.
 */
export interface Painel { nome: string; fixa: Valores }

/** Uma linha da legenda. `alfa` é a opacidade da cor sobre o papel do mundo (como nas faixas do fundo). */
export interface ItemLegenda { rotulo: string; cor: number; alfa?: number; marca?: number }

/**
 * Um gráfico das séries do modelo.
 * - linhas: as séries ao longo dos passos, uma linha por série e por painel.
 * - empilhado: as séries somadas em camadas ao longo dos passos, um quadro por painel.
 * - barras: o valor de cada série no fim da rodada, uma barra por painel. Com `sobre`, a barra é
 *   a série dividida pela série de mesmo índice em `sobre`, em %, somando todas as rodadas.
 * - efeito: a primeira série no primeiro painel menos a mesma série no último painel. Com
 *   `em_porcento`, em % do primeiro painel. Com `contra`, o eixo horizontal deixa de ser o tempo
 *   e passa a ser a média dessa outra série no último painel.
 */
export interface Grafico {
  titulo: string;
  /** A explicação que aparece ao apontar para o "?" ao lado do título. */
  ajuda?: string;
  tipo: "linhas" | "empilhado" | "barras" | "efeito";
  series: string[];
  /** O nome curto de cada série na legenda ou embaixo da barra; sem ele, o nome da série. */
  rotulos?: string[];
  /** A cor de cada série, como 0xRRGGBB; sem ela, as cores do tema. */
  cores?: number[];
  /** O rótulo do eixo vertical, com a unidade. */
  eixo: string;
  /** O rótulo do eixo horizontal, nas barras (nos outros gráficos o eixo é o tempo ou a série de `contra`). */
  eixo_x?: string;
  sobre?: string[];
  em_porcento?: boolean;
  contra?: string;
  /** Mostra só o último painel, quando a série é igual em todos. */
  so_no_ultimo_painel?: boolean;
  /** Curvas de fora (as do artigo) traçadas em cima das séries, para comparar. Só nos gráficos de linhas. */
  referencias?: Referencia[];
}

/**
 * Uma curva de fora (lida do artigo) para comparar com uma série. É dado puro: cruza o worker.
 * `pontos` são [passo, valor na unidade do eixo]; na varredura, [valor do parâmetro, valor].
 */
export interface Referencia {
  /** A série do gráfico que ela acompanha. */
  serie: string;
  rotulo: string;
  pontos: [number, number][];
  /** Só nos painéis em que estes valores valem (uma lista é "um destes"). Sem ele, em todos. */
  quando?: Record<string, unknown>;
  /** Em dólares do artigo: na escala ajustada, a curva é multiplicada por simulação na véspera / primeiro ponto. */
  dolares?: boolean;
  /** Multiplica o valor por este parâmetro numérico (a migração do artigo vem por trabalhador). */
  vezes_parametro?: string;
  /** Na varredura: o passo em que o artigo leu o valor, e o passo da véspera da enchente para a escala ajustada. */
  passo?: number;
  vespera?: number;
}

/** Um modelo baseado em agentes. `E` é o estado do mundo, que só o modelo conhece. */
export interface Modelo<E = unknown> {
  nome: string;
  parametros: Record<string, Parametro>;
  /** Sem `paineis`, a tela mostra um mundo só. Os parâmetros fixados não viram controle. */
  paineis?: Painel[];
  /** O número de passos de uma rodada; sem ele, a rodada segue até o usuário pausar. */
  passos?: number;
  /** A velocidade com que a tela abre o modelo; sem ela, 4 passos por segundo. */
  passos_por_segundo?: number;
  legenda?: ItemLegenda[];
  /** O rótulo do passo t no relógio e no eixo dos gráficos (um horário, um ano). */
  rotulo_do_passo?(t: number): string;
  /** De quantos em quantos passos o eixo do tempo ganha uma marca (4 passos de 15 min: uma por hora). */
  passos_por_marca?: number;
  /** Os gráficos da tela; sem eles, um gráfico de linhas para cada série. */
  graficos?: Grafico[];
  /** As séries que aparecem na tabela ao lado da animação; sem isso, todas. */
  monitores?: string[];
  /** Na varredura de um parâmetro (a chave), as curvas de fora a traçar sobre o valor lido conforme ele. */
  referencias_de_parametro?: Record<string, Referencia[]>;
  /** Monta o mundo no passo 0. Todo sorteio sai de `sorteio`, para a semente reproduzir a rodada. */
  criar(valores: Valores, sorteio: Sorteio): E;
  /** Avança o mundo um passo, alterando `estado`. */
  passo(estado: E, valores: Valores, sorteio: Sorteio): void;
  /** O desenho do mundo como está. Pode devolver vetores do próprio estado: o aplicativo os copia. */
  retrato(estado: E): Retrato;
  /** Os números acompanhados nos gráficos, pelo nome (com a unidade entre parênteses). */
  series(estado: E): Record<string, number>;
}

/** Os valores iniciais dos parâmetros de um modelo (ou da descrição dele). */
export function valores_iniciais(modelo: { parametros: Record<string, Parametro> }): Valores {
  return Object.fromEntries(Object.entries(modelo.parametros).map(([nome, p]) => [nome, p.tipo === "momentos" ? [...p.inicial] : p.inicial]));
}

/**
 * Confere se um valor serve a um parâmetro; devolve a explicação do problema, ou "" se serve.
 * `passos` é o número de passos do modelo, que limita os momentos.
 */
export function problema_do_valor(p: Parametro, valor: unknown, passos = Infinity): string {
  if (p.tipo === "numero") return typeof valor === "number" && valor >= p.min && valor <= p.max ? "" : `vai de ${p.min} a ${p.max}`;
  if (p.tipo === "chave") return typeof valor === "boolean" ? "" : "é true ou false";
  if (p.tipo === "escolha") return typeof valor === "string" && Object.hasOwn(p.opcoes, valor) ? "" : `é uma destas: ${Object.keys(p.opcoes).join(", ")}`;
  if (p.tipo === "formula") return typeof valor === "string" && valor.length <= 300 ? "" : "é uma fórmula de até 300 letras";
  return Array.isArray(valor) && valor.every((t) => Number.isInteger(t) && t >= 0 && t <= passos) ? "" : `é uma lista de passos de 0 a ${passos}`;
}
