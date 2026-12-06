/**
 * Uma enchente numa economia agrária pobre: 9 vilas e 3 cidades ligadas por estradas, 1000
 * trabalhadores e 60 proprietários. A enchente derruba a produção de alimento das vilas; o preço
 * sobe, o campo se esvazia e a fome se espalha. Um passo é um dia. É o porte da função `simular`
 * de Disciplinas/Modelagem Baseada em Agentes/modelo_naqvi_rehm_2014.ipynb, a reimplementação de
 * Naqvi e Rehm (2014); testes/economia.test.ts confere os dois, dia a dia, com o gerador
 * aleatório do notebook trocado pelo do simulador (testes/gerar_gabarito_economia.py).
 *
 * O que este modelo tem a mais que o notebook:
 * - a duração do fundo e da recuperação são controles (no notebook, um ano cada);
 * - o efeito da renda e o efeito da distância na migração são fórmulas editáveis;
 * - os quintis de renda acompanham o salário do dia até a véspera da enchente, quando congelam
 *   (no notebook, só existem a partir da véspera);
 * - a média de 30 dias da migração é a dos 30 dias anteriores (no notebook, centrada);
 * - média de um grupo vazio vale 0, e não NaN.
 * O que fica de fora: a ajuda em dinheiro recalculada a cada dia (`dinheiro_indexado`).
 * Com os valores iniciais, as regras são as do notebook.
 */
import type { Disco, Grafico, Modelo, Parametro, Referencia, Retrato, Traco, Valores } from "../nucleo/contrato.ts";
import { compilar, entre_0_e_1 } from "../nucleo/formula.ts";
import type { Sorteio } from "../nucleo/sorteio.ts";
import ARTIGO from "./economia_artigo.json" with { type: "json" };

const N_VILAS = 9, N_LOCAIS = 12;
/** O nome de cada local: as vilas 0 a 8 e as cidades 9 a 11. */
export const NOMES = [...Array.from({ length: N_VILAS }, (_, k) => `Vila ${k + 1}`), "Cidade 1", "Cidade 2", "Cidade 3"];

// Tabela 7 do artigo: o triângulo inferior das distâncias normalizadas entre os locais
const TRIANGULO = [
  [0],
  [0.598, 0],
  [0.614, 0.515, 0],
  [0.960, 0.861, 0.878, 0],
  [0.984, 0.885, 0.901, 0.555, 0],
  [0.944, 0.845, 0.861, 0.515, 0.593, 0],
  [0.927, 0.828, 0.845, 0.997, 1.000, 0.961, 0],
  [0.923, 0.824, 0.840, 0.972, 0.995, 0.956, 0.583, 0],
  [0.841, 0.742, 0.759, 0.891, 0.914, 0.875, 0.501, 0.497, 0],
  [0.349, 0.250, 0.266, 0.612, 0.635, 0.596, 0.579, 0.574, 0.493, 0],
  [0.695, 0.596, 0.612, 0.266, 0.289, 0.250, 0.711, 0.706, 0.625, 0.346, 0],
  [0.634, 0.535, 0.551, 0.683, 0.706, 0.667, 0.294, 0.289, 0.208, 0.285, 0.417, 0],
];
/** DIST[a * 12 + b]: a distância normalizada entre os locais a e b. */
const DIST = new Float64Array(N_LOCAIS * N_LOCAIS);
TRIANGULO.forEach((linha, a) => linha.forEach((d, b) => { DIST[a * N_LOCAIS + b] = d; DIST[b * N_LOCAIS + a] = d; }));

/** A cidade mais próxima de cada local (de uma cidade, ela mesma); no empate, a de menor índice. */
const CIDADE_PROXIMA = Array.from({ length: N_LOCAIS }, (_, k) => {
  let melhor = N_VILAS;
  for (let c = N_VILAS + 1; c < N_LOCAIS; c++) if (DIST[k * N_LOCAIS + c] < DIST[k * N_LOCAIS + melhor]) melhor = c;
  return melhor;
});

/** Os dias mostrados antes da enchente. */
export const ANTES = 180;
const DEPOIS = 1439;

/** Os números de uma rodada, tirados dos controles. */
interface Regras {
  n: number; donos_por_local: number; frac_propria: number; lam: number; alfa_f: number; alfa_g: number; c_min: number;
  delta: number; beta: number; peso_alimento: number; n_sorteios: number; choque: number; x_max: number; passo_oferta: number;
  alta_sem_oferta: number; prob_avaliar: number; horizonte_poupanca: number; dias_aquecimento: number; dias_no_fundo: number;
  dias_de_recuperacao: number;
  /** De quantos em quantos dias o modelo faz as contas (1 no notebook e no artigo). */
  dias_por_passo: number;
}

/**
 * O mundo: os trabalhadores em vetores (a posição i é o trabalhador i), os mercados dos 12 locais
 * e o que foi medido no último dia simulado. Os proprietários de alimento são os primeiros
 * `n_alim`: os dos 9 locais de vila, `donos_por_local` em cada um.
 */
export interface Economia {
  r: Regras;
  /** "" sem ajuda; ou "dinheiro", "alimento", "alimento_externo". */
  politica: string;
  /** O dia mostrado agora, contado do começo do aquecimento. */
  dia: number;
  /** O último dia do último período calculado: com mais de 1 dia por passo, os dias até ele repetem as contas do período. */
  calculado_ate: number;
  n_alim: number;
  local_trab: Uint8Array;
  dono_trab: Int32Array;
  dinheiro: Float64Array;
  despensa: Float64Array;
  /** O preço do alimento em cada mercado. */
  preco: Float64Array;
  /** O preço do outro bem em cada local (fixo). */
  preco_g: Float64Array;
  /** theta[h * 12 + k]: a fração do alimento disponível do proprietário h mandada ao mercado k. */
  theta: Float64Array;
  demanda_ontem: Float64Array | null;
  oferta_ontem: Float64Array | null;
  fome_ontem: Uint8Array;
  quintil: Uint8Array;
  /** Os quintis congelam na véspera da enchente. */
  quintil_fixo: boolean;
  valor_beneficio: number;
  // o que o dia deixou, por trabalhador, para a ficha e o desenho
  salario: Float64Array;
  transferencia: Float64Array;
  doado: Float64Array;
  consumo: Float64Array;
  /** Os trabalhadores de cada proprietário, depois da migração. */
  n_por_dono: Int32Array;
  /** O alimento comprado em cada mercado no dia, em kg. */
  comprado_no_mercado: Float64Array;
  /** A migração dos últimos 30 dias, em 4 direções: [dia % 30][direção]. */
  migracoes: Float64Array;
  efeito_renda: (valores: number[]) => number;
  /** O efeito da distância entre cada par de locais, já calculado. */
  efeito_distancia: Float64Array;
  /** As séries do último dia. */
  registro: Record<string, number>;
}

