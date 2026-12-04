/**
 * A vila ao longo de trinta anos: a cada ano a memória da última cheia se apaga um pouco, as
 * cheias a reavivam e confirmam o alerta, e os alarmes falsos gastam a confiança. Um passo é um
 * ano. É o porte de `decadas` de curso_agentes_e_alertas/ferramentas/numeros_fichas.py;
 * testes/vila_anos.test.ts confere os dois.
 *
 * O que este modelo tem a mais que o notebook:
 * - a cheia de teste: em todo ano, a noite é simulada como se a cheia viesse, com a memória e a
 *   confiança daquele ano, sem alterar nada. É o que permite medir o efeito do alerta ano a ano;
 * - as regras de queda da confiança e de apagamento da memória são fórmulas editáveis;
 * - alarmes falsos sorteados pela semente;
 * - as faixas da confiança e da memória iniciais (vêm dos controles da noite).
 * Com os valores iniciais, a memória, a confiança e as cheias são as do notebook.
 */
import type { Modelo, Parametro, Retrato, Valores } from "../nucleo/contrato.ts";
import { compilar, entre_0_e_1 } from "../nucleo/formula.ts";
import type { Sorteio } from "../nucleo/sorteio.ts";
import { AZUL, LEGENDA_DA_NOITE, PAINEIS_A_E_B, PARAMETROS_DA_NOITE, ate_o_fim, balanco, criar as criar_vila, nova_noite, retrato as retrato_da_noite } from "./vila.ts";
import type { Vila } from "./vila.ts";

const ANOS = 30; // os anos 0 a 29
const POUCA = 0xe6e6e6, MUITA = 0xa87900; // a cor da casa num ano sem cheia: da confiança 0 à confiança 1

export interface Anos {
  /** A vila, com a percepção (a memória) e a confiança deste ano. */
  vila: Vila;
  percepcao_inicial: Float64Array;
  confianca_inicial: Float64Array;
  ano: number;
  /** Os alarmes falsos já dados. */
  alarmes: number;
  /** Os anos desde a última cheia (desde o começo, se ainda não houve). */
  sem_cheia: number;
  cheias: Uint8Array;
  falsos: Uint8Array;
  /** A noite deste ano, se a cheia viesse: é a cheia de verdade nos anos de cheia. */
  teste: Vila;
  /** As famílias da área inundável que se prepararam no alarme falso deste ano. */
  a_toa: number;
  acumuladas: number;
  depois_do_alarme: (valores: number[]) => number;
  confianca_anual: (valores: number[]) => number;
  memoria_anual: (valores: number[]) => number;
}

const VARIAVEIS_DA_CONFIANCA = {
  c: "a confiança da família agora", c0: "a confiança inicial da família", n: "os alarmes falsos já dados",
  q: "o tamanho da queda (o controle acima)", t: "o ano",
};
const VARIAVEIS_DA_MEMORIA = {
  p: "a memória da família agora", p0: "a memória inicial da família", t: "os anos desde a última cheia",
  meia_vida: "o controle acima",
};

/** Simula a noite deste ano como se a cheia viesse e, se o ano tem alarme falso, a noite do alarme. */
function medir(e: Anos): void {
  e.teste = ate_o_fim(nova_noite(e.vila));
  if (e.cheias[e.ano]) e.acumuladas += balanco(e.teste).atingidas;
  e.a_toa = 0;
  if (e.falsos[e.ano]) {
    const alarme = ate_o_fim(nova_noite(e.vila, { cheia: false }));
    for (let i = 0; i < alarme.estado.length; i++) if (alarme.decidiu[i] > 0 && alarme.distancia[i] <= alarme.regras.alcance) e.a_toa++;
  }
}

