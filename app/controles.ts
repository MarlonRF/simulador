/**
 * Os controles dos parâmetros, montados a partir da descrição do modelo: um bloco por grupo, e em
 * cada bloco um controle por parâmetro, conforme o tipo (número, chave, momentos, fórmula, escolha).
 */
import type { Parametro, Valores } from "../nucleo/contrato.ts";
import { compilar } from "../nucleo/formula.ts";
import type { Descricao } from "../nucleo/protocolo.ts";

let proximo_id = 0;

/** Um "?" que mostra a explicação ao apontar para ele ou ao chegar nele pelo teclado. */
export function selo_de_ajuda(texto: string): HTMLElement {
  const selo = document.createElement("span");
  selo.className = "ajuda";
  selo.textContent = "?";
  selo.tabIndex = 0;
  selo.dataset.ajuda = texto;
  selo.setAttribute("role", "note");
  selo.setAttribute("aria-label", texto);
  return selo;
}

/**
 * Monta os controles dentro de `caixa`. Cada mudança válida altera `valores` e chama `ao_mudar`.
 * Os parâmetros que os painéis fixam ficam de fora.
 */
export function montar_controles(caixa: HTMLElement, modelo: Descricao, valores: Valores, ao_mudar: () => void): void {
  const fixos = new Set((modelo.paineis ?? []).flatMap((p) => Object.keys(p.fixa)));
  const grupos = new Map<string, HTMLElement>();
  caixa.replaceChildren();
  for (const [nome, p] of Object.entries(modelo.parametros)) {
    if (fixos.has(nome)) continue;
    const titulo = p.grupo ?? "Parâmetros";
    let grupo = grupos.get(titulo);
    if (!grupo) {
      grupo = caixa.appendChild(document.createElement("details"));
      grupo.className = "grupo";
      (grupo as HTMLDetailsElement).open = grupos.size === 0; // só o primeiro bloco começa aberto
      grupo.appendChild(document.createElement("summary")).textContent = titulo;
      grupos.set(titulo, grupo);
    }
    grupo.append(controle(nome, p, modelo, valores, ao_mudar));
  }
}

