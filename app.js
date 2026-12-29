
const API_BASE = "https://biquote.io/api";

const PAIRS = [
  "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD",
  "USD/CHF", "NZD/USD", "EUR/JPY", "GBP/JPY", "EUR/GBP"
];

const PRIMARY_TIMEFRAME = "15m";
const CONFIRMATION_TIMEFRAMES = ["1h", "4h"];
const HISTORY_KEY = "forex-ai-signal-history-v3";
const HISTORY_LIMIT = 30;
const PAPER_KEY = "forex-ai-paper-trades-v1";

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

const planStatus = document.getElementById("plan-status");
const planDirection = document.getElementById("plan-direction");
const planEntry = document.getElementById("plan-entry");
const planStop = document.getElementById("plan-stop");
const planTarget = document.getElementById("plan-target");
const planAtr = document.getElementById("plan-atr");
const planRR = document.getElementById("plan-rr");

const historyBody = document.getElementById("history-body");
const historyCount = document.getElementById("history-count");

const accountBalanceInput = document.getElementById("account-balance");
const riskPercentInput = document.getElementById("risk-percent");
const riskBudgetValue = document.getElementById("risk-budget-value");
const opportunityList = document.getElementById("opportunity-list");
const recordPaperButton = document.getElementById("record-paper-btn");
const paperStatus = document.getElementById("paper-status");
const paperBody = document.getElementById("paper-body");
const paperCount = document.getElementById("paper-count");

let chart = null;
let candleSeries = null;
let lastScanResults = [];
let currentPlan = null;

// Populate currency pairs.
PAIRS.forEach(pair => {
  const option = document.createElement("option");
  option.value = pair;
  option.textContent = pair;
  pairSelect.appendChild(option);
});

// Initialise chart.
if (window.LightweightCharts) {
  chartDisplay.innerHTML = "";

  chart = LightweightCharts.createChart(chartDisplay, {
    width: Math.max(1, chartDisplay.clientWidth),
    height: 320,
    layout: {
      background: { type: "solid", color: "#121e30" },
      textColor: "#94a3b8"
    },
    grid: {
      vertLines: { color: "#223149" },
      horzLines: { color: "#223149" }
    },
    rightPriceScale: { borderColor: "#2c3a50" },
    timeScale: {
      borderColor: "#2c3a50",
      timeVisible: true,
      secondsVisible: false
    }
  });

  candleSeries = chart.addSeries(
    LightweightCharts.CandlestickSeries,
    {
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444"
    }
  );

  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      chart.applyOptions({
        width: Math.max(1, chartDisplay.clientWidth)
      });
    }).observe(chartDisplay);
  }
} else {
  chartStatus.textContent = "CHART LIBRARY UNAVAILABLE";
}

// Utility functions.
function getSymbol(pair = pairSelect.value) {
  return pair.replace("/", "");
}

function getPriceDigits(symbol) {
  return symbol.endsWith("JPY") ? 3 : 5;
}

function formatPrice(value, symbol) {
  return Number(value).toFixed(getPriceDigits(symbol));
}

function getPipSize(symbol) {
  return symbol.endsWith("JPY") ? 0.01 : 0.0001;
}

// EMA calculation.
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

// RSI calculation.
function calculateRSI(values, period = 14) {
  if (values.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];

    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }

  let averageGain = gains / period;
  let averageLoss = losses / period;

  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    averageGain =
      (averageGain * (period - 1) + Math.max(change, 0)) / period;

    averageLoss =
      (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }

  if (averageLoss === 0) {
    return averageGain === 0 ? 50 : 100;
  }

  return 100 - (100 / (1 + averageGain / averageLoss));
}

// MACD calculation.
function calculateMACD(values) {
  const ema12 = calculateEMASeries(values, 12);
  const ema26 = calculateEMASeries(values, 26);

  const line = ema12.map(
    (value, index) => value - ema26[index]
  );

  const signal = calculateEMASeries(line, 9);

  const histogram = line.map(
    (value, index) => value - signal[index]
  );

  return {
    line: line.at(-1),
    signal: signal.at(-1),
    histogram: histogram.at(-1)
  };
}

// ATR calculation.
function calculateATR(bars, period = 14) {
  if (bars.length <= period) return null;

  const trueRanges = [];

  for (let i = 1; i < bars.length; i++) {
    const high = Number(bars[i].high);
    const low = Number(bars[i].low);
    const previousClose = Number(bars[i - 1].close);

    trueRanges.push(
      Math.max(
        high - low,
        Math.abs(high - previousClose),
        Math.abs(low - previousClose)
      )
    );
  }

  let atr = trueRanges
    .slice(0, period)
    .reduce((sum, value) => sum + value, 0) / period;

  for (let i = period; i < trueRanges.length; i++) {
    atr =
      (atr * (period - 1) + trueRanges[i]) / period;
  }

  return atr;
}

