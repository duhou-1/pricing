/* =========================================================
   公开页面的渲染脚本
   思路：页面只留空壳，内容全部来自 content/*.json。
   改内容 = 改 JSON，不用碰 HTML。
   ========================================================= */

/* ---------- 主题切换（记住你的选择） ---------- */
(function initTheme() {
  var saved = localStorage.getItem('theme');
  var theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);

  var btn = document.getElementById('themeBtn');
  if (btn) {
    btn.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme');
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('theme', next);
    });
  }
})();

/* ---------- 小工具 ---------- */

// 读 JSON 文件。cache: 'no-store' 是为了你刚 push 完刷新就能看到最新内容。
function loadJSON(path) {
  return fetch(path, { cache: 'no-store' }).then(function (r) {
    if (!r.ok) throw new Error('读取失败：' + path);
    return r.json();
  });
}

// 建一个元素：h('div', {class:'card'}, '文字', h('h3', {}, '标题'))
function h(tag, attrs) {
  var el = document.createElement(tag);
  attrs = attrs || {};
  Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
  for (var i = 2; i < arguments.length; i++) {
    var child = arguments[i];
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      child.forEach(function (c) { if (c) el.appendChild(c); });
    } else if (typeof child === 'string') {
      el.appendChild(document.createTextNode(child));
    } else {
      el.appendChild(child);
    }
  }
  return el;
}

function $(id) { return document.getElementById(id); }

var STATUS_TEXT = { done: '已完成', wip: '进行中', todo: '计划中' };

/* ---------- 首页 ---------- */
function renderHome() {
  $('year').textContent = new Date().getFullYear();

  Promise.all([
    loadJSON('content/profile.json'),
    loadJSON('content/now.json'),
    loadJSON('content/projects.json')
  ]).then(function (res) {
    var profile = res[0], now = res[1], projects = res[2];

    // --- 我是谁 ---
    $('tagline').textContent = profile.tagline;
    $('headline').textContent = profile.headline;
    $('intro').textContent = profile.intro;
    $('fname').textContent = profile.name;
    $('meta').textContent = [profile.school, profile.location].filter(Boolean).join(' · ');

    $('links').appendChild(h('a', { class: 'btn primary', href: '/quant/' }, '看量化回测 →'));
    (profile.links || []).forEach(function (l) {
      $('links').appendChild(h('a', { class: 'btn', href: l.url, target: '_blank', rel: 'noopener' }, l.label));
    });

    // --- 三条主线 ---
    (now.tracks || []).forEach(function (t) {
      $('tracks').appendChild(
        h('div', { class: 'track' },
          h('div', { class: 'no' }, t.no),
          h('div', { class: 'body' },
            h('div', {},
              h('h3', { style: 'display:inline' }, t.title),
              ' ',
              h('span', { class: 'pill ' + t.status }, STATUS_TEXT[t.status] || t.status)
            ),
            h('p', {}, t.desc)
          )
        )
      );
    });

    // --- 最近在推进 ---
    (now.now || []).forEach(function (item) {
      $('nowlist').appendChild(h('li', { style: 'margin:4px 0' }, item));
    });

    // --- 项目 ---
    (projects.projects || []).forEach(function (p) {
      var card = h('div', { class: 'card' },
        h('div', { style: 'display:flex; justify-content:space-between; gap:10px; align-items:baseline' },
          h('h3', {}, p.name),
          h('span', { class: 'pill ' + p.status }, STATUS_TEXT[p.status] || p.status)
        ),
        h('p', {}, p.desc),
        h('div', { class: 'meta' }, (p.tech || []).join(' · '))
      );
      if (p.url) {
        card.style.cursor = 'pointer';
        card.addEventListener('click', function () {
          window.open(p.url, p.url.indexOf('http') === 0 ? '_blank' : '_self');
        });
      }
      $('projectGrid').appendChild(card);
    });

  }).catch(function (err) {
    // 出错时不要留一个空白页，至少告诉你哪里不对
    $('headline').textContent = '内容加载失败';
    $('intro').textContent = err.message + '（本地直接双击打开 HTML 会这样，需要用 http 服务访问）';
    console.error(err);
  });
}
