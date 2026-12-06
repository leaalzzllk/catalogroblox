# Deploy completo do roblox-catalog-proxy

## Render: preparação para produção (sem deploy automático)

Esta seção cobre a configuração de um Web Service no Render. Não autorize nem
inicie um deploy até revisar o checklist final e obter aprovação explícita.

### Configuração do serviço

1. Conecte o repositório existente ao Render e crie um **Web Service**.
2. Use o branch de produção desejado e desative **Auto-Deploy** enquanto estiver
   preparando e validando a primeira publicação.
3. Configure:
   - Runtime: Node
   - Build Command: `npm ci --omit=dev`
   - Start Command: `npm start`
   - Health Check Path: `/health`
   - Node.js: selecione uma versão LTS suportada explicitamente no Render. O
     padrão varia conforme a data de criação do serviço; não dependa de um
     padrão implícito.
4. O Render fornece `PORT`. Não fixe uma porta em produção; o servidor usa
   `process.env.PORT` e escuta em `0.0.0.0`.

### Variáveis de ambiente no Render

Adicione em **Dashboard > serviço > Environment**. Não inclua segredos no
repositório, em arquivos `.env` commitados ou em logs.

| Variável | Obrigatória | Configuração |
|---|---:|---|
| `NODE_ENV` | Sim | `production` |
| `ADMIN_API_TOKEN` | Para habilitar o painel | Gere um segredo aleatório forte (pelo menos 32 bytes) e cadastre como variável secreta. Tokens menores deixam o painel desabilitado. |
| `DATABASE_URL` | Sim para PostgreSQL | Cadastre a **Internal Database URL** do Render Postgres como segredo. Sem ela, o serviço em produção falha ao iniciar; não usa o arquivo local como fallback. |
| `AFTERLIV_API_TOKEN` | Sim para operacoes de jogador | Segredo aleatorio de pelo menos 32 bytes, compartilhado somente entre a API e o backend confiavel do AFTERLIV. Nunca coloque no cliente Roblox. |
| `DATABASE_POOL_MAX` | Não | Máximo de conexões por instância; padrão `10`, máximo `50`. Ajuste ao plano do banco e ao número de instâncias. |
| `DATABASE_CONNECTION_TIMEOUT_MS` | Não | Timeout de conexão; padrão `5000` ms, máximo `120000`. |
| `DATABASE_IDLE_TIMEOUT_MS` | Não | Timeout de conexões ociosas; padrão `10000` ms, máximo `120000`. |
| `PORT` | Não configurar manualmente | Injetada pelo Render. |
| `CACHE_TTL_SECONDS` | Não | Opcional; padrão definido pela aplicação. |
| `THUMBNAIL_CACHE_TTL_SECONDS` | Não | Opcional; padrão definido pela aplicação. |
| `ROBLOX_REQUEST_TIMEOUT_MS` | Não | Opcional; padrão definido pela aplicação. |
| `ROBLOX_MAX_CONCURRENCY` | Não | Opcional; é por instância e não deve ser aumentado sem respeitar os limites do Roblox. |
| `ROBLOX_MAX_QUEUE` | Não | Opcional; limite da fila por instância. |
| `ROBLOX_QUEUE_WAIT_TIMEOUT_MS` | Não | Opcional; espera máxima na fila por instância. |
| `ROBLOX_MAX_RETRIES` | Não | Opcional; tentativas limitadas e sujeitas ao `Retry-After`. |
| `ROBLOX_MAX_RETRY_WAIT_MS` | Não | Opcional; teto de espera de retry. |
| `ROBLOX_CIRCUIT_FAILURE_THRESHOLD` | Não | Opcional; falhas consecutivas antes de abrir o circuit breaker. |
| `ROBLOX_CIRCUIT_RESET_MS` | Não | Opcional; tempo antes de testar recuperação do upstream. |
| `MAX_CATALOG_PAGES` | Não | Opcional; limita páginas agregadas por chamada. |
| `METRICS_MAX_SAMPLES` | Não | Opcional; limite de amostras locais em memória. |

