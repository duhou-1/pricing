/* =========================================================
   assets/site.js —— 首页问答的逻辑
   文件位置：C:\Users\dhhou\WorkBuddy\2026-12-11-14-04-07\site\assets\site.js

   ⛔ 不要动：loadJSON / h / $ / 主题切换 / say()。改了容易整页报错。
   ✅ 可以改：renderHome 里「回答问题」那一段的匹配规则（想让它更聪明的话）。
   想改内容 → 去改 content/public.json，不用碰这个文件。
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

/* ---------- 小工具（⛔ 不要动） ---------- */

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

/* ---------- 首页 ---------- */
function renderHome() {
  $('year').textContent = new Date().getFullYear();

  loadJSON('content/public.json').then(function (kb) {
    $('siteName').textContent = kb.siteName;
    $('tagline').textContent = kb.tagline;
    document.title = kb.siteName;

    say('bot', kb.greeting || kb.tagline);

    // 预设问题，点一下就问
    (kb.questions || []).forEach(function (text) {
      var chip = h('button', { class: 'chip', type: 'button' }, text);
      chip.addEventListener('click', function () { ask(text); });
      $('chips').appendChild(chip);
    });

    $('form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var text = $('q').value.trim();
      if (!text) return;
      $('q').value = '';
      ask(text);
    });

    /* ---------- 回答问题（✅ 这一段可以改） ---------- */
    function answer(query) {
      var q = query.toLowerCase();
      var best = null, bestScore = 0;

      // 规则：问题里每出现一个触发词就加 1 分，分最高的那条胜出；一条都没命中就说答不上来
      (kb.qa || []).forEach(function (item) {
        var score = 0;
        (item.keys || []).forEach(function (k) {
          if (q.indexOf(String(k).toLowerCase()) !== -1) score++;
        });
        if (score > bestScore) { bestScore = score; best = item; }
      });

      return best ? best.answer : kb.fallback;
    }

    function ask(text) {
      say('me', text);
      setTimeout(function () { say('bot', answer(text)); }, 180);
    }

  }).catch(function (err) {
    // 出错时不要留一个空白页，至少告诉你哪里不对
    $('tagline').textContent = '内容加载失败：' + err.message;
    console.error(err);
  });
}

/* 往对话记录里加一条气泡（⛔ 不要动） */
function say(who, text) {
  var log = $('log');
  if (!log) return;
  log.appendChild(h('div', { class: 'msg ' + who }, h('div', { class: 'bubble' }, text)));
  log.scrollTop = log.scrollHeight;
}
