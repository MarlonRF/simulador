# Protocolo entre a tela e um motor (versão 1)

Este documento é para quem vai ligar ao simulador um motor que não é um modelo em TypeScript: um modelo em Python, no Mesa, no FLAME GPU ou em outra ferramenta. A tela não sabe quem simula. Ela só troca as mensagens descritas aqui.

Para motores em Python existe uma ponte pronta, [ponte/ponte.py](ponte/ponte.py), que já fala este protocolo. Nesse caso basta escrever o motor; veja [ponte/exemplo_vila.py](ponte/exemplo_vila.py). O resto deste documento interessa a quem for escrever uma ponte em outra linguagem.

A definição que vale é o código: [nucleo/protocolo.ts](nucleo/protocolo.ts) e [nucleo/contrato.ts](nucleo/contrato.ts).

## Transporte

Uma ligação WebSocket. A tela abre a ligação no endereço dado em `?motor=ws://...`. Cada ligação tem a sua própria rodada: a tela usa uma, e a gravação de vídeo abre outra.

- **Da tela para o motor:** mensagens de texto, em JSON.
- **Do motor para a tela:** a lista de modelos e os erros em texto (JSON); os quadros em binário.

## Mensagens

| A tela envia | O motor responde |
|---|---|
| `{"tipo": "listar"}` | `{"tipo": "modelos", "versao": 1, "modelos": {id: descrição}}` |
| `{"tipo": "reiniciar", "geracao": n, "modelo": id, "valores": {...}, "semente": s, "sem_desenho"?: true}` | o quadro do passo 0 |
| `{"tipo": "passo", "geracao": n}` | o quadro do passo seguinte |

Regras:

- **A tela puxa.** O motor só manda um quadro em resposta a um pedido, e um quadro por pedido.
- **`geracao` identifica a rodada.** O motor devolve em cada quadro a geração do `reiniciar` que o criou. Um `passo` com geração diferente da rodada em curso fica sem resposta.
- **Depois do fim, silêncio.** Um `passo` pedido quando a rodada já terminou fica sem resposta.
- **`sem_desenho`** (opcional) vem do conjunto e da varredura, que não desenham. O motor pode responder com retratos vazios (vetores de comprimento 0) ou ignorar o campo; a ponte em Python o ignora.
- **`semente`** é um inteiro de 0 a 4294967295. A mesma semente com os mesmos valores tem de repetir a rodada.
- **`valores`** traz um valor para cada parâmetro da descrição. Com painéis, o motor cria um mundo por painel, com a mesma semente, e sobrepõe aos valores o `fixa` de cada painel.
- **Erros:** `{"tipo": "erro", "mensagem": "..."}`. O motor deve conferir o que recebe (modelo existente, valores dentro das faixas da descrição) antes de usar.

## A descrição de um modelo

Dado puro, sem funções. Os campos são os de `Descricao` em `nucleo/protocolo.ts`:

| Campo | Conteúdo |
|---|---|
| `nome` | O nome na lista de modelos |
| `parametros` | Por nome, um destes quatro tipos (ver abaixo). Todos aceitam `"grupo"`, que reúne os controles em blocos, e `"ajuda"`, a explicação que aparece ao apontar |
| `paineis` (opcional) | Mundos lado a lado: `[{"nome", "fixa": {parâmetro: valor}}]` |
| `passos` (opcional) | O número de passos da rodada; sem ele, a rodada não tem fim |
| `passos_por_segundo` (opcional) | A velocidade com que a tela abre o modelo |
| `passos_por_marca` (opcional) | De quantos em quantos passos o eixo do tempo ganha uma marca |
| `legenda` (opcional) | `[{"rotulo", "cor", "alfa"?, "marca"?}]` |
| `graficos` (opcional) | Os gráficos da tela, como em `Grafico` de `nucleo/contrato.ts`; sem isso, um de linhas por série |
| `monitores` (opcional) | As séries da tabela ao lado da animação; sem isso, todas |
| `rotulos` (opcional) | O rótulo de cada passo, de 0 a `passos`, para o eixo dos gráficos |

Os tipos de parâmetro e o valor que a tela manda para cada um:

