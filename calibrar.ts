/**
 * Procura os parâmetros que mais aproximam um modelo das curvas do artigo (as `referencias` dos
 * gráficos), sem tela, nos núcleos da máquina: a mesma busca da aba Calibração, para buscas longas
 * e com o refino. As contas estão em nucleo/calibracao.ts. Testar todas as combinações não dá: só a
 * economia tem 17 parâmetros numéricos. Então a busca tem duas fases:
 *
 *   node calibrar.ts economia --sortear 2000 --saida calibracao.csv     sorteia combinações nas faixas
 *   node calibrar.ts economia --refinar 5 --saida calibracao.csv        mexe um parâmetro por vez nas 5 melhores
 *   node calibrar.ts economia --sortear 500 --param x_max=20:60 --param beta=0.2 --saida so_preco.csv
 *
 * `--param nome=min:max` estreita a faixa de um parâmetro; `--param nome=valor` o fixa (ele sai da
 * busca). Os outros numéricos variam entre o mínimo e o máximo do modelo, menos n_trabalhadores e
 * dias_aquecimento, que só mudam o custo. O erro de uma combinação é a média, entre as sementes, de
 * cada série, comparada às curvas do artigo que valem no primeiro painel (na economia, "Sem ajuda"):
 * para cada curva, |artigo − simulação| médio dividido pelo nível médio das curvas da mesma figura;
 * o erro total é a média desses erros relativos, uma curva um voto.
 *
 * O CSV de saída é a memória da busca: cada resultado entra nele assim que chega, Ctrl+C não perde
 * nada, e rodar o mesmo comando de novo pula as combinações já feitas (o sorteio é repetível: a
 * mesma --semente-da-busca e o mesmo --sortear dão a mesma lista). A melhor combinação fica em
 * <saida>_melhor.json, no formato do parametros.json da tela. A aba Resultados abre o CSV.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { MODELOS } from "./modelos/indice.ts";
import { amostrar, avaliar, chave, nome_da_curva, numericos, referencias_do_painel, vizinhos } from "./nucleo/calibracao.ts";
import type { Buscado, Combinacao, Erro } from "./nucleo/calibracao.ts";
import { problema_do_valor, valores_iniciais } from "./nucleo/contrato.ts";
import type { Modelo } from "./nucleo/contrato.ts";
import { ler_csv } from "./nucleo/tabela.ts";

/** O refino continua enquanto cada rodada baixar o erro ao menos isto, em fração do erro anterior. */
const GANHO_MINIMO = 0.005;

/** Os parâmetros que só mudam o custo da rodada: ficam fora da busca a menos que --param os cite. */
const SO_CUSTO = ["n_trabalhadores", "dias_aquecimento"];

// ---------------------------------------------------------------- os operários

interface Pedido { indice: number; combinacao: Combinacao }
interface Resposta extends Erro { indice: number }

if (!isMainThread) {
  const { id_modelo, sementes } = workerData as { id_modelo: string; sementes: number[] };
  const modelo = MODELOS[id_modelo], base = valores_iniciais(modelo);
  parentPort!.on("message", ({ indice, combinacao }: Pedido) => {
    parentPort!.postMessage({ indice, ...avaliar(modelo, { ...base, ...combinacao }, sementes) } satisfies Resposta);
  });
}

/** Reparte as combinações entre `nucleos` operários e chama `ao_resultado` conforme eles respondem. */
function avaliar_em_paralelo(combinacoes: Combinacao[], nucleos: number, dados: unknown, ao_resultado: (c: Combinacao, erro: Erro) => void): Promise<void> {
  return new Promise((resolver, rejeitar) => {
    let proxima = 0, vivos = 0;
    const entregar = (w: Worker) => {
      if (proxima < combinacoes.length) w.postMessage({ indice: proxima, combinacao: combinacoes[proxima++] } satisfies Pedido);
      else void w.terminate();
    };
    for (let k = 0; k < Math.min(nucleos, combinacoes.length); k++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: dados });
      vivos++;
      w.on("message", ({ indice, total, por_curva }: Resposta) => { ao_resultado(combinacoes[indice], { total, por_curva }); entregar(w); });
      w.on("error", rejeitar);
      w.on("exit", () => { if (--vivos === 0) resolver(); });
      entregar(w);
    }
    if (vivos === 0) resolver();
  });
}

// ---------------------------------------------------------------- a busca

export interface Busca {
  id_modelo: string;
  saida: string;
  sementes: number[];
  /** As faixas estreitadas (min:max) ou os valores fixados (um número) pela linha de comando. */
  param: Record<string, [number, number] | number>;
  sortear: number;
  refinar: number;
  semente_da_busca: number;
  nucleos: number;
}

