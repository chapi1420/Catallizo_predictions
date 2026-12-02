"use strict";

const $ = (id) => document.getElementById(id);
const state = { data: null, range: 252, ticker: null, quoteTimer: null, hovering: false };

// ---------- formatting ----------
const fixed = (v, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v, d = 2) => `${fixed(v * 100, d)}%`;
const signed = (v, d = 2) => `${v >= 0 ? "+" : ""}${fixed(v * 100, d)}%`;
const compact = (v) =>
  v >= 1e9 ? `${fixed(v / 1e9)}B` : v >= 1e6 ? `${fixed(v / 1e6)}M` : v >= 1e3 ? `${fixed(v / 1e3)}K` : fixed(v, 0);
const tone = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
const SIDE_CLASS = { BUY: "up", SELL: "down", HOLD: "" };

// ---------- data ----------
async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

async function loadWatchlist() {
  const list = await getJSON("/api/watchlist");
  $("watchlist").innerHTML = list.map((t) => `<button data-ticker="${t.ticker}">${t.ticker}</button>`).join("");
  $("watchlist").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) select(b.dataset.ticker);
  });
  return list;
}

async function select(ticker, refresh = false) {
  ticker = ticker.trim().toUpperCase();
  if (!ticker) return;
  state.ticker = ticker;
  history.replaceState(null, "", `#${ticker}`);
  document.querySelectorAll("#watchlist button").forEach((b) => b.classList.toggle("on", b.dataset.ticker === ticker));
  $("status").className = "status";
  $("status").textContent = `Loading ${ticker}…`;
  document.body.classList.add("loading");
  $("refresh").classList.add("spin");
  clearInterval(state.quoteTimer);
  try {
    const data = await getJSON(`/api/analysis/${encodeURIComponent(ticker)}${refresh ? "?refresh=true" : ""}`);
    if (state.ticker !== ticker) return;
    state.data = data;
    if (data.ticker !== ticker) {
      state.ticker = data.ticker; // e.g. BTC-USD -> BTC-USDT
      history.replaceState(null, "", `#${data.ticker}`);
    }
    $("status").textContent = "";
    render();
    startQuotes();
  } catch (err) {
    $("status").className = "status error";
    $("status").textContent = `${ticker}: ${err.message}`;
  } finally {
    document.body.classList.remove("loading");
    $("refresh").classList.remove("spin");
  }
}

// ---------- live quotes ----------
function startQuotes() {
  clearInterval(state.quoteTimer);
  const every = state.data.delayed ? 30000 : 3000;
  state.quoteTimer = setInterval(pollQuote, every);
  setUpdated(new Date());
}

async function pollQuote() {
  const ticker = state.ticker;
  try {
    const q = await getJSON(`/api/quote/${encodeURIComponent(ticker)}`);
    if (state.ticker === q.ticker && state.data) applyQuote(q);
  } catch {
    // keep the last price; the next poll will try again
  }
}

function applyQuote(q) {
  const d = state.data;
  const before = d.price;
  d.price = q.price;
  d.change_1d = q.price / d.previous_close - 1;
  if (d.live_bar) {
    const c = d.chart;
    const i = c.close.length - 1;
    c.close[i] = q.price;
    c.high[i] = Math.max(c.high[i], q.price);
    c.low[i] = Math.min(c.low[i], q.price);
    if (!state.hovering) renderPrice();
  }
  renderTicker(d);
  if (q.price !== before) {
    const cls = q.price > before ? "flash-up" : "flash-down";
    $("last").classList.remove("flash-up", "flash-down");
    void $("last").offsetWidth;
    $("last").classList.add(cls);
  }
  setUpdated(new Date());
}

function setUpdated(when) {
  $("updated").textContent = `Updated ${when.toLocaleTimeString("en-GB")}`;
}