// ---------------------------------------------------------------- as séries
const RENDA = "renda média (moeda por dia)", RENDA_VILAS = "renda nas vilas (moeda por dia)", RENDA_CIDADES = "renda nas cidades (moeda por dia)";
const CONSUMO = "consumo médio (kg por dia)", PRECO = "preço do alimento (moeda por kg)", RURAL = "população nas vilas (%)";
const DA_POUPANCA = "gasto pago com a poupança (moeda por dia)", FOME = "abaixo do consumo mínimo (%)";
const TAXA = "renda poupada (%)", POUPANCA = "poupança média (moeda)", EXPORTADO = "alimento exportado (% do disponível)";
const LUCRO = "lucro do proprietário rural (moeda por dia)", RENDA_REAL = "renda real média (moeda / custo de vida)";
const GINI = "Gini da renda (0 a 1)", TRANSFERENCIA = "ajuda em dinheiro (moeda por trabalhador por dia)";
const DOADO = "ajuda em alimento (kg por trabalhador por dia)", P10 = "consumo dos 10 % que menos comem (kg por dia)";
const CAPACIDADE = "capacidade de produção de alimento (%)";
const USA_POUPANCA = "pagam com a poupança (%)", GINI_CONSUMO = "Gini do consumo (0 a 1)";
const DIRECOES = ["da vila para a cidade", "da cidade para a vila", "de vila para vila", "de cidade para cidade"];
const MIGRACAO = DIRECOES.map((d) => `migração ${d} (pessoas por dia)`);
const MIGRACAO_30 = DIRECOES.map((d) => `migração ${d}, média de 30 dias (pessoas por dia)`);
const QUINTIS = ["1º quintil (menor renda)", "2º quintil", "3º quintil", "4º quintil", "5º quintil (maior renda)"];
const CONSUMO_QUINTIL = QUINTIS.map((q) => `consumo do ${q} (kg por dia)`);

/** O nome de cada série do notebook no simulador e o fator da conversão (fração em %). */
export const SERIES_DO_NOTEBOOK: Record<string, [string, number]> = {
  renda: [RENDA, 1], renda_vilas: [RENDA_VILAS, 1], renda_cidades: [RENDA_CIDADES, 1], consumo: [CONSUMO, 1], preco: [PRECO, 1],
  rural: [RURAL, 100], consumo_poupanca: [DA_POUPANCA, 1], fome: [FOME, 100], taxa_poupanca: [TAXA, 100], dinheiro: [POUPANCA, 1],
  exportado: [EXPORTADO, 100], lucro: [LUCRO, 1], renda_real: [RENDA_REAL, 1], gini_renda: [GINI, 1], transferencia: [TRANSFERENCIA, 1],
  doado: [DOADO, 1], consumo_p10: [P10, 1], migracao_vila_cidade: [MIGRACAO[0], 1], migracao_cidade_vila: [MIGRACAO[1], 1],
  migracao_vila_vila: [MIGRACAO[2], 1], migracao_cidade_cidade: [MIGRACAO[3], 1],
};

// ---------------------------------------------------------------- as regras
const VARIAVEL_DA_RENDA = { r: "a renda real do destino dividida pela renda real de onde a pessoa está" };
const VARIAVEL_DA_DISTANCIA = { d: "a distância pela estrada, de 0 (o mesmo lugar) a 1 (o par mais distante)" };

function regras(v: Valores): Regras {
  const numeros = ["donos_por_local", "frac_propria", "lam", "alfa_f", "alfa_g", "c_min", "delta", "beta", "peso_alimento", "n_sorteios", "choque",
    "x_max", "passo_oferta", "alta_sem_oferta", "prob_avaliar", "horizonte_poupanca", "dias_aquecimento", "dias_no_fundo", "dias_de_recuperacao"] as const;
  return { n: v.n_trabalhadores as number, dias_por_passo: Number(v.dias_por_passo) || 1, ...Object.fromEntries(numeros.map((nome) => [nome, v[nome] as number])) } as Regras;
}

/** A fração da capacidade de produção de alimento das vilas, `d` dias depois da enchente. */
function capacidade(d: number, r: Regras): number {
  if (d < 0) return 1.0;
  if (d < r.dias_no_fundo) return 1 - r.choque;
  if (d < r.dias_no_fundo + r.dias_de_recuperacao) return 1 - r.choque * (1 - (d - r.dias_no_fundo) / r.dias_de_recuperacao);
  return 1.0;
}

const media = (v: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return v.length ? s / v.length : 0;
};

function criar(valores: Valores, sorteio: Sorteio): Economia {
  const r = regras(valores), n = r.n, dpl = r.donos_por_local, n_alim = N_VILAS * dpl;
  const local_trab = new Uint8Array(n), dono_trab = new Int32Array(n);
  for (let i = 0; i < n; i++) local_trab[i] = sorteio.abaixo(N_LOCAIS);
  for (let i = 0; i < n; i++) dono_trab[i] = local_trab[i] * dpl + sorteio.abaixo(dpl);
  // os preços iniciais: o custo, mais o transporte desde o vendedor mais próximo
  const custo = r.lam / (1 - r.beta), preco = new Float64Array(N_LOCAIS), preco_g = new Float64Array(N_LOCAIS);
  for (let k = 0; k < N_LOCAIS; k++) {
    let da_vila = Infinity, da_cidade = Infinity;
    for (let v = 0; v < N_VILAS; v++) da_vila = Math.min(da_vila, DIST[v * N_LOCAIS + k]);
    for (let c = N_VILAS; c < N_LOCAIS; c++) da_cidade = Math.min(da_cidade, DIST[k * N_LOCAIS + c]);
    preco[k] = custo + r.lam * (k < N_VILAS ? 0.0 : da_vila);
    preco_g[k] = custo + r.lam * (k < N_VILAS ? da_cidade : 0.0);
  }
  const theta = new Float64Array(n_alim * N_LOCAIS);
  for (let h = 0; h < n_alim; h++) {
    const local = Math.floor(h / dpl);
    theta[h * N_LOCAIS + local] = 0.7;
    theta[h * N_LOCAIS + CIDADE_PROXIMA[local]] = 0.2;
  }
  const da_distancia = compilar(valores.efeito_da_distancia as string, Object.keys(VARIAVEL_DA_DISTANCIA));
  const e: Economia = {
    r, politica: valores.com_ajuda ? valores.ajuda as string : "", dia: -1, calculado_ate: -1, n_alim, local_trab, dono_trab,
    dinheiro: new Float64Array(n), despensa: new Float64Array(n).fill(r.delta * r.c_min), preco, preco_g, theta,
    demanda_ontem: null, oferta_ontem: null, fome_ontem: new Uint8Array(n), quintil: new Uint8Array(n), quintil_fixo: false, valor_beneficio: 0,
    salario: new Float64Array(n), transferencia: new Float64Array(n), doado: new Float64Array(n), consumo: new Float64Array(n),
    n_por_dono: new Int32Array(N_LOCAIS * dpl), comprado_no_mercado: new Float64Array(N_LOCAIS), migracoes: new Float64Array(30 * 4),
    efeito_renda: compilar(valores.efeito_da_renda as string, Object.keys(VARIAVEL_DA_RENDA)),
    efeito_distancia: DIST.map((d) => entre_0_e_1(da_distancia([d]), 0)), registro: {},
  };
  while (e.dia < r.dias_aquecimento - ANTES) avancar_um_dia(e, sorteio);
  return e;
}

/** Um dia na tela. O modelo só faz as contas quando o dia sai do último período calculado. */
function avancar_um_dia(e: Economia, sorteio: Sorteio): void {
  if (++e.dia > e.calculado_ate) um_periodo(e, sorteio);
}

