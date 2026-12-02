// Price chart with panes, overlays, zoom and pan. Two SVG layers: `base` is redrawn when the
// data or the view changes, `top` only holds the crosshair and legends so hovering stays cheap.

import { OVERLAYS, computeAll } from "./indicators.js";

const PAD = { left: 8, right: 72, top: 6, bottom: 22 };
const STRIP_H = 10;
const MIN_BARS = 15;
const PANE_ORDER = ["volume", "rsi", "macd"];
const SIDE_COLOR = { B: "var(--up)", H: "var(--hold)", S: "var(--down)" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const fmt = (v, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const priceDigits = (v) => (Math.abs(v) >= 1 ? 2 : Math.abs(v) >= 0.01 ? 4 : 6);
const fmtPrice = (v) => fmt(v, priceDigits(v));
const compact = (v) =>
  v >= 1e9 ? `${fmt(v / 1e9)}B` : v >= 1e6 ? `${fmt(v / 1e6)}M` : v >= 1e3 ? `${fmt(v / 1e3)}K` : fmt(v, 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function niceTicks(min, max, count) {
  const raw = (max - min) / Math.max(count, 1);
  if (!(raw > 0)) return { ticks: [min], digits: 2 };
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-12; v += step) ticks.push(+v.toPrecision(12));
  return { ticks, digits: clamp(-Math.floor(Math.log10(step)), 0, 8) };
}

function dateLabel(iso, long) {
  const [y, m, d] = iso.split("-");
  return long ? `${MONTHS[+m - 1]} ${y.slice(2)}` : `${MONTHS[+m - 1]} ${+d}`;
}

const NS = "http://www.w3.org/2000/svg";

export class PriceChart {
  constructor(el) {
    this.el = el;
    this.base = document.createElementNS(NS, "svg");
    this.top = document.createElementNS(NS, "svg");
    this.top.classList.add("chart-top");
    el.replaceChildren(this.base, this.top);
    this.opts = { type: "candles", overlays: new Set(["ma20", "ma50"]), panes: new Set(["volume"]), markers: true, strip: true };
    this.range = 252;
    this.view = { start: 0, count: 252 };
    this.hover = null; // { px, py }
    this.drag = null;
    this.frame = 0;
    this.bind();
    new ResizeObserver(() => this.render()).observe(el);
  }

  get n() {
    return this.bars ? this.bars.dates.length : 0;
  }

  // ---------- public API ----------
  setData(bars, { keepView = false } = {}) {
    this.bars = bars;
    this.ind = computeAll(bars);
    if (!keepView) this.setRange(this.range, false);
    this.render();
  }

  setOptions(options) {
    Object.assign(this.opts, options);
    this.render();
  }

  setRange(count, draw = true) {
    this.range = count;
    const n = this.n;
    const c = count ? Math.min(count, n) : n;
    const rightPad = Math.round(c * 0.03);
    this.view = { count: c + rightPad, start: n - c };
    this.clampView();
    if (draw) this.render();
  }

  reset() {
    this.setRange(this.range);
  }

  zoom(factor, px) {
    const g = this.geom;
    if (!g) return;
    const anchorPx = px ?? g.left + g.iw;
    const anchor = this.view.start + (anchorPx - g.left) / g.step;
    const count = clamp(this.view.count * factor, MIN_BARS, this.n * 1.1);
    this.view = { count, start: anchor - (anchorPx - g.left) / (g.iw / count) };
    this.clampView();
    this.render();
  }

  pan(bars) {
    this.view.start += bars;
    this.clampView();
    this.render();
  }

  clampView() {
    const v = this.view;
    v.count = clamp(v.count, Math.min(MIN_BARS, this.n), Math.max(this.n * 1.1, MIN_BARS));
    v.start = clamp(v.start, 0, Math.max(0, this.n - v.count * 0.2));
  }

  render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  // ---------- interaction ----------
  bind() {
    const t = this.top;
    const local = (e) => {
      const r = t.getBoundingClientRect();
      return { px: ((e.clientX - r.left) / r.width) * this.w, py: ((e.clientY - r.top) / r.height) * this.h };
    };
    t.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      t.setPointerCapture(e.pointerId);
      this.drag = { x: local(e).px, start: this.view.start };
      t.classList.add("dragging");
    });
    t.addEventListener("pointermove", (e) => {
      const p = local(e);
      if (this.drag && this.geom) {
        this.view.start = this.drag.start - (p.px - this.drag.x) / this.geom.step;
        this.clampView();
        this.hover = p;
        this.render();
        return;
      }
      this.hover = p;
      this.drawTop();
    });
    const endDrag = () => {
      this.drag = null;
      t.classList.remove("dragging");
    };
    t.addEventListener("pointerup", endDrag);
    t.addEventListener("pointercancel", endDrag);
    t.addEventListener("pointerleave", () => {
      if (this.drag) return;
      this.hover = null;
      this.drawTop();
    });
    t.addEventListener("dblclick", () => this.reset());
    t.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (!this.geom) return;
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          this.pan(e.deltaX / this.geom.step);
        } else {
          this.zoom(Math.exp(e.deltaY * 0.0015), local(e).px);
        }
      },
      { passive: false },
    );
  }

  // ---------- layout ----------
  layout(w, h) {
    const panes = PANE_ORDER.filter((p) => this.opts.panes.has(p));
    const strip = this.opts.strip ? STRIP_H : 0;
    const subH = clamp(Math.round(h * 0.15), 56, 110);
    const mainH = Math.max(120, h - PAD.top - PAD.bottom - strip - subH * panes.length);
    const rows = [{ id: "main", y: PAD.top, h: mainH }];
    let y = PAD.top + mainH + strip;
    for (const id of panes) {
      rows.push({ id, y, h: subH });
      y += subH;
    }
    return { rows, stripY: PAD.top + mainH + 2 };
  }

  // ---------- drawing ----------
  draw() {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h || !this.bars) return;
    this.w = w;
    this.h = h;
    for (const svg of [this.base, this.top]) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

    const b = this.bars;
    const n = this.n;
    const { start, count } = this.view;
    const iw = w - PAD.left - PAD.right;
    const step = iw / count;
    const x = (i) => PAD.left + (i - start + 0.5) * step;
    const i0 = clamp(Math.floor(start), 0, n - 1);
    const i1 = clamp(Math.ceil(start + count), 0, n - 1);
    const { rows, stripY } = this.layout(w, h);
    this.geom = { left: PAD.left, iw, step, x, i0, i1, rows, start };

    const out = [`<defs>${rows.map((r) => `<clipPath id="clip-${r.id}"><rect x="${PAD.left}" y="${r.y}" width="${iw}" height="${r.h}"/></clipPath>`).join("")}</defs>`];
    for (const r of rows) out.push(this.drawPane(r, x, i0, i1, step));
    if (this.opts.strip) out.push(this.drawStrip(stripY, x, i0, i1, step));

    // pane separators and the date axis
    for (const r of rows.slice(1)) out.push(`<line class="pane-line" x1="0" x2="${w}" y1="${r.y}" y2="${r.y}"/>`);
    const long = count > 400;
    const every = Math.max(1, Math.ceil(90 / step));
    const first = Math.ceil(i0 / every) * every;
    for (let i = first; i <= i1; i += every) {
      out.push(`<text class="axis" x="${x(i)}" y="${h - 6}" text-anchor="middle">${dateLabel(b.dates[i], long)}</text>`);
    }
    this.base.innerHTML = out.join("");
    this.drawTop();
  }

  drawPane(r, x, i0, i1, step) {
    if (r.id === "main") return this.drawMain(r, x, i0, i1, step);
    if (r.id === "volume") return this.drawVolume(r, x, i0, i1, step);
    if (r.id === "rsi") return this.drawRsi(r, x, i0, i1);
    return this.drawMacd(r, x, i0, i1, step);
  }

  scale(r, min, max) {
    const y = (v) => r.y + (1 - (v - min) / (max - min || 1)) * r.h;
    r.min = min;
    r.max = max;
    r.toValue = (py) => min + (1 - (py - r.y) / r.h) * (max - min);
    return y;
  }

  axisAndGrid(r, y, min, max, label = fmt) {
    const { ticks, digits } = niceTicks(min, max, Math.max(2, Math.floor(r.h / 55)));
    return ticks
      .map((t) => `<line class="grid-line" x1="${PAD.left}" x2="${this.w - PAD.right}" y1="${y(t)}" y2="${y(t)}"/>` +
        `<text class="axis" x="${this.w - PAD.right + 8}" y="${y(t) + 4}">${label(t, digits)}</text>`)
      .join("");
  }

  path(values, x, y, i0, i1) {
    let d = "";
    let pen = false;
    for (let i = i0; i <= i1; i++) {
      const v = values[i];
      if (v == null || Number.isNaN(v)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  }

  drawMain(r, x, i0, i1, step) {
    const b = this.bars;
    const candles = this.opts.type === "candles";
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = i0; i <= i1; i++) {
      lo = Math.min(lo, candles ? b.low[i] : b.close[i]);
      hi = Math.max(hi, candles ? b.high[i] : b.close[i]);
      for (const key of this.opts.overlays) {
        const vals = key === "boll" ? [this.ind.boll.upper[i], this.ind.boll.lower[i]] : [this.ind[key][i]];
        for (const v of vals) if (v != null) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
    }
    const pad = (hi - lo) * 0.08 || hi * 0.01;
    const y = this.scale(r, lo - pad, hi + pad);
    const out = [this.axisAndGrid(r, y, r.min, r.max, (t, d) => fmt(t, Math.max(d, priceDigits(t) === 2 ? 0 : d)))];
    out.push(`<g clip-path="url(#clip-main)">`);

    if (this.opts.overlays.has("boll")) {
      const { upper, lower, mid } = this.ind.boll;
      const up = [];
      const dn = [];
      for (let i = i0; i <= i1; i++) if (upper[i] != null) {
        up.push(`${x(i).toFixed(1)},${y(upper[i]).toFixed(1)}`);
        dn.unshift(`${x(i).toFixed(1)},${y(lower[i]).toFixed(1)}`);
      }
      if (up.length) out.push(`<polygon points="${up.concat(dn).join(" ")}" style="fill:${OVERLAYS.boll.color};opacity:.05"/>`);
      for (const s of [upper, lower, mid]) out.push(`<path d="${this.path(s, x, y, i0, i1)}" class="ov" style="stroke:${OVERLAYS.boll.color}"/>`);
    }

    if (candles) {
      const bw = Math.max(1, step * 0.7);
      for (let i = i0; i <= i1; i++) {
        const up = b.close[i] >= b.open[i];
        const color = up ? "var(--up)" : "var(--down)";
        const top = y(Math.max(b.open[i], b.close[i]));
        const bottom = y(Math.min(b.open[i], b.close[i]));
        const live = b.live && i === this.n - 1;
        out.push(`<line x1="${x(i)}" x2="${x(i)}" y1="${y(b.high[i])}" y2="${y(b.low[i])}" style="stroke:${color}"/>`);
        out.push(`<rect x="${x(i) - bw / 2}" y="${top}" width="${bw}" height="${Math.max(1, bottom - top)}" style="${live ? `fill:var(--bg);stroke:${color}` : `fill:${color}`}"/>`);
      }
    } else {
      out.push(`<path d="${this.path(b.close, x, y, i0, i1)}" style="fill:none;stroke:var(--text);stroke-width:1.3"/>`);
    }

    for (const key of ["ma20", "ma50", "ma200", "ema21"]) {
      if (this.opts.overlays.has(key)) out.push(`<path d="${this.path(this.ind[key], x, y, i0, i1)}" class="ov" style="stroke:${OVERLAYS[key].color}"/>`);
    }

    if (this.opts.markers) {
      for (const m of b.markers) {
        if (m.i < i0 || m.i > i1) continue;
        const buy = m.action === "BUY";
        const cx = x(m.i);
        const cy = buy ? y(candles ? b.low[m.i] : b.close[m.i]) + 11 : y(candles ? b.high[m.i] : b.close[m.i]) - 11;
        const s = 5;
        const pts = buy ? `${cx},${cy - s} ${cx - s},${cy + s} ${cx + s},${cy + s}` : `${cx},${cy + s} ${cx - s},${cy - s} ${cx + s},${cy - s}`;
        out.push(`<polygon points="${pts}" style="fill:${buy ? "var(--up)" : "var(--down)"}"/>`);
      }
    }
    out.push("</g>");

    // last price: dashed line and tag on the axis
    const last = b.close[this.n - 1];
    const prev = b.close[this.n - 2] ?? last;
    const color = last >= prev ? "var(--up)" : "var(--down)";
    const ly = y(last);
    if (ly >= r.y && ly <= r.y + r.h) {
      out.push(`<line x1="${PAD.left}" x2="${this.w - PAD.right}" y1="${ly}" y2="${ly}" style="stroke:${color};stroke-dasharray:2 3;opacity:.7"/>`);
      out.push(this.tagMarkup(this.w - PAD.right + 2, ly, fmtPrice(last), color));
    }
    return out.join("");
  }

  drawVolume(r, x, i0, i1, step) {
    const b = this.bars;
    let max = 0;
    for (let i = i0; i <= i1; i++) max = Math.max(max, b.volume[i]);
    const y = this.scale(r, 0, max * 1.1 || 1);
    const bw = Math.max(1, step * 0.7);
    const out = [`<text class="axis" x="${this.w - PAD.right + 8}" y="${r.y + 14}">${compact(max)}</text>`, `<g clip-path="url(#clip-volume)">`];
    for (let i = i0; i <= i1; i++) {
      const color = b.close[i] >= b.open[i] ? "var(--up)" : "var(--down)";
      out.push(`<rect x="${x(i) - bw / 2}" y="${y(b.volume[i])}" width="${bw}" height="${r.y + r.h - y(b.volume[i])}" style="fill:${color};opacity:.45"/>`);
    }
    out.push("</g>");
    return out.join("");
  }

  drawRsi(r, x, i0, i1) {
    const y = this.scale(r, 0, 100);
    return [
      `<rect x="${PAD.left}" y="${y(70)}" width="${this.w - PAD.left - PAD.right}" height="${y(30) - y(70)}" class="band"/>`,
      ...[70, 30].map((v) => `<line class="ref-line" x1="${PAD.left}" x2="${this.w - PAD.right}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${this.w - PAD.right + 8}" y="${y(v) + 4}">${v}</text>`),
      `<g clip-path="url(#clip-rsi)"><path d="${this.path(this.ind.rsi, x, y, i0, i1)}" class="ov" style="stroke:#e8b04b"/></g>`,
    ].join("");
  }

  drawMacd(r, x, i0, i1, step) {
    const m = this.ind.macd;
    let max = 0;
    for (let i = i0; i <= i1; i++) max = Math.max(max, Math.abs(m.macd[i]), Math.abs(m.signal[i]), Math.abs(m.hist[i]));
    max = max * 1.15 || 1;
    const y = this.scale(r, -max, max);
    const bw = Math.max(1, step * 0.6);
    const out = [
      `<line class="ref-line" x1="${PAD.left}" x2="${this.w - PAD.right}" y1="${y(0)}" y2="${y(0)}"/>`,
      `<text class="axis" x="${this.w - PAD.right + 8}" y="${y(0) + 4}">0</text>`,
      `<g clip-path="url(#clip-macd)">`,
    ];
    for (let i = i0; i <= i1; i++) {
      const v = m.hist[i];
      const color = v >= 0 ? "var(--up)" : "var(--down)";
      out.push(`<rect x="${x(i) - bw / 2}" y="${Math.min(y(v), y(0))}" width="${bw}" height="${Math.abs(y(v) - y(0))}" style="fill:${color};opacity:.55"/>`);
    }
    out.push(`<path d="${this.path(m.macd, x, y, i0, i1)}" class="ov" style="stroke:#3ea6ff"/>`);
    out.push(`<path d="${this.path(m.signal, x, y, i0, i1)}" class="ov" style="stroke:#e8b04b"/>`);
    out.push("</g>");
    return out.join("");
  }

  drawStrip(sy, x, i0, i1, step) {
    const s = this.bars.signals;
    const out = [];
    let from = i0;
    for (let i = i0 + 1; i <= i1 + 1; i++) {
      if (i > i1 || s[i] !== s[from]) {
        if (s[from]) {
          const x0 = Math.max(PAD.left, x(from) - step / 2);
          const x1 = Math.min(this.w - PAD.right, x(i - 1) + step / 2);
          if (x1 > x0) out.push(`<rect x="${x0}" y="${sy}" width="${x1 - x0}" height="5" style="fill:${SIDE_COLOR[s[from]]}"/>`);
        }
        from = i;
      }
    }
    return out.join("");
  }

  tagMarkup(x, y, text, fill = "var(--raised)", anchor = "start") {
    const width = text.length * 6.6 + 10;
    const left = anchor === "start" ? x : x - width / 2;
    return `<g class="tag"><rect x="${left}" y="${y - 9}" width="${width}" height="18" rx="2" style="fill:${fill}"/>` +
      `<text x="${left + 5}" y="${y + 4}">${text}</text></g>`;
  }

  // ---------- crosshair and legends ----------
  drawTop() {
    const g = this.geom;
    if (!g) return;
    const b = this.bars;
    const n = this.n;
    let i = n - 1;
    const out = [];
    if (this.hover) {
      i = clamp(Math.round(g.start + (this.hover.px - g.left) / g.step - 0.5), 0, n - 1);
      const cx = g.x(i);
      const bottom = this.h - PAD.bottom;
      out.push(`<line class="cross" x1="${cx}" x2="${cx}" y1="${PAD.top}" y2="${bottom}"/>`);
      const pane = g.rows.find((r) => this.hover.py >= r.y && this.hover.py <= r.y + r.h);
      if (pane) {
        out.push(`<line class="cross" x1="${PAD.left}" x2="${this.w - PAD.right}" y1="${this.hover.py}" y2="${this.hover.py}"/>`);
        const v = pane.toValue(this.hover.py);
        const label = pane.id === "volume" ? compact(Math.max(0, v)) : pane.id === "rsi" ? fmt(v, 1) : pane.id === "macd" ? fmt(v, 3) : fmtPrice(v);
        out.push(this.tagMarkup(this.w - PAD.right + 2, this.hover.py, label));
      }
      out.push(this.tagMarkup(cx, bottom + 11, b.dates[i], "var(--raised)", "middle"));
    }
    for (const r of g.rows) out.push(this.legend(r, i));
    this.top.innerHTML = out.join("");
  }

  legend(r, i) {
    const b = this.bars;
    // dx spacing because SVG collapses repeated spaces
    const item = (label, value, color) =>
      (label ? `<tspan class="lg-k" dx="12">${label}</tspan>` : "") +
      `<tspan dx="${label ? 4 : 8}" style="fill:${color || "var(--text)"}">${value}</tspan>`;
    let line1 = "";
    let line2 = "";
    if (r.id === "main") {
      const prev = i > 0 ? b.close[i - 1] : b.open[i];
      const chg = b.close[i] / prev - 1;
      const tone = chg >= 0 ? "var(--up)" : "var(--down)";
      const sig = { B: "BUY", S: "SELL", H: "HOLD" }[b.signals[i]] || "—";
      const sigColor = { BUY: "var(--up)", SELL: "var(--down)", HOLD: "var(--hold)" }[sig];
      line1 = `<tspan class="lg-k">${b.dates[i]}${b.live && i === this.n - 1 ? " · LIVE" : ""}</tspan>` +
        item("O", fmtPrice(b.open[i])) + item("H", fmtPrice(b.high[i])) + item("L", fmtPrice(b.low[i])) +
        item("C", fmtPrice(b.close[i]), tone) + item("", `${chg >= 0 ? "+" : ""}${fmt(chg * 100)}%`, tone) +
        item("Sig", sig, sigColor);
      for (const key of ["ma20", "ma50", "ma200", "ema21"]) {
        if (this.opts.overlays.has(key) && this.ind[key][i] != null) line2 += item(OVERLAYS[key].label, fmtPrice(this.ind[key][i]), OVERLAYS[key].color);
      }
      if (this.opts.overlays.has("boll") && this.ind.boll.mid[i] != null) {
        const bb = this.ind.boll;
        line2 += item("BOLL", `${fmtPrice(bb.upper[i])} / ${fmtPrice(bb.mid[i])} / ${fmtPrice(bb.lower[i])}`, OVERLAYS.boll.color);
      }
    } else if (r.id === "volume") {
      line1 = item("Vol", compact(b.volume[i]));
    } else if (r.id === "rsi") {
      line1 = item("RSI 14", this.ind.rsi[i] == null ? "—" : fmt(this.ind.rsi[i], 1), "#e8b04b");
    } else {
      const m = this.ind.macd;
      line1 = `<tspan class="lg-k" dx="12">MACD 12, 26, 9</tspan>` + item("DIF", fmt(m.macd[i], 3), "#3ea6ff") +
        item("DEA", fmt(m.signal[i], 3), "#e8b04b") + item("HIST", fmt(m.hist[i], 3), m.hist[i] >= 0 ? "var(--up)" : "var(--down)");
    }
    // the first item's dx would indent the line, so start 12px further left
    const x = r.id === "main" ? PAD.left + 4 : PAD.left - 8;
    return `<text class="legend-text" x="${x}" y="${r.y + 14}">${line1}</text>` +
      (line2 ? `<text class="legend-text" x="${PAD.left - 8}" y="${r.y + 30}">${line2}</text>` : "");
  }
}
