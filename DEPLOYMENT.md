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
| `AFTERLIV_API_TOKEN` | Sim para operacoes de jogador | Segredo aleatorio de pelo menos 32 bytes, compartilhado somente entre a API e o backend confiavel do AFTERLIV. Nunca coloque no cliente Roblox. |
| `SKIN_DATA_FILE` | Não | Caminho alternativo para o arquivo JSON; por padrão `data/skins.json`. No Render, o filesystem comum é efêmero. |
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

O Render injeta `PORT`. Não é necessário configurar banco de dados. `AFTERLIV_API_TOKEN`
é necessário para as rotas privadas de jogador; `ADMIN_API_TOKEN` habilita o
painel e a criação administrativa de skins. Cadastre esses tokens diretamente
no Dashboard e rotacione-os caso sejam expostos. O painel `/admin` e
`/admin/metrics` exige `Authorization: Bearer <ADMIN_API_TOKEN>` e deve ser
validado apenas por um operador autorizado.
Se `DATABASE_URL` ainda estiver configurada no serviço, remova-a; a aplicação
não usa mais essa variável.

### Armazenamento JSON de skins e outfits

Em todos os ambientes, a API lê e grava skins, claims, compras, estado de avatar
e outfits em `data/skins.json`. Defina `SKIN_DATA_FILE` apenas se precisar usar
outro caminho. Nenhuma variável `DATABASE_URL`, banco, schema ou migração é
necessária para iniciar o serviço.

O filesystem comum do Render é efêmero. As alterações feitas durante a execução
podem desaparecer quando o serviço reinicia, é substituído ou recebe um novo
deploy; o arquivo incluído no repositório volta a ser a versão inicial do
deploy. O armazenamento também é local a cada instância. Mantenha uma única
instância/processo e não use este modo se precisar de persistência garantida.

Faça uma cópia segura de `data/skins.json` antes de alterar os dados originais.
O arquivo não deve conter segredos. Para restaurar em desenvolvimento, pare o
serviço e substitua o arquivo pelo backup validado antes de iniciar novamente.
O Render não oferece persistência desses arquivos no filesystem comum; não há
backup automático das alterações em runtime.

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

- Mantenha uma cópia externa e protegida de `data/skins.json` antes de editar
  registros. O serviço não cria backup automático das alterações em runtime.
- Para restaurar localmente, pare o servidor, valide o backup, substitua o JSON
  e reinicie. Não substitua o arquivo por um backup não verificado.
- No Render, arquivos gravados no filesystem comum não sobrevivem de forma
  garantida a reinícios ou deploys. Um rollback de código também não recupera
  mudanças que só existiam na instância efêmera.

#### Custos e limites

Nenhum serviço de banco de dados é usado ou necessário. O JSON usa o espaço de
disco do serviço Render, sujeito aos limites do plano, mas esse filesystem é
efêmero e não substitui armazenamento persistente nem backup.

### Limitações de armazenamento e múltiplas instâncias

- O cache, a fila, o circuit breaker e as métricas são locais ao processo. Duas
  instâncias não compartilham cache, limites ou histórico; cada instância pode
  realizar sua própria chamada ao Roblox para a mesma consulta.
- O arquivo JSON também é local à instância e não é compartilhado. Não escale
  horizontalmente: jogadores podem receber estados diferentes conforme a
  instância que atende cada requisição.
- O projeto não configura Redis, disco persistente nem armazenamento distribuído.

### Checklist antes de autorizar o primeiro deploy

- Confirmar que `npm ci` funciona e que `npm audit` e `npm audit --omit=dev`
  continuam sem vulnerabilidades; não usar `npm audit fix` indiscriminadamente.
- Confirmar branch/commit, comandos de build e start, região e versão do Node.
- Cadastrar `NODE_ENV=production` e, se necessário, o segredo
  `ADMIN_API_TOKEN` diretamente no Render.
- Cadastrar `AFTERLIV_API_TOKEN` como segredo; atualizar o backend AFTERLIV
  para chamar as rotas privadas com os cabeçalhos requeridos.
  Consulte [a integração server-side Roblox](docs/afterliv-server-integration.md)
  e os exemplos em [examples/roblox](examples/roblox).
- Aceitar a limitação de persistência do filesystem comum ou não usar este modo
  para dados de jogadores que precisem sobreviver a reinícios/deploys.
- Executar `npm test` e os smoke tests locais antes de habilitar Auto-Deploy.
- Após a autorização, validar `/health`, as rotas legadas usadas pelo jogo,
  autenticação do painel, logs e disponibilidade do upstream.

### Rollback no Render

1. Registre o commit/versão atualmente em produção antes de cada publicação.
2. Se a validação pós-deploy falhar, abra **Deploys**, escolha o último deploy
   bem-sucedido e use **Rollback**.
3. Verifique a saúde do serviço e repita os smoke tests das rotas legadas.
4. Lembre que o filesystem comum do Render é efêmero; rollback de código não
   recupera alterações JSON que já desapareceram da instância.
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
