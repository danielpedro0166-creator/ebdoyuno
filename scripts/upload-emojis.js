'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const envPath = path.join(root, '.env');
const emojiDir = path.join(root, 'public', 'emojis');
const api = 'https://discord.com/api/v10';

if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const emojiMapPath = path.join(dataDir, 'discord-emojis.json');
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) throw new Error('Defina DISCORD_BOT_TOKEN no .env antes de enviar os emojis.');

async function discord(endpoint, options = {}) {
  const response = await fetch(`${api}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bot ${token}`,
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  let result;
  try {
    result = body ? JSON.parse(body) : null;
  } catch {
    result = body;
  }
  if (!response.ok) {
    const detail = typeof result === 'string' ? result : result?.message;
    throw new Error(`Discord API ${response.status}: ${detail || 'falha sem detalhes'}`);
  }
  return result;
}

async function main() {
  if (!fs.existsSync(emojiDir)) throw new Error(`Pasta de emojis não encontrada: ${emojiDir}`);

  const files = fs.readdirSync(emojiDir)
    .filter(file => /^eb_.*\.gif$/i.test(file))
    .sort();
  if (!files.length) throw new Error(`Nenhum GIF eb_*.gif encontrado em ${emojiDir}`);

  const applicationId = process.env.DISCORD_CLIENT_ID || (await discord('/applications/@me')).id;
  if (!applicationId) throw new Error('Não foi possível obter o ID da aplicação Discord.');

  const listed = await discord(`/applications/${applicationId}/emojis`);
  const existing = Array.isArray(listed) ? listed : listed?.items;
  if (!Array.isArray(existing)) throw new Error('A resposta do Discord não contém a lista de emojis da aplicação.');
  const emojiMap = {};

  for (const file of files) {
    const base = path.basename(file, path.extname(file));
    const name = base.replace(/\W/g, '_').slice(0, 32);
    const image = `data:image/gif;base64,${fs.readFileSync(path.join(emojiDir, file)).toString('base64')}`;
    const current = existing.find(emoji => emoji.name === name);
    const endpoint = `/applications/${applicationId}/emojis${current ? `/${current.id}` : ''}`;
    const emoji = await discord(endpoint, {
      method: current ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, image })
    });
    emojiMap[name] = { id: emoji.id, animated: !!emoji.animated };
    const tag = `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
    console.log(`${file}: ${current ? 'atualizado' : 'enviado'} ${tag}`);
  }

  fs.writeFileSync(emojiMapPath, `${JSON.stringify(emojiMap, null, 2)}\n`);
  console.log(`IDs salvos em ${emojiMapPath}`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
