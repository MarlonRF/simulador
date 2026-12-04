/**
 * As fontes de quadros. A tela e o vídeo falam só com uma `Fonte`; quem simula atrás dela é
 * indiferente. Há duas: o operário com os modelos em TypeScript e um motor externo, por WebSocket.
 */
import { VERSAO, ler_quadro } from "../nucleo/protocolo.ts";
import type { Descricao, Lista, PedidoDeQuadro, Quadro } from "../nucleo/protocolo.ts";

export interface Fonte {
  /** De onde vêm os quadros, para mostrar na tela; vazio para os modelos do próprio aplicativo. */
  readonly origem: string;
  /** Os modelos que a fonte oferece. Rejeita se a fonte não responder ou falar outra versão do protocolo. */
  listar(): Promise<Record<string, Descricao>>;
  /** Pede um quadro. A resposta chega em `ao_receber`; um passo pedido depois do fim fica sem resposta. */
  pedir(pedido: PedidoDeQuadro): void;
  ao_receber: (quadro: Quadro) => void;
  /** Chamada quando a fonte falha depois de aberta (a ligação caiu, veio um quadro inválido). */
  ao_falhar: (mensagem: string) => void;
  fechar(): void;
}

function conferir(lista: Lista): Record<string, Descricao> {
  if (lista.versao !== VERSAO) throw new Error(`o motor fala a versão ${lista.versao} do protocolo, e este aplicativo fala a ${VERSAO}`);
  return lista.modelos;
}

class FonteOperario implements Fonte {
  readonly origem = "";
  ao_receber: (quadro: Quadro) => void = () => {};
  ao_falhar: (mensagem: string) => void = () => {};
  private operario = new Worker(new URL("./simulacao.worker.ts", import.meta.url), { type: "module" });
  private lista: (lista: Lista) => void = () => {};

  constructor() {
    this.operario.onmessage = (evento: MessageEvent<Lista | Quadro>) => {
      if (evento.data.tipo === "modelos") this.lista(evento.data);
      else this.ao_receber(evento.data);
    };
    this.operario.onerror = (erro) => this.ao_falhar(erro.message);
  }

  listar(): Promise<Record<string, Descricao>> {
    return new Promise((resolver) => {
      this.lista = (lista) => resolver(conferir(lista));
      this.operario.postMessage({ tipo: "listar" });
    });
  }

  pedir(pedido: PedidoDeQuadro): void {
    this.operario.postMessage(pedido);
  }

  fechar(): void {
    this.operario.terminate();
  }
}

/** Um motor externo atrás de uma ponte WebSocket: pedidos em JSON, quadros em binário. */
class FonteRemota implements Fonte {
  readonly origem: string;
  ao_receber: (quadro: Quadro) => void = () => {};
  ao_falhar: (mensagem: string) => void = () => {};
  private ligacao: WebSocket;
  private aberta: Promise<void>;
  private lista: (lista: Lista) => void = () => {};

  constructor(endereco: string) {
    this.origem = endereco;
    this.ligacao = new WebSocket(endereco);
    this.ligacao.binaryType = "arraybuffer";
    this.aberta = new Promise((resolver, rejeitar) => {
      this.ligacao.onopen = () => {
        // só uma ligação que chegou a abrir "cai"; a que nunca abriu é falha de `listar`
        this.ligacao.onclose = () => this.ao_falhar(`a ligação com o motor em ${endereco} caiu`);
        resolver();
      };
      this.ligacao.onerror = () => rejeitar(new Error(`não consegui ligar ao motor em ${endereco}`));
    });
    this.aberta.catch(() => {}); // quem trata a falha é quem chama `listar`
    this.ligacao.onmessage = (evento: MessageEvent<string | ArrayBuffer>) => {
      try {
        if (typeof evento.data !== "string") return this.ao_receber(ler_quadro(evento.data));
        const mensagem = JSON.parse(evento.data);
        if (mensagem.tipo === "modelos") this.lista(mensagem);
        else this.ao_falhar(`o motor respondeu: ${mensagem.mensagem ?? evento.data}`);
      } catch (erro) {
        this.ao_falhar(`resposta inválida do motor: ${erro instanceof Error ? erro.message : erro}`);
      }
    };
  }

  async listar(): Promise<Record<string, Descricao>> {
    await this.aberta;
    return new Promise((resolver, rejeitar) => {
      this.lista = (lista) => { try { resolver(conferir(lista)); } catch (erro) { rejeitar(erro); } };
      this.ligacao.send(JSON.stringify({ tipo: "listar" }));
    });
  }

  pedir(pedido: PedidoDeQuadro): void {
    void this.aberta.then(() => this.ligacao.send(JSON.stringify(pedido)));
  }

  fechar(): void {
    this.ligacao.onclose = null;
    this.ligacao.close();
  }
}

/**
 * Abre a fonte que o endereço da página pede: com `?motor=ws://localhost:8765`, o motor externo
 * nesse endereço; sem isso, os modelos em TypeScript do próprio aplicativo.
 */
export function abrir_fonte(): Fonte {
  const motor = new URLSearchParams(location.search).get("motor");
  return motor ? new FonteRemota(motor) : new FonteOperario();
}
