# roblox-catalog-proxy

API REST em Node.js (Express) que atua como **proxy** para o catálogo oficial do Roblox. Ela não reimplementa nada por conta própria: apenas chama os endpoints oficiais do Roblox, normaliza as respostas e adiciona cache para reduzir o número de requisições.

## APIs oficiais usadas

| Finalidade | Endpoint oficial |
|---|---|
| Busca no catálogo (com paginação por cursor) | `GET https://catalog.roblox.com/v1/search/items/details` — documentado em [Creator Store queries](https://create.roblox.com/docs/projects/assets/api) |
| Detalhes de um item (Asset ou Bundle) | `POST https://catalog.roblox.com/v1/catalog/items/details` — mesmo endpoint que o site roblox.com usa para carregar a página de um item. Não aparece na página de docs "Creator Store queries" citada acima, mas é servido publicamente pelo domínio oficial `catalog.roblox.com` e tem swagger público em `https://catalog.roblox.com/docs`. **Não existe hoje um `GET /v1/assets/{id}` documentado oficialmente para item único** — este é o mecanismo real que o próprio Roblox usa para essa finalidade, por isso o adotamos como a melhor alternativa oficial disponível. |
| Miniaturas de assets | `GET https://thumbnails.roblox.com/v1/assets` |
| Miniaturas de bundles | `GET https://thumbnails.roblox.com/v1/bundles/icons` |

Nenhum endpoint não oficial, "reverso" de terceiros, ou inventado é usado.

## Limitações conhecidas da API oficial (e como o projeto contorna)

- **Não existe um parâmetro de busca "por ID"** no endpoint de search (`v1/search/items/details`). Por isso `GET /item/:id` usa o endpoint `catalog/items/details`, que exige informar se o item é `Asset` ou `Bundle`. Como o cliente da nossa API só passa um ID, o `itemController` tenta primeiro como `Asset` e, se não encontrar, tenta como `Bundle` (você também pode forçar com `?itemType=Asset` ou `?itemType=Bundle` para economizar uma chamada).
- **O `Limit` do endpoint de busca só aceita 10, 28 ou 30.** Qualquer outro valor enviado em `?limit=` é normalizado para 30.
- **Emotes e animações** não têm uma "Category" própria dedicada na Marketplace API pública — eles são acessados via `Subcategory=39` (EmoteAnimations) e `Subcategory=27` (AvatarAnimations) dentro da `Category=12` (AvatarAnimations), exatamente como documentado pelo Roblox.
- `/catalog/animationpacks` força `subcategory=38` (AnimationBundles) e retorna apenas pacotes de animações.
- `/catalog/emotes` força `subcategory=39` (EmoteAnimations) e retorna apenas emotes.
- `/catalog/animations` é um atalho mais amplo que usa `subcategory=27` (AvatarAnimations) e pode retornar tanto emotes quanto pacotes de animação, além de outros resultados nessa categoria geral.
- **Cabelos** ("hair") não são um item isolado no Roblox — eles fazem parte da subcategoria `HairAccessories` (20), dentro de `Accessories`. O atalho `/catalog/hair` aponta para essa subcategoria oficial.
- Os endpoints de thumbnail retornam `state: "Pending"` quando o Roblox ainda está processando a imagem. Nesses casos `imageUrl` pode vir vazio; a nossa API repassa esse estado para o cliente em vez de inventar uma URL.

## Requisitos

- Node.js 18+
- Acesso de saída à internet (a API precisa alcançar `catalog.roblox.com` e `thumbnails.roblox.com`)

## Instalação e execução

```bash
npm install
npm start
```

O servidor sobe em `http://localhost:3000` por padrão (configurável via variável de ambiente `PORT`).

Para desenvolvimento com reload automático:

```bash
npm run dev
```

Copie `.env.example` para `.env` se quiser customizar porta, timeouts e TTL do cache:

```bash
cp .env.example .env
```

## Deploy no Railway

Este projeto já está pronto para deploy no Railway. O Railway detecta o Node.js automaticamente e usa o script `npm start`.

Passos básicos:

1. Publique este repositório no GitHub.
2. Em Railway, clique em `New Project` e escolha `Deploy from GitHub`.
3. Selecione este repositório.
4. O Build Command pode ser `npm install` e o Start Command deve ser `npm start`.
5. Configure variáveis de ambiente no painel do Railway, se quiser alterar `CACHE_TTL_SECONDS`, `THUMBNAIL_CACHE_TTL_SECONDS` ou `ROBLOX_REQUEST_TIMEOUT_MS`.

A URL pública do Railway será algo como:

```text
https://<seu-projeto>.up.railway.app
```

O `PORT` é definido automaticamente pelo Railway, então você não precisa alterar nada no código.

## Preparação para produção no Render

Para configurar um Web Service no Render sem publicar automaticamente, siga
[DEPLOYMENT.md](./DEPLOYMENT.md#render-preparação-para-produção-sem-deploy-automático).
Configure `npm ci --omit=dev`, `npm start` e o health check `/health`. O Render
injeta `PORT`; `ADMIN_API_TOKEN` deve ser cadastrado como segredo no Dashboard
para habilitar o painel administrativo.

O cache e as métricas são locais ao processo, e `data/skins.json` usa o
filesystem local apenas em desenvolvimento. Em produção, configure PostgreSQL
com `DATABASE_URL`; veja [DEPLOYMENT.md](./DEPLOYMENT.md#postgresql-para-skins-e-outfits)
para migração, autenticação do AFTERLIV, backup e limites. Cache e métricas
continuam locais por instância.

## Estrutura do projeto

```
roblox-catalog-proxy/
├── package.json
├── .env.example
├── README.md
└── src/
    ├── server.js                  # bootstrap do Express
    ├── config/
    │   └── constants.js           # mapeamentos oficiais de Category/Subcategory/SortType/AssetType
    ├── services/
    │   ├── robloxService.js       # chamadas HTTP para catalog.roblox.com e thumbnails.roblox.com
    │   └── cacheService.js        # cache em memória (node-cache)
    ├── controllers/
    │   ├── catalogController.js   # busca e listagem por categoria
    │   ├── itemController.js      # detalhes de um item
    │   └── thumbnailController.js # miniaturas
    ├── routes/
    │   ├── catalogRoutes.js
    │   ├── itemRoutes.js
    │   └── thumbnailRoutes.js
    └── middleware/
        └── errorHandler.js
```

## Endpoints

### Versão da API

Os endpoints existentes permanecem disponíveis sem prefixo. Aliases compatíveis também estão disponíveis sob `/v1`, por exemplo `/v1/catalog`, `/v1/item/:id`, `/v1/thumbnail/:id`, `/v1/skins` e `/v1/health`. Novas versões podem ser adicionadas sem remover os caminhos atuais usados pelo AFTERLIV.

### `GET /catalog`
Busca livre no catálogo (equivalente direto ao `v1/search/items/details`).
Por padrão, quando `maxPages` não é informado, ele busca 2 páginas e retorna até 50 itens em uma lista única.

Query params:

| Param | Descrição |
|---|---|
| `keyword` | Palavra-chave de busca |
| `category` | Código numérico de `Category` (veja `GET /catalog/types` ou a tabela oficial) |
| `subcategory` | Código numérico de `Subcategory` |
| `creatorTargetId` / `creatorType` / `creatorName` | Filtrar por criador |
| `minPrice` / `maxPrice` | Faixa de preço em Robux |
| `paid` | `true` ou `1` para forçar itens pagos |
| `free` | `true` ou `1` para forçar itens grátis |
| `categoryName` | Nome amigável de categoria, por exemplo `accessories`, `clothing`, `avataranimations` |
| `subcategoryName` | Nome amigável de subcategoria, por exemplo `hats`, `faces`, `shirts`, `hairaccessories` |
| `sortType` | `relevance` \| `favorited` \| `sales` \| `updated` \| `priceAsc` \| `priceDesc` (ou o número direto) |
| `sortAggregation` | `pastDay` \| `pastWeek` \| `pastMonth` \| `allTime` (ou o número direto) |
| `limit` | 10, 28 ou 30 |
| `cursor` | Cursor de paginação (`nextPageCursor`/`previousPageCursor` da resposta anterior) |
| `ids` | IDs de itens separados por vírgula ou espaço. Retorna apenas os itens correspondentes (`Asset` ou `Bundle`). |
| `animationId` / `animationIds` | IDs de animações públicas ou itens de catálogo de animação. Retorna animações, emotes e pacotes de animação com `animationKind`, `animationId` e `publicAnimationId`. |
| `thumbSize` | Tamanho da miniatura anexada a cada item (padrão `420x420`) |
| `skipThumbnails` | `true` ou `1` para pular a busca de miniaturas e retornar itens mais rapidamente |

> A API aceita também os nomes de parâmetro oficiais do Roblox, como `Keyword`, `Category`, `Subcategory`, `SortType`, `SortAggregation`, `MinPrice`, `MaxPrice`, `CreatorTargetId`, `CreatorType`, `CreatorName` e `Cursor`. Isso torna o proxy compatível com queries escritas no estilo do catálogo Roblox.
| `maxPages` | Quantas páginas seguir automaticamente (padrão `2` no `/catalog`, retorna até 50 itens; `0` para apenas a primeira página) |
| `flat` | `true` ou `1` para retornar uma lista única de itens em vez de páginas |

Exemplo:

```bash
curl "http://localhost:3000/catalog?keyword=ninja&sortType=sales&limit=30"
curl "http://localhost:3000/catalog?keyword=ninja&skipThumbnails=true&limit=30"
curl "http://localhost:3000/catalog?ids=123,456&skipThumbnails=true"
curl "http://localhost:3000/catalog?animationId=123456789&skipThumbnails=true"
```

Usar `skipThumbnails=true` é útil quando a UI precisa da lista de itens rapidamente e pode carregar as imagens depois.

Paginação infinita: pegue `nextPageCursor` da resposta e reenvie como `?cursor=...` na próxima chamada, mantendo os demais parâmetros iguais (exigência da própria API do Roblox).

```bash
curl "http://localhost:3000/catalog?keyword=ninja&cursor=2_1_c541d05046b5c1c78a5d386b5e302243"
```

### `GET /catalog/types`
Lista os atalhos de categoria disponíveis para `/catalog/:type`.

### `GET /catalog/filters`
Retorna as categorias e subcategorias disponíveis para uso direto na API.
Use `categoryName` e `subcategoryName` para filtrar como no Roblox, sem precisar decor o número.

### `GET /catalog/pages`
Busca várias páginas do catálogo de uma só vez usando `nextPageCursor` internamente.
Parâmetros adicionais: `maxPages` (quantas páginas buscar, padrão `5`) e `thumbSize`.

### `GET /catalog/:type`
Atalhos prontos para as categorias pedidas, cada um mapeado para a `Subcategory`/`Category` oficial correspondente:

`hats`, `hair`, `faces`, `accessories`, `shirts`, `tshirts`, `pants`, `bundles`, `animations`, `animationpacks`, `emotes`, `headaccessories`, `neckaccessories`, `shoulderaccessories`, `waistaccessories`, `backaccessories`, `frontaccessories`, `faceaccessories`, `gear`.

Cada item retornado agora inclui `uiSection`, `uiGroup` e `roblox`, com os dados brutos do Roblox necessários para usos avançados como animações via ID.

Itens de animação também trazem:
- `animationId` — o ID do item para uso no mapa
- `animationKind` — `emote`, `animation`, ou `animationpack`

Grupos de UI principais:

- `Corpo`
  - `heads`, `faces`, `corpo`, `torso`, `bracoDireito`, `bracoEsquerdo`, `pernaDireita`, `pernaEsquerda`
- `Roupas`
  - `shirts`, `tshirts`, `pants`, `shorts`, `skirts`, `dresses`, `sweaters`, `layered`, `footwear`, `roupa`
- `Acessórios`
  - `hats`, `cabelo`, `acessorios`, `headaccessories`, `neckaccessories`, `shoulderaccessories`, `frontaccessories`, `backaccessories`, `waistaccessories`
- `Maquiagem`
  - `maquiagem`
- `Animações`
  - `emotes`, `animationpacks`, `animacoes`
- `Outros`
  - `bundles`, `gear`, `unknown`

Aceita os mesmos filtros de `/catalog` (`keyword`, `cursor`, `limit`, `sortType`, etc).

```bash
curl "http://localhost:3000/catalog/hats?keyword=crown&limit=10"
curl "http://localhost:3000/catalog/emotes?limit=28"
curl "http://localhost:3000/catalog/animationpacks?limit=28"
curl "http://localhost:3000/catalog/animacoes?keyword=dance"
```

### `GET /item/:id`
Detalhes de um item específico (Asset ou Bundle): nome, `AssetId`, preço, criador, descrição, tipo e miniatura.

O retorno inclui também dados brutos do Roblox em `roblox`, além de campos adicionais para animações:
- `animationId` — o ID do item quando for emote/animação/pacote de animação
- `animationKind` — `emote`, `animation`, ou `animationpack`

Query params opcionais: `itemType=Asset|Bundle` (evita a tentativa dupla), `thumbSize`.

```bash
curl "http://localhost:3000/item/527373900"
curl "http://localhost:3000/item/195/?itemType=Bundle"
```

### `GET /thumbnail/:id`
Miniatura oficial de um item.

Query params: `type=asset|bundle` (padrão `asset`), `size` (uma das dimensões suportadas pelo Roblox, padrão `420x420`), `format=Png|Jpeg`, `redirect=true` (responde com `302` direto para a URL da imagem — útil para usar em `<img src="http://localhost:3000/thumbnail/123?redirect=true">`).

```bash
curl "http://localhost:3000/thumbnail/527373900"
curl "http://localhost:3000/thumbnail/195?type=bundle&size=150x150"
```

### `GET /thumbnail/batch?ids=1,2,3&type=asset`
Endpoint bônus (não pedido explicitamente, mas útil) para buscar miniaturas de vários itens de uma vez só, evitando N chamadas separadas. Limite de 100 ids por chamada (mesmo limite da API oficial).

### `GET /health`
Status da API e estatísticas do cache (hits/misses).

## Cache

Todas as chamadas às APIs do Roblox passam por um cache em memória (`node-cache`):

- Buscas no catálogo e detalhes de item: TTL padrão de 15 minutos (`CACHE_TTL_SECONDS`).
- Miniaturas: TTL padrão de 1 hora (`THUMBNAIL_CACHE_TTL_SECONDS`), já que thumbnails mudam com pouca frequência.

Isso evita bater no rate limit do Roblox quando vários clientes pedem os mesmos dados em um curto intervalo. O cache é por processo (em memória) — se você rodar várias instâncias, cada uma terá seu próprio cache; para cache compartilhado entre instâncias, troque `node-cache` por Redis no `cacheService.js`.

Consultas idênticas concorrentes no mesmo processo compartilham a mesma operação pendente (*single-flight*). Os TTLs continuam configuráveis por `CACHE_TTL_SECONDS` e `THUMBNAIL_CACHE_TTL_SECONDS`; dados expirados não são servidos indefinidamente. O `/health` inclui uso de memória e o estado atual dos limites/circuit breakers do upstream.

## Proteção do upstream e limites

As chamadas a `catalog.roblox.com` e `thumbnails.roblox.com` compartilham, por processo, um limite de concorrência e uma fila limitada. Respostas `429`, `503` e `504` recebem no máximo duas tentativas adicionais por padrão; `Retry-After` em segundos ou data HTTP é respeitado. Se o tempo solicitado exceder `ROBLOX_MAX_RETRY_WAIT_MS`, a chamada termina com o erro upstream em vez de repetir antes da hora. Falhas transitórias consecutivas abrem temporariamente o circuit breaker de cada origem. Os controles não tentam contornar limites definidos pelo Roblox.

Variáveis opcionais:

| Variável | Padrão | Finalidade |
|---|---:|---|
| `ROBLOX_MAX_CONCURRENCY` | `4` | Máximo de chamadas simultâneas a qualquer origem Roblox, por processo |
| `ROBLOX_MAX_QUEUE` | `100` | Chamadas aguardando uma vaga; chamadas além desse limite recebem `503` |
| `ROBLOX_QUEUE_WAIT_TIMEOUT_MS` | `5000` | Tempo máximo de espera na fila antes de responder `503` |
| `ROBLOX_MAX_RETRIES` | `2` | Tentativas adicionais para `429`, `503` e `504` |
| `ROBLOX_MAX_RETRY_WAIT_MS` | `3000` | Espera máxima aceitável antes de tentar novamente |
| `ROBLOX_CIRCUIT_FAILURE_THRESHOLD` | `5` | Falhas transitórias consecutivas antes de abrir o circuit breaker |
| `ROBLOX_CIRCUIT_RESET_MS` | `30000` | Período até uma chamada de teste após abertura do breaker |
| `MAX_CATALOG_PAGES` | `10` | Teto de páginas agregadas em `/catalog/pages` e `/catalog/all` |
| `METRICS_MAX_SAMPLES` | `5000` | Máximo de requisições mantidas para percentis e agregações do painel |

Execute `npm test` para rodar os testes automatizados, incluindo os testes PostgreSQL locais e os smoke tests das rotas.

Os testes PostgreSQL usam PGlite local e não provisionam um banco Render. Para
criar o schema e migrar os dados manualmente, use `node src/db/migrate.js`,
`node src/db/check.js` e `node src/db/importLegacyJson.js`. A exportação de
compatibilidade `node src/db/exportLegacyJson.js caminho\para\skins-export.json`
nunca sobrescreve um arquivo existente.

### Persistência de skins e outfits

- Em desenvolvimento, os endpoints de catálogo de skins continuam usando
  `data/skins.json`.
- Em produção, PostgreSQL é obrigatório. O startup falha se `DATABASE_URL` ou
  as migrações estiverem ausentes; não há fallback para armazenamento efêmero.
- As rotas que leem ou alteram dados de jogador exigem `AFTERLIV_API_TOKEN` no
  cabeçalho Bearer e `X-Afterliv-Player-Id`. O token é exclusivo do backend do
  AFTERLIV; não o inclua no jogo/cliente. As leituras públicas de outfit por
  share code e o endpoint de teste permanecem disponíveis.
- `PATCH /skins/outfits/:shareCode` e `DELETE /skins/outfits/:shareCode`
  permitem alterações apenas ao proprietário. `POST /skins` exige
  `ADMIN_API_TOKEN`.

| Método e caminho | Acesso | Resultado |
|---|---|---|
| `GET /skins`, `GET /skins/:code`, `GET /skins/:code/items` | Público | Lista/consulta o catálogo de skins |
| `POST /skins` | `ADMIN_API_TOKEN` | Cria uma skin global |
| `POST /skins/:code/claim`, `POST /skins/:code/purchase`, `POST /skins/:code/equip`, `POST /skins/:code/unequip` | AFTERLIV | Atualiza os dados do jogador autenticado |
| `GET /skins/user`, `GET /skins/user/purchases` | AFTERLIV | Lista claims/compras do jogador autenticado |
| `GET /skins/avatar/inventory`, `GET /skins/avatar/preview`, `GET /skins/avatar/builder-state` | AFTERLIV | Consulta estado de avatar do jogador |
| `POST /skins/avatar/equip`, `POST /skins/avatar/unequip` | AFTERLIV | Atualiza estado de avatar |
| `POST /skins/outfits`, `GET /skins/outfits/user` | AFTERLIV | Cria/lista outfits próprios |
| `GET /skins/outfits/:shareCode`, `POST /skins/outfits/:shareCode/test` | Público | Compartilhamento e teste por código |
| `POST /skins/outfits/:shareCode/purchase`, `POST /skins/outfits/:shareCode/favorite` | AFTERLIV | Registra ação do jogador |
| `PATCH` ou `DELETE /skins/outfits/:shareCode` | AFTERLIV + proprietário | Atualiza ou remove somente o outfit próprio |

As mesmas rotas continuam disponíveis sob `/v1/skins`. Respostas de erro para
token inválido, jogador divergente e storage indisponível usam HTTP 401, 403 e
503, respectivamente. Exemplo de chamada do backend AFTERLIV:

```http
Authorization: Bearer <AFTERLIV_API_TOKEN>
X-Afterliv-Player-Id: <roblox-user-id>
```

Esses limites são locais a cada processo, não globais entre réplicas. Sem Redis ou outro serviço compartilhado provisionado, cache, concorrência e circuit breaker não são compartilhados entre instâncias; configure uma única réplica ou adicione infraestrutura distribuída antes de escalar horizontalmente.

## Erros

Erros retornados pelo Roblox (ex.: parâmetros inválidos, item não encontrado, rate limit) são repassados com o mesmo status HTTP e uma mensagem normalizada, por exemplo:

```json
{ "error": "[searchCatalog] Invalid cursor", "robloxErrors": [{ "code": 0, "message": "Invalid cursor", "field": "cursor" }] }
```

Erros 429 que incluam `Retry-After` preservam esse cabeçalho na resposta do proxy. Falhas por fila cheia ou circuito aberto respondem 503 sem expor credenciais.

## Monitoramento administrativo

Configure `ADMIN_API_TOKEN` como segredo aleatório de pelo menos 32 bytes no ambiente de hospedagem para habilitar `GET /admin` e `GET /admin/metrics`. Tokens menores e token ausente mantêm o painel desabilitado. Envie o token somente no cabeçalho `Authorization: Bearer <token>`; não use query string. A comparação do token é feita em tempo constante e as respostas administrativas usam `Cache-Control: no-store`.

O painel oferece filtros de 5 minutos, 1 hora, 24 horas e 7 dias, com requisições/minuto, média, P50/P95/P99, 429/5xx, acerto do cache, uso de memória, categorias e pesquisas mais acessadas, itens vistos com maior frequência, itens recentes e falhas recentes. Métricas e histórico são agregados em memória por instância, limitados por `METRICS_MAX_SAMPLES` (padrão 5.000) e reiniciam junto com o processo. Itens e pesquisas populares são métricas próprias de observação da API; não representam vendas ou números de popularidade fornecidos pelo Roblox.

## Aviso

Este projeto consome exclusivamente endpoints públicos e oficiais do domínio `roblox.com`. Ele não requer autenticação porque os dados de catálogo, itens e thumbnails consultados aqui são públicos. Respeite os [Termos de Uso da API do Roblox](https://en.help.roblox.com/hc/en-us/articles/115004647846) e evite volumes de requisição abusivos mesmo com o cache habilitado.