| Tipo | Campos | Valor |
|---|---|---|
| `numero` | `rotulo`, `min`, `max`, `passo`, `inicial` | um número entre `min` e `max` |
| `chave` | `rotulo`, `inicial` | verdadeiro ou falso |
| `momentos` | `rotulo`, `inicial` | uma lista de passos, de 0 a `passos` |
| `formula` | `rotulo`, `variaveis`, `prontas`?, `inicial` | um texto de até 300 letras, com uma conta (ver `nucleo/formula.ts`) |
| `escolha` | `rotulo`, `opcoes` (valor guardado: texto mostrado), `inicial` | uma das chaves de `opcoes` |

Um motor que aceite fórmulas tem de ler o texto com um leitor próprio de contas. Passar esse texto a `eval` deixaria qualquer página executar código na máquina do motor.

## O quadro, em binário

```
[4 bytes: tamanho T do cabeçalho][T bytes: cabeçalho em JSON, UTF-8][vetores, um depois do outro]
```

- Inteiros e números em **little-endian**.
- **Cada vetor começa num múltiplo de 4 bytes**, contado do início da mensagem. Entre o cabeçalho e o primeiro vetor, e entre um vetor e o seguinte, entram de 0 a 3 bytes de enchimento.

O cabeçalho:

```json
{"tipo": "quadro", "geracao": 7, "t": 12, "rotulo": "21h00", "fim": false,
 "paineis": [{"series": {"protegidas (famílias)": 3},
              "retrato": {"mundo": [-6, -9, 96, 106], "forma": "casa", "tamanho": 6.5,
                          "fundo": [{"x0": -6, "y0": -9, "x1": 96, "y1": 0, "cor": 2060210, "alfa": 0.55}],
                          "vetores": {"x": 100, "y": 100, "cor": 100, "marca": 100, "ligacoes": 190}}}]}
```

`vetores` diz o comprimento de cada vetor (em elementos), na ordem em que eles aparecem depois do cabeçalho: primeiro todos os do painel 0, depois os do painel 1. O tipo é fixo pelo nome:

| Vetor | Tipo | Conteúdo |
|---|---|---|
| `x`, `y` | 32 bits, ponto flutuante | A posição de cada agente, em unidades do mundo, com y para cima |
| `cor` | 32 bits, inteiro sem sinal | A cor de cada agente, como `0xRRGGBB` |
| `marca` (opcional) | 8 bits | 0 sem marca, 1 `?`, 2 `✓`, 3 `✗` |
| `angulo` (opcional) | 32 bits, ponto flutuante | A direção de cada agente, em radianos (forma `seta`) |
| `ligacoes` (opcional) | 32 bits, inteiro sem sinal | Pares de índices de agentes ligados |

Os demais campos do retrato (`mundo`, `forma`, `tamanho`, `bordas_emendadas`, `fundo`, `tracos`, `discos`) são os de `Retrato` em `nucleo/contrato.ts`. `tracos` é uma lista de `{"x0", "y0", "x1", "y1"}` (estradas, em unidades do mundo); `discos`, de `{"x", "y", "raio", "cor", "alfa", "rotulo"?}` (lugares, com o nome embaixo). Os dois viajam no cabeçalho em JSON. As formas são `casa`, `circulo` e `seta`.

**A ficha dos agentes (opcional).** O retrato pode trazer `"atributos": [{"nome": "confiança", "n": 100}, {"nome": "situação", "n": 100, "nomes": ["sem ação", "protegida"]}]`. Cada atributo é uma coluna com um valor por agente, em ponto flutuante de 32 bits. As colunas vêm depois dos vetores do painel, na ordem da lista. Com `nomes`, o valor é um código e a tela mostra o texto correspondente. A tela exibe a ficha quando o cursor aponta para um agente. Com muitos agentes, não mande: a ficha pesa mais que o desenho (o motor em TypeScript a corta acima de 5 mil por painel).

A tela interpola posições e cores entre dois quadros seguidos. Para isso o agente de índice i tem de ser o mesmo nos dois.

## O que a versão 1 não tem

- Posições em 16 bits e cores por paleta, que reduziriam o quadro a menos da metade.
- Envio só do que mudou: as ligações e as posições fixas viajam em todos os quadros.
- Compactação.

Medido em 27/11/2026 nesta máquina, com a vila de 20 mil famílias: quadro de 411 KB, 3 a 4 ms por passo entre o pedido e o quadro lido. O que pesa é o modelo, não a ponte.