O Render injeta `PORT`. `DATABASE_URL` e `AFTERLIV_API_TOKEN` são necessários
para persistência e rotas de jogador em produção; `ADMIN_API_TOKEN` é necessário
para habilitar o painel e a criação administrativa de skins. Cadastre cada
segredo diretamente no Dashboard e rotacione-o caso seja exposto. O painel
`/admin` e `/admin/metrics` exige `Authorization: Bearer <ADMIN_API_TOKEN>` e
deve ser validado apenas por um operador autorizado.

### PostgreSQL para skins e outfits

O armazenamento JSON continua disponível apenas em desenvolvimento local.
Quando `NODE_ENV=production`, a aplicação exige `DATABASE_URL` e um schema
migrado; não inicia com um fallback efêmero. O projeto não cria banco, não
executa migrações no startup e não faz deploy automaticamente.

O schema versão 1 contém:

- `players`: `roblox_user_id` (chave primária), `created_at`, `updated_at` e
  estado JSONB para claims, compras e estado de avatar.
- `skins`: `code` (chave primária), `name`, registro JSONB completo e índice
  compatível com a ordenação por data de criação.
- `outfits`: ID, proprietário com chave estrangeira para `players`, nome,
  `share_code` único, lista JSONB de itens/favoritos, campos extras preservados e
  timestamps. Há índice por proprietário e data de criação.

1. Antes de importar, mantenha uma cópia externa de `data/skins.json`. O arquivo
   original não é modificado nem removido pela migração.
   Consulte também [o relatório dos dois IDs legados não numéricos](docs/legacy-player-id-mapping.md).
   O importador os preserva como texto, mas as rotas privadas aceitam IDs Roblox
   numéricos; não faça mapeamento automático nem invente proprietários.
2. No Render Dashboard, use **New > PostgreSQL**. Escolha a mesma região do Web
   Service e confira plano, armazenamento e limites antes de confirmar a criação.
3. Na página do banco, copie a **Internal Database URL**. No Web Service, adicione
   `DATABASE_URL` como segredo; não use a URL externa entre serviços na mesma
   região.
4. Configure `NODE_ENV=production` e `AFTERLIV_API_TOKEN` como segredo no
   Dashboard. Gere o token fora do repositório, com pelo menos 32 bytes.
5. Execute `node src/db/migrate.js` uma vez antes do deploy da versão que usa o
   banco. Para a primeira migração, execute `node src/db/importLegacyJson.js`
   usando uma conexão segura com o banco; para importar outro arquivo, use
   `node src/db/importLegacyJson.js caminho\para\backup.json`. O importador retorna um
   relatório com registros inseridos, ignorados e falhas por coleção. Pode ser
   repetido sem duplicar registros. Não sobrescreve nem apaga o JSON de origem.
   A URL interna só funciona a partir de serviços Render na mesma região; para
   executar os comandos em outra máquina, use uma conexão externa protegida ou
   execute-os num ambiente privado que tenha acesso ao banco.
6. Execute `node src/db/check.js` e valide a conexão e a versão do schema. O serviço
   também executa essa verificação no startup; `/health` retorna HTTP 503 se o
   PostgreSQL estiver indisponível.
7. Cadastre a URL do banco e o token apenas como variáveis secretas. A aplicação
   não registra os valores dessas variáveis. A pool é limitada por instância;
   dimensione `DATABASE_POOL_MAX` considerando o máximo de réplicas e o limite
   de conexões do plano.

#### Autenticação e compatibilidade AFTERLIV

