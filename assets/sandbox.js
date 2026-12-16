/* =========================================================
   assets/sandbox.js —— 量化页的「回测沙盒」
   纯浏览器计算：不联网、不调用任何接口、不存任何数据。
   算法和 tools/backtest.py 完全一致（信号用当日收盘算，次一交易日成交），
   所以你在这里拖出来的东西，跟用 Python 脚本跑出来的是同一个结果。

   ⛔ 不建议改：sma / backtest / metrics 三个函数（改错了数字会骗你自己）
   ✅ 可以改：滑块的范围（HTML 里的 min/max）、演示数据的条数 demoSeries()
   ========================================================= */

(function () {

  /* ---------- 小工具 ---------- */

  // 自己带一个取元素的函数，不依赖 site.js 的加载顺序
  function $(id) { return document.getElementById(id); }

  // 自己带一个建元素的函数：h('div', {class:'x'}, '文字')
  function h(tag, attrs) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }

  // 可复现的伪随机数：同一个种子，每次打开页面数据都一样
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // 演示数据：随机游走。⚠️ 不是真实行情，只用来让你体会「参数变了结果怎么变」。
  function demoSeries() {
    var rnd = mulberry32(20261216);
    var price = 100, out = [], start = new Date(2024, 0, 1);
    for (var i = 0; i < 500; i++) {
      price *= 1 + (rnd() * 0.04 - 0.0195);
      var d = new Date(start.getTime() + i * 86400000);
      out.push([d.toISOString().slice(0, 10), Math.round(price * 100) / 100]);
    }
    return out;
  }

  // 解析粘贴进来的 CSV：日期, 收盘价
  function parseCSV(text) {
    var lines = text.split(/\r?\n/), rows = [], skipped = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var parts = line.split(/[,;\t]+/);
      if (parts.length < 2) { skipped++; continue; }
      var price = parseFloat(parts[1].trim());
      if (!isFinite(price) || price <= 0) { skipped++; continue; }
      rows.push([parts[0].trim(), price]);
    }
    return { rows: rows, skipped: skipped };
  }

  /* ---------- 指标（和 backtest.py 一一对应） ---------- */

  function sma(values, window) {
    var out = [], total = 0;
    for (var i = 0; i < values.length; i++) {
      total += values[i];
      if (i >= window) total -= values[i - window];
      out.push(i >= window - 1 ? total / window : null);
    }
    return out;
  }

  function backtest(closes, short, long, fee, slip) {
    var maS = sma(closes, short), maL = sma(closes, long);
    var cash = 1, shares = 0, equity = [], trades = 0, want = false;
    for (var i = 0; i < closes.length; i++) {
      var price = closes[i];
      if (want && shares === 0) {
        shares = cash / (price * (1 + slip) * (1 + fee));
        cash = 0; trades++;
      } else if (!want && shares > 0) {
        cash = shares * price * (1 - slip) * (1 - fee);
        shares = 0; trades++;
      }
      equity.push(cash + shares * price);
      if (maS[i] !== null && maL[i] !== null) want = maS[i] > maL[i];
    }
    if (shares > 0) equity[equity.length - 1] = shares * closes[closes.length - 1];
    return { equity: equity, trades: trades };
  }

  function metrics(equity, trades) {
    var peak = equity[0], worst = 0;
    for (var i = 0; i < equity.length; i++) {
      if (equity[i] > peak) peak = equity[i];
      var dd = equity[i] / peak - 1;
      if (dd < worst) worst = dd;
    }
    var daily = [];
    for (var j = 1; j < equity.length; j++) daily.push(equity[j] / equity[j - 1] - 1);
    var mean = 0, sd = 0;
    if (daily.length > 1) {
      for (var k = 0; k < daily.length; k++) mean += daily[k];
      mean /= daily.length;
      for (var m = 0; m < daily.length; m++) sd += (daily[m] - mean) * (daily[m] - mean);
      sd = Math.sqrt(sd / (daily.length - 1));
    }
    var total = equity[equity.length - 1] / equity[0];
    var roi = total > 0 ? (Math.pow(total, 252 / equity.length) - 1) * 100 : -100;
    return {
      roi: roi,
      maxdd: worst * 100,
      sharpe: sd === 0 ? 0 : mean / sd * Math.sqrt(252),
      trades: trades,
      final: equity[equity.length - 1]
    };
  }

  /* ---------- 画图 ---------- */

  function drawChart(series, labels) {
    var W = 680, H = 220, padL = 8, padR = 8, padT = 12, padB = 20;
    var all = series[0].data.concat(series[1].data);
    var min = Math.min.apply(null, all), max = Math.max.apply(null, all);
    if (max === min) max = min + 1;
    var n = series[0].data.length;

    function x(i) { return padL + (W - padL - padR) * (i / (n - 1)); }
    function y(v) { return H - padB - (H - padT - padB) * ((v - min) / (max - min)); }

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'sb-chart');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '策略净值与买入持有净值对比');

    // 基准线（灰、虚线）先画，策略线压在上面
    [1, 0].forEach(function (si) {
      var s = series[si];
      var pts = s.data.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
      var pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      pl.setAttribute('fill', 'none');
      pl.setAttribute('stroke', s.stroke);
      pl.setAttribute('stroke-width', si === 0 ? '2' : '1.5');
      pl.setAttribute('stroke-linejoin', 'round');
      pl.setAttribute('stroke-linecap', 'round');
      if (si === 1) pl.setAttribute('stroke-dasharray', '4 4');
      pl.setAttribute('points', pts);
      svg.appendChild(pl);
    });

    // 悬停指示线
    var guide = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    guide.setAttribute('y1', padT); guide.setAttribute('y2', H - padB);
    guide.setAttribute('stroke', 'var(--fg-faint)'); guide.setAttribute('stroke-width', '1');
    guide.setAttribute('visibility', 'hidden');
    svg.appendChild(guide);

    var hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    hit.setAttribute('x', 0); hit.setAttribute('y', 0);
    hit.setAttribute('width', W); hit.setAttribute('height', H);
    hit.setAttribute('fill', 'transparent');
    svg.appendChild(hit);

    var tip = $('sbTip');
    function onMove(ev) {
      var box = svg.getBoundingClientRect();
      var px = (ev.clientX - box.left) / box.width * W;
      var i = Math.round((px - padL) / (W - padL - padR) * (n - 1));
      if (i < 0) i = 0; if (i > n - 1) i = n - 1;
      guide.setAttribute('x1', x(i)); guide.setAttribute('x2', x(i));
      guide.setAttribute('visibility', 'visible');
      tip.textContent = labels[i] + '　策略 ' + series[0].data[i].toFixed(3) + '　买入持有 ' + series[1].data[i].toFixed(3);
      tip.hidden = false;
    }
    hit.addEventListener('mousemove', onMove);
    hit.addEventListener('touchmove', function (ev) {
      if (ev.touches && ev.touches[0]) onMove(ev.touches[0]);
    }, { passive: true });
    hit.addEventListener('mouseleave', function () {
      guide.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    });
    return svg;
  }

  /* ---------- 状态与渲染 ---------- */

  var rows = demoSeries();
  var source = 'demo';
  var lastRun = null;                                  // 最近一次算出来的结果
  var DEFAULT = { short: 5, long: 20, fee: 0.05, slip: 0.1 };   // 手续费、滑点单位是「百分之」

  function readParams() {
    return {
      short: parseInt($('sbShort').value, 10),
      long: parseInt($('sbLong').value, 10),
      fee: parseFloat($('sbFee').value) / 100,
      slip: parseFloat($('sbSlip').value) / 100
    };
  }

  function syncLabels(p) {
    $('sbShortV').textContent = p.short;
    $('sbLongV').textContent = p.long;
    $('sbFeeV').textContent = p.fee.toFixed(2);
    $('sbSlipV').textContent = p.slip.toFixed(2);
  }

  function render() {
    var p = readParams();
    if (p.short >= p.long) {                       // 短期必须小于长期：谁超了就推另一个
      if (p.short + 1 <= 120) { p.long = p.short + 1; $('sbLong').value = p.long; }
      else { p.short = p.long - 1; $('sbShort').value = p.short; }
    }
    syncLabels(p);

    var closes = rows.map(function (r) { return r[1]; });
    var labels = rows.map(function (r) { return r[0]; });
    var res = backtest(closes, p.short, p.long, p.fee, p.slip);
    var m = metrics(res.equity, res.trades);
    var bh = closes.map(function (v) { return v / closes[0]; });
    var m0 = metrics(backtest(closes, p.short, p.long, 0, 0).equity, res.trades);

    // 指标卡
    var box = $('sbMetrics');
    box.textContent = '';
    [
      ['年化收益', (m.roi >= 0 ? '+' : '') + m.roi.toFixed(1) + '%', m.roi >= 0 ? 'up' : 'down'],
      ['最大回撤', m.maxdd.toFixed(1) + '%', 'down'],
      ['夏普比率', m.sharpe.toFixed(2), ''],
      ['交易次数', String(m.trades), ''],
      ['买入持有期末', bh[bh.length - 1].toFixed(3), '']
    ].forEach(function (it) {
      box.appendChild(h('div', { class: 'sb-metric' },
        h('div', { class: 'sb-metric-name' }, it[0]),
        h('div', { class: 'sb-metric-val num ' + it[2] }, it[1])
      ));
    });

    // 图
    var chart = $('sbChart');
    chart.textContent = '';
    var up = res.equity[res.equity.length - 1] >= res.equity[0];
    chart.appendChild(drawChart([
      { data: res.equity, stroke: up ? 'var(--up)' : 'var(--down)' },
      { data: bh, stroke: 'var(--fg-faint)' }
    ], labels));

    // 摩擦提示：把手续费和滑点抹掉会差多少
    var gap = m0.roi - m.roi;
    $('sbFriction').textContent = gap > 0.05
      ? '如果不算手续费和滑点，年化会变成 ' + m0.roi.toFixed(1) + '%——凭空多出 ' + gap.toFixed(1) + ' 个百分点。'
      : (gap < -0.05 ? '这一组参数下，不计摩擦反而更低（' + m0.roi.toFixed(1) + '%），说明收益主要来自运气而不是策略。'
        : '这一组参数下，摩擦的影响很小。');

    // 数据来源说明
    $('sbSource').textContent = source === 'demo'
      ? '当前用的是演示数据：500 天随机生成的走势，不是任何真实标的，不能当结论看。'
      : '当前用的是你粘贴的行情：' + rows.length + ' 行，从 ' + labels[0] + ' 到 ' + labels[labels.length - 1] + '。';

    // 记住这次结果，点「复制成 runs 条目」时要用
    var step = Math.max(1, Math.floor(res.equity.length / 240));
    var curve = res.equity.filter(function (_, i) { return i % step === 0; })
      .map(function (v) { return Math.round(v * 10000) / 10000; });
    lastRun = {
      name: '双均线 ' + p.short + '/' + p.long,
      period: labels[0] + ' ~ ' + labels[labels.length - 1],
      benchmark: '买入持有',
      roi: Math.round(m.roi * 100) / 100,
      maxdd: Math.round(m.maxdd * 100) / 100,
      sharpe: Math.round(m.sharpe * 100) / 100,
      trades: m.trades,
      equity: curve,
      note: '手续费 ' + p.fee.toFixed(2) + '%、滑点 ' + p.slip.toFixed(2) + '%；' +
            '信号用当日收盘算，次一交易日成交。基准买入持有同期净值 ' + bh[bh.length - 1].toFixed(2) + '。'
    };
  }

  /* ---------- 事件绑定 ---------- */

  function init() {
    if (!$('sbShort')) return;                     // 页面里没有沙盒就什么都不做

    ['sbShort', 'sbLong', 'sbFee', 'sbSlip'].forEach(function (id) {
      $(id).addEventListener('input', render);
    });

    $('sbZero').addEventListener('click', function () {
      $('sbFee').value = 0; $('sbSlip').value = 0; render();
    });

    $('sbReset').addEventListener('click', function () {
      $('sbShort').value = DEFAULT.short; $('sbLong').value = DEFAULT.long;
      $('sbFee').value = DEFAULT.fee; $('sbSlip').value = DEFAULT.slip;
      render();
    });

    $('sbCsvToggle').addEventListener('click', function () {
      var box = $('sbCsvBox');
      box.hidden = !box.hidden;
      $('sbCsvToggle').textContent = box.hidden ? '换成自己的行情数据' : '收起数据输入框';
    });

    $('sbCsvApply').addEventListener('click', function () {
      var msg = $('sbCsvMsg');
      var parsed = parseCSV($('sbCsv').value);
      if (parsed.rows.length < 30) {
        msg.textContent = '只解析出 ' + parsed.rows.length + ' 行有效数据，至少需要 30 行（格式：日期, 收盘价）。';
        msg.className = 'sb-msg warn';
        return;
      }
      parsed.rows.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
      rows = parsed.rows;
      source = 'csv';
      msg.textContent = '已载入 ' + rows.length + ' 行' + (parsed.skipped ? '，跳过 ' + parsed.skipped + ' 行无法解析的内容' : '') + '。';
      msg.className = 'sb-msg ok';
      render();
    });

    $('sbCsvDemo').addEventListener('click', function () {
      rows = demoSeries();
      source = 'demo';
      $('sbCsvMsg').textContent = '已换回演示数据。';
      $('sbCsvMsg').className = 'sb-msg';
      render();
    });

    // 把当前结果复制成 content/quant.json 里 runs 的一条
    if ($('sbCopy')) $('sbCopy').addEventListener('click', function () {
      var msg = $('sbCopyMsg');
      if (!lastRun) return;
      var text = JSON.stringify(lastRun, null, 2);
      var warn = source === 'demo'
        ? '⚠️ 注意：这是演示数据算出来的，贴到网站上是骗人。先换成真实行情再复制。'
        : '';
      function done() {
        msg.textContent = warn || '已复制。粘贴到 content/quant.json 的 "runs" 数组里，然后提交推送。';
        msg.className = 'sb-msg ' + (warn ? 'warn' : 'ok');
      }
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'absolute';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); done(); }
        catch (e) { msg.textContent = '复制失败，请手动复制：' + text.slice(0, 60) + '…'; msg.className = 'sb-msg warn'; }
        document.body.removeChild(ta);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else {
        fallback();
      }
    });

    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
