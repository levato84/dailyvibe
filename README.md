# Daily Vibe

Dashboard pessoal diário, estático e exportável: um **lugar do mundo** (foto
creditada + globo 3D com pin), um **verbete** de *The Dictionary of Obscure
Sorrows* (só do seu acervo local importado) e uma **música do dia** da sua
playlist do Spotify. O trio fica estável durante o dia em
**America/Sao_Paulo** e muda após a meia-noite local.

> **Estado atual: projeto pronto para publicar, mas NÃO publicado.**
> Nenhum serviço pago foi ativado, nenhuma URL foi criada e nenhum custo foi
> assumido. A publicação é um passo seu, com as instruções abaixo.

## Como rodar localmente

Sirva a pasta por HTTP (abrir o `index.html` direto do disco, via `file://`,
impede carregar `data/places.json` e quebra o OAuth do Spotify):

```bash
cd daily-vibe
python3 -m http.server 8000
# abra http://localhost:8000
```

Para conferir outro dia sem esperar a virada: `http://localhost:8000/?data=2026-12-25`.

**Instalar como app (PWA):** depois de publicado em HTTPS, abra o endereço no
Chrome do Android e use **⋮ → Instalar app** (ou **Adicionar à tela
inicial**): o Daily Vibe ganha ícone e abre em tela cheia, como um app, e o
shell carrega offline após a primeira visita. Atenção: PWA instalado **não é
um widget de tela inicial** — ele não mostra o trio do dia na tela inicial
sem abrir; para isso seria preciso um app Android nativo com widget.

## Estrutura

```
index.html            dashboard + painel de configurações/importação
css/styles.css        paleta cinza-claro/branco/preto, grade de cartões
js/daily.js           data America/Sao_Paulo + sorteio determinístico
js/globe.js           globo 3D (adaptação do atlas.md) + fallback 2D
js/entries.js         verbetes locais (IndexedDB) e importação PDF/JSON/CSV/TXT
js/favorites.js       salvos com coração (localStorage) + resumo mensal/anual
js/spotify.js         OAuth PKCE, leitura paginada da playlist, player
js/app.js             ligação da interface
data/places.json      365 destinos curados e verificados (um para cada dia do ano)
docs/algoritmo-diario.md  especificação para site/Space/Feed concordarem
vercel.json           configuração de hospedagem estática
```

Sem backend, sem analytics, sem login do dashboard. Configurações, tokens do
Spotify e verbetes importados ficam **só no navegador** (localStorage +
IndexedDB), sem sincronização entre aparelhos, e podem ser apagados em
**Configurações → Apagar todos os dados locais**.

## Lugar do dia

- 365 destinos com nome, país, latitude/longitude, contexto curto em pt-BR,
  fotografia, crédito, licença e link da fonte.
- Imagens: fotografia principal do artigo correspondente na Wikipedia, com
  crédito/licença obtidos via **API oficial da Wikimedia Commons** e validados
  por requisição HTTP (todas responderam) na curadoria de 22/12/2026.
- Expansão concluída em 22/12/2026: os 80 originais mantêm ordem e IDs e
  os 285 novos foram acrescentados ao fim do array `places` em
  `data/places.json`, todos com crédito/licença/fonte verificáveis. Para
  futuras ampliações, continue anexando ao fim, sem reordenar (ver
  `docs/algoritmo-diario.md`).
- Globo: adaptação da especificação `atlas.md` ao cartão do lugar — Three.js,
  textura NASA Blue Marble (domínio público, via Wikimedia), luzes noturnas/
  especular/nuvens do repositório do Three.js, shader dia/noite com encode
  sRGB, voo até as coordenadas com pin, arrastar com momentum, rotação suave
  pausável, `prefers-reduced-motion` respeitado e fallback 2D/textual sem
  WebGL. Não é o explorador completo do Atlas (sem wordmark, sem picking de
  países). O palco escuro fica restrito ao bloco do globo, para o planeta
  ficar legível; o restante segue cinza-claro/branco/preto. A rolagem do
  mouse não gira o globo (para não prender a rolagem da página).

## Verbete do dia — direitos autorais e importação local

- **Nenhum texto integral do livro faz parte deste projeto.** Não há API,
  incorporação ou autorização conhecida para republicar os verbetes; o site
  `thedictionaryofobscuresorrows.com` é um **tributo independente, não
  oficial**, e é rotulado assim na interface.
- Sem importação, o cartão mostra o estado vazio honesto, com link para
  explorar verbetes nesse site de tributo. Nenhum verbete fictício é exibido.