/**
 * Um período de `dias_por_passo` dias, na ordem da função `simular` do notebook: preço, ajuda,
 * produção e salário, venda, compra, consumo, contas dos proprietários, registro e migração.
 * Com 1 dia por passo, é o dia do notebook, conta por conta. Com N dias, os fluxos (salário,
 * compra, consumo, migração) continuam por dia, iguais em todos os dias do período, e o que se
 * acumula (poupança, despensa) recebe N dias de uma vez; as taxas diárias viram taxas do período:
 * a despensa perde (1 − 1/delta)^N, a chance de pensar em mudar vira 1 − (1 − p)^N e o preço sem
 * oferta sobe (1 + alta)^N. A oferta é a exceção: anda um passo por período, e não N, porque N
 * passos de uma vez passam do ponto e o mercado oscila até o preço explodir (com 10 dias, 10^16).
 * O custo é a oferta seguir o preço N vezes mais devagar, contado em dias.
 */
function um_periodo(e: Economia, sorteio: Sorteio): void {
  const { r, local_trab, dono_trab, dinheiro, despensa, preco, theta, n_alim } = e;
  const n = r.n, dpl = r.donos_por_local, n_donos = N_LOCAIS * dpl, N = r.dias_por_passo, dia = e.calculado_ate + 1;
  e.calculado_ate += N;

  // 1. PREÇO: formado com a demanda e a oferta de ontem (no primeiro dia não há ontem)
  if (e.demanda_ontem && e.oferta_ontem) {
    for (let k = 0; k < N_LOCAIS; k++) {
      const oferta = e.oferta_ontem[k], demanda = e.demanda_ontem[k];
      preco[k] = oferta > 0 ? demanda / oferta : preco[k] * (demanda > 0 ? (1 + r.alta_sem_oferta) ** N : 1.0);
    }
  }

  // AJUDA: começa no dia da enchente e vai para quem comeu menos que o mínimo ontem
  const ligada = e.politica !== "" && dia >= r.dias_aquecimento, alvo = new Uint8Array(n);
  let n_alvo = 0;
  for (let i = 0; i < n; i++) if (ligada && e.fome_ontem[i]) { alvo[i] = 1; n_alvo++; }
  if (dia === r.dias_aquecimento) { // o valor da ajuda em dinheiro: o custo do mínimo, fixado no primeiro dia
    let soma = 0;
    for (let i = 0; i < n; i++) soma += preco[local_trab[i]];
    e.valor_beneficio = r.c_min * (soma / n);
  }
  const transferencia = e.transferencia;
  for (let i = 0; i < n; i++) transferencia[i] = alvo[i] && e.politica === "dinheiro" ? e.valor_beneficio : 0.0;

  // 2. PRODUÇÃO E SALÁRIO: a enchente reduz só o produto dos proprietários de alimento
  const cap = capacidade(dia - r.dias_aquecimento, r), x = new Float64Array(n_donos), rho = new Float64Array(n_donos), n_por_dono = e.n_por_dono;
  n_por_dono.fill(0);
  for (let i = 0; i < n; i++) n_por_dono[dono_trab[i]]++;
  for (let h = 0; h < n_donos; h++) {
    x[h] = r.x_max * (h < n_alim ? cap : 1.0);
    rho[h] = (x[h] - r.frac_propria * x[h]) / Math.max(n_por_dono[h], 1);
  }
  const salario = e.salario, renda = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    salario[i] = r.lam * rho[dono_trab[i]];
    renda[i] = salario[i] + transferencia[i];
  }

  // 3. VENDA: cada proprietário de alimento ajusta quanto manda a cada mercado
  const beta = new Float64Array(n_alim), disponivel = new Float64Array(n_alim), enviado = new Float64Array(n_alim * N_LOCAIS);
  const oferta = new Float64Array(N_LOCAIS), margem = new Float64Array(N_LOCAIS), ordem = new Uint8Array(N_LOCAIS);
  for (let h = 0; h < n_alim; h++) {
    const linha = h * N_LOCAIS, local = Math.floor(h / dpl);
    beta[h] = Math.max(r.beta, Math.min(r.c_min / x[h], 0.99)); // retém mais se o produto for mínimo
    disponivel[h] = x[h] * (1 - beta[h]);
    for (let k = 0; k < N_LOCAIS; k++) {
      const reserva = r.lam * (1 / (1 - beta[h]) + DIST[local * N_LOCAIS + k]);
      margem[k] = (preco[k] - reserva) / reserva;
      theta[linha + k] = Math.min(1, Math.max(0, theta[linha + k] + r.passo_oferta * Math.min(1, Math.max(-1, margem[k]))));
    }
    // a soma das frações não passa de 1: corta dos mercados de menor margem (no empate, a ordem do índice)
    for (let j = 0; j < N_LOCAIS; j++) { // ordenação por inserção, estável: no empate fica a ordem do índice
      let m = j;
      for (; m > 0 && margem[ordem[m - 1]] < margem[j]; m--) ordem[m] = ordem[m - 1];
      ordem[m] = j;
    }
    let acumulado = 0;
    for (const k of ordem) {
      const valor = theta[linha + k];
      acumulado += valor;
      theta[linha + k] = Math.max(valor - Math.max(acumulado - 1, 0), 0);
    }
    for (let k = 0; k < N_LOCAIS; k++) {
      enviado[linha + k] = theta[linha + k] * disponivel[h];
      oferta[k] += enviado[linha + k];
    }
  }

  // AJUDA em alimento: o que cada beneficiário recebe, em kg, e o que o programa paga aos proprietários
  const doado = e.doado, receita_programa = new Float64Array(n_alim);
  doado.fill(0);
  if (n_alvo > 0 && (e.politica === "alimento" || e.politica === "alimento_externo")) {
    let necessario = n_alvo * r.c_min;
    if (e.politica === "alimento") { // compra da parte retida, deixando 1 kg com cada proprietário
      const a_venda = new Float64Array(n_alim);
      let total = 0;
      for (let h = 0; h < n_alim; h++) total += a_venda[h] = Math.max(x[h] * beta[h] - r.c_min, 0);
      const fracao = total > 0 ? Math.min(1.0, necessario / total) : 0; // sem nada à venda, não compra (o notebook dividiria por zero)
      necessario = 0;
      for (let h = 0; h < n_alim; h++) {
        const compra = a_venda[h] * fracao;
        receita_programa[h] = compra * preco[Math.floor(h / dpl)];
        necessario += compra;
      }
    }
    for (let i = 0; i < n; i++) if (alvo[i]) doado[i] = necessario / n_alvo;
  }

  // 4. COMPRA: cada um compra no mercado de onde está; se falta alimento, todos levam a mesma fração
  const com_renda = new Float64Array(n), desejado = new Float64Array(n), demanda = new Float64Array(N_LOCAIS);
  for (let i = 0; i < n; i++) {
    const preco_local = preco[local_trab[i]];
    com_renda[i] = r.alfa_f * renda[i];
    const falta = Math.max((r.c_min - doado[i]) * preco_local - com_renda[i], 0);
    const limite = renda[i] * (1 - r.alfa_f - r.alfa_g) + dinheiro[i] / r.horizonte_poupanca; // a poupança é diluída no tempo
    desejado[i] = com_renda[i] + Math.min(falta, limite);
    demanda[local_trab[i]] += desejado[i];
  }
  const atendido = new Float64Array(N_LOCAIS), pago = new Float64Array(n), comprado_no_mercado = e.comprado_no_mercado;
  for (let k = 0; k < N_LOCAIS; k++) atendido[k] = Math.min(1, oferta[k] * preco[k] / Math.max(demanda[k], 1e-12));
  comprado_no_mercado.fill(0);
  for (let i = 0; i < n; i++) {
    const local = local_trab[i];
    pago[i] = atendido[local] * desejado[i];
    const comprado = pago[i] / preco[local];
    comprado_no_mercado[local] += comprado;
    dinheiro[i] = dinheiro[i] + N * renda[i] * (1 - r.alfa_g) - N * pago[i];
    despensa[i] = despensa[i] + N * comprado + N * doado[i];
  }

  // 5. CONSUMO: uma fração fixa da despensa por dia; em N dias, a despensa perde (1 − 1/delta)^N
  const consumo = e.consumo, fracao_comida = N === 1 ? 1 / r.delta : 1 - (1 - 1 / r.delta) ** N;
  for (let i = 0; i < n; i++) {
    const comido = N === 1 ? despensa[i] / r.delta : despensa[i] * fracao_comida; // com 1 dia, a conta do notebook, bit a bit
    consumo[i] = comido / N;
    despensa[i] = despensa[i] - comido;
  }

  // As contas dos proprietários de alimento: o que não acha comprador é exportado ao custo
  let sobra_total = 0, disponivel_total = 0, lucro_total = 0;
  for (let h = 0; h < n_alim; h++) {
    let vendido = 0, receita = 0;
    for (let k = 0; k < N_LOCAIS; k++) {
      const v = enviado[h * N_LOCAIS + k] * Math.min(1, demanda[k] / Math.max(oferta[k] * preco[k], 1e-12));
      vendido += v;
      receita += v * preco[k];
    }
    const sobra = disponivel[h] - vendido, folha = r.lam * (x[h] - r.frac_propria * x[h]) * (n_por_dono[h] > 0 ? 1 : 0);
    sobra_total += sobra;
    disponivel_total += disponivel[h];
    lucro_total += receita + r.lam * sobra - folha + receita_programa[h];
  }

  // 6. REGISTRO
  if (!e.quintil_fixo && dia >= r.dias_aquecimento - ANTES) { // o quintil de renda do dia (só nos dias mostrados); congela na véspera da enchente
    // a posição de cada um em ordem de salário (no empate, a do índice). O salário só tem um valor por
    // proprietário: basta ordenar os proprietários e distribuir os trabalhadores em grupos
    const do_dono = rho.map((v) => r.lam * v), donos = Array.from(do_dono.keys()).sort((a, b) => do_dono[a] - do_dono[b]);
    const grupo = new Int32Array(n_donos), inicio = new Int32Array(n_donos + 1);
    donos.forEach((h, j) => { grupo[h] = j > 0 && do_dono[h] === do_dono[donos[j - 1]] ? grupo[donos[j - 1]] : j; });
    for (let i = 0; i < n; i++) inicio[grupo[dono_trab[i]] + 1]++;
    for (let g = 0; g < n_donos; g++) inicio[g + 1] += inicio[g];
    for (let i = 0; i < n; i++) e.quintil[i] = Math.floor((inicio[grupo[dono_trab[i]]]++ * 5) / n);
    if (dia + N >= r.dias_aquecimento) e.quintil_fixo = true; // o período que contém a véspera
  }
  const indice_precos = new Float64Array(N_LOCAIS);
  for (let k = 0; k < N_LOCAIS; k++) indice_precos[k] = r.peso_alimento * preco[k] + (1 - r.peso_alimento) * e.preco_g[k];
  let rural = 0, renda_vilas = 0, renda_cidades = 0, preco_pago = 0, da_poupanca = 0, usam_poupanca = 0, fome = 0, renda_total = 0, pago_total = 0, renda_real = 0;
  const por_quintil = new Float64Array(5), no_quintil = new Float64Array(5);
  for (let i = 0; i < n; i++) {
    const local = local_trab[i];
    if (local < N_VILAS) { rural++; renda_vilas += salario[i]; } else renda_cidades += salario[i];
    preco_pago += preco[local];
    da_poupanca += Math.max(pago[i] - com_renda[i], 0);
    if (pago[i] > com_renda[i] + 1e-12) usam_poupanca++;
    e.fome_ontem[i] = consumo[i] < r.c_min - 1e-9 ? 1 : 0;
    fome += e.fome_ontem[i];
    renda_total += renda[i];
    pago_total += pago[i];
    renda_real += renda[i] / indice_precos[local];
    por_quintil[e.quintil[i]] += consumo[i];
    no_quintil[e.quintil[i]]++;
  }
  const em_ordem = Float64Array.from(consumo).sort(), posicao = 0.1 * (n - 1), abaixo = Math.floor(posicao);
  const p10 = em_ordem[abaixo] + (em_ordem[Math.min(abaixo + 1, n - 1)] - em_ordem[abaixo]) * (posicao - abaixo);
  e.registro = {
    [RENDA]: media(salario), [RENDA_VILAS]: rural ? renda_vilas / rural : 0, [RENDA_CIDADES]: n - rural ? renda_cidades / (n - rural) : 0,
    [CONSUMO]: media(consumo), [PRECO]: preco_pago / n, [RURAL]: (100 * rural) / n, [DA_POUPANCA]: da_poupanca / n, [FOME]: (100 * fome) / n,
    [TAXA]: renda_total > 0 ? 100 * (1 - (pago_total + r.alfa_g * renda_total) / renda_total) : 0, [POUPANCA]: media(dinheiro),
    [EXPORTADO]: disponivel_total > 0 ? (100 * sobra_total) / disponivel_total : 0, [LUCRO]: lucro_total / n_alim,
    ...Object.fromEntries(CONSUMO_QUINTIL.map((nome, q) => [nome, no_quintil[q] ? por_quintil[q] / no_quintil[q] : 0])),
    [RENDA_REAL]: renda_real / n, [GINI]: gini(renda), [TRANSFERENCIA]: media(transferencia), [DOADO]: media(doado), [P10]: p10,
    [CAPACIDADE]: 100 * cap, [USA_POUPANCA]: (100 * usam_poupanca) / n, [GINI_CONSUMO]: gini(consumo),
  };
  e.demanda_ontem = demanda;
  e.oferta_ontem = oferta;

  // 7. MIGRAÇÃO: quem reavalia decide onde estará amanhã
  const ocupacao = new Float64Array(N_LOCAIS), soma_salario = new Float64Array(N_LOCAIS), renda_local = new Float64Array(N_LOCAIS);
  for (let i = 0; i < n; i++) { ocupacao[local_trab[i]]++; soma_salario[local_trab[i]] += salario[i]; }
  for (let k = 0; k < N_LOCAIS; k++) { // local vazio: renda desconhecida, não atrai ninguém
    renda_local[k] = (ocupacao[k] > 0 ? soma_salario[k] / Math.max(ocupacao[k], 1) : 1e-9) / indice_precos[k];
  }
  const G = new Float64Array(N_LOCAIS * N_LOCAIS);
  for (let o = 0; o < N_LOCAIS; o++) {
    for (let d = 0; d < N_LOCAIS; d++) {
      if (o !== d) G[o * N_LOCAIS + d] = entre_0_e_1(e.efeito_renda([renda_local[d] / renda_local[o]]), 0) * e.efeito_distancia[o * N_LOCAIS + d];
    }
  }
  const novo_local = local_trab.slice(), acumulada = new Float64Array(N_LOCAIS);
  const prob_avaliar = N === 1 ? r.prob_avaliar : 1 - (1 - r.prob_avaliar) ** N; // pensar em mudar ao menos uma vez em N dias
  for (let origem = 0; origem < N_LOCAIS; origem++) {
    // quatro blocos de sorteio, nesta ordem: quem reavalia, os sorteios do destino, o desempate e quem migra
    const quem: number[] = [];
    for (let i = 0; i < n; i++) if (local_trab[i] === origem && sorteio.aleatorio() < prob_avaliar) quem.push(i);
    if (quem.length === 0) continue;
    const soma = soma_de_12(G.subarray(origem * N_LOCAIS, (origem + 1) * N_LOCAIS));
    let acumulado = 0;
    for (let k = 0; k < N_LOCAIS; k++) acumulada[k] = acumulado += G[origem * N_LOCAIS + k] / soma;
    for (let k = 0; k < N_LOCAIS; k++) acumulada[k] /= acumulado;
    const votos = new Float64Array(quem.length * N_LOCAIS);
    for (let j = 0; j < quem.length; j++) {
      for (let s = 0; s < r.n_sorteios; s++) {
        const u = sorteio.aleatorio();
        let k = 0;
        while (k < N_LOCAIS - 1 && acumulada[k] <= u) k++;
        votos[j * N_LOCAIS + k]++;
      }
    }
    const candidato = quem.map((_, j) => { // o destino mais sorteado; um termo aleatório desempata
      let melhor = 0, maior = -Infinity;
      for (let k = 0; k < N_LOCAIS; k++) {
        const valor = votos[j * N_LOCAIS + k] + sorteio.aleatorio() * 0.01;
        if (valor > maior) { maior = valor; melhor = k; }
      }
      return melhor;
    });
    quem.forEach((i, j) => { if (sorteio.aleatorio() < G[origem * N_LOCAIS + candidato[j]]) novo_local[i] = candidato[j]; });
  }
  // quem chega vai para o proprietário que pagou mais hoje no destino (no empate, o primeiro)
  const melhor_dono = Array.from({ length: N_LOCAIS }, (_, k) => {
    let melhor = k * dpl;
    for (let h = k * dpl + 1; h < (k + 1) * dpl; h++) if (rho[h] > rho[melhor]) melhor = h;
    return melhor;
  });
  // a migração dos últimos 30 dias: um lugar por período (30 com 1 dia por passo, 3 com 10), com o total do período
  const lugares = 30 / N, lugar = Math.floor(dia / N) % lugares, hoje = e.migracoes.subarray(lugar * 4, lugar * 4 + 4);
  hoje.fill(0);
  for (let i = 0; i < n; i++) {
    if (novo_local[i] === local_trab[i]) continue;
    const de_vila = local_trab[i] < N_VILAS, para_vila = novo_local[i] < N_VILAS;
    hoje[de_vila ? (para_vila ? 2 : 0) : (para_vila ? 1 : 3)]++;
    n_por_dono[dono_trab[i]]--;
    dono_trab[i] = melhor_dono[novo_local[i]];
    n_por_dono[dono_trab[i]]++;
    local_trab[i] = novo_local[i];
  }
  const dias_vistos = Math.min(dia + N, 30), lugares_vistos = Math.min(Math.floor(dia / N) + 1, lugares);
  MIGRACAO.forEach((nome, d) => {
    e.registro[nome] = hoje[d] / N;
    let soma = 0;
    for (let t = 0; t < lugares_vistos; t++) soma += e.migracoes[t * 4 + d];
    e.registro[MIGRACAO_30[d]] = soma / dias_vistos;
  });
}

