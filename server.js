import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, extname } from 'node:path';
import qrcode from 'qrcode-generator';
import { Game, GameError } from './game.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain',
};
const files = new Set([
  '/app.js',
  '/art.js',
  '/style.css',
  '/friends.webp',
  '/logo.svg',
  '/title.ttf',
  '/OFL.txt',
]);

export function lanAddress() {
  const ips = Object.entries(networkInterfaces()).flatMap(([name, addrs]) =>
    addrs
      .filter(
        (a) =>
          a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)
      )
      .map((a) => ({
        ip: a.address,
        virtual: /virtual|vethernet|vmware|vpn|wsl|docker|tailscale/i.test(name),
      }))
  );
  return ips.sort((a, b) => +a.virtual - +b.virtual)[0]?.ip;
}

let lanCache;
function inviteOrigin(req, publicOrigin) {
  if (publicOrigin) return new URL(publicOrigin).origin;
  const url = new URL('http://' + req.headers.host);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    if (!lanCache || Date.now() >= lanCache.until) {
      lanCache = { ip: lanAddress(), until: Date.now() + 30000 };
    }
    url.hostname = lanCache.ip || url.hostname;
  }
  return url.origin;
}

function inviteQr(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 7, margin: 28, scalable: true });
}

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new GameError('请使用 JSON', 415);
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 8192) throw new GameError('输入内容过长', 413);
  }
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new GameError('数据格式错误');
}

function sessionFor(req, res, secure) {
  let token = /(?:^|;\s*)pdz=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  if (!token) {
    token = randomBytes(32).toString('hex');
    res.setHeader(
      'Set-Cookie',
      'pdz=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000' + (secure ? '; Secure' : '')
    );
  }
  return createHash('sha256').update(token).digest('hex');
}

// Share one durable disk commit across a short burst. Every request still
// gets its own savepoint. No HTTP response or event precedes the commit.
function writeQueue(game) {
  let queue = [];
  function flush() {
    const batch = queue.splice(0, 32);
    if (queue.length) setImmediate(flush);
    try {
      game.transaction(() => {
        for (const job of batch) {
          try {
            job.value = job.run();
          } catch (error) {
            if (!(error instanceof GameError)) throw error;
            job.error = error;
          }
        }
      });
      for (const job of batch) job.error ? job.reject(job.error) : job.resolve(job.value);
    } catch (error) {
      for (const job of batch) job.reject(error);
    }
  }
  return (run) =>
    new Promise((resolve, reject) => {
      if (queue.length >= 256) return reject(new GameError('服务繁忙，请稍后重试', 503));
      queue.push({ run, resolve, reject });
      if (queue.length === 1) setTimeout(flush, 5);
    });
}

function cursor(params) {
  if (!params.has('before')) return Number.MAX_SAFE_INTEGER;
  const value = Number(params.get('before'));
  if (!Number.isSafeInteger(value) || value < 1) throw new GameError('无效的分页位置');
  return value;
}

