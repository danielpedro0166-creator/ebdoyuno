const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch {}
const E = process.env; for (const k of Object.keys(E)) E[k] = String(E[k]).trim().replace(/^["'](.*)["']$/, '$1');
const BASE = (E.RAILWAY_PUBLIC_DOMAIN ? `https://${E.RAILWAY_PUBLIC_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '')}` : E.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const DATA_DIR = path.resolve(E.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const UP = path.join(DATA_DIR, 'uploads'); fs.mkdirSync(UP, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'eb.db'));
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
  const c = one('SELECT cdp_minutes m FROM communities WHERE id=?', cid); if (!c || !c.m) return 0;
  const l = one("SELECT MAX(CAST(strftime('%s',created_at) AS INTEGER)) t FROM requests WHERE target_roblox_id=? AND community_id=? AND status IN ('concluida','registrada')", rid, cid).t || 0;
  const f = one('SELECT MAX(at) t FROM cdp_free WHERE roblox_id=? AND community_id=?', rid, cid).t || 0;
  return f >= l ? 0 : Math.max(0, l + c.m * 60 - Math.floor(Date.now() / 1000));
};
db.exec('CREATE TABLE IF NOT EXISTS guild_cfg(guild_id TEXT PRIMARY KEY, verified_role TEXT, unverified_role TEXT, nick INTEGER DEFAULT 1)');
// ---------- helpers ----------
const jget = async (u, o) => { const r = await fetch(u, o); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const robloxByName = async n => (await jget('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernames: [n], excludeBannedUsers: true }) })).data[0];
const robloxBio = async id => (await jget(`https://users.roblox.com/v1/users/${id}`)).description || '';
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
  run('DELETE FROM ranks WHERE community_id=?', cid);
  roles.forEach((r, i) => run('INSERT INTO ranks(community_id,name,role_id,rank_number,position) VALUES(?,?,?,?,?)', cid, r.name, r.id, r.rank, i));
}
const words = s => s.trim().split(/\s+/).filter(Boolean).length;
const rl = new Map(); const limited = (k, n, ms) => { const t = Date.now(), a = (rl.get(k) || []).filter(x => t - x < ms); a.push(t); rl.set(k, a); return a.length > n; };

// ---------- app / auth ----------
const app = express(); app.set('trust proxy', 1); app.use(express.json({ limit: '7mb' }));
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(x => x[0]));
const setSess = (res, uid) => { const t = crypto.randomBytes(32).toString('hex'); run('INSERT INTO sessions VALUES(?,?,?)', t, uid, Date.now() + 7 * 864e5); res.setHeader('Set-Cookie', `s=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${BASE.startsWith('https') ? '; Secure' : ''}`); };
app.use((req, _res, next) => { const s = one('SELECT * FROM sessions WHERE token=? AND expires>?', cookies(req).s || '', Date.now()); req.user = s ? one('SELECT * FROM users WHERE id=?', s.user_id) : null; next(); });
const needLogin = (q, r, n) => !q.user ? r.status(401).json({ error: 'Verifique sua conta pelo Roblox.' }) : q.user.blocked ? r.status(403).json({ error: 'Usuário bloqueado.' }) : n();
const needVerified = (q, r, n) => needLogin(q, r, () => q.user.verified ? n() : r.status(403).json({ error: 'Verifique sua conta primeiro.' }));
const needAdmin = (q, r, n) => needVerified(q, r, () => q.user.is_admin ? n() : r.status(403).json({ error: 'Apenas administradores.' }));
const wrap = f => (q, r) => f(q, r).catch(e => { console.error(e); r.status(500).json({ error: 'Erro interno ou falha ao consultar Roblox/Discord.' }); });

app.post('/api/logout', (req, res) => { run('DELETE FROM sessions WHERE token=?', cookies(req).s || ''); res.json({ ok: 1 }); });
app.get('/api/me', (req, res) => res.json(req.user ? { id: req.user.id, roblox: req.user.roblox_name, discord: req.user.discord_name || null, verified: !!req.user.verified, admin: !!req.user.is_admin, blocked: !!req.user.blocked } : null));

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
  if (!(await robloxBio(c.roblox_id)).includes(c.code)) return res.status(400).json({ error: 'Código não encontrado na bio do Roblox.' });
  run('UPDATE codes SET used=1 WHERE code=?', c.code);
  const adm = (E.ADMIN_ROBLOX_NAMES || '').toLowerCase().split(',').map(x => x.trim()).includes(c.roblox_name.toLowerCase()) ? 1 : 0;
  let u = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id);
  if (!u) { run('INSERT INTO users(roblox_id,roblox_name,verified,is_admin) VALUES(?,?,1,?)', c.roblox_id, c.roblox_name, adm); u = one('SELECT * FROM users WHERE roblox_id=?', c.roblox_id); }
  else run('UPDATE users SET roblox_name=?,verified=1,is_admin=MAX(is_admin,?) WHERE id=?', c.roblox_name, adm, u.id);
  if (u.blocked) return res.status(403).json({ error: 'Usuário bloqueado.' });
  setSess(res, u.id); log(c.roblox_name, 'login', 'verificação por bio'); res.json({ ok: 1 });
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
  let prize = c.prize || 'Prêmio';
  if (c.kind === 'promocao') {
    const com = one('SELECT * FROM communities WHERE id=?', c.community_id), role = com && await robloxRole(U.roblox_id, com.group_id);
    if (!role) return err('Você não faz parte da comunidade deste código.');
    const [cur, nxt] = nextRank(com.id, role.id); if (!cur || !nxt) return err('Você não tem próxima patente disponível.');
    const [st, msg] = await applyRank(com.group_id, U.roblox_id, nxt.role_id);
    if (st !== 'concluida') return err('Não foi possível aplicar a patente agora: ' + msg);
    addReq(com, U, U.roblox_name, U.roblox_id, cur, nxt, 'Resgate de código', '', st, msg, 'Código ' + c.code);
    prize = `Promoção: ${cur.name} → ${nxt.name} (${com.name})`;
  }
  run('INSERT INTO redemptions(code,user_id,nick,prize) VALUES(?,?,?,?)', c.code, U.id, U.roblox_name, prize); run('UPDATE rcodes SET uses=uses+1 WHERE code=?', c.code);
  log(U.roblox_name, 'codigo_resgatado', c.code); notify(`🎟️ **${U.roblox_name}** resgatou um código: ${prize}`); res.json({ prize });
}));
app.get('/api/codes/info', needVerified, (req, res) => res.json({ mine: q('SELECT prize,at FROM redemptions WHERE user_id=? ORDER BY id DESC LIMIT 20', req.user.id), recent: q('SELECT nick,prize,at FROM redemptions ORDER BY id DESC LIMIT 10'), live: one('SELECT COUNT(*) n FROM rcodes WHERE active=1 AND uses<max_uses AND (expires=0 OR expires>?)', Date.now()).n }));

