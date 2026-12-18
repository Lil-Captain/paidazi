import { icon, avatar } from './art.js';

const $ = (q) => document.querySelector(q);
const app = $('#app');
const dialog = $('dialog');
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const sign = (n) => (n > 0 ? '+' : '') + n;
const score = (n) => `<strong class="score ${n > 0 ? 'plus' : n < 0 ? 'minus' : ''}">${sign(n)}</strong>`;
const time = (ms) => new Date(ms).toLocaleTimeString('zh-CN', { hour12: false });
const date = (ms) =>
  new Date(ms).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + ' ' + time(ms).slice(0, 5);
const adjectives = [
  '好运',
  '快乐',
  '招财',
  '元气',
  '旺旺',
  '闪电',
  '机灵',
  '王牌',
  '幸运',
  '满分',
  '开心',
  '奶油',
  '摸鱼',
  '起飞',
  '超能',
  '芝麻',
  '可乐',
  '橘子',
  '糯米',
  '暴富',
];
const animals = [
  '橘猫',
  '小狗',
  '熊猫',
  '兔兔',
  '黑猫',
  '小熊',
  '小猪',
  '青蛙',
  '小鸡',
  '狐狸',
  '考拉',
  '小猫',
];
const reactions = {
  flower: ['🌹', '送花', '送了一朵花给'],
  egg: ['🥚', '扔鸡蛋', '扔了颗鸡蛋给'],
  like: ['👍', '点赞', '点赞了'],
  cheers: ['🍻', '干杯', '举杯邀请'],
};
const random = (n) => Math.floor(Math.random() * n);
const randomName = (id) => adjectives[random(adjectives.length)] + animals[id];
const requestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');

let profile;
try {
  profile = JSON.parse(localStorage.getItem('pdz-me'));
} catch {}
function randomProfile() {
  const avatar = random(animals.length);
  return { avatar, name: randomName(avatar), auto: true };
}
if (!profile) profile = randomProfile();
let room,
  feed,
  toastTimer,
  filter = 0,
  ledgerPages = [],
  historyPages = [],
  revision = 0,
  pending = false;
let draft,
  payment,
  connected = false,
  historyCache = [],
  showCode;
const code = location.pathname.match(/^\/r\/(\d{6})/)?.[1];
const member = (id) => room?.players?.find((p) => p.id === id);
const me = () => member(room?.me);
const apiPath = (action = '') => '/api/rooms/' + code + (action ? '/' + action : '');

function remember(p) {
  profile = { name: p.name, avatar: p.avatar, auto: !!p.auto };
  try {
    localStorage.setItem('pdz-me', JSON.stringify(profile));
  } catch {}
}
remember(profile);

async function api(path, data) {
  const response = await fetch(path, {
    ...(data && {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json' },
    }),
    signal: AbortSignal.timeout?.(12000),
  }).catch(() => {
    throw new Error('连接失败，请检查网络后重试');
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '操作失败，请重试');
  return result;
}

function toast(text) {
  const target = $('#toast');
  if (dialog.open) dialog.append(target);
  else document.body.append(target);
  target.textContent = text;
  target.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => target.classList.remove('show'), 2400);
}

