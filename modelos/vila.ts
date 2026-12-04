/**
 * A vila diante da cheia: famílias numa grade à margem do rio decidem se proteger pelo que veem
 * da água, pelo que os contatos fazem e pelo alerta. É o porte de `vila` e `noite` de
 * curso_agentes_e_alertas/ferramentas/numeros_fichas.py; testes/vila.test.ts confere os dois.
 *
 * Um passo são 15 minutos, e o passo 0 é 18h00. Simplificações do modelo: ninguém se recusa a
 * sair e ninguém adia a ação. Com os valores iniciais dos parâmetros, o modelo é o do notebook;
 * as faixas da confiança, da memória, do limiar e do tempo de proteção não existem lá.
 *
 * As peças são exportadas porque o modelo dos trinta anos (vila_anos.ts) roda a mesma noite.
 */
import type { Atributo, Grafico, ItemLegenda, Modelo, Parametro, Retrato, Valores } from "../nucleo/contrato.ts";
import type { Sorteio } from "../nucleo/sorteio.ts";

export const PASSOS = 48;
/** O maior tempo de proteção que os controles permitem, em passos. */
const TEMPO_MAXIMO = 12;

export const SEM_ACAO = 0, EM_BUSCA = 1, EM_PREPARACAO = 2, PROTEGIDA = 3, ATINGIDA = 4;
/** O sinal que fez a família decidir; 0 é não decidiu. */
export const AGUA = 1, CONTATOS = 2, ALERTA = 3;

export const AZUL = 0x1f6fb2;
export const COR = { nao_sabe: 0xe6e6e6, sabe: 0xe1d0a6, em_busca: 0x8c8c8c, em_preparacao: 0x95d0bc,
                     protegida: 0x14966a, atingida: 0xb23a48 };

/** As condições de uma noite, tiradas dos parâmetros. */
export interface Regras {
  alerta: boolean;
  /** Quantos passos antes de o rio transbordar o alerta sai. */
  antecedencia: number;
  /** As famílias olham os contatos e repassam o alerta. */
  social: boolean;
  /** Quem decide também repassa o alerta (no notebook, só quem busca confirmação). */
  repassa: boolean;
  /** O rio transborda; sem isso, a noite é a de um alarme falso. */
  cheia: boolean;
  /** O passo em que o rio transborda. */
  inicio: number;
  /** Quantos metros a água avança por passo. */
  velocidade: number;
  /** Até quantos metros do rio a água chega. */
  alcance: number;
  /** A quantos metros a água começa a pesar na decisão. */
  vista: number;
  /** Quem fica até este tanto acima do limiar busca confirmação antes de agir. */
  banda: number;
}

export interface Vila {
  lado: number;
  regras: Regras;
  /** Metros até o rio. */
  distancia: Float64Array;
  /** Quanto a família se lembra da última cheia (0 a 1). */
  percepcao: Float64Array;
  /** Quanto confia no alerta (0 a 1). */
  confianca: Float64Array;
  /** Sinal mínimo para agir. */
  limiar: Float64Array;
  /** Passos de 15 min necessários para a proteção. */
  tempo: Uint8Array;
  /** Recebe o alerta oficial? */
  recebe: Uint8Array;
  /** Os contatos de cada família (vizinhos e parentes), em ordem crescente. */
  contatos: number[][];
  /** Os laços de parentesco, em pares de índices, para o desenho. */
  parentes: Uint32Array;
  t: number;
  estado: Uint8Array;
  /** O passo em que a família decidiu; 0 é não decidiu. */
  decidiu: Int32Array;
  motivo: Uint8Array;
  confirmou: Uint8Array;
  sabe: Uint8Array;
}

/** Até quantos metros do rio a água chegou no fim do passo t (0 antes de o rio transbordar, ou sem cheia). */
export function frente(vila: Vila, t: number): number {
  const r = vila.regras;
  return r.cheia ? Math.min(r.alcance, Math.max(0, r.velocidade * (t - r.inicio))) : 0;
}

function hora(t: number): string {
  const m = 18 * 60 + 15 * t;
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
}

