# Simulador de agentes

Um aplicativo para escrever e rodar modelos baseados em agentes no navegador, no espírito do NetLogo: cada modelo declara os parâmetros, como criar o mundo, o que acontece a cada passo, como desenhar e que gráficos mostrar. O aplicativo monta os controles, anima, traça os gráficos, roda conjuntos de simulações e exporta os resultados.

A simulação roda na máquina de quem abre a página. Não há servidor: o resultado de `npm run build` é uma pasta de arquivos estáticos.

A tela não conhece os modelos: ela fala com uma fonte de quadros, por mensagens. Por isso também aceita um motor externo, como um modelo em Python (veja "Motores externos").

## Como usar

Precisa do Node 22 ou mais novo. Nesta pasta:

| Finalidade | Comando |
|---|---|
| Instalar as dependências (uma vez) | `npm install` |
| Abrir o aplicativo, recarregando a cada edição | `npm run dev` |
| Conferir os modelos | `npm run testar` |
| Rodar em lote, sem tela | `node lote.ts vila --sementes 0:29 --saida noites.csv` |
| Conferir os tipos | `npm run tipos` |
| Gerar o site estático em `dist/` | `npm run build` |

## A tela

À esquerda ficam os controles dos parâmetros, em blocos que abrem e fecham. Cada deslizante tem ao lado uma caixa para digitar o valor exato. À direita, três abas usam os mesmos parâmetros:

| Aba | O que faz |
|---|---|
| **Simulação** | Anima uma rodada, com os gráficos do modelo crescendo junto. Grava MP4 e exporta a rodada. |
| **Conjunto** | Roda o modelo em várias sementes. As linhas viram médias, com uma faixa em volta (do mínimo ao máximo, quartis ou desvio-padrão). Mostra o efeito de um painel sobre o outro e a tabela do fim das rodadas. |
| **Calibração** | Uma tabela com todos os parâmetros numéricos: em cada um, se varia, mínimo, máximo e passo. Roda as combinações (a grade inteira, ou um sorteio nela) e mede o erro de cada uma contra as curvas do artigo. Os resultados ficam guardados no navegador. |
| **Resultados** | As combinações testadas, da de menor erro para a de maior; escolhida uma, mostra os gráficos dela com as curvas do artigo. |

Os controles mudados depois de um conjunto não o alteram: a tela avisa que ele ficou desatualizado, e é preciso rodar de novo.

### Ajudas ao apontar

| Onde | O que aparece |
|---|---|
| O "?" ao lado de um controle ou do título de um gráfico | A explicação daquele parâmetro ou daquele gráfico (também pelo teclado, com Tab) |
| Os campos no alto de cada aba | Uma dica do navegador, depois de um instante com o cursor parado |
| Um gráfico | Os valores de cada linha no ponto mais próximo do cursor; num conjunto, também a faixa |
| Um agente no mapa | Um anel em volta dele e a ficha com os seus dados naquele passo |

A ficha só acompanha o desenho até 5 mil agentes por painel; acima disso ela pesaria mais que o próprio desenho.

### Exportação

Cada aba tem um botão que entrega um `.zip`:

| Arquivo | Conteúdo |
|---|---|
| `dados.csv` | Uma linha por semente, painel e passo, com todas as séries |
| `resumo.csv` | A média, a faixa e o desvio-padrão entre sementes (só quando há mais de uma) |
| `parametros.json` | O modelo, o valor de todos os parâmetros, as sementes, os passos, a data e a versão do aplicativo: o bastante para repetir o experimento |
| `graficos/*.png` | Cada gráfico, com título, eixos e legenda, no tema da tela |

As imagens saem no tamanho em que os gráficos estão na tela. Para imagens maiores, aumente o zoom do navegador antes de exportar.

### Fórmulas