// ---------- render ----------
function render() {
  const d = state.data;
  $("source").className = `source ${d.delayed ? "" : "realtime"}`;
  $("source").innerHTML = `<i></i>${d.source} · ${d.delayed ? "delayed" : "real time"}`;
  renderTicker(d);
  renderSide(d);
  renderPrice();
  renderBacktest(d.backtest);
  renderLog(d.chart);
  document.title = `${d.ticker} ${fixed(d.price)} · ${d.signal.action} · Catallizo`;
}

function renderTicker(d) {
  const c = d.chart;
  const n = c.close.length;
  const year = Math.max(0, n - 252);
  const high52 = Math.max(...c.high.slice(year));
  const low52 = Math.min(...c.low.slice(year));
  const vol20 = c.volume.slice(-20).reduce((a, b) => a + b, 0) / Math.min(20, n);
  const ind = d.indicators;

  $("sym").textContent = d.ticker;
  $("name").textContent = d.name !== d.ticker ? d.name : "";
  $("last").textContent = fixed(d.price);
  $("last").className = `num ${tone(d.change_1d)}`;
  $("chg").textContent = signed(d.change_1d);
  $("chg").className = `num ${tone(d.change_1d)}`;

  const stats = [
    ["Signal 5D", `<span class="${SIDE_CLASS[d.signal.action]}">${d.signal.action}</span>`],
    ["P(up) 5D", pct(d.signal.probability_up, 1)],
    ["52W high", fixed(high52)],
    ["52W low", fixed(low52)],
    ["Avg vol 20D", compact(vol20)],
    ["RSI 14", fixed(ind.rsi.value, 1)],
    ["MACD hist", `<span class="${tone(ind.macd.value)}">${ind.macd.value >= 0 ? "+" : ""}${fixed(ind.macd.value, 3)}%</span>`],
    ["vs SMA200", `<span class="${tone(ind.trend.value)}">${ind.trend.value >= 0 ? "+" : ""}${fixed(ind.trend.value, 1)}%</span>`],
    ["Vol 20D ann.", `${fixed(ind.volatility.value, 1)}%`],
  ];
  $("stats").innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join("");
}

function renderSide(d) {
  const s = d.signal;
  $("horizon").textContent = s.horizon_days;
  $("asof").textContent = d.as_of;
  $("action").textContent = s.action;
  $("action").className = `action ${s.action}`;
  $("prob").textContent = pct(s.probability_up, 1);
  $("gauge-mark").style.left = `calc(${s.probability_up * 100}% - 1px)`;

  const max = Math.max(...d.reasons.map((r) => Math.abs(r.contribution)), 1e-9);
  $("drivers").innerHTML =
    `<tr><th>Feature</th><th>Value</th><th>Impact</th></tr>` +
    d.reasons
      .map((r) => {
        const w = Math.max(2, (Math.abs(r.contribution) / max) * 48);
        const cls = r.contribution >= 0 ? "pos" : "neg";
        return `<tr><td>${r.label}</td><td>${r.value}</td><td><span class="impact"><i class="${cls}" style="width:${w}px"></i>${r.contribution >= 0 ? "+" : ""}${fixed(r.contribution, 3)}</span></td></tr>`;
      })
      .join("");

  const ev = d.evaluation;
  const edge = ev.hit_rate - ev.always_up_rate;
  const rows = [
    ["Hit rate", pct(ev.hit_rate, 1)],
    ["Always-up rate", pct(ev.always_up_rate, 1)],
    ["Edge", `<span class="${tone(edge)}">${edge >= 0 ? "+" : ""}${fixed(edge * 100, 1)} pp</span>`],
    ["ROC-AUC", fixed(ev.roc_auc, 3)],
    ["BUY precision", ev.buy_precision == null ? "—" : `${pct(ev.buy_precision, 1)} <span class="dim">(${ev.buy_signals})</span>`],
    ["SELL precision", ev.sell_precision == null ? "—" : `${pct(ev.sell_precision, 1)} <span class="dim">(${ev.sell_signals})</span>`],
    ["Days tested", ev.predictions.toLocaleString("en-US")],
  ];
  $("model-stats").innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  $("oos-since").textContent = `since ${ev.first_date}`;

  const p = d.parameters;
  const params = [
    ["Model", p.model],
    ["Features", p.features],
    ["Training days", p.training_days.toLocaleString("en-US")],
    ["Validation", p.validation],
    ["Target", `Close(t+${p.horizon_days}) > Close(t)`],
    ["BUY / SELL", `≥ ${pct(p.buy_threshold, 0)} / ≤ ${pct(p.sell_threshold, 0)}`],
    ["Cost per trade", pct(p.trading_cost, 1)],
  ];
  $("params").innerHTML = params.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
}