export function regras_de(valores: Valores): Regras {
  return {
    alerta: valores.alerta as boolean, antecedencia: valores.antecedencia as number, social: valores.social as boolean,
    repassa: valores.repassa as boolean, cheia: valores.cheia as boolean, inicio: valores.transbordamento as number,
    velocidade: valores.velocidade_agua as number, alcance: valores.alcance_agua as number,
    vista: valores.vista as number, banda: valores.banda as number,
  };
}

/**
 * As famílias e os contatos de cada uma, no começo da noite. A fileira 1 fica a 10 m do rio, e
 * há 10 m entre fileiras. Os parentes são sorteados por último: a mesma semente sem parentes dá
 * as mesmas famílias.
 */
export function criar(valores: Valores, sorteio: Sorteio): Vila {
  const lado = valores.lado as number, n = lado * lado;
  const limiares = [valores.limiar_min as number, valores.limiar_max as number].sort((a, b) => a - b);
  const tempos = [valores.tempo_min as number, valores.tempo_max as number].sort((a, b) => a - b);
  const memorias = [valores.percepcao_min as number, valores.percepcao_max as number].sort((a, b) => a - b);
  const confiancas = [valores.confianca_min as number, valores.confianca_max as number].sort((a, b) => a - b);
  const vila: Vila = {
    lado, regras: regras_de(valores), distancia: new Float64Array(n), percepcao: new Float64Array(n),
    confianca: new Float64Array(n), limiar: new Float64Array(n), tempo: new Uint8Array(n), recebe: new Uint8Array(n),
    contatos: [], parentes: new Uint32Array(0), t: 0, estado: new Uint8Array(n), decidiu: new Int32Array(n),
    motivo: new Uint8Array(n), confirmou: new Uint8Array(n), sabe: new Uint8Array(n),
  };
  for (let i = 0; i < n; i++) {
    vila.distancia[i] = 10 * (Math.floor(i / lado) + 1);
    vila.percepcao[i] = sorteio.uniforme(memorias[0], memorias[1]); // de 0 a 1, é o próprio sorteio, como no notebook
    vila.confianca[i] = sorteio.uniforme(confiancas[0], confiancas[1]);
    vila.limiar[i] = sorteio.uniforme(limiares[0], limiares[1]);
    vila.tempo[i] = sorteio.inteiro(tempos[0], tempos[1]);
    vila.recebe[i] = sorteio.aleatorio() < (valores.alcance_alerta as number) ? 1 : 0;
  }
  const contatos: Set<number>[] = [];
  for (let i = 0; i < n; i++) { // vizinhos: as até 8 casas em volta, sem emendar as bordas
    const f = Math.floor(i / lado), c = i % lado, vizinhos = new Set<number>();
    for (let df = -1; df <= 1; df++) {
      for (let dc = -1; dc <= 1; dc++) {
        if ((df || dc) && f + df >= 0 && f + df < lado && c + dc >= 0 && c + dc < lado) {
          vizinhos.add((f + df) * lado + c + dc);
        }
      }
    }
    contatos.push(vizinhos);
  }
  if (valores.parentes) {
    for (let i = 0; i < n; i++) {
      for (let k = sorteio.inteiro(0, 2); k > 0; k--) {
        const j = sorteio.abaixo(n);
        if (j !== i) { contatos[i].add(j); contatos[j].add(i); }
      }
    }
  }
  vila.contatos = contatos.map((v) => [...v].sort((a, b) => a - b));
  const pares: number[] = [];
  for (let i = 0; i < n; i++) {
    for (const j of vila.contatos[i]) { // parente é o contato que não é vizinho de grade
      const longe = Math.abs(Math.floor(i / lado) - Math.floor(j / lado)) > 1 || Math.abs(i % lado - j % lado) > 1;
      if (i < j && longe) pares.push(i, j);
    }
  }
  vila.parentes = Uint32Array.from(pares);
  return vila;
}

/**
 * Uma noite nova na mesma vila: as mesmas famílias e contatos, com a percepção e a confiança que
 * a vila tiver agora, e as regras trocadas onde `regras` disser. Não altera `vila`.
 */
export function nova_noite(vila: Vila, regras: Partial<Regras> = {}): Vila {
  const n = vila.estado.length;
  return { ...vila, regras: { ...vila.regras, ...regras }, t: 0, estado: new Uint8Array(n), decidiu: new Int32Array(n),
           motivo: new Uint8Array(n), confirmou: new Uint8Array(n), sabe: new Uint8Array(n) };
}

