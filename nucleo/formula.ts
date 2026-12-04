/**
 * Fórmulas digitadas na tela, como `c0 * (1 - n * q)`. A escrita é a das contas em Python:
 * `+ - * / **`, parênteses e as funções min, max, exp, log, sqrt e abs. Só contas: o texto é
 * lido por este arquivo, nunca executado como código, e por isso pode vir de qualquer lugar.
 */

const FUNCOES: Record<string, (...valores: number[]) => number> = {
  min: Math.min, max: Math.max, exp: Math.exp, log: Math.log, sqrt: Math.sqrt, abs: Math.abs,
};

type Conta = (valores: number[]) => number;

/**
 * Compila a fórmula e devolve uma função dos valores das variáveis, na ordem de `variaveis`.
 * Lança um erro, com a explicação em português, se o texto não for uma conta válida.
 */
export function compilar(texto: string, variaveis: string[]): Conta {
  const partes = texto.match(/\s+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_]\w*|\*\*|[-+*/(),]|./g) ?? [];
  const simbolos = partes.filter((p) => p.trim() !== "");
  let i = 0;
  const falha = (mensagem: string): never => { throw new Error(mensagem); };
  const exigir = (simbolo: string) => (simbolos[i] === simbolo ? i++ : falha(`esperava "${simbolo}" ${simbolos[i] ? `antes de "${simbolos[i]}"` : "no fim"}`));

  // soma e subtração
  function expressao(): Conta {
    let esquerda = produto();
    while (simbolos[i] === "+" || simbolos[i] === "-") {
      const mais = simbolos[i++] === "+", a = esquerda, b = produto();
      esquerda = mais ? (v) => a(v) + b(v) : (v) => a(v) - b(v);
    }
    return esquerda;
  }
  function produto(): Conta {
    let esquerda = sinal();
    while (simbolos[i] === "*" || simbolos[i] === "/") {
      const vezes = simbolos[i++] === "*", a = esquerda, b = sinal();
      esquerda = vezes ? (v) => a(v) * b(v) : (v) => a(v) / b(v);
    }
    return esquerda;
  }
  function sinal(): Conta {
    if (simbolos[i] === "-") { i++; const a = sinal(); return (v) => -a(v); }
    if (simbolos[i] === "+") { i++; return sinal(); }
    return potencia();
  }
  // como no Python, -2 ** 2 é -4 e 2 ** 3 ** 2 é 2 ** 9
  function potencia(): Conta {
    const base = atomo();
    if (simbolos[i] !== "**") return base;
    i++;
    const expoente = sinal();
    return (v) => base(v) ** expoente(v);
  }
  function atomo(): Conta {
    const s = simbolos[i++];
    if (s === undefined) return falha("a fórmula termina no meio de uma conta");
    if (s === "(") { const dentro = expressao(); exigir(")"); return dentro; }
    if (/^[\d.]/.test(s)) {
      const numero = Number(s);
      return Number.isFinite(numero) ? () => numero : falha(`"${s}" não é um número`);
    }
    if (/^[A-Za-z_]/.test(s)) {
      if (simbolos[i] === "(") {
        const funcao = FUNCOES[s] ?? falha(`não conheço a função "${s}"; há ${Object.keys(FUNCOES).join(", ")}`);
        i++;
        const argumentos = [expressao()];
        while (simbolos[i] === ",") { i++; argumentos.push(expressao()); }
        exigir(")");
        return (v) => funcao(...argumentos.map((a) => a(v)));
      }
      const posicao = variaveis.indexOf(s);
      return posicao >= 0 ? (v) => v[posicao] : falha(`não conheço "${s}"; as variáveis são ${variaveis.join(", ")}`);
    }
    return falha(`não entendi "${s}"`);
  }

  if (simbolos.length === 0) falha("a fórmula está vazia");
  const conta = expressao();
  if (i < simbolos.length) falha(simbolos[i] === "^" ? 'para potência, use "**"' : `sobrou "${simbolos[i]}" depois do fim da conta`);
  return conta;
}

/** O valor cortado entre 0 e 1; se a conta não deu um número (divisão por zero), fica o valor anterior. */
export function entre_0_e_1(valor: number, anterior: number): number {
  return Number.isFinite(valor) ? Math.min(1, Math.max(0, valor)) : anterior;
}
