// Technical indicators computed in the browser, so toggling them is instant.
// Formulas match the Python side (src/catallizo/indicators.py).

export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

// Exponential moving average, same as pandas ewm(span=n, adjust=False)
export function ema(values, n) {
  const alpha = 2 / (n + 1);
  const out = new Array(values.length).fill(null);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    prev = prev === null ? values[i] : alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

export function bollinger(values, n = 20, width = 2) {
  const mid = sma(values, n);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) sq += (values[j] - mid[i]) ** 2;
    const sd = Math.sqrt(sq / (n - 1)); // sample std, like pandas
    upper[i] = mid[i] + width * sd;
    lower[i] = mid[i] - width * sd;
  }
  return { mid, upper, lower };
}

// Wilder's RSI: ewm(alpha=1/n, adjust=False) of gains and losses
export function rsi(values, n = 14) {
  const out = new Array(values.length).fill(null);
  let gain = null;
  let loss = null;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    const g = Math.max(d, 0);
    const l = Math.max(-d, 0);
    gain = gain === null ? g : gain + (g - gain) / n;
    loss = loss === null ? l : loss + (l - loss) / n;
    if (i >= n) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast);
  const s = ema(values, slow);
  const line = values.map((_, i) => f[i] - s[i]);
  const sig = ema(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

export const OVERLAYS = {
  ma20: { label: "MA 20", color: "#e8b04b" },
  ma50: { label: "MA 50", color: "#3ea6ff" },
  ma200: { label: "MA 200", color: "#d46bd8" },
  ema21: { label: "EMA 21", color: "#4fd1c5" },
  boll: { label: "BOLL 20, 2", color: "#8c8c8c" },
};

export const PANES = {
  volume: { label: "Volume" },
  rsi: { label: "RSI 14" },
  macd: { label: "MACD 12, 26, 9" },
};

export function computeAll(bars) {
  const c = bars.close;
  return {
    ma20: sma(c, 20),
    ma50: sma(c, 50),
    ma200: sma(c, 200),
    ema21: ema(c, 21),
    boll: bollinger(c, 20, 2),
    rsi: rsi(c, 14),
    macd: macd(c, 12, 26, 9),
  };
}
