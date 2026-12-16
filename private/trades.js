/* =========================================================
   private/trades.js —— 交易复盘板块
   图片交给谁：只交给「你自己浏览器里的 OCR」，识别完就丢，不上传、不保存图片本身。
   谁在分析：这一页的 JS 做机械统计（成本、费用、胜率）；行为模式要靠你写的复盘笔记。

   ⛔ 不要动：parseOCR / calcCost / summarize 三个函数（改错了数字会骗你自己）
   ✅ 可以改：表单字段、统计面板显示什么、initTrades 里的渲染顺序

   数据存哪：
     1. 平时存在这台设备的 localStorage（键 pd:trades）
     2. 点「导出 data.plain.json」时合并进 trades 字段
     3. tools/update.bat 加密后提交 —— 仓库里永远只有密文
   ========================================================= */

(function () {

  var LS_KEY = 'pd:trades';

  /* ---------- 默认费率（国信常见值，可以按你的交割单改） ---------- */
  var DEFAULT_CFG = {
    feeRate: 0.00025,      // 佣金费率（万2.5）
    minFee: 5,             // 单笔最低佣金（元）
    stampRate: 0.0005,     // 印花税，只在卖出时收（万5）
    transferRate: 0.00001  // 过户费（十万分之1）
  };

  var TR = null;   // { cfg, capital, days: [ { date, note, fills: [], positions: [] } ] }

  /* ---------- 存取 ---------- */

  function load() {
    var base = (window.DATA && window.DATA.trades) || null;
    var local = null;
    try { local = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { local = null; }
    var src = local || base || {};
    TR = {
      cfg: Object.assign({}, DEFAULT_CFG, src.cfg || {}),
      capital: typeof src.capital === 'number' ? src.capital : 0,
      days: Array.isArray(src.days) ? src.days : []
    };
    return TR;
  }

  function save() {
    localStorage.setItem(LS_KEY, JSON.stringify(TR));
  }

  /* ---------- 成本估算（单笔） ---------- */

  // 一笔买入或卖出要花多少钱
  function calcCost(amount, side, cfg) {
    var commission = Math.max(cfg.minFee, amount * cfg.feeRate);
    var stamp = side === 'sell' ? amount * cfg.stampRate : 0;
    var transfer = amount * cfg.transferRate;
    var total = commission + stamp + transfer;
    return {
      commission: commission,
      stamp: stamp,
      transfer: transfer,
      total: total,
      pct: amount > 0 ? total / amount * 100 : 0
    };
  }

  /* ---------- 汇总 ---------- */

  function summarize() {
    var buyAmt = 0, sellAmt = 0, fee = 0, buys = 0, sells = 0, pnl = 0;
    var days = {};
    TR.days.forEach(function (d) {
      (d.fills || []).forEach(function (f) {
        var gross = f.gross !== undefined ? f.gross : Math.abs(f.price * f.qty);
        var c = calcCost(gross, f.side, TR.cfg);
        var real = (f.fee === '' || f.fee === undefined || f.fee === null) ? null : Number(f.fee);
        fee += real !== null ? real : c.total;      // 真实费用优先，没有才估算
        if (f.side === 'buy') { buyAmt += gross; buys++; } else { sellAmt += gross; sells++; }
        days[d.date] = true;
      });
      (d.positions || []).forEach(function (p) {
        pnl += Number(p.pnl || 0);
      });
    });
    return {
      buyAmt: buyAmt, sellAmt: sellAmt, fee: fee, buys: buys, sells: sells,
      pnl: pnl, days: Object.keys(days).length,
      feePct: TR.capital > 0 ? fee / TR.capital * 100 : 0
    };
  }

  /* ---------- OCR 文本解析（国信持仓详情截图） ---------- */

  var NOISE = ['浮动盈亏', '当日参考盈亏', '持仓天数', '交易税费', '实现盈亏', '个股仓位',
               '查看BS点', '最新价', '分时量', '交易记录', '预估费用', '滚加笔记', '看行情',
               '更多建仓', '现价', '买入', '卖出', '价格', '数量', '金额', '日K', '分时',
               '至今', '现手', '额'];

  function parseOCR(text) {
    var out = {};
    var t = text.replace(/,/g, '');        // 去掉千分位逗号
    var lines = text.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);

    // 股票名：第一个 2~6 个纯汉字、且不在噪声表里的行
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^([\u4e00-\u9fa5]{2,6})$/);
      if (m && NOISE.indexOf(m[1]) === -1) { out.name = m[1]; break; }
    }

    var m1 = t.match(/现价\s*([\d.]+)/); if (m1) out.last = parseFloat(m1[1]);
    var m2 = t.match(/价格\s*([\d.]+)/); if (m2) out.price = parseFloat(m2[1]);
    var m3 = t.match(/数量\s*(\d+)/); if (m3) out.qty = parseInt(m3[1], 10);
    var m4 = t.match(/金额\s*[-−]?\s*([\d.]+)/); if (m4) out.amount = parseFloat(m4[1]);
    var m5 = t.match(/个股仓位\s*([\d.]+)\s*%/); if (m5) out.weight = parseFloat(m5[1]);
    var m6 = t.match(/浮动盈亏[\s\S]{0,24}?([-−]?[\d]+\.\d+)/); if (m6) out.pnl = parseFloat(m6[1].replace('−', '-'));
    var m7 = t.match(/(20\d\d-\d\d-\d\d)/); if (m7) out.date = m7[1];
    out.side = /卖出/.test(t) && !/买入/.test(t) ? 'sell' : 'buy';
    return out;
  }

  /* ---------- 渲染 ---------- */

  function el(id) { return document.getElementById(id); }

  function fmt(n, d) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toFixed(d === undefined ? 2 : d);
  }

  function clearBox(box) {
    while (box.firstChild) box.removeChild(box.firstChild);
  }

  function renderSummary() {
    var s = summarize();
    var box = el('trSummary');
    if (!box) return;
    clearBox(box);
    [
      ['累计买入', fmt(s.buyAmt) + ' 元', ''],
      ['累计卖出', fmt(s.sellAmt) + ' 元', ''],
      ['估算费用合计', fmt(s.fee) + ' 元', 'down'],
      ['费用 / 本金', s.feePct ? fmt(s.feePct) + '%' : '先填本金', s.feePct > 0.5 ? 'down' : ''],
      ['浮动盈亏合计', (s.pnl >= 0 ? '+' : '') + fmt(s.pnl) + ' 元', s.pnl >= 0 ? 'up' : 'down'],
      ['交易笔数', s.buys + ' 买 / ' + s.sells + ' 卖', ''],
      ['有记录的天数', String(s.days), '']
    ].forEach(function (it) {
      box.appendChild(h('div', { class: 'sb-metric' },
        h('div', { class: 'sb-metric-name' }, it[0]),
        h('div', { class: 'sb-metric-val num ' + it[2] }, it[1])
      ));
    });
  }

  function renderDays() {
    var box = el('trDays');
    if (!box) return;
    clearBox(box);
    if (!TR.days.length) {
      box.appendChild(h('div', { class: 'empty' }, '还没有记录。先在上面录一笔。'));
      return;
    }
    TR.days.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (d) {
      var card = h('div', { class: 'card', style: 'margin-bottom:14px' },
        h('div', { style: 'display:flex; justify-content:space-between; align-items:baseline; gap:10px' },
          h('h3', {}, d.date),
          h('span', { class: 'meta', style: 'margin:0' }, (d.fills || []).length + ' 笔成交')
        )
      );

      (d.fills || []).forEach(function (f) {
        var gross = f.gross !== undefined ? f.gross : Math.abs(f.price * f.qty);
        var c = calcCost(gross, f.side, TR.cfg);
        var real = (f.fee === '' || f.fee === undefined || f.fee === null) ? null : Number(f.fee);
        var fee = real !== null ? real : c.total;
        card.appendChild(h('div', { class: 'tr-line' },
          h('span', { class: 'tr-side ' + (f.side === 'buy' ? 'buy' : 'sell') }, f.side === 'buy' ? '买入' : '卖出'),
          h('span', { class: 'tr-name' }, f.name),
          h('span', { class: 'tr-num' }, fmt(f.price, 3) + ' × ' + f.qty),
          h('span', { class: 'tr-num' }, fmt(gross) + ' 元'),
          h('span', { class: 'tr-num down' }, (real !== null ? '实际费 ' : '估算费 ') + fmt(fee) + '（' + fmt(fee / gross * 100, 2) + '%）')
        ));
      });

      (d.positions || []).forEach(function (p) {
        card.appendChild(h('div', { class: 'tr-line muted' },
          h('span', { class: 'tr-side hold' }, '持仓'),
          h('span', { class: 'tr-name' }, p.name),
          h('span', { class: 'tr-num' }, '现价 ' + fmt(p.last, 2)),
          h('span', { class: 'tr-num ' + (p.pnl >= 0 ? 'up' : 'down') }, (p.pnl >= 0 ? '+' : '') + fmt(p.pnl)),
          h('span', { class: 'tr-num' }, '仓位 ' + fmt(p.weight, 1) + '%')
        ));
      });

      if (d.note) card.appendChild(h('p', { style: 'font-size:14px; margin-top:10px; color:var(--fg-muted)' }, d.note));

      var del = h('button', { class: 'chip', type: 'button', style: 'margin-top:10px; cursor:pointer' }, '删掉这一天');
      del.addEventListener('click', function () {
        if (!confirm('确定删掉 ' + d.date + ' 的记录？')) return;
        TR.days = TR.days.filter(function (x) { return x.date !== d.date; });
        save(); renderSummary(); renderDays();
      });
      card.appendChild(del);

      box.appendChild(card);
    });
  }

  /* ---------- 录入 ---------- */

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function updateCostHint() {
    var hint = el('trCostHint');
    if (!hint) return;
    var price = parseFloat(el('trPrice').value);
    var qty = parseInt(el('trQty').value, 10);
    var side = el('trSide').value;
    var amtRaw = el('trAmount') ? el('trAmount').value.trim() : '';
    if (!(price > 0) || !(qty > 0)) { hint.textContent = '填好价格和数量，这里会算这笔要花多少费用。'; hint.className = 'sb-msg'; return; }
    var gross = price * qty;

    if (amtRaw !== '') {
      var amt = Math.abs(parseFloat(amtRaw));
      var realFee = Math.abs(amt - gross);
      hint.textContent = '成交额 ' + fmt(gross) + ' 元，实际收付 ' + fmt(amt) + ' 元 → 反推出真实费用 ' +
        fmt(realFee) + ' 元，占 ' + fmt(realFee / gross * 100) + '%' +
        (realFee >= 4.9 && realFee <= 5.2 ? '（正好是 5 元最低佣金）' : '');
      hint.className = 'sb-msg ' + (realFee / gross > 0.005 ? 'warn' : 'ok');
      return;
    }

    var c = calcCost(gross, side, TR.cfg);
    hint.textContent = '成交额 ' + fmt(gross) + ' 元 → 佣金 ' + fmt(c.commission) +
      (side === 'sell' ? ' + 印花税 ' + fmt(c.stamp, 3) : '') +
      ' + 过户费 ' + fmt(c.transfer, 3) + ' = ' + fmt(c.total) + ' 元，占这笔 ' + fmt(c.pct) + '%' +
      (c.pct > 0.5 ? '  ⚠️ 最低佣金把费率抬高了' : '');
    hint.className = 'sb-msg ' + (c.pct > 0.5 ? 'warn' : '');
  }

  function addFill() {
    var date = el('trDate').value || todayStr();
    var name = el('trName').value.trim();
    var side = el('trSide').value;
    var price = parseFloat(el('trPrice').value);
    var qty = parseInt(el('trQty').value, 10);
    var feeRaw = el('trFee').value.trim();
    var amtRaw = el('trAmount').value.trim();
    var last = parseFloat(el('trLast').value);
    var pnl = parseFloat(el('trPnl').value);
    var weight = parseFloat(el('trWeight').value);
    var note = el('trNote').value.trim();
    var msg = el('trMsg');

    if (!name) { msg.textContent = '先填标的名称。'; msg.className = 'sb-msg warn'; return; }
    if (!(price > 0) || !(qty > 0)) { msg.textContent = '价格和数量要填对。'; msg.className = 'sb-msg warn'; return; }

    var day = TR.days.filter(function (d) { return d.date === date; })[0];
    if (!day) { day = { date: date, note: '', fills: [], positions: [] }; TR.days.push(day); }

    var gross = price * qty;                       // 成交额（不含费）
    var amount = amtRaw === '' ? gross : Math.abs(parseFloat(amtRaw));

    // 填了实际扣款/到账金额，就能反推真实费用：买入时 扣款=成交额+费用，卖出时 到账=成交额-费用
    var fee;
    if (feeRaw !== '') fee = Number(feeRaw);
    else if (amtRaw !== '') fee = Math.abs(amount - gross);
    else fee = '';                                 // 留空 → 用费率估算

    day.fills.push({
      name: name, side: side, price: price, qty: qty,
      gross: gross,
      amount: amount,
      fee: fee,
      feeReal: fee !== ''                          // true = 真实数字，false = 估算
    });

    // 填了现价就顺手记一条持仓快照
    if (last > 0) {
      var old = day.positions.filter(function (p) { return p.name === name; })[0];
      var pos = old || { name: name };
      pos.last = last;
      if (!isNaN(pnl)) pos.pnl = pnl;
      if (!isNaN(weight)) pos.weight = weight;
      if (!old) day.positions.push(pos);
    }

    if (note) day.note = day.note ? day.note + '\n' + note : note;

    save();
    renderSummary();
    renderDays();

    ['trName', 'trPrice', 'trQty', 'trFee', 'trAmount', 'trLast', 'trPnl', 'trWeight', 'trNote'].forEach(function (id) {
      el(id).value = '';
    });
    updateCostHint();
    msg.textContent = '已记到 ' + date + '（只存在这台设备，导出并加密提交后才会永久保存）。';
    msg.className = 'sb-msg ok';
  }

  /* ---------- OCR ---------- */

  function runOCR(file) {
    var msg = el('trOcrMsg');
    if (!window.Tesseract) {
      msg.textContent = 'OCR 引擎没加载出来（可能是网络问题），手动填表即可。';
      msg.className = 'sb-msg warn';
      return;
    }
    msg.textContent = '识别中…第一次要下载中文识别包，可能要等十几秒。图片不会上传。';
    msg.className = 'sb-msg';

    window.Tesseract.recognize(file, 'chi_sim')
      .then(function (res) {
        var p = parseOCR(res.data.text || '');
        if (p.name) el('trName').value = p.name;
        if (p.side) el('trSide').value = p.side;
        if (p.price) el('trPrice').value = p.price;
        if (p.qty) el('trQty').value = p.qty;
        if (p.amount) el('trAmount').value = p.amount;
        if (p.last) el('trLast').value = p.last;
        if (p.pnl !== undefined && !isNaN(p.pnl)) el('trPnl').value = p.pnl;
        if (p.weight) el('trWeight').value = p.weight;
        if (p.date) el('trDate').value = p.date;
        updateCostHint();

        var got = Object.keys(p).filter(function (k) { return p[k] !== undefined; });
        msg.textContent = got.length
          ? '识别出：' + got.join('、') + '。⚠️ 数字可能认错，请对照截图逐项核对再点「记一笔」。'
          : '没认出可用的字段，手动填吧。';
        msg.className = 'sb-msg ' + (got.length ? 'ok' : 'warn');

        var raw = el('trOcrRaw');
        if (raw) { raw.textContent = res.data.text || ''; raw.hidden = false; }
      })
      .catch(function (err) {
        msg.textContent = '识别失败：' + err.message;
        msg.className = 'sb-msg warn';
      });
  }

  /* ---------- 启动 ---------- */

  function initTrades() {
    if (!el('trSummary')) return;           // 页面里没有复盘板块就什么都不做
    load();
    el('trDate').value = todayStr();
    if (TR.capital) el('trCapital').value = TR.capital;

    ['trPrice', 'trQty', 'trSide', 'trAmount'].forEach(function (id) {
      el(id).addEventListener('input', updateCostHint);
      el(id).addEventListener('change', updateCostHint);
    });

    el('trAdd').addEventListener('click', addFill);

    el('trCapital').addEventListener('input', function () {
      var v = parseFloat(el('trCapital').value);
      TR.capital = isNaN(v) ? 0 : v;
      save(); renderSummary();
    });

    el('trFeeRate').value = TR.cfg.feeRate * 10000;
    el('trMinFee').value = TR.cfg.minFee;
    el('trCfgSave').addEventListener('click', function () {
      var r = parseFloat(el('trFeeRate').value);
      var m = parseFloat(el('trMinFee').value);
      if (r > 0) TR.cfg.feeRate = r / 10000;
      if (m >= 0) TR.cfg.minFee = m;
      save(); updateCostHint(); renderSummary(); renderDays();
      el('trCfgMsg').textContent = '费率已保存（只存在这台设备）。';
    });

    el('trOcr').addEventListener('change', function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (f) runOCR(f);
      ev.target.value = '';
    });

    el('trClear').addEventListener('click', function () {
      if (!confirm('清空这台设备上的全部交易记录？已提交到仓库的不受影响。')) return;
      localStorage.removeItem(LS_KEY);
      load(); renderSummary(); renderDays();
      el('trMsg').textContent = '已清空本机记录。';
    });

    updateCostHint();
    renderSummary();
    renderDays();
  }

  /* 给 app.js 用：导出时把 trades 一起写进明文 */
  function exportTrades() {
    return JSON.parse(JSON.stringify(TR));
  }

  window.initTrades = initTrades;
  window.exportTrades = exportTrades;

})();