Alguns parâmetros são contas digitadas, como `c0 * (1 - n * q)`. A escrita é a das contas em Python: `+ - * / **`, parênteses e as funções `min`, `max`, `exp`, `log`, `sqrt` e `abs`. Não há `if`; para limitar um valor, use `min` e `max`. O texto é lido pelo aplicativo (`nucleo/formula.ts`), nunca executado como código. Uma fórmula inválida é recusada com a explicação embaixo do campo, e a anterior continua valendo.

## Estrutura

| Caminho | Responsabilidade |
|---|---|
| `nucleo/contrato.ts` | O contrato entre um modelo e o aplicativo |
| `nucleo/sorteio.ts` | Gerador aleatório com semente, igual ao `random` do Python |
| `nucleo/espaco.ts` | Busca de vizinhos por células, para mundos contínuos com muitos agentes |
| `nucleo/formula.ts` | O leitor das fórmulas digitadas |
| `nucleo/tabela.ts` | A tabela de resultados e as contas sobre ela: resumo entre sementes, efeito de um painel sobre o outro, CSV |
| `nucleo/zip.ts` | O arquivo `.zip` da exportação |
| `nucleo/protocolo.ts` | As mensagens entre a tela e quem simula, e o quadro em binário |
| `nucleo/rodada.ts` | Uma rodada de um modelo em TypeScript: os painéis avançando juntos |
| `modelos/` | Um arquivo por modelo; `indice.ts` lista os que aparecem na tela |
| `app/` | A tela: `principal.ts` (a aba Simulação), `controles.ts`, `experimentos.ts` (Conjunto), `calibracao.ts` e o operário dela (Calibração e Resultados), `conjunto.ts`, `graficos.ts` (uPlot), `vista.ts` (PixiJS), `exportar.ts`, `exportar_video.ts` (mediabunny), `fonte.ts` e o operário que roda os modelos em TypeScript |
| `lote.ts` | Rodadas em lote no Node: sementes × parâmetros → CSV |
| `ponte/` | A ponte de referência para motores em Python e um exemplo |
| `PROTOCOLO.md` | O protocolo, para quem for ligar outro motor |
| `testes/` | Testes com `node --test` e os gabaritos gerados pelos modelos originais em Python |

## Como escrever um modelo

1. Crie `modelos/meu_modelo.ts` exportando um objeto do tipo `Modelo` (veja `nucleo/contrato.ts` e, como exemplos, `modelos/bando.ts`, o mais curto, e `modelos/vila.ts`).
2. Acrescente-o a `modelos/indice.ts`.

| O modelo declara | Equivalente no NetLogo | O aplicativo faz |
|---|---|---|
| `parametros` | sliders e switches | os controles, com a `ajuda` de cada um |
| `criar(valores, sorteio)` | `setup` | o botão Reiniciar |
| `passo(estado, valores, sorteio)` | `go` | Rodar, Pausar, +1 passo |
| `retrato(estado)` | a vista e o inspetor de agentes | desenha, interpola entre dois passos e, com `atributos`, mostra a ficha de cada agente |
| `series(estado)` | monitores e gráficos | a tabela, os gráficos e os CSV |
| `graficos` (opcional) | os plots | os gráficos de cada aba; sem isso, um de linhas por série |
| `monitores` (opcional) | os monitores | as séries da tabela ao lado da animação |
| `paineis` (opcional) | — | mundos lado a lado, com a mesma semente |

Os tipos de parâmetro: `numero` (deslizante), `chave` (liga e desliga), `momentos` (em quais passos algo acontece: uma caixa por passo), `formula` e `escolha` (uma lista de opções; em `opcoes`, a chave é o valor guardado e o texto é o que a tela mostra). O campo `grupo` reúne os controles em blocos.

O fundo do mapa pode ter, além das faixas (`fundo`), traços (`tracos`, como estradas) e discos (`discos`, como lugares, com o nome embaixo). Os discos se interpolam entre dois passos, como as faixas, desde que o número deles não mude.

