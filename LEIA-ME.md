# EB do YUNO — Sistema de Patentes
Requisitos: Node 22.5+. `npm install`, configure as variáveis necessárias em `.env` e rode `npm start`.
Discord: crie um app (OAuth2 redirect: BASE_URL/auth/callback) e um bot com permissão de enviar mensagens no canal de logs.
Emojis do Discord: `npm run upload:emojis` envia/atualiza os GIFs de `public/emojis` na aplicação e salva os IDs em `data/discord-emojis.json`; reinicie o servidor depois do envio para usar os emojis nas mensagens do bot.
Roblox: ROBLOX_API_KEY (Open Cloud, permissão de escrita em membros do grupo, dono = o grupo/conta com cargo acima das patentes entregues).
Primeiro acesso: coloque seu ID Discord em ADMIN_DISCORD_IDS, entre, verifique-se e abra o Painel Admin.

## Hospedagem permanente no Railway

O arquivo `railway.json` configura o build e o comando de inicialização. Para publicar:

1. Envie o projeto para um repositório GitHub privado e conecte-o a um novo projeto no Railway.
2. No serviço, crie um Volume e monte-o em `/data`. Configure a variável `DATA_DIR=/data`.
3. Configure no Railway as variáveis necessárias do `.env` (nunca envie o `.env` ao GitHub).
4. Gere um domínio público nas configurações de rede do serviço. O domínio Railway é estável; o endereço temporário `trycloudflare.com` não pode ser reaproveitado.

O banco SQLite, os uploads e o mapa de emojis são salvos em `DATA_DIR`, que deve apontar para o Volume para que persistam entre implantações e reinícios. O volume novo começa vazio; para manter os dados atuais, copie `data/eb.db`, `data/uploads/` e, se existir, `data/discord-emojis.json` para `/data` antes de colocar o serviço em uso. Faça essa cópia com o serviço parado.