/**
 * A soma de 12 números na ordem em que o numpy soma (oito parciais em pares, depois os outros
 * quatro): a acumulada do sorteio do destino sai igual à do notebook até o último bit.
 */
function soma_de_12(v: Float64Array): number {
  let soma = ((v[0] + v[1]) + (v[2] + v[3])) + ((v[4] + v[5]) + (v[6] + v[7]));
  for (let k = 8; k < 12; k++) soma += v[k];
  return soma;
}

/** O índice de Gini: 0 quando todos têm o mesmo, perto de 1 quando um só tem tudo. */
function gini(valores: Float64Array): number {
  const v = Float64Array.from(valores).sort(), n = v.length;
  let ponderada = 0, soma = 0;
  for (let j = 0; j < n; j++) {
    ponderada += (2 * (j + 1) - n - 1) * v[j];
    soma += v[j];
  }
  return soma > 0 ? ponderada / (n * soma) : 0;
}

// ---------------------------------------------------------------- o desenho
// Os centros dos locais, como no desenho da rede do notebook: cada cidade e as suas três vilas em volta
const POS_CIDADE: Record<number, [number, number]> = { 9: [-1.0, 0.6], 10: [1.0, 0.6], 11: [0.0, -0.9] };
const DESLOC: Record<number, [number, number][]> = {
  9: [[-0.9, 0.5], [-0.9, -0.3], [-0.1, 0.9]], 10: [[0.1, 0.9], [0.9, 0.5], [0.9, -0.3]], 11: [[-0.9, -0.5], [0.9, -0.5], [0.0, -0.9]],
};
const CENTRO: [number, number][] = [];
for (const c of [9, 10, 11]) {
  CENTRO[c] = POS_CIDADE[c];
  Array.from({ length: N_VILAS }, (_, v) => v).filter((v) => CIDADE_PROXIMA[v] === c)
    .forEach((v, j) => { CENTRO[v] = [POS_CIDADE[c][0] + DESLOC[c][j][0], POS_CIDADE[c][1] + DESLOC[c][j][1]]; });
}
const ESTRADAS: Traco[] = [...Array.from({ length: N_VILAS }, (_, v) => [v, CIDADE_PROXIMA[v]]), [9, 10], [10, 11], [9, 11]]
  .map(([a, b]) => ({ x0: CENTRO[a][0], y0: CENTRO[a][1], x1: CENTRO[b][0], y1: CENTRO[b][1] }));

