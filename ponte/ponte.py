"""A ponte de referência: liga motores em Python ao simulador, pelo protocolo de PROTOCOLO.md.

Um motor é qualquer objeto com as mesmas peças de um modelo em TypeScript:

    descricao                dict: nome, parametros, paineis, passos, legenda, graficos, rotulos... (dado puro)
    criar(valores, semente)  devolve o estado do mundo no passo 0
    passo(estado, valores)   avança o estado um passo
    retrato(estado)          dict: mundo, forma, tamanho, fundo, os vetores x, y, cor, marca, angulo, ligacoes
                             e, se quiser, atributos: [{"nome", "valores", "nomes"?}] para a ficha de cada agente
    series(estado)           dict: os números dos gráficos, pelo nome
    rotulo(t)                (opcional) o que o relógio mostra no passo t

Uso, num arquivo ao lado deste:

    from ponte import servir
    servir({"meu_modelo": MeuMotor()})

e, no navegador, a página do simulador com `?motor=ws://localhost:8765`.

Limites: atende só a esta máquina (127.0.0.1) e a páginas abertas de localhost, salvo `origens`;
calcula um pedido de cada vez, e um `criar` demorado segura os demais.
"""
import asyncio
import json
import re
import struct

import numpy as np
from websockets.asyncio.server import serve

VERSAO = 1
# O tipo de cada vetor do retrato é fixo pelo nome (PROTOCOLO.md); números em little-endian
VETORES = {"x": "<f4", "y": "<f4", "cor": "<u4", "marca": "u1", "angulo": "<f4", "ligacoes": "<u4"}
LOCAL = re.compile(r"https?://(localhost|127\.0\.0\.1)(:\d+)?")