function modal(title, body, type) {
  document.body.append($('#toast'));
  dialog.className = type;
  dialog.innerHTML = `<div class="modal-head"><h2 id="dialog-title">${title}</h2>
    <button class="plain round" aria-label="关闭" data-act="close">${icon('close', 23)}</button></div>
    <div class="modal-content">${body}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('[autofocus]')?.focus();
}

function closeModal() {
  if (!dialog.open) return;
  document.body.append($('#toast'));
  dialog.close();
}

function header() {
  $('header').innerHTML = `<nav>
    <a class="brand" href="/"><img src="/logo.svg" width="54" height="52" alt="">牌搭子</a>
    <div class="nav-actions">
      ${
        code
          ? `<a class="nav-btn" href="/">${icon('back')}回大厅</a>`
          : `<button class="nav-btn" data-act="history">${icon('history', 21)}历史牌局</button>`
      }
      <button class="nav-btn" data-act="help" aria-label="使用帮助">${icon('help', 21)}<span>使用帮助</span></button>
    </div></nav>`;
}

function identity(person) {
  return `<div class="identity">
    <button class="profile" data-act="edit" aria-label="修改头像和昵称">
      <span class="portrait">${avatar(person.avatar)}<span>${icon('edit', 13)}</span></span>
      <span class="name-block"><small>我的昵称</small><b>${esc(person.name)}</b></span>
    </button>
    <button class="dice" data-act="random" aria-label="随机昵称" title="随机昵称">${icon('dice', 24)}</button>
  </div>`;
}

function lobby() {
  app.className = 'lobby';
  app.innerHTML = `<section class="welcome">
    <div class="intro">
      <h1>快乐打牌，<br><span>轻松记分！</span></h1>
      <div class="features">${['免注册', '扫码加入', '实时同步'].map((t) => `<span><i>${icon('check', 14)}</i>${t}</span>`).join('')}</div>
    </div>
    <img class="friends" src="/friends.webp" width="1050" height="700" alt="橘猫和牌友们围桌打牌">
  </section>
  <section class="panel start-panel">
    ${identity(profile)}
    <span class="divider"></span>
    <div class="actions">
      <button class="btn big yellow" data-act="create">${icon('plus', 28)}创建房间</button>
      <button class="btn big mint" data-act="join">${icon('enter', 28)}加入房间</button>
    </div>
  </section>
  <aside id="resume"></aside>
  <div class="suits" aria-hidden="true">♠ <span>♥</span> ♣ <span>♦</span></div>`;
  const last = historyCache.find((r) => !r.ended);
  if (last)
    $('#resume').innerHTML =
      `<a href="/r/${last.code}"><i class="dot"></i> 回到房间 ${last.code} · ${last.size} 人 ${icon('next', 16)}</a>`;
}

function pageNav(prefix, pages, older, anchor = '') {
  if (!pages.length && !older) return '';
  return `<div class="page-nav">
    <button data-act="${prefix}-newer" ${pages.length ? '' : 'disabled'}>上一页</button>
    <small>第 ${pages.length + 1} 页</small>
    <button data-act="${prefix}-older" data-id="${anchor}" ${older ? '' : 'disabled'}>下一页</button>
  </div>`;
}

async function showHistory(pages = []) {
  const rows = await api('/api/history' + (pages.length ? '?before=' + pages.at(-1) : ''));
  historyPages = pages;
  const list = rows
    .slice(0, 30)
    .map(
      (r) => `<a class="history-item" href="/r/${r.code}">
    ${avatar(r.avatar)}<div class="grow"><b>房间 ${r.code}</b> <span class="tag ${r.ended ? '' : 'live'}">${r.ended ? '已结束' : '进行中'}</span>
    <small>${date(r.created)} · ${r.size} 人 · ${esc(r.name)}</small></div>
    ${score(r.score)}${icon('next', 17)}</a>`
    )
    .join('');
  modal(
    '历史牌局',
    (list && list + pageNav('history', pages, rows.length > 30, rows[29]?.id)) ||
      `<div class="empty">${icon('history', 42)}<b>还没有牌局</b>开房或加入后，可以从这里回到牌桌。</div>`,
    'history'
  );
}

function showHelp() {
  modal(
    '使用帮助',
    `<div class="help-text">
    <h3>怎么一起玩？</h3><p>用随机昵称就能创建房间。好友用手机相机扫房间二维码，或在大厅输入 6 位房间号。局域网组局时，请连接同一网络。</p>
    <h3>怎么给分？</h3><p>每人从 0 分开始，可以是负分。你给小猫 5 分，你就减 5 分，小猫加 5 分。给多人时，可分别填写或统一给分。</p>
    <h3>给错了怎么办？</h3><p>在积分明细里撤销自己发出的记录，批量给分会整笔撤销。房主结束牌局后，所有人只能查看。</p>
    <h3>中途离开了怎么办？</h3><p>用原来的浏览器打开同一网址，从历史牌局返回。身份保存在浏览器中，清除网站数据或切换浏览器会丢失身份。</p>
    <h3>怎么玩互动？</h3><p>点自己的头像换装，点牌友的笑脸送花或扔鸡蛋，互动不计分。</p>
  </div>`,
    'help'
  );
}

function editProfile() {
  draft = { ...(me() || profile) };
  modal(
    '我的身份',
    `<form id="edit-form">
    <div class="avatar-grid">${animals.map((a, i) => `<button type="button" aria-label="${a}" data-act="avatar" data-id="${i}" aria-pressed="${draft.avatar === i}">${avatar(i)}</button>`).join('')}</div>
    <label for="nickname">昵称</label>
    <div class="field"><input autocomplete="off" id="nickname" value="${esc(draft.name)}" maxlength="12" required placeholder="给自己取个名字">
    <button type="button" class="plain" data-act="shuffle" aria-label="随机昵称">${icon('dice', 24)}</button></div>
    <button class="btn yellow wide">保存</button></form>`,
    'edit'
  );
}

function joinModal() {
  modal(
    '加入房间',
    `<form id="join-form">
    <label for="code">请输入 6 位房间号</label>
    <input id="code" autofocus inputmode="numeric" autocomplete="off" maxlength="6" placeholder="000000" required pattern="[0-9]{6}">
    <button class="btn mint wide">加入房间 ${icon('enter', 22)}</button>
    <p class="caption">也可以用手机相机扫描房主的二维码</p>
  </form>`,
    'join'
  );
}

function entry() {
  app.className = 'entry';
  app.innerHTML = `<img class="mini-art" src="/friends.webp" alt="">
    <section class="panel entry-panel"><h2>来一起打牌吧！</h2>
    <p>房间 ${room.code} · 已有 ${room.size} 人入座</p>
    ${identity(profile)}
    <button class="btn mint wide" data-act="enter">${icon('enter', 22)}加入房间</button></section>`;
}

function inviteBlock(collapse = false) {
  return `<div class="invitation">
    <div class="qr"><img src="${apiPath('qr')}" alt="扫码加入房间 ${room.code}"></div>
    <b>扫码加入 · ${room.code}</b>
    <p class="muted">${room.invite.startsWith('http://') ? '手机连接同一网络，打开相机扫码' : '用手机相机或微信扫一扫'}</p>
    <div class="invite-actions">
      <button class="btn small" data-act="copy">${icon('copy', 17)}复制邀请链接</button>
      ${collapse ? '<button class="plain" data-act="collapse">收起二维码</button>' : ''}
    </div>
    <input aria-label="邀请链接" readonly hidden value="${esc(room.invite)}">
  </div>`;
}

async function copyLink() {
  const field = dialog.open ? dialog.querySelector('.invitation input') : $('.invitation input');
  try {
    await navigator.clipboard.writeText(field.value);
  } catch {
    field.hidden = false;
    field.select();
    field.setSelectionRange(0, field.value.length);
    if (!document.execCommand('copy')) return toast('长按链接即可复制');
    field.hidden = true;
  }
  toast('邀请链接已复制');
}

function playerRow(p, i) {
  const self = p.id === room.me;
  return `<div class="player ${self ? 'self' : ''}" data-player="${p.id}">
    <span class="rank">${i === 0 && p.score > 0 ? icon('crown', 21) : i + 1}</span>
    <button class="who" data-act="${self ? 'edit' : 'interact'}" data-id="${p.id}" ${room.ended ? 'disabled' : ''}>
      ${avatar(p.avatar)}
      <span class="player-name">${esc(p.name)}${self ? ' <em>我</em>' : ''}
        ${p.host ? '<small>房主</small>' : ''}</span>
    </button>
    ${score(p.score)}
    ${
      room.ended
        ? ''
        : `<div class="player-actions">${
            self
              ? `<button class="plain edit-btn" data-act="edit">${icon('edit', 16)}修改</button>`
              : `<button class="plain" aria-label="与${esc(p.name)}互动" data-act="interact" data-id="${p.id}">${icon('smile', 23)}</button>
      <button class="btn small yellow pay-btn" data-act="pay" data-id="${p.id}">给分</button>`
          }</div>`
    }
  </div>`;
}

function ledgerRow(row) {
  const sender = member(row.sender);
  const name = (p) => esc(p.name) + (p.id === room.me ? '（我）' : '');
  return `<div class="record ${row.undone ? 'void' : ''}">
    <div class="meta"><time>${date(row.created)}:${time(row.created).slice(-2)}</time>
    ${row.items.length > 1 ? `<span class="tag">批量 · ${row.items.length} 人</span>` : ''}
    ${
      row.undone
        ? `<small>${date(row.undone)} 已撤销</small>`
        : row.sender === room.me && !room.ended
          ? `<button data-act="undo" data-id="${row.id}">撤销</button>`
          : ''
    }</div>
    ${row.items
      .map(
        ({
          to,
          points,
        }) => `<div class="movement ${filter && row.sender !== filter && to !== filter ? 'muted' : ''}">
      <span>${name(sender)}</span>${icon('arrow', 16)}<span>${name(member(to))}</span><strong>${points} 分</strong></div>`
      )
      .join('')}
    ${row.note ? `<p>${esc(row.note)}</p>` : ''}
  </div>`;
}

function board() {
  app.className = 'room';
  const active = !room.ended;
  const solo = active && room.players.length === 1;
  if (showCode === undefined) showCode = solo;
  if (!active || room.ledger.length) showCode = false;
  const opts = room.players
    .map((p) => `<option value="${p.id}" ${filter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`)
    .join('');
  app.innerHTML = `<div class="room-head">
    <div><h2>房间 ${room.code}</h2><small id="connection"></small></div>
    ${active ? `<button class="btn small mint" data-act="invite">${icon('qr', 18)}邀请好友</button>` : ''}
    ${active && room.host ? `<button class="plain round" data-act="options" aria-label="房间设置">${icon('menu', 23)}</button>` : ''}
  </div>
  <div class="room-grid">
    <section class="panel board">
      <div class="section-head"><h3>${icon('people', 23)}${active ? '总分榜' : '最终得分'}<small>${room.size} 人</small></h3>
        ${active && !solo ? `<button class="btn small yellow" data-act="pay">${icon('plus', 18)}批量给分</button>` : ''}
      </div>
      ${showCode ? inviteBlock(!solo) : ''}
      ${room.players.map(playerRow).join('')}
    </section>
    <section class="panel ledger">
      <div class="section-head"><h3>${icon('log', 23)}积分明细</h3>
      <select id="filter" aria-label="按玩家筛选明细"><option value="0">全部玩家</option>${opts}</select></div>
      ${room.ledger.map(ledgerRow).join('') || `<div class="empty">${icon('log', 38)}<b>暂无给分记录</b>${active ? '给分后，每一笔都会显示在这里' : ''}</div>`}
      ${pageNav('ledger', ledgerPages, room.more)}
    </section>
  </div>`;
  connection(connected);
  if (!active && dialog.open) closeModal();
  if ($('#pay-form')) updateTotal();
}

function connection(on) {
  connected = on;
  const el = $('#connection');
  if (!el) return;
  el.innerHTML = room.ended
    ? '已结束 · ' + date(room.ended)
    : on
      ? '<i class="dot"></i>实时同步中'
      : '<i class="dot off"></i>正在连接…';
}

async function refresh() {
  const id = ++revision;
  const result = await api(
    apiPath() + '?player=' + filter + (ledgerPages.length ? '&before=' + ledgerPages.at(-1) : '')
  );
  if (id !== revision) return;
  room = result;
  if (!room.me) return entry();
  if (
    profile.auto &&
    profile.avatar === me().avatar &&
    me().name !== profile.name &&
    me().name.startsWith(profile.name)
  )
    remember({ ...me(), auto: true });
  board();
  if (room.ended) {
    feed?.close();
    feed = null;
  } else if (!feed) {
    feed = new EventSource(apiPath('events'));
    feed.onopen = () => connection(true);
    feed.onerror = () => connection(false);
    feed.addEventListener('update', sync);
    feed.addEventListener('reaction', (e) => showReaction(JSON.parse(e.data)));
  }
}

let syncing = false,
  again = false,
  retryTimer;
async function sync() {
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  clearTimeout(retryTimer);
  try {
    do {
      again = false;
      await refresh();
    } while (again);
    if (feed?.readyState === EventSource.OPEN) connection(true);
  } catch {
    connection(false);
    retryTimer = setTimeout(sync, 2500);
  } finally {
    syncing = false;
  }
}

function showPayment(id) {
  const peers = room.players.filter((p) => p.id !== room.me && (!id || p.id === id));
  const batch = !id;
  payment = { request: requestId() };
  modal(
    batch ? '批量给分' : '给分',
    `<form id="pay-form">
    ${
      batch
        ? `<div class="uniform">
      <input inputmode="numeric" id="uniform" maxlength="6" placeholder="每人分数">
      <button type="button" class="btn small" data-act="apply">填给所有人</button>
    </div><small>也可以分别填写，留空或填 0 表示不给分</small>`
        : ''
    }
    <div class="pay-list">
    ${peers
      .map(
        (p) => `<label class="peer">${avatar(p.avatar)}<b>${esc(p.name)}</b>
      <input ${batch ? '' : 'autofocus'} aria-label="给${esc(p.name)}的分数" inputmode="numeric" maxlength="6" data-to="${p.id}" placeholder="0">分</label>`
      )
      .join('')}
    </div>
    ${!batch ? `<div class="presets">${[1, 5, 10, 20, 50, 100].map((n) => `<button type="button" data-act="preset" data-id="${n}">${n}</button>`).join('')}</div>` : ''}
    <input placeholder="备注（选填）" id="note" aria-label="备注" maxlength="50">
    <div id="preview"></div>
    <button class="btn yellow wide" id="send">确认给分</button>
  </form>`,
    'payment'
  );
  updateTotal();
}

function items() {
  return [...dialog.querySelectorAll('[data-to]')]
    .map((el) => ({
      to: Number(el.dataset.to),
      points: Number(el.value),
    }))
    .filter((p) => p.points);
}

function updateTotal() {
  const list = items();
  const total = list.reduce((s, p) => s + p.points, 0);
  $('#preview').innerHTML =
    `<span>我的总分 ${sign(me().score)} ${icon('arrow', 16)} <b>${sign(me().score - total)}</b></span>
    <strong>${list.length} 人 · 共 ${total} 分</strong>`;
  $('#send').disabled = !total;
}

function interact(id) {
  const target = member(id);
  modal(
    '牌桌互动',
    `<div class="target">${avatar(target.avatar)}<b>${esc(target.name)}</b></div>
    <div class="gifts">${Object.entries(reactions)
      .map(
        ([kind, [emoji, label]]) =>
          `<button data-act="react" data-kind="${kind}" data-id="${id}"><span>${emoji}</span>${label}</button>`
      )
      .join('')}</div>
      <button class="btn yellow wide" data-act="pay" data-id="${id}">给 TA 记分</button>`,
    'interact'
  );
}

function showReaction({ from, to, kind }) {
  if (!member(from) || !member(to)) return;
  const [emoji, , verb] = reactions[kind];
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = emoji + ' ' + member(from).name + ' ' + verb + ' ' + member(to).name;
  $('#reactions').append(bubble);
  const burst = document.createElement('div');
  burst.className = 'burst';
  burst.textContent = emoji;
  document.querySelector('[data-player="' + to + '"]')?.append(burst);
  if (kind === 'egg') setTimeout(() => (burst.textContent = '🍳'), 540);
  setTimeout(() => burst.remove(), 1600);
  setTimeout(() => bubble.remove(), 2600);
}

async function act(button) {
  const id = Number(button.dataset.id);
  switch (button.dataset.act) {
    case 'close':
      return closeModal();
    case 'help':
      return showHelp();
    case 'history':
      return showHistory();
    case 'history-older':
      return showHistory([...historyPages, id]);
    case 'history-newer':
      return showHistory(historyPages.slice(0, -1));
    case 'random': {
      let next;
      do {
        next = randomProfile();
      } while (next.name === profile.name);
      remember(next);
      return code ? entry() : lobby();
    }
    case 'edit':
      return editProfile();
    case 'avatar':
      draft.avatar = id;
      for (const el of dialog.querySelectorAll('[data-act=avatar]'))
        el.setAttribute('aria-pressed', String(el === button));
      return;
    case 'shuffle': {
      let name;
      do {
        name = randomName(draft.avatar);
      } while (name === $('#nickname').value);
      $('#nickname').value = name;
      return;
    }
    case 'create': {
      const result = await api('/api/rooms', profile);
      return location.assign('/r/' + result.code);
    }
    case 'join':
      return joinModal();
    case 'enter':
      await api(apiPath('join'), profile);
      return refresh();
    case 'invite':
      return modal('邀请好友', inviteBlock(), 'invite');
    case 'collapse':
      showCode = false;
      return board();
    case 'copy':
      return copyLink();
    case 'pay':
      return showPayment(id);
    case 'apply':
      if (!Number($('#uniform').value)) return toast('请先填写每人分数');
      for (const el of dialog.querySelectorAll('[data-to]')) el.value = $('#uniform').value;
      return updateTotal();
    case 'preset':
      dialog.querySelector('[data-to]').value = id;
      return updateTotal();
    case 'ledger-older':
    case 'ledger-newer': {
      const previous = ledgerPages;
      ledgerPages =
        button.dataset.act === 'ledger-older' ? [...previous, room.ledger.at(-1).id] : previous.slice(0, -1);
      try {
        await refresh();
      } catch (e) {
        ledgerPages = previous;
        throw e;
      }
      $('.ledger').scrollIntoView({ block: 'start' });
      return;
    }
    case 'undo': {
      const row = room.ledger.find((r) => r.id === id);
      const total = row.items.reduce((s, t) => s + t.points, 0);
      return modal(
        '撤销这笔给分？',
        `<p>将收回给 ${row.items.length} 人的 ${total} 分，撤销记录会保留在明细里。</p>
        <button class="btn yellow wide" data-act="confirm-undo" data-id="${id}">确认撤销</button>`,
        'undo'
      );
    }
    case 'confirm-undo':
      await api(apiPath('undo'), { id });
      closeModal();
      toast('已撤销');
      return refresh();
    case 'interact':
      return interact(id);
    case 'react':
      await api(apiPath('react'), { to: id, kind: button.dataset.kind });
      return closeModal();
    case 'options':
      return modal(
        '房间设置',
        `<p>可以从大厅的历史牌局回到房间。结束后所有人都能查看最终得分和明细。</p>
        <a class="btn wide" href="/">返回大厅</a>
        <button class="btn wide danger" data-act="end">结束牌局</button>`,
        'options'
      );
    case 'end':
      return modal(
        '结束牌局？',
        `<p>结束后，房间将停止加入、给分和撤销。此操作无法恢复。</p>
        <button class="btn danger wide" data-act="confirm-end">确认结束</button>`,
        'end'
      );
    case 'confirm-end':
      await api(apiPath('end'), {});
      closeModal();
      return refresh();
    case 'reload':
      return location.reload();
  }
}

async function submit(form) {
  if (form.id === 'edit-form') {
    draft.name = $('#nickname').value.trim();
    draft.auto = false;
    if (!draft.name) return toast('请输入昵称');
    if (me()) await api(apiPath('profile'), draft);
    remember(draft);
    closeModal();
    if (me()) return refresh();
    return code ? entry() : lobby();
  }
  if (form.id === 'join-form') {
    const value = $('#code').value;
    await api('/api/rooms/' + value + '/join', profile);
    return location.assign('/r/' + value);
  }
  if (form.id === 'pay-form') {
    const list = items();
    if (!list.length) return toast('请填写分数');
    await api(apiPath('pay'), { request: payment.request, items: list, note: $('#note').value.trim() });
    ledgerPages = [];
    closeModal();
    toast('给分成功');
    return refresh();
  }
}

async function run(fn) {
  if (pending) return;
  pending = true;
  try {
    await fn();
  } catch (e) {
    toast(e.message);
  } finally {
    pending = false;
  }
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]');
  if (button) {
    e.preventDefault();
    run(() => act(button));
  } else if (e.target === dialog) {
    const box = dialog.getBoundingClientRect();
    if (
      !pending &&
      (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
    )
      closeModal();
  }
});
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (!pending) closeModal();
});
dialog.addEventListener('submit', (e) => {
  e.preventDefault();
  run(() => submit(e.target));
});
dialog.addEventListener('input', (e) => {
  const el = e.target;
  if (el.inputMode === 'numeric') {
    el.value = el.value.normalize('NFKC').trim();
    if (/\D/.test(el.value)) {
      el.value = '';
      toast(el.id === 'code' ? '房间号只能包含数字' : '分数请填正整数');
    }
  }
  if (el.hasAttribute('data-to')) updateTotal();
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'filter') {
    filter = Number(e.target.value);
    ledgerPages = [];
    sync();
  }
});

async function start() {
  header();
  if (!code) {
    lobby();
    try {
      historyCache = await api('/api/history?active=1');
      if (historyCache.length) lobby();
    } catch {}
    return;
  }
  document.title = '房间 ' + code + ' · 牌搭子';
  try {
    await refresh();
  } catch (e) {
    app.className = 'entry';
    app.innerHTML = `<section class="panel entry-panel">
      <h3>${esc(e.message)}</h3>
      <button class="btn wide" data-act="reload">重试</button>
      <a class="btn yellow wide" href="/">返回大厅</a></section>`;
  }
}
window.addEventListener('pagehide', () => {
  clearTimeout(retryTimer);
  feed?.close();
  feed = null;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) start();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && code && room?.me) sync();
});
window.addEventListener('online', () => {
  if (code) sync();
});
start();