/**
 * Um passo da noite. Todas as famílias olham o passo anterior: a água e as decisões dos contatos
 * são as do passo anterior; o alerta oficial vale já no passo em que sai. O sinal é o maior entre
 * a água perto da casa, a fração dos contatos que já decidiram e, para quem sabe do alerta, a
 * confiança. Quem fica até a margem acima do limiar busca confirmação por um passo e repassa o
 * alerta; quem decide fica protegida depois do seu tempo, se a água não chegar antes.
 */
export function passo(vila: Vila): void {
  const t = vila.t + 1, n = vila.estado.length, r = vila.regras;
  const agua = frente(vila, t - 1);
  if (r.alerta && t === Math.max(1, r.inicio - r.antecedencia)) { // um alerta que sairia antes do passo 1 sai no passo 1
    for (let i = 0; i < n; i++) if (vila.recebe[i]) vila.sabe[i] = 1;
  }
  const novo = vila.estado.slice(), repassa: number[] = [];
  for (let i = 0; i < n; i++) {
    if (vila.estado[i] !== SEM_ACAO && vila.estado[i] !== EM_BUSCA) continue;
    const contatos = vila.contatos[i];
    let decididos = 0;
    if (r.social) for (const j of contatos) if (vila.decidiu[j] > 0 && vila.decidiu[j] < t) decididos++;
    // em caso de empate vale a ordem: água, contatos, alerta
    let qual = AGUA, sinal = agua > 0 ? Math.max(0, 1 - (vila.distancia[i] - agua) / r.vista) : 0;
    if (decididos / contatos.length > sinal) { qual = CONTATOS; sinal = decididos / contatos.length; }
    if (vila.sabe[i] && vila.confianca[i] > sinal) { qual = ALERTA; sinal = vila.confianca[i]; }
    const limiar = vila.limiar[i] * (1 - vila.percepcao[i] / 2); // quem se lembra da última cheia precisa de menos sinal
    if (sinal < limiar) continue;
    if (sinal < limiar + r.banda && !vila.confirmou[i]) {
      novo[i] = EM_BUSCA;
      vila.confirmou[i] = 1;
      if (r.social && vila.sabe[i]) repassa.push(i);
    } else {
      novo[i] = EM_PREPARACAO;
      vila.decidiu[i] = t;
      vila.motivo[i] = qual;
      if (r.repassa && r.social && vila.sabe[i]) repassa.push(i);
    }
  }
  const chegou = frente(vila, t);
  for (let i = 0; i < n; i++) {
    if (novo[i] === EM_PREPARACAO && t - vila.decidiu[i] >= vila.tempo[i]) novo[i] = PROTEGIDA;
    if (r.cheia && novo[i] !== PROTEGIDA && novo[i] !== ATINGIDA && vila.distancia[i] <= chegou) novo[i] = ATINGIDA;
  }
  for (const i of repassa) for (const j of vila.contatos[i]) vila.sabe[j] = 1;
  vila.estado = novo;
  vila.t = t;
}

/** A noite inteira, do passo em que a vila está até o último. */
export function ate_o_fim(vila: Vila): Vila {
  while (vila.t < PASSOS) passo(vila);
  return vila;
}

/** As contas na área inundável: quantas famílias há, quantas se protegeram e quantas foram atingidas. */
export function balanco(vila: Vila): { area: number; protegidas: number; atingidas: number; sem_tempo: number } {
  const b = { area: 0, protegidas: 0, atingidas: 0, sem_tempo: 0 };
  for (let i = 0; i < vila.estado.length; i++) {
    if (vila.distancia[i] > vila.regras.alcance) continue;
    b.area++;
    if (vila.estado[i] === PROTEGIDA) b.protegidas++;
    if (vila.estado[i] === ATINGIDA) { b.atingidas++; if (vila.decidiu[i] > 0) b.sem_tempo++; }
  }
  return b;
}

const SIM_OU_NAO = ["não", "sim"];
const HORA_DA_DECISAO = ["ainda não decidiu", ...Array.from({ length: PASSOS }, (_, t) => hora(t + 1))];