const COME = 0x1f6fb2, ABAIXO = 0xb23a48, COM_AJUDA = 0xa87900; // a situação do trabalhador
const VILA = 0x14966a, CIDADE = 0x7b3fbf, ALFA_VILA = 0.18, ALFA_CIDADE = 0.16; // os discos dos locais

/**
 * O mapa: cada local é um disco de área proporcional à população, e cada trabalhador é um ponto
 * no disco de onde mora. O ponto do trabalhador i fica sempre no mesmo lugar do disco (uma
 * espiral pelo índice): só quem migra se move.
 */
function retrato(e: Economia): Retrato {
  const n = e.r.n, populacao = new Float64Array(N_LOCAIS), x = new Float32Array(n), y = new Float32Array(n), cor = new Uint32Array(n);
  for (let i = 0; i < n; i++) populacao[e.local_trab[i]]++;
  const raio = Array.from(populacao, (p) => 0.5 * Math.sqrt(p / n));
  for (let i = 0; i < n; i++) {
    const k = e.local_trab[i], distancia = raio[k] * Math.sqrt((i + 0.5) / n), angulo = i * 2.39996;
    x[i] = CENTRO[k][0] + distancia * Math.cos(angulo);
    y[i] = CENTRO[k][1] + distancia * Math.sin(angulo);
    const ajudado = e.transferencia[i] > 0 || e.doado[i] > 0;
    cor[i] = !e.fome_ontem[i] ? COME : ajudado ? COM_AJUDA : ABAIXO;
  }
  const discos: Disco[] = CENTRO.map(([cx, cy], k) => ({
    x: cx, y: cy, raio: raio[k], cor: k < N_VILAS ? VILA : CIDADE, alfa: k < N_VILAS ? ALFA_VILA : ALFA_CIDADE, rotulo: NOMES[k],
  }));
  const coluna = (v: ArrayLike<number>) => Float32Array.from(v);
  return {
    mundo: [-2.3, -2.35, 2.3, 1.9], forma: "circulo", tamanho: 0.9 * Math.sqrt((Math.PI * 0.25) / n), x, y, cor, discos, tracos: ESTRADAS,
    atributos: [
      { nome: "local", valores: coluna(e.local_trab), nomes: NOMES },
      { nome: "proprietário", valores: coluna(e.dono_trab) },
      { nome: "colegas no mesmo proprietário", valores: Float32Array.from(e.dono_trab, (h) => e.n_por_dono[h] - 1) },
      { nome: "salário hoje (moeda)", valores: coluna(e.salario) },
      { nome: "ajuda em dinheiro hoje (moeda)", valores: coluna(e.transferencia) },
      { nome: "alimento recebido hoje (kg)", valores: coluna(e.doado) },
      { nome: "consumo hoje (kg)", valores: coluna(e.consumo) },
      { nome: "despensa (kg)", valores: coluna(e.despensa) },
      { nome: "poupança (moeda)", valores: coluna(e.dinheiro) },
      { nome: "quintil de renda", valores: coluna(e.quintil), nomes: QUINTIS },
      { nome: "comeu menos que o mínimo hoje", valores: coluna(e.fome_ontem), nomes: ["não", "sim"] },
    ],
  };
}

