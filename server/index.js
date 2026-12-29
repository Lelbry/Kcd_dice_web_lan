import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { LobbyManager } from './lobby.js';
import { gzipStatic } from './gzip-static.js';
import { parseMessage, validateHello, ServerMsg, ClientMsg } from './protocol.js';
import { createDb } from './db.js';
import { createAuthRouter, resolveUserFromCookieHeader } from './auth.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, '..', 'public');

const { values: args } = parseArgs({
  options: {
    port: { type: 'string', default: process.env.PORT || '8080' },
    host: { type: 'string', default: '0.0.0.0' },
  },
});
const PORT = Number(args.port);
const HOST = args.host;

const db = createDb();
const app = express();
app.use(express.json({ limit: '16kb' }));
app.use('/api', createAuthRouter(db));
// Nested ES modules are imported without ?v=, so browsers and Cloudflare must revalidate
// code on every load; otherwise a stale module breaks the whole import graph after a deploy.
const REVALIDATE_RE = /\.(?:js|css|html)$/;
app.use(gzipStatic(publicDir));
app.use(express.static(publicDir, {
  setHeaders(res, filePath) {
    if (REVALIDATE_RE.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
    // dice-art.js links sprites with ?v=<content hash>, so a given URL never changes.
    else if (/[\\/]img[\\/]dice[\\/]/.test(filePath) && res.req.query.v) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
app.get('/healthz', (_req, res) => res.json({ ok: true, ts: Date.now() }));
app.use((err, _req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
    return res.status(400).json({ error: 'bad_json' });
  }
  return next(err);
});

const server = createServer(app);
const wss = new WebSocketServer({ server });

const lobbyManager = new LobbyManager({
  onMatchFinished(match) {
    try {
      db.recordMatch(match);
    } catch (err) {
      console.error('[db] recordMatch failed:', err);
    }
  },
});

const PING_INTERVAL_MS = 30_000;
const PING_TIMEOUT_MS = 10_000;

wss.on('connection', (socket, req) => {
  let player = null;
  let lobby = null;
  let alive = true;
  let pingTimer = null;
  let pingTimeoutTimer = null;
  let wsUser = resolveUserFromCookieHeader(db, req ? req.headers.cookie : null);

  function refreshWsUser() {
    if (!wsUser) return;
    const fresh = db.getUserById(wsUser.id);
    if (fresh) wsUser = fresh;
    else wsUser = null;
  }

  function send(msg) {
    try { socket.send(JSON.stringify(msg)); } catch {}
  }

  function schedulePing() {
    pingTimer = setTimeout(() => {
      if (!alive) return;
      send({ type: ServerMsg.PING });
      pingTimeoutTimer = setTimeout(() => {
        try { socket.terminate(); } catch {}
      }, PING_TIMEOUT_MS);
    }, PING_INTERVAL_MS);
  }
  schedulePing();

  socket.on('message', (raw) => {
    const msg = parseMessage(raw.toString());
    if (!msg) return;

    if (pingTimeoutTimer) {
      clearTimeout(pingTimeoutTimer);
      pingTimeoutTimer = null;
    }
    if (pingTimer) clearTimeout(pingTimer);
    schedulePing();

    if (msg.type === ClientMsg.PONG) return;

    if (msg.type === ClientMsg.CREATE_LOBBY) {
      if (lobby) {
        send({ type: ServerMsg.ERROR, payload: { code: 'already_in_lobby' } });
        return;
      }
      const entry = lobbyManager.create();
      if (!entry) {
        send({ type: ServerMsg.ERROR, payload: { code: 'lobby_create_failed' } });
        return;
      }
      lobby = entry;
      send({ type: ServerMsg.LOBBY_INFO, payload: { code: entry.code, action: 'created' } });
      return;
    }

    if (msg.type === ClientMsg.JOIN_LOBBY) {
      if (lobby) {
        send({ type: ServerMsg.ERROR, payload: { code: 'already_in_lobby' } });
        return;
      }
      const code = msg.payload?.code;
      if (typeof code !== 'string' || code.length < 3) {
        send({ type: ServerMsg.ERROR, payload: { code: 'invalid_lobby_code' } });
        return;
      }
      const entry = lobbyManager.get(code);
      if (!entry) {
        send({ type: ServerMsg.ERROR, payload: { code: 'lobby_not_found' } });
        return;
      }
      lobby = entry;
      send({ type: ServerMsg.LOBBY_INFO, payload: { code: entry.code, action: 'joined' } });
      return;
    }

    if (msg.type === ClientMsg.HELLO) {
      if (!lobby) {
        send({ type: ServerMsg.ERROR, payload: { code: 'join_lobby_first' } });
        return;
      }
      const v = validateHello(msg.payload);
      if (!v) {
        send({ type: ServerMsg.ERROR, payload: { code: 'bad_hello' } });
        return;
      }
      refreshWsUser();
      const userId = wsUser ? wsUser.id : null;
      const unlocks = wsUser && Array.isArray(wsUser.unlocks) ? wsUser.unlocks : [];
      const result = lobby.room.addPlayer(v.clientId, v.name, socket, v.color, { userId, unlocks });
      if (!result.player) {
        send({ type: ServerMsg.ERROR, payload: { code: result.error || 'cannot_join' } });
        try { socket.close(); } catch {}
        return;
      }
      player = result.player;
      send({
        type: ServerMsg.EVENT,
        payload: { type: 'joined', playerId: player.id, isNew: result.isNew },
      });
      return;
    }

    if (!player || !lobby) {
      send({ type: ServerMsg.ERROR, payload: { code: 'hello_required' } });
      return;
    }

    if (msg.type === ClientMsg.SET_LOADOUT && wsUser) {
      refreshWsUser();
      if (wsUser) {
        player.userId = wsUser.id;
        player.unlocks = new Set(Array.isArray(wsUser.unlocks) ? wsUser.unlocks : []);
      }
    }

    lobby.room.handleMessage(player, msg);
  });

  socket.on('close', () => {
    alive = false;
    if (pingTimer) clearTimeout(pingTimer);
    if (pingTimeoutTimer) clearTimeout(pingTimeoutTimer);
    if (player && lobby) lobby.room.removePlayer(player.clientId);
  });

  socket.on('error', () => {
    alive = false;
  });
});

server.listen(PORT, HOST, () => {
  const lanHint = HOST === '0.0.0.0' ? 'all interfaces' : HOST;
  console.log(`KCD2 Dice server listening on http://localhost:${PORT}  (bound to ${lanHint})`);
});