function controle(nome: string, p: Parametro, modelo: Descricao, valores: Valores, ao_mudar: () => void): HTMLElement {
  const id = `parametro_${proximo_id++}`;
  if (p.tipo === "chave") {
    const caixa = document.createElement("div"), rotulo = caixa.appendChild(document.createElement("label")), entrada = document.createElement("input");
    caixa.className = "controle chave";
    entrada.type = "checkbox";
    entrada.checked = valores[nome] as boolean;
    entrada.addEventListener("change", () => { valores[nome] = entrada.checked; ao_mudar(); });
    rotulo.append(entrada, p.rotulo);
    if (p.ajuda) caixa.append(selo_de_ajuda(p.ajuda));
    return caixa;
  }
  const caixa = document.createElement("div"), topo = caixa.appendChild(document.createElement("div")), rotulo = topo.appendChild(document.createElement("label"));
  caixa.className = "controle";
  topo.className = "topo";
  rotulo.htmlFor = id;
  rotulo.textContent = p.rotulo;
  if (p.ajuda) topo.append(selo_de_ajuda(p.ajuda));

  if (p.tipo === "numero") {
    const par = caixa.appendChild(document.createElement("div")), barra = document.createElement("input"), campo = document.createElement("input");
    par.className = "numero";
    for (const entrada of [barra, campo]) {
      entrada.min = String(p.min);
      entrada.max = String(p.max);
      entrada.step = String(p.passo);
      entrada.value = String(valores[nome]);
    }
    barra.type = "range";
    barra.id = id;
    campo.type = "number";
    campo.setAttribute("aria-label", `${p.rotulo}: valor exato`);
    const mudar = (valor: number, outro: HTMLInputElement) => {
      if (!Number.isFinite(valor)) return;
      valores[nome] = Math.min(p.max, Math.max(p.min, valor));
      outro.value = String(valores[nome]);
      ao_mudar();
    };
    barra.addEventListener("input", () => mudar(barra.valueAsNumber, campo));
    campo.addEventListener("change", () => { mudar(campo.valueAsNumber, barra); campo.value = String(valores[nome]); });
    par.append(barra, campo);
  } else if (p.tipo === "momentos") {
    // uma caixa por passo: ligada, o evento acontece naquele passo
    const fileira = caixa.appendChild(document.createElement("div")), marcados = new Set(valores[nome] as number[]);
    fileira.className = "momentos";
    fileira.id = id;
    fileira.setAttribute("role", "group");
    const gravar = () => { valores[nome] = [...marcados].sort((a, b) => a - b); ao_mudar(); };
    const botoes = Array.from({ length: (modelo.passos ?? 0) + 1 }, (_, t) => {
      const botao = fileira.appendChild(document.createElement("button"));
      botao.type = "button";
      botao.textContent = String(t);
      botao.title = modelo.rotulos?.[t] ?? `passo ${t}`;
      botao.setAttribute("aria-pressed", String(marcados.has(t)));
      botao.addEventListener("click", () => {
        if (!marcados.delete(t)) marcados.add(t);
        botao.setAttribute("aria-pressed", String(marcados.has(t)));
        gravar();
      });
      return botao;
    });
    const atalhos = caixa.appendChild(document.createElement("div"));
    atalhos.className = "atalhos";
    for (const [texto, todos] of [["nenhum", false], ["todos", true]] as const) {
      const botao = atalhos.appendChild(document.createElement("button"));
      botao.type = "button";
      botao.textContent = texto;
      botao.addEventListener("click", () => {
        marcados.clear();
        botoes.forEach((b, t) => { if (todos) marcados.add(t); b.setAttribute("aria-pressed", String(todos)); });
        gravar();
      });
    }
  } else if (p.tipo === "escolha") {
    const lista = caixa.appendChild(document.createElement("select"));
    lista.id = id;
    for (const [valor, texto] of Object.entries(p.opcoes)) lista.add(new Option(texto, valor));
    lista.value = valores[nome] as string;
    lista.addEventListener("change", () => { valores[nome] = lista.value; ao_mudar(); });
  } else {
    const campo = caixa.appendChild(document.createElement("input")), erro = document.createElement("p"), nomes = Object.keys(p.variaveis);
    campo.type = "text";
    campo.id = id;
    campo.className = "formula";
    campo.spellcheck = false;
    campo.value = valores[nome] as string;
    erro.className = "erro";
    erro.setAttribute("role", "alert");
    erro.hidden = true;
    const conferir = () => {
      try {
        // além de ler a fórmula, calcula um exemplo: uma conta que não dá número é recusada
        if (!Number.isFinite(compilar(campo.value, nomes)(nomes.map(() => 0.5)))) throw new Error("a conta não dá um número (divisão por zero?)");
        erro.hidden = true;
        campo.removeAttribute("aria-invalid");
        valores[nome] = campo.value;
        ao_mudar();
      } catch (problema) {
        erro.textContent = `Fórmula recusada: ${problema instanceof Error ? problema.message : problema}. Vale a anterior.`;
        erro.hidden = false;
        campo.setAttribute("aria-invalid", "true");
      }
    };
    campo.addEventListener("change", conferir);
    if (p.prontas?.length) {
      const prontas = caixa.appendChild(document.createElement("select"));
      prontas.setAttribute("aria-label", `${p.rotulo}: fórmulas prontas`);
      prontas.innerHTML = `<option value="">fórmulas prontas…</option>` + p.prontas.map((f, k) => `<option value="${k}">${f.rotulo}</option>`).join("");
      prontas.addEventListener("change", () => {
        if (prontas.value === "") return;
        campo.value = p.prontas![Number(prontas.value)].formula;
        prontas.value = "";
        conferir();
      });
    }
    const ajuda = caixa.appendChild(document.createElement("p"));
    ajuda.className = "nota";
    ajuda.textContent = Object.entries(p.variaveis).map(([v, significado]) => `${v}: ${significado}`).join("; ") + ". O resultado fica entre 0 e 1.";
    caixa.append(erro);
  }
  return caixa;
}
