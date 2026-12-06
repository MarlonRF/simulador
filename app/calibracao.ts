/**
 * As abas Calibração e Resultados. Na Calibração, uma tabela com os parâmetros numéricos do modelo
 * (varia ou não, mínimo, máximo, passo) define as combinações a testar: a grade inteira, se couber
 * no número pedido, ou um sorteio nela. A busca tem duas etapas: as combinações da tabela com
 * poucas sementes (rápido, separa as boas das ruins), e depois as melhores de novo com mais
 * sementes (tira a sorte de uma semente só). Cada combinação roda num operário
 * (calibracao.worker.ts), vários ao mesmo tempo, e o erro contra as curvas do artigo é guardado no
 * navegador assim que chega: parar e começar de novo continua de onde parou. Em Resultados, as
 * combinações aparecem da de menor erro para a de maior; escolher uma roda o modelo com ela e
 * mostra os gráficos.
 */
import { chave, combinacoes, nome_da_curva, numericos, perfil, referencias_do_painel, tamanho } from "../nucleo/calibracao.ts";
import type { Buscado, Combinacao, Erro } from "../nucleo/calibracao.ts";
import { valores_iniciais } from "../nucleo/contrato.ts";
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao } from "../nucleo/protocolo.ts";
import { ler_csv } from "../nucleo/tabela.ts";
import type { PedidoDeAvaliacao } from "./calibracao.worker.ts";
import { rodar_conjunto } from "./conjunto.ts";
import { selo_de_ajuda } from "./controles.ts";
import { baixar } from "./exportar.ts";
import { executar } from "./experimentos.ts";
import type { Contexto } from "./experimentos.ts";
import { abrir_fonte } from "./fonte.ts";
import { Graficos, acompanhar_largura, ajustar_largura, peca_de_linhas } from "./graficos.ts";
import type { Peca } from "./graficos.ts";

/** Uma combinação testada. `valores` e `erros` seguem as listas `parametros` e `curvas` da busca; o JSON guarda Infinity e NaN como null. */
interface Resultado {
  erro: number | null; erros: (number | null)[]; valores: number[]; sementes: number[];
  /** Os controles que não são números e estavam fora do valor inicial do modelo (os dias por passo, uma fórmula), quando há. */
  outros?: Valores;
}

/** A identidade de uma combinação: os números e os outros controles com que ela rodou. */
const identidade = (r: Pick<Resultado, "valores" | "outros">) => `${r.valores.join()}|${JSON.stringify(r.outros ?? {})}`;

/** Tudo o que a calibração de um modelo testou: o que fica guardado no navegador e vai no .json baixado. */
interface Busca { modelo: string; parametros: string[]; curvas: string[]; resultados: Resultado[] }

