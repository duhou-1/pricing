#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
tools/backtest.py —— 最朴素的回测脚本（只用 Python 标准库，不用装任何包）

它做什么：
  1. 读一份 CSV 行情（日期 + 收盘价）
  2. 跑一个「双均线」策略：短期均线上穿长期均线就买，下穿就卖
  3. 撮合时扣掉手续费和滑点
  4. 算年化收益、最大回撤、夏普比率、交易次数
  5. 打印一段 JSON —— 直接粘贴到 content/quant.json 的 "runs" 数组里

用法：
  python tools/backtest.py --csv 行情.csv --short 5 --long 20
  python tools/backtest.py --selftest        # 不需要 CSV，用随机数据验证脚本能跑（结果不能贴到网站）

CSV 格式要求：
  第一列日期，第二列收盘价。可以有表头（表头里带 date / close / 收盘 都能识别）。

⚠️ 这是教学用的最简版本：只支持做多、满仓、不考虑停牌和涨跌停。
   真正用起来之前，先把它的假设读懂。
"""

import argparse
import csv
import json
import math
import random
import sys


# ---------- 1. 读数据 ----------
def read_csv(path):
    """返回 [(日期, 收盘价), ...]，按日期从早到晚。"""
    rows = []
    with open(path, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        for i, line in enumerate(reader):
            if len(line) < 2:
                continue
            date, close = line[0].strip(), line[1].strip()
            # 跳过表头：第二列不是数字就当表头
            try:
                price = float(close)
            except ValueError:
                if i == 0:
                    continue
                raise ValueError("第 %d 行收盘价不是数字：%r" % (i + 1, close))
            rows.append((date, price))
    if len(rows) < 30:
        sys.exit("数据太短（至少要 30 行），跑不出有意义的均线。")
    rows.sort(key=lambda r: r[0])
    return rows


# ---------- 2. 指标 ----------
def moving_average(values, window):
    """简单移动平均。前 window-1 天没有值，返回 None。"""
    out = [None] * len(values)
    total = 0.0
    for i, v in enumerate(values):
        total += v
        if i >= window:
            total -= values[i - window]
        if i >= window - 1:
            out[i] = total / window
    return out


def max_drawdown(equity):
    """最大回撤（百分数，负数表示跌了多少）。"""
    peak = equity[0]
    worst = 0.0
    for v in equity:
        peak = max(peak, v)
        worst = min(worst, v / peak - 1)
    return round(worst * 100, 2)


def sharpe(daily_returns):
    """夏普比率：无风险利率按 0 算，年化 252 个交易日。"""
    if len(daily_returns) < 2:
        return 0.0
    mean = sum(daily_returns) / len(daily_returns)
    var = sum((r - mean) ** 2 for r in daily_returns) / (len(daily_returns) - 1)
    sd = math.sqrt(var)
    if sd == 0:
        return 0.0
    return round(mean / sd * math.sqrt(252), 2)


def annualized(equity, days):
    """年化收益（百分数）。"""
    if days <= 0 or equity[0] <= 0:
        return 0.0
    total = equity[-1] / equity[0]
    if total <= 0:
        return -100.0
    return round((total ** (252.0 / days) - 1) * 100, 2)


# ---------- 3. 回测 ----------
def backtest(rows, short, long, fee, slip):
    """
    规则：
      - 今天的信号用「今天收盘价」算，但成交价用「明天收盘价」，避免用到未来数据
      - 买入/卖出都要扣手续费（fee）和滑点（slip），都按成交额的比例算
    """
    closes = [p for _, p in rows]
    ma_s = moving_average(closes, short)
    ma_l = moving_average(closes, long)

    cash = 1.0          # 净值从 1 开始
    shares = 0.0
    equity = []
    trades = 0
    want_hold = False    # 明天想不想持仓

    for i in range(len(closes)):
        price = closes[i]

        # --- 撮合：按昨天收盘产生的信号，在今天收盘成交 ---
        if want_hold and shares == 0.0:
            cost = price * (1 + slip)          # 滑点：买贵一点
            shares = cash / (cost * (1 + fee))  # 手续费：从成交额里扣
            cash = 0.0
            trades += 1
        elif (not want_hold) and shares > 0.0:
            cash = shares * price * (1 - slip) * (1 - fee)
            shares = 0.0
            trades += 1

        equity.append(cash + shares * price)

        # --- 信号：今天收盘算出来的，决定明天怎么做 ---
        if ma_s[i] is not None and ma_l[i] is not None:
            want_hold = ma_s[i] > ma_l[i]

    # 最后一天如果还持仓，按收盘价折算回现金（不加手续费，避免虚增）
    if shares > 0.0:
        cash = shares * closes[-1]
        equity[-1] = cash

    daily = [equity[i] / equity[i - 1] - 1 for i in range(1, len(equity))]
    return equity, daily, trades


def buy_and_hold(rows):
    """基准：一直持有不动。"""
    closes = [p for _, p in rows]
    return [p / closes[0] for p in closes]


# ---------- 4. 组装结果 ----------
def build_run(rows, equity, daily, trades, args):
    # 净值曲线太长的话等距抽样到最多 240 个点，页面画起来不卡
    step = max(1, len(equity) // 240)
    curve = [round(v, 4) for v in equity[::step]]
    if curve[-1] != round(equity[-1], 4):
        curve.append(round(equity[-1], 4))

    bh = buy_and_hold(rows)
    return {
        "name": "%s %d/%d" % (args.name, args.short, args.long),
        "period": "%s ~ %s" % (rows[0][0], rows[-1][0]),
        "benchmark": args.benchmark,
        "roi": annualized(equity, len(equity)),
        "maxdd": max_drawdown(equity),
        "sharpe": sharpe(daily),
        "trades": trades,
        "equity": curve,
        "note": "手续费 %s、滑点 %s；信号用当日收盘算，次一交易日成交。"
                "基准买入持有同期净值 %.2f。"
                % (args.fee, args.slip, bh[-1]),
    }


def main():
    ap = argparse.ArgumentParser(description="最简双均线回测")
    ap.add_argument("--csv", help="行情 CSV：日期, 收盘价")
    ap.add_argument("--short", type=int, default=5, help="短期均线天数（默认 5）")
    ap.add_argument("--long", type=int, default=20, help="长期均线天数（默认 20）")
    ap.add_argument("--fee", type=float, default=0.0005, help="手续费比例（默认 0.0005 = 万五）")
    ap.add_argument("--slip", type=float, default=0.001, help="滑点比例（默认 0.001 = 千一）")
    ap.add_argument("--name", default="双均线", help="策略名字，会显示在页面上")
    ap.add_argument("--benchmark", default="买入持有", help="基准的名字")
    ap.add_argument("--selftest", action="store_true", help="用随机数据验证脚本能跑")
    ap.add_argument("--out", help="把结果写成 UTF-8 文件（终端中文乱码时用这个）")
    args = ap.parse_args()

    if args.selftest:
        import datetime
        random.seed(7)
        price, rows = 100.0, []
        start = datetime.date(2024, 1, 1)
        for d in range(400):
            price *= 1 + random.uniform(-0.02, 0.021)
            rows.append(((start + datetime.timedelta(days=d)).isoformat(), round(price, 2)))
        print("【自检】下面是随机生成的数据算出来的，只用来确认脚本能跑，"
              "绝对不要贴到网站上。\n")
    elif args.csv:
        rows = read_csv(args.csv)
    else:
        ap.print_help()
        sys.exit(1)

    if args.short >= args.long:
        sys.exit("短期均线天数必须小于长期均线天数。")

    equity, daily, trades = backtest(rows, args.short, args.long, args.fee, args.slip)
    run = build_run(rows, equity, daily, trades, args)
    text = json.dumps(run, ensure_ascii=False, indent=2)

    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
        print("已写入 %s（UTF-8）。打开它，把内容粘贴到 content/quant.json 的 \"runs\" 数组里。" % args.out)
    else:
        print("把它粘贴到 content/quant.json 的 \"runs\" 数组里（注意前面那条后面要补逗号）：\n")
        print(text)


if __name__ == "__main__":
    main()