Os tipos de gráfico: `linhas`, `empilhado` (camadas, um quadro por painel), `barras` (o fim da rodada, com a opção de dividir uma série por outra) e `efeito` (o primeiro painel menos o último, ao longo do tempo ou contra outra série).

Regras:

- Todo sorteio sai do `sorteio` recebido. É isso que faz a mesma semente repetir a rodada.
- O modelo não toca na tela nem no navegador: assim ele roda igual no Node, nos testes.
- Guarde o estado em vetores numéricos (`Float64Array`, `Uint8Array`) quando houver muitos agentes.

## Modelos

| Modelo | Origem | Conferência |
|---|---|---|
| A vila diante da cheia | `vila` e `noite` de `Disciplinas/Introd._Mod._cplx I/curso_agentes_e_alertas/ferramentas/numeros_fichas.py` | `testes/vila.test.ts` exige as mesmas famílias, os mesmos contatos e a mesma história, passo a passo, em 9 combinações de semente e parâmetros |
| A vila em trinta anos | `decadas`, no mesmo arquivo | `testes/vila_anos.test.ts` exige a mesma memória e a mesma confiança médias, ano a ano, e as mesmas atingidas em cada cheia, em 5 cenários; mais testes próprios para o que só o simulador tem |
| Enchente numa economia agrária (Naqvi e Rehm, 2014) | `simular`, em `Disciplinas/Modelagem Baseada em Agentes/modelo_naqvi_rehm_2014.ipynb` | `testes/economia.test.ts` exige as mesmas séries do notebook nos dias amostrados (de 30 em 30, e todos os 60 em volta da enchente), em 8 casos: sem ajuda, as três ajudas em duas sementes e um com os números mexidos. A maior diferença é de 1e-12, relativa. Mais: a contabilidade do notebook todo dia, as séries finitas e o que só o simulador tem |
| O bando de Vicsek | `vicsek`, no mesmo arquivo | `testes/bando.test.ts`: a busca por células acha os mesmos vizinhos que a comparação de todos com todos; a ordem média fica perto da do Python em 4 níveis de ruído (as trajetórias não batem número por número: o modelo é caótico) |

Se os modelos em Python mudarem, gere os gabaritos de novo com `python3 testes/gerar_gabaritos.py`. O da economia sai de `python3 testes/gerar_gabarito_economia.py` (uns 20 s): ele executa as células do notebook até a que define `simular` e troca o gerador aleatório do numpy (PCG64, que o simulador não tem) por um dublê sobre o `random` do Python, que `nucleo/sorteio.ts` reproduz. O notebook não é alterado. A ordem dos sorteios do dublê é o contrato com o porte.

### O que o modelo da economia tem a mais que o notebook

Um passo é um dia. A tela mostra de 180 dias antes da enchente até 1439 dias depois; o resto do aquecimento roda escondido ao reiniciar. Os dois painéis têm a mesma semente: "Sem ajuda" e "Com ajuda", com o tipo de ajuda escolhido num controle. Até a enchente, os dois são iguais.

| O quê | Conferido por |
|---|---|
| A duração do fundo e da recuperação da produção (no notebook, um ano cada) | teste próprio; com 360 e 360, o gabarito |
| Fórmulas para o efeito da renda e o efeito da distância na migração | com as fórmulas iniciais, o gabarito; com a distância `1`, teste próprio |
| Os quintis de renda acompanham o salário do dia até a véspera da enchente, quando congelam (no notebook, só existem a partir da véspera) | teste próprio; os quintis ficam fora do gabarito, porque o notebook ordena os empates em ordem indefinida |
| A migração em média dos 30 dias anteriores (no notebook, centrada) e a capacidade de produção como série | — |
| Dias por passo do modelo (1, 2, 3, 5, 6, 10, 15 ou 30): o modelo faz as contas a cada N dias e repete o resultado nos dias do período | com 1, o gabarito; com 10, teste próprio (degraus, estável, perto do de 1 dia) |