function renderPrice() {
  const c = state.data.chart;
  const start = state.range ? Math.max(0, c.dates.length - state.range) : 0;
  const slice = (a) => a.slice(start);
  const bars = {
    dates: slice(c.dates), open: slice(c.open), high: slice(c.high),
    low: slice(c.low), close: slice(c.close), volume: slice(c.volume), signals: slice(c.signals),
    live: state.data.live_bar,
  };
  const idx = new Map(bars.dates.map((d, i) => [d, i]));
  const markers = c.markers.filter((m) => idx.has(m.date)).map((m) => ({ i: idx.get(m.date), action: m.action }));
  priceChart($("price-chart"), bars, markers);
  renderStrip(bars.signals);
  showOHLC(bars, bars.dates.length - 1);
}

function showOHLC(b, i) {
  const live = b.live && i === b.dates.length - 1;
  const prev = i > 0 ? b.close[i - 1] : b.open[i];
  const chg = b.close[i] / prev - 1;
  const sig = b.signals[i] ? { B: "BUY", S: "SELL", H: "HOLD" }[b.signals[i]] : "—";
  $("ohlc").innerHTML =
    `<span>${b.dates[i]}</span>${live ? '<span class="live-tag">LIVE</span>' : ""}` +
    `<span>O <b>${fixed(b.open[i])}</b></span><span>H <b>${fixed(b.high[i])}</b></span>` +
    `<span>L <b>${fixed(b.low[i])}</b></span><span>C <b class="${tone(chg)}">${fixed(b.close[i])}</b></span>` +
    `<span class="${tone(chg)}">${signed(chg)}</span><span>Vol <b>${compact(b.volume[i])}</b></span>` +
    `<span>Sig <b class="${SIDE_CLASS[sig] || ""}">${sig}</b></span>`;
}

function renderStrip(signals) {
  const color = { B: "var(--up)", H: "var(--hold)", S: "var(--down)" };
  const n = signals.length;
  const svg = el("svg", { viewBox: `0 0 ${n} 1`, preserveAspectRatio: "none" });
  let from = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || signals[i] !== signals[from]) {
      if (signals[from]) svg.append(el("rect", { x: from, y: 0, width: i - from, height: 1, style: `fill:${color[signals[from]]}` }));
      from = i;
    }
  }
  $("strip").replaceChildren(svg);
}

function renderBacktest(bt) {
  const s = bt.strategy_metrics;
  const b = bt.buy_hold_metrics;
  const legend = (i) =>
    `<span><i style="background:var(--text)"></i>Strategy <b>${signed(bt.strategy[i] - 1, 1)}</b></span>` +
    `<span><i style="background:var(--text-3)"></i>Buy &amp; hold <b>${signed(bt.buy_hold[i] - 1, 1)}</b></span>` +
    `<span>${bt.dates[i]}</span>`;
  $("equity-legend").innerHTML = legend(bt.dates.length - 1);
  equityChart($("equity-chart"), bt, (i) => ($("equity-legend").innerHTML = legend(i)));

  const rows = [
    ["Total return", signed(s.total_return, 1), signed(b.total_return, 1), s.total_return - b.total_return],
    ["CAGR", signed(s.annual_return, 1), signed(b.annual_return, 1), s.annual_return - b.annual_return],
    ["Sharpe", fixed(s.sharpe), fixed(b.sharpe), s.sharpe - b.sharpe],
    ["Max drawdown", pct(s.max_drawdown, 1), pct(b.max_drawdown, 1), s.max_drawdown - b.max_drawdown],
    ["Trades", s.trades, 1, null],
    ["Exposure", pct(s.time_invested, 0), "100%", null],
  ];
  $("bt-table").innerHTML =
    `<tr><th></th><th>Strategy</th><th>Buy &amp; hold</th></tr>` +
    rows
      .map(([k, sv, bv, diff]) => {
        const cls = diff == null || sv === bv ? "" : diff > 0 ? "up" : "down";
        return `<tr><td>${k}</td><td class="${cls}">${sv}</td><td>${bv}</td></tr>`;
      })
      .join("");
}

