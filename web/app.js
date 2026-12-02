// Catallizo dashboard: plain JavaScript, charts drawn as SVG.

const $ = (id) => document.getElementById(id);
const state = { data: null, range: 756, ticker: null };

// ---------- formatting ----------
const pct = (x, digits = 1) => `${(x * 100).toFixed(digits)}%`;
const signedPct = (x, digits = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;
const money = (x) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDate = (iso) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", year: "2-digit" });
const longDate = (iso) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });

// ---------- data ----------
async function getJSON(url) {
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${response.status})`);
  }
  return response.json();
}

async function loadWatchlist() {
  const list = await getJSON("/api/watchlist");
  $("watchlist").innerHTML = list
    .map((item) => `<button class="chip" data-ticker="${item.ticker}" title="${item.name}">${item.ticker}</button>`)
    .join("");
  $("watchlist").addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (chip) select(chip.dataset.ticker);
  });
  return list;
}

async function select(ticker) {
  ticker = ticker.trim().toUpperCase();
  if (!ticker) return;
  state.ticker = ticker;
  history.replaceState(null, "", `#${ticker}`);
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.ticker === ticker));

  const status = $("status");
  status.className = "status";
  status.textContent = `Downloading ${ticker} prices and running the walk-forward test…`;
  $("app").classList.add("loading");
  try {
    const data = await getJSON(`/api/analysis/${encodeURIComponent(ticker)}`);
    if (state.ticker !== ticker) return; // a newer request won
    state.data = data;
    status.textContent = "";
    render();
  } catch (error) {
    status.className = "status error";
    status.textContent = error.message;
  } finally {
    $("app").classList.remove("loading");
  }
}

// ---------- rendering ----------
function render() {
  const d = state.data;
  const { action, probability_up: p, horizon_days: horizon } = d.signal;

  $("ticker").textContent = d.ticker;
  $("name").textContent = d.name !== d.ticker ? d.name : "";
  $("price").textContent = money(d.price);
  $("change").textContent = signedPct(d.change_1d, 2);
  $("change").className = `mono change ${d.change_1d >= 0 ? "up" : "down"}`;
  $("asof").textContent = `Close of ${longDate(d.as_of)}`;
  $("horizon").textContent = horizon;

  $("signal").textContent = action;
  $("signal").className = `signal ${action}`;
  const closeCall = action === "HOLD" ? " Too close to call." : "";
  $("signal-text").textContent =
    `The model gives a ${pct(p, 0)} chance that ${d.ticker} closes higher in ${horizon} trading days.${closeCall}`;
  $("needle").style.left = `${p * 100}%`;
  $("needle-label").textContent = pct(p, 0);

  renderReasons(d.reasons);
  renderPriceChart();
  renderBacktest(d.backtest);
  renderTiles(d.indicators);
  renderHonesty(d);
  document.title = `${d.ticker} ${action} · Catallizo`;
}

function renderReasons(reasons) {
  const max = Math.max(...reasons.map((r) => Math.abs(r.contribution)), 1e-9);
  $("reasons").innerHTML = reasons
    .map((r) => {
      const width = (Math.abs(r.contribution) / max) * 50;
      const side = r.contribution >= 0 ? "pos" : "neg";
      return `<li class="reason">
        <span class="label">${r.label}</span><span class="value">${r.value}</span>
        <div class="diverge"><div class="bar ${side}" style="width:${width}%"></div></div>
      </li>`;
    })
    .join("");
}

function renderTiles(ind) {
  const tiles = [
    ["RSI (14)", ind.rsi.value.toFixed(0), ind.rsi.reading],
    ["MACD histogram", `${ind.macd.value >= 0 ? "+" : ""}${ind.macd.value.toFixed(2)}%`, ind.macd.reading],
    ["vs 200-day average", `${ind.trend.value >= 0 ? "+" : ""}${ind.trend.value.toFixed(1)}%`, ind.trend.reading],
    ["Volatility (annual)", `${ind.volatility.value.toFixed(0)}%`, ind.volatility.reading],
  ];
  $("tiles").innerHTML = tiles
    .map(([name, num, reading]) => `<div class="tile"><div class="name">${name}</div><div class="num">${num}</div><div class="reading">${reading}</div></div>`)
    .join("");
}

