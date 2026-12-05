/**
 * A busca dos parâmetros que mais aproximam um modelo das curvas do artigo, sem tela nem Node: as
 * combinações a testar (a grade inteira ou um sorteio nela) e o erro de uma combinação. Usada pela
 * aba Calibração (num operário do navegador) e pela linha de comando (calibrar.ts).
 */
import type { Modelo, Referencia, Valores } from "./contrato.ts";
import { curva_de_referencia, fator_pre_choque, vale_no_painel } from "./referencia.ts";
import { Rodada } from "./rodada.ts";
import { Sorteio } from "./sorteio.ts";

/** Um parâmetro numérico da busca, com a faixa em que ele pode variar. */
export interface Buscado { nome: string; min: number; max: number; passo: number }

/** Uma combinação: o valor de cada parâmetro numérico do modelo, buscado ou fixado. */
export type Combinacao = Record<string, number>;

export interface Erro { total: number; por_curva: Record<string, number> }

/** O nome dos parâmetros numéricos do modelo, na ordem em que ele os declara. */
export const numericos = (modelo: Pick<Modelo<any>, "parametros">): string[] =>
  Object.entries(modelo.parametros).filter(([, p]) => p.tipo === "numero").map(([nome]) => nome);

/** A identidade de uma combinação: os valores dos parâmetros `nomes`, nessa ordem. */
export const chave = (nomes: string[], c: Combinacao): string => nomes.map((n) => c[n]).join(",");

/** O valor arredondado à grade do passo e limitado à faixa. */
export const na_grade = (b: Buscado, v: number): number =>
  Math.min(b.max, Math.max(b.min, Number((b.min + Math.round((v - b.min) / b.passo) * b.passo).toFixed(10))));

/** Quantos valores a faixa tem, de `min` a `max`, de `passo` em `passo`. */
export const tamanho = (b: Buscado): number => (b.passo > 0 && b.max > b.min ? Math.floor((b.max - b.min) / b.passo + 1e-9) + 1 : 1);

/** Todas as combinações da grade: [{a: 1, b: x}, {a: 1, b: y}, {a: 2, b: x}, ...]. Só para grades pequenas. */
export function grade(buscados: Buscado[]): Combinacao[] {
  return buscados.reduce<Combinacao[]>((feitas, b) => feitas.flatMap((c) =>
    Array.from({ length: tamanho(b) }, (_, k) => ({ ...c, [b.nome]: na_grade(b, b.min + k * b.passo) }))), [{}]);
}

/**
 * Hipercubo latino: n combinações em que cada parâmetro visita, uma vez cada, as n fatias iguais da
 * sua faixa, em ordem sorteada. A mesma semente dá a mesma lista.
 */
export function amostrar(buscados: Buscado[], n: number, semente: number): Combinacao[] {
  const sorteio = new Sorteio(semente);
  const colunas = buscados.map((b) => {
    const fatias = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = sorteio.abaixo(i + 1); [fatias[i], fatias[j]] = [fatias[j], fatias[i]]; }
    return fatias.map((f) => na_grade(b, b.min + ((f + sorteio.aleatorio()) / n) * (b.max - b.min)));
  });
  return Array.from({ length: n }, (_, i) => Object.fromEntries(buscados.map((b, k) => [b.nome, colunas[k][i]])));
}

/** A grade inteira, se ela tem até n combinações; senão, n sorteadas nela (hipercubo latino), sem repetir. */
export function combinacoes(buscados: Buscado[], n: number, semente: number): { lista: Combinacao[]; inteira: boolean; total: number } {
  const total = buscados.reduce((p, b) => p * tamanho(b), 1);
  if (total <= n) return { lista: grade(buscados), inteira: true, total };
  const nomes = buscados.map((b) => b.nome);
  return { lista: [...new Map(amostrar(buscados, n, semente).map((c) => [chave(nomes, c), c])).values()], inteira: false, total };
}

/** Os vizinhos de uma combinação: cada parâmetro buscado um passo para cima e um para baixo, dentro da faixa. */
export function vizinhos(base: Combinacao, buscados: Buscado[]): Combinacao[] {
  const lista: Combinacao[] = [];
  for (const b of buscados) for (const sinal of [-1, 1]) {
    const v = na_grade(b, base[b.nome] + sinal * b.passo);
    if (v !== base[b.nome]) lista.push({ ...base, [b.nome]: v });
  }
  return lista;
}