function criar(valores: Valores, sorteio: Sorteio): Anos {
  const vila = criar_vila({ ...valores, cheia: true }, sorteio);
  const cheias = new Uint8Array(ANOS), falsos = new Uint8Array(ANOS);
  for (const ano of valores.cheias as number[]) if (ano < ANOS) cheias[ano] = 1;
  for (const ano of valores.alarmes_falsos as number[]) if (ano < ANOS) falsos[ano] = 1;
  // os alarmes sorteados caem em anos livres; saem depois da vila, para a semente dar a mesma vila da noite
  const livres = Array.from({ length: ANOS }, (_, ano) => ano).filter((ano) => !cheias[ano] && !falsos[ano]);
  for (let k = Math.min(valores.alarmes_sorteados as number, livres.length); k > 0; k--) {
    falsos[livres.splice(sorteio.abaixo(livres.length), 1)[0]] = 1;
  }
  const e: Anos = {
    vila, percepcao_inicial: vila.percepcao.slice(), confianca_inicial: vila.confianca.slice(), ano: 0, alarmes: 0, sem_cheia: 0,
    cheias, falsos, teste: vila, a_toa: 0, acumuladas: 0,
    depois_do_alarme: compilar(valores.queda as string, Object.keys(VARIAVEIS_DA_CONFIANCA)),
    confianca_anual: compilar(valores.confianca_anual as string, Object.keys(VARIAVEIS_DA_CONFIANCA)),
    memoria_anual: compilar(valores.memoria_anual as string, Object.keys(VARIAVEIS_DA_MEMORIA)),
  };
  medir(e);
  return e;
}

/**
 * Passa um ano, na ordem do notebook: a cheia (se houver) leva a memória a 1 e aproxima a
 * confiança de 1; o alarme falso (se houver) gasta a confiança; por fim o ano que passa mexe na
 * confiança e apaga a memória. Os resultados das fórmulas ficam entre 0 e 1.
 */
function passo(e: Anos, valores: Valores): void {
  const { percepcao, confianca } = e.vila, n = percepcao.length, ano = e.ano;
  const q = valores.q as number, ganho = valores.ganho as number, meia_vida = valores.meia_vida as number;
  if (e.cheias[ano]) {
    percepcao.fill(1);
    for (let i = 0; i < n; i++) confianca[i] += ganho * (1 - confianca[i]);
    e.sem_cheia = 0;
  }
  if (e.falsos[ano]) {
    e.alarmes++;
    for (let i = 0; i < n; i++) confianca[i] = entre_0_e_1(e.depois_do_alarme([confianca[i], e.confianca_inicial[i], e.alarmes, q, ano]), confianca[i]);
  }
  e.sem_cheia++;
  for (let i = 0; i < n; i++) {
    confianca[i] = entre_0_e_1(e.confianca_anual([confianca[i], e.confianca_inicial[i], e.alarmes, q, ano + 1]), confianca[i]);
    percepcao[i] = entre_0_e_1(e.memoria_anual([percepcao[i], e.percepcao_inicial[i], e.sem_cheia, meia_vida]), percepcao[i]);
  }
  e.ano++;
  medir(e);
}

const media = (v: Float64Array) => v.reduce((s, x) => s + x, 0) / v.length;

function misturar(a: number, b: number, f: number): number {
  const canal = (desloca: number) => Math.round(((a >> desloca) & 255) + (((b >> desloca) & 255) - ((a >> desloca) & 255)) * f) << desloca;
  return canal(16) | canal(8) | canal(0);
}

/** Num ano de cheia, o fim da noite. Nos outros, a vila em paz, com cada casa na cor da sua confiança. */
function retrato(e: Anos): Retrato {
  const r = retrato_da_noite(e.teste);
  r.atributos!.push({ nome: "confiança inicial (0 a 1)", valores: Float32Array.from(e.confianca_inicial) });
  if (e.cheias[e.ano]) return r;
  r.atributos = r.atributos!.slice(4); // sem cheia, a situação e a decisão da noite de teste não aconteceram
  for (let i = 0; i < r.cor.length; i++) r.cor[i] = misturar(POUCA, MUITA, e.vila.confianca[i]);
  r.marca!.fill(0);
  r.fundo![1].y1 = 0; // sem água fora do rio
  return r;
}

const SE_VIESSE = "atingidas se a cheia viesse neste ano (famílias)";
const CONFIANCA = "confiança média (0 a 1)", MEMORIA = "memória média da cheia (0 a 1)";
const A_TOA = "prepararam-se à toa no alarme falso (famílias)";