- O verbete, quando aparece completo, é sempre no **formato original**:
  termo, classe gramatical (ex.: `v. intr.`), definição integral e nota
  final de etimologia/pronúncia — sem paráfrase, sem truncar, sem campos
  inventados.
- Desenho por superfície: **este site público não carrega texto do livro nos
  arquivos** — o verbete completo aparece aqui só depois que você importa o
  seu PDF localmente no navegador. O **Space** e o **post diário no Feed**
  (superfícies privadas suas no Muse) mostram o verbete completo a partir da
  sua coleção privada parseada do seu PDF — nunca do site de tributo nem de
  scraping. Ver `docs/algoritmo-diario.md`.
- Para ver o verbete completo aqui: **Configurações → Importar** o PDF do livro
  que é seu (a leitura é feita no navegador, com pdf.js via CDN — precisa de
  internet para a biblioteca; o arquivo nunca sai do aparelho), ou um
  JSON/CSV/TXT seu (funcionam offline; formatos descritos no painel).
  A importação mostra **prévia com contagem e pede confirmação** antes de
  salvar. A leitura de PDF é **melhor esforço**: foi calibrada pela estrutura
  tipográfica do livro (termo em corpo maior, definição no corpo principal,
  nota em corpo menor), mas confira a contagem na prévia; se algo sair
  estranho, apague e importe via JSON.
- Os verbetes ficam no IndexedDB deste navegador, podem ser **exportados**
  (JSON) e **apagados** a qualquer momento. Não sincronizam entre aparelhos.

## Salvos (coração) e resumo

- O botão de coração no cartão do **lugar do dia** e no do **verbete do
  dia** salva/remove o item (preenchido ♥ quando salvo, com `aria-pressed`).
- O botão **♥ Salvos** no topo abre duas listas próprias — **Lugares
  salvos** (foto, crédito/licença e fonte) e **Verbetes salvos** (verbete
  completo do seu acervo local) — com remoção pelo coração de cada item.
- A aba **Resumo** gera o resumo **mensal** e **anual** dos salvos, com
  navegação por setas entre meses/anos: contagens, lista do período, países
  mais salvos (lugares) e classes gramaticais (verbetes). Período sem salvos
  mostra estado vazio honesto.
- Persistência local privada (localStorage, chave `dailyVibe.favorites.v1`):
  guarda o id do lugar / termo do verbete, a data em que foi salvo e a data
  do dia exibido. Sem backend, sem analytics, sem sincronização. Em
  **Configurações → Salvos** dá para exportar (JSON só com ids/termos e
  datas, sem texto do livro) e apagar; **Apagar todos os dados locais**
  também apaga os salvos.

## Música do dia — Spotify

- Playlist principal padrão: `2Jxc41vma6oYIOfopNAOWo` ("> Wrapped"), mais as
  9 playlists Wrapped fornecidas como opções e um campo para outra playlist.
- Fluxo **Authorization Code com PKCE** no navegador, sem Client Secret.
  Escopos mínimos: ler playlists, streaming e controle de reprodução.
- A leitura da playlist é **paginada até o fim** e deduplicada por faixa; o
  sorteio evita repetições por ~1 ano quando há faixas suficientes.
- Player compacto via Web Playback SDK (exige **Premium** na conta
  conectada), começando no **contexto da playlist com offset na faixa do
  dia** para, ao terminar, seguir a sequência da playlist. Botão
  **“Continuar no Spotify”** abre a faixa/playlist no Spotify.
- **Ainda não testado com a sua conta**: isso só é possível depois de
  publicar e cadastrar a redirect URI (abaixo). A reprodução contínua dentro
  do player é o comportamento esperado desse modo, mas só deve ser dada como
  certa após esse teste real.

### Configurar o Spotify (depois de publicar)

1. Publique o site (abaixo) e anote a URL final.
2. Em <https://developer.spotify.com/dashboard>, crie um app seu
   (uso pessoal). Em *Redirect URIs*, cadastre **exatamente** a URL pública
   do Daily Vibe — a mesma que o painel de Configurações do site mostra
   (origem + caminho, sem parâmetros). Não existe redirect URI válida antes
   da publicação; nunca use domínio de terceiros.
3. Copie o **Client ID** do app (não é senha; nunca cole o Client Secret em
   site nenhum) e cole em **Configurações → Spotify** no Daily Vibe.
4. Clique em **Conectar Spotify** e autorize. Confira se a faixa do dia toca
   e se, ao terminar, a sequência da playlist continua. Se algo falhar, o
   botão “Continuar no Spotify” é o caminho garantido.