Os caminhos existentes e seus formatos de resposta continuam disponíveis.
Rotas de dados por jogador exigem `Authorization: Bearer <AFTERLIV_API_TOKEN>` e
`X-Afterliv-Player-Id: <roblox-user-id>`. O servidor compara qualquer `userId`
enviado no body/query com esse cabeçalho; IDs novos devem ser numéricos. O token
é segredo **server-to-server**: o backend do AFTERLIV deve validar a identidade
real do jogador e chamar a API. Não é seguro embutir o token em scripts ou
clientes Roblox. A leitura `GET /skins/outfits/:shareCode` e o teste público
`POST /skins/outfits/:shareCode/test` continuam públicos. Atualização e exclusão
de outfit verificam o proprietário. `POST /skins` requer `ADMIN_API_TOKEN`.

#### Backup, recuperação e rollback

- Antes da primeira migração, copie `data/skins.json` para fora do repositório e
  preserve essa cópia. O importador não a remove.
- Para recuperação PostgreSQL, use o backup/PITR do provedor ou uma exportação
  `pg_dump` protegida. Restaure primeiro em um banco novo e vazio; valide
  `node src/db/check.js` e os registros antes de mudar `DATABASE_URL`. Não use
  opções de restore que apaguem tabelas existentes sem um plano aprovado.
- Para reconstruir um banco vazio a partir do snapshot JSON, faça backup da
  cópia e execute, nessa ordem, `node src/db/migrate.js`,
  `node src/db/importLegacyJson.js "C:\caminho\seguro\skins.json"` e
  `node src/db/check.js`, com `DATABASE_URL` apontando somente para o destino
  aprovado. O importador não altera o arquivo de origem. IDs legados não
  numéricos continuam pendentes de mapeamento manual.
- Só depois de validar o destino, altere `DATABASE_URL` para apontar a aplicação
  ao banco restaurado. Mantenha o banco antigo e o snapshot até confirmar a
  recuperação e o funcionamento das rotas.
- Para um artefato JSON de recuperação/compatibilidade, execute
  `node src/db/exportLegacyJson.js caminho\para\skins-export.json`. O comando exige um
  destino novo e não sobrescreve arquivos. Ele exporta skins, compras, claims,
  avatar state e outfits.
- Faça rollback do código para uma versão compatível com PostgreSQL e mantenha
  a conexão com o mesmo banco. A versão anterior que usa apenas JSON não lê as
  alterações gravadas no PostgreSQL; não aponte o serviço de volta para o
  filesystem efêmero. Se for necessário restaurar o banco, use um novo banco
  vazio ou o procedimento de recuperação do Render, valide os dados e só então
  altere a variável `DATABASE_URL`.

#### Custos e limites

Nenhum banco foi criado nesta implementação e nenhum custo foi iniciado. Os
testes locais usam PGlite e não provisionam infraestrutura. Comparação
consultada em 2026-12-06; preços e limites mudam, então confirme no painel do
provedor antes de provisionar:

| Provedor | Opção/custo consultado | Persistência, backups e recuperação | Limites/observações |
|---|---|---|---|
| Render PostgreSQL | Free: US$ 0; planos pagos listados a partir de US$ 6/mês, armazenamento à parte. | Free expira após 30 dias e não tem backup gerenciado. Planos pagos oferecem backups e recuperação conforme plano; mesma região permite usar URL interna entre o serviço e o banco. | Free listado com 1 GB e 100 conexões; não recomendado para produção. Paid é a integração operacional mais simples se a API também estiver no Render. |
| Neon | Free permanente: US$ 0, até 1 GB e 100 CU-hours por projeto; Launch é por uso (a página consultada estima cerca de US$ 15/mês para banco pequeno). | Free mantém janela de histórico curta (6 horas) e um snapshot manual; Launch lista 7 dias de histórico. Restore instantâneo/snapshots adicionais podem ter cobrança separada. | Scale-to-zero no Free pode adicionar latência após inatividade. Limites de compute/armazenamento; confirme conexão, SSL e preço estimado no painel. |
| Supabase | Free: US$ 0; Pro a partir de US$ 25/mês. | Free pausa após uma semana sem atividade e não oferece backups automáticos. Pro inclui backup diário com retenção de 7 dias; PITR é adicional. | Banco Free limitado a 500 MB; Pro inclui armazenamento de banco conforme plano. Compute e conexões variam conforme o projeto/plano. |

