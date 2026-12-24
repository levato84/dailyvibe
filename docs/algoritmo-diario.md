# Daily Vibe — algoritmo diário compartilhado (site, Space e Feed)

Especificação para as três superfícies (site exportável, Space no Muse e post
diário no Feed) concordarem no **mesmo trio do dia**: lugar, verbete e faixa.
A implementação de referência é `js/daily.js` deste projeto; qualquer outra
superfície que siga este documento, com os mesmos datasets na mesma ordem,
chega às mesmas escolhas.

## 1. Data do dia

- Fuso: **America/Sao_Paulo**, sempre — nunca o fuso do aparelho/servidor.
- `dateKey` = data local nesse fuso no formato `AAAA-MM-DD`
  (ex.: às 02:30 UTC de 22/12, em São Paulo ainda é 21/12 → `2026-12-21`).
- O trio fica estável durante todo o dia local e muda após a meia-noite local.

## 2. Hash (seed por data)

Hash estável de string, sem `Math.random` e sem depender de storage:

```
h = 0x811c9dc5                                  (FNV-1a 32 bits)
para cada caractere c da string:  h = (h XOR code(c)) * 0x01000193  (mod 2^32)
avalanche final:
  h ^= h >> 16;  h *= 0x7feb352d
  h ^= h >> 15;  h *= 0x846ca68b
  h ^= h >> 16
resultado: inteiro sem sinal de 32 bits
```

A string hasheada é `"<salt>|<dateKey>"`, com salts fixos por categoria:

| Categoria | Salt |
|---|---|
| Lugar | `place` |
| Verbete | `entry` |
| Faixa | `spotify:<playlistId>` (playlist principal: `spotify:2Jxc41vma6oYIOfopNAOWo`) |
| Quote (só site, sem verbetes importados) | `quote` |

## 3. Regra anti-repetição (simulação determinística)

Para não repetir itens em dias próximos **sem depender de histórico salvo**,
a escolha de um dia é definida simulando todos os dias desde a âncora fixa
**2020-01-01** até o dia alvo, sempre com a mesma regra:

```
janela = min(janelaDaCategoria, n - 1)        # n = tamanho da lista
recentes = []                                  # índices escolhidos, em ordem
para dia de 2020-01-01 até dateKey:
    idx = hash("<salt>|<dia>") mod n
    enquanto idx estiver em recentes: idx = (idx + 1) mod n
    escolhido = idx
    recentes.push(idx); se len(recentes) > janela: recentes.shift()
item do dia = lista[escolhido]
```

Janelas por categoria: lugar **14** dias, verbete **30** dias, quote **30** dias, faixa **365**
dias (com a playlist principal de centenas de faixas, ~1 ano sem repetir).
Se a lista tiver 1 item, ele é sempre o escolhido; lista vazia = estado vazio
honesto, nunca item inventado.

Consequência importante: a escolha depende da **lista inteira e da sua ordem**.
Se o dataset mudar (lugares adicionados, playlist editada, verbetes
importados), a sequência pode mudar retroativamente. Para as superfícies
concordarem, elas precisam usar o mesmo snapshot de lista.

## 4. Datasets e ordem estável

### Lugar
- Fonte: `data/places.json` deste projeto, array `places` **na ordem do arquivo**.
- Identificador estável de cada destino: campo `id` (slug). Não reordenar o
  array sem aceitar que o lugar do dia muda. A expansão para 365 destinos
  (22/12/2026) **anexou** os 285 novos ao fim, preservando os 80 originais.
- Foto/crédito/licença/fonte vêm dos campos `imageUrl`, `credit`, `license`,
  `sourceUrl` do item escolhido.

### Verbete
- Formato em todas as superfícies, quando completo: **termo, classe
  gramatical, definição integral e nota final de etimologia/pronúncia** —
  nunca parafraseado, truncado ou completado com campos inventados.
- Fonte do texto: a **coleção privada parseada do PDF do próprio usuário**
  (com reparo validado das ligaduras `ff`/`fi`/`fl` que a camada de texto do
  PDF perde — ver README). Nunca o site de tributo, nunca scraping.
- **Site público**: nenhum texto do livro nos arquivos públicos. O verbete
  completo aparece só após o usuário importar o PDF localmente no navegador
  (IndexedDB daquele aparelho), ordenado por `term` (`localeCompare`) antes
  do sorteio; id = termo em minúsculas. Sem importação, o cartão mostra
  **Quote of the day**: citação de domínio público de
  `data/quotes-public.json` (380 citações verificadas, ordem do arquivo,
  salt `quote`, janela 30), com convite discreto para importar o PDF.
  Quote não entra nos favoritos.
- **Space e Feed** (superfícies privadas do usuário no Muse): mostram o
  verbete **completo** a partir da coleção privada parseada.
- Concordância entre superfícies: o sorteio do verbete só coincide se a lista
  de termos for a mesma, na mesma ordem (alfabética por termo). Se o acervo
  local do site diferir da coleção privada (importação parcial, por exemplo),
  o verbete do site pode divergir — nesse caso, cada superfície declara a sua
  fonte em vez de fingir o mesmo verbete.

### Faixa
- Fonte: playlist do Spotify lida via API com paginação completa
  (`/playlists/{id}/tracks`, seguindo `next` até o fim), **na ordem da
  playlist**, descartando faixas locais/sem id e **deduplicando por track id**
  mantendo a primeira ocorrência.
- Identificador estável: track id do Spotify; o sorteio é sobre a lista de
  faixas únicas nessa ordem.
- Playlist principal: `2Jxc41vma6oYIOfopNAOWo` ("> Wrapped").
- Link da faixa: `external_urls.spotify` retornado pela API.

## 5. Verificação rápida

Com `js/daily.js` (Node ou navegador), para uma lista de 70 itens fictícios
`[0..69]`, salt `place`, janela 14, dezembro de 2026 produz:
`34,3,1,33,47,56,4,58,62,37,53,23,35,14,50,5,54,60,55,1,29,63,2,38,10,19,61,27,43,33,24`
(dias 1–31). Se uma reimplementação reproduz essa sequência, o hash e a
simulação estão corretos.