/** Os parâmetros da busca e os fixados, a partir do modelo e do que a linha de comando pediu. */
export function preparar(modelo: Modelo<any>, param: Busca["param"]): { buscados: Buscado[]; fixos: Combinacao } {
  const fixados_pelos_paineis = new Set((modelo.paineis ?? []).flatMap((p) => Object.keys(p.fixa)));
  const buscados: Buscado[] = [], fixos: Combinacao = {};
  for (const [nome, pedido] of Object.entries(param)) {
    const p = modelo.parametros[nome];
    if (!p || p.tipo !== "numero") throw new Error(`"${nome}" não é um parâmetro numérico do modelo; são: ${numericos(modelo).join(", ")}`);
    for (const v of typeof pedido === "number" ? [pedido] : pedido) {
      const problema = problema_do_valor(p, v);
      if (problema) throw new Error(`${nome}=${v} não vale: ${problema}`);
    }
  }
  for (const nome of numericos(modelo)) {
    const p = modelo.parametros[nome], pedido = param[nome];
    if (p.tipo !== "numero") continue;
    if (typeof pedido === "number") fixos[nome] = pedido;
    else if (pedido) buscados.push({ nome, min: pedido[0], max: pedido[1], passo: p.passo });
    else if (fixados_pelos_paineis.has(nome) || SO_CUSTO.includes(nome)) fixos[nome] = p.inicial;
    else buscados.push({ nome, min: p.min, max: p.max, passo: p.passo });
  }
  return { buscados, fixos };
}

export async function buscar(b: Busca, relatar: (texto: string) => void = (t) => process.stderr.write(t)): Promise<void> {
  const modelo = MODELOS[b.id_modelo];
  if (!modelo) throw new Error(`diga o modelo: ${Object.keys(MODELOS).join(", ")}. Exemplo: node calibrar.ts economia --sortear 100 --saida busca.csv`);
  const { buscados, fixos } = preparar(modelo, b.param), nomes = numericos(modelo), base = valores_iniciais(modelo);
  const refs = referencias_do_painel(modelo, { ...base, ...fixos });
  if (!refs.length) throw new Error(`o modelo "${modelo.nome}" não tem curvas do artigo para comparar`);
  const colunas = ["fase", "erro_total", ...refs.map((r) => `erro:${nome_da_curva(r)}`), ...nomes];
  if (colunas.some((c) => c.includes(","))) throw new Error(`um nome de coluna tem vírgula: ${colunas.filter((c) => c.includes(",")).join("; ")}`);

  // a memória: o que já foi feito, pela chave (os valores dos parâmetros numéricos)
  const feitas = new Map<string, { combinacao: Combinacao; total: number }>();
  if (existsSync(b.saida)) {
    const { colunas: cabecalho, linhas } = ler_csv(readFileSync(b.saida, "utf-8"));
    if (cabecalho.join(",") !== colunas.join(",")) throw new Error(`${b.saida} é de outra busca (outras curvas ou outros parâmetros): use outro --saida`);
    for (const l of linhas) {
      const combinacao = Object.fromEntries(nomes.map((n) => [n, Number(l[n])]));
      feitas.set(chave(nomes, combinacao), { combinacao, total: Number(l.erro_total) });
    }
    relatar(`${feitas.size} combinações já feitas em ${b.saida}\n`);
  } else writeFileSync(b.saida, colunas.join(",") + "\n", "utf-8");

  const melhor = () => [...feitas.values()].reduce<{ combinacao: Combinacao; total: number } | undefined>((m, f) => (!m || f.total < m.total ? f : m), undefined);
  const arquivo_do_melhor = b.saida.replace(/\.csv$/i, "") + "_melhor.json";
  const guardar_melhor = (f: { combinacao: Combinacao; total: number }, por_curva: Record<string, number>) => writeFileSync(arquivo_do_melhor, JSON.stringify({
    aplicativo: "simulador", modelo: b.id_modelo, nome_do_modelo: modelo.nome, gerado_em: new Date().toISOString(), sementes: b.sementes,
    erro_total: f.total, erros: por_curva, valores: { ...base, ...f.combinacao },
  }, null, 2), "utf-8");

  const rodar = async (fase: string, candidatas: Combinacao[]) => {
    const novas = [...new Map(candidatas.map((c) => [chave(nomes, c), c])).entries()].filter(([k]) => !feitas.has(k)).map(([, c]) => c);
    relatar(`${fase}: ${candidatas.length} combinações, ${novas.length} por fazer\n`);
    if (!novas.length) return;
    const inicio = Date.now();
    let feitas_agora = 0, melhor_total = melhor()?.total ?? Infinity;
    await avaliar_em_paralelo(novas, b.nucleos, { id_modelo: b.id_modelo, sementes: b.sementes }, (combinacao, erro) => {
      const linha: Record<string, unknown> = { fase, erro_total: erro.total, ...Object.fromEntries(refs.map((r) => [`erro:${nome_da_curva(r)}`, erro.por_curva[nome_da_curva(r)]])), ...combinacao };
      appendFileSync(b.saida, colunas.map((c) => String(linha[c])).join(",") + "\n", "utf-8");
      const registro = { combinacao, total: erro.total };
      feitas.set(chave(nomes, combinacao), registro);
      if (erro.total < melhor_total) { melhor_total = erro.total; guardar_melhor(registro, erro.por_curva); }
      feitas_agora++;
      const restante = ((Date.now() - inicio) / feitas_agora) * (novas.length - feitas_agora) / 60000;
      relatar(`\r${feitas_agora}/${novas.length} · melhor erro ${melhor_total.toFixed(4)} · faltam ~${restante.toFixed(restante < 10 ? 1 : 0)} min   `);
    });
    relatar("\n");
  };

  if (b.sortear > 0) await rodar("sorteio", amostrar(buscados, b.sortear, b.semente_da_busca).map((c) => ({ ...fixos, ...c })));
  if (b.refinar > 0) {
    for (let rodada = 1; ; rodada++) {
      const antes = melhor()?.total ?? Infinity;
      const bases = [...feitas.values()].sort((x, y) => x.total - y.total).slice(0, b.refinar);
      if (!bases.length) throw new Error("nada para refinar: faça um --sortear antes");
      await rodar(`refino ${rodada}`, bases.flatMap((f) => vizinhos(f.combinacao, buscados)));
      const depois = melhor()!.total;
      // ponytail: para quando a rodada ganha menos de 0,5 %; sem isso, ganhos de 0,0001 seguem por horas
      if (!(depois < antes * (1 - GANHO_MINIMO))) { relatar(`o refino ${rodada} melhorou menos de ${GANHO_MINIMO * 100} % (${antes.toFixed(4)} → ${depois.toFixed(4)}): fim\n`); break; }
    }
  }
  const m = melhor();
  if (m) relatar(`melhor erro ${m.total.toFixed(4)} em ${arquivo_do_melhor}: ${buscados.map((p) => `${p.nome}=${m.combinacao[p.nome]}`).join(" ")}\n`);
}

