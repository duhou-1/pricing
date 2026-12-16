/* =========================================================
   私人后台的逻辑
   1. 读密文 private/data.enc.json
   2. 用你输入的密码在浏览器里派生密钥、解密（WebCrypto，全程不联网）
   3. 渲染进度 / 常用入口 / 日志
   4. 勾选状态存 localStorage，可导出成明文 JSON 再加密提交
   ========================================================= */

/* =========================================================
   private/app.js —— 私人后台的逻辑
   ⛔ 不要动：派生密钥 / 解密 / 勾选状态 / 导出 那几段，改错了数据解不开
   ✅ 可以改：render() 里各个板块的渲染顺序和样式（但 id 要和 index.html 对上）
   ========================================================= */

/* ---------- base64 <-> 字节 ---------- */
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let bin = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

/* ---------- 密钥派生与解密 ---------- */
async function deriveKey(password, salt, iter) {
  const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    true,                 // 允许导出，方便本次会话内免重复输密码
    ['decrypt']
  );
}

async function decryptData(payload, key) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(payload.iv) },
    key,
    b64ToBytes(payload.ct)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

/* ---------- 勾选状态（存本地） ---------- */
// 键名格式：pd:<trackId>:<阶段序号>:<任务序号>，值 '1' 或 '0'
function tickKey(tid, si, ti) { return 'pd:' + tid + ':' + si + ':' + ti; }

function isDone(tid, si, ti, base) {
  const v = localStorage.getItem(tickKey(tid, si, ti));
  return v === null ? !!base : v === '1';
}
function setDone(tid, si, ti, val) {
  localStorage.setItem(tickKey(tid, si, ti), val ? '1' : '0');
}

/* ---------- 今日三件事 / 复盘（存本地，导出时带走） ---------- */
const DRAFT_KEY = 'pd:draft';

function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* 存坏了就当没有 */ }
  return null;
}

function writeDraft(d) {
  d.savedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
  localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  return d;
}

/* 把输入框和本地草稿接起来：边打字边存，刷新不丢 */
function initDraft() {
  const today = $('draftToday'), review = $('draftReview'), status = $('draftStatus');
  if (!today || !review) return;

  // 优先用这台设备上还没导出的草稿；没有就显示数据里上次导出的那份
  const base = readDraft() || (DATA && DATA.draft) || {};
  today.value = Array.isArray(base.today) ? base.today.join('\n') : (base.today || '');
  review.value = base.review || '';
  status.textContent = base.savedAt ? '上次保存：' + base.savedAt : '';

  function save() {
    const d = writeDraft({
      today: today.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
      review: review.value.trim()
    });
    status.textContent = '已存到本机：' + d.savedAt;
  }
  today.addEventListener('input', save);
  review.addEventListener('input', save);

  const clear = $('draftClear');
  if (clear) {
    clear.addEventListener('click', function () {
      today.value = '';
      review.value = '';
      localStorage.removeItem(DRAFT_KEY);
      status.textContent = '已清空。';
    });
  }
}

/* ---------- 全局状态 ---------- */
let DATA = null;   // 解密出来的数据
let KEY = null;    // 派生出的密钥（只在本次会话里）

/* ---------- 解锁 ---------- */
async function unlock(password, payload) {
  const key = await deriveKey(password, b64ToBytes(payload.salt), payload.iter);
  const data = await decryptData(payload, key);
  DATA = data;
  KEY = key;

  // 把密钥存进 sessionStorage：刷新页面不用重输，关掉标签页就清空
  const raw = await crypto.subtle.exportKey('raw', key);
  sessionStorage.setItem('pd-key', bytesToB64(raw));
}

async function trySessionKey(payload) {
  const saved = sessionStorage.getItem('pd-key');
  if (!saved) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw', b64ToBytes(saved), { name: 'AES-GCM', length: 256 }, true, ['decrypt']
    );
    DATA = await decryptData(payload, key);
    KEY = key;
    return true;
  } catch (e) {
    sessionStorage.removeItem('pd-key');
    return false;
  }
}