Fontes oficiais: [Render pricing](https://render.com/pricing#postgresql),
[Render Free Postgres](https://render.com/docs/free#free-postgres) e
[backups Render](https://render.com/docs/postgresql-backups);
[Neon pricing](https://neon.com/pricing) e
[Neon backups](https://neon.com/docs/manage/backups);
[Supabase pricing](https://supabase.com/pricing) e
[Supabase backups](https://supabase.com/docs/guides/platform/backups).

**Escolha pendente:** Render pago oferece a configuração mais direta para um
Web Service no Render e conectividade privada na mesma região. Neon Free pode
servir para avaliação, mas não equivale a uma configuração com recuperação
robusta. Supabase Pro oferece backups gerenciados, com custo inicial maior.
Nenhuma opção foi escolhida ou criada. A pool padrão da aplicação abre até 10
conexões por instância; dimensione-a considerando o limite total do plano e o
número máximo de instâncias.

### Limitações de armazenamento e múltiplas instâncias

- O cache, a fila, o circuit breaker e as métricas são locais ao processo. Duas
  instâncias não compartilham cache, limites ou histórico; cada instância pode
  realizar sua própria chamada ao Roblox para a mesma consulta.
- PostgreSQL compartilha as skins/outfits entre instâncias; cache e métricas
  ainda não são compartilhados.
- O projeto ainda não configura Redis nem armazenamento distribuído.

### Checklist antes de autorizar o primeiro deploy

- Confirmar que `npm ci` funciona e que `npm audit` e `npm audit --omit=dev`
  continuam sem vulnerabilidades; não usar `npm audit fix` indiscriminadamente.
- Confirmar branch/commit, comandos de build e start, região e versão do Node.
- Cadastrar `NODE_ENV=production` e, se necessário, o segredo
  `ADMIN_API_TOKEN` diretamente no Render.
- Cadastrar `DATABASE_URL` e `AFTERLIV_API_TOKEN` como segredos; atualizar o
  backend AFTERLIV para chamar as rotas privadas com os cabeçalhos requeridos.
  Consulte [a integração server-side Roblox](docs/afterliv-server-integration.md)
  e os exemplos em [examples/roblox](examples/roblox).
- Criar/configurar o PostgreSQL, executar `node src/db/migrate.js`, importar o JSON e guardar
  o relatório/backup antes do deploy.
- Executar `npm test` e os smoke tests locais antes de habilitar Auto-Deploy.
- Após a autorização, validar `/health`, as rotas legadas usadas pelo jogo,
  autenticação do painel, logs e disponibilidade do upstream.

### Rollback no Render

1. Registre o commit/versão atualmente em produção antes de cada publicação.
2. Se a validação pós-deploy falhar, abra **Deploys**, escolha o último deploy
   bem-sucedido e use **Rollback**.
3. Verifique a saúde do serviço e repita os smoke tests das rotas legadas.
4. Confirme `DATABASE_URL` e a disponibilidade dos dados persistidos no
   PostgreSQL; rollback de código não reverte os dados do banco.
5. O rollback iniciado pelo Dashboard desativa Auto-Deploy; reative-o somente
   depois de revisar o branch e o próximo deploy planejado.

Nenhum deploy ou rollback deve ser iniciado sem autorização explícita.

Este guia mostra o caminho mais rápido para deixar o projeto no GitHub, subir no Railway e usar no seu jogo Roblox.

## 1) Pré-requisitos

- Node.js instalado
- Git instalado no seu computador
- Conta no GitHub
- Conta no Railway

Se você não tiver Git, instale aqui:
- https://git-scm.com/download/win

## 2) Preparar o projeto local

No diretório do projeto:

```powershell
cd "C:\Users\FELIPE\Downloads\roblox-catalog-proxy\roblox-catalog-proxy"
```

Verifique se tudo está pronto:

```powershell
npm install
npm run dev
```

Isso é só para testar localmente. O projeto está pronto quando o servidor subir em `http://localhost:3000`.

## 3) Criar repositório no GitHub

1. Vá em `https://github.com`
2. Clique em `New repository`
3. Nomeie, por exemplo: `roblox-catalog-proxy`
4. Deixe como público ou privado
5. Não marque `Initialize this repository with README`
6. Crie o repositório

## 4) Inicializar git localmente e enviar para GitHub

No terminal do projeto, execute:

```powershell
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/<seu-usuario>/<seu-repo>.git
git push -u origin main
```

Substitua `<seu-usuario>` e `<seu-repo>` pelo seu usuário e nome do repositório.

## 5) Deploy no Railway

1. Acesse `https://railway.app`
2. Clique em `New Project`
3. Escolha `Deploy from GitHub`
4. Autorize o GitHub se precisar
5. Selecione o repositório `roblox-catalog-proxy`
6. Railway deve detectar Node.js automaticamente
7. Configure se necessário:
   - Build command: `npm install`
   - Start command: `npm start`
8. Clique em `Deploy`

Railway irá gerar uma URL pública, por exemplo:

```text
https://<seu-projeto>.up.railway.app
```

### Variáveis de ambiente opcionais

Se quiser customizar:

- `CACHE_TTL_SECONDS`
- `THUMBNAIL_CACHE_TTL_SECONDS`
- `ROBLOX_REQUEST_TIMEOUT_MS`
- `ROBLOX_MAX_CONCURRENCY`
- `ROBLOX_MAX_QUEUE`
- `ROBLOX_QUEUE_WAIT_TIMEOUT_MS`
- `ROBLOX_MAX_RETRIES`
- `ROBLOX_MAX_RETRY_WAIT_MS`
- `ROBLOX_CIRCUIT_FAILURE_THRESHOLD`
- `ROBLOX_CIRCUIT_RESET_MS`
- `MAX_CATALOG_PAGES`
- `ADMIN_API_TOKEN` (segredo; necessário para habilitar o painel)
- `METRICS_MAX_SAMPLES`

Não é necessário definir `PORT` no Railway.

## 6) Testar o endpoint público

Depois do deploy, acesse no navegador:

```text
https://<seu-projeto>.up.railway.app/
```

Testes úteis:

```text
https://<seu-projeto>.up.railway.app/catalog?keyword=ninja
https://<seu-projeto>.up.railway.app/item/527373900
https://<seu-projeto>.up.railway.app/thumbnail/527373900
```

## 7) Usar no Roblox

No Roblox Studio, ative o `HttpService` e adicione o domínio do Railway nas configurações de segurança.

Exemplo de código Lua:

```lua
local HttpService = game:GetService("HttpService")
local baseUrl = "https://<seu-projeto>.up.railway.app"

local function getItem(itemId)
    local url = string.format("%s/item/%d", baseUrl, itemId)
    local response = HttpService:GetAsync(url)
    return HttpService:JSONDecode(response)
end

local itemData = getItem(527373900)
print(itemData.name)
print(itemData.price)
```

Use o endpoint `GET /catalog` para buscas e `GET /thumbnail/:id` para miniaturas.

## 8) Se quiser um teste rápido com ngrok

Se ainda não tiver deploy público e quiser testar rápido, use `ngrok`:

```powershell
ngrok http 3000
```

Isso cria uma URL pública temporária que pode ser usada no Roblox apenas para testes.

## 9) Observação importante

A API local (`localhost:3000`) funciona apenas no seu PC. Para o jogo publicado no Roblox, você precisa da URL pública do Railway.