function renderLog(c) {
  const last = c.close.length - 1;
  const at = new Map(c.dates.map((d, i) => [d, i]));
  const rows = c.markers.map((m, k) => {
    const next = c.markers[k + 1];
    const endIdx = next ? at.get(next.date) : last;
    const move = c.close[endIdx] / m.price - 1;
    const days = endIdx - at.get(m.date);
    return { ...m, until: next ? next.date : "open", days, move };
  });
  $("log-count").textContent = rows.length;
  $("log-table").innerHTML =
    `<tr><th>Date</th><th>Side</th><th>Price</th><th>Until</th><th>Days</th><th>Stock move</th></tr>` +
    rows
      .reverse()
      .map(
        (r) => `<tr><td>${r.date}</td><td class="${SIDE_CLASS[r.action]}">${r.action}</td><td>${fixed(r.price)}</td>` +
          `<td>${r.until}</td><td>${r.days}</td><td class="${tone(r.move)}">${signed(r.move)}</td></tr>`
      )
      .join("");
}

// ---------- SVG charts ----------
const NS = "http://www.w3.org/2000/svg";
function el(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}

function ticks(min, max, count) {
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(+v.toFixed(10));
  return out;
}

function dateTicks(dates, x, width, add) {
  const every = Math.max(1, Math.round(dates.length / Math.max(2, Math.floor(width / 110))));
  for (let i = every; i < dates.length - every / 2; i += every) add(x(i), dates[i].slice(0, 7));
}

function tag(svg, x, y, text, anchor = "start") {
  const g = el("g", { class: "tag" });
  const t = el("text", { x: x + (anchor === "start" ? 4 : 0), y: y + 4, "text-anchor": anchor }, text);
  g.append(el("rect", { x: anchor === "start" ? x : x - text.length * 3.6 - 5, y: y - 9, width: text.length * 7.2 + 8, height: 18, rx: 2 }));
  g.append(t);
  svg.append(g);
  return g;
}

function frame(container, pad) {
  const w = container.clientWidth;
  const h = container.clientHeight;
  const svg = el("svg", { viewBox: `0 0 ${w} ${h}` });
  return { svg, w, h, iw: w - pad.l - pad.r, ih: h - pad.t - pad.b };
}

