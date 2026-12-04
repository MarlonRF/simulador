/**
 * Rodadas em lote, sem tela: roda um modelo para várias sementes e combinações de parâmetros e
 * grava as séries num CSV, para analisar em Python. É o BehaviorSpace do NetLogo.
 *
 *   node lote.ts vila --sementes 0:29 --saida noites.csv
 *   node lote.ts vila --sementes 0:29 --param antecedencia=0:15 --param social=true,false
 *   node lote.ts bando --sementes 0:4 --param ruido=0:6:0.5 --passos 300 --cada-passo
 *
 * Uma faixa é `inicio:fim` ou `inicio:fim:passo`, com os dois extremos; uma lista é `a,b,c`.
 * Uma fórmula vai inteira, entre aspas (--param queda="c - q"); anos marcados, separados por
 * vírgula (--param cheias=2,4,24). Esses dois tipos entram com um valor só, sem varredura. Uma
 * escolha entra como lista de opções (--param ajuda=dinheiro,alimento).
 * Sai uma linha por semente, combinação e painel, com as séries do último passo; com
 * --cada-passo, uma linha por passo. Sem --saida, o CSV vai para a tela.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { MODELOS } from "./modelos/indice.ts";
import { problema_do_valor, valores_iniciais } from "./nucleo/contrato.ts";
import type { Modelo, Valor, Valores } from "./nucleo/contrato.ts";
import { Rodada } from "./nucleo/rodada.ts";
import { em_csv } from "./nucleo/tabela.ts";
import type { Linha } from "./nucleo/tabela.ts";

export interface Lote {
  modelo: Modelo<any>;
  sementes: number[];
  /** Os valores a combinar, por parâmetro; os que faltam ficam no valor inicial do modelo. */
  variacoes?: Record<string, Valor[]>;
  /** Obrigatório nos modelos sem fim. */
  passos?: number;
  /** Uma linha por passo, e não só a do último. */
  cada_passo?: boolean;
}

/** Todas as combinações dos valores dados: [{a: 1, b: x}, {a: 1, b: y}, {a: 2, b: x}, ...]. */
function combinar(variacoes: Record<string, Valor[]>): Valores[] {
  return Object.entries(variacoes).reduce<Valores[]>(
    (feitas, [nome, opcoes]) => feitas.flatMap((v) => opcoes.map((opcao) => ({ ...v, [nome]: opcao }))), [{}]);
}

/**
 * Roda o lote e devolve as linhas da tabela: semente, painel, os parâmetros usados, o passo e as
 * séries. Lança um erro se um parâmetro não existir no modelo ou sair da faixa dele.
 */
export function rodar_lote(lote: Lote): Linha[] {
  const { modelo, variacoes = {} } = lote, passos = lote.passos ?? modelo.passos;
  if (passos === undefined) throw new Error(`o modelo "${modelo.nome}" não tem fim: diga quantos passos rodar (--passos)`);
  if (!Number.isInteger(passos) || passos < 1 || passos > (modelo.passos ?? Infinity)) {
    throw new Error(`os passos têm de ser um inteiro de 1 a ${modelo.passos ?? "quanto quiser"}, e veio ${passos}`);
  }
  for (const [nome, opcoes] of Object.entries(variacoes)) {
    const p = modelo.parametros[nome];
    if (!p) throw new Error(`o modelo não tem o parâmetro "${nome}"; tem: ${Object.keys(modelo.parametros).join(", ")}`);
    for (const v of opcoes) {
      const problema = problema_do_valor(p, v, modelo.passos);
      if (problema) throw new Error(`${nome}=${v} não vale: ${problema}`);
    }
  }
  const nomes = (modelo.paineis ?? [{ nome: "" }]).map((p) => p.nome), linhas: Linha[] = [];
  // ponytail: uma rodada depois da outra, num processo só; se um lote passar a levar minutos,
  // repartir as combinações entre worker_threads
  for (const combinacao of combinar(variacoes)) {
    for (const semente of lote.sementes) {
      const rodada = new Rodada(modelo, { ...valores_iniciais(modelo), ...combinacao }, semente);
      for (let t = 0; t <= passos; t++) {
        if (t > 0) rodada.passo();
        if (!lote.cada_passo && t < passos) continue;
        rodada.series().forEach(({ valores, series }, k) => linhas.push({ semente, painel: nomes[k], ...em_texto(valores), passo: t, ...series }));
      }
    }
  }
  return linhas;
}

/** Os valores como cabem numa célula: os anos marcados viram texto, separados por espaço. */
function em_texto(valores: Valores): Linha {
  return Object.fromEntries(Object.entries(valores).map(([nome, v]) => [nome, Array.isArray(v) ? v.join(" ") : v]));
}

/** Lê "0:29", "0:6:0.5", "1,2,8" ou "true,false". */
function ler_valores(texto: string): (number | boolean)[] {
  if (texto.includes(":")) {
    const [inicio, fim, passo = 1] = texto.split(":").map(Number);
    if (![inicio, fim, passo].every(Number.isFinite) || passo <= 0 || fim < inicio) throw new Error(`faixa inválida: ${texto}`);
    const n = Math.floor((fim - inicio) / passo + 1e-9) + 1;
    return Array.from({ length: n }, (_, k) => Number((inicio + k * passo).toFixed(10))); // sem a sobra do ponto flutuante
  }
  return texto.split(",").map((parte) => {
    if (parte === "true" || parte === "false") return parte === "true";
    if (parte === "" || !Number.isFinite(Number(parte))) throw new Error(`valor inválido: "${parte}" em "${texto}"`);
    return Number(parte);
  });
}

function principal(): void {
  const { values: opcoes, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      sementes: { type: "string", default: "0" }, param: { type: "string", multiple: true, default: [] },
      passos: { type: "string" }, "cada-passo": { type: "boolean", default: false }, saida: { type: "string" },
    },
  });
  const modelo = MODELOS[positionals[0]];
  if (!modelo) throw new Error(`diga o modelo: ${Object.keys(MODELOS).join(", ")}. Exemplo: node lote.ts vila --sementes 0:29`);
  const variacoes = Object.fromEntries(opcoes.param.map((p): [string, Valor[]] => {
    const [nome, ...resto] = p.split("="), texto = resto.join("="), tipo = modelo.parametros[nome]?.tipo;
    if (tipo === "formula") return [nome, [texto]];
    if (tipo === "escolha") return [nome, texto.split(",")];
    if (tipo === "momentos") return [nome, [texto === "" ? [] : texto.split(",").map(Number)]];
    return [nome, ler_valores(texto)];
  }));
  const linhas = rodar_lote({
    modelo, variacoes, sementes: ler_valores(opcoes.sementes) as number[],
    passos: opcoes.passos === undefined ? undefined : Number(opcoes.passos), cada_passo: opcoes["cada-passo"],
  });
  const csv = em_csv(linhas);
  if (!opcoes.saida) return void process.stdout.write(csv);
  writeFileSync(opcoes.saida, csv, "utf-8");
  console.error(`${linhas.length} linhas gravadas em ${opcoes.saida}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    principal();
  } catch (erro) {
    console.error(`Erro: ${erro instanceof Error ? erro.message : erro}`);
    process.exit(1);
  }
}
