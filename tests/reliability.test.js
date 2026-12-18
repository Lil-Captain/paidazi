import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Game } from '../game.js';
import { buildServer } from '../server.js';

const guest = { name: '玩家', avatar: 0 };
test('历史分页和按玩家分页不遗漏，插入新记录后旧页位置稳定', (t) => {
  const game = new Game(':memory:');
  t.after(() => game.db.close());
  const rooms = Array.from({ length: 75 }, () => game.create('A', guest));
  const all = [];
  let cursor;
  do {
    const page = game.history('A', cursor);
    all.push(...page.slice(0, 30).map((r) => r.code));
    cursor = page.length > 30 ? page[29].id : 0;
  } while (cursor);
  assert.deepEqual(all, rooms.slice().reverse());
  const code = rooms.at(-1);
  game.action(code, 'B', 'join', { name: '玩家乙', avatar: 1 });
  const to = game.room(code, 'B').me;
  const pay = (i) =>
    game.action(code, 'A', 'pay', { request: 'test-message-' + i, items: [{ to, points: 1 }] });
  for (let i = 0; i < 65; i++) pay(i);
  const first = game.state(code, 'A', to);
  pay(65);
  const second = game.state(code, 'B', to, 30, first.ledger.at(-1).id);
  const third = game.state(code, 'B', to, 30, second.ledger.at(-1).id);
  assert.deepEqual(
    [...first.ledger, ...second.ledger, ...third.ledger].map((x) => x.id),
    Array.from({ length: 65 }, (_, i) => 65 - i)
  );
  assert.equal(third.more, false);
});

test('同批写入单独回滚，重复请求只记一次，拒绝无限制读取', async (t) => {
  const server = buildServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/rooms';
  const send = async (cookie, url, body) => {
    const res = await fetch(base + url, {
      method: body ? 'POST' : 'GET',
      headers: { Cookie: 'pdz=' + cookie.repeat(64), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, value: await res.json() };
  };
  const result = await send('a', '', guest);
  const route = '/' + result.value.code;
  await send('b', route + '/join', { name: 'B', avatar: 1 });
  const to = (await send('b', route)).value.me;
  const post = (v, key = 'duplicate-request') =>
    send('a', route + '/pay', { request: key, items: [{ to, points: v }] });
  const jobs = await Promise.all([post(5), post(5), post(-1, 'invalid-points'), post(10, 'another-request')]);
  assert.deepEqual(
    jobs.map((r) => r.status),
    [200, 200, 400, 200]
  );
  assert.equal(jobs[0].value.id, jobs[1].value.id);
  const state = (await send('b', route)).value;
  assert.equal(state.ledger.length, 2);
  assert.deepEqual(
    state.players.map((p) => p.score),
    [15, -15]
  );
  assert.equal((await send('a', route + '?limit=999999')).status, 400);
  assert.equal((await send('a', route + '?before=-7')).status, 400);
});

test('六位房间号用尽时有限退出，空出一个号码后正常恢复', (t) => {
  const g = new Game(':memory:');
  t.after(() => g.db.close());
  g.db.exec(`WITH RECURSIVE seq(i) AS (VALUES(100000) UNION ALL SELECT i+1 FROM seq WHERE i<999999)
    INSERT INTO rooms(code,created,owner) SELECT cast(i AS TEXT),0,'seed' FROM seq`);
  assert.throws(
    () => g.create('A', guest),
    (e) => e.status === 503
  );
  g.db.exec("DELETE FROM rooms WHERE code='700101'");
  assert.equal(g.create('A', guest), '700101');
  assert.equal(g.history('A')[0].size, 1);
});