// ---------------------------------------------------------------- os controles
const parametros: Record<string, Parametro> = {
  choque: { tipo: "numero", grupo: "Enchente", rotulo: "queda da produção de alimento", min: 0, max: 1, passo: 0.05, inicial: 0.7,
            ajuda: "A fração da produção de alimento das vilas que a enchente derruba. No artigo, 70 %." },
  dias_no_fundo: { tipo: "numero", grupo: "Enchente", rotulo: "dias com a produção no fundo", min: 0, max: 1440, passo: 30, inicial: 360,
                   ajuda: "Por quantos dias, depois da enchente, a produção fica no nível mais baixo. No notebook, um ano." },
  dias_de_recuperacao: { tipo: "numero", grupo: "Enchente", rotulo: "dias de recuperação", min: 0, max: 1440, passo: 30, inicial: 360,
                         ajuda: "Em quantos dias a produção volta ao normal, em linha reta, depois do fundo. No notebook, um ano. Com 0, volta de uma vez." },
  com_ajuda: { tipo: "chave", grupo: "Ajuda", rotulo: "com ajuda", inicial: false,
               ajuda: "Liga a ajuda. Cada painel fixa este controle: o da esquerda sem ajuda, o da direita com ajuda." },
  ajuda: {
    tipo: "escolha", grupo: "Ajuda", rotulo: "tipo de ajuda", inicial: "alimento_externo",
    opcoes: { dinheiro: "dinheiro", alimento: "alimento comprado na região", alimento_externo: "alimento trazido de fora" },
    ajuda: "A ajuda do painel da direita. Começa no dia da enchente e vai a quem comeu menos que o mínimo na véspera. "
      + "Dinheiro: um valor fixo, o custo de 1 kg no dia da enchente. Alimento comprado na região: o programa compra do que os proprietários guardam "
      + "e reparte, até 1 kg por pessoa. Alimento de fora: 1 kg por pessoa, vindo de fora da região.",
  },
  n_trabalhadores: { tipo: "numero", grupo: "Trabalhadores", rotulo: "trabalhadores", min: 100, max: 5000, passo: 100, inicial: 1000,
                     ajuda: "Quantas pessoas sem terra vivem na região. Começam espalhadas ao acaso pelos 12 locais." },
  alfa_f: { tipo: "numero", grupo: "Trabalhadores", rotulo: "parte da renda gasta com alimento", min: 0, max: 0.95, passo: 0.05, inicial: 0.9,
            ajuda: "A fração do salário que o trabalhador quer gastar com alimento (no artigo, 0,9)." },
  alfa_g: { tipo: "numero", grupo: "Trabalhadores", rotulo: "parte da renda gasta com o outro bem", min: 0, max: 0.05, passo: 0.01, inicial: 0.05,
            ajuda: "A fração do salário gasta com roupas e serviços, que vêm das cidades (no artigo, 0,05). O resto do salário vira poupança." },
  c_min: { tipo: "numero", grupo: "Trabalhadores", rotulo: "consumo mínimo (kg por dia)", min: 0.5, max: 2, passo: 0.1, inicial: 1,
           ajuda: "O mínimo que cada um quer comer por dia. Quem não alcança o mínimo com o salário usa a poupança." },
  delta: { tipo: "numero", grupo: "Trabalhadores", rotulo: "dias de estoque na despensa", min: 1, max: 30, passo: 1, inicial: 10,
           ajuda: "A cada dia, o trabalhador come esta fração da despensa: com 10, come um décimo do que tem. Quanto maior, mais devagar a fome chega." },
  horizonte_poupanca: { tipo: "numero", grupo: "Trabalhadores", rotulo: "dias para gastar a poupança", min: 30, max: 720, passo: 30, inicial: 360,
                        ajuda: "Por dia, o trabalhador usa no máximo esta fração da poupança (1/360, no notebook). Quanto menor, mais depressa a poupança acaba e mais o preço sobe." },
  donos_por_local: { tipo: "numero", grupo: "Proprietários", rotulo: "proprietários por local", min: 1, max: 10, passo: 1, inicial: 5,
                     ajuda: "Quantos proprietários há em cada um dos 12 locais. Nas vilas eles produzem alimento; nas cidades, o outro bem." },
  x_max: { tipo: "numero", grupo: "Proprietários", rotulo: "produção diária de cada proprietário (kg)", min: 10, max: 100, passo: 5, inicial: 45,
           ajuda: "O máximo que cada proprietário produz por dia, fora da enchente. O artigo dá 8 kg; o notebook usa 45 kg, para o consumo antes da enchente ficar perto de 1,5 kg." },
  frac_propria: { tipo: "numero", grupo: "Proprietários", rotulo: "parte feita pelo próprio proprietário", min: 0, max: 0.5, passo: 0.05, inicial: 0.2,
                  ajuda: "A fração da produção que o proprietário faz sozinho. O resto é repartido em partes iguais entre os trabalhadores dele: mais gente, menos salário para cada um." },
  lam: { tipo: "numero", grupo: "Proprietários", rotulo: "salário por kg produzido", min: 0.5, max: 2, passo: 0.1, inicial: 1,
         ajuda: "Quanto o trabalhador recebe por kg que produz (no artigo, 1)." },
  beta: { tipo: "numero", grupo: "Proprietários", rotulo: "parte da produção que o proprietário guarda", min: 0, max: 0.5, passo: 0.05, inicial: 0.2,
          ajuda: "A fração da produção que não vai ao mercado (no artigo, 0,2). Quanto mais ele guarda, mais alto o menor preço que aceita." },
  passo_oferta: { tipo: "numero", grupo: "Mercado", rotulo: "velocidade do ajuste da oferta", min: 0.005, max: 0.1, passo: 0.005, inicial: 0.02,
                  ajuda: "Quanto, por dia, cada proprietário muda o que manda a um mercado, conforme o lucro ali. Quanto maior, mais depressa a oferta segue o preço." },
  alta_sem_oferta: { tipo: "numero", grupo: "Mercado", rotulo: "alta diária do preço sem oferta", min: 0, max: 0.5, passo: 0.01, inicial: 0.1,
                     ajuda: "Num mercado onde ninguém vendeu ontem, o preço sobe esta fração por dia até atrair um vendedor." },
  peso_alimento: { tipo: "numero", grupo: "Mercado", rotulo: "peso do alimento no custo de vida", min: 0, max: 1, passo: 0.05, inicial: 0.5,
                   ajuda: "O peso do preço do alimento no custo de vida de cada local. A renda real, que decide a migração, é o salário dividido por esse custo." },
  prob_avaliar: { tipo: "numero", grupo: "Migração", rotulo: "chance diária de pensar em mudar", min: 0.01, max: 1, passo: 0.01, inicial: 0.05,
                  ajuda: "A fração dos trabalhadores que, a cada dia, compara o lugar onde está com os outros. Os demais ficam onde estão." },
  n_sorteios: { tipo: "numero", grupo: "Migração", rotulo: "sorteios para escolher o destino", min: 1, max: 10, passo: 1, inicial: 5,
                ajuda: "Quem pensa em mudar sorteia destinos este número de vezes, com chance proporcional à atração de cada um, e fica com o mais sorteado. Mais sorteios, escolha mais nítida." },
  efeito_da_renda: {
    tipo: "formula", grupo: "Migração", rotulo: "efeito da renda na migração", variaveis: VARIAVEL_DA_RENDA, inicial: "1 / (1 + 1500 * exp(-3.6 * r))",
    ajuda: "A chance de mudar conforme a renda real do destino, dividida pela de onde a pessoa está. Multiplica o efeito da distância.",
    prontas: [
      { rotulo: "a do artigo (eq. 21)", formula: "1 / (1 + 1500 * exp(-3.6 * r))" },
      { rotulo: "mais sensível: muda com ganho menor", formula: "1 / (1 + 150 * exp(-3.6 * r))" },
    ],
  },
  efeito_da_distancia: {
    tipo: "formula", grupo: "Migração", rotulo: "efeito da distância na migração", variaveis: VARIAVEL_DA_DISTANCIA, inicial: "1 - 1 / (1.05 + 30 * exp(-8.5 * d))",
    ajuda: "A chance de mudar conforme a distância até o destino. Multiplica o efeito da renda.",
    prontas: [
      { rotulo: "a do artigo (eq. 23)", formula: "1 - 1 / (1.05 + 30 * exp(-8.5 * d))" },
      { rotulo: "a distância não pesa", formula: "1" },
      { rotulo: "cai em reta com a distância", formula: "1 - d" },
    ],
  },
  dias_aquecimento: { tipo: "numero", grupo: "Antes da enchente", rotulo: "dias simulados antes da enchente", min: 360, max: 1440, passo: 30, inicial: 720,
                      ajuda: "Os dias simulados antes da enchente, para o modelo esquecer o começo sorteado. A tela mostra só os últimos 180." },
  dias_por_passo: {
    tipo: "escolha", grupo: "Passo do modelo", rotulo: "dias por passo do modelo", inicial: "1",
    opcoes: { 1: "1 dia (o do artigo)", 2: "2 dias", 3: "3 dias", 5: "5 dias", 6: "6 dias", 10: "10 dias", 15: "15 dias", 30: "30 dias" },
    ajuda: "De quantos em quantos dias o modelo faz as contas. Com 1, é o modelo do artigo, dia a dia. Com mais dias, ele calcula menos vezes e roda mais rápido "
      + "(com 5, umas 5 vezes; com 10, umas 8), mas os resultados mudam: as taxas diárias (consumo da despensa, chance de pensar em mudar, alta do preço) "
      + "viram taxas do período inteiro, a oferta segue o preço mais devagar, e os gráficos andam em degraus, um por período. Com os valores iniciais, "
      + "o erro contra o artigo vai de 0,80 (1 dia) a 0,94 (5 dias) e 1,09 (10 dias). Bom para uma calibração rápida; confira o resultado com 1 dia. "
      + "As opções dividem 30 e os 180 dias antes da enchente, para a enchente cair sempre no começo de um período.",
  },
};