/** Lê "a:b" como uma faixa e "v" como um valor fixo. */
function ler_param(texto: string, modelo_nome: string): [string, [number, number] | number] {
  const [nome, ...resto] = texto.split("="), valor = resto.join("=");
  const partes = valor.split(":").map(Number);
  if (!valor || partes.some((n) => !Number.isFinite(n)) || partes.length > 2) throw new Error(`--param quer nome=min:max ou nome=valor, e veio "${texto}" (modelo ${modelo_nome})`);
  if (partes.length === 1) return [nome, partes[0]];
  if (partes[1] < partes[0]) throw new Error(`faixa invertida em "${texto}"`);
  return [nome, [partes[0], partes[1]]];
}

function principal(): Promise<void> {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      sortear: { type: "string", default: "0" }, refinar: { type: "string", default: "0" }, sementes: { type: "string", default: "0:2" },
      param: { type: "string", multiple: true, default: [] }, "semente-da-busca": { type: "string", default: "1" },
      nucleos: { type: "string", default: String(availableParallelism()) }, saida: { type: "string" },
    },
  });
  if (!o.saida) throw new Error("diga onde guardar a busca: --saida calibracao.csv (é o arquivo que permite retomar)");
  const [de, ate = de] = o.sementes.split(":").map(Number);
  return buscar({
    id_modelo: positionals[0], saida: o.saida, sementes: Array.from({ length: ate - de + 1 }, (_, k) => de + k),
    param: Object.fromEntries(o.param.map((p) => ler_param(p, positionals[0]))),
    sortear: Number(o.sortear), refinar: Number(o.refinar), semente_da_busca: Number(o["semente-da-busca"]), nucleos: Math.max(1, Number(o.nucleos)),
  });
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => {
    console.error(`Erro: ${erro instanceof Error ? erro.message : erro}`);
    process.exit(1);
  });
}