function priceChart(container, b, markers) {
  const pad = { l: 8, r: 64, t: 12, b: 22 };
  const { svg, w, h, iw, ih } = frame(container, pad);
  const n = b.close.length;
  const candles = n <= 400;
  const volH = ih * 0.18;
  const priceH = ih - volH - 8;

  const lo = Math.min(...(candles ? b.low : b.close));
  const hi = Math.max(...(candles ? b.high : b.close));
  const padY = (hi - lo) * 0.06;
  const min = lo - padY;
  const max = hi + padY;
  const step = iw / n;
  const x = (i) => pad.l + step * (i + 0.5);
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * priceH;
  const vMax = Math.max(...b.volume) || 1;
  const vy = (v) => pad.t + ih - (v / vMax) * volH;

  for (const t of ticks(min, max, 6)) {
    svg.append(el("line", { class: "grid-line", x1: pad.l, x2: w - pad.r, y1: y(t), y2: y(t) }));
    svg.append(el("text", { class: "axis", x: w - pad.r + 8, y: y(t) + 4 }, fixed(t)));
  }
  dateTicks(b.dates, x, iw, (xx, label) => svg.append(el("text", { class: "axis", x: xx, y: h - 6, "text-anchor": "middle" }, label)));

  const bw = Math.max(1, step * 0.7);
  for (let i = 0; i < n; i++) {
    const up = b.close[i] >= (candles ? b.open[i] : b.close[i - 1] ?? b.close[i]);
    const color = up ? "var(--up)" : "var(--down)";
    svg.append(el("rect", { x: x(i) - bw / 2, y: vy(b.volume[i]), width: bw, height: pad.t + ih - vy(b.volume[i]), style: `fill:${color};opacity:.35` }));
    if (candles) {
      svg.append(el("line", { x1: x(i), x2: x(i), y1: y(b.high[i]), y2: y(b.low[i]), style: `stroke:${color};stroke-width:1` }));
      const top = y(Math.max(b.open[i], b.close[i]));
      const bottom = y(Math.min(b.open[i], b.close[i]));
      const liveCandle = b.live && i === n - 1;
      const body = liveCandle ? `fill:var(--bg);stroke:${color};stroke-width:1` : `fill:${color}`;
      svg.append(el("rect", { x: x(i) - bw / 2, y: top, width: bw, height: Math.max(1, bottom - top), style: body }));
    }
  }
  if (!candles) {
    const d = b.close.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    svg.append(el("path", { d, style: "fill:none;stroke:var(--text);stroke-width:1.2" }));
  }

  for (const m of markers) {
    const buy = m.action === "BUY";
    const cx = x(m.i);
    const cy = buy ? y(candles ? b.low[m.i] : b.close[m.i]) + 10 : y(candles ? b.high[m.i] : b.close[m.i]) - 10;
    const s = 5;
    const pts = buy ? `${cx},${cy - s} ${cx - s},${cy + s} ${cx + s},${cy + s}` : `${cx},${cy + s} ${cx - s},${cy - s} ${cx + s},${cy - s}`;
    svg.append(el("polygon", { points: pts, style: `fill:${buy ? "var(--up)" : "var(--down)"}` }));
  }

  // last price line and tag
  const lastY = y(b.close[n - 1]);
  const lastUp = n < 2 || b.close[n - 1] >= b.close[n - 2];
  svg.append(el("line", { x1: pad.l, x2: w - pad.r, y1: lastY, y2: lastY, style: `stroke:${lastUp ? "var(--up)" : "var(--down)"};stroke-dasharray:2 3;opacity:.7` }));
  const lastTag = tag(svg, w - pad.r + 2, lastY, fixed(b.close[n - 1]));
  lastTag.querySelector("rect").style.fill = lastUp ? "var(--up)" : "var(--down)";

  crosshair(
    svg,
    { w, h, pad, n, x, step, yInv: (py) => min + (1 - (py - pad.t) / priceH) * (max - min), priceH, dates: b.dates },
    (i) => {
      state.hovering = true;
      showOHLC(b, i);
    },
    () => {
      state.hovering = false;
      showOHLC(b, n - 1);
    },
  );
  container.replaceChildren(svg);
}

