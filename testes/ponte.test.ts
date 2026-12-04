/**
 * A fronteira com motores externos, de ponta a ponta: sobe a ponte em Python com o modelo original
 * da vila e exige dela, pela rede, o mesmo desenho e as mesmas contas do modelo em TypeScript.
 * Precisa de python3 com `websockets` e numpy; sem eles, o teste é pulado.
 *
 * O motor em Python tem menos controles e menos séries que o modelo em TypeScript: o teste
 * compara o que os dois têm em comum.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { after, before, test } from "node:test";
import { vila } from "../modelos/vila.ts";
import { valores_iniciais } from "../nucleo/contrato.ts";
import type { Valores } from "../nucleo/contrato.ts";
import { VERSAO, descrever, ler_quadro } from "../nucleo/protocolo.ts";
import type { Descricao, Pedido, Quadro } from "../nucleo/protocolo.ts";
import { Rodada } from "../nucleo/rodada.ts";

const PORTA = 8799, EM_COMUM = ["protegidas (famílias)", "atingidas (famílias)"];
let ponte: ChildProcess | null = null, ligacao: WebSocket | null = null, motivo = "";

/** Envia um pedido e devolve a resposta seguinte: texto vira JSON, binário vira quadro. */
function pedir(pedido: Pedido | object): Promise<any> {
  return new Promise((resolver) => {
    ligacao!.onmessage = (evento) => resolver(typeof evento.data === "string" ? JSON.parse(evento.data) : ler_quadro(evento.data));
    ligacao!.send(JSON.stringify(pedido));
  });
}

/** Os valores que o motor em Python recebe: só os dos controles que ele tem. */
async function valores_do_python(mudancas: Valores = {}): Promise<Valores> {
  const descricao: Descricao = (await pedir({ tipo: "listar" })).modelos.vila;
  return { ...valores_iniciais(descricao), ...mudancas };
}

before(async () => {
  const pronta = await new Promise<boolean>((resolver) => {
    ponte = spawn("python3", ["ponte/exemplo_vila.py", "--porta", String(PORTA)], { cwd: new URL("..", import.meta.url) });
    let erros = "";
    ponte.stdout!.on("data", (texto) => { if (String(texto).includes("ws://")) resolver(true); });
    ponte.stderr!.on("data", (texto) => { erros += texto; });
    ponte.on("error", (erro) => { motivo = `python3 não rodou: ${erro.message}`; resolver(false); });
    ponte.on("exit", () => { motivo ||= `a ponte não subiu: ${erros.trim().split("\n").pop()}`; resolver(false); });
  });
  if (!pronta) return;
  ligacao = new WebSocket(`ws://127.0.0.1:${PORTA}`);
  ligacao.binaryType = "arraybuffer";
  await new Promise((resolver, rejeitar) => { ligacao!.onopen = resolver; ligacao!.onerror = rejeitar; });
});

after(() => {
  ligacao?.close();
  ponte?.kill();
});

test("a ponte lista a vila, e o que ela descreve bate com o modelo em TypeScript", async (t) => {
  if (!ligacao) return t.skip(motivo);
  const lista = await pedir({ tipo: "listar" }), python: Descricao = lista.modelos.vila, ts = descrever(vila);
  assert.equal(lista.versao, VERSAO);
  for (const [nome, parametro] of Object.entries(python.parametros)) { // o exemplo em Python não traz os textos de ajuda
    const { ajuda: _, ...sem_ajuda } = ts.parametros[nome];
    assert.deepStrictEqual(parametro, sem_ajuda, `o controle ${nome}`);
  }
  for (const campo of ["nome", "paineis", "passos", "passos_por_marca", "legenda", "monitores", "rotulos"] as const) {
    assert.deepStrictEqual(python[campo], ts[campo], campo);
  }
});

for (const [semente, mudancas] of [[18, {}], [5, { lado: 20, antecedencia: 8, alcance_alerta: 0.5, parentes: false }],
                                   [2, { vista: 80, banda: 0.05, repassa: true }], [4, { cheia: false, alcance_alerta: 0.6 }]] as const) {
  test(`o motor em Python manda o mesmo desenho e as mesmas contas do modelo em TypeScript (semente ${semente}, ${JSON.stringify(mudancas)})`, async (t) => {
    if (!ligacao) return t.skip(motivo);
    const valores = await valores_do_python(mudancas), rodada = new Rodada(vila, { ...valores_iniciais(vila), ...mudancas }, semente, 7);
    for (let passo = 0; passo <= vila.passos!; passo++) {
      if (passo > 0) rodada.passo();
      const recebido: Quadro = await pedir(passo === 0 ? { tipo: "reiniciar", geracao: 7, modelo: "vila", valores, semente } : { tipo: "passo", geracao: 7 });
      const esperado = rodada.quadro();
      assert.deepStrictEqual([recebido.tipo, recebido.geracao, recebido.t, recebido.rotulo, recebido.fim], ["quadro", 7, esperado.t, esperado.rotulo, esperado.fim]);
      esperado.paineis.forEach((painel, k) => {
        const { atributos: fichas_do_python, ...desenho_do_python } = recebido.paineis[k].retrato, { atributos: fichas, ...desenho } = painel.retrato;
        assert.deepStrictEqual(desenho_do_python, desenho, `desenho do painel ${k} no passo ${passo}`);
        for (const serie of EM_COMUM) assert.equal(recebido.paineis[k].series[serie], painel.series[serie], `${serie} no passo ${passo}`);
        // a ficha do Python tem menos colunas; as que ela tem são iguais às do modelo em TypeScript
        assert.equal(fichas_do_python!.length, 6);
        for (const coluna of fichas_do_python!) assert.deepStrictEqual(coluna, fichas!.find((a) => a.nome === coluna.nome), `ficha: ${coluna.nome}`);
      });
    }
  });
}

test("a ponte recusa pedidos fora do que a descrição prevê", async (t) => {
  if (!ligacao) return t.skip(motivo);
  const valores = await valores_do_python();
  for (const pedido of [
    { tipo: "reiniciar", geracao: 1, modelo: "vila", valores: { ...valores, lado: 1e9 }, semente: 1 },
    { tipo: "reiniciar", geracao: 1, modelo: "vila", valores: { ...valores, social: "sim" }, semente: 1 },
    { tipo: "reiniciar", geracao: 1, modelo: "vila", valores: { ...valores, a_mais: 1 }, semente: 1 },
    { tipo: "reiniciar", geracao: 1, modelo: "outro", valores, semente: 1 },
    { tipo: "reiniciar", geracao: 1, modelo: "vila", valores, semente: -1 },
    { tipo: "apagar tudo" },
  ]) {
    assert.equal((await pedir(pedido)).tipo, "erro", JSON.stringify(pedido));
  }
});