/** Os dados de cada família, para a ficha do mapa. */
export function atributos(vila: Vila): Atributo[] {
  const coluna = (valor: (i: number) => number) => Float32Array.from({ length: vila.estado.length }, (_, i) => valor(i));
  return [
    { nome: "situação", valores: coluna((i) => vila.estado[i]), nomes: ["sem ação", "em busca de confirmação", "em preparação", "protegida", "atingida"] },
    { nome: "sabe do alerta", valores: coluna((i) => vila.sabe[i]), nomes: SIM_OU_NAO },
    { nome: "decidiu por causa de", valores: coluna((i) => vila.motivo[i]), nomes: ["ainda não decidiu", "a água", "os contatos", "o alerta"] },
    { nome: "decidiu às", valores: coluna((i) => vila.decidiu[i]), nomes: HORA_DA_DECISAO },
    { nome: "distância do rio (m)", valores: coluna((i) => vila.distancia[i]) },
    { nome: "confiança no alerta (0 a 1)", valores: coluna((i) => vila.confianca[i]) },
    { nome: "memória da cheia (0 a 1)", valores: coluna((i) => vila.percepcao[i]) },
    { nome: "limiar para agir", valores: coluna((i) => vila.limiar[i]) },
    { nome: "limiar, descontada a memória", valores: coluna((i) => vila.limiar[i] * (1 - vila.percepcao[i] / 2)) },
    { nome: "tempo de proteção (min)", valores: coluna((i) => 15 * vila.tempo[i]) },
    { nome: "recebe o alerta oficial", valores: coluna((i) => vila.recebe[i]), nomes: SIM_OU_NAO },
    { nome: "contatos (vizinhos e parentes)", valores: coluna((i) => vila.contatos[i].length) },
  ];
}

export function retrato(vila: Vila): Retrato {
  const lado = vila.lado, n = vila.estado.length, alcance = vila.regras.alcance;
  const x = new Float32Array(n), y = new Float32Array(n), cor = new Uint32Array(n), marca = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = 10 * (i % lado);
    y[i] = vila.distancia[i];
    const e = vila.estado[i];
    cor[i] = e === SEM_ACAO ? (vila.sabe[i] ? COR.sabe : COR.nao_sabe)
      : e === EM_BUSCA ? COR.em_busca : e === EM_PREPARACAO ? COR.em_preparacao
      : e === PROTEGIDA ? COR.protegida : COR.atingida;
    marca[i] = e === EM_BUSCA ? 1 : e === PROTEGIDA ? 2 : e === ATINGIDA ? 3 : 0;
  }
  const x0 = -6, x1 = 10 * lado - 4;
  return {
    mundo: [x0, -9, x1, 10 * lado + 6], forma: "casa", tamanho: 6.5, x, y, cor, marca, ligacoes: vila.parentes, atributos: atributos(vila),
    fundo: [
      { x0, y0: -9, x1, y1: 0, cor: AZUL, alfa: 0.55 }, // o rio
      { x0, y0: 0, x1, y1: frente(vila, vila.t), cor: AZUL, alfa: 0.2 }, // a área já inundada
      { x0, y0: alcance + 4.8, x1, y1: alcance + 5.2, cor: AZUL, alfa: 0.8 }, // o limite da área inundável
    ],
  };
}

// ---------------------------------------------------------------- as séries e os gráficos
const SITUACOES = ["não sabem do alerta (famílias)", "sabem do alerta, sem ação (famílias)", "em busca de confirmação (famílias)",
                   "em preparação (famílias)", "protegidas (famílias)", "atingidas (famílias)"];
const SABEM = "sabem do alerta, na vila toda (famílias)";
const SINAIS = ["pela água", "pelos contatos", "pelo alerta"];
const escapou = (k: number) => `decidiram ${SINAIS[k]} e não foram atingidas (famílias)`;
const pegou = (k: number) => `decidiram ${SINAIS[k]} e foram atingidas (famílias)`;
const TEMPOS = Array.from({ length: TEMPO_MAXIMO }, (_, k) => k + 1);
const atingidas_com = (k: number) => `atingidas, proteção em ${k} passos (famílias)`;
const familias_com = (k: number) => `famílias, proteção em ${k} passos`;

