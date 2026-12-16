/* =========================================================
   assets/site.js —— 首页问答的逻辑
   文件位置：C:\Users\dhhou\WorkBuddy\2026-12-11-14-04-07\site\assets\site.js

   ⛔ 不要动：loadJSON / h / $ / 主题切换 / say()。改了容易整页报错。
   ✅ 可以改：answer() 里的计分规则（想让它更聪明的话），以及 renderNow() 的排版。
   想改内容 → 去改 content/public.json（问答）和 content/now.json（近况条），不用碰这个文件。

   小技巧：在网址后面加 ?debug=1 ，回答下面会显示「命中了哪些触发词」，方便你排查它为什么答错。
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

// 调试模式：网址带 ?debug=1 时显示命中的触发词
var DEBUG = /[?&]debug=1/.test(location.search);

/* ---------- 首页 ---------- */
function renderHome() {
  $('year').textContent = new Date().getFullYear();

  // 近况条单独读，失败就算了（不影响到对话框）
  loadJSON('content/now.json').then(renderNow).catch(function () { /* 没有这个文件就不显示 */ });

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

    /* ---------- 回答问题（✅ 这一段可以改） ----------
       规则：
         1. 长度 < 2 的触发词直接忽略（太短，容易乱命中）
         2. 问题里每出现一个触发词，就加上「这个触发词的长度」分——越具体的词分越高
         3. 分最高的那条胜出；一条都没命中就返回 fallback，并附上「你是不是想问」
    */
    function answer(query) {
      var q = String(query).toLowerCase().trim();
      var best = null, bestScore = 0, bestHits = [];

      (kb.qa || []).forEach(function (item) {
        var score = 0, hits = [];
        (item.keys || []).forEach(function (k) {
          k = String(k).toLowerCase();
          if (k.length < 2) return;
          if (q.indexOf(k) !== -1) { score += k.length; hits.push(k); }
        });
        if (score > bestScore) { bestScore = score; best = item; bestHits = hits; }
      });

      if (best) return { text: best.answer, link: best.link, hits: bestHits };
      return { text: kb.fallback, hits: [], suggest: suggest(q) };
    }

    // 答不上来时，从预设问题里挑两个最像的，给访客点
    function suggest(q) {
      var scored = (kb.questions || []).map(function (t) {
        var n = 0, low = t.toLowerCase();
        for (var i = 0; i < q.length; i++) {
          if (q[i].trim() && low.indexOf(q[i]) !== -1) n++;
        }
        return { t: t, n: n };
      }).filter(function (s) { return s.n > 0; })
        .sort(function (a, b) { return b.n - a.n; });
      return scored.slice(0, 2).map(function (s) { return s.t; });
    }

    function ask(text) {
      say('me', text);
      setTimeout(function () {
        var a = answer(text);
        var extra = [];

        if (a.link && a.link.href) {
          extra.push(h('a', { class: 'bubble-link', href: a.link.href }, a.link.label || '去看看'));
        }
        (a.suggest || []).forEach(function (s) {
          var b = h('button', { class: 'chip', type: 'button' }, '你是不是想问：' + s);
          b.addEventListener('click', function () { ask(s); });
          extra.push(b);
        });

        say('bot', a.text, extra, a.hits);
      }, 180);
    }

  }).catch(function (err) {
    // 出错时不要留一个空白页，至少告诉你哪里不对
    $('tagline').textContent = '内容加载失败：' + err.message;
    console.error(err);
  });
}

/* ---------- 近况条（✅ 排版可以改） ---------- */
function renderNow(now) {
  var box = $('nowbar');
  if (!box || !now || !(now.items || []).length) return;

  box.innerHTML = '';
  box.appendChild(h('span', { class: 'now-title' }, now.title || '最近在修'));

  var ul = h('ul', { class: 'now-list' });
  (now.items || []).slice(0, 3).forEach(function (t) { ul.appendChild(h('li', {}, t)); });
  box.appendChild(ul);

  if (now.updated) box.appendChild(h('span', { class: 'now-date mono' }, '更新于 ' + now.updated));
  box.hidden = false;
}

/* 往对话记录里加一条气泡（⛔ 不要动）
   extra：气泡里额外放的元素（链接、推荐问题）；hits：调试时显示命中的触发词 */
function say(who, text, extra, hits) {
  var log = $('log');
  if (!log) return;

  var bubble = h('div', { class: 'bubble' }, text);

  if (extra && extra.length) {
    var wrap = h('div', { class: 'bubble-extra' });
    extra.forEach(function (n) { wrap.appendChild(n); });
    bubble.appendChild(wrap);
  }
  if (DEBUG && hits && hits.length) {
    bubble.appendChild(h('div', { class: 'bubble-hits mono' }, '命中：' + hits.join(' / ')));
  }

  log.appendChild(h('div', { class: 'msg ' + who }, bubble));
  log.scrollTop = log.scrollHeight;
}
