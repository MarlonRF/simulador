/**
 * Busca de vizinhos num mundo quadrado cujas bordas se emendam (quem sai por um lado entra pelo
 * outro). O mundo é repartido em células com pelo menos o tamanho do raio: os vizinhos de um
 * agente só podem estar na célula dele e nas 8 em volta. Assim o custo de um passo cresce com o
 * número de agentes, e não com o quadrado dele.
 */
export class Celulas {
  readonly lado: number;
  readonly raio: number;
  private nc: number; // células por lado
  private inicio: Int32Array; // onde começam, em `itens`, os agentes de cada célula
  private itens: Int32Array; // os agentes, agrupados por célula
  private celula: Int32Array; // a célula de cada agente
  /** Os vizinhos achados pela última chamada de `vizinhos`: valem as primeiras posições, até a contagem devolvida. */
  readonly perto: Int32Array;

  /** `lado` é o tamanho do mundo, `raio` a distância máxima entre vizinhos e `n` o número de agentes. */
  constructor(lado: number, raio: number, n: number) {
    this.lado = lado;
    this.raio = raio;
    this.nc = Math.max(1, Math.floor(lado / raio));
    this.inicio = new Int32Array(this.nc * this.nc + 1);
    this.itens = new Int32Array(n);
    this.celula = new Int32Array(n);
    this.perto = new Int32Array(n);
  }

  /** Reparte os agentes nas células. Chame a cada passo, antes de `vizinhos`. As posições ficam em [0, lado]. */
  montar(x: ArrayLike<number>, y: ArrayLike<number>): void {
    const { nc, inicio, itens, celula, lado } = this, n = itens.length;
    inicio.fill(0);
    for (let i = 0; i < n; i++) {
      const cx = Math.min(nc - 1, Math.floor((x[i] / lado) * nc)), cy = Math.min(nc - 1, Math.floor((y[i] / lado) * nc));
      celula[i] = cy * nc + cx;
      inicio[celula[i] + 1]++;
    }
    for (let c = 0; c < nc * nc; c++) inicio[c + 1] += inicio[c];
    const proximo = inicio.slice(0, nc * nc);
    for (let i = 0; i < n; i++) itens[proximo[celula[i]]++] = i;
  }

  /**
   * Acha os agentes a até `raio` do agente i, o próprio i incluído. Grava os índices em `perto` e
   * devolve quantos são. (Um vetor reaproveitado, e não uma função por vizinho, porque este é o
   * laço mais quente de um modelo com muitos agentes.)
   */
  vizinhos(x: ArrayLike<number>, y: ArrayLike<number>, i: number): number {
    const { nc, inicio, itens, lado, perto } = this, raio2 = this.raio * this.raio, meio = lado / 2;
    const xi = x[i], yi = y[i];
    let quantos = 0;
    const cx = this.celula[i] % nc, cy = (this.celula[i] - cx) / nc;
    // com menos de 3 células por lado, as "8 em volta" se repetiriam: percorre todas uma vez
    const de = nc >= 3 ? -1 : 0, ate = nc >= 3 ? 1 : nc - 1;
    for (let a = de; a <= ate; a++) {
      const linha = nc >= 3 ? (cy + a + nc) % nc : a;
      for (let b = de; b <= ate; b++) {
        const c = linha * nc + (nc >= 3 ? (cx + b + nc) % nc : b);
        for (let k = inicio[c]; k < inicio[c + 1]; k++) {
          const j = itens[k];
          let dx = x[j] - xi, dy = y[j] - yi;
          if (dx > meio) dx -= lado; else if (dx < -meio) dx += lado; // o caminho mais curto pode cruzar a borda
          if (dy > meio) dy -= lado; else if (dy < -meio) dy += lado;
          if (dx * dx + dy * dy <= raio2) perto[quantos++] = j;
        }
      }
    }
    return quantos;
  }
}