/* ---------- 渲染 ---------- */
function render() {
  $('gate').hidden = true;
  $('app').hidden = false;
  $('updatedAt').textContent = '更新于 ' + (DATA.updatedAt || '—');

  // 今日聚焦
  $('focus').innerHTML = '';
  (DATA.focus || []).forEach(f => $('focus').appendChild(h('li', { style: 'margin:6px 0' }, f)));

  // 关于我
  var p = DATA.profile || {};
  $('profile').innerHTML = '';
  $('profile').appendChild(h('p', { style: 'font-size:15px; max-width:640px' }, p.intro || ''));
  var rows = [
    ['网名', p.name], ['本名', p.realName], ['学校', p.school],
    ['城市', p.city], ['邮箱', p.email], ['GitHub', p.github]
  ].filter(function (r) { return r[1]; });
  var info = h('div', { class: 'grid', style: 'margin-top:16px' });
  rows.forEach(function (r) {
    info.appendChild(h('div', {},
      h('div', { class: 'muted' }, r[0]),
      h('div', { style: 'font-size:15px; margin-top:2px' }, r[1])
    ));
  });
  $('profile').appendChild(info);

  // 学习进度
  $('tracks').innerHTML = '';
  (DATA.tracks || []).forEach(t => $('tracks').appendChild(renderTrack(t)));

  // 三条主线（概述）
  var ST = { done: '已完成', wip: '进行中', todo: '计划中' };
  $('directions').innerHTML = '';
  (DATA.directions || []).forEach(function (d) {
    $('directions').appendChild(h('div', { class: 'track' },
      h('div', { class: 'no' }, d.no || ''),
      h('div', { class: 'body' },
        h('div', {},
          h('h3', { style: 'display:inline' }, d.title), ' ',
          h('span', { class: 'pill ' + (d.status || '') }, ST[d.status] || d.status || '')
        ),
        h('p', {}, d.desc)
      )
    ));
  });

  $('nowList').innerHTML = '';
  (DATA.nowList || []).forEach(function (item) {
    $('nowList').appendChild(h('li', { style: 'margin:4px 0' }, item));
  });

  // 项目
  $('projects').innerHTML = '';
  (DATA.projects || []).forEach(function (proj) {
    var card = h('div', { class: 'card' },
      h('div', { style: 'display:flex; justify-content:space-between; gap:10px; align-items:baseline' },
        h('h3', {}, proj.name),
        h('span', { class: 'pill ' + (proj.status || '') }, ST[proj.status] || proj.status || '')
      ),
      h('p', {}, proj.desc),
      h('div', { class: 'meta' }, (proj.tech || []).join(' · '))
    );
    if (proj.url) {
      card.style.cursor = 'pointer';
      card.addEventListener('click', function () {
        window.open(proj.url, proj.url.indexOf('http') === 0 ? '_blank' : '_self');
      });
    }
    $('projects').appendChild(card);
  });

  // 常用入口
  $('links').innerHTML = '';
  var links = DATA.links || [];
  if (!links.length) {
    $('links').appendChild(h('div', { class: 'empty' }, '还没有入口'));
  } else {
    links.forEach(function (lk) {
      var a = h('a', {
        class: 'card',
        href: lk.url,
        target: '_blank',
        rel: 'noopener',
        style: 'display:block; border-bottom:1px solid var(--line)'
      },
        h('h3', {}, lk.name),
        h('p', {}, lk.desc || ''),
        h('div', { class: 'meta' }, lk.url)
      );
      $('links').appendChild(a);
    });
  }

  // 规矩
  $('rules').innerHTML = '';
  (DATA.rules || []).forEach(r => $('rules').appendChild(h('li', { style: 'margin:8px 0' }, r)));

  // 日志（新的在上面）
  $('logs').innerHTML = '';
  const logs = (DATA.logs || []).slice().reverse();
  if (!logs.length) {
    $('logs').appendChild(h('div', { class: 'empty' }, '还没有记录'));
  } else {
    logs.forEach(l => {
      $('logs').appendChild(h('div', { style: 'padding:14px 0; border-top:1px solid var(--line)' },
        h('div', { class: 'meta mono', style: 'color:var(--fg-faint); font-size:12px' }, l.date),
        h('p', { style: 'font-size:15px; margin-top:4px' }, l.text)
      ));
    });
  }

  // 今日三件事 / 复盘输入框
  initDraft();

  // 交易复盘板块（逻辑在 trades.js）
  if (window.initTrades) window.initTrades();
}