export function buildServer({ file = ':memory:', publicOrigin = '' } = {}) {
  const game = new Game(file);
  const write = writeQueue(game);
  const streams = new Map();
  const scheduled = new Map();
  function broadcast(code, event, data) {
    const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const client of streams.get(code) || []) {
      // A stalled phone can reconnect and fetch the latest state.
      if (!client.write(msg)) client.destroy();
    }
  }
  function notify(code) {
    if (scheduled.has(code) || !streams.has(code)) return;
    scheduled.set(
      code,
      setTimeout(() => {
        scheduled.delete(code);
        broadcast(code, 'update', {});
      }, 60)
    );
  }
  const attempts = new Map();
  const publicUrl = publicOrigin ? new URL(publicOrigin) : null;
  function limit(key, max, windowMs) {
    const now = Date.now();
    let bucket = attempts.get(key);
    if (!bucket || bucket.until <= now) {
      bucket = { count: 0, until: now + windowMs };
      attempts.set(key, bucket);
    }
    if (++bucket.count > max) throw new GameError('操作太快啦，请稍后再试', 429);
  }
  function listen(code, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const group = streams.get(code) || new Set();
    group.add(res);
    streams.set(code, group);
    res.write('retry: 2000\nevent: update\ndata: {}\n\n');
    res.on('close', () => {
      group.delete(res);
      if (!group.size) streams.delete(code);
    });
  }
  const tick = setInterval(() => {
    for (const [key, bucket] of attempts) if (bucket.until < Date.now()) attempts.delete(key);
    for (const group of streams.values())
      for (const res of group) if (!res.write(': ping\n\n')) res.destroy();
  }, 15000);
  tick.unref();

  const server = createServer(async (req, res) => {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
      );
      res.setHeader('Cache-Control', 'no-store');
      const { pathname, searchParams } = new URL(req.url, 'http://local');
      const get = req.method === 'GET';
      const isPage = pathname === '/' || /^\/r\/\d{6}\/?$/.test(pathname);
      if (get && (isPage || files.has(pathname))) {
        const path = isPage ? '/index.html' : pathname;
        if (isPage) sessionFor(req, res, publicUrl?.protocol === 'https:');
        else res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('Content-Type', types[extname(path)]);
        return res.end(readFileSync(resolve(root, 'public', path.slice(1))));
      }
      if (!get && req.method !== 'POST') throw new GameError('不支持此操作', 405);
      if (
        req.headers.origin &&
        req.headers.origin !== 'http://' + req.headers.host &&
        req.headers.origin !== publicUrl?.origin
      )
        throw new GameError('来源不匹配', 403);
      const session = sessionFor(req, res, publicUrl?.protocol === 'https:');
      const ip = req.socket.remoteAddress;
      if (get && pathname === '/api/history')
        return json(res, game.history(session, cursor(searchParams), searchParams.get('active') === '1'));
      if (!get && pathname === '/api/rooms') {
        limit('create:' + ip, 30, 60000);
        const profile = await readBody(req);
        const code = await write(() => game.create(session, profile));
        return json(res, { code }, 201);
      }
      const match = /^\/api\/rooms\/(\d{6})(?:\/([a-z]+))?$/.exec(pathname);
      if (!match) throw new GameError('找不到页面', 404);
      const [, code, action] = match;
      if (get && action === 'events') {
        game.member(code, session);
        return listen(code, res);
      }
      if (get && action === 'qr') {
        game.member(code, session);
        res.setHeader('Cache-Control', 'private, max-age=120');
        res.setHeader('Content-Type', 'image/svg+xml');
        return res.end(inviteQr(inviteOrigin(req, publicOrigin) + '/r/' + code));
      }
      if (get && !action) {
        const player = Number(searchParams.get('player') || 0);
        const max = Number(searchParams.get('limit') || 30);
        if (!Number.isSafeInteger(player) || !Number.isSafeInteger(max) || max < 1 || max > 60)
          throw new GameError('无效的查询');
        const state = game.state(code, session, player, max, cursor(searchParams));
        if (!state.me) limit('lookup:' + ip, 100, 60000);
        if (state.me) state.invite = inviteOrigin(req, publicOrigin) + '/r/' + code;
        return json(res, state);
      }
      if (!get && action) {
        if (action === 'join') limit('join:' + ip, 100, 60000);
        if (action === 'react') limit('react:' + session, 5, 4000);
        limit('action:' + session, 60, 10000);
        const body = await readBody(req);
        const result = await write(() => game.action(code, session, action, body));
        const reaction = action === 'react';
        if (reaction) broadcast(code, 'reaction', result);
        else notify(code);
        return json(res, result);
      }
      throw new GameError('找不到页面', 404);
    } catch (error) {
      if (!(error instanceof GameError)) console.error(error);
      if (!res.headersSent)
        json(res, { error: error.status ? error.message : '服务暂时不可用，请重试' }, error.status || 500);
      else res.end();
    }
  });
  server.on('close', () => {
    clearInterval(tick);
    for (const timer of scheduled.values()) clearTimeout(timer);
    game.db.close();
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 3210);
  const host = process.env.HOST || '0.0.0.0';
  const folder = resolve(root, 'data');
  mkdirSync(folder, { recursive: true });
  const publicOrigin = process.env.PUBLIC_ORIGIN || '';
  const server = buildServer({ file: resolve(folder, 'paidazi.sqlite'), publicOrigin });
  server.listen(port, host, () => {
    console.log('牌搭子已启动  http://localhost:' + port);
    console.log('手机访问  ' + (publicOrigin || 'http://' + (lanAddress() || host) + ':' + port));
    if (process.platform === 'win32' && process.argv.includes('--open'))
      execFile('explorer.exe', ['http://localhost:' + port + '/']);
  });
}