def gravar_quadro(quadro):
    """O quadro no formato binário: [4 bytes: tamanho do cabeçalho][cabeçalho JSON][vetores], cada parte num múltiplo de 4."""
    blocos, paineis = [], []
    for painel in quadro["paineis"]:
        retrato = {k: v for k, v in painel["retrato"].items() if k not in VETORES and k != "atributos"}
        retrato["vetores"] = {}
        for nome, tipo in VETORES.items():
            if painel["retrato"].get(nome) is not None:
                dados = np.ascontiguousarray(painel["retrato"][nome], dtype=tipo).tobytes()
                retrato["vetores"][nome] = len(dados) // np.dtype(tipo).itemsize
                blocos.append(dados)
        if painel["retrato"].get("atributos"):  # depois dos vetores, na ordem da lista, em ponto flutuante de 32 bits
            retrato["atributos"] = []
            for atributo in painel["retrato"]["atributos"]:
                dados = np.ascontiguousarray(atributo["valores"], dtype="<f4").tobytes()
                retrato["atributos"].append({**{k: v for k, v in atributo.items() if k != "valores"}, "n": len(dados) // 4})
                blocos.append(dados)
        paineis.append({"series": painel["series"], "retrato": retrato})
    cabecalho = json.dumps({**quadro, "paineis": paineis}, ensure_ascii=False).encode("utf-8")
    partes = [struct.pack("<I", len(cabecalho)), cabecalho, bytes(-(4 + len(cabecalho)) % 4)]
    for bloco in blocos:
        partes += [bloco, bytes(-len(bloco) % 4)]
    return b"".join(partes)


def conferir_valores(descricao, valores):
    """Recusa valores que a descrição não prevê: a ponte recebe pedidos de fora e não confia neles."""
    parametros = descricao["parametros"]
    if not isinstance(valores, dict) or set(valores) != set(parametros):
        raise ValueError(f"os valores têm de trazer exatamente os parâmetros {sorted(parametros)}")
    passos = descricao.get("passos", float("inf"))
    for nome, p in parametros.items():
        v = valores[nome]
        if p["tipo"] == "chave":
            if not isinstance(v, bool):
                raise ValueError(f"{nome} tem de ser verdadeiro ou falso")
        elif p["tipo"] == "formula":  # o motor é que lê a fórmula; nunca passe este texto a eval()
            if not isinstance(v, str) or len(v) > 300:
                raise ValueError(f"{nome} tem de ser uma fórmula de até 300 letras")
        elif p["tipo"] == "escolha":
            if not isinstance(v, str) or v not in p["opcoes"]:
                raise ValueError(f"{nome} tem de ser uma destas: {', '.join(p['opcoes'])}")
        elif p["tipo"] == "momentos":
            if not isinstance(v, list) or not all(type(t) is int and 0 <= t <= passos for t in v):
                raise ValueError(f"{nome} tem de ser uma lista de passos de 0 a {passos}")
        elif isinstance(v, bool) or not isinstance(v, (int, float)) or not p["min"] <= v <= p["max"]:
            raise ValueError(f"{nome} tem de ser um número de {p['min']} a {p['max']}")


class Rodada:
    """Os mundos dos painéis de um motor, criados com a mesma semente e avançando juntos."""

    def __init__(self, motor, valores, semente, geracao):
        self.motor, self.geracao, self.t = motor, geracao, 0
        paineis = motor.descricao.get("paineis") or [{"nome": "", "fixa": {}}]
        self.mundos = []
        for painel in paineis:
            do_painel = {**valores, **painel["fixa"]}
            self.mundos.append((motor.criar(do_painel, semente), do_painel))

    @property
    def terminou(self):
        passos = self.motor.descricao.get("passos")
        return passos is not None and self.t >= passos

    def passo(self):
        for estado, valores in self.mundos:
            self.motor.passo(estado, valores)
        self.t += 1

    def quadro(self):
        rotulo = self.motor.rotulo(self.t) if hasattr(self.motor, "rotulo") else f"passo {self.t}"
        return {"tipo": "quadro", "geracao": self.geracao, "t": self.t, "rotulo": rotulo, "fim": self.terminou,
                "paineis": [{"retrato": self.motor.retrato(e), "series": self.motor.series(e)} for e, _ in self.mundos]}


async def atender(ligacao, motores):
    """Uma ligação é uma tela (ou um vídeo sendo gravado): tem a sua própria rodada."""
    rodada = None
    async for mensagem in ligacao:
        try:
            pedido = json.loads(mensagem)
            tipo = pedido.get("tipo")
            if tipo == "listar":
                modelos = {nome: motor.descricao for nome, motor in motores.items()}
                await ligacao.send(json.dumps({"tipo": "modelos", "versao": VERSAO, "modelos": modelos}, ensure_ascii=False))
                continue
            if tipo == "reiniciar":
                motor = motores.get(pedido.get("modelo"))
                if motor is None:
                    raise ValueError(f"modelo desconhecido: {pedido.get('modelo')!r}")
                semente, geracao = pedido.get("semente"), pedido.get("geracao")
                if type(semente) is not int or not 0 <= semente <= 0xFFFFFFFF or type(geracao) is not int:
                    raise ValueError("a semente tem de ser um inteiro de 0 a 4294967295, e a geração, um inteiro")
                conferir_valores(motor.descricao, pedido.get("valores"))
                rodada = Rodada(motor, pedido["valores"], semente, geracao)
            elif tipo == "passo":
                if rodada is None or pedido.get("geracao") != rodada.geracao or rodada.terminou:
                    continue  # pedido de uma rodada antiga, ou depois do fim: fica sem resposta
                rodada.passo()
            else:
                raise ValueError(f"pedido desconhecido: {tipo!r}")
            await ligacao.send(gravar_quadro(rodada.quadro()))
        except (ValueError, KeyError, TypeError, AttributeError) as erro:
            await ligacao.send(json.dumps({"tipo": "erro", "mensagem": str(erro)}, ensure_ascii=False))


async def _servir(motores, porta, origens):
    aceitas = [None, LOCAL, *origens]  # None: programas que não são páginas (os testes, por exemplo)
    # sem compactação: na mesma máquina ela só gasta processador; pedidos são pequenos, daí o max_size
    async with serve(lambda ligacao: atender(ligacao, motores), "127.0.0.1", porta, origins=aceitas,
                     compression=None, max_size=1 << 16):
        print(f"ponte em ws://127.0.0.1:{porta} com os modelos: {', '.join(motores)}", flush=True)
        await asyncio.get_running_loop().create_future()  # até interromperem


def servir(motores, porta=8765, origens=()):
    """Atende ao simulador até ser interrompida (Ctrl+C).

    motores: dict de identificador para motor. origens: endereços de página aceitos além de
    localhost (por exemplo "https://usuario.github.io"), para usar a página publicada com um
    motor desta máquina.
    """
    try:
        asyncio.run(_servir(motores, porta, origens))
    except KeyboardInterrupt:
        pass