**Dias por passo do modelo** (grupo "Passo do modelo"). Com N dias, os fluxos (salário, compra, consumo, migração) continuam por dia, iguais em todos os dias do período; o que se acumula (poupança, despensa) recebe N dias de uma vez; e as taxas diárias viram taxas do período: a despensa perde (1 − 1/delta)^N, a chance de pensar em mudar vira 1 − (1 − p)^N, o preço sem oferta sobe (1 + alta)^N. A oferta é a exceção: anda um passo por período, porque N passos de uma vez passavam do ponto e o mercado oscilava até o preço explodir (10^16 com 10 dias); o custo é a oferta seguir o preço mais devagar. O eixo do tempo continua em dias, e os gráficos andam em degraus. As opções dividem 30 e os 180 dias antes da enchente, para a enchente cair no começo de um período. Medido em 05/12/2026, valores iniciais, 3 sementes:

| dias por passo | tempo | erro contra o artigo | preço máximo |
|---|---|---|---|
| 1 (o do artigo) | 4,6 s | 0,80 | 2,77 |
| 2 | 2,2 s | 0,83 | 2,86 |
| 5 | 0,9 s | 0,94 | 3,05 |
| 10 | 0,6 s | 1,09 | 3,32 |
| 30 | 0,3 s | 1,43 | 3,94 |

Ficaram de fora: a ajuda em dinheiro recalculada a cada dia (`dinheiro_indexado`: o preço explode, como o notebook mostra), os proprietários no mapa e os quatro cenários do notebook lado a lado (a tela compara dois painéis).

### As curvas do artigo em cima dos gráficos

Para acertar os parâmetros até o simulador reproduzir o artigo, os gráficos da economia trazem, pontilhadas e com um ponto em cada leitura, as curvas das Figuras 11 a 19 de Naqvi e Rehm (2014). Cada gráfico com curva do artigo mostra, embaixo do título, o erro médio: a média de |artigo − simulação| nos pontos do artigo, na unidade do eixo.

- **De onde vêm.** De `PROJETOS/curso-naqvi-rehm/dados/artigo_figuras.csv`, pontos lidos a olho do PDF ampliado (erro de uns 5 % do eixo). `python3 modelos/economia_artigo.py` converte o CSV em `modelos/economia_artigo.json`, nas unidades do simulador: dia 0 do artigo = passo 180, 1 ano = 360 dias; kcal ÷ 1730 = kg; a migração da Fig. 13 (% dos trabalhadores, sem janela declarada) é lida como a de um mês, como o curso faz, e dividida por 30 dias. O JSON traz também a Fig. 20 (conforme o tamanho do choque), que a tela não usa mais.
- **Em que painel.** As curvas sem política vão no painel "Sem ajuda"; as de dinheiro e de alimento (Figs. 16 a 19), no "Com ajuda", conforme o controle `ajuda` (`alimento_externo` é comparado à curva de alimento do artigo). Cada `Referencia` diz isso no campo `quando`; é dado puro, no contrato (`nucleo/contrato.ts`), e cruza o worker com a descrição do modelo.
- **O dinheiro.** O artigo mede renda, preço e poupança em dólares; o simulador, numa moeda própria (com `x_max` 45, e não os 8 kg do artigo, os níveis não batem). O seletor "curvas do artigo", no cabeçalho, escolhe: *ajustadas ao nível da véspera* multiplica a curva do artigo para que ela comece no valor que a simulação tem no dia −1 (compara a forma, como o curso faz com índice 100); *em dólares do artigo* desenha os dólares direto sobre a moeda (só bate quando a calibração reproduzir a Tabela 4: preço 0,231, renda 0,254); *ocultas*. Na renda real só a escala ajustada faz sentido: o artigo a dá em dólares e o simulador em renda ÷ custo de vida.
- **Séries novas.** "pagam com a poupança (%)" (Figs. 11e e 20g) e "Gini do consumo (0 a 1)" (Figs. 19a e 20i).
- **O que ficou de fora.** A migração total da Fig. 13 (não há a série), as Figs. 14 e 15 (redes, sem números), e as curvas das vilas e das cidades da Fig. 11 nos painéis em que o gráfico só tem a média.
A conta que põe a curva na escala da simulação está em `nucleo/referencia.ts`, conferida por `testes/referencia.test.ts`.

