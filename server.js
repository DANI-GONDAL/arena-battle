import http from 'http';
import fs from 'fs';
import { WebSocketServer } from 'ws';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const PORT = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
  if (req.url === '/health') return res.end('ok');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(new URL('./index.html', import.meta.url)));
});
const wss = new WebSocketServer({ server });
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const all = o => wss.clients.forEach(c => send(c, o));
const status = text => all({ type: 'status', text });
const E = WebcastEvent || {};
let conn = null;

function who(d) {
  const u = d.user || d;
  return {
    user: u.uniqueId || u.nickname || 'viewer',
    name: u.nickname || u.uniqueId || 'viewer',
    pic: u.profilePictureUrl || u.profilePicture?.url?.[0] || u.profilePicture?.urls?.[0] || ''
  };
}

function start(username) {
  if (conn) { try { conn.disconnect(); } catch {} conn = null; }
  const opts = { processInitialData: false };
  if (process.env.SIGN_API_KEY) opts.signApiKey = process.env.SIGN_API_KEY;
  const c = new TikTokLiveConnection(username, opts);
  conn = c;
  c.on(E.MEMBER || 'member', d => all({ type: 'join', ...who(d) }));
  c.on(E.LIKE || 'like', d => all({ type: 'like', ...who(d), count: d.likeCount || 1 }));
  c.on(E.GIFT || 'gift', d => {
    const gd = d.giftDetails || {};
    const streakable = (d.giftType ?? gd.giftType) === 1;
    if (streakable && !d.repeatEnd) return; // wait for the final count of a streak
    const diamonds = d.diamondCount ?? gd.diamondCount ?? 1;
    all({ type: 'gift', ...who(d), coins: diamonds * (d.repeatCount || 1) });
  });
  c.on('disconnected', () => status('TikTok disconnected'));
  c.on('streamEnd', () => status('LIVE ended'));
  c.on('error', e => console.error('tiktok error', e?.message || e));
  status('Connecting to @' + username + '...');
  c.connect()
    .then(() => status('Connected to @' + username))
    .catch(e => status('Failed: ' + String(e?.message || e).slice(0, 120)));
}

wss.on('connection', ws => {
  send(ws, { type: 'status', text: conn ? 'Server ready (TikTok linked)' : 'Server ready' });
  ws.on('message', raw => {
    try {
      const m = JSON.parse(raw);
      if (m.type === 'connect' && /^[\w.]{1,40}$/.test(m.username || '')) start(m.username);
    } catch {}
  });
});
server.listen(PORT, () => console.log('listening on ' + PORT));
