import { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';

export class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function check(condition, message, status) {
  if (!condition) throw new GameError(message, status);
}

function nickname(input) {
  const name = typeof input === 'string' ? input.normalize('NFKC').trim() : '';
  check(name && [...name].length <= 12 && !/[\p{Cc}\p{Cf}]/u.test(name), '昵称请填写 1 到 12 个可见字符');
  return name;
}

export class Game {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.statements = new Map();
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY,
        created INTEGER NOT NULL,
        ended INTEGER,
        owner TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS players (
        id INTEGER PRIMARY KEY,
        room TEXT NOT NULL REFERENCES rooms(code),
        session TEXT NOT NULL,
        name TEXT NOT NULL COLLATE NOCASE,
        avatar INTEGER NOT NULL,
        UNIQUE(room, session), UNIQUE(room, name)
      );
      CREATE INDEX IF NOT EXISTS by_session ON players(session);
      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY,
        room TEXT NOT NULL REFERENCES rooms(code),
        sender INTEGER NOT NULL REFERENCES players(id),
        request TEXT NOT NULL,
        created INTEGER NOT NULL,
        undone INTEGER,
        note TEXT NOT NULL,
        UNIQUE(sender, request)
      );
      CREATE INDEX IF NOT EXISTS by_room ON payments(room, id);
      CREATE TABLE IF NOT EXISTS transfers (
        payment INTEGER NOT NULL REFERENCES payments(id),
        receiver INTEGER NOT NULL REFERENCES players(id),
        points INTEGER NOT NULL CHECK(points > 0),
        PRIMARY KEY(payment, receiver)
      );
      CREATE INDEX IF NOT EXISTS by_receiver ON transfers(receiver);
    `);
    // Upgrade the original ledger in place. The derived score and its source
    // rows are always written in the same transaction, including reversals.
    if (
      !this.prepare('PRAGMA table_info(players)')
        .all()
        .some((c) => c.name === 'score')
    ) {
      this.transaction(() =>
        this.db.exec(`
        ALTER TABLE players ADD COLUMN score INTEGER NOT NULL DEFAULT 0;
        UPDATE players SET score =
          coalesce((SELECT sum(t.points) FROM transfers t JOIN payments b ON b.id=t.payment
            WHERE t.receiver=players.id AND b.undone IS NULL),0)
          - coalesce((SELECT sum(t.points) FROM transfers t JOIN payments b ON b.id=t.payment
            WHERE b.sender=players.id AND b.undone IS NULL),0);
        CREATE TRIGGER credit AFTER INSERT ON transfers BEGIN
          UPDATE players SET score=score+NEW.points WHERE id=NEW.receiver;
          UPDATE players SET score=score-NEW.points WHERE id=(SELECT sender FROM payments WHERE id=NEW.payment);
        END;
        CREATE TRIGGER reverse_credit AFTER UPDATE OF undone ON payments
          WHEN OLD.undone IS NULL AND NEW.undone IS NOT NULL BEGIN
          UPDATE players SET score=score+(SELECT sum(points) FROM transfers WHERE payment=NEW.id)
            WHERE id=NEW.sender;
          UPDATE players SET score=score-(SELECT points FROM transfers WHERE payment=NEW.id AND receiver=players.id)
            WHERE id IN (SELECT receiver FROM transfers WHERE payment=NEW.id);
        END;
      `)
      );
    }
  }

  // Only fixed SQL templates are cached. Values remain bound parameters.
  prepare(sql) {
    if (!this.statements.has(sql)) this.statements.set(sql, this.db.prepare(sql));
    return this.statements.get(sql);
  }

  transaction(fn) {
    const nested = this.writing;
    this.db.exec(nested ? 'SAVEPOINT operation' : 'BEGIN IMMEDIATE');
    this.writing = true;
    try {
      const result = fn();
      this.db.exec(nested ? 'RELEASE operation' : 'COMMIT');
      return result;
    } catch (error) {
      this.db.exec(nested ? 'ROLLBACK TO operation; RELEASE operation' : 'ROLLBACK');
      throw error;
    } finally {
      this.writing = nested;
    }
  }

  room(code, session) {
    const room = this.prepare(
      `
      SELECT code, created, ended, owner=? AS host,
        (SELECT id FROM players WHERE room=code AND session=?) AS me,
        (SELECT count(*) FROM players WHERE room=code) AS size
      FROM rooms WHERE code=?
    `
    ).get(session, session, code);
    check(room, '没找到这个房间，请核对房间号', 404);
    return room;
  }

  member(code, session) {
    const room = this.room(code, session);
    check(room.me, '请先加入房间', 403);
    return room;
  }

  availableCode() {
    const taken = this.prepare('SELECT 1 FROM rooms WHERE code=?');
    for (let i = 0; i < 12; i++) {
      const code = String(randomInt(100000, 1000000));
      if (!taken.get(code)) return code;
    }
    // Bound the search even when the six-digit space is completely occupied.
    if (!taken.get('100000')) return '100000';
    const gap = this.prepare(
      `
      SELECT cast(r.code+1 AS TEXT) AS code FROM rooms r
      WHERE r.code<'999999' AND NOT EXISTS
        (SELECT 1 FROM rooms n WHERE n.code=cast(r.code+1 AS TEXT)) LIMIT 1
    `
    ).get();
    check(gap, '当前没有可用房间号，请联系管理员', 503);
    return gap.code;
  }

  create(session, profile) {
    return this.transaction(() => {
      const code = this.availableCode();
      this.prepare('INSERT INTO rooms(code, created, owner) VALUES(?,?,?)').run(code, Date.now(), session);
      this.setProfile(this.room(code, session), session, profile);
      return code;
    });
  }

  setProfile(room, session, { name: rawName, avatar, auto }) {
    const original = nickname(rawName);
    let name = original;
    check(Number.isInteger(avatar) && avatar >= 0 && avatar < 12, '请选择头像');
    check(room.me || room.size < 30, '房间已满，最多 30 人');
    const taken = this.prepare('SELECT 1 FROM players WHERE room=? AND name=? AND session<>?');
    let suffix = 1;
    while (taken.get(room.code, name, session)) {
      check(auto === true && !room.me, '房内已经有这个昵称啦，换一个试试', 409);
      name = [...original].slice(0, 10).join('') + ++suffix;
    }
    this.prepare(
      `
      INSERT INTO players(room, session, name, avatar) VALUES(?,?,?,?)
      ON CONFLICT(room, session) DO UPDATE SET name=excluded.name, avatar=excluded.avatar
    `
    ).run(room.code, session, name, avatar);
  }

  history(session, before = Number.MAX_SAFE_INTEGER, activeOnly = false) {
    return this.prepare(
      `
      SELECT p.id, code, created, ended, owner=? AS host, name, avatar, score,
        (SELECT count(*) FROM players WHERE room=r.code) AS size
      FROM rooms r JOIN players p ON r.code=p.room
      WHERE session=? AND p.id<? AND (?=0 OR ended IS NULL) ORDER BY p.id DESC LIMIT ?
    `
    ).all(session, session, before, Number(activeOnly), activeOnly ? 1 : 31);
  }

  // The ledger is the single source of truth. Reversing a batch never edits its line items.
  state(code, session, player = 0, limit = 30, before = Number.MAX_SAFE_INTEGER) {
    const room = this.room(code, session);
    if (!room.me) {
      check(!room.ended, '这场牌局已结束', 410);
      return room;
    }
    const players = this.prepare(
      `
      SELECT p.id, p.name, p.avatar, r.owner=p.session AS host, p.score
        FROM players p JOIN rooms r ON p.room=r.code
        WHERE p.room=? ORDER BY p.score DESC, p.id
    `
    ).all(code);

    const ledger = this.prepare(
      `
      SELECT b.id, sender, created, undone, note,
        json_group_array(json_object('to',receiver,'points',points)) AS items
      FROM payments b JOIN transfers t ON t.payment=b.id
      WHERE room=? AND b.id<? AND (?=0 OR sender=? OR EXISTS (
        SELECT 1 FROM transfers x WHERE x.payment=b.id AND x.receiver=?
      ))
      GROUP BY b.id ORDER BY b.id DESC LIMIT ?
    `
    ).all(code, before, player, player, player, limit + 1);
    const more = ledger.length > limit;
    if (more) ledger.pop();
    for (const row of ledger) row.items = JSON.parse(row.items);
    return { ...room, players, ledger, more };
  }

  pay(room, { items, note = '', request }) {
    check(typeof request === 'string' && /^[a-zA-Z0-9-]{12,64}$/.test(request), '请求编号无效');
    check(typeof note === 'string' && [...note].length <= 50, '备注最多 50 个字');
    check(Array.isArray(items) && items.length > 0 && items.length < 30, '请选择给分对象');
    const peers = new Set(
      this.prepare('SELECT id FROM players WHERE room=? AND id!=?')
        .all(room.code, room.me)
        .map((p) => p.id)
    );
    for (const item of items) {
      check(peers.delete(item?.to), '给分对象无效或重复');
      check(
        Number.isInteger(item.points) && item.points >= 1 && item.points <= 999999,
        '请输入 1 到 999999 的整数'
      );
    }
    const existing = this.prepare('SELECT id, note FROM payments WHERE sender=? AND request=?').get(
      room.me,
      request
    );
    if (existing) {
      const previous = this.prepare('SELECT receiver, points FROM transfers WHERE payment=?').all(
        existing.id
      );
      check(
        existing.note === note.trim() &&
          previous.length === items.length &&
          previous.every((row) => items.some((i) => i.to === row.receiver && i.points === row.points)),
        '这笔给分已经提交，请关闭窗口并核对明细',
        409
      );
      return { id: existing.id };
    }
    const { lastInsertRowid: id } = this.prepare(
      `
      INSERT INTO payments(room, sender, request, created, note) VALUES(?,?,?,?,?)
    `
    ).run(room.code, room.me, request, Date.now(), note.trim());
    const insert = this.prepare('INSERT INTO transfers(payment,receiver,points) VALUES(?,?,?)');
    for (const { to, points } of items) insert.run(id, to, points);
    return { id };
  }

  action(code, session, action, body) {
    return this.transaction(() => {
      const room = this.room(code, session);
      if (action === 'join' && room.me) return {};
      check(!room.ended, '牌局已结束，无法继续操作', 409);
      check(room.me || action === 'join', '请先加入房间', 403);
      switch (action) {
        case 'join':
        case 'profile':
          this.setProfile(room, session, body);
          break;
        case 'pay':
          return this.pay(room, body);
        case 'undo': {
          check(Number.isSafeInteger(body.id), '无效记录');
          const result = this.prepare(
            `
            UPDATE payments SET undone=? WHERE room=? AND id=? AND sender=? AND undone IS NULL
          `
          ).run(Date.now(), code, body.id, room.me);
          check(result.changes, '只能撤销自己发出且尚未撤销的给分', 409);
          break;
        }
        case 'end':
          check(room.host, '只有房主可以结束牌局', 403);
          this.prepare('UPDATE rooms SET ended=? WHERE code=?').run(Date.now(), code);
          break;
        case 'react': {
          const { to, kind } = body;
          check(['egg', 'flower', 'cheers', 'like'].includes(kind), '无效互动');
          check(
            Number.isInteger(to) &&
              to !== room.me &&
              this.prepare('SELECT 1 FROM players WHERE room=? AND id=?').get(code, to),
            '请选择牌友'
          );
          return { from: room.me, to, kind };
        }
        default:
          throw new GameError('操作不存在', 404);
      }
      return {};
    });
  }
}