### O que os modelos da vila têm a mais que o notebook

Com os valores iniciais dos controles, os dois modelos da vila são os do notebook. O que existe só aqui:

| O quê | Onde | Conferido por |
|---|---|---|
| Faixas da confiança inicial, da memória inicial, do limiar e do tempo de proteção | a noite | um teste confere que a faixa é respeitada e que o resto da vila não muda; com as faixas do notebook, o gabarito do Python |
| Passo do transbordamento, avanço e alcance da água, distância em que a água pesa, margem da confirmação, rio sem transbordar | a noite | o gabarito do Python (lá são constantes ou argumentos) |
| A cheia de teste: em todo ano, a noite é simulada como se a cheia viesse, sem alterar nada | os trinta anos | coincide com a cheia do Python nos anos de cheia; um teste confere que ela não altera nada |
| Fórmulas para a queda da confiança, a confiança a cada ano e a memória a cada ano | os trinta anos | as fórmulas iniciais reproduzem o Python; a regra "proporcional à inicial" tem teste próprio |
| Alarmes falsos sorteados pela semente | os trinta anos | teste próprio |
| A noite do alarme falso (quem se preparou à toa) | os trinta anos | sem conferência com o Python |

### O experimento da confiança em reta

Para ver se o efeito do alerta cai em reta quando a confiança cai em reta:

1. Modelo "A vila em trinta anos". Em "anos de cheia", **nenhum**; em "anos de alarme falso", **todos**.
2. Em "confiança depois de um alarme falso", a fórmula pronta **proporcional à inicial** (`c0 * (1 - n * q)`), com `q` pequeno (0,03 leva a confiança perto de zero em 30 anos).
3. Em "memória da cheia a cada ano", **sem esquecimento**, para só a confiança mudar.
4. Aba Conjunto, 30 simulações. Os gráficos a ler: a confiança média (a reta), o efeito do alerta em cada ano e o efeito conforme a confiança.

A regra "fixa" (`c - q`) parece dar o mesmo, mas não dá: as famílias de confiança baixa chegam a zero antes das outras, e a média faz uma curva. Ela só dá uma reta se todas as famílias começarem com a mesma confiança: em "Famílias e contatos", ponha a menor e a maior confiança inicial no mesmo valor.

## Rodadas em lote

`lote.ts` roda um modelo em TypeScript sem tela, para várias sementes e combinações de parâmetros, e grava as séries num CSV para analisar em Python. É o BehaviorSpace do NetLogo.

```
node lote.ts vila --sementes 0:29 --saida noites.csv
node lote.ts vila --sementes 0:29 --param antecedencia=0:15 --param social=true,false --saida varredura.csv
node lote.ts vila_anos --sementes 0:29 --param cheias=5,25 --param queda="c - q" --cada-passo --saida anos.csv
node lote.ts bando --sementes 0:4 --param ruido=0:6:0.5 --passos 300 --cada-passo --saida bando.csv
```

- Uma faixa é `inicio:fim` ou `inicio:fim:passo`, com os dois extremos; uma lista é `a,b,c`.
- Uma fórmula vai inteira, entre aspas; os anos marcados, separados por vírgula. Esses dois tipos entram com um valor só.
- Os parâmetros que você não citar ficam no valor inicial do modelo.
- Sai uma linha por semente, combinação e painel, com os parâmetros usados e as séries do último passo. Com `--cada-passo`, uma linha por passo.
- Modelos sem fim, como o bando, pedem `--passos`.

