/**
 * A tabela de resultados de uma ou mais rodadas (as séries de cada semente, painel e passo) e as
 * contas feitas sobre ela: o resumo entre sementes, o efeito de um painel sobre o outro e as
 * linhas para exportar. Serve à tela, à exportação e aos testes.
 */

/** As séries de um conjunto de rodadas do mesmo modelo, com os mesmos valores e sementes diferentes. */
export interface Tabela {
  paineis: string[];
  sementes: number[];
  /** O rótulo de cada passo, a partir do 0. */
  rotulos: string[];
  /** series[nome][painel][semente][passo] */
  series: Record<string, number[][][]>;
}

/** O que fica em volta da média: do mínimo ao máximo, do 1º ao 3º quartil, ou um desvio-padrão para cada lado. */
export type Faixa = "min_max" | "quartis" | "desvio";

export interface Resumo { media: number; baixo: number; alto: number; desvio: number; minimo: number; maximo: number }

function quantil(ordenados: number[], q: number): number {
  const posicao = (ordenados.length - 1) * q, abaixo = Math.floor(posicao);
  return ordenados[abaixo] + (ordenados[Math.min(abaixo + 1, ordenados.length - 1)] - ordenados[abaixo]) * (posicao - abaixo);
}

/** O resumo de uma lista de valores (um por semente). Valores que não são números ficam de fora. */
export function resumir(valores: number[], faixa: Faixa = "min_max"): Resumo {
  const v = valores.filter(Number.isFinite).sort((a, b) => a - b), n = v.length;
  if (n === 0) return { media: NaN, baixo: NaN, alto: NaN, desvio: NaN, minimo: NaN, maximo: NaN };
  const media = v.reduce((s, x) => s + x, 0) / n;
  const desvio = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - media) ** 2, 0) / (n - 1)) : 0; // o da amostra
  const [baixo, alto] = faixa === "min_max" ? [v[0], v[n - 1]]
    : faixa === "quartis" ? [quantil(v, 0.25), quantil(v, 0.75)] : [media - desvio, media + desvio];
  return { media, baixo, alto, desvio, minimo: v[0], maximo: v[n - 1] };
}

/** Quantos passos todas as rodadas da tabela já têm (contando o passo 0). */
export function passos_da_tabela(tabela: Tabela): number {
  let n = Infinity;
  for (const paineis of Object.values(tabela.series)) for (const sementes of paineis) for (const rodada of sementes) n = Math.min(n, rodada.length);
  return Number.isFinite(n) ? n : 0;
}

/** O resumo entre sementes de uma série, num painel, a cada passo. */
export function resumo_no_tempo(tabela: Tabela, serie: string, painel: number, faixa: Faixa = "min_max"): Resumo[] {
  const rodadas = tabela.series[serie]?.[painel] ?? [];
  return Array.from({ length: passos_da_tabela(tabela) }, (_, t) => resumir(rodadas.map((r) => r[t]), faixa));
}

/**
 * O efeito de um painel sobre o outro: a série no primeiro painel menos a série no último, semente
 * a semente e passo a passo. Com `em_porcento`, a diferença em % do primeiro painel (sem valor
 * quando o primeiro painel é zero). Devolve [semente][passo].
 */
export function efeito(tabela: Tabela, serie: string, em_porcento = false): number[][] {
  const paineis = tabela.series[serie] ?? [], primeiro = paineis[0] ?? [], ultimo = paineis[paineis.length - 1] ?? [];
  return primeiro.map((rodada, s) => rodada.map((a, t) => {
    const diferenca = a - ultimo[s][t];
    return em_porcento ? (a === 0 ? NaN : (100 * diferenca) / a) : diferenca;
  }));
}

export type Linha = Record<string, string | number | boolean>;

/** Uma linha por semente, painel e passo, com todas as séries. */
export function linhas_de_dados(tabela: Tabela): Linha[] {
  const linhas: Linha[] = [], n = passos_da_tabela(tabela);
  tabela.sementes.forEach((semente, s) => tabela.paineis.forEach((painel, k) => {
    for (let t = 0; t < n; t++) {
      const linha: Linha = { semente, painel, passo: t, rotulo: tabela.rotulos[t] ?? String(t) };
      for (const [nome, valores] of Object.entries(tabela.series)) linha[nome] = valores[k][s][t];
      linhas.push(linha);
    }
  }));
  return linhas;
}

/** Uma linha por série, painel e passo, com a média e a faixa entre sementes. */
export function linhas_de_resumo(tabela: Tabela, faixa: Faixa): Linha[] {
  const linhas: Linha[] = [];
  for (const serie of Object.keys(tabela.series)) {
    tabela.paineis.forEach((painel, k) => resumo_no_tempo(tabela, serie, k, faixa).forEach((r, t) => {
      linhas.push({ serie, painel, passo: t, rotulo: tabela.rotulos[t] ?? String(t), sementes: tabela.sementes.length, media: r.media, baixo: r.baixo, alto: r.alto, desvio: r.desvio });
    }));
  }
  return linhas;
}

/**
 * O caminho de volta, para um CSV simples, sem aspas (o da busca de parâmetros, calibrar.ts): as
 * colunas e uma linha por registro, com os números já como números (Infinity e NaN inclusive).
 */
export function ler_csv(texto: string): { colunas: string[]; linhas: Linha[] } {
  const [primeira, ...resto] = texto.trim().split(/\r?\n/), colunas = primeira ? primeira.split(",") : [];
  const linhas = resto.filter(Boolean).map((l) => Object.fromEntries(l.split(",").map((celula, k) => {
    const n = Number(celula);
    return [colunas[k], celula !== "" && (Number.isFinite(n) || /^-?Infinity$|^NaN$/.test(celula)) ? n : celula];
  })));
  return { colunas, linhas };
}

/** Uma tabela em CSV, com ponto decimal e aspas só onde o texto pede. */
export function em_csv(linhas: Linha[]): string {
  const celula = (v: string | number | boolean) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const colunas = Object.keys(linhas[0] ?? {});
  return [colunas, ...linhas.map((linha) => colunas.map((c) => linha[c]))].map((l) => l.map(celula).join(",")).join("\n") + "\n";
}