function equityChart(container, bt, onHover) {
  const pad = { l: 8, r: 64, t: 10, b: 22 };
  const { svg, w, h, iw, ih } = frame(container, pad);
  const n = bt.dates.length;
  const all = bt.strategy.concat(bt.buy_hold).filter((v) => v != null);
  const min = Math.min(...all) * 0.95;
  const max = Math.max(...all) * 1.03;
  const step = iw / n;
  const x = (i) => pad.l + step * (i + 0.5);
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * ih;

  for (const t of ticks(min, max, 4)) {
    svg.append(el("line", { class: "grid-line", x1: pad.l, x2: w - pad.r, y1: y(t), y2: y(t) }));
    svg.append(el("text", { class: "axis", x: w - pad.r + 8, y: y(t) + 4 }, `${t >= 1 ? "+" : ""}${fixed((t - 1) * 100, 0)}%`));
  }
  dateTicks(bt.dates, x, iw, (xx, label) => svg.append(el("text", { class: "axis", x: xx, y: h - 6, "text-anchor": "middle" }, label)));
  const line = (vals, color, width) =>
    svg.append(el("path", { d: vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(""), style: `fill:none;stroke:${color};stroke-width:${width}` }));
  line(bt.buy_hold, "var(--text-3)", 1.2);
  line(bt.strategy, "var(--text)", 1.4);

  crosshair(svg, { w, h, pad, n, x, step, yInv: (py) => min + (1 - (py - pad.t) / ih) * (max - min), priceH: ih, dates: bt.dates, pctAxis: true }, onHover, () => onHover(n - 1));
  container.replaceChildren(svg);
}

function crosshair(svg, g, onMove, onLeave) {
  const vline = el("line", { class: "cross", y1: g.pad.t, y2: g.h - g.pad.b, visibility: "hidden" });
  const hline = el("line", { class: "cross", x1: g.pad.l, x2: g.w - g.pad.r, visibility: "hidden" });
  svg.append(vline, hline);
  let priceTag = null;
  let dateTag = null;
  const clear = () => {
    priceTag?.remove();
    dateTag?.remove();
  };
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * g.w;
    const py = ((e.clientY - r.top) / r.height) * g.h;
    const i = Math.min(g.n - 1, Math.max(0, Math.floor((px - g.pad.l) / g.step)));
    vline.setAttribute("x1", g.x(i));
    vline.setAttribute("x2", g.x(i));
    vline.setAttribute("visibility", "visible");
    clear();
    if (py >= g.pad.t && py <= g.pad.t + g.priceH) {
      hline.setAttribute("y1", py);
      hline.setAttribute("y2", py);
      hline.setAttribute("visibility", "visible");
      const v = g.yInv(py);
      priceTag = tag(svg, g.w - g.pad.r + 2, py, g.pctAxis ? `${v >= 1 ? "+" : ""}${fixed((v - 1) * 100, 1)}%` : fixed(v));
    } else {
      hline.setAttribute("visibility", "hidden");
    }
    dateTag = tag(svg, g.x(i), g.h - g.pad.b + 11, g.dates[i], "middle");
    onMove(i);
  });
  svg.addEventListener("pointerleave", () => {
    vline.setAttribute("visibility", "hidden");
    hline.setAttribute("visibility", "hidden");
    clear();
    onLeave();
  });
}

// ---------- events ----------
$("ranges").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !state.data) return;
  state.range = Number(b.dataset.range);
  document.querySelectorAll("#ranges button").forEach((x) => x.classList.toggle("on", x === b));
  renderPrice();
});

document.querySelector(".tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $("tab-backtest").hidden = b.dataset.tab !== "backtest";
  $("tab-log").hidden = b.dataset.tab !== "log";
  if (b.dataset.tab === "backtest" && state.data) renderBacktest(state.data.backtest);
});

$("refresh").addEventListener("click", () => state.ticker && select(state.ticker, true));

document.addEventListener("visibilitychange", () => {
  if (!state.data) return;
  if (document.hidden) clearInterval(state.quoteTimer);
  else {
    pollQuote();
    startQuotes();
  }
});

$("search").addEventListener("submit", (e) => {
  e.preventDefault();
  select($("search-input").value);
  $("search-input").value = "";
  $("search-input").blur();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== $("search-input")) {
    e.preventDefault();
    $("search-input").focus();
  }
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state.data && render(), 120);
});

(async () => {
  try {
    const list = await loadWatchlist();
    select(location.hash.slice(1) || list[0].ticker);
  } catch {
    $("status").className = "status error";
    $("status").textContent = "Server unreachable";
  }
})();