/** As contas da noite até agora. Tudo na área inundável, salvo a série da vila toda. */
export function series(vila: Vila): Record<string, number> {
  const situacao = [0, 0, 0, 0, 0, 0], escaparam = [0, 0, 0], pegas = [0, 0, 0];
  const atingidas = new Array<number>(TEMPO_MAXIMO + 1).fill(0), familias = new Array<number>(TEMPO_MAXIMO + 1).fill(0);
  let sabem = 0;
  for (let i = 0; i < vila.estado.length; i++) {
    sabem += vila.sabe[i];
    if (vila.distancia[i] > vila.regras.alcance) continue;
    const e = vila.estado[i];
    situacao[e === SEM_ACAO ? vila.sabe[i] : e + 1]++;
    if (vila.motivo[i]) (e === ATINGIDA ? pegas : escaparam)[vila.motivo[i] - 1]++;
    familias[vila.tempo[i]]++;
    if (e === ATINGIDA) atingidas[vila.tempo[i]]++;
  }
  const s: Record<string, number> = { [SABEM]: sabem };
  SITUACOES.forEach((nome, k) => { s[nome] = situacao[k]; });
  SINAIS.forEach((_, k) => { s[escapou(k)] = escaparam[k]; s[pegou(k)] = pegas[k]; });
  for (const k of TEMPOS) { s[atingidas_com(k)] = atingidas[k]; s[familias_com(k)] = familias[k]; }
  return s;
}

export const GRAFICOS_DA_NOITE: Grafico[] = [
  { titulo: "Protegidas ao longo da noite", tipo: "linhas", series: ["protegidas (famílias)"], eixo: "protegidas (famílias)",
    ajuda: "Quantas famílias da área inundável já terminaram de se proteger em cada horário. A linha tracejada é a comunidade sem alerta." },
  { titulo: "Atingidas ao longo da noite", tipo: "linhas", series: ["atingidas (famílias)"], eixo: "atingidas (famílias)",
    ajuda: "Quantas famílias da área inundável a água alcançou antes de estarem protegidas." },
  { titulo: "Efeito do alerta: atingidas a menos em B", tipo: "efeito", series: ["atingidas (famílias)"], eixo: "A − B (famílias)",
    ajuda: "A diferença entre as duas comunidades: atingidas em A menos atingidas em B. É o número de famílias que o alerta poupou até aquele horário." },
  { titulo: "Situações na área inundável", tipo: "empilhado", series: [...SITUACOES].reverse(), eixo: "famílias",
    ajuda: "Como as famílias da área inundável se repartem entre as situações, a cada horário. A soma das camadas é sempre o total de famílias da área.",
    rotulos: ["atingidas", "protegidas", "em preparação", "em busca de confirmação", "sabem do alerta, sem ação", "não sabem do alerta"],
    cores: [COR.atingida, COR.protegida, COR.em_preparacao, COR.em_busca, COR.sabe, COR.nao_sabe] },
  { titulo: "Famílias que sabem do alerta", tipo: "linhas", series: [SABEM], eixo: "sabem do alerta (famílias)",
    ajuda: "Quantas famílias da vila inteira já sabem do alerta, por terem recebido o aviso oficial ou por um contato ter repassado." },
  { titulo: "Sinal da decisão de quem não foi atingida", tipo: "barras", series: SINAIS.map((_, k) => escapou(k)), rotulos: ["água", "contatos", "alerta"], eixo: "famílias", eixo_x: "sinal que levou à decisão",
    ajuda: "Entre as famílias da área inundável que decidiram agir e não foram atingidas, qual sinal as fez decidir: a água por perto, os contatos ou o alerta." },
  { titulo: "Sinal da decisão de quem foi atingida", tipo: "barras", series: SINAIS.map((_, k) => pegou(k)), rotulos: ["água", "contatos", "alerta"], eixo: "famílias", eixo_x: "sinal que levou à decisão",
    ajuda: "As famílias que decidiram agir e mesmo assim foram atingidas: decidiram tarde demais para o tempo de que precisavam." },
  { titulo: "Atingidas pelo tempo de que a proteção precisa", tipo: "barras", series: TEMPOS.map(atingidas_com), sobre: TEMPOS.map(familias_com),
    rotulos: TEMPOS.map((k) => String(15 * k)), eixo: "atingidas (%)", eixo_x: "tempo de que a proteção precisa (min)",
    ajuda: "De cada grupo de famílias com o mesmo tempo de proteção, a porcentagem atingida. Num conjunto, a conta soma todas as simulações." },
];