app.get('/api/profile', needVerified, wrap(async (req, res) => {
  const U = req.user, p = one('SELECT * FROM profiles WHERE user_id=?', U.id) || {}; let img = null;
  try { img = (await jget(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${U.roblox_id}&size=150x150&format=Png`)).data[0]?.imageUrl; } catch {}
  const divs = []; for (const c of q('SELECT * FROM communities WHERE active=1 ORDER BY is_main DESC,id')) { const r = await robloxRole(U.roblox_id, c.group_id).catch(() => null); if (r) divs.push({ name: c.name, rank: r.name, next: nextRank(c.id, r.id)[1]?.name || null }); }
  const f = p.frame ? one('SELECT css FROM shop WHERE id=?', p.frame) : null;
  res.json({ nick: U.roblox_name, display: p.display_name || U.roblox_name, bio: p.bio || '', img, divs, frame: p.frame || null, frameCss: f?.css || '', coins: bal(U.id), frames: q("SELECT s.id,s.name FROM purchases p JOIN shop s ON s.id=p.item_id WHERE p.user_id=? AND s.kind='frame'", U.id) });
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
  res.json(q('SELECT * FROM communities WHERE active=1 AND cdp_minutes>0 ORDER BY is_main DESC,id').map(c => ({ id: c.id, name: c.name, minutes: c.cdp_minutes, mine: cdpLeft(req.user.roblox_id, c.id),
    list: q("SELECT target_roblox_id rid,target_nick nick,new_rank rank FROM requests WHERE community_id=? AND status IN ('concluida','registrada') AND CAST(strftime('%s',created_at) AS INTEGER)>? GROUP BY target_roblox_id", c.id, now - c.cdp_minutes * 60).map(r => ({ nick: r.nick, rank: r.rank, left: cdpLeft(r.rid, c.id) })).filter(r => r.left > 0).sort((a, b) => a.left - b.left) })));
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
    if (one('SELECT 1 FROM users WHERE discord_id=? AND id<>?', d.id, req.user.id)) return res.status(409).send(page('Discord já vinculado', '<p>Este Discord já está vinculado a outra conta do site.</p>'));
    run('UPDATE users SET discord_id=?,discord_name=? WHERE id=?', d.id, d.username, req.user.id);
    await syncMember({ ...req.user, discord_id: d.id }).catch(() => {}); log(req.user.roblox_name, 'discord_vinculado', d.username); res.redirect('/');
  } catch (e) { res.status(500).send(page('Erro ao vincular o Discord', `<p>${esc(e.message)}</p>`)); }
});
app.post('/api/discord/sync', needVerified, wrap(async (req, res) => { if (!req.user.discord_id) return res.status(400).json({ error: 'Vincule seu Discord primeiro.' }); res.json({ results: await syncMember(req.user) }); }));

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
  l.forEach((r, i) => run('INSERT INTO ranks(community_id,name,role_id,rank_number,position) VALUES(?,?,?,?,?)', +req.params.id, String(r.name).slice(0, 60), +r.role_id, +r.rank_number || 0, i));
  log(req.user.roblox_name, 'hierarquia_editada', '#' + req.params.id); res.json({ ok: 1 });
});
A.get('/audit', (_q, res) => res.json(q('SELECT * FROM audit ORDER BY id DESC LIMIT 200')));
A.get('/users', (_q, res) => res.json(q('SELECT id,discord_name,roblox_name,verified,is_admin,blocked,created_at FROM users ORDER BY id DESC LIMIT 300')));
A.post('/users/:id/block', (req, res) => { run('UPDATE users SET blocked=? WHERE id=? AND is_admin=0', req.body.blocked ? 1 : 0, +req.params.id); log(req.user.roblox_name, req.body.blocked ? 'bloqueio' : 'desbloqueio', '#' + req.params.id); res.json({ ok: 1 }); });

A.post('/codes', (req, res) => {
  const b = req.body, kind = b.kind === 'promocao' ? 'promocao' : 'texto';
  if (kind === 'promocao' && !one('SELECT 1 FROM communities WHERE id=?', +b.community_id)) return res.status(400).json({ error: 'Escolha a comunidade.' });
  if (kind === 'texto' && !String(b.prize || '').trim()) return res.status(400).json({ error: 'Informe o prêmio.' });
  const code = norm(b.code) || crypto.randomBytes(5).toString('hex').toUpperCase(); if (one('SELECT 1 FROM rcodes WHERE code=?', code)) return res.status(409).json({ error: 'Código já existe.' });
  run('INSERT INTO rcodes(code,kind,community_id,prize,max_uses,expires,created_by) VALUES(?,?,?,?,?,?,?)', code, kind, +b.community_id || null, String(b.prize || '').slice(0, 120), Math.max(1, +b.max_uses || 1), +b.hours > 0 ? Date.now() + b.hours * 36e5 : 0, req.user.roblox_name);
  log(req.user.roblox_name, 'codigo_criado', code); res.json({ code });
});
A.get('/codes', (_q, res) => res.json(q('SELECT * FROM rcodes ORDER BY created_at DESC LIMIT 100')));
A.post('/codes/:code/off', (req, res) => { run('UPDATE rcodes SET active=0 WHERE code=?', req.params.code); res.json({ ok: 1 }); });

A.get('/bot', wrap(async (_q, res) => { const me = E.DISCORD_BOT_TOKEN ? await discord('GET', '/users/@me') : null; res.json({ hasToken: !!E.DISCORD_BOT_TOKEN, botName: me?.username || null, log: getS('log_channel') || E.DISCORD_LOG_CHANNEL_ID || '', announce: getS('announce_channel') || '', store: getS('store_open') === '1' }); }));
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

app.use(express.static(path.join(__dirname, 'public')));
app.listen(+E.PORT || 3000, () => console.log('EB do YUNO rodando em ' + BASE));