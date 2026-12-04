/**
 * Uma rodada de um modelo em TypeScript: os mundos dos painéis, criados com a mesma semente e
 * avançando juntos. É quem responde aos pedidos de quadro, no operário do navegador e nos testes.
 */
import type { Modelo, Retrato, Valores } from "./contrato.ts";
import type { Quadro } from "./protocolo.ts";
import { Sorteio } from "./sorteio.ts";

/** Acima deste número de agentes, a ficha de cada um não acompanha o quadro: pesaria mais que o desenho. */
export const MAXIMO_COM_FICHA = 5000;

/** O retrato dos quadros sem desenho: nenhum agente. */
const VAZIO: Retrato = { mundo: [0, 0, 1, 1], forma: "circulo", tamanho: 1, x: new Float32Array(0), y: new Float32Array(0), cor: new Uint32Array(0) };

export class Rodada {
  private modelo: Modelo<any>;
  private geracao: number;
  private mundos: { estado: unknown; valores: Valores; sorteio: Sorteio }[];
  private t = 0;
  private sem_desenho: boolean;

  /** Com `sem_desenho`, o quadro traz só as séries: o modelo não é desenhado. */
  constructor(modelo: Modelo<any>, valores: Valores, semente: number, geracao = 0, sem_desenho = false) {
    this.modelo = modelo;
    this.geracao = geracao;
    this.sem_desenho = sem_desenho;
    this.mundos = (modelo.paineis ?? [{ nome: "", fixa: {} }]).map((painel) => {
      const do_painel = { ...valores, ...painel.fixa }, sorteio = new Sorteio(semente);
      return { estado: modelo.criar(do_painel, sorteio), valores: do_painel, sorteio };
    });
  }

  /** A rodada chegou ao último passo do modelo (nunca, se o modelo não tem fim). */
  get terminou(): boolean {
    return this.modelo.passos !== undefined && this.t >= this.modelo.passos;
  }

  /** Avança todos os painéis um passo. Depois do fim, não faz nada. */
  passo(): void {
    if (this.terminou) return;
    for (const m of this.mundos) this.modelo.passo(m.estado, m.valores, m.sorteio);
    this.t++;
  }

  /** Os números dos gráficos no passo atual, por painel, com os valores que cada painel usou. Não desenha nada. */
  series(): { valores: Valores; series: Record<string, number> }[] {
    return this.mundos.map((m) => ({ valores: m.valores, series: this.modelo.series(m.estado) }));
  }

  /** O quadro do passo atual. Os vetores podem ser os do próprio estado: copie antes de avançar. */
  quadro(): Quadro {
    const { modelo, t } = this;
    return {
      tipo: "quadro", geracao: this.geracao, t, rotulo: modelo.rotulo_do_passo?.(t) ?? `passo ${t}`, fim: this.terminou,
      paineis: this.mundos.map((m) => {
        if (this.sem_desenho) return { retrato: VAZIO, series: modelo.series(m.estado) };
        const retrato: Retrato = modelo.retrato(m.estado);
        if (retrato.x.length > MAXIMO_COM_FICHA) delete retrato.atributos;
        return { retrato, series: modelo.series(m.estado) };
      }),
    };
  }
}