const linhas = (titulo: string, series: string[], eixo: string, ajuda: string, extra: Partial<Grafico> = {}): Grafico =>
  ({ titulo, tipo: "linhas", series, eixo, ajuda, ...extra });

// ---------------------------------------------------------------- as curvas do artigo
// economia_artigo.json (gerado por economia_artigo.py) tem as curvas das Figs. 11 a 20 já nas
// unidades do simulador. Cada gráfico diz qual curva acompanha qual série, e em que painel: as
// sem política vão no painel "Sem ajuda"; as com dinheiro ou alimento, no "Com ajuda", conforme o
// controle `ajuda`. O "alimento_externo" do notebook é comparado à curva de alimento do artigo.
const SEM = { com_ajuda: false }, DINHEIRO = { com_ajuda: true, ajuda: "dinheiro" }, ALIMENTO = { com_ajuda: true, ajuda: ["alimento", "alimento_externo"] };
type Curva = { rotulo: string; pontos: number[][]; dolares: boolean; vezes_parametro?: string };
const CURVAS = ARTIGO as Record<string, Curva>;

/** A curva `chave` ("11b/media") do artigo acompanhando `serie`, nos painéis em que `quando` vale. */
function ref(chave: string, serie: string, quando?: Record<string, unknown>): Referencia {
  const c = CURVAS[chave];
  if (!c) throw new Error(`economia_artigo.json não tem a curva ${chave}`);
  const { rotulo, pontos, dolares, vezes_parametro } = c; // o JSON traz também o passo e a véspera da Fig. 20, que a tela não usa mais
  return { rotulo, pontos: pontos as [number, number][], dolares, ...(vezes_parametro ? { vezes_parametro } : {}), serie, ...(quando ? { quando } : {}) };
}
/** As três curvas de uma figura de política (16 a 19), uma por painel. */
const politicas = (fig: string, serie: string) => [ref(`${fig}/sem_politica`, serie, SEM), ref(`${fig}/dinheiro`, serie, DINHEIRO), ref(`${fig}/alimento`, serie, ALIMENTO)];

