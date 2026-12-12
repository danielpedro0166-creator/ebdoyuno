# EB do YUNO — Site de patentes

## Rodar no VS Code
1. Node 22.5 ou mais novo.
2. Terminal na pasta eb-yuno: `npm.cmd install` e depois `npm.cmd start` (Windows PowerShell).
3. Copie `.env.example` para `.env` e preencha (veja abaixo). Abra http://localhost:3000

## Prévia sem login (dados de exemplo)
- Abra `public/index.html` direto no navegador (duplo clique) ou acesse `/?previa` no site.
- Mostra todas as telas com dados fictícios. Nada é salvo e nenhum acesso real é liberado.

## Variáveis (.env no computador, Variables no Railway)
BASE_URL, ROBLOX_OAUTH_CLIENT_ID, ROBLOX_OAUTH_CLIENT_SECRET,
DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_PUBLIC_KEY, DISCORD_BOT_TOKEN, DISCORD_LOG_CHANNEL_ID,
ADMIN_ROBLOX_NAMES, OWNER_ROBLOX_ID (ID numérico do dono, libera a tag Criador do site),
MAIN_GROUP_ID, DIVISION_NAME, DIVISION_GROUP_ID, ROBLOX_API_KEY.
No Railway não defina PORT. Monte um Volume em /app/data (banco e comprovantes).

## Login pelo Roblox
Crie um aplicativo OAuth em [Roblox Creator Hub → Credentials](https://create.roblox.com/dashboard/credentials), habilite os escopos `openid` e `profile` e cadastre como Redirect URI:
`https://ebdoyuno-production.up.railway.app/auth/roblox/callback`

Salve o Client ID e o Client Secret como `ROBLOX_OAUTH_CLIENT_ID` e `ROBLOX_OAUTH_CLIENT_SECRET` nas Variables do Railway. Se mudar o domínio, atualize o Redirect URI para `<BASE_URL>/auth/roblox/callback`. Não publique o Client Secret nem o coloque no Git. O botão “Continuar com Roblox” autentica a identidade diretamente com Roblox; não exige código na bio nem aprovação manual.

## Pastas
- server.js, package.json: servidor
- public/: index.html, banner.png, ícones, manifest.webmanifest, sw.js e (os ícones são gerados dentro do index.html; não há arquivos de emoji)
- data/: criada sozinha (banco eb.db e comprovantes) — não apague

## Aceite automático (EB principal)
O site aceita sozinho os pedidos de entrada do grupo principal a cada minuto (precisa de ROBLOX_API_KEY). Para desligar: AUTO_ACCEPT=0. O cargo de recruta é o 'ID do cargo RECRUTA' da comunidade principal, no Painel Administrativo.