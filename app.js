const API_BASE = "https://biquote.io/api";
const PAIRS = [
  "EUR/USD",
  "GBP/USD",
  "USD/JPY",
  "AUD/USD",
  "USD/CAD",
  "USD/CHF",
  "NZD/USD",
  "EUR/JPY",
  "GBP/JPY",
  "EUR/GBP",
];
const pairSelect = document.getElementById("pair");
const timeframeSelect = document.getElementById("timeframe");
const analyzeButton = document.getElementById("analyze-btn");
const scanButton = document.getElementById("scan-btn");
const scanStatus = document.getElementById("scan-status");
const watchlistBody = document.getElementById("watchlist-body");
const signalDisplay = document.getElementById("signal");
const signalReason = document.getElementById("signal-reason");
const rsiDisplay = document.getElementById("rsi");
const ema20Display = document.getElementById("ema20");
const ema50Display = document.getElementById("ema50");
const macdDisplay = document.getElementById("macd");
const chartDisplay = document.getElementById("chart");
const chartStatus = document.getElementById("chart-status");
const chartTitle = document.getElementById("chart-title");
let chart = null;
let candleSeries = null;
let lastScanResults = [];

PAIRS.forEach((pair) => {
  const option = document.createElement("option");
  option.value = pair;
  option.textContent = pair;
  pairSelect.appendChild(option);
});

if (window.LightweightCharts) {
  chartDisplay.innerHTML = "";
  chart = LightweightCharts.createChart(chartDisplay, {
    width: Math.max(1, chartDisplay.clientWidth),
    height: 320,
    layout: {
      background: { type: "solid", color: "#121e30" },
      textColor: "#94a3b8",
    },
    grid: { vertLines: { color: "#223149" }, horzLines: { color: "#223149" } },
    rightPriceScale: { borderColor: "#2c3a50" },
    timeScale: {
      borderColor: "#2c3a50",
      timeVisible: true,
      secondsVisible: false,
    },
  });
  candleSeries = chart.addSeries(LightweightCharts.CandlestickSeries, {
    upColor: "#22c55e",
    downColor: "#ef4444",
    borderVisible: false,
    wickUpColor: "#22c55e",
    wickDownColor: "#ef4444",
  });
  if ("ResizeObserver" in window) {
    new ResizeObserver(() =>
      chart.applyOptions({ width: Math.max(1, chartDisplay.clientWidth) })
    ).observe(chartDisplay);
  }
} else {
  chartStatus.textContent = "CHART LIBRARY UNAVAILABLE";
}

function getSymbol(pair = pairSelect.value) {
  return pair.replace("/", "");
}
function getPriceDigits(symbol) {
  return symbol.endsWith("JPY") ? 3 : 5;
}
function formatPrice(value, symbol) {
  return Number(value).toFixed(getPriceDigits(symbol));
}

function calculateEMASeries(values, period) {
  if (!values.length) return [];
  const multiplier = 2 / (period + 1);
  let ema = values[0];
  return values.map((value, index) => {
    if (index === 0) return ema;
    ema = (value - ema) * multiplier + ema;
    return ema;
  });
}

function calculateRSI(values, period = 14) {
  if (values.length <= period) return null;
  let gains = 0,
    losses = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }
  let averageGain = gains / period;
  let averageLoss = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  const rs = averageGain / averageLoss;
  return 100 - 100 / (1 + rs);
}

function calculateMACD(values) {
  const ema12 = calculateEMASeries(values, 12);
  const ema26 = calculateEMASeries(values, 26);
  const line = ema12.map((value, index) => value - ema26[index]);
  const signal = calculateEMASeries(line, 9);
  const histogram = line.map((value, index) => value - signal[index]);
  return {
    line: line.at(-1),
    signal: signal.at(-1),
    histogram: histogram.at(-1),
  };
}

