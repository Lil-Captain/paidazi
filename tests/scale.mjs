// Isolated growth test. Populate in memory, then snapshot and reopen on the project disk.
import { backup } from 'node:sqlite';
import { mkdirSync, unlinkSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Game } from '../game.js';

const start = performance.now();
const cpu = process.cpuUsage();
const mib = (bytes) => +(bytes / 1048576).toFixed(2);
const stats = { node: process.version, initialMiB: mib(process.memoryUsage.rss()) };
const profile = (i) => ({ name: '测试' + i, avatar: i });
const owner = 'shared';
const game = new Game(':memory:');
const rooms = [];
const scores = new Map();
let payments = 0,
  transfers = 0,
  reversed = 0;
function play(code, players, rounds) {
  for (let k = 0; k < rounds; k++) {
    const p = k % 4;
    const items = players
      .filter((_, idx) => idx !== p)
      .slice(0, k % 2 ? 3 : 1)
      .map((to, j) => ({ to, points: 1 + ((k + j) % 13) }));
    const data = { items, request: 'load-payment-' + ++payments, note: '第' + k + '轮' };
    const session = p ? 'guest' + p : owner;
    const { id } = game.action(code, session, 'pay', data);
    transfers += items.length;
    if (payments % 20 === 0) {
      game.action(code, session, 'undo', { id });
      reversed++;
    } else {
      for (const { to, points } of items) {
        scores.set(to, scores.get(to) + points);
        scores.set(players[p], scores.get(players[p]) - points);
      }
    }
  }
}
for (let i = 0; i < 1000; i++) {
  const code = game.create(owner, profile(0));
  for (let p = 1; p < 4; p++) game.action(code, 'guest' + p, 'join', profile(p));
  const players = game.state(code, owner).players.map((p) => p.id);
  for (const id of players) scores.set(id, 0);
  rooms.push({ code, players });
  play(code, players, 10);
  if ((i + 1) % 250 === 0) console.log('rooms', i + 1, 'rss MiB', mib(process.memoryUsage.rss()));
}
const hot = rooms.at(-1);
play(hot.code, hot.players, 10000);
Object.assign(stats, {
  rooms: rooms.length,
  players: scores.size,
  payments,
  transfers,
  reversed,
  seedMs: Math.round(performance.now() - start),
  cpuSeedMs: Math.round((process.cpuUsage(cpu).user + process.cpuUsage(cpu).system) / 1000),
});
mkdirSync('.test-results', { recursive: true });
const file = './.test-results/growth-' + process.pid + '-' + Date.now() + '.sqlite';
await backup(game.db, file);
game.db.close();
const reopened = new Game(file);
function bench(n, fn) {
  const samples = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    fn();
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  return {
    n,
    medianMs: +samples[Math.floor(n / 2)].toFixed(3),
    p95Ms: +samples[Math.ceil(n * 0.95) - 1].toFixed(3),
  };
}
try {
  const scalar = (sql) => Object.values(reopened.db.prepare(sql).get())[0];
  stats.dbMiB = mib(scalar('pragma page_count') * scalar('pragma page_size'));
  stats.coldRoom = bench(50, () => reopened.state(rooms[0].code, owner));
  stats.hotRoom = bench(50, () => reopened.state(hot.code, owner));
  stats.hotFiltered = bench(20, () => reopened.state(hot.code, owner, hot.players[1]));
  stats.history = bench(12, () => reopened.history(owner));
  stats.historyFirstPage = reopened.history(owner).length;
  assert.equal(scalar('pragma integrity_check'), 'ok');
  assert.equal(reopened.db.prepare('pragma foreign_key_check').all().length, 0);
  assert.equal(scalar('select count(*) from payments'), payments);
  assert.equal(scalar('select count(*) from transfers'), transfers);
  assert.equal(scalar('select count(*) from payments where undone is not null'), reversed);
  for (const { code } of rooms) {
    const state = reopened.state(code, owner);
    assert.equal(state.size, 4);
    assert.equal(
      state.players.reduce((s, p) => s + p.score, 0),
      0
    );
    for (const p of state.players) assert.equal(p.score, scores.get(p.id));
  }
  stats.accountsVerified = scores.size;
  stats.peakMiB = mib(process.resourceUsage().maxRSS * 1024);
  stats.totalSec = +((performance.now() - start) / 1000).toFixed(3);
  console.log(JSON.stringify(stats, null, 2));
} finally {
  reopened.db.close();
  unlinkSync(file);
}