/** O modelo de Naqvi e Rehm (2014), com dois painéis: sem ajuda e com a ajuda escolhida. */
export const economia: Modelo<Economia> = {
  nome: "Enchente numa economia agrária (Naqvi e Rehm, 2014)",
  parametros,
  paineis: [{ nome: "Sem ajuda", fixa: { com_ajuda: false } }, { nome: "Com ajuda", fixa: { com_ajuda: true } }],
  passos: ANTES + DEPOIS,
  passos_por_segundo: 30,
  passos_por_marca: 180,
  rotulo_do_passo: (t) => `dia ${t - ANTES}`,
  legenda: [
    { rotulo: "come o mínimo", cor: COME },
    { rotulo: "abaixo do mínimo", cor: ABAIXO },
    { rotulo: "abaixo do mínimo, recebe ajuda", cor: COM_AJUDA },
    { rotulo: "vila", cor: VILA, alfa: ALFA_VILA * 2 },
    { rotulo: "cidade", cor: CIDADE, alfa: ALFA_CIDADE * 2 },
  ],
  graficos: [
    linhas("Capacidade de produção de alimento", [CAPACIDADE], "capacidade (%)",
      "A produção de alimento das vilas, em % do normal. Cai no dia da enchente (dia 0), fica no fundo e se recupera em linha reta.", { so_no_ultimo_painel: true }),
    linhas("Renda nas vilas e nas cidades", [RENDA_VILAS, RENDA_CIDADES], "renda (moeda por dia)",
      "O salário médio de quem mora nas vilas e nas cidades. Nas vilas ele cai junto com a produção; nas cidades cai depois, quando chegam os migrantes.",
      { rotulos: ["vilas", "cidades"], referencias: [ref("11a/vilas", RENDA_VILAS, SEM), ref("11a/cidades", RENDA_CIDADES, SEM)] }),
    linhas("Consumo médio de alimento", [CONSUMO], "consumo (kg por dia)",
      "Quanto cada trabalhador come por dia, em média. Cai mais devagar que a renda, porque a despensa adia a fome.",
      { referencias: [ref("11b/media", CONSUMO, SEM), ref("16/dinheiro", CONSUMO, DINHEIRO), ref("16/alimento", CONSUMO, ALIMENTO)] }),
    linhas("Preço do alimento", [PRECO], "preço (moeda por kg)",
      "O preço médio que os trabalhadores pagam, pesado por onde eles estão. Sobe quando há menos alimento para o mesmo dinheiro.",
      { referencias: [ref("11c/media", PRECO, SEM), ref("17b/dinheiro", PRECO, DINHEIRO), ref("17b/alimento", PRECO, ALIMENTO)] }),
    linhas("População nas vilas", [RURAL], "nas vilas (%)", "A parte dos trabalhadores que mora nas vilas. O campo se esvazia depois da enchente e se repovoa na recuperação.",
      { referencias: [ref("11d/media", RURAL, SEM)] }),
    linhas("Abaixo do consumo mínimo", [FOME], "trabalhadores (%)", "A parte dos trabalhadores que comeu menos que o mínimo no dia.",
      { referencias: [ref("11f/media", FOME, SEM)] }),
    { titulo: "Efeito da ajuda: abaixo do mínimo a menos", tipo: "efeito", series: [FOME], eixo: "sem ajuda − com ajuda (pontos de %)",
      ajuda: "A parte abaixo do mínimo sem ajuda menos a mesma parte com ajuda: quanto a ajuda reduz a fome, dia a dia." },
    linhas("Poupança média", [POUPANCA], "poupança (moeda)", "O dinheiro guardado, em média. Antes da enchente cresce; depois, os trabalhadores a gastam com alimento.",
      { referencias: [ref("11h/media", POUPANCA, SEM), ref("18b/dinheiro", POUPANCA, DINHEIRO), ref("18b/alimento", POUPANCA, ALIMENTO)] }),
    linhas("Gasto pago com a poupança", [DA_POUPANCA], "gasto (moeda por dia)",
      "Quanto, por dia, sai da poupança para comprar alimento. Salta na enchente e cai conforme a poupança acaba."),
    linhas("Pagam com a poupança", [USA_POUPANCA], "trabalhadores (%)",
      "A parte dos trabalhadores que, no dia, gastou com alimento mais do que a fração da renda reservada a ele, tirando o resto da poupança.",
      { referencias: [ref("11e/media", USA_POUPANCA, SEM)] }),
    linhas("Renda poupada", [TAXA], "renda poupada (%)", "A parte da renda do dia que não foi gasta. Fica negativa quando os trabalhadores gastam mais do que ganham.",
      { referencias: [ref("11g/media", TAXA, SEM), ref("18a/dinheiro", TAXA, DINHEIRO), ref("18a/alimento", TAXA, ALIMENTO)] }),
    linhas("Migração por direção", MIGRACAO_30, "pessoas por dia",
      "Quantos trabalhadores mudam de lugar por dia, em cada direção, na média dos 30 dias anteriores. "
      + "A Fig. 13 do artigo dá a migração em % dos trabalhadores sem dizer a janela; aqui ela é lida como a de um mês (30 dias), a escolha do curso SHELscape.",
      { rotulos: DIRECOES, referencias: ["vila_cidade", "cidade_vila", "vila_vila", "cidade_cidade"].map((d, k) => ref(`13/${d}`, MIGRACAO_30[k], SEM)) }),
    linhas("Alimento exportado", [EXPORTADO], "exportado (% do disponível)",
      "A parte do alimento à venda que não acha comprador na região e é vendida para fora, ao preço de custo."),
    linhas("Lucro do proprietário rural", [LUCRO], "lucro (moeda por dia)",
      "O lucro médio de um proprietário de alimento: o que vende, mais o que exporta, menos os salários. Com o preço alto, ele pode ganhar com a enchente."),
    linhas("Consumo por quintil de renda", CONSUMO_QUINTIL, "consumo (kg por dia)",
      "Os trabalhadores separados em cinco grupos iguais pelo salário da véspera da enchente, do mais pobre ao mais rico. Antes da véspera, pelo salário do dia.",
      { rotulos: QUINTIS, cores: [0x84b9f3, 0x519ced, 0x257de0, 0x1b64be, 0x0f4a96], so_no_ultimo_painel: true,
        referencias: CONSUMO_QUINTIL.map((serie, q) => ref(`12b/q${q + 1}`, serie)) }),
    linhas("Renda real", [RENDA_REAL], "renda / custo de vida",
      "A renda do dia, com a ajuda em dinheiro, dividida pelo custo de vida de onde a pessoa está. O artigo (Fig. 17a) dá a renda real em dólares: só a escala ajustada à véspera compara as duas.",
      { referencias: politicas("17a", RENDA_REAL) }),
    linhas("Desigualdade", [GINI, GINI_CONSUMO], "Gini (0 a 1)",
      "O índice de Gini da renda do dia (com a ajuda em dinheiro) e do consumo: 0 se todos têm o mesmo, perto de 1 se um só tem tudo.",
      { rotulos: ["renda", "consumo"], referencias: [...politicas("19b", GINI), ...politicas("19a", GINI_CONSUMO)] }),
    linhas("Ajuda recebida", [TRANSFERENCIA, DOADO], "por trabalhador por dia", "A ajuda média por trabalhador: em dinheiro (moeda) e em alimento (kg).",
      { rotulos: ["dinheiro (moeda)", "alimento (kg)"] }),
  ],
  monitores: [CONSUMO, PRECO, RURAL, FOME, POUPANCA],
  criar,
  passo: (e, _valores, sorteio) => avancar_um_dia(e, sorteio),
  retrato,
  series: (e) => e.registro,
};