5. Requisitos atuais de acesso de desenvolvedor podem mudar (apps novos têm
   limites de usuários de teste); confira o painel do Spotify. Ter Premium
   não garante sozinho todos os recursos da API.

## Publicar (passo seu, sem custo ativado por este projeto)

### Opção A — Vercel Hobby (recomendada para uso pessoal)

O plano Hobby da Vercel é gratuito para uso pessoal/não comercial, sujeito
aos limites e termos vigentes — confira na sua conta antes de publicar.

1. Crie uma conta em <https://vercel.com> (ou entre com GitHub).
2. Suba esta pasta como projeto: pela interface (*Add New → Project* e
   arraste a pasta/ZIP, se a opção estiver disponível na sua conta) ou pela
   CLI: `npm i -g vercel`, depois `vercel` dentro da pasta e siga as
   perguntas (projeto estático, sem build command, output = raiz).
3. Ao final, a Vercel mostra a URL pública (`*.vercel.app`). **Só então** o
   site está publicado — guarde essa URL e use-a como redirect URI do
   Spotify. Domínio próprio é opcional e pode ter custo do registrador;
   nada disso foi contratado aqui.
4. Para atualizar: repita o deploy da pasta (ou conecte um repositório Git).

### Opção B — Google Cloud Run (alternativa, exige faturamento)

Cloud Run pode servir a pasta estática via contêiner, mas **exige conta de
faturamento ativa no Google Cloud**, mesmo que o uso pessoal caiba no nível
gratuito vigente. Só escolha se você já usa Google Cloud e aceita esse
vínculo; confira preços/limites atuais antes. Para um site estático pessoal,
a Vercel Hobby (ou outro host estático gratuito) é mais simples.

Em qualquer hospedagem: o projeto é só arquivos estáticos, exportável e
transferível — nenhum dado pessoal vai para o servidor.

## Checklist dos critérios de aceite do brief

Verificado localmente (22/12/2026, servidor local + Chrome headless):

- [x] Dashboard responsivo em desktop e em 390×844, paleta
  cinza-claro/branco/preto, data em destaque, três blocos + painel de
  configurações/importação.
- [x] Data e rotação em America/Sao_Paulo; mesmo item o dia todo após
  recarregar; dia seguinte muda; sem repetição recente (testes automatizados
  do sorteio, incluindo playlist de 679 faixas com janela de 365 dias).
- [x] Foto do lugar carrega, com alt, crédito, licença e link da fonte;
  fallback identificado se a imagem falhar. 365 destinos verificados.
- [x] Globo com pin nas coordenadas (voo até o destino), arrastar com
  momentum, rotação pausável, movimento reduzido respeitado, fallback sem
  WebGL com coordenadas no cartão.
- [x] Nenhum texto integral protegido no código/dados; estado vazio honesto
  com link rotulado como tributo independente; importação local privada
  (PDF no navegador com prévia/confirmação, JSON/CSV/TXT), exportação e
  exclusão; explicação de onde fica e de que não sincroniza.
- [x] Apagar dados locais (verbetes, configurações, tokens) em um botão.
- [x] Fluxos de falha com mensagens úteis: imagem indisponível, sem
  verbetes, sem Client ID/conexão Spotify, virada de data, sem WebGL.
- [x] Nenhuma cobrança ou serviço pago ativado; nada publicado.

Depende de você (publicação/conta):

- [ ] Publicar em URL sua (Vercel Hobby ou alternativa) e confirmar o
  endereço acessível.
- [ ] Criar o app no Spotify for Developers, cadastrar a redirect URI final
  e colar o Client ID nas Configurações.
- [ ] Testar com a sua conta: leitura da playlist real, faixa do dia e se a
  reprodução continua na sequência da playlist após a faixa diária.
- [ ] Importar o seu PDF (ou JSON) em cada aparelho onde quiser o verbete
  completo — não há sincronização.
- [ ] Texto integral público só com autorização do detentor dos direitos;
  sem ela, vale termo + link (Feed/Space) e importação local (site).

## Créditos

- Textura diurna do globo: NASA Blue Marble (domínio público), via Wikimedia
  Commons. Luzes noturnas, especular e nuvens: exemplos do Three.js.
- Fotografias dos lugares: autores e licenças indicados em cada cartão, via
  Wikimedia Commons.
- *The Dictionary of Obscure Sorrows* é obra de John Koenig; este projeto não
  reproduz seu texto.
