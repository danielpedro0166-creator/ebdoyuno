# EB do YUNO — Site de patentes

## Rodar no VS Code
1. Node 22.5 ou mais novo.
2. Terminal na pasta eb-yuno: `npm.cmd install` e depois `npm.cmd start` (Windows PowerShell).
3. Copie `.env.example` para `.env` e preencha (veja abaixo). Abra http://localhost:3000

## Prévia sem login (dados de exemplo)
- Abra `public/index.html` direto no navegador (duplo clique) ou acesse `/?previa` no site.
- Mostra todas as telas com dados fictícios. Nada é salvo e nenhum acesso real é liberado.

## Variáveis (.env no computador, Variables no Railway)
BASE_URL, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_PUBLIC_KEY, DISCORD_BOT_TOKEN, DISCORD_LOG_CHANNEL_ID,
ADMIN_ROBLOX_NAMES, OWNER_ROBLOX_ID (ID numérico do dono, libera a tag Criador do site),
MAIN_GROUP_ID, DIVISION_NAME, DIVISION_GROUP_ID, ROBLOX_API_KEY.
No Railway não defina PORT. Monte um Volume em /app/data (banco e comprovantes).

## Pastas
- server.js, package.json: servidor
- public/: index.html, banner.png, ícones, manifest.webmanifest, sw.js e (os ícones são gerados dentro do index.html; não há arquivos de emoji)
- data/: criada sozinha (banco eb.db e comprovantes) — não apague

## Aceite automático (EB principal)
O site aceita sozinho os pedidos de entrada do grupo principal a cada minuto (precisa de ROBLOX_API_KEY). Para desligar: AUTO_ACCEPT=0. O cargo de recruta é o 'ID do cargo RECRUTA' da comunidade principal, no Painel Administrativo.

## Login oficial do Roblox (recomendado)
Crie um app OAuth 2.0 em create.roblox.com → Credenciais. Redirect URL: BASE_URL/auth/roblox/callback. Escopos: openid e profile. Coloque ROBLOX_OAUTH_CLIENT_ID e ROBLOX_OAUTH_CLIENT_SECRET nas variáveis. Com isso o site e o painel do Discord passam a usar o login oficial; a verificação pela bio ou pelo status continua como alternativa.