async function fetchCandles(symbol, interval, limit = 150) {
  const url = `${API_BASE}/${symbol}/ohlc?interval=${encodeURIComponent( interval )}&limit=${limit}`;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.bars)) throw new Error("Invalid candle response");
  const bars = data.bars
    .filter((bar) => {
      const open = Number(bar.open),
        high = Number(bar.high),
        low = Number(bar.low),
        close = Number(bar.close);
      return (
        !bar.isOpen &&
        [open, high, low, close].every(Number.isFinite) &&
        Number.isFinite(Date.parse(bar.openTime)) &&
        high >= low &&
        high >= open &&
        high >= close &&
        low <= open &&
        low <= close
      );
    })
    .sort((a, b) => Date.parse(a.openTime) - Date.parse(b.openTime));
  if (bars.length < 60)
    throw new Error(`Only ${bars.length} completed candles`);
  return bars;
}

async function fetchQuote(symbol) {
  try {
    const response = await fetch(`${API_BASE}/${symbol}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const quote = await response.json();
    const mid = Number(quote.mid);
    return Number.isFinite(mid) && mid > 0 ? { ...quote, mid } : null;
  } catch {
    return null;
  }
}

function calculateAnalysis(bars) {
  const closes = bars.map((bar) => Number(bar.close));
  const ema20 = calculateEMASeries(closes, 20).at(-1);
  const ema50 = calculateEMASeries(closes, 50).at(-1);
  const rsi = calculateRSI(closes, 14);
  const macd = calculateMACD(closes);
  if (rsi === null || ![ema20, ema50, macd.histogram].every(Number.isFinite))
    throw new Error("Indicator calculation failed");
  const checks = {
    ema: ema20 > ema50 ? "BUY" : ema20 < ema50 ? "SELL" : "WAIT",
    macd: macd.histogram > 0 ? "BUY" : macd.histogram < 0 ? "SELL" : "WAIT",
    rsi: rsi > 50 && rsi < 70 ? "BUY" : rsi < 50 && rsi > 30 ? "SELL" : "WAIT",
  };
  const bullish =
    checks.ema === "BUY" && checks.macd === "BUY" && checks.rsi === "BUY";
  const bearish =
    checks.ema === "SELL" && checks.macd === "SELL" && checks.rsi === "SELL";
  const signal = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
  const buyCount = Object.values(checks).filter(
    (value) => value === "BUY"
  ).length;
  const sellCount = Object.values(checks).filter(
    (value) => value === "SELL"
  ).length;
  const score = bullish || bearish ? 3 : Math.max(buyCount, sellCount);
  const reason = bullish
    ? "Bullish alignment: EMA 20 is above EMA 50, MACD histogram is positive and RSI is between 50 and 70."
    : bearish
    ? "Bearish alignment: EMA 20 is below EMA 50, MACD histogram is negative and RSI is between 30 and 50."
    : "The indicators are mixed or do not meet all strategy conditions. Waiting for stronger agreement.";
  return {
    signal,
    reason,
    score,
    checks,
    currentPrice: closes.at(-1),
    ema20,
    ema50,
    rsi,
    macd,
    candle: bars.at(-1),
  };
}

function updateIndicators(result, symbol) {
  rsiDisplay.textContent = result.rsi.toFixed(2);
  ema20Display.textContent = formatPrice(result.ema20, symbol);
  ema50Display.textContent = formatPrice(result.ema50, symbol);
  macdDisplay.textContent = result.macd.histogram.toFixed(6);
}

function displaySignal(signal, reason) {
  signalDisplay.textContent = signal;
  signalDisplay.className = signal.toLowerCase();
  signalReason.textContent = reason;
}

function displayChart(bars) {
  if (!candleSeries || !chart) return;
  const chartData = bars.map((bar) => ({
    time: Math.floor(Date.parse(bar.openTime) / 1000),
    open: Number(bar.open),
    high: Number(bar.high),
    low: Number(bar.low),
    close: Number(bar.close),
  }));
  candleSeries.setData(chartData);
  chart.timeScale().fitContent();
}

async function analyzeSelectedPair() {
  const pair = pairSelect.value;
  const symbol = getSymbol(pair);
  const interval = timeframeSelect.value;
  analyzeButton.disabled = true;
  analyzeButton.textContent = "Analysing...";
  chartStatus.textContent = "LOADING MARKET DATA";
  chartTitle.textContent = `${pair} Price Chart · ${interval.toUpperCase()}`;
  displaySignal(
    "WAIT",
    "Retrieving completed market candles and calculating indicators..."
  );
  try {
    const [bars, quote] = await Promise.all([
      fetchCandles(symbol, interval),
      fetchQuote(symbol),
    ]);
    const result = calculateAnalysis(bars);
    displayChart(bars);
    updateIndicators(result, symbol);
    chartStatus.textContent = quote
      ? "CANDLES LOADED · INDICATIVE QUOTE AVAILABLE"
      : "CANDLES LOADED · QUOTE UNAVAILABLE";
    const priceText = quote
      ? ` Latest indicative mid-price: ${formatPrice(quote.mid, symbol)}.`
      : ` Latest completed candle close: ${formatPrice( result.currentPrice, symbol )}.`;
    displaySignal(
      result.signal,
      `${result.reason}${priceText} Research signal only; not an instruction to trade.`
    );
  } catch (error) {
    chartStatus.textContent = "DATA UNAVAILABLE";
    displaySignal(
      "WAIT",
      `Unable to analyse ${pair}: ${error.message}. Other pairs can still be scanned.`
    );
  } finally {
    analyzeButton.disabled = false;
    analyzeButton.textContent = "Analyse Selected Pair";
  }
}

function renderWatchlist(results) {
  const sorted = [...results].sort((a, b) => {
    const order = { BUY: 0, SELL: 1, WAIT: 2, ERROR: 3 };
    return order[a.signal] - order[b.signal] || b.score - a.score;
  });
  watchlistBody.innerHTML = "";
  sorted.forEach((item) => {
    const row = document.createElement("tr");
    row.dataset.pair = item.pair;
    const signalClass = item.signal.toLowerCase();
    const price = Number.isFinite(item.price)
      ? formatPrice(item.price, getSymbol(item.pair))
      : "—";
    row.innerHTML = `<td class="pair-name">${ item.pair }</td><td>${price}</td><td><span class="signal-pill ${signalClass}">${ item.signal }</span></td><td>${ item.signal === "ERROR" ? "—" : `${item.score}/3` }</td><td class="${item.signal === "ERROR" ? "data-error" : "data-ok"}">${ item.signal === "ERROR" ? "Unavailable" : "Loaded" }</td>`;
    row.addEventListener("click", () => {
      pairSelect.value = item.pair;
      analyzeSelectedPair();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    watchlistBody.appendChild(row);
  });
}

async function scanAllPairs() {
  const interval = timeframeSelect.value;
  scanButton.disabled = true;
  scanButton.textContent = "Scanning 10 pairs...";
  scanStatus.textContent = "Scanning...";
  watchlistBody.innerHTML = `<tr><td colspan="5" class="empty-state">Retrieving market data for all pairs...</td></tr>`;
  const results = await Promise.all(
    PAIRS.map(async (pair) => {
      const symbol = getSymbol(pair);
      try {
        const bars = await fetchCandles(symbol, interval);
        const result = calculateAnalysis(bars);
        return {
          pair,
          signal: result.signal,
          score: result.score,
          price: result.currentPrice,
          reason: result.reason,
        };
      } catch (error) {
        return {
          pair,
          signal: "ERROR",
          score: 0,
          price: null,
          reason: error.message,
        };
      }
    })
  );
  lastScanResults = results;
  renderWatchlist(results);
  const available = results.filter((item) => item.signal !== "ERROR").length;
  const buys = results.filter((item) => item.signal === "BUY").length;
  const sells = results.filter((item) => item.signal === "SELL").length;
  scanStatus.textContent = `${available}/10 feeds loaded · ${buys} BUY · ${sells} SELL`;
  scanButton.disabled = false;
  scanButton.textContent = "Scan All Currency Pairs";
}

analyzeButton.addEventListener("click", analyzeSelectedPair);
scanButton.addEventListener("click", scanAllPairs);
pairSelect.addEventListener("change", analyzeSelectedPair);
timeframeSelect.addEventListener("change", () => {
  analyzeSelectedPair();
  if (lastScanResults.length) scanAllPairs();
});

console.log("Forex AI Assistant: multi-pair scanner loaded.");
analyzeSelectedPair();
