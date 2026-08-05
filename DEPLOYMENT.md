# Deploy completo do roblox-catalog-proxy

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