// Fetch historical market candles.
async function fetchCandles(symbol, interval, limit = 150) {
  const url =
    `${API_BASE}/${symbol}/ohlc?interval=${encodeURIComponent(interval)}&limit=${limit}`;

  const response = await fetch(url, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`${interval} data HTTP ${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data.bars)) {
    throw new Error(`${interval} response has no bars array`);
  }

  const bars = data.bars
    .filter(bar => {
      const open = Number(bar.open);
      const high = Number(bar.high);
      const low = Number(bar.low);
      const close = Number(bar.close);

      return !bar.isOpen &&
        [open, high, low, close].every(Number.isFinite) &&
        Number.isFinite(Date.parse(bar.openTime)) &&
        high >= low &&
        high >= open &&
        high >= close &&
        low <= open &&
        low <= close;
    })
    .sort(
      (a, b) => Date.parse(a.openTime) - Date.parse(b.openTime)
    );

  if (bars.length < 60) {
    throw new Error(`${interval}: only ${bars.length} completed candles`);
  }

  return bars;
}

// Optional indicative quote.
async function fetchQuote(symbol) {
  try {
    const response = await fetch(
      `${API_BASE}/${symbol}`,
      { cache: "no-store" }
    );

    if (!response.ok) return null;

    const data = await response.json();

    const bid = Number(data.bid);
    const ask = Number(data.ask);
    let mid = Number(data.mid);

    if (
      !Number.isFinite(mid) &&
      Number.isFinite(bid) &&
      Number.isFinite(ask)
    ) {
      mid = (bid + ask) / 2;
    }

    if (!Number.isFinite(mid) || mid <= 0) {
      return null;
    }

    return {
      bid,
      ask,
      mid,
      timestamp: data.timestamp ?? null,
      source: data.source ?? null
    };

  } catch (error) {
    console.warn(
      `Indicative quote unavailable for ${symbol}:`,
      error.message
    );

    return null;
  }
}

// Calculate primary timeframe indicators.
function calculateBaseAnalysis(bars) {
  const closes = bars.map(bar => Number(bar.close));

  const ema20 = calculateEMASeries(closes, 20).at(-1);
  const ema50 = calculateEMASeries(closes, 50).at(-1);
  const rsi = calculateRSI(closes, 14);
  const macd = calculateMACD(closes);
  const atr = calculateATR(bars, 14);

  if (
    rsi === null ||
    atr === null ||
    ![ema20, ema50, macd.histogram, atr].every(Number.isFinite)
  ) {
    throw new Error("Not enough valid data to calculate indicators");
  }

  const checks = {
    ema: ema20 > ema50
      ? "BUY"
      : ema20 < ema50
        ? "SELL"
        : "WAIT",

    macd: macd.histogram > 0
      ? "BUY"
      : macd.histogram < 0
        ? "SELL"
        : "WAIT",

    rsi: rsi > 50 && rsi < 70
      ? "BUY"
      : rsi < 50 && rsi > 30
        ? "SELL"
        : "WAIT"
  };

  const buyCount =
    Object.values(checks).filter(value => value === "BUY").length;

  const sellCount =
    Object.values(checks).filter(value => value === "SELL").length;

  const momentum = buyCount > sellCount
    ? "BUY"
    : sellCount > buyCount
      ? "SELL"
      : "WAIT";

  return {
    checks,
    momentum,
    buyCount,
    sellCount,
    currentPrice: closes.at(-1),
    ema20,
    ema50,
    rsi,
    macd,
    atr,
    candle: bars.at(-1),
    bars
  };
}

// Higher timeframe trend.
function trendDirection(bars) {
  const closes = bars.map(bar => Number(bar.close));

  const fast = calculateEMASeries(closes, 20).at(-1);
  const slow = calculateEMASeries(closes, 50).at(-1);

  return fast > slow
    ? "BUY"
    : fast < slow
      ? "SELL"
      : "WAIT";
}

// Combine M15, H1 and H4 analysis.
function combineAnalysis(base, h1Bars, h4Bars) {
  const h1 = trendDirection(h1Bars);
  const h4 = trendDirection(h4Bars);

  const votes = [...Object.values(base.checks), h1, h4];

  const buyVotes = votes.filter(v => v === "BUY").length;
  const sellVotes = votes.filter(v => v === "SELL").length;

  const direction = buyVotes > sellVotes
    ? "BUY"
    : sellVotes > buyVotes
      ? "SELL"
      : "WAIT";

  const aligned =
    direction !== "WAIT" &&
    votes.every(v => v === direction);

  const signal =
    aligned &&
    (direction === "BUY" ? base.rsi < 70 : base.rsi > 30)
      ? direction
      : "WAIT";

  const score = direction === "WAIT"
    ? Math.max(buyVotes, sellVotes)
    : direction === "BUY"
      ? buyVotes
      : sellVotes;

  const reason = signal === "BUY"
    ? "All five checks agree: M15 EMA, MACD and RSI, plus H1 and H4 trend direction, are bullish."
    : signal === "SELL"
      ? "All five checks agree: M15 EMA, MACD and RSI, plus H1 and H4 trend direction, are bearish."
      : `No confirmed setup. M15 checks: ${base.buyCount} bullish / ${base.sellCount} bearish; H1 trend: ${h1}; H4 trend: ${h4}. Waiting for full alignment.`;

  return {
    ...base,
    h1,
    h4,
    signal,
    score,
    reason,
    votes
  };
}

// Update indicator cards.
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

// Update candlestick chart.
function displayChart(bars) {
  if (!candleSeries || !chart) return;

  candleSeries.setData(
    bars.map(bar => ({
      time: Math.floor(Date.parse(bar.openTime) / 1000),
      open: Number(bar.open),
      high: Number(bar.high),
      low: Number(bar.low),
      close: Number(bar.close)
    }))
  );

  chart.timeScale().fitContent();
}

// Trade planning.
function updateTradePlan(result, symbol) {
  const fields = [
    planDirection,
    planEntry,
    planStop,
    planTarget,
    planAtr,
    planRR
  ];

  currentPlan =
    result && result.signal !== "WAIT"
      ? { ...result, pair: pairSelect.value, symbol }
      : null;

  recordPaperButton.disabled = !currentPlan;

  if (!result || result.signal === "WAIT") {
    fields.forEach(field => field.textContent = "—");
    planStatus.textContent = "No confirmed setup";
    return;
  }

  const entry = result.currentPrice;
  const riskDistance = result.atr * 1.5;

  const stop = result.signal === "BUY"
    ? entry - riskDistance
    : entry + riskDistance;

  const target = result.signal === "BUY"
    ? entry + riskDistance * 2
    : entry - riskDistance * 2;

  currentPlan.entry = entry;
  currentPlan.stop = stop;
  currentPlan.target = target;

  planDirection.textContent = result.signal;
  planEntry.textContent = formatPrice(entry, symbol);
  planStop.textContent = formatPrice(stop, symbol);
  planTarget.textContent = formatPrice(target, symbol);

  planAtr.textContent =
    `${(result.atr / getPipSize(symbol)).toFixed(1)} pips`;

  planRR.textContent = "1 : 2";
  planStatus.textContent = "Illustrative levels · completed candle";
}

// Signal history.
function readHistory() {
  try {
    const value = JSON.parse(
      localStorage.getItem(HISTORY_KEY) || "[]"
    );

    return Array.isArray(value) ? value : [];

  } catch {
    return [];
  }
}

function recordSignal(pair, result) {
  const history = readHistory();
  const candleTime = Date.parse(result.candle.openTime);

  const duplicate = history.some(
    item =>
      item.pair === pair &&
      item.candleTime === candleTime &&
      item.signal === result.signal
  );

  if (duplicate) return;

  history.unshift({
    time: new Date().toISOString(),
    candleTime,
    pair,
    signal: result.signal,
    score: result.score,
    price: result.currentPrice
  });

  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(history.slice(0, HISTORY_LIMIT))
    );
  } catch {
    // Browser storage may be unavailable.
  }

  renderHistory();
}

function renderHistory() {
  const history = readHistory();

  historyCount.textContent = `${history.length} records`;
  historyBody.innerHTML = "";

  if (!history.length) {
    historyBody.innerHTML =
      '<tr><td colspan="5" class="empty-state">Signals will appear here after analysis.</td></tr>';

    return;
  }

  history.forEach(item => {
    const row = document.createElement("tr");
    const time = new Date(item.time).toLocaleString();
    const cls = String(item.signal).toLowerCase();

    const price = Number(item.price).toFixed(
      getPriceDigits(getSymbol(item.pair))
    );

    row.innerHTML =
      `<td>${time}</td>
       <td class="pair-name">${item.pair}</td>
       <td><span class="signal-pill ${cls}">${item.signal}</span></td>
       <td>${item.score}/5</td>
       <td>${price}</td>`;

    historyBody.appendChild(row);
  });
}

// Full multi-timeframe analysis.
async function getFullAnalysis(
  symbol,
  interval = PRIMARY_TIMEFRAME
) {
  const [entryBars, h1Bars, h4Bars] = await Promise.all([
    fetchCandles(symbol, interval),
    fetchCandles(symbol, "1h"),
    fetchCandles(symbol, "4h")
  ]);

  return combineAnalysis(
    calculateBaseAnalysis(entryBars),
    h1Bars,
    h4Bars
  );
}

// Analyse selected pair.
async function analyzeSelectedPair() {
  const pair = pairSelect.value;
  const symbol = getSymbol(pair);
  const interval = timeframeSelect.value;

  analyzeButton.disabled = true;
  analyzeButton.textContent = "Analysing...";

  chartStatus.textContent = "LOADING M15, H1 & H4 DATA";
  chartTitle.textContent =
    `${pair} Price Chart · ${interval.toUpperCase()}`;

  displaySignal(
    "WAIT",
    "Checking the selected timeframe and higher-timeframe trends..."
  );

  updateTradePlan(null, symbol);

  try {
    const [selectedBars, quote, full] = await Promise.all([
      fetchCandles(symbol, interval),
      fetchQuote(symbol),
      getFullAnalysis(symbol, PRIMARY_TIMEFRAME)
    ]);

    const selectedAnalysis = calculateBaseAnalysis(selectedBars);

    displayChart(selectedBars);
    updateIndicators(selectedAnalysis, symbol);

    chartStatus.textContent = quote
      ? "CANDLES LOADED · INDICATIVE QUOTE AVAILABLE"
      : "CANDLES LOADED · QUOTE UNAVAILABLE";

    const quoteText = quote
      ? ` Current indicative mid-price: ${formatPrice(quote.mid, symbol)}.`
      : ` Last completed candle close: ${formatPrice(full.currentPrice, symbol)}.`;

    displaySignal(
      full.signal,
      `${full.reason}${quoteText} Research signal only; not an instruction to trade.`
    );

    updateTradePlan(full, symbol);
    recordSignal(pair, full);

  } catch (error) {
    chartStatus.textContent = "DATA UNAVAILABLE";

    displaySignal(
      "WAIT",
      `Unable to complete multi-timeframe analysis for ${pair}: ${error.message}.`
    );

    updateTradePlan(null, symbol);

  } finally {
    analyzeButton.disabled = false;
    analyzeButton.textContent = "Analyse Selected Pair";
  }
}

// Watchlist.
function renderWatchlist(results) {
  const sorted = [...results].sort((a, b) => {
    const order = {
      BUY: 0,
      SELL: 1,
      WAIT: 2,
      ERROR: 3
    };

    return order[a.signal] - order[b.signal] ||
      b.score - a.score;
  });

  watchlistBody.innerHTML = "";

  sorted.forEach(item => {
    const row = document.createElement("tr");
    row.dataset.pair = item.pair;

    const cls = item.signal.toLowerCase();

    const price = Number.isFinite(item.price)
      ? formatPrice(item.price, getSymbol(item.pair))
      : "—";

    const dataText = item.signal === "ERROR"
      ? "Unavailable"
      : "M15/H1/H4 loaded";

    row.innerHTML =
      `<td class="pair-name">${item.pair}</td>
       <td>${price}</td>
       <td><span class="signal-pill ${cls}">${item.signal}</span></td>
       <td>${item.score}/5</td>
       <td class="${item.signal === "ERROR" ? "data-error" : "data-ok"}">${dataText}</td>`;

    row.addEventListener("click", () => {
      pairSelect.value = item.pair;
      analyzeSelectedPair();

      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    });

    watchlistBody.appendChild(row);
  });
}

// Scan one pair.
async function scanOnePair(
  pair,
  interval = timeframeSelect.value
) {
  const symbol = getSymbol(pair);
  const result = await getFullAnalysis(symbol, interval);

  return {
    pair,
    signal: result.signal,
    score: result.score,
    price: result.currentPrice,
    reason: result.reason,
    candle: result.candle,
    result
  };
}

// Scan all ten pairs.
async function scanAllPairs() {
  scanButton.disabled = true;
  scanButton.textContent = "Scanning 10 pairs...";

  scanStatus.textContent =
    "Checking M15 + H1 + H4 confirmation...";

  watchlistBody.innerHTML =
    '<tr><td colspan="5" class="empty-state">Scanning all pairs across three timeframes...</td></tr>';

  const results = [];

  for (let start = 0; start < PAIRS.length; start += 2) {
    const batch = PAIRS.slice(start, start + 2);

    const batchResults = await Promise.all(
      batch.map(async pair => {
        try {
          return await scanOnePair(pair, timeframeSelect.value);

        } catch (error) {
          return {
            pair,
            signal: "ERROR",
            score: 0,
            price: null,
            reason: error.message
          };
        }
      })
    );

    results.push(...batchResults);

    scanStatus.textContent =
      `${results.length}/10 pairs checked...`;
  }

  lastScanResults = results;

  results
    .filter(item => item.result)
    .forEach(item => recordSignal(item.pair, item.result));

  renderWatchlist(results);
  renderOpportunities(results);

  const available = results.filter(
    item => item.si