/** Começam desmarcados: os que só mudam o custo da rodada e a enchente do artigo (solta, a busca foge dela). */
const PARADOS = ["n_trabalhadores", "dias_aquecimento", "choque"];
/** Quantas configurações a lista de Resultados mostra, as de menor erro. */
const NA_LISTA = 300;

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const escrito = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? numero.format(v) : "—");
const grande = (n: number) => (n < 1e7 ? n.toLocaleString("pt-BR") : n.toExponential(1).replace(".", ",").replace(/e\+?(\d+)/, " × 10^$1"));
const duracao = (s: number) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1).replace(".", ",")} h`);
const erro_de = (r: Resultado) => r.erro ?? Infinity;

/**
 * Cada combinação uma vez, da de menor erro para a de maior. Uma combinação rodada em mais de um
 * número de sementes (sorteada com 1, confirmada com 5) vale pela rodada com mais sementes.
 */
function melhores_de(b: Busca): Resultado[] {
  const por_combinacao = new Map<string, Resultado>();
  for (const r of b.resultados) {
    const k = identidade(r), outro = por_combinacao.get(k);
    if (!outro || r.sementes.length > outro.sementes.length) por_combinacao.set(k, r);
  }
  return [...por_combinacao.values()].sort((x, y) => erro_de(x) - erro_de(y));
}
const guardado = (id_modelo: string) => `calibracao:${id_modelo}`;

/** Roda as combinações em vários operários ao mesmo tempo; para logo se `cancelado()` ficar verdadeiro. */
function avaliar_em_paralelo(pedidos: Omit<PedidoDeAvaliacao, "indice">[], cancelado: () => boolean, ao_resultado: (indice: number, erro: Erro) => void): Promise<void> {
  return new Promise((resolver, rejeitar) => {
    const operarios: Worker[] = [];
    let proximo = 0, vivos = 0;
    const fim = () => { clearInterval(vigia); for (const w of operarios) w.terminate(); resolver(); };
    const vigia = setInterval(() => { if (cancelado()) fim(); }, 200);
    const entregar = (w: Worker) => {
      if (proximo < pedidos.length) w.postMessage({ indice: proximo, ...pedidos[proximo++] } satisfies PedidoDeAvaliacao);
      else if (--vivos === 0) fim();
    };
    // um núcleo fica para a tela continuar respondendo
    const quantos = Math.max(1, Math.min(pedidos.length, (navigator.hardwareConcurrency || 2) - 1));
    for (let k = 0; k < quantos; k++) {
      const w = new Worker(new URL("./calibracao.worker.ts", import.meta.url), { type: "module" });
      operarios.push(w);
      vivos++;
      w.onmessage = ({ data }: MessageEvent<Erro & { indice: number }>) => { ao_resultado(data.indice, data); entregar(w); };
      w.onerror = (e) => { fim(); rejeitar(new Error(e.message || "um operário da calibração falhou")); };
      entregar(w);
    }
    if (quantos === 0) fim();
  });
}

export function montar_calibracao(contexto: Contexto): { ao_trocar_modelo(): void; ao_mudar_valores(): void; definir_tema(escuro: boolean): void; ao_mudar_escala_do_artigo(): void } {
  let busca: Busca | null = null; // a do modelo escolhido, guardada no navegador
  let mostrada: Busca | null = null; // a da lista de Resultados: a guardada, ou a de um arquivo aberto
  let segundos_por_semente = NaN; // medido na última rodada, para estimar a próxima
  const graficos = new Graficos(el("resultados_graficos"));

  // ---------------------------------------------------------------- a busca guardada

  function busca_vazia(modelo: Descricao, id_modelo: string): Busca {
    const valores = contexto.atual().valores;
    return { modelo: id_modelo, parametros: numericos(modelo), curvas: referencias_do_painel(modelo, valores).map(nome_da_curva), resultados: [] };
  }

  function ler_guardada(): void {
    const { id_modelo, modelo } = contexto.atual(), vazia = busca_vazia(modelo, id_modelo);
    busca = vazia;
    try {
      const lida = JSON.parse(localStorage.getItem(guardado(id_modelo)) ?? "null") as Busca | null;
      // guardada com outros parâmetros ou outras curvas (o modelo mudou): não serve para retomar
      if (lida && lida.parametros.join() === vazia.parametros.join() && lida.curvas.join() === vazia.curvas.join()) busca = lida;
    } catch { /* navegação privada ou dado estragado: começa vazia */ }
  }

  /** Guarda a busca no navegador; devolve falso se não coube (aí só o .json baixado a salva). */
  function guardar(): boolean {
    if (!busca) return false;
    try {
      localStorage.setItem(guardado(busca.modelo), JSON.stringify(busca));
      return true;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------- a tabela de faixas

  const tabela = el<HTMLTableElement>("calibracao_faixas");

  function montar_faixas(): void {
    const { modelo, valores } = contexto.atual(), fixos = new Set((modelo.paineis ?? []).flatMap((p) => Object.keys(p.fixa)));
    tabela.replaceChildren();
    const cabeca = tabela.createTHead().insertRow();
    for (const titulo of ["varia", "parâmetro", "nos controles", "mínimo", "máximo", "passo", "valores"]) cabeca.appendChild(document.createElement("th")).textContent = titulo;
    const corpo = tabela.createTBody();
    let grupo: string | undefined = "";
    for (const nome of numericos(modelo)) {
      const p = modelo.parametros[nome];
      if (p.tipo !== "numero" || fixos.has(nome)) continue;
      if (p.grupo !== grupo) {
        grupo = p.grupo;
        const th = corpo.insertRow().appendChild(document.createElement("th"));
        th.colSpan = 7;
        th.className = "grupo";
        th.textContent = grupo ?? "Parâmetros";
      }
      const linha = corpo.insertRow();
      linha.dataset.nome = nome;
      const varia = document.createElement("input");
      varia.type = "checkbox";
      varia.checked = !PARADOS.includes(nome);
      varia.setAttribute("aria-label", `variar ${p.rotulo}`);
      linha.insertCell().append(varia);
      const rotulo = linha.insertCell();
      rotulo.append(p.rotulo);
      if (p.ajuda) rotulo.append(" ", selo_de_ajuda(p.ajuda));
      linha.insertCell().className = "atual";
      for (const [campo, valor] of [["min", p.min], ["max", p.max], ["passo", p.passo]] as const) {
        const entrada = document.createElement("input");
        entrada.type = "number";
        entrada.dataset.campo = campo;
        entrada.value = String(valor);
        entrada.step = String(p.passo);
        entrada.min = String(campo === "passo" ? 0 : p.min);
        if (campo !== "passo") entrada.max = String(p.max);
        entrada.setAttribute("aria-label", `${p.rotulo}: ${{ min: "mínimo", max: "máximo", passo: "passo" }[campo]}`);
        linha.insertCell().append(entrada);
      }
      linha.insertCell().className = "quantos";
    }
    mostrar_atuais(valores);
    resumir_faixas();
  }

  function mostrar_atuais(valores: Valores): void {
    for (const linha of tabela.querySelectorAll<HTMLTableRowElement>("tr[data-nome]")) linha.querySelector(".atual")!.textContent = escrito(valores[linha.dataset.nome!] as number);
  }

  /** Os parâmetros marcados, com a faixa que a tabela diz, conferida contra os limites do modelo. */
  function buscados(): Buscado[] {
    const { modelo } = contexto.atual(), lista: Buscado[] = [];
    for (const linha of tabela.querySelectorAll<HTMLTableRowElement>("tr[data-nome]")) {
      const nome = linha.dataset.nome!, p = modelo.parametros[nome], campo = (c: string) => linha.querySelector<HTMLInputElement>(`[data-campo="${c}"]`)!.valueAsNumber;
      if (p.tipo !== "numero" || !linha.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked) continue;
      const b = { nome, min: campo("min"), max: campo("max"), passo: campo("passo") };
      if (!(b.min >= p.min && b.max <= p.max && b.max >= b.min && b.passo > 0)) throw new Error(`${p.rotulo}: a faixa tem de ficar entre ${p.min} e ${p.max}, com o máximo maior que o mínimo e o passo maior que zero`);
      lista.push(b);
    }
    return lista;
  }

  /** O que a tabela pede, em uma frase: quantos parâmetros variam, o tamanho da grade e o que vai rodar. */
  function resumir_faixas(): void {
    for (const linha of tabela.querySelectorAll<HTMLTableRowElement>("tr[data-nome]")) {
      const varia = linha.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked, campo = (c: string) => linha.querySelector<HTMLInputElement>(`[data-campo="${c}"]`)!.valueAsNumber;
      linha.classList.toggle("parado", !varia);
      linha.querySelector(".quantos")!.textContent = varia ? grande(tamanho({ nome: "", min: campo("min"), max: campo("max"), passo: campo("passo") })) : "1";
    }
    if (!el<HTMLButtonElement>("calibracao_cancelar").hidden || !el<HTMLButtonElement>("confirmar_cancelar").hidden) return; // rodando: a linha de estado é do progresso
    try {
      const lista = buscados(), n = pedidas(), total = lista.reduce((p, b) => p * tamanho(b), 1), quantas = Math.min(total, n);
      const plano = !lista.length ? "Nenhum parâmetro marcado: marque os que devem variar."
        : `${lista.length} parâmetros variando; a grade tem ${grande(total)} combinações: ` + (total <= n ? "roda inteira." : `serão sorteadas ${grande(n)}, espalhadas pelas faixas.`);
      const s = sementes("calibracao_sementes").length;
      const tempo = Number.isFinite(segundos_por_semente)
        ? ` Pelo ritmo da última rodada, ${grande(quantas)} combinações com ${s} ${s > 1 ? "sementes" : "semente"} levam uns ${duracao(segundos_por_semente * quantas * s)}.` : "";
      el("calibracao_estado").textContent = plano + tempo + guardadas();
    } catch (erro) {
      el("calibracao_estado").textContent = erro instanceof Error ? erro.message : String(erro);
    }
  }

  const pedidas = () => Math.max(1, Math.round(el<HTMLInputElement>("calibracao_n").valueAsNumber || 1));
  const sementes = (id: string) => Array.from({ length: Math.max(1, Math.min(30, Math.round(el<HTMLInputElement>(id).valueAsNumber || 1))) }, (_, k) => k);
  const guardadas = () => {
    const todas = busca ? melhores_de(busca) : [];
    return todas.length ? ` Guardadas neste navegador: ${grande(todas.length)} combinações, melhor erro ${escrito(todas[0].erro)} (${todas[0].sementes.length} ${todas[0].sementes.length > 1 ? "sementes" : "semente"}).` : "";
  };

  tabela.addEventListener("input", resumir_faixas);
  el("calibracao_n").addEventListener("input", resumir_faixas);
  el("calibracao_sementes").addEventListener("input", resumir_faixas);

  // ---------------------------------------------------------------- rodar

  /**
   * Roda as combinações em `sementes` (por cima dos controles de agora), guarda cada resultado assim
   * que chega e conta o andamento na linha de estado. As já feitas nessas sementes são puladas.
   */
  async function rodar_lista(combinacoes_: Combinacao[], s: number[], progresso: (feito: number) => void, cancelado: () => boolean, ja_feitas_texto: string): Promise<void> {
    const { id_modelo, valores } = contexto.atual(), atual = busca!, nomes = atual.parametros, base = structuredClone(valores), outros = outros_de(base);
    const feitas = new Set(atual.resultados.map((r) => `${identidade(r)}|${r.sementes.join()}`));
    const novas = combinacoes_.filter((c) => !feitas.has(`${chave(nomes, c)}|${JSON.stringify(outros)}|${s.join()}`));
    const estado = el("calibracao_estado"), inicio = performance.now();
    if (!novas.length) return void (estado.textContent = ja_feitas_texto + guardadas());
    estado.textContent = `${grande(combinacoes_.length - novas.length)} já feitas; rodando ${grande(novas.length)} com ${s.length} ${s.length > 1 ? "sementes" : "semente"}… (a primeira demora: cada operário roda ${s.length} ${s.length > 1 ? "simulações inteiras" : "simulação inteira"})`;
    let n = 0, melhor = Infinity, coube = true;
    await avaliar_em_paralelo(novas.map((c) => ({ id_modelo, valores: { ...base, ...c }, sementes: s })), cancelado, (indice, erro) => {
      const nulo = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);
      atual.resultados.push({ erro: nulo(erro.total), erros: atual.curvas.map((c) => nulo(erro.por_curva[c])), valores: nomes.map((nome) => novas[indice][nome]), sementes: s,
        ...(Object.keys(outros).length ? { outros } : {}) });
      coube = guardar();
      melhor = Math.min(melhor, erro.total);
      segundos_por_semente = (performance.now() - inicio) / 1000 / ++n / s.length; // por semente, para estimar com outro número delas
      progresso(n / novas.length);
      estado.textContent = `${grande(n)} de ${grande(novas.length)} · faltam uns ${duracao(segundos_por_semente * s.length * (novas.length - n))} · melhor erro nesta rodada ${escrito(melhor)}`
        + (coube ? "" : " · o navegador não tem mais espaço: baixe os resultados para não perder os próximos");
    });
    estado.textContent = (cancelado() ? `Parado: ${grande(n)} de ${grande(novas.length)} feitas.` : `Pronto: ${grande(n)} combinações em ${duracao((performance.now() - inicio) / 1000)}.`)
      + guardadas() + " Veja-as na aba Resultados.";
    atualizar_botoes();
    if (mostrada === null || mostrada === atual) mostrar_lista(atual);
  }

  /** Os controles que não são números, não são fixados pelos painéis e estão fora do valor inicial: o que mais distingue uma rodada. */
  function outros_de(valores: Valores): Valores {
    const { modelo } = contexto.atual(), iniciais = valores_iniciais(modelo), fixos = new Set((modelo.paineis ?? []).flatMap((p) => Object.keys(p.fixa)));
    return Object.fromEntries(Object.entries(valores).filter(([nome, v]) => {
      const p = modelo.parametros[nome];
      return p && p.tipo !== "numero" && !fixos.has(nome) && JSON.stringify(v) !== JSON.stringify(iniciais[nome]);
    }));
  }

  /** Os outros controles de um resultado, em palavras: "10 dias", "efeito da renda na migração: 1 / r". */
  function sobre_outros(outros: Valores | undefined): string {
    const { modelo } = contexto.atual();
    return Object.entries(outros ?? {}).map(([nome, v]) => {
      const p = modelo.parametros[nome];
      return p?.tipo === "escolha" ? `${p.rotulo}: ${p.opcoes[v as string] ?? v}` : `${p?.rotulo ?? nome}: ${v}`;
    }).join("; ");
  }

  const conferir_busca = () => {
    if (!busca || !busca.curvas.length) throw new Error("este modelo não tem curvas do artigo para comparar");
  };

  // etapa 1: as combinações da tabela, com poucas sementes, para separar as boas das ruins
  el("calibracao_rodar").addEventListener("click", () => executar("calibracao", contexto, async (progresso, cancelado) => {
    conferir_busca();
    const lista = buscados();
    if (!lista.length) throw new Error("marque pelo menos um parâmetro para variar");
    const { valores } = contexto.atual(), nomes = busca!.parametros;
    const todas = combinacoes(lista, pedidas(), 1).lista.map((c): Combinacao => ({ ...Object.fromEntries(nomes.map((n) => [n, valores[n] as number])), ...c }));
    await rodar_lista(todas, sementes("calibracao_sementes"), progresso, cancelado, `As ${grande(todas.length)} combinações desta tabela já estão feitas.`);
  }));

  // etapa 2: as melhores de novo, com mais sementes, para tirar a sorte de uma semente só
  el("confirmar_rodar").addEventListener("click", () => executar("confirmar", contexto, async (progresso, cancelado) => {
    conferir_busca();
    const s = sementes("confirmar_sementes"), quantas = Math.max(1, Math.round(el<HTMLInputElement>("confirmar_n").valueAsNumber || 1));
    const melhores = melhores_de(busca!).filter((r) => r.erro !== null).slice(0, quantas);
    if (!melhores.length) throw new Error("ainda não há combinações para confirmar: comece pela etapa 1");
    const nomes = busca!.parametros;
    await rodar_lista(melhores.map((r) => Object.fromEntries(nomes.map((n, k) => [n, r.valores[k]]))), s, progresso, cancelado,
      `As ${melhores.length} melhores já estão confirmadas com ${s.length} sementes.`);
  }));

  function atualizar_botoes(): void {
    const vazia = !busca?.resultados.length;
    el<HTMLButtonElement>("calibracao_baixar").disabled = el<HTMLButtonElement>("calibracao_apagar").disabled = vazia;
  }

  el("calibracao_baixar").addEventListener("click", () => {
    if (busca) baixar(new Blob([JSON.stringify(busca)], { type: "application/json" }), `calibracao_${busca.modelo}_${busca.resultados.length}.json`);
  });
  el("calibracao_apagar").addEventListener("click", () => {
    if (!busca || !confirm(`Apagar as ${busca.resultados.length} combinações guardadas neste navegador? Baixe o .json antes, se quiser guardá-las.`)) return;
    busca.resultados = [];
    try { localStorage.removeItem(guardado(busca.modelo)); } catch { /* nada guardado */ }
    if (mostrada === busca) mostrar_lista(busca);
    atualizar_botoes();
    resumir_faixas();
  });

  // ---------------------------------------------------------------- resultados

  const lista = el<HTMLSelectElement>("resultados_lista");
  let ordenados: Resultado[] = [];

  function mostrar_lista(b: Busca, origem = "guardadas neste navegador"): void {
    mostrada = b;
    const todas = melhores_de(b);
    ordenados = todas.slice(0, NA_LISTA);
    lista.innerHTML = ordenados.map((r, k) => `<option value="${k}">${k + 1}º · erro ${escrito(r.erro)} · ${r.sementes.length} ${r.sementes.length > 1 ? "sementes" : "semente"}`
      + `${r.outros ? ` · ${sobre_outros(r.outros)}` : ""}</option>`).join("");
    el("resultados_estado").textContent = todas.length
      ? `${grande(todas.length)} combinações ${origem}` + (ordenados.length < todas.length ? `; a lista traz as ${ordenados.length} de menor erro.` : ".")
        + " Uma combinação confirmada com mais sementes aparece só com o erro da confirmação."
      : "Nenhuma combinação ainda: rode a Calibração, ou abra um arquivo.";
    el<HTMLButtonElement>("resultados_rodar").disabled = el<HTMLButtonElement>("resultados_usar").disabled = !ordenados.length;
    mostrar_detalhe();
    mostrar_perfis();
  }

  // ---------------------------------------------------------------- o erro conforme cada parâmetro

  const caixa_perfis = el("resultados_perfis");
  let perfis: Peca[] = [];
  acompanhar_largura(caixa_perfis, () => perfis); // a aba pode estar escondida quando os gráficos nascem

  /** Um gráfico por parâmetro que variou: o erro de cada combinação, o contorno de baixo e a parábola, do parâmetro que mais mexe no erro para o que menos mexe. */
  function mostrar_perfis(): void {
    for (const p of perfis) for (const q of p.quadros) q.destroy();
    caixa_perfis.replaceChildren();
    perfis = [];
    const m = mostrada, { modelo, valores } = contexto.atual();
    // só as combinações rodadas com os mesmos outros controles da configuração escolhida (os mesmos dias por passo, por exemplo)
    const escolhida = ordenados[Number(lista.value)], mesmos = JSON.stringify(escolhida?.outros ?? {});
    const todas = m ? melhores_de(m).filter((r): r is Resultado & { erro: number } => r.erro !== null) : [];
    const validas = todas.filter((r) => JSON.stringify(r.outros ?? {}) === mesmos);
    el("resultados_perfis_nota").textContent = validas.length < todas.length
      ? `Só as ${grande(validas.length)} de ${grande(todas.length)} combinações rodadas como a configuração escolhida (${sobre_outros(escolhida?.outros) || "os controles no valor inicial"}).` : "";
    el("resultados_perfis_bloco").hidden = validas.length < 2;
    if (!m || validas.length < 2) return;
    const escuro = contexto.escuro(), cores = escuro ? ["#6FB1EA", "#E58A95", "#F2F2F2"] : ["#1F6FB2", "#B23A48", "#1A1A1A"];
    const no_modelo = m.parametros.map((nome) => !!modelo.parametros[nome]);
    const por_parametro = m.parametros.flatMap((nome, k) => {
      const p = modelo.parametros[nome];
      const pares = validas.map((r) => ({ r, ponto: [r.valores[k], r.erro] as [number, number] })).sort((a, b) => a.ponto[0] - b.ponto[0]);
      const pontos = pares.map(({ ponto }) => ponto);
      if (!p || new Set(pontos.map(([x]) => x)).size < 2) return [];
      // as combinações em que só este parâmetro mudou (os outros nos valores dos controles) dão a curva exata
      const exatos = pares.filter(({ r }) => m.parametros.every((outro, j) => j === k || !no_modelo[j] || r.valores[j] === valores[outro])).map(({ ponto }) => ponto);
      const exata = new Set(exatos.map(([x]) => x)).size >= 3;
      return [{ rotulo: p.rotulo, pontos, exata, perfil: exata ? perfil(exatos, Infinity) : perfil(pontos) }];
    }).sort((a, b) => b.perfil.efeito - a.perfil.efeito);
    for (const { rotulo, pontos, exata, perfil: pf } of por_parametro) {
      const no_contorno = new Set(pf.contorno); // o contorno guarda os próprios pares de `pontos`
      // o eixo vertical na escala da linha deste gráfico, com uma folga; os pontos muito acima dela
      // ficam de fora. Com 8 pontos ou mais na linha, o pico isolado (uma faixa só com combinações
      // ruins) também fica de fora; uma linha plana ganha ±5 % para não exagerar o ruído
      const linha_y = pf.contorno.map(([, e]) => e).sort((a, b) => a - b), baixo = linha_y[0];
      const alto = linha_y[linha_y.length >= 8 ? Math.floor(0.9 * (linha_y.length - 1)) : linha_y.length - 1];
      const folga = Math.max((alto - baixo) * 0.15, baixo * 0.05);
      const faixa_y: [number, number] = [Math.max(0, baixo - folga), alto + folga];
      const peca = peca_de_linhas(caixa_perfis, escuro, rotulo, [
        { rotulo: "combinações", cor: cores[0], solta: true },
        { rotulo: exata ? "só este parâmetro variando" : "menor erro de cada faixa", cor: cores[1], esparsa: true },
        { rotulo: "parábola", cor: cores[2], tracejada: true },
      ], { eixo_x: rotulo, eixo_y: "erro", faixa_y });
      const linha = (y: number[]) => ({ media: y, baixo: y, alto: y }), x = pontos.map(([v]) => v);
      peca.por(x, [linha(pontos.map(([, e]) => e)), linha(pontos.map((p) => (no_contorno.has(p) ? p[1] : NaN))), linha(x.map((v) => pf.ajuste?.(v) ?? NaN))]);
      const explica = `a parábola explica ${Math.round(pf.r2 * 100)} % da linha`;
      const plana = pf.efeito <= 0.01 * Math.min(...pf.contorno.map(([, e]) => e)); // a linha sobe e desce menos de 1 %
      peca.erro.textContent = plana ? "a linha é plana: este parâmetro quase não mexe no erro"
        : pf.minimo ? `mínimo estimado em ${escrito(pf.minimo.x)} (erro ${escrito(pf.minimo.erro)}; ${explica})`
        : pf.borda ? `o menor erro está no ${pf.borda === "inicio" ? "começo" : "fim"} da faixa: o mínimo pode estar além dela`
        : pf.ajuste && pf.r2 < 0.5 ? `a linha é irregular (${explica}): sem mínimo claro`
        : pf.ajuste ? "a linha não desce e sobe: sem mínimo claro dentro da faixa" : "poucos valores para ajustar uma parábola";
      perfis.push(peca);
    }
    ajustar_largura(perfis);
  }

  /** Os valores da configuração escolhida (os que diferem dos controles) e o erro de cada curva. */
  function mostrar_detalhe(): void {
    const r = ordenados[Number(lista.value)], detalhe = el("resultados_detalhe");
    if (!r || !mostrada) return void detalhe.replaceChildren();
    const { modelo, valores } = contexto.atual(), m = mostrada;
    const texto = (n: string, v: unknown) => { const p = modelo.parametros[n]; return p?.tipo === "escolha" ? p.opcoes[v as string] ?? String(v) : typeof v === "number" ? escrito(v) : String(v); };
    const diferentes = [...m.parametros.map((n, k) => [n, r.valores[k]] as const), ...Object.entries(outros_completos(r))]
      .filter(([n, v]) => modelo.parametros[n] && JSON.stringify(valores[n]) !== JSON.stringify(v));
    detalhe.innerHTML = `<caption>Erro total ${escrito(r.erro)} · sementes ${r.sementes.join(", ")}</caption>`
      + `<tr><th>parâmetro</th><th>nesta configuração</th><th>nos controles</th></tr>`
      + (diferentes.length ? diferentes.map(([n, v]) => `<tr><td>${modelo.parametros[n].rotulo}</td><td>${texto(n, v)}</td><td>${texto(n, valores[n])}</td></tr>`).join("")
        : `<tr><td colspan="3">todos iguais aos controles</td></tr>`)
      + `<tr><th>curva do artigo</th><th>erro</th><th></th></tr>`
      + m.curvas.map((c, k) => `<tr><td>${c}</td><td>${escrito(r.erros[k])}</td><td></td></tr>`).join("");
  }
  lista.addEventListener("change", () => { mostrar_detalhe(); mostrar_perfis(); });

  /**
   * Os outros controles com que uma configuração rodou, inclusive os que ficaram no valor inicial
   * e agora estão diferentes nos controles (a rodada de 1 dia por passo, com os controles em 10).
   */
  function outros_completos(r: Resultado): Valores {
    const { modelo, valores } = contexto.atual(), iniciais = valores_iniciais(modelo);
    const nomes = new Set([...Object.keys(outros_de(valores)), ...Object.keys(r.outros ?? {})]);
    return Object.fromEntries([...nomes].map((n) => [n, r.outros?.[n] ?? iniciais[n]]));
  }

  /** Os valores de uma configuração por cima dos controles de agora: os números dela e os outros controles com que rodou. */
  const valores_de = (r: Resultado): Valores => {
    const { modelo, valores } = contexto.atual();
    return { ...structuredClone(valores), ...outros_completos(r),
      ...Object.fromEntries(mostrada!.parametros.map((n, k) => [n, r.valores[k]]).filter(([n]) => modelo.parametros[n as string])) };
  };

  el("resultados_rodar").addEventListener("click", () => executar("resultados", contexto, async (progresso, cancelado) => {
    const r = ordenados[Number(lista.value)];
    if (!r) return;
    const { id_modelo, modelo } = contexto.atual(), valores = valores_de(r), fonte = abrir_fonte();
    if (mostrada!.modelo !== id_modelo) throw new Error(`estes resultados são do modelo "${mostrada!.modelo}": escolha-o no alto da página`);
    try {
      const tabela = await rodar_conjunto({ fonte, id_modelo, modelo, valores, sementes: r.sementes, passos: modelo.passos ?? 0, progresso, cancelado });
      graficos.preparar(modelo, tabela, valores);
      graficos.atualizar();
    } finally {
      fonte.fechar();
    }
  }));
  el("resultados_usar").addEventListener("click", () => {
    const r = ordenados[Number(lista.value)];
    if (r) contexto.carregar({ modelo: mostrada!.modelo, valores: valores_de(r), erro_total: r.erro }, `Resultados, ${Number(lista.value) + 1}º`);
  });

  el("resultados_abrir").addEventListener("click", () => el("resultados_arquivo").click());
  el("resultados_arquivo").addEventListener("change", async () => {
    const entrada = el<HTMLInputElement>("resultados_arquivo"), arquivo = entrada.files?.[0];
    entrada.value = ""; // para o mesmo arquivo poder ser aberto de novo
    if (!arquivo) return;
    try {
      const texto = await arquivo.text();
      mostrar_lista(arquivo.name.toLowerCase().endsWith(".csv") ? do_csv(texto) : JSON.parse(texto) as Busca, `em ${arquivo.name}`);
    } catch (erro) {
      contexto.avisar(`Não deu para abrir ${arquivo.name}: ${erro instanceof Error ? erro.message : erro}`);
    }
  });

  /** O CSV da linha de comando (calibrar.ts) na forma de uma busca: uma coluna erro:<curva> por curva, uma por parâmetro numérico. */
  function do_csv(texto: string): Busca {
    const { colunas, linhas } = ler_csv(texto), { id_modelo, modelo } = contexto.atual();
    if (!colunas.includes("erro_total")) throw new Error("não é um CSV da busca (falta a coluna erro_total)");
    const curvas = colunas.filter((c) => c.startsWith("erro:")), parametros = colunas.filter((c) => modelo.parametros[c]?.tipo === "numero");
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      modelo: id_modelo, parametros, curvas: curvas.map((c) => c.slice(5)),
      // ponytail: o CSV não diz as sementes; a linha de comando usa 0 a 2 por padrão
      resultados: linhas.map((l) => ({ erro: n(l.erro_total), erros: curvas.map((c) => n(l[c])), valores: parametros.map((p) => Number(l[p])), sementes: [0, 1, 2] })),
    };
  }

  // ---------------------------------------------------------------- a tela

  return {
    ao_trocar_modelo() {
      const remoto = new URLSearchParams(location.search).has("motor");
      ler_guardada();
      montar_faixas();
      const sem_curvas = !busca!.curvas.length;
      el("calibracao_indisponivel").hidden = !(remoto || sem_curvas);
      el("calibracao_indisponivel").textContent = remoto ? "A calibração roda só os modelos em TypeScript do próprio aplicativo, não um motor externo (?motor=)."
        : "Este modelo não tem curvas do artigo para comparar: a calibração não tem o que medir.";
      el<HTMLButtonElement>("calibracao_rodar").disabled = el<HTMLButtonElement>("confirmar_rodar").disabled = remoto || sem_curvas;
      atualizar_botoes();
      resumir_faixas();
      // ponytail: só limpa a tela; trocar o tema depois redesenha os gráficos do modelo anterior até a próxima rodada
      el("resultados_graficos").replaceChildren();
      mostrar_lista(busca!);
    },
    ao_mudar_valores() {
      mostrar_atuais(contexto.atual().valores);
      mostrar_detalhe();
    },
    definir_tema(escuro) {
      graficos.definir_tema(escuro);
      mostrar_perfis();
    },
    ao_mudar_escala_do_artigo() {
      graficos.atualizar();
    },
  };
}