function series(e: Anos): Record<string, number> {
  const b = balanco(e.teste);
  return {
    [CONFIANCA]: media(e.vila.confianca), [MEMORIA]: media(e.vila.percepcao),
    [SE_VIESSE]: b.atingidas, "protegidas se a cheia viesse neste ano (famílias)": b.protegidas,
    "atingidas na cheia deste ano (famílias)": e.cheias[e.ano] ? b.atingidas : 0,
    "atingidas nas cheias, acumuladas (famílias)": e.acumuladas, [A_TOA]: e.a_toa,
    "cheia neste ano (0 ou 1)": e.cheias[e.ano], "alarme falso neste ano (0 ou 1)": e.falsos[e.ano], "alarmes falsos até aqui": e.alarmes,
  };
}

const { cheia: _a_cheia_nao_e_controle_aqui, ...DA_NOITE } = PARAMETROS_DA_NOITE;
const G = "Trinta anos";
const parametros: Record<string, Parametro> = {
  cheias: { tipo: "momentos", grupo: G, rotulo: "anos de cheia", inicial: [2, 4, 24],
            ajuda: "Os anos em que o rio transborda de verdade. Depois de uma cheia, a memória de todas as famílias vai a 1 e a confiança no alerta sobe." },
  alarmes_falsos: { tipo: "momentos", grupo: G, rotulo: "anos de alarme falso", inicial: [12, 18],
                    ajuda: "Os anos em que o alerta sai e a cheia não vem. Cada alarme falso muda a confiança pela fórmula abaixo." },
  alarmes_sorteados: { tipo: "numero", grupo: G, rotulo: "alarmes falsos sorteados, além dos marcados", min: 0, max: ANOS - 1, passo: 1, inicial: 0,
                       ajuda: "Alarmes falsos a mais, em anos sorteados entre os que não têm cheia nem alarme marcado. Cada semente sorteia anos diferentes." },
  q: { tipo: "numero", grupo: G, rotulo: "q: tamanho da queda por alarme falso", min: 0, max: 1, passo: 0.01, inicial: 0.2,
       ajuda: "Um número para usar nas fórmulas da confiança, com o nome q. Na regra do notebook, cada alarme falso tira esta fração da confiança." },
  queda: {
    tipo: "formula", grupo: G, rotulo: "confiança depois de um alarme falso", variaveis: VARIAVEIS_DA_CONFIANCA, inicial: "c * (1 - q)",
    ajuda: "A conta que dá a confiança de cada família logo depois de um alarme falso. Escolha uma pronta ou escreva a sua.",
    prontas: [
      { rotulo: "proporcional (a do notebook)", formula: "c * (1 - q)" },
      { rotulo: "fixa: cada família perde q", formula: "c - q" },
      { rotulo: "proporcional à inicial: a média cai em reta", formula: "c0 * (1 - n * q)" },
    ],
  },
  ganho: { tipo: "numero", grupo: G, rotulo: "ganho de confiança quando a cheia confirma o alerta", min: 0, max: 1, passo: 0.05, inicial: 0.2,
           ajuda: "Quando uma cheia confirma o alerta, a confiança de cada família anda esta fração do caminho que falta até 1." },
  confianca_anual: {
    tipo: "formula", grupo: G, rotulo: "confiança a cada ano que passa", variaveis: VARIAVEIS_DA_CONFIANCA, inicial: "c",
    ajuda: "A conta aplicada à confiança de cada família a cada ano que passa, com ou sem alarme. No notebook a confiança não muda com o tempo.",
    prontas: [
      { rotulo: "não muda (a do notebook)", formula: "c" },
      { rotulo: "cai em reta com o tempo", formula: "c0 * (1 - t / 30)" },
      { rotulo: "volta aos poucos à inicial", formula: "c + 0.1 * (c0 - c)" },
    ],
  },
  meia_vida: { tipo: "numero", grupo: G, rotulo: "meia_vida: anos para a memória cair à metade", min: 0.5, max: 30, passo: 0.5, inicial: 3,
               ajuda: "Um número para usar na fórmula da memória, com o nome meia_vida. Na regra do notebook, a memória cai à metade a cada tantos anos." },
  memoria_anual: {
    tipo: "formula", grupo: G, rotulo: "memória da cheia a cada ano que passa", variaveis: VARIAVEIS_DA_MEMORIA, inicial: "p * 0.5 ** (1 / meia_vida)",
    ajuda: "A conta aplicada à memória de cada família a cada ano que passa. Depois de uma cheia a memória volta a 1.",
    prontas: [
      { rotulo: "cai à metade a cada meia-vida (a do notebook)", formula: "p * 0.5 ** (1 / meia_vida)" },
      { rotulo: "sem esquecimento", formula: "p" },
      { rotulo: "cai em reta", formula: "p - 0.05" },
    ],
  },
  ...DA_NOITE,
};

