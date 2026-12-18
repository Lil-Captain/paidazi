// Local-only HTTP load, disk-backed SQLite, unmodified rate limits, server measured separately.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, statSync, unlinkSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { availableParallelism } from 'node:os';
import { buildServer } from '../server.js';

const mib = (n) => +(n / 1048576).toFixed(2);
const round = (n) => +n.toFixed(2);
const path = './.test-results/load-' + process.pid + '-' + Date.now() + '.sqlite';
const profile = (i) => ({ name: '牌友' + i, avatar: i % 12 });
const stats = {
  node: process.version,
  logical: availableParallelism(),
  requests: 0,
  unexpected: 0,
  status: {},
  events: 0,
};
const times = {};
function summary(list) {
  const s = [...list].sort((a, b) => a - b);
  return {
    n: s.length,
    median: round(s[Math.floor(s.length / 2)]),
    p95: round(s[Math.ceil(0.95 * s.length) - 1]),
    max: round(s.at(-1)),
  };
}

async function serve() {
  const server = buildServer({ file: process.argv[3] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const start = performance.now();
  const cpu = process.cpuUsage();
  const idle = mib(process.memoryUsage.rss());
  function report() {
    const time = process.cpuUsage(cpu);
    const ms = performance.now() - start;
    const oneCore = (time.user + time.system) / 10 / ms;
    return {
      idleMiB: idle,
      peakMiB: mib(process.resourceUsage().maxRSS * 1024),
      rssMiB: mib(process.memoryUsage.rss()),
      heapMiB: mib(process.memoryUsage().heapUsed),
      elapsedSec: round(ms / 1000),
      oneCorePct: round(oneCore),
      machinePct: round(oneCore / stats.logical),
    };
  }
  process.on('message', (msg) => {
    if (msg === 'stats') server.getConnections((error, sockets) => process.send({ ...report(), sockets }));
    if (msg === 'close') {
      server.closeAllConnections();
      server.close(() => process.disconnect());
    }
  });
  process.on('disconnect', () => process.exit());
  process.send(server.address().port);
}

async function run() {
  mkdirSync('.test-results', { recursive: true });
  const child = fork(new URL(import.meta.url), ['--worker', path], { execArgv: [], windowsHide: true });
  const stop = new AbortController();
  let base;
  const sockets = [],
    tables = [],
    clients = [];
  const expected = new Map();
  const errors = [];
  const recordError = (e) => {
    stats.unexpected++;
    if (errors.length < 5) errors.push(String(e));
  };
  async function call(key, person, route, body, status = 200) {
    const start = performance.now();
    const response = await fetch(base + route, {
      headers: { Cookie: person.cookie, 'Content-Type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    const value = await response.json();
    stats.requests++;
    stats.status[response.status] = (stats.status[response.status] || 0) + 1;
    (times[key] ??= []).push(performance.now() - start);
    assert.equal(response.status, status, key + ' ' + JSON.stringify(value).slice(0, 100));
    return value;
  }
  const guest = () => ({ cookie: 'pdz=' + randomBytes(32).toString('hex') });
  const endpoint = (t) => '/api/rooms/' + t.code;
  async function parallel(n, concurrency, fn) {
    let cursor = 0;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursor < n) await fn(cursor++);
      })
    );
  }
  function refresh(person) {
    person.dirty = true;
    if (person.pull) return;
    person.pull = (async () => {
      while (person.dirty) {
        person.dirty = false;
        const state = await call('refresh', person, endpoint(person.room));
        person.snapshot = state.players;
      }
    })()
      .catch(recordError)
      .finally(() => {
        person.pull = null;
      });
  }
  async function events(person) {
    const r = await fetch(base + endpoint(person.room) + '/events', {
      headers: { Cookie: person.cookie },
      signal: stop.signal,
    });
    assert.equal(r.status, 200);
    sockets.push(
      (async () => {
        let pending = '';
        for await (const chunk of r.body) {
          pending += Buffer.from(chunk).toString();
          const blocks = pending.split('\n\n');
          pending = blocks.pop();
          for (const event of blocks)
            if (event.includes('event: update')) {
              stats.events++;
              refresh(person);
            }
        }
        if (!stop.signal.aborted) throw Error('SSE 意外断开');
      })().catch((e) => {
        if (!stop.signal.aborted) recordError(e);
      })
    );
  }
  function same(person) {
    return (
      person.snapshot?.length === person.room.members.length &&
      person.snapshot.every((p) => p.score === expected.get(p.id))
    );
  }
  async function settle() {
    const deadline = performance.now() + 12000;
    while (clients.some((p) => p.pull || !same(p)) && performance.now() < deadline) await pause(30);
    assert.equal(clients.filter(same).length, clients.length, '各客户端最终分数');
    assert.deepEqual(errors, []);
  }
  async function measure() {
    const result = once(child, 'message');
    child.send('stats');
    return (await result)[0];
  }
  let sent = 0,
    itemsCount = 0;
  async function payment(i) {
    const table = tables.length > 30 && i % 15 === 14 ? tables.at(-1) : tables[i % 15];
    const members = table.members;
    const pos = Math.floor(i / 15) % members.length;
    const actor = members[pos];
    const targets = members.filter((m) => m !== actor).slice(0, i % 2 ? 1 : 3);
    const items = targets.map((m, j) => ({ to: m.id, points: ((i + j) % 19) + 1 }));
    const body = { request: 'load-request-' + i, note: '轮次' + i, items };
    await call('pay', actor, endpoint(table) + '/pay', body);
    sent++;
    for (const { to, points } of items) {
      itemsCount++;
      expected.set(to, expected.get(to) + points);
      expected.set(actor.id, expected.get(actor.id) - points);
    }
  }
  try {
    base = 'http://127.0.0.1:' + (await once(child, 'message'))[0];
    await parallel(30, 12, async (i) => {
      const host = guest();
      const { code } = await call('create', host, '/api/rooms', profile(0), 201);
      tables[i] = { code, members: [host] };
    });
    assert.equal(new Set(tables.map((t) => t.code)).size, 30);
    await call('createLimit', guest(), '/api/rooms', profile(0), 429);
    await parallel(29, 20, async (i) => {
      const p = guest();
      await call('join', p, endpoint(tables[0]) + '/join', profile(i + 1));
      tables[0].members.push(p);
    });
    const extra = await call('full', guest(), endpoint(tables[0]) + '/join', profile(30), 400);
    assert.match(extra.error, /已满/);
    await parallel(70, 20, async (i) => {
      const p = guest(),
        t = tables[1 + (i % 14)];
      await call('join', p, endpoint(t) + '/join', profile(i + 1));
      t.members.push(p);
    });
    await call('joinLimit', guest(), endpoint(tables[15]) + '/join', profile(1), 429);
    for (const t of tables) {
      const state = await call('roster', t.members[0], endpoint(t));
      assert.equal(state.size, t.members.length);
      for (const player of state.players) expected.set(player.id, 0);
      for (const p of t.members) {
        p.room = t;
        clients.push(p);
      }
    }
    await parallel(clients.length, 16, async (i) => {
      const p = clients[i];
      p.id = (await call('identify', p, endpoint(p.room))).me;
      await events(p);
    });
    await settle();
    stats.sseClients = clients.length;
    stats.afterJoin = await measure();
    console.log('入座完成', stats.sseClients, 'SSE');
    const begin = performance.now();
    await parallel(450, 16, payment);
    await settle();
    stats.burstSec = round((performance.now() - begin) / 1000);
    stats.burst = await measure();
    console.log('450笔突发提交并核对所有在线端', stats.burstSec, 's');
    const soak = process.argv.includes('--soak');
    if (process.argv.includes('--long') || soak) {
      for (let i = 0; i < (soak ? 180 : 60); i++) {
        const start = performance.now();
        // After the first rate window, add a four-player room every three seconds.
        if (i >= 66 && i % 3 === 0) {
          const members = Array.from({ length: 4 }, guest);
          const { code } = await call('create', members[0], '/api/rooms', profile(0), 201);
          const t = { code, members };
          tables.push(t);
          await Promise.all(
            members.slice(1).map((p, j) => call('join', p, endpoint(t) + '/join', profile(j + 1)))
          );
          for (const p of members) {
            p.room = t;
            p.id = (await call('identify', p, endpoint(t))).me;
            expected.set(p.id, 0);
            clients.push(p);
          }
          await Promise.all(members.map(events));
        }
        await parallel(45, 12, (j) => payment(450 + i * 45 + j));
        await pause(Math.max(1, 1000 - (performance.now() - start)));
        if (i % 15 === 14) console.log('持续写入', sent, '次', await measure());
      }
      await settle();
    }
    stats.active = await measure();
    stats.rooms = tables.length;
    stats.sseClients = clients.length;
    stats.payments = sent;
    stats.transfers = itemsCount;
    stats.latencyMs = Object.fromEntries(Object.entries(times).map(([k, values]) => [k, summary(values)]));
    stats.synced = clients.filter(same).length;
    stop.abort();
    await Promise.all(sockets);
    await pause(soak ? 11000 : 800);
    stats.disconnected = await measure();
  } finally {
    stop.abort();
    const exit = once(child, 'exit');
    if (child.connected) {
      child.send('close');
      await exit;
    }
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    stats.dbMiB = mib(statSync(path).size);
    const counts = db
      .prepare(
        'SELECT (SELECT count(*) FROM rooms) rooms, (SELECT count(*) FROM players) players,(SELECT count(*) FROM payments) payments,(SELECT count(*) FROM transfers) transfers'
      )
      .get();
    assert.deepEqual(
      { ...counts },
      { rooms: tables.length, players: clients.length, payments: sent, transfers: itemsCount }
    );
    const rows = db
      .prepare('SELECT sender,receiver,points FROM payments JOIN transfers ON payments.id=payment')
      .all();
    const sums = new Map([...expected.keys()].map((id) => [id, 0]));
    for (const r of rows) {
      sums.set(r.sender, sums.get(r.sender) - r.points);
      sums.set(r.receiver, sums.get(r.receiver) + r.points);
    }
    assert.deepEqual(sums, expected);
    assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok');
    assert.equal(db.prepare('pragma foreign_key_check').all().length, 0);
    stats.verified = true;
    console.log(JSON.stringify(stats, null, 2));
  } finally {
    db.close();
    unlinkSync(path);
    for (const suffix of ['-wal', '-shm'])
      try {
        unlinkSync(path + suffix);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
  }
}
if (process.argv[2] === '--worker' && process.send) await serve();
else await run();