function renderTrack(track) {
  const box = h('div', { style: 'margin-bottom:30px' });
  let total = 0, done = 0;

  const stages = track.stages || [];
  stages.forEach((s, si) => {
    (s.tasks || []).forEach((task, ti) => {
      total++;
      if (isDone(track.id, si, ti, task.done)) done++;
    });
  });

  box.appendChild(h('div', { style: 'display:flex; justify-content:space-between; align-items:baseline; gap:12px' },
    h('h3', {}, track.name),
    h('span', { class: 'mono muted' }, done + ' / ' + total)
  ));
  if (track.note) box.appendChild(h('p', { style: 'font-size:14px; margin-top:2px' }, track.note));

  const bar = h('div', { class: 'bar' }, h('i', { style: 'width:' + (total ? done / total * 100 : 0) + '%' }));
  box.appendChild(bar);

  stages.forEach((stage, si) => {
    box.appendChild(h('div', { class: 'muted', style: 'margin:18px 0 6px; font-size:13px' }, stage.title));
    const list = h('div', {});
    (stage.tasks || []).forEach((task, ti) => {
      const checked = isDone(track.id, si, ti, task.done);
      const box2 = h('input', { type: 'checkbox', style: 'margin-top:6px; accent-color:var(--accent); cursor:pointer' });
      box2.checked = checked;
      const label = h('label', {
        style: 'display:flex; gap:10px; align-items:flex-start; padding:5px 0; cursor:pointer; font-size:15px; ' +
               (checked ? 'color:var(--fg-faint); text-decoration:line-through' : 'color:var(--fg)')
      }, box2, h('span', {}, task.t));

      box2.addEventListener('change', () => {
        setDone(track.id, si, ti, box2.checked);
        // 重画这一整条主线，让进度条和划线同步更新
        const fresh = renderTrack(track);
        box.replaceWith(fresh);
      });
      list.appendChild(label);
    });
    box.appendChild(list);
  });

  return box;
}

/* ---------- 导出明文（把本地勾选和草稿合并进去） ---------- */
function exportPlain() {
  const copy = JSON.parse(JSON.stringify(DATA));
  (copy.tracks || []).forEach(t => {
    (t.stages || []).forEach((s, si) => {
      (s.tasks || []).forEach((task, ti) => {
        task.done = isDone(t.id, si, ti, task.done);
      });
    });
  });

  // 今日三件事 / 复盘：输入框里有内容就写进去，清空了就删掉
  const today = $('draftToday'), review = $('draftReview');
  if (today && review) {
    const list = today.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    const text = review.value.trim();
    if (list.length || text) {
      copy.draft = { today: list, review: text, savedAt: new Date().toISOString().slice(0, 10) };
    } else {
      delete copy.draft;
    }
  }

  copy.updatedAt = new Date().toISOString().slice(0, 10);

  // 交易复盘：把本机记的交易一起带走（图片不会被打包，图片从来不上传）
  if (window.exportTrades) copy.trades = window.exportTrades();

  const blob = new Blob([JSON.stringify(copy, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'data.plain.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ---------- 启动 ---------- */
(async function main() {
  let payload;
  try {
    const r = await fetch('data.enc.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('找不到 data.enc.json');
    payload = await r.json();
  } catch (e) {
    $('gateMsg').textContent = '还没有加密数据。先在本地跑 node tools/lock.js 生成。';
    return;
  }

  // 本次会话已经解锁过就直接进
  if (await trySessionKey(payload)) { render(); return; }

  $('unlockForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pw = $('pw').value;
    if (!pw) return;
    $('gateMsg').textContent = '解密中…';
    try {
      await unlock(pw, payload);
      $('pw').value = '';
      $('gateMsg').textContent = '';
      render();
    } catch (e) {
      $('gateMsg').textContent = '密码不对。';
      $('pw').select();
    }
  });

  $('exportBtn').addEventListener('click', exportPlain);
  $('lockBtn').addEventListener('click', () => {
    sessionStorage.removeItem('pd-key');
    DATA = null; KEY = null;
    location.reload();
  });
})();