export const vila_anos: Modelo<Anos> = {
  nome: "A vila em trinta anos",
  parametros,
  paineis: PAINEIS_A_E_B,
  passos: ANOS - 1,
  passos_por_segundo: 3,
  passos_por_marca: 5,
  rotulo_do_passo: (t) => `ano ${t}`,
  legenda: [
    ...LEGENDA_DA_NOITE,
    { rotulo: "ano sem cheia: confia pouco no alerta", cor: POUCA },
    { rotulo: "ano sem cheia: confia muito", cor: MUITA },
  ],
  graficos: [
    { titulo: "Confiança no alerta e memória da cheia", tipo: "linhas", series: [CONFIANCA, MEMORIA], rotulos: ["confiança", "memória"],
      cores: [MUITA, AZUL], eixo: "média das famílias (0 a 1)", so_no_ultimo_painel: true,
      ajuda: "A média das famílias no começo de cada ano. A memória da cheia vai a 1 depois de uma cheia e se apaga com o tempo; a confiança muda com cheias e alarmes falsos." },
    { titulo: "Atingidas se a cheia viesse em cada ano", tipo: "linhas", series: [SE_VIESSE], eixo: "atingidas (famílias)",
      ajuda: "Em todo ano o aplicativo simula a noite como se a cheia viesse, com a memória e a confiança daquele ano, e não altera nada. Nos anos de cheia, é a cheia de verdade." },
    { titulo: "Efeito do alerta em cada ano: atingidas a menos em B", tipo: "efeito", series: [SE_VIESSE], eixo: "A − B (famílias)",
      ajuda: "Atingidas em A menos atingidas em B na cheia de teste de cada ano: quantas famílias o alerta pouparia se a cheia viesse naquele ano." },
    { titulo: "Efeito do alerta em cada ano, em % de A", tipo: "efeito", series: [SE_VIESSE], em_porcento: true, eixo: "redução das atingidas (%)",
      ajuda: "A mesma diferença, em porcentagem das atingidas de A. Fica sem valor quando ninguém é atingido em A." },
    { titulo: "Efeito do alerta conforme a confiança", tipo: "efeito", series: [SE_VIESSE], contra: CONFIANCA, eixo: "A − B (famílias)",
      ajuda: "O efeito do alerta de cada ano contra a confiança média do mesmo ano. Se o efeito acompanhasse a confiança em proporção, os pontos formariam uma reta." },
    { titulo: "Atingidas nas cheias, acumuladas", tipo: "linhas", series: ["atingidas nas cheias, acumuladas (famílias)"], eixo: "atingidas (famílias)",
      ajuda: "A soma das famílias atingidas nas cheias de verdade, até cada ano." },
    { titulo: "Famílias que se prepararam à toa nos alarmes falsos", tipo: "linhas", series: [A_TOA], eixo: "famílias", so_no_ultimo_painel: true,
      ajuda: "Nos anos de alarme falso, as famílias da área inundável que decidiram se preparar sem que a cheia viesse." },
  ],
  monitores: [CONFIANCA, MEMORIA, SE_VIESSE],
  criar,
  passo,
  retrato,
  series,
};
