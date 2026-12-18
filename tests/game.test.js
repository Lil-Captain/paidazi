import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Game } from '../game.js';

function table(t, file = ':memory:') {
  const game = new Game(file);
  t.after(() => {
    if (game.db.isOpen) game.db.close();
  });
  const room = game.create('a', { name: '阿甲', avatar: 0 });
  const action = (user, act, data = {}) => game.action(room, user, act, data);
  const state = (user = 'a', player, limit) => game.state(room, user, player, limit);
  action('b', 'join', { name: '阿乙', avatar: 1 });
  action('c', 'join', { name: '阿丙', avatar: 2 });
  return { game, room, action, state, a: state().me, b: state('b').me, c: state('c').me };
}
const request = 'abcdef-123456';
const balances = (state) => Object.fromEntries(state.players.map((p) => [p.id, p.score]));

test('批量、单笔、备注与撤销，分数始终守恒', (t) => {
  const { state, action, a, b, c, game } = table(t);
  const batch = {
    request,
    items: [
      { to: b, points: 4 },
      { to: c, points: 7 },
    ],
    note: '第一把',
  };
  const { id } = action('a', 'pay', batch);
  assert.equal(action('a', 'pay', batch).id, id);
  assert.throws(() => action('a', 'pay', { ...batch, items: [{ to: c, points: 6 }] }));
  action('c', 'pay', { request, items: [{ to: b, points: 5 }] });
  assert.deepEqual(balances(state()), { [a]: -11, [b]: 9, [c]: 2 });
  assert.equal(game.history('a')[0].score, -11);
  assert.deepEqual(state('c').ledger[1].items, batch.items);
  assert.equal(state().ledger[1].note, '第一把');
  assert.throws(() => action('b', 'undo', { id }));
  action('a', 'undo', { id });
  assert.throws(() => action('a', 'undo', { id }));
  assert.deepEqual(balances(state()), { [a]: 0, [b]: 5, [c]: -5 });
  assert.ok(state('c').ledger[1].undone);
  assert.equal(state('b', a).ledger.length, 1);
  assert.equal(state('a', 0, 1).more, true);
});

test('跨房、重复、无效分数或伪造发起人都不能破坏账本', (t) => {
  const { state, action, a, b, c, game } = table(t);
  const otherRoom = game.create('z', { name: '另一桌', avatar: 4 });
  const other = game.state(otherRoom, 'z').me;
  for (const [to, points] of [
    [a, 1],
    [b, 1],
    [other, 1],
    [c, 0],
    [c, -5],
    [c, 1.5],
    [c, '4'],
    [c, 1000000],
  ]) {
    assert.throws(() =>
      action('a', 'pay', {
        request,
        items: [
          { to: b, points: 1 },
          { to, points },
        ],
      })
    );
  }
  assert.equal(state().ledger.length, 0);
  assert.throws(() => action('outsider', 'pay', { request, items: [{ to: b, points: 1 }] }));
  assert.equal(state('outsider').players, undefined);
  assert.ok(!JSON.stringify(state()).includes('session'));
  action('c', 'pay', { request, items: [{ to: b, points: 10 }], sender: a });
  assert.equal(state().ledger[0].sender, c);
  assert.throws(() => action('c', 'react', { to: other, kind: 'egg' }));
});

test('重复加入不占座，随机昵称重名自动区分，房主权限和封账', (t) => {
  const { state, action, game } = table(t);
  action('b', 'join', { name: '改名', avatar: 0 });
  assert.equal(state().size, 3);
  assert.throws(() => action('d', 'join', { name: '阿乙', avatar: 0 }));
  action('d', 'join', { name: '阿乙', avatar: 0, auto: true });
  assert.equal(state().players[3].name, '阿乙2');
  assert.throws(() => action('d', 'profile', { name: ' ', avatar: 0 }));
  assert.throws(() => action('d', 'end'));
  action('a', 'end');
  assert.ok(state('c').ended);
  for (const act of ['pay', 'react', 'undo', 'profile']) assert.throws(() => action('a', act));
  assert.throws(() => action('e', 'join', { name: '新人', avatar: 3 }));
  assert.equal(game.history('c')[0].host, 0);
  assert.equal(game.history('a')[0].host, 1);
});

test('关闭并重新打开数据库，保留浏览器身份和完整明细', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'paidazi-test-'));
  const file = join(dir, 'game.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { game, room, action, b } = table(t, file);
  action('a', 'pay', { request, items: [{ to: b, points: 99 }] });
  game.db.close();
  const copy = new Game(file);
  try {
    const state = copy.state(room, 'b');
    assert.equal(state.me, b);
    assert.equal(state.ledger[0].items[0].points, 99);
    assert.equal(copy.history('b')[0].score, 99);
  } finally {
    copy.db.close();
  }
});