function renderBacktest(bt) {
  $("bt-since").textContent = `· since ${longDate(bt.dates[0])}`;
  lineChart($("equity-chart"), {
    dates: bt.dates,
    series: [
      { values: bt.buy_hold, color: "var(--muted)", width: 1.6, name: "Buy & hold" },
      { values: bt.strategy, color: "var(--accent)", width: 2.2, name: "Strategy" },
    ],
    format: (v) => `${v >= 1 ? "+" : ""}${((v - 1) * 100).toFixed(0)}%`,
  });

  const s = bt.strategy_metrics;
  const b = bt.buy_hold_metrics;
  const rows = [
    ["Total return", s.total_return, b.total_return, signedPct, true],
    ["Per year", s.annual_return, b.annual_return, signedPct, true],
    ["Sharpe ratio", s.sharpe, b.sharpe, (x) => x.toFixed(2), true],
    ["Worst drop", s.max_drawdown, b.max_drawdown, (x) => pct(x, 0), true],
  ];
  $("bt-table").innerHTML =
    `<thead><tr><th></th><th>Strategy</th><th>Buy &amp; hold</th></tr></thead><tbody>` +
    rows
      .map(([label, sv, bv, fmt, higherIsBetter]) => {
        const tie = fmt(sv) === fmt(bv);
        const strategyWins = higherIsBetter ? sv > bv : sv < bv;
        const sClass = !tie && strategyWins ? "better" : "";
        const bClass = !tie && !strategyWins ? "better" : "";
        return `<tr><td>${label}</td><td class="${sClass}">${fmt(sv)}</td><td class="${bClass}">${fmt(bv)}</td></tr>`;
      })
      .join("") +
    `<tr><td>Trades · time invested</td><td>${s.trades} · ${pct(s.time_invested, 0)}</td><td>1 · 100%</td></tr></tbody>`;
}

function renderHonesty(d) {
  const ev = d.evaluation;
  const bars = [
    ["model", "Model, out-of-sample", ev.hit_rate],
    ["base", "Always guess “up”", ev.always_up_rate],
    ["coin", "Coin flip", 0.5],
  ];
  $("hit-bars").innerHTML = bars
    .map(([cls, label, value]) => `<div class="hbar ${cls}"><div class="top-row"><span>${label}</span><span class="mono">${pct(value)}</span></div><div class="track"><div class="fill" style="width:${value * 100}%"></div></div></div>`)
    .join("");

  const buyLine = ev.buy_precision != null
    ? ` When it said BUY, the price was higher ${d.signal.horizon_days} days later ${pct(ev.buy_precision, 0)} of the time.`
    : "";
  $("honesty-detail").textContent =
    `Measured on ${ev.predictions.toLocaleString()} trading days since ${longDate(ev.first_date)}, each predicted by a model trained only on earlier days. ROC-AUC ${ev.roc_auc.toFixed(3)} (0.5 = no skill).${buyLine}`;

  const edge = ev.hit_rate - ev.always_up_rate;
  const s = d.backtest.strategy_metrics;
  const b = d.backtest.buy_hold_metrics;
  let verdict;
  if (edge < 0) {
    verdict = `On ${d.ticker} the model is right ${pct(ev.hit_rate)} of the time, but simply guessing “up” every day would be right ${pct(ev.always_up_rate)}. It doesn't beat the simplest strategy. That's the honest result for most stocks: past prices alone say very little about next week.`;
  } else if (ev.roc_auc < 0.53) {
    verdict = `The model is slightly ahead of always guessing “up” (${signedPct(edge)}), but its ROC-AUC of ${ev.roc_auc.toFixed(2)} is close to a coin flip, so that edge may well be luck.`;
  } else {
    verdict = `The model beats always guessing “up” by ${signedPct(edge)} with a ROC-AUC of ${ev.roc_auc.toFixed(2)}. That's a small edge, and edges like this often fade in the future.`;
  }
  verdict += s.total_return > b.total_return
    ? ` Following its signals would have beaten buying and holding (${signedPct(s.total_return, 0)} vs ${signedPct(b.total_return, 0)}).`
    : ` Following its signals would have earned less than buying and holding (${signedPct(s.total_return, 0)} vs ${signedPct(b.total_return, 0)})${s.max_drawdown - b.max_drawdown >= 0.01 ? `, though with a smaller worst drop (${pct(s.max_drawdown, 0)} vs ${pct(b.max_drawdown, 0)})` : ""}.`;
  $("verdict").textContent = verdict;
}

