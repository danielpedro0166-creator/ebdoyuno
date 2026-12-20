const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch {}
const E = process.env; for (const k of Object.keys(E)) E[k] = String(E[k]).trim().replace(/^["'](.*)["']$/, '$1');
const BASE = (E.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const UP = path.join(__dirname, 'data', 'uploads'); fs.mkdirSync(UP, { recursive: true });
const db = new DatabaseSync(path.join(__dirname, 'data', 'eb.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, discord_id TEXT UNIQUE, discord_name TEXT, roblox_id INTEGER, roblox_name TEXT, verified INTEGER DEFAULT 0, is_admin INTEGER DEFAULT 0, blocked INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS codes(code TEXT PRIMARY KEY, user_id INTEGER, roblox_id INTEGER, roblox_name TEXT, expires INTEGER, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS communities(id INTEGER PRIMARY KEY, name TEXT, group_id INTEGER, is_main INTEGER DEFAULT 0, min_requester_rank INTEGER DEFAULT 1, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS ranks(id INTEGER PRIMARY KEY, community_id INTEGER, name TEXT, role_id INTEGER, rank_number INTEGER, position INTEGER);
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY, community_id INTEGER, community_name TEXT, requester_id INTEGER, requester_nick TEXT, target_nick TEXT, target_roblox_id INTEGER, old_rank TEXT, new_rank TEXT, new_role_id INTEGER, reason TEXT, proof TEXT, status TEXT DEFAULT 'pendente', roblox_status TEXT DEFAULT 'apenas_solicitada', roblox_msg TEXT, admin_nick TEXT, admin_note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, decided_at TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, actor TEXT, action TEXT, detail TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);`);
const q = (s, ...a) => db.prepare(s).all(...a), one = (s, ...a) => db.prepare(s).get(...a), run = (s, ...a) => db.prepare(s).run(...a);
const log = (actor, action, detail) => run('INSERT INTO audit(actor,action,detail) VALUES(?,?,?)', actor, action, String(detail || ''));
const seed = (name, gid, main) => gid && !one('SELECT 1 FROM communities WHERE group_id=?', +gid) && run('INSERT INTO communities(name,group_id,is_main) VALUES(?,?,?)', name, +gid, main);
seed('EB do YUNO (Principal)', E.MAIN_GROUP_ID, 1); seed(E.DIVISION_NAME || 'Divisão 1', E.DIVISION_GROUP_ID, 0);

db.exec(`CREATE TABLE IF NOT EXISTS rcodes(code TEXT PRIMARY KEY, kind TEXT, community_id INTEGER, prize TEXT, max_uses INTEGER DEFAULT 1, uses INTEGER DEFAULT 0, expires INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS redemptions(id INTEGER PRIMARY KEY, code TEXT, user_id INTEGER, nick TEXT, prize TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(code,user_id));`);
db.exec(`CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY, kind TEXT, title TEXT, body TEXT, author TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS profiles(user_id INTEGER PRIMARY KEY, display_name TEXT, bio TEXT, frame INTEGER);
CREATE TABLE IF NOT EXISTS coin_log(id INTEGER PRIMARY KEY, user_id INTEGER, delta INTEGER, reason TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS shop(id INTEGER PRIMARY KEY, name TEXT, descr TEXT, price INTEGER, kind TEXT, css TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, user_id INTEGER, item_id INTEGER, UNIQUE(user_id,item_id));
CREATE TABLE IF NOT EXISTS cdp_free(id INTEGER PRIMARY KEY, roblox_id INTEGER, community_id INTEGER, at INTEGER);`);
try { db.exec('ALTER TABLE communities ADD COLUMN cdp_minutes INTEGER DEFAULT 0'); } catch {}
if (!one('SELECT 1 FROM shop')) [['Remover CDP', 'Zera seu tempo de espera (CDP) em todas as divisões.', 600, 'cdp', ''], ['Borda Dourada', 'Borda dourada no avatar do perfil.', 180, 'frame', 'gold'], ['Aura de Fogo', 'Borda laranja flamejante.', 260, 'frame', 'fire'], ['Brilho Verde', 'Aura verde neon.', 140, 'frame', 'green'], ['Selo ELITE', 'Borda azul de elite.', 350, 'frame', 'elite']].forEach(i => run('INSERT INTO shop(name,descr,price,kind,css) VALUES(?,?,?,?,?)', ...i));
const getS = k => one('SELECT v FROM settings WHERE k=?', k)?.v;
const setS = (k, v) => run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, String(v));
const bal = uid => one('SELECT COALESCE(SUM(delta),0) n FROM coin_log WHERE user_id=?', uid).n;
const earn = (uid, d, why) => run('INSERT INTO coin_log(user_id,delta,reason) VALUES(?,?,?)', uid, d, why);
const cdpLeft = (rid, cid) => {
  const l = one("SELECT new_role_id r, CAST(strftime('%s',created_at) AS INTEGER) t FROM requests WHERE target_roblox_id=? AND community_id=? AND status IN ('concluida','registrada') ORDER BY id DESC LIMIT 1", rid, cid); if (!l) return 0;
  const rk = one('SELECT cdp_minutes m FROM ranks WHERE community_id=? AND role_id=?', cid, l.r), c = one('SELECT cdp_minutes m FROM communities WHERE id=?', cid), m = rk && rk.m > 0 ? rk.m : (c ? c.m : 0); if (!m) return 0;
  const f = one('SELECT MAX(at) t FROM cdp_free WHERE roblox_id=? AND community_id=?', rid, cid).t || 0;
  return f >= l.t ? 0 : Math.max(0, l.t + m * 60 - Math.floor(Date.now() / 1000));
};
db.exec('CREATE TABLE IF NOT EXISTS guild_cfg(guild_id TEXT PRIMARY KEY, verified_role TEXT, unverified_role TEXT, nick INTEGER DEFAULT 1)');
for (const a of ['ALTER TABLE ranks ADD COLUMN cdp_minutes INTEGER DEFAULT 0', 'ALTER TABLE communities ADD COLUMN img TEXT', 'ALTER TABLE communities ADD COLUMN recruit_role INTEGER', 'ALTER TABLE users ADD COLUMN seen_post INTEGER DEFAULT 0', 'ALTER TABLE sessions ADD COLUMN ua TEXT', 'ALTER TABLE sessions ADD COLUMN created INTEGER']) try { db.exec(a); } catch {}
db.exec('CREATE TABLE IF NOT EXISTS changelog(id INTEGER PRIMARY KEY, version TEXT UNIQUE, date TEXT, data TEXT)');
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.0.0', '05/12/2026', JSON.stringify({
  novidades: ['Tag exclusiva 👑 Criador do site, validada pelo servidor por um ID fixo', 'Recrutamento automático como RECRUTA e opção de aceitar pedido de entrada no grupo na central de entregas', 'CDP individual por patente e por divisão', 'Imagem principal do EB e imagem de cada divisão personalizáveis pelo painel', 'Painel de segurança com sessões ativas e encerramento remoto', 'Site instalável (PWA) em PC, Android e iPhone', 'Links individuais para cada aba', 'Avisos de anúncios oficiais (contador no menu e notificação do navegador)', 'Códigos premiados com EB Coins, cargo no Discord e o código especial do macaco 🐒', 'Botões de copiar e compartilhar códigos'],
  melhorias: ['Botão Atualizar registros', 'Novo banner principal e ícones do aplicativo', 'Histórico automático de atualizações'],
  correcoes: ['Variáveis de ambiente agora ignoram espaços e aspas', 'Mensagens claras de erro no login com Discord'],
  modulos: ['Segurança', 'PWA', 'Recrutamento', 'Imagens personalizadas', 'Tag do criador', 'Notificações', 'Histórico de atualizações'] }));
const OWNER = String(E.OWNER_ROBLOX_ID || '');
const isOwner = u => !!OWNER && String(u?.roblox_id) === OWNER;
const ownerNick = () => OWNER ? one('SELECT roblox_name n FROM users WHERE roblox_id=?', +OWNER)?.n || null : null;
const tagCfg = () => { try { return { anim: 1, glow: 2, icon: 'crown', style: 'gold', ...JSON.parse(getS('owner_tag') || '{}') }; } catch { return { anim: 1, glow: 2, icon: 'crown', style: 'gold' }; } };
db.exec(`CREATE TABLE IF NOT EXISTS perms(user_id INTEGER, module TEXT, granted_by TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,module));
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY, protocol TEXT UNIQUE, user_id INTEGER, nick TEXT, subject_nick TEXT, category TEXT, description TEXT, status TEXT DEFAULT 'aberto', assignee INTEGER, created INTEGER, first_reply INTEGER, closed INTEGER, rating INTEGER, rating_note TEXT, u_read INTEGER DEFAULT 0, s_read INTEGER DEFAULT 0, lsm INTEGER DEFAULT 0, lum INTEGER DEFAULT 0, updated INTEGER);
CREATE TABLE IF NOT EXISTS ticket_msgs(id INTEGER PRIMARY KEY, ticket_id INTEGER, author_id INTEGER, author TEXT, staff INTEGER DEFAULT 0, text TEXT, file TEXT, system INTEGER DEFAULT 0, at INTEGER);
CREATE TABLE IF NOT EXISTS notifs(id INTEGER PRIMARY KEY, user_id INTEGER, text TEXT, at INTEGER, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS verif_log(id INTEGER PRIMARY KEY, user_id INTEGER, roblox_id INTEGER, roblox_name TEXT, discord_id TEXT, status TEXT, note TEXT, by_nick TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);`);
try { db.exec('ALTER TABLE users ADD COLUMN verif_status TEXT'); } catch {}
db.exec("UPDATE users SET verif_status='aprovada' WHERE verified=1 AND verif_status IS NULL");
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.1.0', '05/12/2026', JSON.stringify({
  novidades: ['Central de Atendimento (tickets): protocolo automático, 9 categorias, anexos de imagem, atribuição, encaminhamento, encerramento, reabertura autorizada, avaliação e histórico', 'Aba Admin com três áreas independentes: Central de Tickets, Central de Verificação e Painel Administrativo, com contadores', 'Central de Verificação: aprovação manual opcional, busca por nick, ID Roblox e Discord, desvinculação autorizada e registro de tentativas duplicadas', 'Permissões por módulo (atendimento, responsável pelos atendimentos, verificações) validadas no servidor', 'Notificações de atendimento e de verificação'],
  melhorias: ['Menu lateral reorganizado em grupos', 'Filtros e pesquisa no histórico administrativo'], correcoes: [], modulos: ['Atendimento', 'Central de gerenciamento', 'Permissões'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.2.0', '05/12/2026', JSON.stringify({
  novidades: ['Painel de atendimento no Discord: botão que abre um tópico privado por atendimento, com Assumir, Encerrar e avaliação por estrelas, ligado à Central de Tickets do site', 'Painel de verificação no Discord: o jogador informa o nick, coloca o código na bio do Roblox e confirma, sem sair do Discord', 'Configuração dos painéis pelo site: servidor, canal, textos, cor e cargo da equipe, com publicar, atualizar e remover'],
  melhorias: ['Interações do Discord validadas por assinatura digital', 'Tentativas de vincular contas já usadas são recusadas e registradas'], correcoes: [], modulos: ['Painéis do Discord'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.3.0', '05/12/2026', JSON.stringify({
  novidades: ['Painel de atendimento do Discord reformulado: banner, descrição, nota, horários de atendimento com indicador Aberto agora / Fechado agora, botões Abrir ticket, Dúvidas e Termos', 'Menu de tipos de suporte com emoji e descrição; cada categoria tem seu cargo da equipe, canal próprio e opção de exigir provas', 'Horários configuráveis (America/Sao_Paulo), com bloqueio opcional fora do expediente e atualização automática do indicador', 'Editor completo do painel no site, com envio de banner e escolha dos emojis do aplicativo'],
  melhorias: ['Atendentes podem assumir e encerrar pelo cargo da categoria no Discord'], correcoes: [], modulos: ['Painéis do Discord'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.4.0', '06/12/2026', JSON.stringify({
  novidades: ['Bot online no Discord apenas pelo site (presença mantida pelo servidor do site, sem outro serviço)', 'Ícones exclusivos gerados dentro do próprio site, um diferente para cada função', 'Botão para enviar os ícones EB ao Discord como emojis do aplicativo, sem arquivos'],
  melhorias: ['Site e área admin ajustados para celular (sem rolagem lateral), menu lateral e barra inferior', 'Painel do bot mostra o estado da presença online'], correcoes: ['Menu lateral do celular não deixa mais uma borda aparecendo quando fechado'], modulos: ['Presença do bot', 'Ícones do site'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.5.0', '06/12/2026', JSON.stringify({
  novidades: ['Aceite automático de pedidos de entrada no EB principal feito pelo bot do site (a cada minuto)', 'Setores CGEX (patentes do EB principal) e CDE (divisões), liberados por nick, com patentes bloqueáveis', 'Opção de aceitar no grupo ao lado de promoção nas divisões', 'Verificação com confirmação da conta (foto, nick e ID) antes de gerar o código, com botão de copiar'],
  melhorias: ['Painel de verificação do Discord também mostra a conta para confirmar'], correcoes: [], modulos: ['Setores', 'Aceite automático'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.6.0', '06/12/2026', JSON.stringify({
  novidades: ['Documentos (regras e outros textos) com link para compartilhar, públicos ou só para membros', 'Formulários com perguntas curtas, longas e de múltipla escolha, link para compartilhar e painel de respostas', 'Só quem tem um cargo autorizado no servidor do Discord (configurado no painel) cria documentos e formulários'],
  melhorias: [], correcoes: [], modulos: ['Documentos', 'Formulários'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.7.0', '06/12/2026', JSON.stringify({
  novidades: ['Login oficial do Roblox (OAuth) no site e no painel de verificação do Discord, sem depender da bio'],
  melhorias: ['A verificação pela bio também aceita o código no status do perfil'], correcoes: ['Quando o Roblox não entrega a bio pela API, o site avisa com clareza e indica o login oficial'], modulos: ['Login oficial do Roblox'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.9.0', '07/12/2026', JSON.stringify({
  novidades: ['Loja com 8 categorias, busca, destaques, promoções, cupons, estoque e limite de compras por pessoa', 'Pagamento por PIX pelo Mercado Pago, com QR Code, copia e cola, validade e confirmação automática por webhook assinado', 'Área do vendedor com códigos de venda (VENDA-YUNO-00000) e vendas vinculadas ao vendedor', 'Minhas compras, comprovante e garantia de 7 dias com análise e reembolso', 'Sino de notificações e barra superior em todas as páginas', 'Entrega de patentes e cargos do Discord só depois do pagamento confirmado e das autorizações do dono'],
  melhorias: ['Painel da loja com vendas, faturamento, produtos e vendedores mais vendidos', 'Exportação de pedidos em CSV e modo manutenção'], correcoes: [], modulos: ['Loja', 'Vendedores', 'Pagamentos', 'Garantia'] }));
run('INSERT OR IGNORE INTO changelog(version,date,data) VALUES(?,?,?)', '2.8.0', '06/12/2026', JSON.stringify({
  novidades: ['Painel de integrações: testa na hora o banco, o bot do Discord, as interações, o login do Discord, a API pública do Roblox, o login oficial do Roblox e o Open Cloud, mostrando o erro exato de cada um', 'Permissões agendadas do Discord: restringe cargos e permissões escolhidas à meia-noite e restaura às 8h30 (horário de São Paulo), com dias configuráveis, histórico e recuperação de falhas', 'Desempenho institucional: painel individual, por divisão e geral, com gráfico mensal e filtro de período, usando apenas atividades registradas'],
  melhorias: ['Consultas ao Roblox com limite de tempo, para não travar quando o Roblox demora', 'Opção ROBLOX_PROXY para quando o Roblox bloqueia o IP da hospedagem'], correcoes: [], modulos: ['Integrações', 'Permissões agendadas', 'Desempenho'] }));
const MODS = ['tickets', 'tickets_admin', 'verificacao', 'loja', 'financeiro'];
const hasPerm = (u, m) => !!u && (!!u.is_admin || isOwner(u) || !!one('SELECT 1 FROM perms WHERE user_id=? AND module=?', u.id, m));
const needPerm = m => (req, res, next) => needVerified(req, res, () => hasPerm(req.user, m) ? next() : res.status(403).json({ error: 'Sem permissão para este módulo.' }));
const notifyUser = (uid, text) => run('INSERT INTO notifs(user_id,text,at) VALUES(?,?,?)', uid, text, Date.now());
const vlog = (u, status, note, by) => run('INSERT INTO verif_log(user_id,roblox_id,roblox_name,discord_id,status,note,by_nick) VALUES(?,?,?,?,?,?,?)', u.id, u.roblox_id, u.roblox_name, u.discord_id || null, status, note, by);
const CATS = ['Dúvidas gerais', 'Problemas com conta', 'Problemas com patente', 'Problemas com divisão', 'Solicitação administrativa', 'Denúncias', 'Problemas com moedas', 'Problemas com integração Roblox', 'Problemas com Discord'];
const saveImg = (data, pre) => { const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data || ''); if (!m) return null; const b = Buffer.from(m[2], 'base64'); if (b.length > 2e6) return null; const f = pre + crypto.randomUUID() + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]); fs.writeFileSync(path.join(UP, f), b); return f; };
for (const a of ['ALTER TABLE tickets ADD COLUMN thread_id TEXT', 'ALTER TABLE tickets ADD COLUMN guild_id TEXT', 'ALTER TABLE codes ADD COLUMN discord_id TEXT']) try { db.exec(a); } catch {}
db.exec('CREATE TABLE IF NOT EXISTS panels(id INTEGER PRIMARY KEY, guild_id TEXT, kind TEXT, channel_id TEXT, message_id TEXT, title TEXT, description TEXT, button TEXT, color TEXT, staff_role TEXT, UNIQUE(guild_id,kind))');
for (const a of ['ALTER TABLE panels ADD COLUMN banner TEXT', 'ALTER TABLE panels ADD COLUMN note TEXT', 'ALTER TABLE panels ADD COLUMN schedule TEXT', 'ALTER TABLE panels ADD COLUMN closed_block INTEGER DEFAULT 0', 'ALTER TABLE panels ADD COLUMN faq TEXT', 'ALTER TABLE panels ADD COLUMN terms TEXT', 'ALTER TABLE panels ADD COLUMN open_emoji TEXT', 'ALTER TABLE panels ADD COLUMN state TEXT', 'ALTER TABLE tickets ADD COLUMN staff_role TEXT']) try { db.exec(a); } catch {}
db.exec('CREATE TABLE IF NOT EXISTS panel_cats(id INTEGER PRIMARY KEY, panel_id INTEGER, label TEXT, descr TEXT, emoji TEXT, staff_role TEXT, channel_id TEXT, needs_proof INTEGER DEFAULT 0, enabled INTEGER DEFAULT 1, position INTEGER DEFAULT 0)');
try { db.exec('ALTER TABLE ranks ADD COLUMN blocked INTEGER DEFAULT 0'); } catch {}
db.exec('CREATE TABLE IF NOT EXISTS sector_nicks(sector TEXT, nick TEXT COLLATE NOCASE, added_by TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(sector,nick))');
db.exec(`CREATE TABLE IF NOT EXISTS doc_roles(guild_id TEXT, role_id TEXT, PRIMARY KEY(guild_id,role_id));
CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, title TEXT, body TEXT, vis TEXT DEFAULT 'publico', author_id INTEGER, author TEXT, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS forms(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, title TEXT, descr TEXT, fields TEXT, open INTEGER DEFAULT 1, author_id INTEGER, author TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS form_resp(id INTEGER PRIMARY KEY, form_id INTEGER, user_id INTEGER, nick TEXT, answers TEXT, at INTEGER, UNIQUE(form_id,user_id));`);
db.exec('CREATE TABLE IF NOT EXISTS oauth_states(state TEXT PRIMARY KEY, verifier TEXT, discord_id TEXT, discord_name TEXT, app_id TEXT, itoken TEXT, exp INTEGER)');
db.exec(`CREATE TABLE IF NOT EXISTS perm_sched(id INTEGER PRIMARY KEY, guild_id TEXT, roles TEXT, perms TEXT, days TEXT, restrict_at TEXT, restore_at TEXT, enabled INTEGER DEFAULT 1, state TEXT DEFAULT 'normal', saved TEXT, last_restrict TEXT, last_restore TEXT, fails INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS perm_log(id INTEGER PRIMARY KEY, sched_id INTEGER, action TEXT, ok INTEGER, detail TEXT, by_nick TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);`);
db.exec(`CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT, descr TEXT, category TEXT, img TEXT, price INTEGER, old_price INTEGER DEFAULT 0, stock INTEGER DEFAULT -1, max_user INTEGER DEFAULT 0, delivery TEXT, featured INTEGER DEFAULT 0, active INTEGER DEFAULT 1, starts INTEGER DEFAULT 0, ends INTEGER DEFAULT 0, sold INTEGER DEFAULT 0, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS price_hist(id INTEGER PRIMARY KEY, product_id INTEGER, old INTEGER, new INTEGER, by_nick TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS coupons(id INTEGER PRIMARY KEY, code TEXT UNIQUE COLLATE NOCASE, pct INTEGER DEFAULT 0, fixed INTEGER DEFAULT 0, max_uses INTEGER DEFAULT 0, uses INTEGER DEFAULT 0, expires INTEGER DEFAULT 0, first_only INTEGER DEFAULT 0, product_id INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sellers(id INTEGER PRIMARY KEY, roblox_id INTEGER UNIQUE, nick TEXT COLLATE NOCASE, code TEXT UNIQUE, status TEXT DEFAULT 'ativo', created INTEGER);
CREATE TABLE IF NOT EXISTS sale_codes(id INTEGER PRIMARY KEY, code TEXT UNIQUE COLLATE NOCASE, seller_id INTEGER, product_id INTEGER DEFAULT 0, pct INTEGER DEFAULT 0, max_uses INTEGER DEFAULT 1, uses INTEGER DEFAULT 0, expires INTEGER, active INTEGER DEFAULT 1, created INTEGER);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, ref TEXT UNIQUE, user_id INTEGER, product_id INTEGER, pname TEXT, qty INTEGER, unit INTEGER, discount INTEGER, total INTEGER, coupon TEXT, sale_code_id INTEGER DEFAULT 0, seller_id INTEGER DEFAULT 0, email TEXT, status TEXT, mp_id TEXT, pix_code TEXT, pix_b64 TEXT, pix_expires INTEGER, paid_at INTEGER, delivered_at INTEGER, note TEXT, authorized_by TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS pay_log(id INTEGER PRIMARY KEY, order_id INTEGER, mp_id TEXT, event TEXT, status TEXT, amount INTEGER, detail TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY, order_id INTEGER, kind TEXT, target TEXT, ok INTEGER, detail TEXT, by_nick TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS rank_auth(community_id INTEGER, role_id INTEGER, authorized INTEGER DEFAULT 0, needs_approval INTEGER DEFAULT 1, by_nick TEXT, PRIMARY KEY(community_id,role_id));
CREATE TABLE IF NOT EXISTS role_auth(guild_id TEXT, role_id TEXT, name TEXT, authorized INTEGER DEFAULT 0, by_nick TEXT, PRIMARY KEY(guild_id,role_id));
CREATE TABLE IF NOT EXISTS warranty(id INTEGER PRIMARY KEY, order_id INTEGER, user_id INTEGER, reason TEXT, status TEXT DEFAULT 'solicitada', note TEXT, decided_by TEXT, created INTEGER, decided_at INTEGER);`);
// ---------- helpers ----------
const rbx = u => (E.ROBLOX_PROXY && /^https:\/\/(users|groups|thumbnails|friends)\.roblox\.com/.test(u)) ? u.replace('.roblox.com', '.' + E.ROBLOX_PROXY) : u;
const RUA = { 'user-agent': 'Mozilla/5.0 (compatible; EBYUNO/2.9)', accept: 'application/json' };
const jget = async (u, o = {}) => { const r = await fetch(rbx(u), { ...o, headers: { ...RUA, ...(o.headers || {}) }, signal: o.signal || AbortSignal.timeout(10000) }); if (!r.ok) { const e = new Error(`${r.status} ${u}`); e.status = r.status; throw e; } return r.json(); };
const robloxByName = async n => (await jget('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernames: [n], excludeBannedUsers: true }) })).data[0];
const robloxBio = async id => {
  const out = [], why = [], pause = ms => new Promise(r => setTimeout(r, ms));
  const tryGet = async (label, fn) => { for (let a = 0; a < 2; a++) { try { const v = await fn(); if (typeof v === 'string') { out.push(v); return true; } why.push(label + ': resposta sem o campo'); return false; } catch (e) { const st = e.status || 'sem conexão'; if (a === 0 && (st === 429 || st >= 500 || st === 'sem conexão')) { await pause(700); continue; } why.push(`${label}: ${st === 'sem conexão' ? st : 'HTTP ' + st}`); return false; } } return false; };
  const a = await tryGet('perfil', async () => (await jget(`https://users.roblox.com/v1/users/${id}`)).description);
  const b = await tryGet('status', async () => (await jget(`https://users.roblox.com/v1/users/${id}/status`)).status);
  const c = !a && E.ROBLOX_API_KEY ? await tryGet('open cloud', async () => (await jget(`https://apis.roblox.com/cloud/v2/users/${id}`, { headers: { 'x-api-key': E.ROBLOX_API_KEY } })).about) : false;
  if (!(a || b || c)) { const e = new Error('bio_indisponivel'); e.code = 'bio'; e.why = why.join(' · '); throw e; } return out.join('\n');
};
const robloxRole = async (uid, gid) => { const d = (await jget(`https://groups.roblox.com/v2/users/${uid}/groups/roles`)).data; return d.find(g => g.group.id === +gid)?.role || null; };
async function discord(method, p, body) {
  if (!E.DISCORD_BOT_TOKEN) return null;
  try { const r = await fetch('https://discord.com/api/v10' + p, { method, headers: { Authorization: 'Bot ' + E.DISCORD_BOT_TOKEN, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return r.ok ? r.json() : null; } catch { return null; }
}
const say = (ch, c) => ch && discord('POST', `/channels/${ch}/messages`, { content: c, allowed_mentions: { parse: [] } });
const notify = c => say(getS('log_channel') || E.DISCORD_LOG_CHANNEL_ID, c);
async function syncRanks(cid) {
  const c = one('SELECT * FROM communities WHERE id=?', cid);
  const roles = (await jget(`https://groups.roblox.com/v1/groups/${c.group_id}/roles`)).roles.filter(r => r.rank > 0).sort((a, b) => a.rank - b.rank);
  const old = Object.fromEntries(q('SELECT role_id,cdp_minutes,blocked FROM ranks WHERE community_id=?', cid).map(x => [x.role_id, x]));
  run('DELETE FROM ranks WHERE community_id=?', cid);
  roles.forEach((r, i) => run('INSERT INTO ranks(community_id,name,role_id,rank_number,position,cdp_minutes,blocked) VALUES(?,?,?,?,?,?,?)', cid, r.name, r.id, r.rank, i, old[r.id]?.cdp_minutes || 0, old[r.id]?.blocked || 0));
}
const words = s => s.trim().split(/\s+/).filter(Boolean).length;
const rl = new Map(); const limited = (k, n, ms) => { const t = Date.now(), a = (rl.get(k) || []).filter(x => t - x < ms); a.push(t); rl.set(k, a); return a.length > n; };

// ---------- app / auth ----------
const app = express(); app.set('trust proxy', 1); app.use(express.json({ limit: '7mb', verify: (req, _res, buf) => { req.raw = buf; } }));
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(x => x[0]));
const setSess = (res, uid, ua = '') => { const t = crypto.randomBytes(32).toString('hex'); run('INSERT INTO sessions(token,user_id,expires,ua,created) VALUES(?,?,?,?,?)', t, uid, Date.now() + 7 * 864e5, String(ua).slice(0, 160), Date.now()); res.setHeader('Set-Cookie', `s=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${BASE.startsWith('https') ? '; Secure' : ''}`); };
app.use((req, _res, next) => { const s = one('SELECT * FROM sessions WHERE token=? AND expires>?', cookies(req).s || '', Date.now()); req.user = s ? one('SELECT * FROM users WHERE id=?', s.user_id) : null; next(); });
const needLogin = (q, r, n) => !q.user ? r.status(401).json({ error: 'Verifique sua conta pelo Roblox.' }) : q.user.blocked ? r.status(403).json({ error: 'Usuário bloqueado.' }) : n();
const needVerified = (q, r, n) => needLogin(q, r, () => q.user.verified ? n() : r.status(403).json({ error: 'Verifique sua conta primeiro.' }));
const needAdmin = (q, r, n) => needVerified(q, r, () => (q.user.is_admin || isOwner(q.user)) ? n() : r.status(403).json({ error: 'Apenas administradores.' }));
const wrap = f => (q, r) => f(q, r).catch(e => { console.error(e); r.status(500).json({ error: 'Erro interno ou falha ao consultar Roblox/Discord.' }); });

app.post('/api/logout', (req, res) => { run('DELETE FROM sessions WHERE token=?', cookies(req).s || ''); res.json({ ok: 1 }); });
app.get('/api/me', (req, res) => res.json(req.user ? { id: req.user.id, roblox: req.user.roblox_name, discord: req.user.discord_name || null, owner: isOwner(req.user), pending: !req.user.verified && req.user.verif_status === 'pendente', perms: MODS.filter(m => hasPerm(req.user, m)), sectors: Object.keys(SECTORS).filter(k => inSector(req.user, k)), ownerNick: ownerNick(), tag: tagCfg(), verified: !!req.user.verified, admin: !!req.user.is_admin, blocked: !!req.user.blocked } : null));

// ---------- login/verificação Roblox (código na bio) ----------
app.post('/api/verify/start', wrap(async (req, res) => {
  if (limited('v' + req.ip, 12, 36e5)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde.' });
  const r = await robloxByName(String(req.body.nick || '').trim());
  if (!r) return res.status(404).json({ error: 'Conta Roblox não encontrada.' });
  const code = 'EBYUNO-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  run('INSERT INTO codes(code,user_id,roblox_id,roblox_name,expires) VALUES(?,?,?,?,?)', code, 0, r.id, r.name, Date.now() + 15 * 6e4);
  res.setHeader('Set-Cookie', `vc=${code}; HttpOnly; SameSite=Lax; Path=/; Max-Age=900`);
  res.json({ code, nick: r.name, expiresMin: 15 });
}));
app.post('/api/verify/check', wrap(async (req, res) => {
  const c = one('SELECT * FROM codes WHERE code=? AND used=0 AND expires>?', cookies(req).vc || '', Date.now());
  if (!c) return res.status(400).json({ error: 'Código expirado. Gere outro.' });
  let bio; try { bio = await robloxBio(c.roblox_id); } catch (e) { return res.status(503).json({ error: e.code === 'bio' ? 'O Roblox não está disponibilizando a bio pela API pública agora' + (e.why ? ` (${e.why})` : '') + '. ' + (E.ROBLOX_CLIENT_ID && E.ROBLOX_CLIENT_SECRET ? 'Use o botão “Entrar com Roblox” (login oficial).' : 'Peça ao administrador para ativar o login oficial do Roblox.') : 'Falha ao consultar o Roblox. Tente novamente.' }); }
  if (!bio.includes(c.code)) return res.status(400).json({ error: 'Código não encontrado na bio ou no status do Roblox.' });
  run('UPDATE codes SET used=1 WHERE code=?', c.code);
  const adm = (E.ADMIN_ROBLOX_NAMES || '').toLowerCase().split(',').map(x => x.trim()).includes(c.roblox_name.toLowerCase()) ? 1 : 0;
  const manual = getS('verif_mode') === 'manual' && !adm; let u = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id);
  if (!u) { run('INSERT INTO users(roblox_id,roblox_name,verified,is_admin,verif_status) VALUES(?,?,?,?,?)', c.roblox_id, c.roblox_name, manual ? 0 : 1, adm, manual ? 'pendente' : 'aprovada'); u = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id); vlog(u, manual ? 'pendente' : 'aprovada', 'verificação pela bio', 'sistema'); }
  else { const v = u.verified || !manual; run('UPDATE users SET roblox_name=?,verified=?,is_admin=MAX(is_admin,?),verif_status=? WHERE id=?', c.roblox_name, v ? 1 : 0, adm, v ? 'aprovada' : 'pendente', u.id); if (!u.verified) vlog(u, v ? 'aprovada' : 'pendente', 'nova verificação pela bio', 'sistema'); u = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id); }
  if (u.blocked) return res.status(403).json({ error: 'Usuário bloqueado.' });
  setSess(res, u.id, req.headers['user-agent']); log(c.roblox_name, 'login', 'verificação por bio'); res.json({ ok: 1, pending: !u.verified });
}));

// ---------- comunidades / solicitações ----------
const comms = admin => q(`SELECT * FROM communities ${admin ? '' : 'WHERE active=1'} ORDER BY is_main DESC,id`).map(c => ({ ...c, ranks: q('SELECT * FROM ranks WHERE community_id=? ORDER BY position', c.id) }));
app.get('/api/communities', needVerified, (req, res) => res.json(comms(req.user.is_admin)));

async function applyRank(gid, uid, roleId) {
  if (!E.ROBLOX_API_KEY) return ['registrada', 'Registrada; sem ROBLOX_API_KEY a patente não foi alterada no Roblox.'];
  try {
    const x = await fetch(`https://apis.roblox.com/cloud/v2/groups/${gid}/memberships/${uid}`, { method: 'PATCH', headers: { 'x-api-key': E.ROBLOX_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ role: `groups/${gid}/roles/${roleId}` }) });
    return x.ok ? ['concluida', 'Patente alterada no Roblox.'] : ['falhou', `Roblox respondeu ${x.status}.`];
  } catch (e) { return ['falhou', String(e.message)]; }
}
const nextRank = (cid, roleId) => { const l = q('SELECT * FROM ranks WHERE community_id=? ORDER BY position', cid), i = l.findIndex(r => r.role_id === roleId); return i < 0 ? [null, null] : [l[i], l[i + 1] || null]; };
const addReq = (c, U, nick, tid, cur, nxt, reason, proof, st, msg, by) => run('INSERT INTO requests(community_id,community_name,requester_id,requester_nick,target_nick,target_roblox_id,old_rank,new_rank,new_role_id,reason,proof,status,roblox_status,roblox_msg) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', c.id, c.name, U.id, by || U.roblox_name, nick, tid, cur.name, nxt.name, nxt.role_id, reason, proof, st, st, msg);

app.get('/api/me/next', needVerified, wrap(async (req, res) => {
  const c = one('SELECT * FROM communities WHERE id=?', +req.query.community_id); const role = c && await robloxRole(req.user.roblox_id, c.group_id);
  const [cur, nxt] = role ? nextRank(c.id, role.id) : [null, null]; res.json({ current: cur?.name || role?.name || null, next: nxt?.name || null });
}));

app.post('/api/requests', needVerified, wrap(async (req, res) => {
  const b = req.body, U = req.user, err = m => res.status(400).json({ error: m });
  if (limited('r' + U.id, 20, 36e5)) return res.status(429).json({ error: 'Limite de entregas por hora atingido.' });
  const c = one('SELECT * FROM communities WHERE id=? AND active=1', +b.community_id); if (!c) return err('Comunidade/divisão inválida.');
  const nicks = [...new Set((Array.isArray(b.nicks) ? b.nicks : []).map(n => String(n).trim()).filter(Boolean))].slice(0, 20), reason = String(b.reason || '').trim();
  if (!nicks.length || !reason || !b.proof) return err('Informe ao menos um nick, o motivo e o comprovante.');
  if (words(reason) > 50) return err('O motivo deve ter no máximo 50 palavras.');
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.proof); if (!m) return err('Comprovante deve ser imagem PNG, JPG ou WEBP.');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 5e6) return err('Comprovante acima de 5 MB.');
  const rr = await robloxRole(U.roblox_id, c.group_id);
  if (!rr || rr.rank < c.min_requester_rank) return err('Você não tem permissão para entregar patentes nesta comunidade.');
  const file = crypto.randomUUID() + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]); fs.writeFileSync(path.join(UP, file), buf);
  const out = [], bad = (nick, msg) => out.push({ nick, ok: false, msg });
  for (const nick of nicks) {
    try {
      if (nick.toLowerCase() === U.roblox_name.toLowerCase()) { bad(nick, 'Não é permitido entregar patente para si mesmo.'); continue; }
      const t = await robloxByName(nick); if (!t || t.id === U.roblox_id) { bad(nick, 'Nick não existe no Roblox.'); continue; }
      if (b.action === 'aceitar') {
        if (!E.ROBLOX_API_KEY) { bad(nick, 'Aceitar no grupo exige ROBLOX_API_KEY.'); continue; }
        if (await robloxRole(t.id, c.group_id)) { bad(nick, 'Já faz parte do grupo.'); continue; }
        const rn = one('SELECT name FROM ranks WHERE community_id=? AND role_id=?', c.id, c.recruit_role)?.name || 'RECRUTA'; let [st, msg] = await acceptJoin(c.group_id, t.id);
        if (st === 'concluida' && c.recruit_role) { const r2 = await applyRank(c.group_id, t.id, c.recruit_role); if (r2[0] === 'falhou') msg += ' ' + r2[1]; }
        addReq(c, U, t.name, t.id, { name: 'Sem grupo' }, { name: rn, role_id: c.recruit_role || 0 }, reason, file, st, msg);
        out.push({ nick: t.name, ok: st !== 'falhou', msg: st === 'falhou' ? msg : `Aceito como ${rn}. ${msg}` }); continue;
      }
      const tr = await robloxRole(t.id, c.group_id); if (!tr) { bad(nick, 'Não pertence a esta comunidade.'); continue; }
      const [cur, nxt] = nextRank(c.id, tr.id);
      if (!cur) { bad(nick, 'Patente atual fora da hierarquia configurada.'); continue; }
      if (!nxt) { bad(nick, 'Já está na patente mais alta.'); continue; }
      if (!U.is_admin && nxt.rank_number >= rr.rank) { bad(nick, 'Você só pode entregar patentes abaixo da sua.'); continue; }
      const left = cdpLeft(t.id, c.id); if (left > 0) { bad(nick, `Em CDP: faltam ${Math.ceil(left / 60)} min.`); continue; }
      const [st, msg] = await applyRank(c.group_id, t.id, nxt.role_id);
      addReq(c, U, t.name, t.id, cur, nxt, reason, file, st, msg);
      if (st === 'concluida' && one("SELECT COALESCE(SUM(delta),0) n FROM coin_log WHERE user_id=? AND reason='entrega' AND date(at)=date('now')", U.id).n < 100) earn(U.id, 10, 'entrega');
      out.push({ nick: t.name, ok: st !== 'falhou', msg: `${cur.name} → ${nxt.name}. ${msg}` });
    } catch (e) { bad(nick, 'Falha ao consultar o Roblox.'); }
  }
  const good = out.filter(x => x.ok); if (!good.length) fs.unlinkSync(path.join(UP, file));
  else { log(U.roblox_name, 'entrega', `${good.length} militar(es) em ${c.name}`); notify(`🎖️ **Entrega de patentes** — ${c.name}\nPor **${U.roblox_name}**\n${good.map(x => `• **${x.nick}**: ${x.msg}`).join('\n')}\nMotivo: ${reason}`); }
  res.json({ results: out });
}));

app.get('/api/requests', needVerified, (req, res) => {
  const f = req.query, w = [], a = [];
  if (!req.user.is_admin) { w.push('requester_id=?'); a.push(req.user.id); }
  if (f.nick) { w.push('(requester_nick LIKE ? OR target_nick LIKE ?)'); a.push(`%${f.nick}%`, `%${f.nick}%`); }
  if (f.community_id) { w.push('community_id=?'); a.push(+f.community_id); }
  if (f.rank) { w.push('(old_rank LIKE ? OR new_rank LIKE ?)'); a.push(`%${f.rank}%`, `%${f.rank}%`); }
  if (f.from) { w.push('date(created_at)>=date(?)'); a.push(f.from); }
  if (f.to) { w.push('date(created_at)<=date(?)'); a.push(f.to); }
  if (f.status) { w.push('status=?'); a.push(f.status); }
  res.json(q(`SELECT * FROM requests ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`, ...a));
});
app.get('/proof/:f', needVerified, (req, res) => {
  const f = path.basename(req.params.f), r = one('SELECT requester_id FROM requests WHERE proof=?', f);
  if (!r || (!req.user.is_admin && r.requester_id !== req.user.id)) return res.sendStatus(404);
  res.sendFile(path.join(UP, f));
});

const norm = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
app.post('/api/codes/redeem', needVerified, wrap(async (req, res) => {
  const U = req.user, err = m => res.status(400).json({ error: m });
  if (limited('c' + U.id, 10, 6e5)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde.' });
  const c = one('SELECT * FROM rcodes WHERE code=? AND active=1', norm(req.body.code));
  if (!c || (c.expires && c.expires < Date.now()) || c.uses >= c.max_uses) return err('Código inválido, expirado ou esgotado.');
  if (one('SELECT 1 FROM redemptions WHERE code=? AND user_id=?', c.code, U.id)) return err('Você já resgatou este código.');
  let prize = c.prize || 'Prêmio', prank = false;
  if (c.kind === 'promocao') {
    const com = one('SELECT * FROM communities WHERE id=?', c.community_id), role = com && await robloxRole(U.roblox_id, com.group_id);
    if (!role) return err('Você não faz parte da comunidade deste código.');
    const [cur, nxt] = nextRank(com.id, role.id); if (!cur || !nxt) return err('Você não tem próxima patente disponível.');
    const [st, msg] = await applyRank(com.group_id, U.roblox_id, nxt.role_id);
    if (st !== 'concluida') return err('Não foi possível aplicar a patente agora: ' + msg);
    addReq(com, U, U.roblox_name, U.roblox_id, cur, nxt, 'Resgate de código', '', st, msg, 'Código ' + c.code);
    prize = `Promoção: ${cur.name} → ${nxt.name} (${com.name})`;
  } else if (c.kind === 'coins') {
    const n = Math.max(1, Math.min(100000, parseInt(c.prize) || 0)); earn(U.id, n, 'codigo'); prize = `${n} moedas`;
  } else if (c.kind === 'cargo') {
    const [g, rid] = String(c.prize).split(':'); if (!U.discord_id) return err('Vincule seu Discord para resgatar este código.');
    try { await dapi('PUT', `/guilds/${g}/members/${U.discord_id}/roles/${rid}`); } catch { return err('Não foi possível dar o cargo agora.'); } prize = 'Cargo no Discord';
  } else if (c.kind === 'macaco') { prize = 'Surpresa do macaco 🐒'; prank = true; }
  run('INSERT INTO redemptions(code,user_id,nick,prize) VALUES(?,?,?,?)', c.code, U.id, U.roblox_name, prize); run('UPDATE rcodes SET uses=uses+1 WHERE code=?', c.code);
  log(U.roblox_name, 'codigo_resgatado', c.code); notify(`🎟️ **${U.roblox_name}** resgatou um código: ${prize}`); res.json({ prize, prank });
}));
app.get('/api/codes/info', needVerified, (req, res) => res.json({ mine: q('SELECT prize,at FROM redemptions WHERE user_id=? ORDER BY id DESC LIMIT 20', req.user.id), recent: q('SELECT nick,prize,at FROM redemptions ORDER BY id DESC LIMIT 10'), live: one('SELECT COUNT(*) n FROM rcodes WHERE active=1 AND uses<max_uses AND (expires=0 OR expires>?)', Date.now()).n }));

app.get('/api/profile', needVerified, wrap(async (req, res) => {
  const U = req.user, p = one('SELECT * FROM profiles WHERE user_id=?', U.id) || {}; let img = null;
  try { img = (await jget(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${U.roblox_id}&size=150x150&format=Png`)).data[0]?.imageUrl; } catch {}
  const divs = []; for (const c of q('SELECT * FROM communities WHERE active=1 ORDER BY is_main DESC,id')) { const r = await robloxRole(U.roblox_id, c.group_id).catch(() => null); if (r) divs.push({ name: c.name, rank: r.name, next: nextRank(c.id, r.id)[1]?.name || null }); }
  const f = p.frame ? one('SELECT css FROM shop WHERE id=?', p.frame) : null;
  res.json({ id: U.roblox_id, since: U.created_at, owner: isOwner(U), lotes: one("SELECT COUNT(DISTINCT proof) n FROM requests WHERE requester_id=? AND proof<>'' AND status IN ('concluida','registrada')", U.id).n, nick: U.roblox_name, display: p.display_name || U.roblox_name, bio: p.bio || '', img, divs, frame: p.frame || null, frameCss: f?.css || '', coins: bal(U.id), frames: q("SELECT s.id,s.name FROM purchases p JOIN shop s ON s.id=p.item_id WHERE p.user_id=? AND s.kind='frame'", U.id) });
}));
app.post('/api/profile', needVerified, (req, res) => {
  const b = req.body; let fr = +b.frame || null; if (fr && !one('SELECT 1 FROM purchases WHERE user_id=? AND item_id=?', req.user.id, fr)) fr = null;
  run('INSERT INTO profiles(user_id,display_name,bio,frame) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,frame=excluded.frame', req.user.id, String(b.display || '').slice(0, 30), String(b.bio || '').slice(0, 300), fr); res.json({ ok: 1 });
});
app.get('/api/hierarchy', needVerified, wrap(async (req, res) => {
  const out = []; for (const c of q('SELECT * FROM communities WHERE active=1 ORDER BY is_main DESC,id')) { const m = await robloxRole(req.user.roblox_id, c.group_id).catch(() => null); out.push({ id: c.id, name: c.name, mine: m?.id || null, ranks: q('SELECT name,role_id,rank_number FROM ranks WHERE community_id=? ORDER BY position DESC', c.id) }); } res.json(out);
}));
app.get('/api/stats', needVerified, (req, res) => {
  const ok = "status IN ('concluida','registrada')", n = (w) => one(`SELECT COUNT(*) n FROM requests WHERE ${ok} ${w}`).n;
  res.json({ total: n(''), today: n("AND date(created_at)=date('now')"), w1: n("AND date(created_at)>=date('now','-6 day')"), w0: n("AND date(created_at)>=date('now','-13 day') AND date(created_at)<date('now','-6 day')"), falhas: one("SELECT COUNT(*) n FROM requests WHERE status='falhou'").n,
    days: q(`SELECT date(created_at) d,COUNT(*) n FROM requests WHERE ${ok} AND date(created_at)>=date('now','-13 day') GROUP BY d`), top: q(`SELECT requester_nick nick,COUNT(*) n FROM requests WHERE ${ok} AND requester_nick NOT LIKE 'Código %' GROUP BY requester_nick ORDER BY n DESC LIMIT 5`) });
});
app.get('/api/posts', needVerified, (req, res) => res.json(q('SELECT * FROM posts WHERE kind=? ORDER BY id DESC LIMIT 50', req.query.kind === 'novidade' ? 'novidade' : 'canal')));
app.get('/api/cdp', needVerified, (req, res) => {
  const now = Math.floor(Date.now() / 1000);
  res.json(q('SELECT * FROM communities WHERE active=1 ORDER BY is_main DESC,id').map(c => {
    const mx = Math.max(c.cdp_minutes || 0, one('SELECT COALESCE(MAX(cdp_minutes),0) m FROM ranks WHERE community_id=?', c.id).m); if (!mx) return null;
    return { id: c.id, name: c.name, minutes: mx, mine: cdpLeft(req.user.roblox_id, c.id), list: q("SELECT target_roblox_id rid,target_nick nick,new_rank rank FROM requests WHERE community_id=? AND status IN ('concluida','registrada') AND CAST(strftime('%s',created_at) AS INTEGER)>? GROUP BY target_roblox_id", c.id, now - mx * 60).map(r => ({ nick: r.nick, rank: r.rank, left: cdpLeft(r.rid, c.id) })).filter(r => r.left > 0).sort((a, b) => a.left - b.left) };
  }).filter(Boolean));
});
const dailyDone = uid => !!one("SELECT 1 FROM coin_log WHERE user_id=? AND reason='bonus' AND date(at)=date('now')", uid);
app.get('/api/shop', needVerified, (req, res) => res.json({ open: getS('store_open') === '1', coins: bal(req.user.id), items: q('SELECT * FROM shop WHERE active=1 ORDER BY price'), owned: q('SELECT item_id FROM purchases WHERE user_id=?', req.user.id).map(x => x.item_id), daily: !dailyDone(req.user.id) }));
app.post('/api/shop/daily', needVerified, (req, res) => { if (dailyDone(req.user.id)) return res.status(400).json({ error: 'Bônus de hoje já resgatado.' }); earn(req.user.id, 30, 'bonus'); res.json({ ok: 1 }); });
app.post('/api/shop/buy/:id', needVerified, (req, res) => {
  const U = req.user, err = m => res.status(400).json({ error: m }); if (getS('store_open') !== '1') return err('Loja fechada no momento.');
  const it = one('SELECT * FROM shop WHERE id=? AND active=1', +req.params.id); if (!it) return err('Item inexistente.');
  if (it.kind === 'frame' && one('SELECT 1 FROM purchases WHERE user_id=? AND item_id=?', U.id, it.id)) return err('Você já tem este item.');
  if (bal(U.id) < it.price) return err('Saldo insuficiente.');
  earn(U.id, -it.price, 'compra:' + it.name);
  if (it.kind === 'frame') run('INSERT INTO purchases(user_id,item_id) VALUES(?,?)', U.id, it.id);
  else if (it.kind === 'cdp') q('SELECT id FROM communities').forEach(c => run('INSERT INTO cdp_free(roblox_id,community_id,at) VALUES(?,?,?)', U.roblox_id, c.id, Math.floor(Date.now() / 1000)));
  log(U.roblox_name, 'compra', it.name); res.json({ ok: 1 });
});

async function dapi(method, p, body) {
  if (!E.DISCORD_BOT_TOKEN) throw new Error('Defina DISCORD_BOT_TOKEN no .env.');
  const r = await fetch('https://discord.com/api/v10' + p, { method, headers: { Authorization: 'Bot ' + E.DISCORD_BOT_TOKEN, 'content-type': 'application/json', 'X-Audit-Log-Reason': 'Verificacao EB' }, body: body && JSON.stringify(body) });
  const t = await r.text(); if (!r.ok) throw new Error(`Discord ${r.status}: ${t.slice(0, 160)}`); return t ? JSON.parse(t) : {};
}
async function syncMember(U) {
  const res = []; if (!U.discord_id || !E.DISCORD_BOT_TOKEN) return res;
  const main = one('SELECT * FROM communities WHERE is_main=1 AND active=1') || one('SELECT * FROM communities WHERE active=1');
  const role = main ? await robloxRole(U.roblox_id, main.group_id).catch(() => null) : null;
  const nick = ((role ? `[${role.name.match(/^\[(.*?)\]/)?.[1] || role.name}] ` : '') + U.roblox_name).slice(0, 32);
  for (const g of q('SELECT * FROM guild_cfg')) {
    try {
      if (g.verified_role) await dapi('PUT', `/guilds/${g.guild_id}/members/${U.discord_id}/roles/${g.verified_role}`);
      if (g.unverified_role) await dapi('DELETE', `/guilds/${g.guild_id}/members/${U.discord_id}/roles/${g.unverified_role}`);
      if (g.nick) await dapi('PATCH', `/guilds/${g.guild_id}/members/${U.discord_id}`, { nick }).catch(() => {});
      res.push({ guild: g.guild_id, ok: true });
    } catch (e) { res.push({ guild: g.guild_id, ok: false, msg: e.message.slice(0, 80) }); }
  }
  return res;
}
const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (t, body) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#1d0c5a;color:#fff;padding:30px;max-width:640px;margin:auto"><h2 style="color:#ffd23f">${t}</h2>${body}<p><a style="color:#ffd23f" href="/">← Voltar ao site</a></p>`;
const REDIRECT = BASE + '/auth/callback';
app.get('/auth/info', (req, res) => res.json({ baseUrl: BASE, redirectUri: REDIRECT, clientIdOk: /^\d{17,20}$/.test(E.DISCORD_CLIENT_ID || ''), clientSecretSet: !!E.DISCORD_CLIENT_SECRET, botTokenSet: !!E.DISCORD_BOT_TOKEN }));
app.get('/auth/discord', (req, res) => {
  if (!req.user || !req.user.verified) return res.redirect('/');
  const id = E.DISCORD_CLIENT_ID || '';
  if (!/^\d{17,20}$/.test(id)) return res.status(500).send(page('Discord não configurado', `<p>A variável <b>DISCORD_CLIENT_ID</b> está ${id ? 'inválida (deve ter só números, de 17 a 20 dígitos)' : 'vazia ou ausente'}.</p><p>Copie o <b>Client ID</b> em Discord Developer Portal → seu aplicativo → OAuth2 e cadastre no Railway (Variables).</p>`));
  if (!E.DISCORD_CLIENT_SECRET) return res.status(500).send(page('Discord não configurado', '<p>A variável <b>DISCORD_CLIENT_SECRET</b> está ausente. Pegue em OAuth2 → Reset Secret.</p>'));
  const st = crypto.randomBytes(16).toString('hex'); res.setHeader('Set-Cookie', `st=${st}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${BASE.startsWith('https') ? '; Secure' : ''}`);
  res.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({ client_id: id, response_type: 'code', scope: 'identify', redirect_uri: REDIRECT, state: st }));
});
app.get('/auth/callback', async (req, res) => {
  try {
    if (req.query.error) return res.status(400).send(page('Login cancelado', `<p>${esc(req.query.error_description || req.query.error)}</p>`));
    if (!req.user || !req.query.code || req.query.state !== cookies(req).st) return res.status(400).send(page('Sessão expirada', '<p>Volte ao site, confirme que está logado com o Roblox e clique em <b>Vincular Discord</b> de novo. Faça o login inteiro no mesmo endereço do site.</p>'));
    const r = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: E.DISCORD_CLIENT_ID, client_secret: E.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code: req.query.code, redirect_uri: REDIRECT }) });
    const tk = await r.json();
    if (!r.ok) return res.status(400).send(page('O Discord recusou o login', `<p><b>${esc(tk.error || r.status)}</b> ${esc(tk.error_description || '')}</p><p>Confira o <b>DISCORD_CLIENT_SECRET</b> e se o Redirect cadastrado no Discord é exatamente:</p><p><code>${esc(REDIRECT)}</code></p>`));
    const d = await jget('https://discord.com/api/users/@me', { headers: { Authorization: 'Bearer ' + tk.access_token } });
    if (one('SELECT 1 FROM users WHERE discord_id=? AND id<>?', d.id, req.user.id) && (vlog(req.user, 'duplicada', 'Tentativa de vincular Discord já usado: ' + d.username, 'sistema') || true)) return res.status(409).send(page('Discord já vinculado', '<p>Este Discord já está vinculado a outra conta do site.</p>'));
    run('UPDATE users SET discord_id=?,discord_name=? WHERE id=?', d.id, d.username, req.user.id); vlog({ ...req.user, discord_id: d.id }, 'discord_vinculado', d.username, 'sistema');
    await syncMember({ ...req.user, discord_id: d.id }).catch(() => {}); log(req.user.roblox_name, 'discord_vinculado', d.username); res.redirect('/');
  } catch (e) { res.status(500).send(page('Erro ao vincular o Discord', `<p>${esc(e.message)}</p>`)); }
});
app.post('/api/discord/sync', needVerified, wrap(async (req, res) => { if (!req.user.discord_id) return res.status(400).json({ error: 'Vincule seu Discord primeiro.' }); res.json({ results: await syncMember(req.user) }); }));

async function acceptJoin(gid, uid) {
  try {
    const f = await fetch(`https://apis.roblox.com/cloud/v2/groups/${gid}/join-requests?filter=${encodeURIComponent(`user == 'users/${uid}'`)}`, { headers: { 'x-api-key': E.ROBLOX_API_KEY } });
    const jr = f.ok ? ((await f.json()).groupJoinRequests || [])[0] : null; if (!jr) return ['falhou', 'Nenhum pedido de entrada pendente deste jogador no grupo.'];
    const r = await fetch(`https://apis.roblox.com/cloud/v2/groups/${gid}/join-requests/${String(jr.path || '').split('/').pop() || uid}:accept`, { method: 'POST', headers: { 'x-api-key': E.ROBLOX_API_KEY, 'content-type': 'application/json' }, body: '{}' });
    return r.ok ? ['concluida', 'Pedido aceito no grupo.'] : ['falhou', `Roblox respondeu ${r.status} ao aceitar.`];
  } catch (e) { return ['falhou', String(e.message)]; }
}
app.post('/api/recruit', needVerified, wrap(async (req, res) => {
  const U = req.user, err = m => res.status(400).json({ error: m }), c = one('SELECT * FROM communities WHERE id=? AND active=1 AND recruit_role>0', +req.body.community_id);
  if (!c) return err('O recrutamento automático não está ativo nesta comunidade.'); if (!E.ROBLOX_API_KEY) return err('Recrutamento indisponível: falta a ROBLOX_API_KEY no servidor.');
  if (limited('rc' + U.id, 5, 36e5)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde.' });
  if (await robloxRole(U.roblox_id, c.group_id)) return err('Você já faz parte do grupo.');
  const [st, msg] = await acceptJoin(c.group_id, U.roblox_id); if (st !== 'concluida') return err(msg + ' Peça para entrar no grupo no Roblox primeiro.');
  const [s2, m2] = await applyRank(c.group_id, U.roblox_id, c.recruit_role), rn = one('SELECT name FROM ranks WHERE community_id=? AND role_id=?', c.id, c.recruit_role)?.name || 'RECRUTA';
  addReq(c, U, U.roblox_name, U.roblox_id, { name: 'Sem grupo' }, { name: rn, role_id: c.recruit_role }, 'Recrutamento automático', '', s2, m2, 'Sistema');
  log(U.roblox_name, 'recrutamento', c.name); notify(`🪖 **${U.roblox_name}** entrou em ${c.name} como **${rn}** (recrutamento automático).`); res.json({ msg: `Bem-vindo! Você entrou como ${rn}.` });
}));
app.post('/api/owner/tag', needVerified, (req, res) => {
  if (!isOwner(req.user)) return res.status(403).json({ error: 'Apenas o criador do site pode configurar esta tag.' });
  const b = req.body, I = ['crown', 'star', 'diamond', 'fire', 'trophy', 'medal'], S = ['gold', 'royal', 'fire'];
  setS('owner_tag', JSON.stringify({ anim: b.anim ? 1 : 0, glow: [1, 2, 3].includes(+b.glow) ? +b.glow : 2, icon: I.includes(b.icon) ? b.icon : 'crown', style: S.includes(b.style) ? b.style : 'gold' })); res.json({ ok: 1 });
});
app.get('/api/notify', needVerified, (req, res) => { const last = one("SELECT MAX(id) m FROM posts WHERE kind='canal'").m || 0; res.json({ unread: one("SELECT COUNT(*) n FROM posts WHERE kind='canal' AND id>?", req.user.seen_post || 0).n, lastId: last, last: one('SELECT title,author FROM posts WHERE id=?', last) || null }); });
app.post('/api/notify/seen', needVerified, (req, res) => { run("UPDATE users SET seen_post=(SELECT COALESCE(MAX(id),0) FROM posts WHERE kind='canal') WHERE id=?", req.user.id); res.json({ ok: 1 }); });
app.get('/api/changelog', needVerified, (req, res) => res.json(q('SELECT version,date,data FROM changelog ORDER BY id DESC')));
const sid = t => crypto.createHash('sha256').update(t).digest('hex').slice(0, 12);
app.get('/api/security', needVerified, (req, res) => { const cur = cookies(req).s || ''; res.json({ roblox: req.user.roblox_name, discord: req.user.discord_name || null, sessions: q('SELECT token,ua,created FROM sessions WHERE user_id=? AND expires>? ORDER BY created DESC', req.user.id, Date.now()).map(x => ({ id: sid(x.token), ua: x.ua || '—', created: x.created || 0, current: x.token === cur })), logins: q("SELECT at,action FROM audit WHERE actor=? AND action IN ('login','discord_vinculado','sessoes_encerradas') ORDER BY id DESC LIMIT 10", req.user.roblox_name) }); });
app.post('/api/security/revoke', needVerified, (req, res) => { const n = Number(run('DELETE FROM sessions WHERE user_id=? AND token<>?', req.user.id, cookies(req).s || '').changes); log(req.user.roblox_name, 'sessoes_encerradas', String(n)); res.json({ ended: n }); });
app.get('/img/:f', (req, res) => { const f = path.basename(req.params.f); if (!/^img_[\w.-]+$/.test(f)) return res.sendStatus(404); res.sendFile(path.join(UP, f)); });
app.get('/api/site', (req, res) => res.json({ banner: getS('banner_img') || null }));

app.get('/avatar/:id', async (req, res) => {
  try {
    const id = +req.params.id; if (!(id > 0) || !one('SELECT 1 FROM users WHERE roblox_id=?', id)) return res.sendStatus(404);
    const u = (await jget(`https://thumbnails.roblox.com/v1/users/avatar-bust?userIds=${id}&size=420x420&format=Png`)).data?.[0]?.imageUrl; if (!u) return res.sendStatus(404);
    const r = await fetch(u); res.set('Content-Type', r.headers.get('content-type') || 'image/png'); res.set('Cache-Control', 'public, max-age=3600'); res.send(Buffer.from(await r.arrayBuffer()));
  } catch { res.sendStatus(502); }
});
app.get('/u/:nick', wrap(async (req, res) => {
  const u = one('SELECT * FROM users WHERE roblox_name=? COLLATE NOCASE AND verified=1', req.params.nick);
  if (!u) return res.status(404).send(page('Perfil não encontrado', '<p>Nenhum militar verificado com esse nick.</p>'));
  const main = one('SELECT * FROM communities WHERE is_main=1 AND active=1') || one('SELECT * FROM communities WHERE active=1'), role = main ? await robloxRole(u.roblox_id, main.group_id).catch(() => null) : null;
  const lotes = one("SELECT COUNT(DISTINCT proof) n FROM requests WHERE requester_id=? AND proof<>'' AND status IN ('concluida','registrada')", u.id).n, pf = one('SELECT display_name FROM profiles WHERE user_id=?', u.id);
  res.send(page(esc(pf?.display_name || u.roblox_name) + (isOwner(u) ? ' 👑' : ''), `<img src="/avatar/${u.roblox_id}" alt="" style="width:160px;border-radius:24px;border:3px solid #ffd23f"><p><b>Patente:</b> ${esc(role?.name || '—')}</p><p><b>Membro desde:</b> ${esc(String(u.created_at).slice(0, 10).split('-').reverse().join('/'))}</p><p><b>Lotes entregues:</b> ${lotes}</p><p><small>Credencial verificada pelo site EB do YUNO.</small></p>`));
}));

const tAccess = (req, t) => !!t && (t.user_id === req.user.id || hasPerm(req.user, 'tickets'));
const sys = (t, text) => run('INSERT INTO ticket_msgs(ticket_id,author,text,system,at) VALUES(?,?,?,1,?)', t.id, 'Sistema', text, Date.now());
const tk = id => one('SELECT * FROM tickets WHERE id=?', +id);
app.get('/api/tickets/cats', needVerified, (req, res) => res.json(CATS));
app.post('/api/tickets', needVerified, (req, res) => {
  const b = req.body, U = req.user, err = m => res.status(400).json({ error: m }), desc = String(b.description || '').trim();
  if (limited('tk' + U.id, 5, 36e5)) return res.status(429).json({ error: 'Limite de atendimentos por hora atingido.' });
  if (!CATS.includes(b.category)) return err('Escolha uma categoria.'); if (desc.length < 10 || desc.length > 2000) return err('Descreva o problema (10 a 2000 caracteres).');
  let file = null; if (b.attachment) { file = saveImg(b.attachment, 'tk_'); if (!file) return err('Anexo inválido: use PNG, JPG ou WEBP de até 2 MB.'); }
  const now = Date.now(), day = new Date().toISOString().slice(0, 10).replace(/-/g, ''), n = one('SELECT COUNT(*) n FROM tickets WHERE protocol LIKE ?', `EB-${day}-%`).n + 1, protocol = `EB-${day}-${String(n).padStart(4, '0')}`;
  const r = run('INSERT INTO tickets(protocol,user_id,nick,subject_nick,category,description,created,updated,lum,u_read) VALUES(?,?,?,?,?,?,?,?,?,?)', protocol, U.id, U.roblox_name, String(b.subject_nick || '').trim().slice(0, 40), b.category, desc, now, now, now, now);
  run('INSERT INTO ticket_msgs(ticket_id,author_id,author,staff,text,file,at) VALUES(?,?,?,0,?,?,?)', r.lastInsertRowid, U.id, U.roblox_name, desc, file, now);
  log(U.roblox_name, 'ticket_aberto', protocol); notify(`🎫 Novo atendimento **${protocol}** (${b.category}) de **${U.roblox_name}**`); res.json({ id: Number(r.lastInsertRowid), protocol });
});
app.get('/api/tickets/mine', needVerified, (req, res) => res.json(q('SELECT id,protocol,category,status,updated,rating,(lsm>u_read) unread FROM tickets WHERE user_id=? ORDER BY updated DESC', req.user.id)));
app.get('/api/tickets/:id', needVerified, (req, res) => {
  const t = tk(req.params.id); if (!tAccess(req, t)) return res.sendStatus(404);
  run(t.user_id !== req.user.id ? 'UPDATE tickets SET s_read=? WHERE id=?' : 'UPDATE tickets SET u_read=? WHERE id=?', Date.now(), t.id);
  res.json({ ticket: { ...t, assigneeName: t.assignee ? one('SELECT roblox_name n FROM users WHERE id=?', t.assignee)?.n : null, canStaff: t.user_id !== req.user.id && hasPerm(req.user, 'tickets'), canAdmin: hasPerm(req.user, 'tickets_admin'), mine: t.user_id === req.user.id }, msgs: q('SELECT id,author,staff,text,file,system,at FROM ticket_msgs WHERE ticket_id=? ORDER BY id', t.id) });
});
app.post('/api/tickets/:id/msg', needVerified, (req, res) => {
  const t = tk(req.params.id), err = m => res.status(400).json({ error: m }); if (!tAccess(req, t)) return res.sendStatus(404); if (t.status === 'fechado') return err('Atendimento encerrado.');
  const text = String(req.body.text || '').trim().slice(0, 2000); let file = null; if (req.body.attachment) { file = saveImg(req.body.attachment, 'tk_'); if (!file) return err('Anexo inválido.'); } if (!text && !file) return err('Escreva uma mensagem.');
  const staff = t.user_id !== req.user.id, now = Date.now(); run('INSERT INTO ticket_msgs(ticket_id,author_id,author,staff,text,file,at) VALUES(?,?,?,?,?,?,?)', t.id, req.user.id, req.user.roblox_name, staff ? 1 : 0, text, file, now);
  if (staff) { run("UPDATE tickets SET status='pendente',lsm=?,updated=?,first_reply=COALESCE(first_reply,?),assignee=COALESCE(assignee,?) WHERE id=?", now, now, now, req.user.id, t.id); notifyUser(t.user_id, `Nova resposta no atendimento ${t.protocol}.`); }
  else run("UPDATE tickets SET status='aberto',lum=?,updated=? WHERE id=?", now, now, t.id); res.json({ ok: 1 });
});
app.post('/api/tickets/:id/assign', needPerm('tickets'), (req, res) => {
  const t = tk(req.params.id), err = (m, c = 400) => res.status(c).json({ error: m }); if (!t) return res.sendStatus(404); const uid = +req.body.user_id || req.user.id;
  if (uid !== req.user.id && !hasPerm(req.user, 'tickets_admin')) return err('Só o responsável pelos atendimentos designa outros atendentes.', 403);
  if (uid === req.user.id && t.assignee && t.assignee !== req.user.id && !hasPerm(req.user, 'tickets_admin')) return err('Já atribuído a outra pessoa. Peça o encaminhamento.', 403);
  const a = one('SELECT * FROM users WHERE id=?', uid); if (!a || !hasPerm(a, 'tickets')) return err('A pessoa escolhida não é atendente.');
  run('UPDATE tickets SET assignee=?,updated=? WHERE id=?', uid, Date.now(), t.id); sys(t, `Atendimento atribuído a ${a.roblox_name} por ${req.user.roblox_name}.`); log(req.user.roblox_name, 'ticket_atribuido', `${t.protocol} → ${a.roblox_name}`); res.json({ ok: 1 });
});
app.post('/api/tickets/:id/forward', needPerm('tickets'), (req, res) => {
  const t = tk(req.params.id), err = (m, c = 400) => res.status(c).json({ error: m }); if (!t) return res.sendStatus(404);
  if (t.assignee !== req.user.id && !hasPerm(req.user, 'tickets_admin')) return err('Só o atendente responsável pode encaminhar.', 403);
  const a = one('SELECT * FROM users WHERE id=?', +req.body.user_id); if (!a || !hasPerm(a, 'tickets')) return err('A pessoa escolhida não é atendente.');
  run('UPDATE tickets SET assignee=?,updated=? WHERE id=?', a.id, Date.now(), t.id); sys(t, `Encaminhado para ${a.roblox_name} por ${req.user.roblox_name}. ${String(req.body.note || '').slice(0, 200)}`); log(req.user.roblox_name, 'ticket_encaminhado', `${t.protocol} → ${a.roblox_name}`); res.json({ ok: 1 });
});
app.post('/api/tickets/:id/close', needVerified, (req, res) => {
  const t = tk(req.params.id); if (!tAccess(req, t)) return res.sendStatus(404); if (t.status === 'fechado') return res.status(400).json({ error: 'Já encerrado.' });
  run("UPDATE tickets SET status='fechado',closed=?,updated=? WHERE id=?", Date.now(), Date.now(), t.id); sys(t, `Encerrado por ${req.user.roblox_name}.`);
  if (t.user_id !== req.user.id) notifyUser(t.user_id, `Atendimento ${t.protocol} encerrado. Avalie o atendimento.`); log(req.user.roblox_name, 'ticket_encerrado', t.protocol); res.json({ ok: 1 });
});
app.post('/api/tickets/:id/reopen', needPerm('tickets_admin'), (req, res) => {
  const t = tk(req.params.id); if (!t || t.status !== 'fechado') return res.status(400).json({ error: 'Só atendimentos encerrados podem ser reabertos.' });
  run("UPDATE tickets SET status='aberto',closed=NULL,updated=?,lum=? WHERE id=?", Date.now(), Date.now(), t.id); sys(t, `Reaberto por ${req.user.roblox_name}.`); notifyUser(t.user_id, `Atendimento ${t.protocol} foi reaberto.`); log(req.user.roblox_name, 'ticket_reaberto', t.protocol); res.json({ ok: 1 });
});
app.post('/api/tickets/:id/rate', needVerified, (req, res) => {
  const t = tk(req.params.id), n = +req.body.stars; if (!t || t.user_id !== req.user.id) return res.sendStatus(404);
  if (t.status !== 'fechado' || t.rating || !(n >= 1 && n <= 5)) return res.status(400).json({ error: 'Avaliação indisponível.' });
  run('UPDATE tickets SET rating=?,rating_note=? WHERE id=?', n, String(req.body.comment || '').slice(0, 300), t.id); log(req.user.roblox_name, 'ticket_avaliado', `${t.protocol} ${n}★`); res.json({ ok: 1 });
});
app.get('/tk/:f', needVerified, (req, res) => { const f = path.basename(req.params.f), t = one('SELECT t.* FROM ticket_msgs m JOIN tickets t ON t.id=m.ticket_id WHERE m.file=?', f); if (!tAccess(req, t)) return res.sendStatus(404); res.sendFile(path.join(UP, f)); });
app.get('/api/admin/tickets/categories', needPerm('tickets'), (req, res) => res.json([...new Set([...CATS, ...q('SELECT DISTINCT category c FROM tickets').map(x => x.c)])]));
app.get('/api/admin/tickets/staff', needPerm('tickets'), (req, res) => res.json(q("SELECT id,roblox_name FROM users WHERE is_admin=1 OR id IN (SELECT user_id FROM perms WHERE module='tickets')")));
app.get('/api/admin/tickets/stats', needPerm('tickets'), (req, res) => { const c = s => one(`SELECT COUNT(*) n FROM tickets ${s}`).n; res.json({ total: c(''), aberto: c("WHERE status='aberto'"), pendente: c("WHERE status='pendente'"), fechado: c("WHERE status='fechado'"), novos: c("WHERE status='aberto' AND assignee IS NULL"), mine: one("SELECT COUNT(*) n FROM tickets WHERE status<>'fechado' AND assignee=?", req.user.id).n, avgFirst: one('SELECT AVG(first_reply-created)/60000.0 m FROM tickets WHERE first_reply IS NOT NULL').m, avgRating: one('SELECT AVG(rating) m FROM tickets WHERE rating IS NOT NULL').m, ratings: c('WHERE rating IS NOT NULL'), staff: q("SELECT u.roblox_name n, COUNT(*) c, SUM(t.status='fechado') closed FROM tickets t JOIN users u ON u.id=t.assignee GROUP BY u.id") }); });
app.get('/api/admin/tickets', needPerm('tickets'), (req, res) => {
  const f = req.query, w = [], a = []; if (f.status) { w.push('status=?'); a.push(f.status); } if (f.category) { w.push('category=?'); a.push(f.category); } if (f.q) { w.push('(nick LIKE ? OR protocol LIKE ?)'); a.push(`%${f.q}%`, `%${f.q}%`); } if (f.me === '1') { w.push('assignee=?'); a.push(req.user.id); }
  res.json(q(`SELECT t.id,protocol,nick,category,status,updated,assignee,(SELECT roblox_name FROM users WHERE id=t.assignee) assigneeName,(lum>s_read) fresh FROM tickets t ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY updated DESC LIMIT 200`, ...a));
});
app.get('/api/badges', needVerified, (req, res) => {
  const U = req.user, o = { mine: one('SELECT COUNT(*) n FROM tickets WHERE user_id=? AND lsm>u_read', U.id).n, notifs: q('SELECT id,text,at FROM notifs WHERE user_id=? AND read=0 ORDER BY id DESC LIMIT 5', U.id) };
  if (hasPerm(U, 'tickets')) o.tickets = one("SELECT COUNT(*) n FROM tickets WHERE status<>'fechado' AND (assignee IS NULL OR assignee=?)", U.id).n; if (hasPerm(U, 'verificacao')) o.verif = one("SELECT COUNT(*) n FROM users WHERE verif_status='pendente'").n; res.json(o);
});
app.post('/api/notifs/read', needVerified, (req, res) => { run('UPDATE notifs SET read=1 WHERE user_id=?', req.user.id); res.json({ ok: 1 }); });
app.get('/api/admin/verif', needPerm('verificacao'), (req, res) => {
  const f = req.query, w = [], a = []; if (f.status) { w.push('verif_status=?'); a.push(f.status); } if (f.q) { w.push('(roblox_name LIKE ? OR CAST(roblox_id AS TEXT)=? OR discord_id=? OR discord_name LIKE ?)'); a.push(`%${f.q}%`, f.q, f.q, `%${f.q}%`); }
  const c = s => one(`SELECT COUNT(*) n FROM users WHERE ${s}`).n;
  res.json({ counts: { pendente: c("verif_status='pendente'"), aprovada: c("verif_status='aprovada'"), recusada: c("verif_status='recusada'"), discord: c('discord_id IS NOT NULL'), duplicadas: one("SELECT COUNT(*) n FROM verif_log WHERE status='duplicada'").n }, manual: getS('verif_mode') === 'manual', users: q(`SELECT id,roblox_id,roblox_name,discord_id,discord_name,verified,verif_status,created_at FROM users ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 100`, ...a), recent: q('SELECT * FROM verif_log ORDER BY id DESC LIMIT 15') });
});
app.get('/api/admin/verif/log', needPerm('verificacao'), (req, res) => res.json(q('SELECT * FROM verif_log WHERE user_id=? ORDER BY id DESC LIMIT 50', +req.query.user)));
app.post('/api/admin/verif/:id/decide', needPerm('verificacao'), (req, res) => {
  const u = one('SELECT * FROM users WHERE id=?', +req.params.id); if (!u || u.verif_status !== 'pendente') return res.status(400).json({ error: 'Esta verificação não está pendente.' });
  const ok = !!req.body.approve, note = String(req.body.note || '').slice(0, 200); run('UPDATE users SET verified=?,verif_status=? WHERE id=?', ok ? 1 : 0, ok ? 'aprovada' : 'recusada', u.id);
  vlog(u, ok ? 'aprovada' : 'recusada', note, req.user.roblox_name); notifyUser(u.id, ok ? 'Sua verificação foi aprovada!' : 'Sua verificação foi recusada. ' + note); log(req.user.roblox_name, ok ? 'verificacao_aprovada' : 'verificacao_recusada', u.roblox_name); res.json({ ok: 1 });
});
app.post('/api/admin/verif/:id/unlink', needPerm('verificacao'), (req, res) => {
  const u = one('SELECT * FROM users WHERE id=?', +req.params.id), what = req.body.what === 'roblox' ? 'roblox' : 'discord'; if (!u) return res.sendStatus(404);
  if ((u.is_admin || isOwner(u)) && !req.user.is_admin && !isOwner(req.user)) return res.status(403).json({ error: 'Sem permissão para desvincular administradores.' });
  if (what === 'roblox' && (u.is_admin || isOwner(u))) return res.status(403).json({ error: 'Não é possível desvincular o Roblox de administradores.' });
  if (what === 'discord') run('UPDATE users SET discord_id=NULL,discord_name=NULL WHERE id=?', u.id); else { run("UPDATE users SET verified=0,verif_status='desvinculada' WHERE id=?", u.id); run('DELETE FROM sessions WHERE user_id=?', u.id); }
  vlog(u, 'desvinculado_' + what, 'autorizado pela equipe', req.user.roblox_name); notifyUser(u.id, `Seu ${what === 'roblox' ? 'Roblox' : 'Discord'} foi desvinculado pela equipe.`); log(req.user.roblox_name, 'desvinculacao_' + what, u.roblox_name); res.json({ ok: 1 });
});

const parseEmoji = x => { x = String(x || '').trim(); const m = /^<(a?):(\w{2,32}):(\d{5,25})>$/.exec(x); return m ? { id: m[3], name: m[2], animated: !!m[1] } : (x && x.length <= 8 ? { name: x } : undefined); };
const spNow = () => { const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()), g = t => f.find(y => y.type === t).value; return { dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(g('weekday')), min: +g('hour') * 60 + +g('minute') }; };
const hm = x => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(x || '')); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const parseSched = x => { try { return JSON.parse(x || 'null'); } catch { return null; } };
function openNow(sch, at) { const s = parseSched(sch); if (!s) return true; const n = at || spNow(), r = s[n.dow <= 4 ? 'wk' : n.dow === 5 ? 'sat' : 'sun']; return !!r && n.min >= hm(r[0]) && n.min < hm(r[1]); }
const schedText = sch => { const s = parseSched(sch); if (!s) return ''; const L = (k, n) => `**${n}:** ${s[k] ? `${s[k][0]} às ${s[k][1]}` : 'Fechado'}`; return [L('wk', 'Segunda a sexta'), L('sat', 'Sábados'), L('sun', 'Domingos')].join('\n'); };
const cleanSched = x => { if (!x || typeof x !== 'object') return null; const o = {}; let any = false; for (const k of ['wk', 'sat', 'sun']) { const r = x[k]; if (Array.isArray(r) && hm(r[0]) !== null && hm(r[1]) !== null && hm(r[0]) < hm(r[1])) { o[k] = [r[0], r[1]]; any = true; } else o[k] = null; } return any ? JSON.stringify(o) : null; };
const ensureCats = p => { if (!one('SELECT 1 FROM panel_cats WHERE panel_id=?', p.id)) CATS.forEach((c, n) => run('INSERT INTO panel_cats(panel_id,label,staff_role,position) VALUES(?,?,?,?)', p.id, c, p.staff_role || '', n)); };
const panelOf = (i, pid) => pid ? one("SELECT * FROM panels WHERE id=? AND guild_id=? AND kind='tickets'", +pid, i.guild_id) : one("SELECT * FROM panels WHERE guild_id=? AND kind='tickets'", i.guild_id);
const isStaff = (su, i, t) => !!su && (hasPerm(su, 'tickets') || (!!t.staff_role && ((i.member && i.member.roles) || []).includes(t.staff_role)));
const PUBKEY = () => E.DISCORD_PUBLIC_KEY && crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(E.DISCORD_PUBLIC_KEY, 'hex')]), format: 'der', type: 'spki' });
const sigOk = req => { try { const k = PUBKEY(); return !!k && crypto.verify(null, Buffer.concat([Buffer.from(String(req.headers['x-signature-timestamp'])), req.raw || Buffer.alloc(0)]), k, Buffer.from(String(req.headers['x-signature-ed25519']), 'hex')); } catch { return false; } };
const ephem = (content, components) => ({ type: 4, data: { flags: 64, content, components: components || [], allowed_mentions: { parse: [] } } });
const DEFER = { type: 5, data: { flags: 64 } };
const dUser = i => (i.member && i.member.user) || i.user || {};
const follow = (i, content, components, embeds) => fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, components: components || [], embeds: embeds || [], allowed_mentions: { parse: [] } }) }).catch(() => {});
const fields = i => { const v = {}; (i.data.components || []).forEach(r => r.components.forEach(c => { v[c.custom_id] = c.value; })); return v; };
const adminNick = n => (E.ADMIN_ROBLOX_NAMES || '').toLowerCase().split(',').map(x => x.trim()).includes(String(n).toLowerCase());
const mkProtocol = () => { const day = new Date().toISOString().slice(0, 10).replace(/-/g, ''); return `EB-${day}-${String(one('SELECT COUNT(*) n FROM tickets WHERE protocol LIKE ?', `EB-${day}-%`).n + 1).padStart(4, '0')}`; };
async function linkFromDiscord(c, U) {
  const byRb = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id), byDc = one('SELECT * FROM users WHERE discord_id=?', U.id);
  if (byRb && byRb.discord_id && byRb.discord_id !== U.id) { vlog(byRb, 'duplicada', 'Outro Discord tentou vincular esta conta Roblox', 'sistema'); return '❌ Esta conta Roblox já está vinculada a outro Discord. Procure a equipe.'; }
  if (byDc && byDc.roblox_id !== c.roblox_id) { vlog(byDc, 'duplicada', 'Discord já vinculado a outra conta Roblox', 'sistema'); return '❌ Seu Discord já está vinculado a outra conta Roblox. Procure a equipe.'; }
  run('UPDATE codes SET used=1 WHERE code=?', c.code);
  const adm = adminNick(c.roblox_name), manual = getS('verif_mode') === 'manual' && !adm; let u = byRb;
  if (!u) { run('INSERT INTO users(roblox_id,roblox_name,discord_id,discord_name,verified,is_admin,verif_status) VALUES(?,?,?,?,?,?,?)', c.roblox_id, c.roblox_name, U.id, U.username, manual ? 0 : 1, adm ? 1 : 0, manual ? 'pendente' : 'aprovada'); u = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id); }
  else { const v = u.verified || !manual; run('UPDATE users SET discord_id=?,discord_name=?,roblox_name=?,verified=?,verif_status=? WHERE id=?', U.id, U.username, c.roblox_name, v ? 1 : 0, v ? 'aprovada' : 'pendente', u.id); u = one('SELECT * FROM users WHERE id=?', u.id); }
  vlog(u, u.verified ? 'aprovada' : 'pendente', 'verificação pelo painel do Discord', 'sistema'); log(c.roblox_name, 'verificacao_discord', U.username || U.id);
  if (!u.verified) return '⏳ Conta confirmada! Aguarde a aprovação da equipe. Você será avisado.';
  const r = await syncMember(u).catch(() => []); return `✅ Verificado como **${u.roblox_name}**! ${r.some(x => x.ok) ? 'Seus cargos foram atualizados.' : 'A equipe ainda não configurou os cargos deste servidor.'}`;
}
async function handleInter(i, res) {
  const id = String(i.data?.custom_id || ''), [, ns, act, a1, a2] = id.split(':'), U = dUser(i), su = one('SELECT * FROM users WHERE discord_id=?', U.id);
  if (ns === 't' && act === 'open') {
    const p = panelOf(i, a1); if (!p) return res.json(ephem('O painel de atendimento não está configurado.'));
    if (!su || !su.verified) return res.json(ephem('Verifique sua conta primeiro no painel de verificação.'));
    if (p.closed_block && !openNow(p.schedule)) return res.json(ephem('⏰ Estamos fora do horário de atendimento. Veja os horários no painel.'));
    ensureCats(p); const cats = q('SELECT * FROM panel_cats WHERE panel_id=? AND enabled=1 ORDER BY position,id LIMIT 25', p.id); if (!cats.length) return res.json(ephem('Nenhuma categoria ativa neste painel.'));
    return res.json({ type: 4, data: { flags: 64 | 32768, components: [{ type: 17, components: [{ type: 14, divider: true }, { type: 10, content: '## Selecione o tipo de atendimento abaixo:' }, { type: 14, divider: true }, { type: 1, components: [{ type: 3, custom_id: 'eb:t:cat:' + p.id, placeholder: 'Escolha o tipo de suporte...', options: cats.map(c => ({ label: c.label.slice(0, 100), value: String(c.id), description: c.descr ? c.descr.slice(0, 100) : undefined, emoji: parseEmoji(c.emoji) })) }] }] }] } });
  }
  if (ns === 't' && act === 'cat') {
    const c = one('SELECT * FROM panel_cats WHERE id=? AND panel_id=?', +(i.data.values || [])[0], +a1); if (!c) return res.json(ephem('Categoria indisponível.'));
    const rows = [{ type: 1, components: [{ type: 4, custom_id: 'desc', style: 2, label: 'Descreva o problema', min_length: 10, max_length: 1000, required: true }] }, { type: 1, components: [{ type: 4, custom_id: 'nick', style: 1, label: 'Nick envolvido (opcional)', required: false, max_length: 40 }] }];
    if (c.needs_proof) rows.push({ type: 1, components: [{ type: 4, custom_id: 'proof', style: 2, label: 'Provas (links de prints ou vídeos)', required: true, min_length: 5, max_length: 500 }] });
    return res.json({ type: 9, data: { custom_id: `eb:t:new:${a1}:${c.id}`, title: c.label.slice(0, 45), components: rows } });
  }
  if (ns === 't' && (act === 'faq' || act === 'terms')) { const p = panelOf(i, a1), txt = p && (act === 'faq' ? p.faq : p.terms); return res.json(ephem(txt || 'Nada configurado ainda.')); }
  if (ns === 't' && act === 'new') {
    const p = panelOf(i, a1), c = p && one('SELECT * FROM panel_cats WHERE id=? AND panel_id=?', +a2, p.id); if (!c) return res.json(ephem('Categoria indisponível.'));
    if (!su || !su.verified) return res.json(ephem('Verifique sua conta primeiro.'));
    if (p.closed_block && !openNow(p.schedule)) return res.json(ephem('⏰ Estamos fora do horário de atendimento.'));
    if (limited('tkd' + su.id, 5, 36e5)) return res.json(ephem('Limite de atendimentos por hora atingido.'));
    const v = fields(i), desc = String(v.desc || '').trim(), proof = String(v.proof || '').trim(); if (desc.length < 10) return res.json(ephem('Descreva melhor o problema.')); if (c.needs_proof && proof.length < 5) return res.json(ephem('Esta categoria exige provas (links).'));
    res.json(DEFER); const now = Date.now(), protocol = mkProtocol(), role = c.staff_role || p.staff_role || '', chan = c.channel_id || p.channel_id, full = desc + (proof ? `\n\n**Provas:** ${proof}` : '');
    const r = run('INSERT INTO tickets(protocol,user_id,nick,subject_nick,category,description,created,updated,lum,u_read,guild_id,staff_role) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', protocol, su.id, su.roblox_name, String(v.nick || '').trim().slice(0, 40), c.label.slice(0, 100), full, now, now, now, now, i.guild_id, role), tid = Number(r.lastInsertRowid);
    run('INSERT INTO ticket_msgs(ticket_id,author_id,author,staff,text,at) VALUES(?,?,?,0,?,?)', tid, su.id, su.roblox_name, full, now); log(su.roblox_name, 'ticket_aberto', protocol + ' (Discord)');
    try {
      const th = await dapi('POST', `/channels/${chan}/threads`, { name: `${protocol}-${su.roblox_name}`.slice(0, 90), type: 12, invitable: false, auto_archive_duration: 10080 });
      await dapi('PUT', `/channels/${th.id}/thread-members/${U.id}`);
      await dapi('POST', `/channels/${th.id}/messages`, { content: `${role ? `<@&${role}> ` : ''}<@${U.id}> Atendimento **${protocol}** — ${c.label}\n${full}`.slice(0, 1900), allowed_mentions: { roles: role ? [role] : [], users: [U.id] }, components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Assumir', custom_id: 'eb:t:claim:' + tid }, { type: 2, style: 4, label: 'Encerrar', custom_id: 'eb:t:close:' + tid }] }] });
      run('UPDATE tickets SET thread_id=? WHERE id=?', th.id, tid); notify(`🎫 Novo atendimento **${protocol}** (${c.label}) de **${su.roblox_name}** — <#${th.id}>`);
      return follow(i, `✅ Atendimento **${protocol}** criado: <#${th.id}>`);
    } catch (e) { return follow(i, `Atendimento **${protocol}** registrado, mas não consegui criar o tópico no Discord (${String(e.message).slice(0, 80)}). A equipe verá pelo site.`); }
  }
  if (ns === 't' && act === 'claim') { const t = tk(a1); if (!t || !isStaff(su, i, t)) return res.json(ephem('Apenas atendentes podem assumir.')); if (t.assignee && t.assignee !== su.id && !hasPerm(su, 'tickets_admin')) return res.json(ephem('Já atribuído a outra pessoa.')); run('UPDATE tickets SET assignee=?,updated=? WHERE id=?', su.id, Date.now(), t.id); sys(t, `Assumido por ${su.roblox_name} (Discord).`); log(su.roblox_name, 'ticket_atribuido', t.protocol); return res.json({ type: 4, data: { content: `✅ **${su.roblox_name}** assumiu o atendimento.`, allowed_mentions: { parse: [] } } }); }
  if (ns === 't' && act === 'close') {
    const t = tk(a1); if (!t || !su || (t.user_id !== su.id && !isStaff(su, i, t))) return res.json(ephem('Sem permissão.')); if (t.status === 'fechado') return res.json(ephem('Já encerrado.'));
    run("UPDATE tickets SET status='fechado',closed=?,updated=? WHERE id=?", Date.now(), Date.now(), t.id); sys(t, `Encerrado por ${su.roblox_name} (Discord).`); log(su.roblox_name, 'ticket_encerrado', t.protocol); const ow = one('SELECT discord_id FROM users WHERE id=?', t.user_id);
    return res.json({ type: 4, data: { content: `🔒 Atendimento **${t.protocol}** encerrado.${ow?.discord_id ? ` <@${ow.discord_id}>, avalie:` : ''}`, allowed_mentions: { users: ow?.discord_id ? [ow.discord_id] : [] }, components: [{ type: 1, components: [1, 2, 3, 4, 5].map(n => ({ type: 2, style: 2, label: n + '★', custom_id: `eb:t:rate:${t.id}:${n}` })) }] } });
  }
  if (ns === 't' && act === 'rate') { const t = tk(a1), n = +a2; if (!t || !su || t.user_id !== su.id || t.status !== 'fechado' || t.rating || !(n >= 1 && n <= 5)) return res.json(ephem('Avaliação indisponível.')); run('UPDATE tickets SET rating=? WHERE id=?', n, t.id); log(su.roblox_name, 'ticket_avaliado', `${t.protocol} ${n}★`); res.json({ type: 7, data: { content: `Obrigado pela avaliação de ${n}★!`, components: [] } }); if (t.thread_id) dapi('PATCH', `/channels/${t.thread_id}`, { archived: true, locked: true }).catch(() => {}); return; }
  if (id === 'eb:v:start') {
    if (E.ROBLOX_CLIENT_ID && E.ROBLOX_CLIENT_SECRET) { const tok = crypto.randomBytes(24).toString('hex'); run('INSERT INTO oauth_states(state,discord_id,discord_name,app_id,itoken,exp) VALUES(?,?,?,?,?,?)', tok, U.id, U.username || '', i.application_id, i.token, Date.now() + 10 * 6e4); return res.json(ephem('Clique no botão para entrar com o **Roblox (login oficial)**. É rápido e você não precisa mexer na bio.', [{ type: 1, components: [{ type: 2, style: 5, label: 'Entrar com Roblox', url: `${BASE}/auth/roblox/start?d=${tok}` }] }])); }
    return res.json({ type: 9, data: { custom_id: 'eb:v:nick', title: 'Verificação', components: [{ type: 1, components: [{ type: 4, custom_id: 'nick', style: 1, label: 'Seu nick do Roblox', required: true, max_length: 40 }] }] } });
  }
  if (id === 'eb:v:nick') {
    if (limited('vd' + U.id, 8, 36e5)) return res.json(ephem('Muitas tentativas. Aguarde um pouco.')); res.json(DEFER);
    try { const r = await robloxByName(String(fields(i).nick || '').trim()); if (!r) return follow(i, '❌ Conta Roblox não encontrada.');
      const th = await jget(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${r.id}&size=150x150&format=Png`).then(j => j.data?.[0]?.imageUrl).catch(() => null);
      return follow(i, '**Esta é a sua conta?** Confira e confirme.', [{ type: 1, components: [{ type: 2, style: 3, label: 'Confirmar e gerar código', custom_id: 'eb:v:go:' + r.id }, { type: 2, style: 2, label: 'Não sou eu', custom_id: 'eb:v:no' }] }], [{ title: r.name, description: `**ID:** ${r.id}${r.displayName && r.displayName !== r.name ? `\n**Nome de exibição:** ${r.displayName}` : ''}`, color: 0xffd23f, ...(th ? { thumbnail: { url: th } } : {}) }]);
    } catch { return follow(i, 'Falha ao consultar o Roblox. Tente novamente.'); }
  }
  if (id === 'eb:v:no') return res.json({ type: 7, data: { content: 'Cancelado. Clique em **Verificar** no painel para tentar de novo.', embeds: [], components: [] } });
  if (ns === 'v' && act === 'go') {
    res.json(DEFER);
    try { const rid = +a1, t = await jget(`https://users.roblox.com/v1/users/${rid}`); if (!t || !t.name) return follow(i, '❌ Conta Roblox não encontrada.');
      const code = 'EBYUNO-' + crypto.randomBytes(4).toString('hex').toUpperCase(); run('INSERT INTO codes(code,user_id,roblox_id,roblox_name,expires,discord_id) VALUES(?,?,?,?,?,?)', code, 0, rid, t.name, Date.now() + 15 * 6e4, U.id);
      return follow(i, `Conta **${t.name}** confirmada.\nColoque este código na **bio do seu perfil do Roblox** (vale 15 min):\n\`\`\`${code}\`\`\`\nDepois clique em verificar.`, [{ type: 1, components: [{ type: 2, style: 3, label: 'Já coloquei, verificar', custom_id: 'eb:v:check:' + code }] }]);
    } catch { return follow(i, 'Falha ao consultar o Roblox. Tente novamente.'); }
  }
  if (ns === 'v' && act === 'check') {
    res.json(DEFER);
    try { const c = one('SELECT * FROM codes WHERE code=? AND used=0 AND expires>? AND discord_id=?', a1, Date.now(), U.id); if (!c) return follow(i, '⌛ Código expirado ou inválido. Clique em Verificar no painel para gerar outro.');
      let bio; try { bio = await robloxBio(c.roblox_id); } catch (e) { return follow(i, e.code === 'bio' ? '⚠️ O Roblox não está disponibilizando a bio pela API pública agora. Clique em **Verificar** no painel de novo e use o login oficial do Roblox.' : 'Falha ao consultar o Roblox. Tente novamente.'); }
      if (!bio.includes(c.code)) return follow(i, '❌ Não encontrei o código na bio do seu Roblox. Salve a bio e tente de novo.'); return follow(i, await linkFromDiscord(c, U)); }
    catch { return follow(i, 'Falha ao verificar. Tente novamente.'); }
  }
  return res.json(ephem('Ação desconhecida.'));
}
app.post('/api/discord/interactions', (req, res) => {
  if (!sigOk(req)) return res.status(401).send('assinatura inválida'); const i = req.body; LASTI.at = Date.now(); if (i.type === 1) return res.json({ type: 1 });
  handleInter(i, res).catch(e => { console.error(e); if (!res.headersSent) res.json(ephem('Algo deu errado. Tente novamente.')); });
});

app.get('/rbx/:id', async (req, res) => {
  const id = +req.params.id; if (!(id > 0)) return res.sendStatus(404); if (limited('rbx' + req.ip, 60, 6e4)) return res.sendStatus(429);
  try { const u = (await jget(`https://thumbnails.roblox.com/v1/users/avatar-bust?userIds=${id}&size=150x150&format=Png`)).data?.[0]?.imageUrl; if (!u) return res.sendStatus(404); const r = await fetch(u); res.set('Content-Type', r.headers.get('content-type') || 'image/png'); res.set('Cache-Control', 'public, max-age=3600'); res.send(Buffer.from(await r.arrayBuffer())); } catch { res.sendStatus(502); }
});
app.post('/api/verify/lookup', wrap(async (req, res) => {
  if (limited('vl' + req.ip, 30, 36e5)) return res.status(429).json({ error: 'Muitas buscas. Aguarde um pouco.' });
  const r = await robloxByName(String(req.body.nick || '').trim()); if (!r) return res.status(404).json({ error: 'Conta Roblox não encontrada.' });
  res.json({ id: r.id, name: r.name, displayName: r.displayName || r.name, avatar: '/rbx/' + r.id });
}));
const SECTORS = { cgex: { name: 'CGEX', main: 1 }, cde: { name: 'CDE', main: 0 } };
const inSector = (u, id) => !!u && !!SECTORS[id] && (isOwner(u) || !!one('SELECT 1 FROM sector_nicks WHERE sector=? AND nick=? COLLATE NOCASE', id, u.roblox_name));
const needSector = (req, res, next) => needVerified(req, res, () => inSector(req.user, req.params.id) ? next() : res.status(403).json({ error: 'Seu nick não tem acesso a este setor.' }));
const sectorComms = id => q('SELECT id,name,group_id,is_main FROM communities WHERE active=1 AND is_main=?', SECTORS[id].main).map(c => ({ ...c, ranks: q('SELECT name,role_id,rank_number,blocked FROM ranks WHERE community_id=? ORDER BY position DESC', c.id) }));
app.get('/api/sector/:id', needSector, (req, res) => res.json({ name: SECTORS[req.params.id].name, comms: sectorComms(req.params.id).map(({ group_id, ...c }) => c) }));
app.post('/api/sector/:id/lookup', needSector, wrap(async (req, res) => {
  const t = await robloxByName(String(req.body.nick || '').trim()); if (!t) return res.status(404).json({ error: 'Conta Roblox não encontrada.' }); const comms = [];
  for (const c of sectorComms(req.params.id)) { const r = await robloxRole(t.id, c.group_id).catch(() => null); comms.push({ id: c.id, name: c.name, member: !!r, rank: r?.name || null }); }
  res.json({ id: t.id, name: t.name, displayName: t.displayName || t.name, avatar: '/rbx/' + t.id, comms });
}));
app.post('/api/sector/:id/set', needSector, wrap(async (req, res) => {
  const b = req.body, U = req.user, sid = req.params.id, err = (m, c = 400) => res.status(c).json({ error: m }), c = sectorComms(sid).find(x => x.id === +b.community_id); if (!c) return err('Comunidade fora do alcance deste setor.', 403);
  const uid = +b.roblox_id; if (!(uid > 0)) return err('Militar inválido.'); if (uid === U.roblox_id) return err('Você não pode alterar a própria patente.');
  const tgt = c.ranks.find(r => r.role_id === +b.role_id); if (!tgt) return err('Patente inexistente nesta comunidade.'); if (tgt.blocked) return err('Esta patente está bloqueada para o setor.', 403);
  const cur = await robloxRole(uid, c.group_id).catch(() => null); if (!cur) return err('O militar não faz parte do grupo.');
  const crow = c.ranks.find(r => r.role_id === cur.id); if (crow && crow.blocked) return err('O militar tem uma patente bloqueada para o setor.', 403); if (cur.id === tgt.role_id) return err('O militar já tem esta patente.');
  const t = await jget(`https://users.roblox.com/v1/users/${uid}`).catch(() => null), nick = t?.name || String(uid), reason = String(b.reason || '').trim().slice(0, 300) || `Ajuste pelo setor ${SECTORS[sid].name}`;
  const [st, msg] = await applyRank(c.group_id, uid, tgt.role_id); addReq(c, U, nick, uid, { name: cur.name }, { name: tgt.name, role_id: tgt.role_id }, reason, '', st, msg);
  log(U.roblox_name, 'setor_' + sid, `${nick}: ${cur.name} → ${tgt.name} (${st})`); notify(`🏛️ **${SECTORS[sid].name}** — ${U.roblox_name} alterou **${nick}**: ${cur.name} → ${tgt.name} (${st})`); res.json({ ok: st !== 'falhou', status: st, msg, from: cur.name, to: tgt.name });
}));
app.post('/api/sector/:id/accept', needSector, wrap(async (req, res) => {
  const b = req.body, sid = req.params.id, err = (m, c = 400) => res.status(c).json({ error: m }); if (SECTORS[sid].main) return err('O EB principal aceita sozinho pelo bot.');
  const c = sectorComms(sid).find(x => x.id === +b.community_id); if (!c) return err('Comunidade fora do alcance deste setor.', 403); const uid = +b.roblox_id; if (!(uid > 0)) return err('Militar inválido.'); if (!E.ROBLOX_API_KEY) return err('Falta a ROBLOX_API_KEY no servidor.');
  if (await robloxRole(uid, c.group_id).catch(() => null)) return err('O militar já faz parte do grupo.');
  const full = one('SELECT * FROM communities WHERE id=?', c.id), [st, msg] = await acceptJoin(c.group_id, uid); let m2 = msg; if (st === 'concluida' && full.recruit_role) { const r2 = await applyRank(c.group_id, uid, full.recruit_role); if (r2[0] === 'falhou') m2 += ' ' + r2[1]; }
  const t = await jget(`https://users.roblox.com/v1/users/${uid}`).catch(() => null), nick = t?.name || String(uid), rn = one('SELECT name FROM ranks WHERE community_id=? AND role_id=?', c.id, full.recruit_role)?.name || 'Membro';
  addReq(full, req.user, nick, uid, { name: 'Sem grupo' }, { name: rn, role_id: full.recruit_role || 0 }, `Aceite pelo setor ${SECTORS[sid].name}`, '', st, m2); log(req.user.roblox_name, 'setor_' + sid + '_aceite', `${nick} em ${c.name} (${st})`); res.json({ ok: st === 'concluida', msg: m2 });
}));

const rcache = new Map();
async function canDocs(u) {
  if (!u) return false; if (isOwner(u)) return true; if (!u.discord_id || !E.DISCORD_BOT_TOKEN) return false; const hit = rcache.get(u.id); if (hit && Date.now() - hit.t < 60000) return hit.v; let v = false;
  for (const g of q('SELECT DISTINCT guild_id FROM doc_roles').map(x => x.guild_id)) { try { const m = await dapi('GET', `/guilds/${g}/members/${u.discord_id}`), want = q('SELECT role_id FROM doc_roles WHERE guild_id=?', g).map(x => x.role_id); if ((m.roles || []).some(r => want.includes(r))) { v = true; break; } } catch {} }
  rcache.set(u.id, { v, t: Date.now() }); return v;
}
const needDocs = (req, res, next) => needVerified(req, res, async () => { try { (await canDocs(req.user)) ? next() : res.status(403).json({ error: 'Só quem tem um cargo autorizado no servidor pode criar documentos e formulários.' }); } catch { res.sendStatus(500); } });
const mkSlug = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + crypto.randomBytes(3).toString('hex');
const md = t => { let out = '', ul = false; const inl = x => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); for (const ln of String(t).split('\n')) { const li = /^\s*[-*] (.*)/.exec(ln); if (li) { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${inl(li[1])}</li>`; continue; } if (ul) { out += '</ul>'; ul = false; } if (/^## /.test(ln)) out += `<h3>${inl(ln.slice(3))}</h3>`; else if (/^# /.test(ln)) out += `<h2>${inl(ln.slice(2))}</h2>`; else if (ln.trim()) out += `<p>${inl(ln)}</p>`; } return out + (ul ? '</ul>' : ''); };
const mine = (u, row) => !!row && (row.author_id === u.id || isOwner(u));
app.get('/api/docs/can', needVerified, wrap(async (req, res) => res.json({ can: await canDocs(req.user) })));
app.get('/api/docs', needVerified, (req, res) => res.json(q('SELECT id,slug,title,vis,author,author_id,updated FROM docs ORDER BY updated DESC LIMIT 200').map(d => ({ ...d, link: `${BASE}/d/${d.slug}`, mine: mine(req.user, d) }))));
app.get('/api/docs/:id', needVerified, (req, res) => { const d = one('SELECT * FROM docs WHERE id=?', +req.params.id); d ? res.json(d) : res.sendStatus(404); });
const docBody = b => ({ title: String(b.title || '').trim().slice(0, 120), body: String(b.body || '').slice(0, 20000), vis: b.vis === 'membros' ? 'membros' : 'publico' });
app.post('/api/docs', needDocs, (req, res) => { const d = docBody(req.body); if (!d.title || !d.body.trim()) return res.status(400).json({ error: 'Informe o título e o texto.' }); const slug = mkSlug(d.title), now = Date.now(); run('INSERT INTO docs(slug,title,body,vis,author_id,author,created,updated) VALUES(?,?,?,?,?,?,?,?)', slug, d.title, d.body, d.vis, req.user.id, req.user.roblox_name, now, now); log(req.user.roblox_name, 'documento_criado', d.title); res.json({ slug, link: `${BASE}/d/${slug}` }); });
app.put('/api/docs/:id', needDocs, (req, res) => { const r = one('SELECT * FROM docs WHERE id=?', +req.params.id); if (!mine(req.user, r)) return res.status(r ? 403 : 404).json({ error: 'Só o autor edita este documento.' }); const d = docBody(req.body); if (!d.title || !d.body.trim()) return res.status(400).json({ error: 'Informe o título e o texto.' }); run('UPDATE docs SET title=?,body=?,vis=?,updated=? WHERE id=?', d.title, d.body, d.vis, Date.now(), r.id); log(req.user.roblox_name, 'documento_editado', d.title); res.json({ ok: 1 }); });
app.delete('/api/docs/:id', needDocs, (req, res) => { const r = one('SELECT * FROM docs WHERE id=?', +req.params.id); if (!mine(req.user, r)) return res.status(r ? 403 : 404).json({ error: 'Só o autor exclui este documento.' }); run('DELETE FROM docs WHERE id=?', r.id); log(req.user.roblox_name, 'documento_excluido', r.title); res.json({ ok: 1 }); });
const cleanFields = f => { if (!Array.isArray(f) || !f.length || f.length > 30) return null; const o = []; for (const x of f) { const label = String(x.label || '').trim().slice(0, 100), type = ['text', 'long', 'choice'].includes(x.type) ? x.type : 'text', options = type === 'choice' ? (Array.isArray(x.options) ? x.options : []).map(y => String(y).trim().slice(0, 60)).filter(Boolean).slice(0, 20) : []; if (!label || (type === 'choice' && options.length < 2)) return null; o.push({ label, type, options, required: !!x.required }); } return o; };
app.get('/api/forms', needVerified, (req, res) => res.json(q('SELECT id,slug,title,descr,open,author,author_id,(SELECT COUNT(*) FROM form_resp WHERE form_id=forms.id) n FROM forms ORDER BY id DESC LIMIT 200').map(f => ({ ...f, link: `${BASE}/f/${f.slug}`, mine: mine(req.user, f), answered: !!one('SELECT 1 FROM form_resp WHERE form_id=? AND user_id=?', f.id, req.user.id) }))));
app.get('/api/forms/:id', needDocs, (req, res) => { const f = one('SELECT * FROM forms WHERE id=?', +req.params.id); f ? res.json({ ...f, fields: JSON.parse(f.fields) }) : res.sendStatus(404); });
app.post('/api/forms', needDocs, (req, res) => { const b = req.body, title = String(b.title || '').trim().slice(0, 120), f = cleanFields(b.fields); if (!title || !f) return res.status(400).json({ error: 'Informe o título e os campos (perguntas de múltipla escolha precisam de 2 opções ou mais).' }); const slug = mkSlug(title); run('INSERT INTO forms(slug,title,descr,fields,open,author_id,author,created) VALUES(?,?,?,?,?,?,?,?)', slug, title, String(b.descr || '').slice(0, 1000), JSON.stringify(f), b.open === false ? 0 : 1, req.user.id, req.user.roblox_name, Date.now()); log(req.user.roblox_name, 'formulario_criado', title); res.json({ slug, link: `${BASE}/f/${slug}` }); });
app.put('/api/forms/:id', needDocs, (req, res) => { const r = one('SELECT * FROM forms WHERE id=?', +req.params.id); if (!mine(req.user, r)) return res.status(r ? 403 : 404).json({ error: 'Só o autor edita este formulário.' }); const b = req.body, title = String(b.title || '').trim().slice(0, 120), f = cleanFields(b.fields); if (!title || !f) return res.status(400).json({ error: 'Título ou campos inválidos.' }); if (one('SELECT 1 FROM form_resp WHERE form_id=?', r.id) && JSON.stringify(f) !== r.fields) return res.status(409).json({ error: 'Este formulário já tem respostas: não dá para mudar os campos. Crie um novo ou feche este.' }); run('UPDATE forms SET title=?,descr=?,fields=?,open=? WHERE id=?', title, String(b.descr || '').slice(0, 1000), JSON.stringify(f), b.open === false ? 0 : 1, r.id); res.json({ ok: 1 }); });
app.delete('/api/forms/:id', needDocs, (req, res) => { const r = one('SELECT * FROM forms WHERE id=?', +req.params.id); if (!mine(req.user, r)) return res.status(r ? 403 : 404).json({ error: 'Só o autor exclui este formulário.' }); run('DELETE FROM form_resp WHERE form_id=?', r.id); run('DELETE FROM forms WHERE id=?', r.id); log(req.user.roblox_name, 'formulario_excluido', r.title); res.json({ ok: 1 }); });
app.get('/api/forms/:id/responses', needDocs, (req, res) => { const f = one('SELECT * FROM forms WHERE id=?', +req.params.id); if (!mine(req.user, f)) return res.status(f ? 403 : 404).json({ error: 'Só o autor vê as respostas.' }); res.json({ fields: JSON.parse(f.fields), rows: q('SELECT nick,answers,at FROM form_resp WHERE form_id=? ORDER BY id DESC LIMIT 500', f.id).map(r => ({ ...r, answers: JSON.parse(r.answers) })) }); });
const loginMsg = t => page(t, '<p>Entre no site com o seu Roblox para continuar.</p><p><a style="color:#ffd23f" href="/">Ir para o site</a></p>');
app.get('/d/:slug', (req, res) => { const d = one('SELECT * FROM docs WHERE slug=?', req.params.slug); if (!d) return res.status(404).send(page('Documento não encontrado', '<p>Este link não existe ou foi removido.</p>')); if (d.vis === 'membros' && !(req.user && req.user.verified)) return res.status(401).send(loginMsg('Documento restrito aos membros')); res.send(page(esc(d.title), `<div style="line-height:1.7">${md(d.body)}</div><p style="color:#b9a8f0"><small>Publicado por ${esc(d.author)} · ${esc(new Date(d.updated).toLocaleDateString('pt-BR'))}</small></p>`)); });
app.get('/f/:slug', (req, res) => {
  const f = one('SELECT * FROM forms WHERE slug=?', req.params.slug); if (!f) return res.status(404).send(page('Formulário não encontrado', '<p>Este link não existe ou foi removido.</p>')); if (!(req.user && req.user.verified)) return res.status(401).send(loginMsg(f.title));
  if (!f.open) return res.send(page(esc(f.title), '<p>Este formulário está fechado.</p>')); if (one('SELECT 1 FROM form_resp WHERE form_id=? AND user_id=?', f.id, req.user.id)) return res.send(page(esc(f.title), '<p>Você já respondeu este formulário. Obrigado!</p>'));
  const fl = JSON.parse(f.fields), inp = (x, i) => `<label style="display:block;margin:14px 0 4px"><b>${esc(x.label)}${x.required ? ' *' : ''}</b></label>` + (x.type === 'long' ? `<textarea id="q${i}" rows="4" style="width:100%"></textarea>` : x.type === 'choice' ? `<select id="q${i}" style="width:100%"><option value="">Escolha…</option>${x.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>` : `<input id="q${i}" style="width:100%">`);
  res.send(page(esc(f.title), `<p>${esc(f.descr || '')}</p>${fl.map(inp).join('')}<p><button id="b" style="padding:12px 22px;border:0;border-radius:12px;background:#ffd23f;font-weight:700;cursor:pointer">Enviar respostas</button> <span id="m"></span></p><script>b.onclick=async()=>{const a=[...document.querySelectorAll('[id^=q]')].map(e=>e.value);const r=await fetch('/f/${esc(f.slug)}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({answers:a})}),j=await r.json();m.textContent=r.ok?'Respostas enviadas. Obrigado!':j.error;if(r.ok)b.disabled=true}</script>`));
});
app.post('/f/:slug', (req, res) => {
  const f = one('SELECT * FROM forms WHERE slug=?', req.params.slug), err = (m, c = 400) => res.status(c).json({ error: m }); if (!f) return err('Formulário não encontrado.', 404); if (!(req.user && req.user.verified)) return err('Entre no site com o seu Roblox para responder.', 401); if (!f.open) return err('Este formulário está fechado.', 403);
  if (limited('fr' + req.user.id, 10, 36e5)) return err('Muitas tentativas.', 429); const fl = JSON.parse(f.fields), a = Array.isArray(req.body.answers) ? req.body.answers : [], out = [];
  for (let i = 0; i < fl.length; i++) { const v = String(a[i] == null ? '' : a[i]).trim().slice(0, 2000); if (fl[i].required && !v) return err(`Responda: ${fl[i].label}`); if (v && fl[i].type === 'choice' && !fl[i].options.includes(v)) return err(`Opção inválida em: ${fl[i].label}`); out.push(v); }
  try { run('INSERT INTO form_resp(form_id,user_id,nick,answers,at) VALUES(?,?,?,?,?)', f.id, req.user.id, req.user.roblox_name, JSON.stringify(out), Date.now()); } catch { return err('Você já respondeu este formulário.', 409); } log(req.user.roblox_name, 'formulario_respondido', f.title); res.json({ ok: 1 });
});

const RB_OAUTH = () => !!(E.ROBLOX_CLIENT_ID && E.ROBLOX_CLIENT_SECRET), RB_REDIRECT = BASE + '/auth/roblox/callback', b64u = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function webLogin(rid, rname) {
  const adm = adminNick(rname) ? 1 : 0, manual = getS('verif_mode') === 'manual' && !adm; let u = one('SELECT * FROM users WHERE roblox_id=?', rid);
  if (!u) { run('INSERT INTO users(roblox_id,roblox_name,verified,is_admin,verif_status) VALUES(?,?,?,?,?)', rid, rname, manual ? 0 : 1, adm, manual ? 'pendente' : 'aprovada'); u = one('SELECT * FROM users WHERE roblox_id=?', rid); vlog(u, manual ? 'pendente' : 'aprovada', 'login oficial do Roblox', 'sistema'); }
  else { const v = u.verified || !manual; run('UPDATE users SET roblox_name=?,verified=?,is_admin=MAX(is_admin,?),verif_status=? WHERE id=?', rname, v ? 1 : 0, adm, v ? 'aprovada' : 'pendente', u.id); if (!u.verified) vlog(u, v ? 'aprovada' : 'pendente', 'login oficial do Roblox', 'sistema'); u = one('SELECT * FROM users WHERE roblox_id=?', rid); }
  return u;
}
app.get('/api/auth/config', (req, res) => res.json({ robloxOauth: RB_OAUTH() }));
app.get('/auth/roblox/start', (req, res) => {
  if (!RB_OAUTH()) return res.status(503).send(page('Login do Roblox indisponível', '<p>O administrador ainda não configurou o login oficial do Roblox (ROBLOX_CLIENT_ID e ROBLOX_CLIENT_SECRET).</p>'));
  if (limited('rs' + req.ip, 20, 36e5)) return res.status(429).send(page('Muitas tentativas', '<p>Aguarde um pouco e tente de novo.</p>'));
  const verifier = b64u(crypto.randomBytes(32)); let st = String(req.query.d || ''); const row = st && one('SELECT * FROM oauth_states WHERE state=? AND exp>?', st, Date.now());
  if (row) run('UPDATE oauth_states SET verifier=?,exp=? WHERE state=?', verifier, Date.now() + 10 * 6e4, st);
  else { if (st) return res.status(400).send(page('Link expirado', '<p>Volte ao Discord e clique em Verificar de novo.</p>')); st = crypto.randomBytes(24).toString('hex'); run('INSERT INTO oauth_states(state,verifier,exp) VALUES(?,?,?)', st, verifier, Date.now() + 10 * 6e4); }
  res.redirect('https://apis.roblox.com/oauth/v1/authorize?' + new URLSearchParams({ client_id: E.ROBLOX_CLIENT_ID, redirect_uri: RB_REDIRECT, scope: 'openid profile', response_type: 'code', state: st, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' }));
});
app.get('/auth/roblox/callback', async (req, res) => {
  const fail = (t, m) => res.status(400).send(page(t, `<p>${esc(m)}</p>`));
  try {
    if (req.query.error) return fail('Login cancelado', String(req.query.error_description || req.query.error));
    const row = one('SELECT * FROM oauth_states WHERE state=? AND exp>?', String(req.query.state || ''), Date.now()); if (!row || !row.verifier || !req.query.code) return fail('Link expirado', 'Volte ao site (ou ao Discord) e tente entrar de novo.');
    run('DELETE FROM oauth_states WHERE state=?', row.state);
    const r = await fetch('https://apis.roblox.com/oauth/v1/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code), client_id: E.ROBLOX_CLIENT_ID, client_secret: E.ROBLOX_CLIENT_SECRET, redirect_uri: RB_REDIRECT, code_verifier: row.verifier }) }), tk = await r.json();
    if (!r.ok || !tk.access_token) return fail('O Roblox recusou o login', String(tk.error_description || tk.error || r.status));
    const ui = await jget('https://apis.roblox.com/oauth/v1/userinfo', { headers: { Authorization: 'Bearer ' + tk.access_token } }), rid = +ui.sub, rname = String(ui.preferred_username || ui.nickname || ui.name || '');
    if (!(rid > 0) || !rname) return fail('Resposta inesperada do Roblox', 'Não foi possível identificar a conta.');
    if (row.discord_id) { const msg = await linkFromDiscord({ roblox_id: rid, roblox_name: rname, code: 'oauth:' + row.state }, { id: row.discord_id, username: row.discord_name }); if (row.app_id && row.itoken) follow({ application_id: row.app_id, token: row.itoken }, msg); return res.send(page('Conta verificada', `<p>${esc(msg.replace(/[*`]/g, ''))}</p><p>Pode voltar ao Discord.</p>`)); }
    const u = webLogin(rid, rname); if (u.blocked) return fail('Conta bloqueada', 'Esta conta está bloqueada.'); setSess(res, u.id, req.headers['user-agent']); log(rname, 'login', 'login oficial do Roblox'); res.redirect('/');
  } catch (e) { fail('Erro ao entrar com o Roblox', String(e.message).slice(0, 120)); }
});

const monthsBack = n => { const o = [], d = new Date(); for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); o.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`); } return o; };
app.get('/api/performance', needVerified, (req, res) => {
  const U = req.user, scope = ['me', 'div', 'all'].includes(req.query.scope) ? req.query.scope : 'me', priv = !!U.is_admin || isOwner(U) || Object.keys(SECTORS).some(k => inSector(U, k));
  if (scope !== 'me' && !priv) return res.status(403).json({ error: 'Sem permissão para ver o desempenho de outras pessoas ou divisões.' });
  const dOk = x => /^\d{4}-\d{2}-\d{2}$/.test(String(x || '')), from = dOk(req.query.from) ? req.query.from : new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), to = dOk(req.query.to) ? req.query.to : new Date().toISOString().slice(0, 10), me = scope === 'me', cid = +req.query.community_id || 0;
  const rq = `FROM requests WHERE status IN ('concluida','registrada') AND requester_nick NOT LIKE 'Código %' AND date(created_at) BETWEEN ? AND ?${me ? ' AND requester_id=?' : ''}${cid ? ' AND community_id=?' : ''}`, ra = [from, to, ...(me ? [U.id] : []), ...(cid ? [cid] : [])];
  const tk = `FROM tickets WHERE date(created/1000,'unixepoch') BETWEEN ? AND ? AND ${me ? 'assignee=?' : 'assignee IS NOT NULL'}`, ta = [from, to, ...(me ? [U.id] : [])];
  const n = (sql, ...a) => one(sql, ...a).n, who = me ? [U.roblox_name] : [];
  const totals = { promocoes: n(`SELECT COUNT(*) n ${rq} AND old_rank<>'Sem grupo'`, ...ra), aceites: n(`SELECT COUNT(*) n ${rq} AND old_rank='Sem grupo'`, ...ra), atendimentos: n(`SELECT COUNT(*) n ${tk}`, ...ta), encerrados: n(`SELECT COUNT(*) n ${tk} AND status='fechado'`, ...ta),
    respostas: n(`SELECT COUNT(*) n FROM ticket_msgs WHERE staff=1 AND date(at/1000,'unixepoch') BETWEEN ? AND ?${me ? ' AND author_id=?' : ''}`, from, to, ...(me ? [U.id] : [])), verificacoes: n(`SELECT COUNT(*) n FROM verif_log WHERE status IN ('aprovada','recusada') AND by_nick<>'sistema' AND date(at) BETWEEN ? AND ?${me ? ' AND by_nick=?' : ''}`, from, to, ...who),
    setor: n(`SELECT COUNT(*) n FROM audit WHERE action LIKE 'setor_%' AND date(at) BETWEEN ? AND ?${me ? ' AND actor=?' : ''}`, from, to, ...who), avalMedia: one(`SELECT AVG(rating) m ${tk} AND rating IS NOT NULL`, ...ta).m, avalN: n(`SELECT COUNT(*) n ${tk} AND rating IS NOT NULL`, ...ta) };
  const ms = monthsBack(6), p6 = Object.fromEntries(q(`SELECT strftime('%Y-%m',created_at) m,COUNT(*) c FROM requests WHERE status IN ('concluida','registrada') AND requester_nick NOT LIKE 'Código %' AND old_rank<>'Sem grupo'${me ? ' AND requester_id=?' : ''} GROUP BY m`, ...(me ? [U.id] : [])).map(x => [x.m, x.c])), t6 = Object.fromEntries(q(`SELECT strftime('%Y-%m',created/1000,'unixepoch') m,COUNT(*) c FROM tickets WHERE ${me ? 'assignee=?' : 'assignee IS NOT NULL'} GROUP BY m`, ...(me ? [U.id] : [])).map(x => [x.m, x.c]));
  res.json({ scope, from, to, totals, evolucao: ms.map(m => ({ m, promocoes: p6[m] || 0, atendimentos: t6[m] || 0 })),
    divisoes: me ? [] : q(`SELECT community_name name,SUM(old_rank<>'Sem grupo') promocoes,SUM(old_rank='Sem grupo') aceites ${rq.replace(/ AND community_id=\?/, '')} GROUP BY community_id ORDER BY promocoes DESC`, ...ra.filter((_, i) => i < 2)),
    ranking: me ? [] : q(`SELECT requester_nick nick,COUNT(*) n ${rq} AND old_rank<>'Sem grupo' AND requester_id>0 GROUP BY requester_id ORDER BY n DESC LIMIT 10`, ...ra),
    avaliacoes: q(`SELECT protocol,rating,rating_note note,created ${tk.replace(/date\(created.*?AND /, '')} AND rating IS NOT NULL ORDER BY id DESC LIMIT 10`, ...(me ? [U.id] : [])),
    naoRegistrado: ['Participação em eventos', 'Frequência', 'Metas administrativas'] });
});
// ================= LOJA / MERCADO PAGO =================
const STORE_CATS = ['Exército Brasileiro', 'Divisões', 'Combos', 'Discord', 'Visual', 'Presentes', 'Planos', 'Produtos especiais'], PAID = ['pagamento_aprovado', 'processando', 'aguardando_autorizacao', 'entregue', 'reembolso_solicitado'];
const brl = c => (c / 100).toFixed(2).replace('.', ','), needOwner = (req, res, next) => needVerified(req, res, () => isOwner(req.user) ? next() : res.status(403).json({ error: 'Apenas o dono do site.' })), needLoja = needPerm('loja');
const sset = (k, d) => { const v = getS('st_' + k); return v == null ? d : v; };
const mpOn = () => !!E.MP_ACCESS_TOKEN;
async function mp(method, p, body, idem) {
  if (!mpOn()) throw new Error('MP_ACCESS_TOKEN ausente');
  const r = await fetch('https://api.mercadopago.com' + p, { method, headers: { Authorization: 'Bearer ' + E.MP_ACCESS_TOKEN, 'content-type': 'application/json', ...(idem ? { 'X-Idempotency-Key': idem } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${j.message || j.error || ''}`.slice(0, 160)); return j;
}
const plog2 = (oid, mid, ev, st, amt, d) => run('INSERT INTO pay_log(order_id,mp_id,event,status,amount,detail,at) VALUES(?,?,?,?,?,?,?)', oid, String(mid || ''), ev, st, amt || 0, String(d || '').slice(0, 300), Date.now());
const financeIds = () => [...new Set([...q("SELECT user_id FROM perms WHERE module='financeiro'").map(x => x.user_id), ...(OWNER ? q('SELECT id FROM users WHERE roblox_id=?', +OWNER).map(x => x.id) : [])])];
const notifyFinance = t => financeIds().forEach(id => notifyUser(id, t));
const pView = p => { const now = Date.now(), left = p.stock < 0 ? null : p.stock, live = p.active && (!p.starts || p.starts <= now) && (!p.ends || p.ends > now); return { id: p.id, name: p.name, descr: p.descr, category: p.category, img: p.img, price: p.price, old_price: p.old_price, promo: p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0, stock_left: left, max_user: p.max_user, featured: !!p.featured, sold: p.sold, available: live && (left === null || left > 0), ends: p.ends }; };
function priceFor(U, p, qty, couponCode, saleCode) {
  const bad = e => ({ ok: false, err: e }), now = Date.now(); qty = +qty;
  if (!p || !p.active || (p.starts && p.starts > now) || (p.ends && p.ends <= now)) return bad('Produto indisponível.'); if (!(qty >= 1 && qty <= 10)) return bad('Quantidade inválida (1 a 10).');
  if (p.stock >= 0 && p.stock < qty) return bad('Estoque insuficiente.');
  if (p.max_user > 0 && one("SELECT COALESCE(SUM(qty),0) n FROM orders WHERE user_id=? AND product_id=? AND status NOT IN ('cancelado','reembolsado')", U.id, p.id).n + qty > p.max_user) return bad(`Limite de ${p.max_user} compra(s) por pessoa neste produto.`);
  let sc = null, cp = null, dc = 0, dsc = 0; const gross = p.price * qty;
  if (saleCode) { sc = one('SELECT c.*,s.status sst,s.nick snick FROM sale_codes c JOIN sellers s ON s.id=c.seller_id WHERE c.code=?', String(saleCode).trim()); if (!sc || !sc.active || sc.sst !== 'ativo' || (sc.expires && sc.expires < now) || sc.uses >= sc.max_uses || (sc.product_id && sc.product_id !== p.id)) return bad('Código de vendedor inválido, expirado ou esgotado.'); dsc = Math.floor(gross * sc.pct / 100); }
  if (couponCode) { cp = one('SELECT * FROM coupons WHERE code=?', String(couponCode).trim()); if (!cp || !cp.active || (cp.expires && cp.expires < now) || (cp.max_uses && cp.uses >= cp.max_uses) || (cp.product_id && cp.product_id !== p.id)) return bad('Cupom inválido, expirado ou esgotado.'); if (cp.first_only && one(`SELECT COUNT(*) n FROM orders WHERE user_id=? AND status IN (${PAID.map(() => '?').join(',')})`, U.id, ...PAID).n > 0) return bad('Este cupom vale só para a primeira compra.'); dc = cp.pct ? Math.floor(gross * cp.pct / 100) : Math.min(cp.fixed, gross); }
  const discount = Math.max(dc, dsc), total = gross - discount; if (total < 100) return bad('Valor mínimo da compra: R$ 1,00.');
  return { ok: true, unit: p.price, gross, discount, total, cp: discount === dc && cp ? cp : (dc ? cp : null), sc: dsc >= dc ? sc : null, applied: dsc >= dc && sc ? 'vendedor' : (dc ? 'cupom' : null) };
}
const oView = o => ({ ref: o.ref, product_id: o.product_id, pname: o.pname, qty: o.qty, total: o.total, discount: o.discount, status: o.status, pix_code: o.status === 'aguardando_pagamento' ? o.pix_code : null, pix_b64: o.status === 'aguardando_pagamento' ? o.pix_b64 : null, pix_expires: o.pix_expires, created: o.created, paid_at: o.paid_at, delivered_at: o.delivered_at, note: o.note, seller: o.seller_id ? one('SELECT nick FROM sellers WHERE id=?', o.seller_id)?.nick : null, warranty_until: o.paid_at ? o.paid_at + 7 * 864e5 : null, warranty: one('SELECT status FROM warranty WHERE order_id=? ORDER BY id DESC', o.id)?.status || null });
function releaseOrder(o) { const p = one('SELECT stock FROM products WHERE id=?', o.product_id); if (p && p.stock >= 0) run('UPDATE products SET stock=stock+? WHERE id=?', o.qty, o.product_id); if (o.coupon) run('UPDATE coupons SET uses=MAX(uses-1,0) WHERE code=?', o.coupon); if (o.sale_code_id) run('UPDATE sale_codes SET uses=MAX(uses-1,0) WHERE id=?', o.sale_code_id); }
function cancelOrder(o, st, why) { const ch = run("UPDATE orders SET status=?,note=? WHERE id=? AND status='aguardando_pagamento'", st || 'cancelado', why || '', o.id).changes; if (ch === 1) { releaseOrder(o); return true; } return false; }
async function itemDeliver(o, U, it, by) {
  const key = it.type === 'rank' ? `${it.community_id}:${it.role_id}` : `${it.guild}:${it.role}`; if (one('SELECT 1 FROM deliveries WHERE order_id=? AND kind=? AND target=? AND ok=1', o.id, it.type, key)) return { ok: true };
  const rec = (ok, d) => run('INSERT INTO deliveries(order_id,kind,target,ok,detail,by_nick,at) VALUES(?,?,?,?,?,?,?)', o.id, it.type, key, ok ? 1 : 0, d, by || 'sistema', Date.now());
  if (it.type === 'discord_role') {
    const a = one('SELECT * FROM role_auth WHERE guild_id=? AND role_id=? AND authorized=1', String(it.guild), String(it.role)); if (!a) return { wait: 'Cargo do Discord ainda não autorizado pelo dono.' }; if (!U.discord_id) return { fail: 'Vincule o seu Discord no site para receber o cargo.' };
    try { await dapi('PUT', `/guilds/${it.guild}/members/${U.discord_id}/roles/${it.role}`); rec(true, 'cargo entregue'); return { ok: true }; } catch (e) { rec(false, e.message.slice(0, 120)); return { fail: 'Não foi possível entregar o cargo agora: ' + e.message.slice(0, 80) }; }
  }
  if (it.type === 'rank') {
    const a = one('SELECT * FROM rank_auth WHERE community_id=? AND role_id=? AND authorized=1', +it.community_id, +it.role_id); if (!a) return { wait: 'Patente ainda não autorizada pelo dono para venda.' }; if (a.needs_approval && !o.authorized_by) return { wait: 'Aguardando aprovação do responsável pela patente.' };
    const c = one('SELECT * FROM communities WHERE id=? AND active=1', +it.community_id), tr = c && one('SELECT * FROM ranks WHERE community_id=? AND role_id=?', c.id, +it.role_id); if (!tr) return { fail: 'Patente ou comunidade inexistente.' };
    const cur = await robloxRole(U.roblox_id, c.group_id).catch(() => null); if (!cur) return { fail: 'Entre no grupo do Roblox para receber a patente.' };
    const cr = one('SELECT rank_number FROM ranks WHERE community_id=? AND role_id=?', c.id, cur.id); if (cr && cr.rank_number >= tr.rank_number) return { wait: 'O comprador já tem patente igual ou superior: a equipe precisa analisar.' };
    const [st, msg] = await applyRank(c.group_id, U.roblox_id, tr.role_id); rec(st === 'concluida', msg); addReq(c, U, U.roblox_name, U.roblox_id, { name: cur.name }, { name: tr.name, role_id: tr.role_id }, `Compra ${o.ref}`, '', st, msg, 'Loja'); return st === 'concluida' ? { ok: true } : { fail: msg };
  }
  return { fail: 'Tipo de entrega desconhecido.' };
}
async function deliverOrder(o, by) {
  const p = one('SELECT * FROM products WHERE id=?', o.product_id), U = one('SELECT * FROM users WHERE id=?', o.user_id); let items = []; try { items = JSON.parse(p.delivery || '[]'); } catch {}
  run("UPDATE orders SET status='processando' WHERE id=? AND status IN ('pagamento_aprovado','aguardando_autorizacao','processando')", o.id); let wait = null, fail = null;
  if (!items.length) wait = null, fail = 'Entrega manual: a equipe vai entregar este produto.';
  for (const it of items) { const r = await itemDeliver(o, U, it, by); if (r.wait) wait = wait || r.wait; if (r.fail) fail = fail || r.fail; }
  if (wait) run("UPDATE orders SET status='aguardando_autorizacao',note=? WHERE id=?", wait, o.id); else if (fail) run("UPDATE orders SET status='processando',note=? WHERE id=?", fail, o.id);
  else { run("UPDATE orders SET status='entregue',delivered_at=?,note='Entregue' WHERE id=?", Date.now(), o.id); notifyUser(o.user_id, `Seu pedido ${o.ref} (${o.pname}) foi entregue.`); }
  if (wait) { notifyUser(o.user_id, `Pedido ${o.ref}: ${wait}`); notifyFinance(`Pedido ${o.ref} aguarda autorização: ${wait}`); } if (fail) notifyFinance(`Pedido ${o.ref} precisa de atenção: ${fail}`);
  log(by || 'Loja', 'entrega_pedido', `${o.ref}: ${wait ? 'aguardando' : fail ? 'pendente' : 'entregue'}`); return one('SELECT * FROM orders WHERE id=?', o.id);
}
async function applyPayment(o, pay, src) {
  const amount = Math.round(Number(pay.transaction_amount) * 100); plog2(o.id, pay.id, src, pay.status, amount, pay.status_detail);
  if (String(pay.external_reference) !== o.ref || (o.mp_id && String(pay.id) !== String(o.mp_id))) { plog2(o.id, pay.id, 'divergencia', 'referencia_ou_id', amount, ''); return one('SELECT * FROM orders WHERE id=?', o.id); }
  if (pay.status === 'approved') {
    if (amount !== o.total || (pay.currency_id && pay.currency_id !== 'BRL')) { plog2(o.id, pay.id, 'divergencia', 'valor', amount, `esperado ${o.total}`); run("UPDATE orders SET note='Pagamento com valor divergente: não entregue. A equipe vai analisar.' WHERE id=?", o.id); notifyFinance(`ATENÇÃO: pagamento do pedido ${o.ref} com valor divergente (${brl(amount)} ≠ ${brl(o.total)}).`); return one('SELECT * FROM orders WHERE id=?', o.id); }
    if (run("UPDATE orders SET status='pagamento_aprovado',paid_at=?,mp_id=? WHERE id=? AND status='aguardando_pagamento'", Date.now(), String(pay.id), o.id).changes === 1) {
      const fo = one('SELECT * FROM orders WHERE id=?', o.id); run('UPDATE products SET sold=sold+? WHERE id=?', o.qty, o.product_id); notifyUser(o.user_id, `Pagamento aprovado: pedido ${o.ref} (${o.pname}).`);
      notifyFinance(`Venda aprovada: ${o.pname} · R$ ${brl(o.total)} · pedido ${o.ref}`); if (o.seller_id) { const s = one('SELECT roblox_id FROM sellers WHERE id=?', o.seller_id), su = s && one('SELECT id FROM users WHERE roblox_id=?', s.roblox_id); if (su) notifyUser(su.id, `Venda aprovada com o seu código: ${o.pname} (${o.ref}).`); }
      log('Mercado Pago', 'pagamento_aprovado', o.ref); return deliverOrder(fo);
    }
  } else if (['rejected', 'cancelled'].includes(pay.status)) { if (cancelOrder(o, 'cancelado', 'Pagamento ' + (pay.status === 'rejected' ? 'recusado' : 'expirou ou foi cancelado'))) notifyUser(o.user_id, `Pedido ${o.ref}: pagamento ${pay.status === 'rejected' ? 'recusado' : 'não concluído'}.`); }
  else if (['refunded', 'charged_back'].includes(pay.status)) { run("UPDATE orders SET status='reembolsado',note=? WHERE id=? AND status<>'reembolsado'", 'Reembolsado pelo Mercado Pago', o.id); notifyFinance(`Pedido ${o.ref} reembolsado/estornado pelo Mercado Pago.`); }
  return one('SELECT * FROM orders WHERE id=?', o.id);
}
async function syncOrder(o, src) { if (o.status !== 'aguardando_pagamento') return o; if (o.pix_expires && o.pix_expires < Date.now() && !o.mp_id) { cancelOrder(o, 'cancelado', 'Pagamento não gerado'); return one('SELECT * FROM orders WHERE id=?', o.id); } if (!o.mp_id) return o; return applyPayment(o, await mp('GET', `/v1/payments/${o.mp_id}`), src || 'consulta'); }
const mkRef = () => 'EB-PED-' + crypto.randomBytes(4).toString('hex').toUpperCase();
app.get('/api/store/info', needVerified, (req, res) => res.json({ cats: STORE_CATS, mp: mpOn(), maintenance: sset('maint', '0') === '1', sellerSelf: !!one('SELECT 1 FROM sellers WHERE roblox_id=? AND status=?', req.user.roblox_id, 'ativo'), sellerArea: !!(one('SELECT 1 FROM sellers WHERE roblox_id=? AND status=?', req.user.roblox_id, 'ativo') || isOwner(req.user) || hasPerm(req.user, 'loja')), manage: hasPerm(req.user, 'loja'), owner: isOwner(req.user) }));
app.get('/api/store/products', needVerified, (req, res) => {
  const f = req.query, w = ['active=1'], a = []; if (f.cat && STORE_CATS.includes(f.cat)) { w.push('category=?'); a.push(f.cat); } if (f.q) { w.push('(name LIKE ? OR descr LIKE ? OR category LIKE ?)'); a.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); } if (f.feat === '1') w.push('featured=1');
  res.json(q(`SELECT * FROM products WHERE ${w.join(' AND ')} ORDER BY ${f.sort === 'sold' ? 'sold DESC' : f.sort === 'price' ? 'price ASC' : 'featured DESC,id DESC'} LIMIT 200`, ...a).map(pView));
});
app.get('/api/store/products/:id', needVerified, (req, res) => { const p = one('SELECT * FROM products WHERE id=?', +req.params.id); if (!p || !p.active) return res.sendStatus(404); res.json({ ...pView(p), bought: one("SELECT COALESCE(SUM(qty),0) n FROM orders WHERE user_id=? AND product_id=? AND status NOT IN ('cancelado','reembolsado')", req.user.id, p.id).n }); });
app.post('/api/store/code', needVerified, (req, res) => { if (limited('sc' + req.user.id, 20, 36e5)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde.' }); const c = one('SELECT c.*,s.nick,s.status sst FROM sale_codes c JOIN sellers s ON s.id=c.seller_id WHERE c.code=?', String(req.body.code || '').trim()); if (!c || !c.active || c.sst !== 'ativo' || (c.expires && c.expires < Date.now()) || c.uses >= c.max_uses) return res.status(400).json({ error: 'Código de vendedor inválido, expirado ou esgotado.' }); const pr = c.product_id && one('SELECT * FROM products WHERE id=?', c.product_id); res.json({ seller: c.nick, pct: c.pct, product: pr ? pView(pr) : null }); });
app.post('/api/store/quote', needVerified, (req, res) => { const p = one('SELECT * FROM products WHERE id=?', +req.body.product_id), r = priceFor(req.user, p, req.body.qty || 1, req.body.coupon, req.body.code); if (!r.ok) return res.status(400).json({ error: r.err }); res.json({ unit: r.unit, gross: r.gross, discount: r.discount, total: r.total, applied: r.applied }); });
app.post('/api/store/orders', needVerified, wrap(async (req, res) => {
  const U = req.user, b = req.body, err = (m, c = 400) => res.status(c).json({ error: m });
  if (sset('maint', '0') === '1') return err('A loja está em manutenção. Volte em instantes.', 503); if (!mpOn()) return err('Pagamentos ainda não configurados (falta MP_ACCESS_TOKEN no servidor).', 503); if (limited('ord' + U.id, 8, 36e5)) return err('Muitos pedidos em pouco tempo. Aguarde.', 429);
  const email = String(b.email || '').trim().toLowerCase(); if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) return err('Informe um e-mail válido para o comprovante.');
  const p = one('SELECT * FROM products WHERE id=?', +b.product_id), qty = +b.qty || 1, dup = p && one("SELECT * FROM orders WHERE user_id=? AND product_id=? AND qty=? AND status='aguardando_pagamento' AND pix_expires>? AND mp_id IS NOT NULL", U.id, p.id, qty, Date.now()); if (dup) return res.json(oView(dup));
  const r = priceFor(U, p, qty, b.coupon, b.code); if (!r.ok) return err(r.err); const ref = mkRef(), now = Date.now(), minutes = +sset('pix_min', 30);
  if (p.stock >= 0 && run('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?', qty, p.id, qty).changes !== 1) return err('Estoque insuficiente.');
  const cp = r.applied === 'cupom' ? r.cp : null, sc = r.applied === 'vendedor' ? r.sc : null; if (cp) run('UPDATE coupons SET uses=uses+1 WHERE id=?', cp.id); if (sc) run('UPDATE sale_codes SET uses=uses+1 WHERE id=?', sc.id);
  const ins = run("INSERT INTO orders(ref,user_id,product_id,pname,qty,unit,discount,total,coupon,sale_code_id,seller_id,email,status,pix_expires,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'aguardando_pagamento',?,?)", ref, U.id, p.id, p.name, qty, r.unit, r.discount, r.total, cp ? cp.code : null, sc ? sc.id : 0, sc ? sc.seller_id : 0, email, now + minutes * 6e4, now), o = one('SELECT * FROM orders WHERE id=?', Number(ins.lastInsertRowid));
  try {
    const pay = await mp('POST', '/v1/payments', { transaction_amount: r.total / 100, description: `${p.name} (${ref})`.slice(0, 200), payment_method_id: 'pix', external_reference: ref, notification_url: `${BASE}/api/mp/webhook`, date_of_expiration: new Date(now + minutes * 6e4).toISOString().replace('Z', '+00:00'), payer: { email } }, ref), td = (pay.point_of_interaction || {}).transaction_data || {};
    if (!pay.id || !td.qr_code) throw new Error('Resposta do Mercado Pago sem QR Code');
    run('UPDATE orders SET mp_id=?,pix_code=?,pix_b64=? WHERE id=?', String(pay.id), td.qr_code, td.qr_code_base64 || null, o.id); plog2(o.id, pay.id, 'pix_criado', pay.status, r.total, ''); log(U.roblox_name, 'pedido_criado', `${ref} ${p.name} R$ ${brl(r.total)}`);
    notifyUser(U.id, `Pedido ${ref} criado. Pague o PIX em até ${minutes} minutos.`); res.json(oView(one('SELECT * FROM orders WHERE id=?', o.id)));
  } catch (e) { cancelOrder(o, 'cancelado', 'Falha ao gerar o PIX'); plog2(o.id, '', 'erro_pix', 'falha', 0, e.message); err('Não foi possível gerar o PIX agora. ' + e.message, 502); }
}));
const ownOrder = (req, res) => { const o = one('SELECT * FROM orders WHERE ref=?', req.params.ref); if (!o || (o.user_id !== req.user.id && !hasPerm(req.user, 'loja'))) { res.sendStatus(404); return null; } return o; };
app.get('/api/store/orders/:ref', needVerified, wrap(async (req, res) => { let o = ownOrder(req, res); if (!o) return; if (o.status === 'aguardando_pagamento' && !limited('so' + o.id, 20, 6e4)) { try { o = await syncOrder(o, 'consulta'); } catch {} } res.json(oView(o)); }));
app.post('/api/store/orders/:ref/refresh', needVerified, wrap(async (req, res) => { let o = ownOrder(req, res); if (!o) return; if (limited('rf' + o.id, 10, 6e4)) return res.status(429).json({ error: 'Aguarde alguns segundos.' }); try { o = await syncOrder(o, 'atualizar'); } catch (e) { return res.status(502).json({ error: e.message }); } res.json(oView(o)); }));
app.get('/api/store/mine', needVerified, (req, res) => res.json(q('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 100', req.user.id).map(oView)));
app.post('/api/mp/webhook', wrap(async (req, res) => {
  const id = String(req.query['data.id'] || (req.body && req.body.data && req.body.data.id) || ''), type = req.query.type || (req.body && (req.body.type || req.body.topic));
  if (E.MP_WEBHOOK_SECRET) { const sig = String(req.headers['x-signature'] || ''), ts = /ts=(\d+)/.exec(sig)?.[1], v1 = /v1=([a-f0-9]+)/.exec(sig)?.[1], man = `id:${/^[a-z0-9]+$/i.test(id) ? id.toLowerCase() : id};request-id:${req.headers['x-request-id'] || ''};ts:${ts};`, h = crypto.createHmac('sha256', E.MP_WEBHOOK_SECRET).update(man).digest('hex'); if (!ts || !v1 || v1.length !== h.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(v1))) { plog2(0, id, 'webhook', 'assinatura_invalida', 0, ''); return res.sendStatus(401); } }
  if (type !== 'payment' || !/^\d+$/.test(id) || !mpOn()) return res.sendStatus(200);
  const pay = await mp('GET', `/v1/payments/${id}`), o = one('SELECT * FROM orders WHERE ref=?', String(pay.external_reference || '')); if (!o) { plog2(0, id, 'webhook', 'pedido_inexistente', 0, pay.external_reference); return res.sendStatus(200); }
  if (!o.mp_id) run('UPDATE orders SET mp_id=? WHERE id=? AND mp_id IS NULL', String(pay.id), o.id); await applyPayment(one('SELECT * FROM orders WHERE id=?', o.id), pay, 'webhook'); res.sendStatus(200);
}));
app.get('/comprovante/:ref', (req, res) => { const o = req.user && one('SELECT * FROM orders WHERE ref=?', req.params.ref); if (!o || (o.user_id !== req.user.id && !hasPerm(req.user, 'loja'))) return res.status(404).send(page('Comprovante não encontrado', '<p>Entre no site com a conta que fez a compra.</p>')); if (!o.paid_at) return res.send(page('Comprovante', '<p>Este pedido ainda não teve o pagamento confirmado.</p>')); res.send(page('Comprovante de compra', `<p><b>Pedido:</b> ${esc(o.ref)}</p><p><b>Produto:</b> ${esc(o.pname)} × ${o.qty}</p><p><b>Valor pago:</b> R$ ${brl(o.total)}</p><p><b>Pagamento:</b> PIX · Mercado Pago (${esc(o.mp_id)})</p><p><b>Data:</b> ${esc(new Date(o.paid_at).toLocaleString('pt-BR'))}</p><p><b>Status:</b> ${esc(o.status)}</p><p><small>Garantia de 7 dias a partir do pagamento. Seus direitos previstos no Código de Defesa do Consumidor continuam valendo.</small></p>`)); });

const cents = v => Math.round(parseFloat(String(v).replace(',', '.')) * 100), dtMs = v => v ? (Date.parse(v) || 0) : 0;
function cleanDelivery(arr) { if (!Array.isArray(arr)) return null; const o = []; for (const it of arr.slice(0, 8)) { if (it.type === 'discord_role' && /^\d{5,25}$/.test(String(it.guild)) && /^\d{5,25}$/.test(String(it.role))) o.push({ type: 'discord_role', guild: String(it.guild), role: String(it.role) }); else if (it.type === 'rank' && one('SELECT 1 FROM ranks WHERE community_id=? AND role_id=?', +it.community_id, +it.role_id)) o.push({ type: 'rank', community_id: +it.community_id, role_id: +it.role_id }); else return null; } return o; }
const SA = '/api/store-admin';
app.get(SA + '/products', needLoja, (req, res) => res.json(q('SELECT * FROM products ORDER BY id DESC').map(p => ({ ...p, delivery: JSON.parse(p.delivery || '[]') }))));
app.post(SA + '/products', needLoja, (req, res) => {
  const b = req.body, bad = m => res.status(400).json({ error: m }), name = String(b.name || '').trim(), price = cents(b.price), old = b.old_price ? cents(b.old_price) : 0, del = cleanDelivery(b.delivery || []);
  if (name.length < 2 || name.length > 80) return bad('Nome do produto: 2 a 80 caracteres.'); if (!STORE_CATS.includes(b.category)) return bad('Categoria inválida.'); if (!(price >= 100 && price <= 5e7)) return bad('Preço inválido (mínimo R$ 1,00).'); if (old && old < price) return bad('O preço anterior deve ser maior que o atual.');
  if (!del) return bad('Entrega inválida: confira o cargo do Discord ou a patente escolhida.'); const img = String(b.img || '').trim(); if (img && !/^https:\/\//.test(img) && !/^\/[\w./-]+$/.test(img)) return bad('Imagem: use um link https.');
  const stock = b.stock === '' || b.stock == null ? -1 : Math.max(-1, Math.floor(+b.stock)), mu = Math.max(0, Math.floor(+b.max_user || 0)), now = Date.now(), vals = [name, String(b.descr || '').slice(0, 1500), b.category, img, price, old, stock, mu, JSON.stringify(del), b.featured ? 1 : 0, b.active === false || b.active === 0 ? 0 : 1, dtMs(b.starts), dtMs(b.ends)];
  if (b.id) { const p = one('SELECT * FROM products WHERE id=?', +b.id); if (!p) return res.sendStatus(404); run('UPDATE products SET name=?,descr=?,category=?,img=?,price=?,old_price=?,stock=?,max_user=?,delivery=?,featured=?,active=?,starts=?,ends=?,updated=? WHERE id=?', ...vals, now, p.id); if (p.price !== price) run('INSERT INTO price_hist(product_id,old,new,by_nick,at) VALUES(?,?,?,?,?)', p.id, p.price, price, req.user.roblox_name, now); log(req.user.roblox_name, 'produto_editado', `${name} #${p.id}`); return res.json({ ok: 1, id: p.id }); }
  const r = run('INSERT INTO products(name,descr,category,img,price,old_price,stock,max_user,delivery,featured,active,starts,ends,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...vals, now, now); log(req.user.roblox_name, 'produto_criado', name); res.json({ ok: 1, id: Number(r.lastInsertRowid) });
});
app.delete(SA + '/products/:id', needLoja, (req, res) => { run('UPDATE products SET active=0,updated=? WHERE id=?', Date.now(), +req.params.id); log(req.user.roblox_name, 'produto_desativado', req.params.id); res.json({ ok: 1 }); });
app.get(SA + '/catalog', needLoja, (req, res) => res.json({ ranks: q('SELECT r.community_id,c.name community,r.role_id,r.name FROM ranks r JOIN communities c ON c.id=r.community_id ORDER BY c.id,r.position') }));
app.get(SA + '/price-history/:id', needLoja, (req, res) => res.json(q('SELECT * FROM price_hist WHERE product_id=? ORDER BY id DESC LIMIT 50', +req.params.id)));
app.get(SA + '/coupons', needLoja, (req, res) => res.json(q('SELECT * FROM coupons ORDER BY id DESC')));
app.post(SA + '/coupons', needLoja, (req, res) => { const b = req.body, code = String(b.code || '').trim().toUpperCase(), pct = Math.floor(+b.pct || 0), fixed = b.fixed ? cents(b.fixed) : 0; if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return res.status(400).json({ error: 'Código: 3 a 24 letras/números.' }); if (!((pct >= 1 && pct <= 90) !== (fixed >= 100))) return res.status(400).json({ error: 'Informe porcentagem (1 a 90) OU valor fixo (mín. R$ 1,00).' }); try { run('INSERT INTO coupons(code,pct,fixed,max_uses,expires,first_only,product_id) VALUES(?,?,?,?,?,?,?)', code, pct, fixed, Math.max(0, +b.max_uses | 0), dtMs(b.expires), b.first_only ? 1 : 0, +b.product_id || 0); } catch { return res.status(400).json({ error: 'Esse cupom já existe.' }); } log(req.user.roblox_name, 'cupom_criado', code); res.json({ ok: 1 }); });
app.post(SA + '/coupons/:id/off', needLoja, (req, res) => { run('UPDATE coupons SET active=1-active WHERE id=?', +req.params.id); res.json({ ok: 1 }); });
app.get(SA + '/orders', needLoja, (req, res) => { const w = ['1=1'], a = []; if (req.query.status) { w.push('o.status=?'); a.push(req.query.status); } if (req.query.q) { w.push('(o.ref LIKE ? OR u.roblox_name LIKE ?)'); a.push(`%${req.query.q}%`, `%${req.query.q}%`); } res.json(q(`SELECT o.*,u.roblox_name buyer,s.nick seller_nick FROM orders o LEFT JOIN users u ON u.id=o.user_id LEFT JOIN sellers s ON s.id=o.seller_id WHERE ${w.join(' AND ')} ORDER BY o.id DESC LIMIT 200`, ...a).map(o => ({ ref: o.ref, buyer: o.buyer, seller: o.seller_nick, pname: o.pname, total: o.total, status: o.status, note: o.note, authorized_by: o.authorized_by, created: o.created, paid_at: o.paid_at, email: o.email }))); });
app.get(SA + '/orders.csv', needLoja, (req, res) => { const c = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'; res.type('text/csv').send('\ufeff' + 'pedido;comprador;vendedor;produto;qtd;valor;status;criado;pago\n' + q('SELECT o.*,u.roblox_name buyer,s.nick sn FROM orders o LEFT JOIN users u ON u.id=o.user_id LEFT JOIN sellers s ON s.id=o.seller_id ORDER BY o.id DESC').map(o => [o.ref, o.buyer, o.sn, o.pname, o.qty, brl(o.total), o.status, new Date(o.created).toISOString(), o.paid_at ? new Date(o.paid_at).toISOString() : ''].map(c).join(';')).join('\n')); });
const ordAct = fn => needLoja2(wrap(async (req, res) => { const o = one('SELECT * FROM orders WHERE ref=?', req.params.ref); if (!o) return res.sendStatus(404); await fn(req, res, o); }));
function needLoja2(h) { return (req, res, next) => needLoja(req, res, () => h(req, res, next)); }
app.post(SA + '/orders/:ref/authorize', ordAct(async (req, res, o) => { if (o.status !== 'aguardando_autorizacao') return res.status(400).json({ error: 'Este pedido não está aguardando autorização.' }); run('UPDATE orders SET authorized_by=? WHERE id=?', req.user.roblox_name, o.id); log(req.user.roblox_name, 'entrega_autorizada', o.ref); res.json(oView(await deliverOrder(one('SELECT * FROM orders WHERE id=?', o.id), req.user.roblox_name))); }));
app.post(SA + '/orders/:ref/deliver', ordAct(async (req, res, o) => { if (!['pagamento_aprovado', 'processando', 'aguardando_autorizacao'].includes(o.status)) return res.status(400).json({ error: 'Pedido fora do fluxo de entrega.' }); const p = one('SELECT delivery FROM products WHERE id=?', o.product_id); if (req.body.manual) { run("UPDATE orders SET status='entregue',delivered_at=?,authorized_by=COALESCE(authorized_by,?),note='Entregue manualmente pela equipe' WHERE id=?", Date.now(), req.user.roblox_name, o.id); notifyUser(o.user_id, `Seu pedido ${o.ref} foi entregue.`); log(req.user.roblox_name, 'entrega_manual', o.ref); return res.json(oView(one('SELECT * FROM orders WHERE id=?', o.id))); } res.json(oView(await deliverOrder(o, req.user.roblox_name))); }));
app.post(SA + '/orders/:ref/cancel', ordAct(async (req, res, o) => { if (!cancelOrder(o, 'cancelado', 'Cancelado pela equipe')) return res.status(400).json({ error: 'Só pedidos aguardando pagamento podem ser cancelados.' }); log(req.user.roblox_name, 'pedido_cancelado', o.ref); res.json({ ok: 1 }); }));
app.get(SA + '/pay-log', needPerm('financeiro'), (req, res) => res.json(q('SELECT * FROM pay_log ORDER BY id DESC LIMIT 100')));
app.get(SA + '/dashboard', needLoja, (req, res) => {
  const ph = PAID.map(() => '?').join(','), d0 = new Date(); d0.setHours(0, 0, 0, 0); const m0 = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime(), n = (w, ...a) => one(`SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE ${w}`, ...a);
  res.json({ vendas: n(`status IN (${ph})`, ...PAID), hoje: n(`status IN (${ph}) AND paid_at>=?`, ...PAID, d0.getTime()), mes: n(`status IN (${ph}) AND paid_at>=?`, ...PAID, m0), pendentes: n("status='aguardando_pagamento'"), aguardando_auth: n("status='aguardando_autorizacao'"), reembolsos: n("status IN ('reembolsado','reembolso_solicitado')"), clientes: one(`SELECT COUNT(DISTINCT user_id) n FROM orders WHERE status IN (${ph})`, ...PAID).n,
    topProdutos: q(`SELECT pname name,SUM(qty) n,SUM(total) s FROM orders WHERE status IN (${ph}) GROUP BY product_id ORDER BY n DESC LIMIT 5`, ...PAID), topVendedores: q(`SELECT s.nick name,COUNT(*) n,SUM(o.total) s FROM orders o JOIN sellers s ON s.id=o.seller_id WHERE o.status IN (${ph}) GROUP BY o.seller_id ORDER BY s DESC LIMIT 5`, ...PAID), garantias: one("SELECT COUNT(*) n FROM warranty WHERE status IN ('solicitada','em_analise')").n });
});
app.post('/api/store/orders/:ref/warranty', needVerified, (req, res) => {
  const o = one('SELECT * FROM orders WHERE ref=? AND user_id=?', req.params.ref, req.user.id), bad = m => res.status(400).json({ error: m }), reason = String(req.body.reason || '').trim(); if (!o) return res.sendStatus(404); if (!PAID.includes(o.status) || !o.paid_at) return bad('Só compras pagas têm garantia.'); if (o.status === 'reembolso_solicitado') return bad('Já existe um reembolso em andamento.');
  if (Date.now() > o.paid_at + 7 * 864e5) return bad('O prazo de 7 dias da garantia terminou. Seus direitos do Código de Defesa do Consumidor continuam valendo: abra um ticket de atendimento.'); if (reason.length < 10 || reason.length > 500) return bad('Explique o motivo (10 a 500 caracteres).');
  if (one("SELECT 1 FROM warranty WHERE order_id=? AND status IN ('solicitada','em_analise','aprovada')", o.id)) return bad('Você já enviou uma solicitação para este pedido.');
  run('INSERT INTO warranty(order_id,user_id,reason,created) VALUES(?,?,?,?)', o.id, req.user.id, reason, Date.now()); notifyFinance(`Garantia solicitada: pedido ${o.ref} (${o.pname}) por ${req.user.roblox_name}.`); q('SELECT user_id FROM perms WHERE module=?', 'loja').forEach(x => notifyUser(x.user_id, `Garantia solicitada no pedido ${o.ref}.`)); notifyUser(req.user.id, `Solicitação de garantia enviada para o pedido ${o.ref}.`); res.json({ ok: 1 });
});
app.get(SA + '/warranty', needLoja, (req, res) => res.json(q('SELECT w.*,o.ref,o.pname,o.total,u.roblox_name buyer FROM warranty w JOIN orders o ON o.id=w.order_id JOIN users u ON u.id=w.user_id ORDER BY w.id DESC LIMIT 100')));
app.post(SA + '/warranty/:id/decide', needLoja, wrap(async (req, res) => {
  const w = one('SELECT * FROM warranty WHERE id=?', +req.params.id), o = w && one('SELECT * FROM orders WHERE id=?', w.order_id), act = req.body.action, note = String(req.body.note || '').slice(0, 300), by = req.user.roblox_name; if (!w) return res.sendStatus(404); if (['recusada', 'reembolsado'].includes(w.status)) return res.status(400).json({ error: 'Esta solicitação já foi encerrada.' });
  const set = (st, os) => { run('UPDATE warranty SET status=?,note=?,decided_by=?,decided_at=? WHERE id=?', st, note, by, Date.now(), w.id); if (os) run('UPDATE orders SET status=? WHERE id=?', os, o.id); };
  if (act === 'analise') { set('em_analise'); notifyUser(w.user_id, `Sua garantia do pedido ${o.ref} está em análise.`); }
  else if (act === 'recusar') { set('recusada'); notifyUser(w.user_id, `Garantia do pedido ${o.ref} recusada. ${note}`); }
  else if (act === 'aprovar') { set('aprovada', 'reembolso_solicitado'); notifyUser(w.user_id, `Garantia do pedido ${o.ref} aprovada. O reembolso será processado.`); }
  else if (act === 'reembolsar') { if (!o.mp_id) return res.status(400).json({ error: 'Pedido sem pagamento no Mercado Pago.' }); try { await mp('POST', `/v1/payments/${o.mp_id}/refunds`, {}, 'refund-' + o.ref); } catch (e) { plog2(o.id, o.mp_id, 'reembolso', 'falhou', o.total, e.message); return res.status(502).json({ error: 'Reembolso não concluído: ' + e.message }); } set('reembolsado', 'reembolsado'); plog2(o.id, o.mp_id, 'reembolso', 'ok', o.total, by); releaseOrder({ ...o, coupon: null, sale_code_id: 0 }); run('UPDATE products SET sold=MAX(sold-?,0) WHERE id=?', o.qty, o.product_id); notifyUser(w.user_id, `Reembolso do pedido ${o.ref} processado.`); }
  else return res.status(400).json({ error: 'Ação inválida.' }); log(by, 'garantia_' + act, `${o.ref} ${note}`); res.json({ ok: 1 });
}));
// ----- dono: vendedores, autorizações, configurações -----
const OW = '/api/owner';
app.get(OW + '/sellers', needOwner, (req, res) => res.json(q("SELECT s.*,(SELECT COUNT(*) FROM orders o WHERE o.seller_id=s.id AND o.status IN ('pagamento_aprovado','processando','aguardando_autorizacao','entregue')) vendas,(SELECT COALESCE(SUM(total),0) FROM orders o WHERE o.seller_id=s.id AND o.status IN ('pagamento_aprovado','processando','aguardando_autorizacao','entregue')) total FROM sellers s ORDER BY s.id DESC")));
app.post(OW + '/sellers', needOwner, wrap(async (req, res) => { const nick = String(req.body.nick || '').trim(); if (!/^[A-Za-z0-9_]{3,20}$/.test(nick)) return res.status(400).json({ error: 'Nick do Roblox inválido.' }); const u = await robloxByName(nick).catch(() => null); if (!u) return res.status(404).json({ error: 'Nick não encontrado no Roblox.' }); if (one('SELECT 1 FROM sellers WHERE roblox_id=?', u.id)) return res.status(400).json({ error: 'Esse jogador já é vendedor.' }); let code; do code = 'VND-' + String(crypto.randomInt(10000, 99999)); while (one('SELECT 1 FROM sellers WHERE code=?', code)); run('INSERT INTO sellers(roblox_id,nick,code,created) VALUES(?,?,?,?)', u.id, u.name, code, Date.now()); log(req.user.roblox_name, 'vendedor_adicionado', u.name); const su = one('SELECT id FROM users WHERE roblox_id=?', u.id); if (su) notifyUser(su.id, 'Você foi autorizado como vendedor. A Área do vendedor já está disponível.'); res.json({ ok: 1, nick: u.name, code }); }));
app.post(OW + '/sellers/:id/status', needOwner, (req, res) => { const st = req.body.status === 'suspenso' ? 'suspenso' : 'ativo'; run('UPDATE sellers SET status=? WHERE id=?', st, +req.params.id); log(req.user.roblox_name, 'vendedor_' + st, req.params.id); res.json({ ok: 1 }); });
app.get(OW + '/auth', needOwner, (req, res) => res.json({ ranks: q('SELECT r.id,r.community_id,r.role_id,r.name,c.name community,COALESCE(a.authorized,0) authorized,COALESCE(a.needs_approval,1) needs_approval FROM ranks r JOIN communities c ON c.id=r.community_id LEFT JOIN rank_auth a ON a.community_id=r.community_id AND a.role_id=r.role_id ORDER BY c.id,r.position'), roles: q('SELECT * FROM role_auth ORDER BY name') }));
app.post(OW + '/auth/rank', needOwner, (req, res) => { const b = req.body; if (!one('SELECT 1 FROM ranks WHERE community_id=? AND role_id=?', +b.community_id, +b.role_id)) return res.sendStatus(404); run('INSERT INTO rank_auth(community_id,role_id,authorized,needs_approval,by_nick) VALUES(?,?,?,?,?) ON CONFLICT(community_id,role_id) DO UPDATE SET authorized=excluded.authorized,needs_approval=excluded.needs_approval,by_nick=excluded.by_nick', +b.community_id, +b.role_id, b.authorized ? 1 : 0, b.needs_approval === false || b.needs_approval === 0 ? 0 : 1, req.user.roblox_name); log(req.user.roblox_name, 'autorizacao_patente', `${b.community_id}/${b.role_id}=${b.authorized ? 'sim' : 'nao'}`); res.json({ ok: 1 }); });
app.post(OW + '/auth/role', needOwner, (req, res) => { const b = req.body, g = String(b.guild || ''), r = String(b.role || ''); if (!/^\d{5,25}$/.test(g) || !/^\d{5,25}$/.test(r)) return res.status(400).json({ error: 'IDs do servidor e do cargo devem ser numéricos.' }); run('INSERT INTO role_auth(guild_id,role_id,name,authorized,by_nick) VALUES(?,?,?,?,?) ON CONFLICT(guild_id,role_id) DO UPDATE SET name=excluded.name,authorized=excluded.authorized,by_nick=excluded.by_nick', g, r, String(b.name || r).slice(0, 60), b.authorized ? 1 : 0, req.user.roblox_name); log(req.user.roblox_name, 'autorizacao_cargo', `${g}/${r}=${b.authorized ? 'sim' : 'nao'}`); res.json({ ok: 1 }); });
app.get(OW + '/store-settings', needOwner, (req, res) => res.json({ maint: sset('maint', '0') === '1', pix_min: +sset('pix_min', 30), cap_pct: +sset('cap_pct', 10), cap_uses: +sset('cap_uses', 50), cap_days: +sset('cap_days', 30), mp_token: mpOn(), mp_secret: !!E.MP_WEBHOOK_SECRET, webhook: `${BASE}/api/mp/webhook` }));
app.post(OW + '/store-settings', needOwner, (req, res) => { const b = req.body, cl = (v, a, z, d) => Math.min(z, Math.max(a, Math.floor(+v) || d)); setS('st_maint', b.maint ? '1' : '0'); setS('st_pix_min', String(cl(b.pix_min, 5, 1440, 30))); setS('st_cap_pct', String(cl(b.cap_pct, 0, 50, 10))); setS('st_cap_uses', String(cl(b.cap_uses, 1, 1000, 50))); setS('st_cap_days', String(cl(b.cap_days, 1, 365, 30))); log(req.user.roblox_name, 'config_loja', 'atualizada'); res.json({ ok: 1 }); });
// ----- vendedor -----
const needSeller = (req, res, next) => needVerified(req, res, () => { const s = one("SELECT * FROM sellers WHERE roblox_id=? AND status='ativo'", req.user.roblox_id); if (!s) return res.status(403).json({ error: 'Área exclusiva de vendedores autorizados pelo dono.' }); req.seller = s; next(); });
app.get('/api/seller/me', needSeller, (req, res) => { const s = req.seller, ph = PAID.map(() => '?').join(','), st = one(`SELECT COUNT(*) n,COALESCE(SUM(total),0) s FROM orders WHERE seller_id=? AND status IN (${ph})`, s.id, ...PAID); res.json({ seller: { nick: s.nick, code: s.code, since: s.created }, caps: { pct: +sset('cap_pct', 10), uses: +sset('cap_uses', 50), days: +sset('cap_days', 30) }, stats: { vendas: st.n, total: st.s, codigos: one('SELECT COUNT(*) n FROM sale_codes WHERE seller_id=?', s.id).n },
  codes: q('SELECT c.*,p.name pname FROM sale_codes c LEFT JOIN products p ON p.id=c.product_id WHERE seller_id=? ORDER BY c.id DESC LIMIT 100', s.id), orders: q('SELECT o.ref,o.pname,o.total,o.status,o.created,u.roblox_name buyer FROM orders o JOIN users u ON u.id=o.user_id WHERE o.seller_id=? ORDER BY o.id DESC LIMIT 100', s.id),
  clientes: q(`SELECT u.roblox_name nick,COUNT(*) n,SUM(o.total) s FROM orders o JOIN users u ON u.id=o.user_id WHERE o.seller_id=? AND o.status IN (${ph}) GROUP BY o.user_id ORDER BY s DESC LIMIT 50`, s.id, ...PAID), products: q('SELECT id,name FROM products WHERE active=1 ORDER BY name') }); });
app.post('/api/seller/codes', needSeller, (req, res) => { const b = req.body, cap = { pct: +sset('cap_pct', 10), uses: +sset('cap_uses', 50), days: +sset('cap_days', 30) }, pct = Math.floor(+b.pct || 0), uses = Math.floor(+b.max_uses || 1), days = Math.floor(+b.days || 7), pid = +b.product_id || 0; if (pct < 0 || pct > cap.pct) return res.status(400).json({ error: `Desconto máximo permitido: ${cap.pct}%.` }); if (uses < 1 || uses > cap.uses) return res.status(400).json({ error: `Limite de usos: 1 a ${cap.uses}.` }); if (days < 1 || days > cap.days) return res.status(400).json({ error: `Validade: 1 a ${cap.days} dias.` }); if (pid && !one('SELECT 1 FROM products WHERE id=? AND active=1', pid)) return res.status(400).json({ error: 'Produto inválido.' }); if (limited('sk' + req.seller.id, 30, 36e5)) return res.status(429).json({ error: 'Muitos códigos em pouco tempo.' }); let code; do code = 'VENDA-YUNO-' + String(crypto.randomInt(10000, 99999)); while (one('SELECT 1 FROM sale_codes WHERE code=?', code)); run('INSERT INTO sale_codes(code,seller_id,product_id,pct,max_uses,expires,created) VALUES(?,?,?,?,?,?,?)', code, req.seller.id, pid, pct, uses, Date.now() + days * 864e5, Date.now()); log(req.seller.nick, 'codigo_gerado', code); res.json({ ok: 1, code }); });
app.post('/api/seller/codes/:id/off', needSeller, (req, res) => { run('UPDATE sale_codes SET active=0 WHERE id=? AND seller_id=?', +req.params.id, req.seller.id); res.json({ ok: 1 }); });
// ----- canais dos vendedores -----
db.exec(`CREATE TABLE IF NOT EXISTS seller_channels(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT, kind TEXT, post_mode TEXT);
CREATE TABLE IF NOT EXISTS seller_msgs(id INTEGER PRIMARY KEY, channel_id INTEGER, user_id INTEGER, nick TEXT, text TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS ix_smsg ON seller_msgs(channel_id,id);
CREATE TABLE IF NOT EXISTS seller_read(channel_id INTEGER, user_id INTEGER, last_id INTEGER DEFAULT 0, PRIMARY KEY(channel_id,user_id));
CREATE TABLE IF NOT EXISTS chan_perm(channel_id INTEGER, user_id INTEGER, can_post INTEGER DEFAULT 0, by_nick TEXT, PRIMARY KEY(channel_id,user_id));`);
for (const [sl, n, k, m] of [['chat', 'Chat de vendedores', 'chat', 'sellers'], ['anuncios', 'Anúncios de vendedores', 'chat', 'authorized'], ['voz', 'Chamada de vendedores', 'voice', 'sellers']]) run('INSERT OR IGNORE INTO seller_channels(slug,name,kind,post_mode) VALUES(?,?,?,?)', sl, n, k, m);
const isSeller = U => !!one("SELECT 1 FROM sellers WHERE roblox_id=? AND status='ativo'", U.roblox_id), sellerArea = U => isSeller(U) || isOwner(U) || hasPerm(U, 'loja');
const needArea = (req, res, next) => needVerified(req, res, () => sellerArea(req.user) ? next() : res.status(403).json({ error: 'Área exclusiva de vendedores autorizados pelo dono.' }));
const ONL = new Map(), onlineNow = () => [...ONL].filter(([, v]) => Date.now() - v.t < 45000).map(([id, v]) => ({ id, nick: v.nick })), seen = U => ONL.set(U.id, { t: Date.now(), nick: U.roblox_name });
const canPost = (U, c) => isOwner(U) || (c.post_mode === 'sellers' && isSeller(U)) || (!!one('SELECT 1 FROM chan_perm WHERE channel_id=? AND user_id=? AND can_post=1', c.id, U.id) && sellerArea(U));
app.get('/api/seller/chat/channels', needArea, (req, res) => { seen(req.user); res.json({ channels: q('SELECT * FROM seller_channels ORDER BY id').map(c => ({ slug: c.slug, name: c.name, kind: c.kind, can_post: c.kind === 'voice' ? true : canPost(req.user, c), unread: c.kind === 'voice' ? 0 : one('SELECT COUNT(*) n FROM seller_msgs WHERE channel_id=? AND user_id<>? AND id>COALESCE((SELECT last_id FROM seller_read WHERE channel_id=? AND user_id=?),0)', c.id, req.user.id, c.id, req.user.id).n })), online: onlineNow() }); });
const chanOf = (req, res) => { const c = one("SELECT * FROM seller_channels WHERE slug=? AND kind='chat'", req.params.slug); if (!c) res.sendStatus(404); return c; };
app.get('/api/seller/chat/:slug', needArea, (req, res) => { const c = chanOf(req, res); if (!c) return; seen(req.user); const after = +req.query.after || 0, rows = after ? q('SELECT * FROM seller_msgs WHERE channel_id=? AND id>? ORDER BY id LIMIT 200', c.id, after) : q('SELECT * FROM (SELECT * FROM seller_msgs WHERE channel_id=? ORDER BY id DESC LIMIT 100) ORDER BY id', c.id); if (rows.length) run('INSERT INTO seller_read(channel_id,user_id,last_id) VALUES(?,?,?) ON CONFLICT(channel_id,user_id) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)', c.id, req.user.id, rows[rows.length - 1].id); res.json({ can_post: canPost(req.user, c), name: c.name, msgs: rows.map(m => ({ id: m.id, nick: m.nick, text: m.text, at: m.at, mine: m.user_id === req.user.id })) }); });
app.post('/api/seller/chat/:slug', needArea, (req, res) => {
  const c = chanOf(req, res); if (!c) return; const t = String(req.body.text || '').trim(); if (!canPost(req.user, c)) return res.status(403).json({ error: c.slug === 'anuncios' ? 'Só quem o dono autorizou pode publicar anúncios.' : 'Você não pode escrever neste canal.' }); if (!t || t.length > 1000) return res.status(400).json({ error: 'Mensagem de 1 a 1000 caracteres.' }); if (limited('sm' + req.user.id, 20, 6e4)) return res.status(429).json({ error: 'Calma: muitas mensagens em pouco tempo.' });
  const r = run('INSERT INTO seller_msgs(channel_id,user_id,nick,text,at) VALUES(?,?,?,?,?)', c.id, req.user.id, req.user.roblox_name, t, Date.now()); seen(req.user);
  const sellers = q("SELECT u.id,u.roblox_name FROM sellers s JOIN users u ON u.roblox_id=s.roblox_id WHERE s.status='ativo' AND u.id<>?", req.user.id);
  if (c.slug === 'anuncios') sellers.forEach(x => notifyUser(x.id, `Novo anúncio de vendedores de ${req.user.roblox_name}: ${t.slice(0, 80)}`)); else sellers.filter(x => t.toLowerCase().includes('@' + x.roblox_name.toLowerCase())).forEach(x => notifyUser(x.id, `${req.user.roblox_name} te mencionou no chat de vendedores.`));
  res.json({ ok: 1, id: Number(r.lastInsertRowid) });
});
app.get(OW + '/chan-perm', needOwner, (req, res) => res.json(q('SELECT p.channel_id,p.user_id,p.can_post,c.slug,c.name cname,u.roblox_name nick FROM chan_perm p JOIN seller_channels c ON c.id=p.channel_id JOIN users u ON u.id=p.user_id ORDER BY c.id')));
app.post(OW + '/chan-perm', needOwner, (req, res) => { const c = one("SELECT * FROM seller_channels WHERE slug=? AND kind='chat'", String(req.body.slug || '')), sl = one('SELECT * FROM sellers WHERE nick=?', String(req.body.nick || '').trim()); if (!c) return res.status(400).json({ error: 'Canal inválido.' }); if (!sl) return res.status(404).json({ error: 'Esse nick não é vendedor cadastrado.' }); const u = one('SELECT id FROM users WHERE roblox_id=?', sl.roblox_id); if (!u) return res.status(400).json({ error: 'O vendedor ainda não entrou no site.' }); run('INSERT INTO chan_perm(channel_id,user_id,can_post,by_nick) VALUES(?,?,?,?) ON CONFLICT(channel_id,user_id) DO UPDATE SET can_post=excluded.can_post,by_nick=excluded.by_nick', c.id, u.id, req.body.can_post ? 1 : 0, req.user.roblox_name); log(req.user.roblox_name, 'permissao_canal', `${sl.nick} ${c.slug}=${req.body.can_post ? 'sim' : 'nao'}`); res.json({ ok: 1 }); });
// chamada de voz (WebRTC; o servidor só repassa a sinalização, o áudio vai direto entre os navegadores)
const VR = new Map(), vpeers = () => { for (const [id, v] of VR) if (Date.now() - v.t > 20000) VR.delete(id); return [...VR].map(([id, v]) => ({ id, nick: v.nick })); };
app.post('/api/seller/voice/join', needArea, (req, res) => { const me = req.user; vpeers(); if (!VR.has(me.id) && VR.size >= 8) return res.status(400).json({ error: 'A sala está cheia (8 pessoas).' }); VR.set(me.id, { nick: me.roblox_name, t: Date.now(), q: [] }); seen(me); res.json({ me: me.id, peers: vpeers().filter(p => p.id !== me.id) }); });
app.post('/api/seller/voice/leave', needArea, (req, res) => { VR.delete(req.user.id); res.json({ ok: 1 }); });
app.get('/api/seller/voice/poll', needArea, (req, res) => { const v = VR.get(req.user.id); if (!v) return res.status(404).json({ error: 'Você não está na chamada.' }); v.t = Date.now(); seen(req.user); res.json({ peers: vpeers().filter(p => p.id !== req.user.id), signals: v.q.splice(0) }); });
app.post('/api/seller/voice/signal', needArea, (req, res) => { const me = VR.get(req.user.id), to = VR.get(+req.body.to); if (!me || !to) return res.status(400).json({ error: 'Participante fora da chamada.' }); const d = JSON.stringify(req.body.data || null); if (d.length > 12000 || to.q.length >= 60) return res.status(400).json({ error: 'Sinal inválido.' }); to.q.push({ from: req.user.id, nick: req.user.roblox_name, data: JSON.parse(d) }); res.json({ ok: 1 }); });
// ----- notificações -----
app.get('/api/notifs', needVerified, (req, res) => res.json(q('SELECT id,text,at,read FROM notifs WHERE user_id=? ORDER BY id DESC LIMIT 60', req.user.id)));
app.post('/api/notifs/:id/read', needVerified, (req, res) => { run('UPDATE notifs SET read=1 WHERE id=? AND user_id=?', +req.params.id, req.user.id); res.json({ ok: 1 }); });
setInterval(async () => { try { for (const o of q("SELECT * FROM orders WHERE status='aguardando_pagamento' AND created>? ORDER BY id LIMIT 30", Date.now() - 36e5)) { if (mpOn()) await syncOrder(o, 'agendador').catch(() => {}); const f = one('SELECT * FROM orders WHERE id=?', o.id); if (f.status === 'aguardando_pagamento' && f.pix_expires < Date.now() - 3e5) cancelOrder(f, 'cancelado', 'PIX expirado'); } } catch {} }, 60000).unref();
// ---------- admin ----------
const A = express.Router(); app.use('/api/admin', needAdmin, A);
A.post('/requests/:id/decision', wrap(async (req, res) => {
  const r = one('SELECT * FROM requests WHERE id=?', +req.params.id); if (!r || r.status !== 'pendente') return res.status(400).json({ error: 'Solicitação não está pendente.' });
  const adm = req.user.roblox_name, note = String(req.body.note || '').slice(0, 300);
  if (!req.body.approve) {
    run("UPDATE requests SET status='rejeitada',admin_nick=?,admin_note=?,decided_at=CURRENT_TIMESTAMP WHERE id=?", adm, note, r.id);
    log(adm, 'rejeicao', '#' + r.id); notify(`❌ Solicitação **#${r.id}** (${r.target_nick}) **rejeitada** por ${adm}. ${note}`); return res.json({ ok: 1 });
  }
  let rs = 'apenas_aprovada', msg = 'Aprovada; entrega no Roblox não executada (sem ROBLOX_API_KEY).';
  const c = one('SELECT * FROM communities WHERE id=?', r.community_id);
  if (E.ROBLOX_API_KEY && c) {
    try {
      const x = await fetch(`https://apis.roblox.com/cloud/v2/groups/${c.group_id}/memberships/${r.target_roblox_id}`, { method: 'PATCH', headers: { 'x-api-key': E.ROBLOX_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ role: `groups/${c.group_id}/roles/${r.new_role_id}` }) });
      if (x.ok) { rs = 'realizada_no_roblox'; msg = 'Patente alterada no Roblox.'; } else { rs = 'falhou_no_roblox'; msg = `Roblox respondeu ${x.status}: ${(await x.text()).slice(0, 200)}`; }
    } catch (e) { rs = 'falhou_no_roblox'; msg = String(e.message); }
  }
  run("UPDATE requests SET status='aprovada',roblox_status=?,roblox_msg=?,admin_nick=?,admin_note=?,decided_at=CURRENT_TIMESTAMP WHERE id=?", rs, msg, adm, note, r.id);
  log(adm, 'aprovacao', `#${r.id} ${rs}`); notify(`✅ Solicitação **#${r.id}** (${r.target_nick}: ${r.old_rank} → ${r.new_rank}) **aprovada** por ${adm}. Roblox: **${rs}** — ${msg}`);
  res.json({ ok: 1, roblox_status: rs, msg });
}));
A.post('/communities', (req, res) => {
  const b = req.body; if (!b.name || !+b.group_id) return res.status(400).json({ error: 'Nome e ID do grupo são obrigatórios.' });
  const r = run('INSERT INTO communities(name,group_id,min_requester_rank) VALUES(?,?,?)', String(b.name).slice(0, 80), +b.group_id, +b.min_requester_rank || 1);
  log(req.user.roblox_name, 'divisao_criada', b.name); res.json({ id: Number(r.lastInsertRowid) });
});
A.put('/communities/:id', (req, res) => {
  const b = req.body; run('UPDATE communities SET name=?,group_id=?,min_requester_rank=?,active=?,cdp_minutes=? WHERE id=?', String(b.name).slice(0, 80), +b.group_id, +b.min_requester_rank || 1, b.active ? 1 : 0, Math.max(0, +b.cdp || 0), +req.params.id);
  log(req.user.roblox_name, 'divisao_editada', `#${req.params.id} ${b.name}`); res.json({ ok: 1 });
});
A.delete('/communities/:id', (req, res) => {
  const c = one('SELECT * FROM communities WHERE id=?', +req.params.id); if (!c || c.is_main) return res.status(400).json({ error: 'A comunidade principal não pode ser removida.' });
  run('DELETE FROM ranks WHERE community_id=?', c.id); run('DELETE FROM communities WHERE id=?', c.id); log(req.user.roblox_name, 'divisao_removida', c.name); res.json({ ok: 1 });
});
A.post('/communities/:id/sync', wrap(async (req, res) => { await syncRanks(+req.params.id); log(req.user.roblox_name, 'patentes_sincronizadas', '#' + req.params.id); res.json({ ok: 1 }); }));
A.put('/communities/:id/ranks', (req, res) => { // [{name,role_id,rank_number}] na ordem desejada
  const l = req.body.ranks; if (!Array.isArray(l)) return res.status(400).json({ error: 'Lista inválida.' });
  run('DELETE FROM ranks WHERE community_id=?', +req.params.id);
  l.forEach((r, i) => run('INSERT INTO ranks(community_id,name,role_id,rank_number,position,cdp_minutes,blocked) VALUES(?,?,?,?,?,?,?)', +req.params.id, String(r.name).slice(0, 60), +r.role_id, +r.rank_number || 0, i, Math.max(0, +r.cdp || 0), +r.blocked ? 1 : 0));
  log(req.user.roblox_name, 'hierarquia_editada', '#' + req.params.id); res.json({ ok: 1 });
});
A.get('/audit', (req, res) => { const f = req.query, w = [], a = []; if (f.actor) { w.push('actor LIKE ?'); a.push(`%${f.actor}%`); } if (f.action) { w.push('action LIKE ?'); a.push(`%${f.action}%`); } if (f.q) { w.push('detail LIKE ?'); a.push(`%${f.q}%`); } if (f.from) { w.push('date(at)>=date(?)'); a.push(f.from); } if (f.to) { w.push('date(at)<=date(?)'); a.push(f.to); } res.json(q(`SELECT * FROM audit ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`, ...a)); });
A.get('/users', (_q, res) => res.json(q('SELECT id,discord_name,roblox_name,verified,is_admin,blocked,created_at FROM users ORDER BY id DESC LIMIT 300')));
A.post('/users/:id/block', (req, res) => { run('UPDATE users SET blocked=? WHERE id=? AND is_admin=0', req.body.blocked ? 1 : 0, +req.params.id); log(req.user.roblox_name, req.body.blocked ? 'bloqueio' : 'desbloqueio', '#' + req.params.id); res.json({ ok: 1 }); });

A.post('/codes', (req, res) => {
  const b = req.body, kind = ['promocao', 'texto', 'coins', 'cargo', 'macaco'].includes(b.kind) ? b.kind : 'texto';
  if (kind === 'promocao' && !one('SELECT 1 FROM communities WHERE id=?', +b.community_id)) return res.status(400).json({ error: 'Escolha a comunidade.' });
  if (kind === 'cargo' && !/^\d+:\d+$/.test(String(b.prize || ''))) return res.status(400).json({ error: 'Para cargo, informe ID_DO_SERVIDOR:ID_DO_CARGO.' });
  if (['texto', 'coins'].includes(kind) && !String(b.prize || '').trim()) return res.status(400).json({ error: 'Informe o prêmio.' });
  const code = norm(b.code) || crypto.randomBytes(5).toString('hex').toUpperCase(); if (one('SELECT 1 FROM rcodes WHERE code=?', code)) return res.status(409).json({ error: 'Código já existe.' });
  run('INSERT INTO rcodes(code,kind,community_id,prize,max_uses,expires,created_by) VALUES(?,?,?,?,?,?,?)', code, kind, +b.community_id || null, String(b.prize || '').slice(0, 120), Math.max(1, +b.max_uses || 1), +b.hours > 0 ? Date.now() + b.hours * 36e5 : 0, req.user.roblox_name);
  log(req.user.roblox_name, 'codigo_criado', code); res.json({ code });
});
A.get('/codes', (_q, res) => res.json(q('SELECT * FROM rcodes ORDER BY created_at DESC LIMIT 100')));
A.post('/codes/:code/off', (req, res) => { run('UPDATE rcodes SET active=0 WHERE code=?', req.params.code); res.json({ ok: 1 }); });

A.get('/bot', wrap(async (_q, res) => { const me = E.DISCORD_BOT_TOKEN ? await discord('GET', '/users/@me') : null; res.json({ hasToken: !!E.DISCORD_BOT_TOKEN, botName: me?.username || null, log: getS('log_channel') || E.DISCORD_LOG_CHANNEL_ID || '', announce: getS('announce_channel') || '', store: getS('store_open') === '1', gateway: GW.status, gatewaySince: GW.since, gatewayError: GW.error, autoAccept: { on: !!E.ROBLOX_API_KEY && E.AUTO_ACCEPT !== '0', last: AA.last, accepted: AA.accepted, error: AA.error } }); }));
A.post('/bot', (req, res) => { const b = req.body; [['log_channel', 'log'], ['announce_channel', 'announce']].forEach(([k, f]) => /^\d{0,25}$/.test(String(b[f] || '')) && setS(k, b[f] || '')); if ('store' in b) setS('store_open', b.store ? '1' : '0'); log(req.user.roblox_name, 'config_bot', 'canais/loja'); res.json({ ok: 1 }); });
A.post('/bot/test', wrap(async (_q, res) => {
  const ch = getS('log_channel') || E.DISCORD_LOG_CHANNEL_ID; if (!E.DISCORD_BOT_TOKEN || !ch) return res.status(400).json({ error: 'Defina DISCORD_BOT_TOKEN no .env e o ID do canal de logs.' });
  (await discord('POST', `/channels/${ch}/messages`, { content: '✅ Teste do bot do EB do YUNO' })) ? res.json({ ok: 1 }) : res.status(400).json({ error: 'O Discord recusou. Confira o token, a permissão de enviar mensagens e o ID do canal.' });
}));
A.post('/posts', (req, res) => {
  const b = req.body, k = b.kind === 'novidade' ? 'novidade' : 'canal', t = String(b.title || '').trim().slice(0, 120), body = String(b.body || '').trim().slice(0, 3000); if (!t || !body) return res.status(400).json({ error: 'Título e texto são obrigatórios.' });
  run('INSERT INTO posts(kind,title,body,author) VALUES(?,?,?,?)', k, t, body, req.user.roblox_name); log(req.user.roblox_name, 'publicacao', t);
  if (k === 'canal') say(getS('announce_channel'), `📢 **${t}**\n${body}`); res.json({ ok: 1 });
});
A.delete('/posts/:id', (req, res) => { run('DELETE FROM posts WHERE id=?', +req.params.id); res.json({ ok: 1 }); });
A.put('/shop/:id', (req, res) => { run('UPDATE shop SET price=? WHERE id=?', Math.max(0, +req.body.price || 0), +req.params.id); log(req.user.roblox_name, 'preco_loja', '#' + req.params.id); res.json({ ok: 1 }); });

A.get('/guilds', wrap(async (_q, res) => res.json((await dapi('GET', '/users/@me/guilds')).map(g => ({ id: g.id, name: g.name })))));
A.get('/guilds/:id', wrap(async (req, res) => {
  const id = req.params.id; if (!/^\d+$/.test(id)) return res.sendStatus(400);
  const [roles, chs] = await Promise.all([dapi('GET', `/guilds/${id}/roles`), dapi('GET', `/guilds/${id}/channels`)]);
  res.json({ roles: roles.filter(r => r.name !== '@everyone' && !r.managed).sort((a, b) => b.position - a.position).map(r => ({ id: r.id, name: r.name })), channels: chs.filter(c => c.type === 0 || c.type === 5).map(c => ({ id: c.id, name: c.name })), cfg: one('SELECT * FROM guild_cfg WHERE guild_id=?', id) || {} });
}));
A.post('/guilds/:id/cfg', (req, res) => {
  const b = req.body, id = req.params.id, ok = v => /^\d{0,25}$/.test(String(v || '')) ? String(v || '') : ''; if (!/^\d+$/.test(id)) return res.sendStatus(400);
  run('INSERT INTO guild_cfg(guild_id,verified_role,unverified_role,nick) VALUES(?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET verified_role=excluded.verified_role,unverified_role=excluded.unverified_role,nick=excluded.nick', id, ok(b.verified), ok(b.unverified), b.nick ? 1 : 0);
  log(req.user.roblox_name, 'config_servidor', id); res.json({ ok: 1 });
});
const tx = x => String(x || '').slice(0, 2000), https = u => /^https:\/\//.test(String(u || ''));
function blockJson(b) {
  if (b.type === 'text') return { type: 10, content: tx(b.content) || '-' };
  if (b.type === 'sep') return { type: 14, divider: true, spacing: 1 };
  if (b.type === 'image' && https(b.url)) return { type: 12, items: [{ media: { url: b.url } }] };
  if (b.type === 'section' && https(b.url)) return { type: 9, components: [{ type: 10, content: tx(b.content) || '-' }], accessory: { type: 11, media: { url: b.url } } };
  if (b.type === 'section') return { type: 10, content: tx(b.content) || '-' };
  if (b.type === 'buttons') { const it = (b.items || []).filter(x => https(x.url)).slice(0, 5).map(x => ({ type: 2, style: 5, label: String(x.label || 'Abrir').slice(0, 80), url: x.url })); return it.length ? { type: 1, components: it } : null; }
  return null;
}
A.post('/send', wrap(async (req, res) => {
  const b = req.body, err = m => res.status(400).json({ error: m }); if (!/^\d+$/.test(String(b.channel))) return err('Escolha o servidor e o canal.');
  let comps;
  if (b.raw) { try { comps = JSON.parse(b.raw); if (!Array.isArray(comps)) throw 0; } catch { return err('JSON inválido: use uma lista de componentes.'); } }
  else { const kids = (b.blocks || []).map(blockJson).filter(Boolean); if (!kids.length) return err('Adicione ao menos um componente.'); comps = [{ type: 17, accent_color: parseInt(String(b.color || '#ffd23f').replace('#', ''), 16) || 0xffd23f, components: kids }]; }
  try { await dapi('POST', `/channels/${b.channel}/messages`, { flags: 32768, components: comps, allowed_mentions: { parse: [] } }); } catch (e) { return err(e.message); }
  if (b.publish) { const t = (b.blocks || []).filter(x => x.type === 'text' || x.type === 'section').map(x => x.content).join('\n\n'); if (t) run('INSERT INTO posts(kind,title,body,author) VALUES(?,?,?,?)', 'canal', t.split('\n')[0].replace(/[#*_`]/g, '').trim().slice(0, 120) || 'Aviso', t.slice(0, 3000), req.user.roblox_name); }
  log(req.user.roblox_name, 'mensagem_bot', String(b.channel)); res.json({ ok: 1 });
}));

A.post('/image', (req, res) => {
  const b = req.body, m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.data || ''), err = x => res.status(400).json({ error: x }); if (!m) return err('Envie uma imagem PNG, JPG ou WEBP.');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 2.5e6) return err('Imagem acima de 2,5 MB.');
  if (b.target !== 'banner' && !one('SELECT 1 FROM communities WHERE id=?', +b.target)) return err('Divisão inválida.');
  const f = 'img_' + crypto.randomUUID() + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]); fs.writeFileSync(path.join(UP, f), buf);
  if (b.target === 'banner') setS('banner_img', f); else run('UPDATE communities SET img=? WHERE id=?', f, +b.target);
  log(req.user.roblox_name, 'imagem_alterada', String(b.target)); res.json({ file: f });
});
A.put('/communities/:id/recruit', (req, res) => { run('UPDATE communities SET recruit_role=? WHERE id=?', +req.body.role_id || null, +req.params.id); log(req.user.roblox_name, 'recrutamento_config', '#' + req.params.id); res.json({ ok: 1 }); });

A.post('/verif-mode', (req, res) => { setS('verif_mode', req.body.manual ? 'manual' : 'auto'); log(req.user.roblox_name, 'modo_verificacao', req.body.manual ? 'manual' : 'automático'); res.json({ ok: 1 }); });
A.get('/perms', (_q, res) => res.json({ modules: MODS, users: q('SELECT id,roblox_name FROM users WHERE verified=1 ORDER BY roblox_name LIMIT 500'), perms: q('SELECT p.user_id,p.module,u.roblox_name FROM perms p JOIN users u ON u.id=p.user_id ORDER BY u.roblox_name') }));
A.post('/perms', (req, res) => {
  const m = req.body.module, u = one('SELECT * FROM users WHERE id=?', +req.body.user_id); if (!MODS.includes(m) || !u) return res.status(400).json({ error: 'Módulo ou usuário inválido.' });
  if (u.id === req.user.id && !isOwner(req.user)) return res.status(403).json({ error: 'Você não pode alterar as próprias permissões.' });
  if (['loja', 'financeiro'].includes(m) && !isOwner(req.user)) return res.status(403).json({ error: 'Só o dono autoriza acesso à loja e ao financeiro.' });
  if (req.body.on) run('INSERT OR REPLACE INTO perms(user_id,module,granted_by) VALUES(?,?,?)', u.id, m, req.user.roblox_name); else run('DELETE FROM perms WHERE user_id=? AND module=?', u.id, m);
  log(req.user.roblox_name, req.body.on ? 'permissao_concedida' : 'permissao_removida', `${u.roblox_name}: ${m}`); res.json({ ok: 1 });
});

const panelMsg = p => {
  const kids = [], bt = parseEmoji(p.open_emoji);
  if (p.banner) kids.push({ type: 12, items: [{ media: { url: p.banner } }] });
  kids.push({ type: 10, content: `## ${p.title}\n${p.description}`.slice(0, 2000) }); if (p.note) kids.push({ type: 10, content: `-# ${String(p.note).slice(0, 300)}` });
  if (p.kind === 'tickets') {
    const st = schedText(p.schedule);
    if (st) { const on = openNow(p.schedule); kids.push({ type: 14, divider: true, spacing: 1 }, { type: 10, content: `## ⏱️ Horários de atendimento\n${st}` }, { type: 1, components: [{ type: 2, style: on ? 3 : 4, label: on ? 'Aberto agora' : 'Fechado agora', custom_id: 'eb:t:status', disabled: true }] }); }
    const bs = [{ type: 2, style: 3, label: p.button, custom_id: 'eb:t:open:' + p.id, ...(bt ? { emoji: bt } : {}) }]; if (p.faq) bs.push({ type: 2, style: 2, label: 'Dúvidas', custom_id: 'eb:t:faq:' + p.id }); if (p.terms) bs.push({ type: 2, style: 2, label: 'Termos', custom_id: 'eb:t:terms:' + p.id });
    kids.push({ type: 14, divider: true, spacing: 1 }, { type: 1, components: bs });
  } else kids.push({ type: 14, divider: true, spacing: 1 }, { type: 1, components: [{ type: 2, style: 3, label: p.button, custom_id: 'eb:v:start' }] });
  return { flags: 32768, allowed_mentions: { parse: [] }, components: [{ type: 17, accent_color: parseInt(String(p.color || '#ffd23f').replace('#', ''), 16) || 0xffd23f, components: kids }] };
};
const panelOut = p => ({ ...p, schedule: parseSched(p.schedule), cats: q('SELECT * FROM panel_cats WHERE panel_id=? ORDER BY position,id', p.id) });
A.get('/panels', (_q, res) => res.json({ panels: q('SELECT * FROM panels ORDER BY id').map(panelOut), publicKey: !!E.DISCORD_PUBLIC_KEY, endpoint: BASE + '/api/discord/interactions' }));
A.get('/app-emojis', wrap(async (_q, res) => { const me = await dapi('GET', '/users/@me'), r = await dapi('GET', `/applications/${me.id}/emojis`); res.json((r.items || []).map(e => ({ name: e.name, mention: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` }))); }));
A.post('/panels', wrap(async (req, res) => {
  const b = req.body, err = m => res.status(400).json({ error: m }), d = x => /^\d{5,25}$/.test(String(x || '')), tk2 = b.kind === 'tickets'; if (!d(b.guild) || !d(b.channel) || !['tickets', 'verify'].includes(b.kind)) return err('Escolha servidor, canal e tipo do painel.');
  let banner = /^https:\/\//.test(String(b.banner || '')) ? String(b.banner).slice(0, 500) : '';
  if (b.banner_upload) { const f = saveImg(b.banner_upload, 'img_'); if (!f) return err('Banner inválido: use PNG, JPG ou WEBP de até 2 MB.'); banner = `${BASE}/img/${f}`; }
  const sch = tk2 ? cleanSched(b.schedule) : null, p = { guild_id: String(b.guild), kind: b.kind, channel_id: String(b.channel), title: String(b.title || '').trim().slice(0, 100) || (tk2 ? 'Central de Atendimento' : 'Verificação'), description: String(b.description || '').trim().slice(0, 1500) || (tk2 ? 'Clique no botão para abrir um atendimento privado com a equipe.' : 'Clique no botão para verificar a sua conta do Roblox e liberar o servidor.'), button: String(b.button || '').trim().slice(0, 40) || (tk2 ? 'Abrir ticket' : 'Verificar'), color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#ffd23f', staff_role: d(b.staff_role) ? String(b.staff_role) : '', banner, note: String(b.note || '').slice(0, 300), schedule: sch, closed_block: tk2 && b.closed_block && sch ? 1 : 0, faq: tk2 ? String(b.faq || '').slice(0, 1800) : '', terms: tk2 ? String(b.terms || '').slice(0, 1800) : '', open_emoji: String(b.open_emoji || '').slice(0, 80), state: sch ? (openNow(sch) ? 'open' : 'closed') : null };
  const old = one('SELECT * FROM panels WHERE guild_id=? AND kind=?', p.guild_id, p.kind); if (!banner && old && !b.banner_clear) p.banner = old.banner || '';
  run('INSERT INTO panels(guild_id,kind,channel_id,title,description,button,color,staff_role,banner,note,schedule,closed_block,faq,terms,open_emoji,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(guild_id,kind) DO UPDATE SET channel_id=excluded.channel_id,title=excluded.title,description=excluded.description,button=excluded.button,color=excluded.color,staff_role=excluded.staff_role,banner=excluded.banner,note=excluded.note,schedule=excluded.schedule,closed_block=excluded.closed_block,faq=excluded.faq,terms=excluded.terms,open_emoji=excluded.open_emoji,state=excluded.state', p.guild_id, p.kind, p.channel_id, p.title, p.description, p.button, p.color, p.staff_role, p.banner, p.note, p.schedule, p.closed_block, p.faq, p.terms, p.open_emoji, p.state);
  const row = one('SELECT * FROM panels WHERE guild_id=? AND kind=?', p.guild_id, p.kind);
  if (tk2 && Array.isArray(b.cats)) { run('DELETE FROM panel_cats WHERE panel_id=?', row.id); b.cats.slice(0, 25).forEach((c, n) => { const label = String(c.label || '').trim().slice(0, 100); if (label) run('INSERT INTO panel_cats(panel_id,label,descr,emoji,staff_role,channel_id,needs_proof,enabled,position) VALUES(?,?,?,?,?,?,?,?,?)', row.id, label, String(c.descr || '').slice(0, 100), String(c.emoji || '').slice(0, 80), d(c.staff_role) ? String(c.staff_role) : '', d(c.channel_id) ? String(c.channel_id) : '', c.needs_proof ? 1 : 0, c.enabled === false ? 0 : 1, n); }); }
  if (tk2) ensureCats(row);
  let mid = null; try { if (old && old.message_id && old.channel_id === row.channel_id) { try { await dapi('PATCH', `/channels/${row.channel_id}/messages/${old.message_id}`, panelMsg(row)); mid = old.message_id; } catch { mid = null; } } if (!mid) mid = (await dapi('POST', `/channels/${row.channel_id}/messages`, panelMsg(row))).id; } catch (e) { return err(e.message); }
  run('UPDATE panels SET message_id=? WHERE id=?', mid, row.id); log(req.user.roblox_name, 'painel_discord', `${p.kind} em ${p.guild_id}`); res.json({ ok: 1 });
}));
async function tickPanels() { if (!E.DISCORD_BOT_TOKEN) return; for (const p of q("SELECT * FROM panels WHERE kind='tickets' AND schedule IS NOT NULL AND message_id IS NOT NULL")) { const st = openNow(p.schedule) ? 'open' : 'closed'; if (st === p.state) continue; try { await dapi('PATCH', `/channels/${p.channel_id}/messages/${p.message_id}`, panelMsg(p)); run('UPDATE panels SET state=? WHERE id=?', st, p.id); log('sistema', 'painel_horario', `#${p.id}: ${st === 'open' ? 'aberto' : 'fechado'}`); } catch {} } }
setInterval(() => tickPanels().catch(() => {}), 60000); setTimeout(() => tickPanels().catch(() => {}), 5000);
A.delete('/panels/:id', wrap(async (req, res) => { const p = one('SELECT * FROM panels WHERE id=?', +req.params.id); if (!p) return res.sendStatus(404); if (p.message_id) await dapi('DELETE', `/channels/${p.channel_id}/messages/${p.message_id}`).catch(() => {}); run('DELETE FROM panel_cats WHERE panel_id=?', p.id); run('DELETE FROM panels WHERE id=?', p.id); log(req.user.roblox_name, 'painel_removido', p.kind); res.json({ ok: 1 }); }));

const GW = { status: 'desligado', since: null, error: null, ws: null, seq: null, sid: null, resume: null, hb: null };
function gwStart() {
  if (!E.DISCORD_BOT_TOKEN) { GW.status = 'sem token'; return; } if (E.BOT_ONLINE === '0') { GW.status = 'desligado'; return; } if (typeof WebSocket === 'undefined') { GW.status = 'indisponível (use Node 22+)'; return; }
  let ws, ack = true; try { ws = new WebSocket((GW.resume || 'wss://gateway.discord.gg') + '/?v=10&encoding=json'); } catch (e) { GW.error = e.message; clearTimeout(GW.rt); GW.rt = setTimeout(gwStart, 15000); return; }
  GW.ws = ws; GW.status = 'conectando'; const send = o => { try { ws.send(JSON.stringify(o)); } catch {} };
  ws.onmessage = ev => {
    if (GW.ws !== ws) return; let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.s != null) GW.seq = m.s;
    if (m.op === 10) {
      clearInterval(GW.hb); ack = true; GW.hb = setInterval(() => { if (!ack) return ws.close(4000); ack = false; send({ op: 1, d: GW.seq }); }, m.d.heartbeat_interval);
      if (GW.sid) send({ op: 6, d: { token: E.DISCORD_BOT_TOKEN, session_id: GW.sid, seq: GW.seq } });
      else send({ op: 2, d: { token: E.DISCORD_BOT_TOKEN, intents: 0, properties: { os: 'linux', browser: 'eb-site', device: 'eb-site' }, presence: { status: 'online', afk: false, activities: [{ name: 'EB do YUNO', type: 3 }] } } });
    } else if (m.op === 11) ack = true; else if (m.op === 1) send({ op: 1, d: GW.seq }); else if (m.op === 7) ws.close(4000);
    else if (m.op === 9) { if (!m.d) { GW.sid = null; GW.seq = null; } setTimeout(() => ws.close(4000), 1500); }
    else if (m.t === 'READY') { GW.sid = m.d.session_id; GW.resume = m.d.resume_gateway_url; GW.status = 'online'; GW.since = Date.now(); GW.error = null; } else if (m.t === 'RESUMED') GW.status = 'online';
  };
  ws.onclose = ev => { if (GW.ws !== ws) return; clearInterval(GW.hb); if ([4004, 4010, 4011, 4012, 4013, 4014].includes(ev.code)) { GW.status = 'erro'; GW.error = `O Discord recusou a conexão (código ${ev.code}). Confira o token do bot.`; return; } if ([4007, 4009].includes(ev.code)) { GW.sid = null; GW.seq = null; } GW.status = 'reconectando'; clearTimeout(GW.rt); GW.rt = setTimeout(gwStart, 5000); };
  ws.onerror = () => { GW.error = 'Falha de conexão com o Discord.'; };
}
setTimeout(gwStart, 2000);
A.post('/app-emojis/sync', wrap(async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 60) : [], me = await dapi('GET', '/users/@me'), have = new Set(((await dapi('GET', `/applications/${me.id}/emojis`)).items || []).map(e => e.name)); let created = 0, skipped = 0; const errors = [];
  for (const it of items) { const name = String(it.name || ''), m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(it.data || ''); if (!/^eb_[a-z0-9_]{2,28}$/.test(name) || !m || m[1].length > 340000) { errors.push(name + ': inválido'); continue; } if (have.has(name)) { skipped++; continue; } try { await dapi('POST', `/applications/${me.id}/emojis`, { name, image: it.data }); created++; } catch (e) { errors.push(name + ': ' + e.message.slice(0, 60)); } }
  log(req.user.roblox_name, 'emojis_discord', `${created} criados`); res.json({ created, skipped, errors });
}));

const AA = { last: null, accepted: 0, error: null };
async function autoAccept() {
  if (!E.ROBLOX_API_KEY || E.AUTO_ACCEPT === '0') return; const c = one('SELECT * FROM communities WHERE is_main=1 AND active=1'); if (!c) return; AA.last = Date.now();
  try {
    const r = await fetch(`https://apis.roblox.com/cloud/v2/groups/${c.group_id}/join-requests?maxPageSize=25`, { headers: { 'x-api-key': E.ROBLOX_API_KEY } }); if (!r.ok) { AA.error = `Roblox respondeu ${r.status} ao listar os pedidos`; return; } AA.error = null;
    for (const jr of ((await r.json()).groupJoinRequests || []).slice(0, 25)) {
      const uid = +String(jr.user || '').split('/').pop(); if (!uid || one('SELECT 1 FROM users WHERE roblox_id=? AND blocked=1', uid)) continue;
      const a = await fetch(`https://apis.roblox.com/cloud/v2/groups/${c.group_id}/join-requests/${String(jr.path || '').split('/').pop() || uid}:accept`, { method: 'POST', headers: { 'x-api-key': E.ROBLOX_API_KEY, 'content-type': 'application/json' }, body: '{}' });
      if (!a.ok) { AA.error = `Roblox respondeu ${a.status} ao aceitar`; continue; }
      let st = 'concluida', msg = 'Aceito automaticamente pelo bot.'; if (c.recruit_role) { const r2 = await applyRank(c.group_id, uid, c.recruit_role); if (r2[0] === 'falhou') msg += ' (cargo de recruta não aplicado)'; }
      const t = await jget(`https://users.roblox.com/v1/users/${uid}`).catch(() => null), nick = t?.name || String(uid), rn = one('SELECT name FROM ranks WHERE community_id=? AND role_id=?', c.id, c.recruit_role)?.name || 'Membro';
      addReq(c, { id: 0 }, nick, uid, { name: 'Sem grupo' }, { name: rn, role_id: c.recruit_role || 0 }, 'Aceite automático', '', st, msg, 'Bot (automático)'); AA.accepted++; log('Bot', 'aceite_automatico', `${nick} em ${c.name}`); notify(`🪖 **${nick}** foi aceito automaticamente em **${c.name}**.`);
    }
  } catch (e) { AA.error = String(e.message).slice(0, 120); }
}
setInterval(() => autoAccept().catch(() => {}), 60000); setTimeout(() => autoAccept().catch(() => {}), 8000);
A.get('/sectors', (_q, res) => res.json(Object.keys(SECTORS).map(id => ({ id, name: SECTORS[id].name, nicks: q('SELECT nick FROM sector_nicks WHERE sector=? ORDER BY nick', id).map(x => x.nick) }))));
A.post('/sectors/nick', (req, res) => {
  const id = req.body.sector, nick = String(req.body.nick || '').trim(); if (!SECTORS[id] || !/^\w{3,20}$/.test(nick)) return res.status(400).json({ error: 'Setor ou nick inválido.' });
  if (req.body.on) run('INSERT OR REPLACE INTO sector_nicks(sector,nick,added_by) VALUES(?,?,?)', id, nick, req.user.roblox_name); else run('DELETE FROM sector_nicks WHERE sector=? AND nick=? COLLATE NOCASE', id, nick);
  log(req.user.roblox_name, req.body.on ? 'setor_nick_adicionado' : 'setor_nick_removido', `${id}: ${nick}`); res.json({ ok: 1 });
});

A.get('/doc-roles', (_q, res) => res.json(q('SELECT guild_id,role_id FROM doc_roles ORDER BY guild_id')));
A.post('/doc-roles', (req, res) => { const g = String(req.body.guild || ''), r = String(req.body.role || ''); if (!/^\d{5,25}$/.test(g) || !/^\d{5,25}$/.test(r)) return res.status(400).json({ error: 'Servidor ou cargo inválido.' }); if (req.body.on) run('INSERT OR IGNORE INTO doc_roles(guild_id,role_id) VALUES(?,?)', g, r); else run('DELETE FROM doc_roles WHERE guild_id=? AND role_id=?', g, r); rcache.clear(); log(req.user.roblox_name, req.body.on ? 'cargo_documentos_add' : 'cargo_documentos_remove', `${g}:${r}`); res.json({ ok: 1 }); });

const LASTI = { at: null }, PBUSY = new Set();
async function probe(name, url, o = {}) { const t = Date.now(); try { const r = await fetch(url, { ...o, signal: AbortSignal.timeout(9000) }), raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch {} return { name, ok: r.ok, status: r.status, ms: Date.now() - t, json: j, body: raw.slice(0, 140) }; } catch (e) { return { name, ok: false, status: 0, ms: Date.now() - t, json: null, body: String(e.message).slice(0, 140) }; } }
const line = (label, ok, detail) => ({ label, ok: !!ok, detail: String(detail) }), hint = (r, msgs) => r.ok ? `ok · ${r.ms} ms` : `HTTP ${r.status || 'sem resposta'}${msgs && msgs[r.status] ? ' — ' + msgs[r.status] : ''}${r.body ? ' · ' + r.body : ''}`;
const INTS = {
  db: { name: 'Banco de dados', run: async () => [line('SQLite', true, `${one('SELECT COUNT(*) n FROM users').n} usuários · ${one('SELECT COUNT(*) n FROM requests').n} registros · ${one('SELECT COUNT(*) n FROM tickets').n} tickets`)] },
  discord: { name: 'Bot do Discord', run: async () => {
    if (!E.DISCORD_BOT_TOKEN) return [line('Token do bot', false, 'Variável DISCORD_BOT_TOKEN ausente.')];
    const me = await probe('me', 'https://discord.com/api/v10/users/@me', { headers: { Authorization: 'Bot ' + E.DISCORD_BOT_TOKEN } }), g = await probe('g', 'https://discord.com/api/v10/users/@me/guilds', { headers: { Authorization: 'Bot ' + E.DISCORD_BOT_TOKEN } });
    return [line('Token do bot (API do Discord)', me.ok, me.ok ? `bot "${me.json && me.json.username}" · ${me.ms} ms` : hint(me, { 401: 'token inválido ou resetado' })), line('Servidores onde o bot está', g.ok, g.ok ? `${(g.json || []).length} servidor(es)` : hint(g)), line('Presença online (gateway)', GW.status === 'online', GW.status + (GW.error ? ' — ' + GW.error : ''))]; } },
  interactions: { name: 'Interações do Discord (botões)', run: async () => [line('Chave pública (DISCORD_PUBLIC_KEY)', /^[0-9a-f]{64}$/i.test(E.DISCORD_PUBLIC_KEY || ''), E.DISCORD_PUBLIC_KEY ? (/^[0-9a-f]{64}$/i.test(E.DISCORD_PUBLIC_KEY) ? 'formato válido' : 'formato inválido: deve ter 64 caracteres hexadecimais') : 'ausente'), line('Endereço para colar no Developer Portal', true, BASE + '/api/discord/interactions'), line('Última interação recebida do Discord', !!LASTI.at, LASTI.at ? new Date(LASTI.at).toLocaleString('pt-BR') : 'nenhuma ainda — cole o endereço em "Interactions Endpoint URL" e clique em um botão de painel')] },
  discord_oauth: { name: 'Login do Discord (OAuth2)', run: async () => [line('Client ID', /^\d{17,20}$/.test(E.DISCORD_CLIENT_ID || ''), E.DISCORD_CLIENT_ID ? 'formato ' + (/^\d{17,20}$/.test(E.DISCORD_CLIENT_ID) ? 'válido' : 'inválido (só números, 17 a 20 dígitos)') : 'DISCORD_CLIENT_ID ausente'), line('Client Secret', !!E.DISCORD_CLIENT_SECRET, E.DISCORD_CLIENT_SECRET ? 'definido' : 'ausente'), line('Redirect a cadastrar no Discord', true, BASE + '/auth/callback')] },
  roblox_public: { name: 'Roblox — API pública', run: async () => {
    const u = await probe('u', rbx('https://users.roblox.com/v1/users/1')), n = await probe('n', rbx('https://users.roblox.com/v1/usernames/users'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernames: ['Roblox'], excludeBannedUsers: true }) }), s = await probe('s', rbx('https://users.roblox.com/v1/users/1/status')), t = await probe('t', rbx('https://thumbnails.roblox.com/v1/users/avatar-bust?userIds=1&size=150x150&format=Png')), gr = await probe('g', rbx('https://groups.roblox.com/v2/users/1/groups/roles'));
    return [line('Dados do usuário e bio (users.roblox.com)', u.ok && u.json && typeof u.json.description === 'string', u.ok ? (typeof (u.json || {}).description === 'string' ? `bio disponível · ${u.ms} ms` : 'respondeu, mas SEM o campo de bio (o Roblox não entrega a bio pela API)') : hint(u, { 403: 'bloqueado para o IP do servidor', 429: 'limite de requisições' })), line('Busca por nick', n.ok && n.json && n.json.data && n.json.data.length, hint(n)), line('Status do perfil (alternativa à bio)', s.ok, s.ok ? `ok · ${s.ms} ms` : hint(s)), line('Foto do avatar', t.ok, hint(t)), line('Grupos do usuário', gr.ok, hint(gr)), line('Atalho de proxy (ROBLOX_PROXY)', true, E.ROBLOX_PROXY ? 'ativo: ' + E.ROBLOX_PROXY : 'desligado (acesso direto ao roblox.com)')]; } },
  roblox_oauth: { name: 'Roblox — login oficial (OAuth)', run: async () => { const w = await probe('w', 'https://apis.roblox.com/oauth/.well-known/openid-configuration'); return [line('Client ID e Secret', !!(E.ROBLOX_CLIENT_ID && E.ROBLOX_CLIENT_SECRET), E.ROBLOX_CLIENT_ID && E.ROBLOX_CLIENT_SECRET ? 'definidos' : 'ROBLOX_CLIENT_ID / ROBLOX_CLIENT_SECRET ausentes'), line('Servidor de login do Roblox', w.ok, w.ok ? `alcançável · ${w.ms} ms` : hint(w)), line('Redirect a cadastrar no Roblox', true, BASE + '/auth/roblox/callback')]; } },
  roblox_cloud: { name: 'Roblox — Open Cloud (grupo)', run: async () => {
    if (!E.ROBLOX_API_KEY) return [line('ROBLOX_API_KEY', false, 'Variável ausente: sem ela o site não aceita, promove nem recruta.')];
    const c = one('SELECT * FROM communities WHERE is_main=1 AND active=1'); if (!c) return [line('Comunidade principal', false, 'Nenhuma comunidade principal ativa cadastrada.')];
    const H = { 'x-api-key': E.ROBLOX_API_KEY }, g = await probe('g', `https://apis.roblox.com/cloud/v2/groups/${c.group_id}`, { headers: H }), jr = await probe('j', `https://apis.roblox.com/cloud/v2/groups/${c.group_id}/join-requests?maxPageSize=1`, { headers: H }), m = await probe('m', `https://apis.roblox.com/cloud/v2/groups/${c.group_id}/memberships?maxPageSize=1`, { headers: H }), M = { 401: 'chave inválida ou expirada', 403: 'a chave não tem permissão neste grupo', 404: 'grupo não encontrado (confira o ID)' };
    return [line(`Grupo "${c.name}" (${c.group_id})`, g.ok, hint(g, M)), line('Ler pedidos de entrada (aceite automático)', jr.ok, hint(jr, M)), line('Ler membros e cargos (promoções)', m.ok, hint(m, M)), line('Aceite automático', E.AUTO_ACCEPT === '0' || !AA.error, E.AUTO_ACCEPT === '0' ? 'desligado (AUTO_ACCEPT=0)' : AA.last ? `último ciclo ${new Date(AA.last).toLocaleString('pt-BR')} · ${AA.accepted} aceito(s)${AA.error ? ' · erro: ' + AA.error : ''}` : 'ainda não rodou (roda a cada minuto)')]; } },
  scheduler: { name: 'Rotinas automáticas', run: async () => [line('Aceite automático', E.AUTO_ACCEPT !== '0' && !!E.ROBLOX_API_KEY, E.AUTO_ACCEPT === '0' ? 'desligado (AUTO_ACCEPT=0)' : E.ROBLOX_API_KEY ? 'ligado' : 'precisa da ROBLOX_API_KEY'), line('Horário dos painéis de atendimento', true, 'a cada minuto'), line('Rotinas de permissões do Discord', true, `${one("SELECT COUNT(*) n FROM perm_sched WHERE enabled=1").n} ativa(s) · ${one("SELECT COUNT(*) n FROM perm_sched WHERE state='restricted'").n} em restrição agora`)] },
};
A.get('/integrations', (_q, res) => res.json(Object.entries(INTS).map(([id, v]) => ({ id, name: v.name, last: parseSched(getS('int_' + id)) }))));
A.post('/integrations/:id/test', wrap(async (req, res) => { const it = INTS[req.params.id]; if (!it) return res.sendStatus(404); let lines; try { lines = await it.run(); } catch (e) { lines = [line('Falha ao testar', false, e.message)]; } const out = { ok: lines.every(l => l.ok), lines, at: Date.now() }; setS('int_' + req.params.id, JSON.stringify(out)); log(req.user.roblox_name, 'teste_integracao', `${req.params.id}: ${out.ok ? 'ok' : 'com problemas'}`); res.json({ id: req.params.id, name: it.name, ...out }); }));
const PERMS = { SEND_MESSAGES: 0x800n, SEND_MESSAGES_IN_THREADS: 0x4000000000n, ADD_REACTIONS: 0x40n, ATTACH_FILES: 0x8000n, EMBED_LINKS: 0x4000n, MENTION_EVERYONE: 0x20000n, USE_EXTERNAL_EMOJIS: 0x40000n, CREATE_PUBLIC_THREADS: 0x800000000n, CREATE_INSTANT_INVITE: 0x1n, CONNECT: 0x100000n, SPEAK: 0x200000n };
const spDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()), maskOf = ns => ns.reduce((m, n) => m | (PERMS[n] || 0n), 0n), inWin = (now, a, b) => a < b ? now >= a && now < b : now >= a || now < b;
const plog = (id, action, ok, detail, by) => run('INSERT INTO perm_log(sched_id,action,ok,detail,by_nick) VALUES(?,?,?,?,?)', id, action, ok ? 1 : 0, String(detail).slice(0, 500), by || 'automático');
async function permRun(s, action, by) {
  if (PBUSY.has(s.id)) return { ok: false, detail: 'Já há uma execução em andamento.' }; PBUSY.add(s.id);
  try {
    s = one('SELECT * FROM perm_sched WHERE id=?', s.id); const roles = JSON.parse(s.roles), mask = maskOf(JSON.parse(s.perms)), out = [], all = await dapi('GET', `/guilds/${s.guild_id}/roles`);
    if (action === 'restrict') {
      if (s.state === 'restricted') return { ok: true, detail: 'Já estava restrito.' }; const saved = {};
      for (const rid of roles) { const r = all.find(x => x.id === rid); if (!r) { out.push(`${rid}: cargo não existe`); continue; } const cur = BigInt(r.permissions);
        if (r.managed || (cur & 0x8n)) { out.push(`${r.name}: ignorado (cargo administrativo ou de bot)`); continue; } const ch = cur & mask; if (!ch) { out.push(`${r.name}: nada a restringir`); continue; }
        try { await dapi('PATCH', `/guilds/${s.guild_id}/roles/${rid}`, { permissions: (cur & ~mask).toString() }); saved[rid] = ch.toString(); out.push(`${r.name}: restringido`); } catch (e) { out.push(`${r.name}: falhou (${e.message.slice(0, 60)})`); } }
      run("UPDATE perm_sched SET state='restricted',saved=?,last_restrict=? WHERE id=?", JSON.stringify(saved), spDate(), s.id);
    } else {
      if (s.state !== 'restricted') return { ok: true, detail: 'Já estava normal.' }; const saved = JSON.parse(s.saved || '{}'), left = {};
      for (const rid of Object.keys(saved)) { const r = all.find(x => x.id === rid); if (!r) { out.push(`${rid}: cargo não existe mais`); continue; } try { await dapi('PATCH', `/guilds/${s.guild_id}/roles/${rid}`, { permissions: (BigInt(r.permissions) | BigInt(saved[rid])).toString() }); out.push(`${r.name}: restaurado`); } catch (e) { left[rid] = saved[rid]; out.push(`${r.name}: FALHA ao restaurar (${e.message.slice(0, 60)})`); } }
      if (Object.keys(left).length) run('UPDATE perm_sched SET saved=?,fails=fails+1 WHERE id=?', JSON.stringify(left), s.id); else run("UPDATE perm_sched SET state='normal',saved=NULL,last_restore=?,fails=0 WHERE id=?", spDate(), s.id);
    }
    const ok = !out.some(x => /FALHA|falhou/.test(x)); plog(s.id, action, ok, out.join(' · '), by); log(by || 'Bot', 'permissoes_' + action, `#${s.id} ${ok ? 'ok' : 'com falhas'}`);
    notify(`${action === 'restrict' ? '🔒' : '🔓'} Rotina de permissões #${s.id}: **${action === 'restrict' ? 'restrição' : 'restauração'}** ${ok ? 'concluída' : 'concluída com falhas (nova tentativa automática)'}.\n${out.join('\n')}`.slice(0, 1900)); return { ok, detail: out.join(' · ') };
  } catch (e) { plog(s.id, action, false, e.message, by); return { ok: false, detail: e.message }; } finally { PBUSY.delete(s.id); }
}
async function permTick() {
  const n = spNow(), today = spDate();
  for (const s of q("SELECT * FROM perm_sched WHERE enabled=1 OR state='restricted'")) {
    if (!s.enabled) { await permRun(s, 'restore'); continue; } const a = hm(s.restrict_at), b = hm(s.restore_at); if (a === null || b === null) continue; const win = inWin(n.min, a, b);
    if (s.state === 'restricted') { if (!win) await permRun(s, 'restore'); } else if (win && JSON.parse(s.days || '[]').includes(n.dow) && s.last_restrict !== today) await permRun(s, 'restrict');
  }
}
setInterval(() => permTick().catch(() => {}), 30000); setTimeout(() => permTick().catch(() => {}), 6000);
A.get('/perm-sched', (_q, res) => res.json({ allowed: Object.keys(PERMS), list: q('SELECT * FROM perm_sched ORDER BY id').map(s => ({ ...s, roles: JSON.parse(s.roles), perms: JSON.parse(s.perms), days: JSON.parse(s.days), saved: undefined })), log: q('SELECT * FROM perm_log ORDER BY id DESC LIMIT 30') }));
A.post('/perm-sched', (req, res) => {
  const b = req.body, err = m => res.status(400).json({ error: m }), roles = [...new Set((b.roles || []).map(String))].filter(r => /^\d{5,25}$/.test(r)).slice(0, 10), perms = (b.perms || []).filter(p => PERMS[p]), days = [...new Set((b.days || []).map(Number))].filter(d => d >= 0 && d <= 6);
  if (!/^\d{5,25}$/.test(String(b.guild || ''))) return err('Escolha o servidor.'); if (!roles.length) return err('Escolha ao menos um cargo.'); if (!perms.length) return err('Escolha ao menos uma permissão.'); if (!days.length) return err('Escolha ao menos um dia.');
  if (hm(b.restrict) === null || hm(b.restore) === null || hm(b.restrict) === hm(b.restore)) return err('Horários inválidos (use HH:MM e horários diferentes).');
  if (b.id) { const o = one('SELECT * FROM perm_sched WHERE id=?', +b.id); if (!o) return res.sendStatus(404); if (o.state === 'restricted') return err('Rotina em restrição agora: restaure antes de editar.'); run('UPDATE perm_sched SET guild_id=?,roles=?,perms=?,days=?,restrict_at=?,restore_at=?,enabled=? WHERE id=?', String(b.guild), JSON.stringify(roles), JSON.stringify(perms), JSON.stringify(days), b.restrict, b.restore, b.enabled === false ? 0 : 1, o.id); }
  else run('INSERT INTO perm_sched(guild_id,roles,perms,days,restrict_at,restore_at,enabled) VALUES(?,?,?,?,?,?,?)', String(b.guild), JSON.stringify(roles), JSON.stringify(perms), JSON.stringify(days), b.restrict, b.restore, b.enabled === false ? 0 : 1);
  log(req.user.roblox_name, 'rotina_permissoes_salva', `${String(b.guild)}: ${perms.join(',')}`); res.json({ ok: 1 });
});
A.post('/perm-sched/:id/run', wrap(async (req, res) => { const s = one('SELECT * FROM perm_sched WHERE id=?', +req.params.id); if (!s) return res.sendStatus(404); if (!['restrict', 'restore'].includes(req.body.action)) return res.status(400).json({ error: 'Ação inválida.' }); res.json(await permRun(s, req.body.action, req.user.roblox_name)); }));
A.delete('/perm-sched/:id', (req, res) => { const s = one('SELECT * FROM perm_sched WHERE id=?', +req.params.id); if (!s) return res.sendStatus(404); if (s.state === 'restricted') return res.status(400).json({ error: 'Rotina em restrição agora: restaure antes de remover.' }); run('DELETE FROM perm_sched WHERE id=?', s.id); log(req.user.roblox_name, 'rotina_permissoes_removida', '#' + s.id); res.json({ ok: 1 }); });

app.use(express.static(path.join(__dirname, 'public')));
app.listen(+E.PORT || 3000, () => console.log('EB do YUNO rodando em ' + BASE));