/** O erro conforme um parâmetro, para achar onde ele é mínimo. */
export interface Perfil {
  /** [valor do parâmetro, menor erro da faixa], em ordem de valor: o contorno de baixo da nuvem de pontos. */
  contorno: [number, number][];
  /** O maior menos o menor erro do contorno: quanto o parâmetro mexe no erro. */
  efeito: number;
  /** A parábola ajustada ao contorno, com 3 pontos ou mais nele. */
  ajuste: ((x: number) => number) | null;
  /** Quanto da variação do contorno a parábola explica (o R², de 0 a 1). */
  r2: number;
  /**
   * O vértice da parábola, se ela abre para cima, explica ao menos metade do contorno, o vértice
   * cai dentro da faixa com erro positivo e o menor erro do contorno não está numa ponta.
   */
  minimo: { x: number; erro: number } | null;
  /** A ponta da faixa onde está o menor erro do contorno, se estiver numa: o mínimo pode estar além dela. */
  borda: "inicio" | "fim" | null;
}

/**
 * O erro conforme um parâmetro. `pontos` são [valor, erro] de cada combinação; os erros infinitos
 * ficam de fora. Com até 2 × `faixas` valores distintos (uma grade), cada valor é uma faixa; senão,
 * `faixas` faixas de largura igual. Sem `faixas`, √n, de 3 a 15: com poucas combinações, faixas
 * demais ficam com um ponto só, e o contorno vira ruído. `Infinity` faz de cada valor uma faixa
 * (um parâmetro só variando: o contorno é a curva exata). O ponto de menor erro de cada faixa entra
 * no contorno, e a parábola é ajustada a ele por mínimos quadrados. O vértice só conta como mínimo
 * se o contorno desce e sobe de verdade: uma curva sempre crescente também ganha uma parábola com
 * vértice dentro da faixa, e aí o mínimo de fato está na ponta (ou além dela).
 */
export function perfil(pontos: [number, number][], faixas?: number): Perfil {
  const validos = pontos.filter(([x, e]) => Number.isFinite(x) && Number.isFinite(e));
  if (!validos.length) return { contorno: [], efeito: 0, ajuste: null, r2: NaN, minimo: null, borda: null };
  faixas ??= Math.max(3, Math.min(15, Math.round(Math.sqrt(validos.length))));
  const xs = validos.map(([x]) => x), menor = Math.min(...xs), maior = Math.max(...xs);
  const distintos = [...new Set(xs)].sort((a, b) => a - b);
  const faixa_de = distintos.length <= 2 * faixas
    ? (x: number) => distintos.indexOf(x)
    : (x: number) => Math.min(faixas! - 1, Math.floor(((x - menor) / (maior - menor)) * faixas!));
  const melhor = new Map<number, [number, number]>();
  for (const p of validos) {
    const k = faixa_de(p[0]), atual = melhor.get(k);
    if (!atual || p[1] < atual[1]) melhor.set(k, p);
  }
  const contorno = [...melhor.values()].sort((a, b) => a[0] - b[0]), erros = contorno.map(([, e]) => e);
  const onde = erros.indexOf(Math.min(...erros));
  const borda = contorno.length < 2 ? null : onde === 0 ? "inicio" : onde === contorno.length - 1 ? "fim" : null;
  const ajuste = parabola(contorno);
  // R² = 1 − (o que sobra fora da parábola) / (a variação do contorno em volta da média)
  const media = erros.reduce((s, e) => s + e, 0) / erros.length;
  const total = erros.reduce((s, e) => s + (e - media) ** 2, 0), sobra = ajuste ? contorno.reduce((s, [x, e]) => s + (e - ajuste.valor(x)) ** 2, 0) : NaN;
  const r2 = !ajuste ? NaN : total > 0 ? 1 - sobra / total : 1;
  let minimo: Perfil["minimo"] = null;
  if (ajuste && ajuste.a > 0 && !borda && r2 >= 0.5) {
    const x = -ajuste.b / (2 * ajuste.a), erro = ajuste.valor(x);
    if (x >= menor && x <= maior && erro > 0) minimo = { x, erro };
  }
  return { contorno, efeito: Math.max(...erros) - Math.min(...erros), ajuste: ajuste?.valor ?? null, r2, minimo, borda };
}

/**
 * A parábola y = a·x² + b·x + c mais perto dos pontos (mínimos quadrados). A conta é feita em x
 * centrado e escalado, para não perder precisão com valores grandes, e volta para x no fim.
 */