Medido em 27/11/2026: a vila com 30 sementes × 16 antecedências × 2 valores de `social` (960 rodadas, 1920 linhas) leva menos de 1 segundo. As 30 sementes do lote dão os mesmos números do modelo em Python, na noite e nos trinta anos.

## Procurar os parâmetros que mais se aproximam do artigo

### Na tela: abas Calibração e Resultados

**Calibração.** Uma tabela com todos os parâmetros numéricos do modelo. Em cada linha: **varia** (marcado, o parâmetro entra na busca; desmarcado, fica no valor dos controles ao lado), **mínimo**, **máximo** e **passo**; a coluna **valores** diz quantos valores a faixa dá. Começam desmarcados `trabalhadores` e `dias simulados antes da enchente` (só mudam o custo) e a `queda da produção` (solta, a busca foge da enchente do artigo).

- **combinações**: se a grade (todas as combinações das faixas) couber neste número, ela roda inteira; senão, este número de combinações é sorteado nela (hipercubo latino: cada parâmetro visita, uma vez cada, as N fatias iguais da faixa, em ordem sorteada). A linha de estado diz o tamanho da grade e, depois da primeira rodada, quanto tempo a próxima vai levar.
- **Duas etapas.** *1. Sortear*: as combinações da tabela com poucas sementes (padrão 1), o que é rápido e separa as boas das ruins. *2. Confirmar*: as melhores guardadas (padrão 20) rodam de novo com mais sementes (padrão 5), porque uma semente só tem muito acaso. Em Resultados, uma combinação confirmada vale pelo erro da confirmação. Num teste, a confirmação levou o 2º colocado de ~0,8 para 1,22.
- **Sortear depressa, confirmar com 1 dia.** A busca usa os controles de agora, inclusive os dias por passo do modelo. Com 10 dias por passo, 56 combinações levaram 7 s (com 1 dia, uns 56 s); depois, com os controles de volta em 1 dia, Confirmar roda as melhores no modelo do artigo. Cada resultado guarda os controles que não são números e estavam fora do valor inicial (os dias por passo, uma fórmula): a lista de Resultados os mostra ("dias por passo do modelo: 10 dias"), uma combinação rodada com 10 dias e com 1 dia aparece duas vezes, e os gráficos de erro × parâmetro usam só as combinações rodadas como a configuração escolhida.
- O erro é medido na média das sementes. As combinações rodam em vários operários ao mesmo tempo (um por núcleo da máquina, menos um para a tela), e cada rodada para no último ponto do artigo (dia 1080), porque os dias seguintes não entram no erro: 17 % mais rápido, com o mesmo resultado. **Parar** interrompe na hora.
- **Os resultados ficam guardados no navegador** assim que cada combinação termina: recarregar a página não os perde, e **Começar** de novo com a mesma tabela pula as combinações já feitas. **Baixar resultados (.json)** salva tudo num arquivo; **Apagar resultados** limpa o navegador. O espaço do navegador cabe uns 10 mil resultados; se acabar, a linha de estado avisa para baixar.

**Resultados.** Uma lista com as configurações da de menor erro para a de maior (até 300). Escolher uma mostra os valores que diferem dos controles e o erro de cada curva do artigo. **Mostrar gráficos** roda o modelo com aqueles parâmetros, nas mesmas sementes, e traz os gráficos com as curvas do artigo pontilhadas e o erro embaixo de cada título, nos dois painéis. **Usar nos controles** põe os valores nos controles e volta à Simulação. **Abrir arquivo** lê um `.json` baixado da Calibração ou o `.csv` da linha de comando.

**O erro conforme cada parâmetro** (em Resultados): um gráfico por parâmetro que variou, erro no eixo vertical e o valor do parâmetro no horizontal, do parâmetro que mais mexe no erro para o que menos mexe.