export const LEGENDA_DA_NOITE: ItemLegenda[] = [
  { rotulo: "não sabe do alerta", cor: COR.nao_sabe },
  { rotulo: "sabe do alerta, sem ação", cor: COR.sabe },
  { rotulo: "em busca de confirmação", cor: COR.em_busca, marca: 1 },
  { rotulo: "em preparação", cor: COR.em_preparacao },
  { rotulo: "protegida", cor: COR.protegida, marca: 2 },
  { rotulo: "atingida antes de se proteger", cor: COR.atingida, marca: 3 },
  { rotulo: "rio", cor: AZUL, alfa: 0.55 },
  { rotulo: "área já inundada", cor: AZUL, alfa: 0.2 },
];

/** Os controles da noite. Os valores iniciais são os do notebook. */
export const PARAMETROS_DA_NOITE: Record<string, Parametro> = {
  alerta: { tipo: "chave", grupo: "Alerta", rotulo: "alerta oficial", inicial: true },
  antecedencia: { tipo: "numero", grupo: "Alerta", rotulo: "antecedência do alerta (passos de 15 min)", min: 0, max: 15, passo: 1, inicial: 4,
                  ajuda: "Quantos passos de 15 minutos antes de o rio transbordar o alerta oficial sai. Com 4, sai uma hora antes." },
  alcance_alerta: { tipo: "numero", grupo: "Alerta", rotulo: "famílias que recebem o alerta (fração)", min: 0, max: 1, passo: 0.05, inicial: 0.2,
                    ajuda: "A parte das famílias que recebe o alerta oficial diretamente. As outras só ficam sabendo se um contato repassar." },
  repassa: { tipo: "chave", grupo: "Alerta", rotulo: "quem decide também repassa o alerta", inicial: false,
             ajuda: "No notebook, só repassa o alerta quem fica em dúvida e busca confirmação. Com esta chave, quem decide agir também avisa os contatos." },
  social: { tipo: "chave", grupo: "Famílias e contatos", rotulo: "famílias olham os contatos", inicial: true,
            ajuda: "Ligada, cada família leva em conta a parte dos contatos que já decidiu agir, e o alerta é repassado. Desligada, cada família decide sozinha." },
  parentes: { tipo: "chave", grupo: "Famílias e contatos", rotulo: "laços de parentesco", inicial: true,
              ajuda: "Além dos vizinhos de porta, cada família ganha de 0 a 2 parentes em qualquer ponto da vila. São eles que levam a notícia para longe." },
  lado: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "casas por fileira", min: 10, max: 100, passo: 10, inicial: 10,
          ajuda: "A vila é um quadrado com este número de casas de cada lado. Com 10, são 100 famílias, 50 delas na área que a água alcança." },
  confianca_min: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "confiança inicial: a menor", min: 0, max: 1, passo: 0.05, inicial: 0,
                   ajuda: "A confiança de cada família no alerta, no começo, é sorteada entre a menor e a maior. Com as duas iguais, todas começam com a mesma confiança. No notebook: de 0 a 1." },
  confianca_max: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "confiança inicial: a maior", min: 0, max: 1, passo: 0.05, inicial: 1,
                   ajuda: "A confiança de cada família no alerta, no começo, é sorteada entre a menor e a maior. Com as duas iguais, todas começam com a mesma confiança. No notebook: de 0 a 1." },
  percepcao_min: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "memória inicial da cheia: a menor", min: 0, max: 1, passo: 0.05, inicial: 0,
                   ajuda: "Quanto cada família se lembra da última cheia, no começo: sorteado entre a menor e a maior. Quem se lembra mais age com menos sinal. No notebook: de 0 a 1." },
  percepcao_max: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "memória inicial da cheia: a maior", min: 0, max: 1, passo: 0.05, inicial: 1,
                   ajuda: "Quanto cada família se lembra da última cheia, no começo: sorteado entre a menor e a maior. Quem se lembra mais age com menos sinal. No notebook: de 0 a 1." },
  limiar_min: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "limiar para agir: o menor", min: 0, max: 1, passo: 0.05, inicial: 0.3,
                ajuda: "O sinal mínimo para a família agir é sorteado entre o menor e o maior. A memória da cheia reduz esse limiar em até metade. No notebook: de 0,3 a 0,9." },
  limiar_max: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "limiar para agir: o maior", min: 0, max: 1, passo: 0.05, inicial: 0.9,
                ajuda: "O sinal mínimo para a família agir é sorteado entre o menor e o maior. A memória da cheia reduz esse limiar em até metade. No notebook: de 0,3 a 0,9." },
  tempo_min: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "tempo de proteção: o menor (passos)", min: 1, max: TEMPO_MAXIMO, passo: 1, inicial: 1,
               ajuda: "Os passos de 15 minutos de que a família precisa para se proteger depois de decidir, sorteados entre o menor e o maior. No notebook: de 1 a 8, ou seja, de 15 minutos a 2 horas." },
  tempo_max: { tipo: "numero", grupo: "Famílias e contatos", rotulo: "tempo de proteção: o maior (passos)", min: 1, max: TEMPO_MAXIMO, passo: 1, inicial: 8,
               ajuda: "Os passos de 15 minutos de que a família precisa para se proteger depois de decidir, sorteados entre o menor e o maior. No notebook: de 1 a 8, ou seja, de 15 minutos a 2 horas." },
  cheia: { tipo: "chave", grupo: "Cheia", rotulo: "o rio transborda", inicial: true,
           ajuda: "Desligada, o rio não transborda: a noite vira a de um alarme falso, e dá para ver quem se prepara à toa." },
  transbordamento: { tipo: "numero", grupo: "Cheia", rotulo: "passo em que o rio transborda", min: 1, max: 40, passo: 1, inicial: 16,
                     ajuda: "O passo em que a água começa a sair do rio. O passo 0 é 18h00 e cada passo dura 15 minutos: o 16 é 22h00." },
  velocidade_agua: { tipo: "numero", grupo: "Cheia", rotulo: "avanço da água (m por passo)", min: 0.5, max: 20, passo: 0.5, inicial: 4,
                     ajuda: "Quantos metros a água avança a cada passo de 15 minutos. As fileiras de casas ficam a 10 m uma da outra." },
  alcance_agua: { tipo: "numero", grupo: "Cheia", rotulo: "até onde a água chega (m)", min: 10, max: 100, passo: 10, inicial: 50,
                  ajuda: "A distância do rio até onde a água chega. As famílias dentro dessa distância formam a área inundável, onde as contas são feitas." },
  vista: { tipo: "numero", grupo: "Decisão", rotulo: "distância em que a água pesa (m)", min: 5, max: 200, passo: 5, inicial: 40,
           ajuda: "A água só pesa na decisão de quem está a menos que esta distância dela. Quanto mais perto, mais forte o sinal." },
  banda: { tipo: "numero", grupo: "Decisão", rotulo: "margem da busca de confirmação", min: 0, max: 1, passo: 0.05, inicial: 0.2,
           ajuda: "Quem recebe um sinal só um pouco acima do seu limiar (até esta margem) não age logo: gasta um passo buscando confirmação e repassa o alerta." },
};

export const PAINEIS_A_E_B = [
  { nome: "Comunidade A (sem alerta)", fixa: { alerta: false } },
  { nome: "Comunidade B (com alerta)", fixa: { alerta: true } },
];

export const vila: Modelo<Vila> = {
  nome: "A vila diante da cheia",
  parametros: PARAMETROS_DA_NOITE,
  paineis: PAINEIS_A_E_B,
  passos: PASSOS,
  legenda: LEGENDA_DA_NOITE,
  rotulo_do_passo: hora,
  passos_por_marca: 4,
  graficos: GRAFICOS_DA_NOITE,
  monitores: ["protegidas (famílias)", "atingidas (famílias)"],
  criar,
  passo,
  retrato,
  series,
};