function parabola(pontos: [number, number][]): { a: number; b: number; valor: (x: number) => number } | null {
  if (pontos.length < 3) return null;
  const xs = pontos.map(([x]) => x), m = xs.reduce((s, x) => s + x, 0) / xs.length;
  const s = (Math.max(...xs) - Math.min(...xs)) / 2 || 1;
  // as somas das equações normais, em t = (x − m) / s
  const S = [0, 0, 0, 0, 0], T = [0, 0, 0];
  for (const [x, y] of pontos) {
    const t = (x - m) / s;
    for (let k = 0; k < 5; k++) S[k] += t ** k;
    for (let k = 0; k < 3; k++) T[k] += y * t ** k;
  }
  // [S4 S3 S2; S3 S2 S1; S2 S1 S0] · [A B C] = [T2 T1 T0], pela regra de Cramer
  const det = (a: number[], b: number[], c: number[]) => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  const l1 = [S[4], S[3], S[2]], l2 = [S[3], S[2], S[1]], l3 = [S[2], S[1], S[0]], D = det(l1, l2, l3);
  if (Math.abs(D) < 1e-12) return null; // os pontos estão quase todos no mesmo x
  const coluna = (l: number[], k: number, v: number) => l.map((x, i) => (i === k ? v : x));
  const [A, B, C] = [0, 1, 2].map((k) => det(coluna(l1, k, T[2]), coluna(l2, k, T[1]), coluna(l3, k, T[0])) / D);
  return { a: A / s ** 2, b: B / s - (2 * A * m) / s ** 2, valor: (x) => { const t = (x - m) / s; return A * t * t + B * t + C; } };
}

/** As curvas do artigo que valem no primeiro painel do modelo (na economia, "Sem ajuda"). */
export function referencias_do_painel(modelo: Pick<Modelo<any>, "graficos" | "paineis">, valores: Valores): Referencia[] {
  return (modelo.graficos ?? []).flatMap((g) => g.referencias ?? []).filter((r) => vale_no_painel(r, valores, modelo.paineis?.[0]));
}

/** O nome de uma curva: "Fig. 11b · consumo médio (kg por dia)". Sem vírgula, para caber numa coluna de CSV. */
export const nome_da_curva = (ref: Referencia): string => `${ref.rotulo.replace(/^artigo, /, "")} · ${ref.serie}`.replaceAll(",", ";");

/**
 * O erro relativo de cada curva do artigo contra `media[serie][passo]` (a conta da tela: as curvas
 * em dólares entram ajustadas ao nível da véspera), e a média deles. O erro de uma curva é dividido
 * pelo nível médio das curvas da mesma figura (uma figura, uma unidade): assim uma curva que é zero
 * no artigo, como a migração de cidade para cidade, conta na escala das vizinhas. Infinity se alguma
 * curva não pôde ser comparada (a simulação deu NaN, ou não há véspera).
 */
export function erro_do_artigo(refs: Referencia[], media: Record<string, number[]>, valores: Valores): Erro {
  const medidas = refs.map((ref) => {
    const serie = media[ref.serie] ?? [], x = serie.map((_, t) => t);
    const fator = ref.dolares ? fator_pre_choque(ref, serie[ref.pontos[0][0] - 1]) : 1;
    const { y, erro } = curva_de_referencia(ref, x, serie, fator, valores);
    const presentes = y.filter((v): v is number => v !== null);
    return { ref, erro, soma: presentes.reduce((s, v) => s + Math.abs(v), 0), n: presentes.length };
  });
  const por_curva: Record<string, number> = {};
  for (const m of medidas) {
    const da_figura = medidas.filter((o) => o.ref.rotulo === m.ref.rotulo);
    const nivel = da_figura.reduce((s, o) => s + o.soma, 0) / da_figura.reduce((s, o) => s + o.n, 0);
    por_curva[nome_da_curva(m.ref)] = m.erro / nivel;
  }
  const erros = Object.values(por_curva);
  return { total: erros.length && erros.every(Number.isFinite) ? erros.reduce((s, e) => s + e, 0) / erros.length : Infinity, por_curva };
}

/**
 * Roda o primeiro painel do modelo nas sementes, tira a média das séries que o artigo tem, e mede o
 * erro. A rodada para no último ponto do artigo: os passos depois dele não entram na conta.
 */
export function avaliar(modelo: Modelo<any>, valores: Valores, sementes: number[]): Erro {
  if (modelo.passos === undefined) throw new Error(`o modelo "${modelo.nome}" não tem fim: a busca precisa de um`);
  const refs = referencias_do_painel(modelo, valores), series = [...new Set(refs.map((r) => r.serie))];
  const ultimo = Math.max(0, ...refs.flatMap((r) => r.pontos.map(([passo]) => passo)));
  const media: Record<string, number[]> = Object.fromEntries(series.map((s) => [s, []]));
  for (const semente of sementes) {
    const rodada = new Rodada({ ...modelo, paineis: modelo.paineis?.slice(0, 1) }, valores, semente);
    for (let t = 0; ; t++) {
      const agora = rodada.series()[0].series;
      for (const s of series) media[s][t] = (media[s][t] ?? 0) + agora[s] / sementes.length;
      if (rodada.terminou || t >= ultimo) break;
      rodada.passo();
    }
  }
  return erro_do_artigo(refs, media, valores);
}