- Cada ponto é uma combinação. Como todos os parâmetros variaram juntos, os pontos formam uma nuvem: o erro de cada um também depende dos outros.
- A linha liga o menor erro de cada faixa do parâmetro (o contorno de baixo da nuvem); são √n faixas, de 3 a 15, para cada faixa ter pontos bastantes. Onde ela desce mais é onde está o mínimo.
- Se só um parâmetro variou (marque só ele na Calibração), as combinações em que os outros ficaram nos valores dos controles viram a linha exata, "só este parâmetro variando".
- A tracejada é a parábola ajustada à linha por mínimos quadrados. O vértice dela é o "mínimo estimado" só quando a linha desce e sobe, o vértice cai dentro da faixa e a parábola explica ao menos metade da linha (R² ≥ 0,5); senão, o gráfico diz por quê: a linha é plana (o parâmetro quase não mexe no erro), irregular (poucas combinações, ou o erro não tem forma de U), ou o menor erro está numa ponta da faixa (vale estender a faixa daquele lado).
- O eixo vertical de cada gráfico se ajusta à linha dele, com uma folga; os pontos muito acima dela, e um pico isolado da linha, ficam de fora.

Achado em 05/12/2026: o salário por kg produzido (`lam`) não mexe no erro (de 0,5 a 2, a linha é plana). Ele multiplica todo o dinheiro da economia, e as curvas do artigo em dólares são comparadas depois de ajustadas ao nível da véspera.

**O erro** de uma combinação: a média das séries nas sementes, só no painel "Sem ajuda", comparada a cada curva do artigo que vale nele. O erro de uma curva é |artigo − simulação| médio nos pontos do artigo, dividido pelo nível médio das curvas da mesma figura; o erro total é a média desses erros relativos, uma curva um voto (0 é igual ao artigo). As curvas em dólares entram ajustadas ao nível da véspera, como nos gráficos. Uma combinação que dá NaN na simulação fica com erro infinito (no fim da lista). A Fig. 20 não entra.

Medido em 05/12/2026 (Chrome, 8 núcleos lógicos, 7 operários, economia com 1000 trabalhadores): 28 combinações com 1 semente em 28 s, ou seja, 500 em uns 8 min; confirmar 7 com 5 sementes, 26 s (20 em uns 75 s).

### Na linha de comando, para buscas longas

`calibrar.ts` faz a mesma busca (as contas são as de `nucleo/calibracao.ts`) sem a página aberta, e tem um refino:

```
npm run calibrar -- economia --sortear 2000 --param choque=0.7 --saida calibracao.csv   1. sorteia 2000 combinações nas faixas dos controles
npm run calibrar -- economia --refinar 5 --saida calibracao.csv                         2. mexe um parâmetro por vez, um passo, nas 5 melhores
```

- `--param nome=min:max` estreita a faixa; `--param nome=valor` fixa o parâmetro. `n_trabalhadores` e `dias_aquecimento` ficam fixos a menos que você os cite. `--sementes` vale `0:2` por padrão.
- O refino parte das `--refinar K` melhores linhas do CSV, testa os vizinhos (cada parâmetro um passo para cima e um para baixo) e repete enquanto cada rodada baixar o melhor erro em pelo menos 0,5 %. Num teste com 16 sorteios e `--refinar 1`, o erro foi de 1,05 a 0,71 em 15 rodadas (uns 20 min).
- **O CSV é a memória.** Cada resultado é gravado assim que chega (`fase`, `erro_total`, um `erro:<curva>` por curva e todos os parâmetros numéricos). Ctrl+C não perde nada; rodar o mesmo comando de novo pula as combinações já feitas. A melhor combinação também fica em `<saida>_melhor.json`. A aba Resultados abre o CSV.

Medido em 05/12/2026 (8 núcleos lógicos): 16 combinações × 3 sementes em 37 s, uns 1500 combinações por hora. `--nucleos` limita os operários.

## Motores externos