function renderPriceChart() {
  const { chart } = state.data;
  const start = state.range ? Math.max(0, chart.dates.length - state.range) : 0;
  const dates = chart.dates.slice(start);
  const index = new Map(dates.map((date, i) => [date, i]));
  const markers = chart.markers
    .filter((m) => index.has(m.date))
    .map((m) => ({ index: index.get(m.date), action: m.action }));
  const signalAt = new Map(chart.markers.map((m) => [m.date, m.action]));

  lineChart($("price-chart"), {
    dates,
    series: [{ values: chart.close.slice(start), color: "var(--ink)", width: 1.8, area: true, name: "Close" }],
    markers,
    format: (v) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(v < 10 ? 2 : 0)}`),
    tooltipExtra: (i) => (signalAt.has(dates[i]) ? ` · switched to ${signalAt.get(dates[i])}` : ""),
  });
  renderStrip(chart.signals.slice(start));
}

// One coloured run per stretch of identical daily signals
function renderStrip(signals) {
  const colors = { B: "var(--buy)", H: "var(--hold)", S: "var(--sell)" };
  const n = signals.length;
  const svg = svgEl("svg", { viewBox: `0 0 ${n} 1`, preserveAspectRatio: "none" });
  let runStart = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || signals[i] !== signals[runStart]) {
      if (signals[runStart]) {
        svg.append(svgEl("rect", {
          x: runStart, y: 0, width: i - runStart, height: 1, style: `fill: ${colors[signals[runStart]]}`,
        }));
      }
      runStart = i;
    }
  }
  $("signal-strip").replaceChildren(svg);
}

// ---------- SVG line chart ----------
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

function niceTicks(min, max, count = 4) {
  const step0 = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= step0);
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);
  return ticks;
}

function lineChart(container, { dates, series, markers = [], format, tooltipExtra = () => "" }) {
  const width = container.clientWidth;
  const height = container.clientHeight;
  const pad = { top: 12, right: 12, bottom: 26, left: 54 };
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  let min = Math.min(...all);
  let max = Math.max(...all);
  const margin = (max - min) * 0.06 || 1;
  min -= margin;
  max += margin;

  const x = (i) => pad.left + (i / Math.max(dates.length - 1, 1)) * (width - pad.left - pad.right);
  const y = (v) => pad.top + (1 - (v - min) / (max - min)) * (height - pad.top - pad.bottom);

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, role: "img" });
  const axis = svgEl("g", { class: "axis" });

  for (const tick of niceTicks(min, max)) {
    axis.append(svgEl("line", { class: "gridline", x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick) }));
    const label = svgEl("text", { x: pad.left - 8, y: y(tick) + 4, "text-anchor": "end" });
    label.textContent = format(tick);
    axis.append(label);
  }
  const labelCount = Math.min(5, dates.length);
  for (let k = 0; k < labelCount; k++) {
    const i = Math.round((k / Math.max(labelCount - 1, 1)) * (dates.length - 1));
    const anchor = k === 0 ? "start" : k === labelCount - 1 ? "end" : "middle";
    const label = svgEl("text", { x: x(i), y: height - 6, "text-anchor": anchor });
    label.textContent = shortDate(dates[i]);
    axis.append(label);
  }
  svg.append(axis);

  const gradientId = `fade-${container.id}`;
  const defs = svgEl("defs");
  const gradient = svgEl("linearGradient", { id: gradientId, x1: 0, x2: 0, y1: 0, y2: 1 });
  gradient.append(svgEl("stop", { offset: "0%", style: "stop-color: var(--ink); stop-opacity: 0.12" }));
  gradient.append(svgEl("stop", { offset: "100%", style: "stop-color: var(--ink); stop-opacity: 0" }));
  defs.append(gradient);
  svg.append(defs);

  for (const s of series) {
    const points = s.values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
    if (s.area) {
      const area = `M${x(0)},${y(min)} L${points.join(" L")} L${x(dates.length - 1)},${y(min)} Z`;
      svg.append(svgEl("path", { d: area, fill: `url(#${gradientId})` }));
    }
    svg.append(svgEl("path", {
      d: `M${points.join(" L")}`,
      fill: "none",
      style: `stroke: ${s.color}; stroke-width: ${s.width}; stroke-linejoin: round; stroke-linecap: round`,
    }));
  }

  const main = series[series.length - 1];
  for (const m of markers) {
    const v = main.values[m.index];
    const color = m.action === "BUY" ? "var(--buy)" : "var(--sell)";
    svg.append(svgEl("circle", {
      cx: x(m.index), cy: y(v), r: 4.5,
      style: `fill: ${color}; stroke: var(--card); stroke-width: 2`,
    }));
  }

  // Hover: crosshair, dot and tooltip
  const cross = svgEl("line", { class: "crosshair", y1: pad.top, y2: height - pad.bottom, visibility: "hidden" });
  const dot = svgEl("circle", { r: 4, visibility: "hidden", style: "fill: var(--ink)" });
  svg.append(cross, dot);
  const tooltip = $("tooltip");
  svg.addEventListener("pointermove", (event) => {
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const i = Math.round(((px - pad.left) / (width - pad.left - pad.right)) * (dates.length - 1));
    if (i < 0 || i >= dates.length || main.values[i] == null) return;
    cross.setAttribute("x1", x(i));
    cross.setAttribute("x2", x(i));
    dot.setAttribute("cx", x(i));
    dot.setAttribute("cy", y(main.values[i]));
    cross.setAttribute("visibility", "visible");
    dot.setAttribute("visibility", "visible");
    const values = series.map((s) => `${series.length > 1 ? s.name + " " : ""}${format(s.values[i])}`).join(" · ");
    tooltip.textContent = `${longDate(dates[i])} · ${values}${tooltipExtra(i)}`;
    tooltip.style.left = `${rect.left + (x(i) / width) * rect.width}px`;
    tooltip.style.top = `${rect.top + (y(main.values[i]) / height) * rect.height}px`;
    tooltip.hidden = false;
  });
  svg.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  });

  container.replaceChildren(svg);
}

// ---------- events ----------
$("ranges").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || !state.data) return;
  state.range = Number(button.dataset.range);
  document.querySelectorAll("#ranges button").forEach((b) => b.classList.toggle("active", b === button));
  renderPriceChart();
});

$("search").addEventListener("submit", (event) => {
  event.preventDefault();
  select($("search-input").value);
  $("search-input").value = "";
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state.data && render(), 150);
});

(async () => {
  try {
    const list = await loadWatchlist();
    select(location.hash.slice(1) || list[0].ticker);
  } catch (error) {
    $("status").className = "status error";
    $("status").textContent = "Can't reach the server. Is it running?";
  }
})();