Um modelo pode rodar fora do navegador e usar esta tela. O caso previsto é um modelo em Python, que precise de bibliotecas que o navegador não tem ou que já exista e não valha reescrever.

1. Escreva o motor em Python com as mesmas peças de um modelo: `descricao`, `criar`, `passo`, `retrato` e `series`. O molde é [ponte/exemplo_vila.py](ponte/exemplo_vila.py), que serve o modelo original da vila.
2. Rode-o: `python3 ponte/exemplo_vila.py` (precisa de `websockets` e numpy).
3. Abra a página com o endereço do motor: `http://localhost:5173/?motor=ws://localhost:8765`.

Os controles, as três abas, os gráficos e o vídeo funcionam como nos modelos em TypeScript. A ponte atende só a esta máquina; para usar a página publicada com um motor local, passe o endereço da página em `servir(..., origens=[...])`.

`testes/ponte.test.ts` sobe a ponte e exige do motor em Python o mesmo desenho e as mesmas contas do modelo em TypeScript, passo a passo. Uma novidade de desenho (uma forma, um vetor novo no retrato) entra em três lugares: `nucleo/contrato.ts`, `nucleo/protocolo.ts` e `ponte/ponte.py`, com o `PROTOCOLO.md` atualizado.

Para outras linguagens (GAMA, por exemplo) seria preciso escrever uma ponte que fale o [PROTOCOLO.md](PROTOCOLO.md). Não há nenhuma pronta.

## Vídeo

O botão **Gravar MP4** refaz a rodada do passo 0 e grava quadro a quadro, em 1920 × 1080 a 30 quadros por segundo, com o relógio no canto. O vídeo sai na velocidade e no tema escolhidos na tela; o fundo é o do slide (branco, ou o azul-noite `#101B33` no tema escuro). A legenda e os gráficos não entram no vídeo. Precisa de um navegador com WebCodecs (Chrome ou Edge).

Para um GIF, converta o MP4 com o ffmpeg:

```
ffmpeg -i vila_semente18.mp4 -vf "fps=12,scale=960:-1,split[a][b];[a]palettegen[p];[b][p]paletteuse" vila.gif
```

## Medições (27 e 28/11/2026, Intel UHD 630, Chrome)

| Cenário | Tela | Simulação |
|---|---|---|
| Vila com 10 mil famílias por painel (20 mil no total) | 60 quadros por segundo | — |
| Bando com 50 mil agentes | 60 quadros por segundo | 50 a 90 ms por passo, conforme o bando se aglomera (11 a 18 passos por segundo) |
| Vila com 20 mil famílias vinda do Python pela ponte | 60 quadros por segundo | 3 a 4 ms por passo entre o pedido e o quadro lido (411 KB); o Python leva 2,2 s para calcular a noite, contra 0,2 s em TypeScript |
| Conjunto de 30 sementes da vila, na tela | — | 0,3 s |
| Conjunto de 30 sementes dos trinta anos, na tela | — | 0,8 s |
| Economia com 1000 trabalhadores (01/12/2026): conjunto de 10 sementes, na tela | — | 24,6 s (cerca de 0,5 ms por dia simulado; cada rodada simula 2160 dias em cada painel) |

## Limites conhecidos

- No máximo um passo por quadro de tela (cerca de 60 passos por segundo).
- As ligações entre agentes são traçadas nas posições do passo atual, sem interpolar.
- O conjunto pede só as séries (`sem_desenho`), mas a economia ainda leva uns 2,5 s por semente.
- A economia exporta muito: o `dados.csv` de um conjunto de 10 sementes passa de 25 MB.
- O efeito é sempre "o primeiro painel menos o último". Numa série em que maior é melhor (protegidas), ele sai negativo.
- O lote roda uma rodada depois da outra, num processo só, e só os modelos em TypeScript.
- A ponte calcula um pedido de cada vez: arrastar um controle com um motor lento enfileira reinícios.
