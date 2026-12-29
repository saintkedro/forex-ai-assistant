
const API_BASE = "https://biquote.io/api";

const PAIRS = [
  "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD",
  "USD/CHF", "NZD/USD", "EUR/JPY", "GBP/JPY", "EUR/GBP"
];

const PRIMARY_TIMEFRAME = "15m";
const HISTORY_KEY = "forex-ai-signal-history-v3";
const HISTORY_LIMIT = 30;
const PAPER_KEY = "forex-ai-paper-trades-v1";

const $ = id => document.getElementById(id);

const pairSelect = $("pair");
const timeframeSelect = $("timeframe");
const analyzeButton = $("analyze-btn");
const scanButton = $("scan-btn");
const scanStatus = $("scan-status");
const watchlistBody = $("watchlist-body");
const signalDisplay = $("signal");
const signalReason = $("signal-reason");
const rsiDisplay = $("rsi");
const ema20Display = $("ema20");
const ema50Display = $("ema50");
const macdDisplay = $("macd");
const chartDisplay = $("chart");
const chartStatus = $("chart-status");
const chartTitle = $("chart-title");

const planStatus = $("plan-status");
const planDirection = $("plan-direction");
const planEntry = $("plan-entry");
const planStop = $("plan-stop");
const planTarget = $("plan-target");
const planAtr = $("plan-atr");
const planRR = $("plan-rr");

const historyBody = $("history-body");
const historyCount = $("history-count");

const accountBalanceInput = $("account-balance");
const riskPercentInput = $("risk-percent");
const riskBudgetValue = $("risk-budget-value");
const opportunityList = $("opportunity-list");
const recordPaperButton = $("record-paper-btn");
const paperStatus = $("paper-status");
const paperBody = $("paper-body");
const paperCount = $("paper-count");

let chart = null;
let candleSeries = null;
let currentPlan = null;
let lastScanResults = [];

// --------------------------------------------------
// INITIALISATION
// --------------------------------------------------

function initialisePairSelector() {
  if (!pairSelect) {
    console.error("Currency pair selector is missing.");
    return;
  }

  PAIRS.forEach(pair => {
    const exists = [...pairSelect.options]
      .some(option => option.value === pair);

    if (!exists) {
      const option = document.createElement("option");
      option.value = pair;
      option.textContent = pair;
      pairSelect.appendChild(option);
    }
  });

  if (!PAIRS.includes(pairSelect.value)) {
    pairSelect.value = PAIRS[0];
  }
}

function initialiseChart() {
  if (!chartDisplay || !window.LightweightCharts) {
    if (chartStatus) {
      chartStatus.textContent =
        "CHART UNAVAILABLE · ANALYSIS CAN CONTINUE";
    }
    return;
  }

  try {
    chartDisplay.innerHTML = "";

    chart = LightweightCharts.createChart(chartDisplay, {
      width: Math.max(1, chartDisplay.clientWidth),
      height: 320,
      layout: {
        background: {
          type: "solid",
          color: "#121e30"
        },
        textColor: "#94a3b8"
      },
      grid: {
        vertLines: { color: "#223149" },
        horzLines: { color: "#223149" }
      },
      rightPriceScale: {
        borderColor: "#2c3a50"
      },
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
        if (chart) {
          chart.applyOptions({
            width: Math.max(1, chartDisplay.clientWidth)
          });
        }
      }).observe(chartDisplay);
    }

  } catch (error) {
    console.error("Chart initialisation failed:", error);
    chart = null;
    candleSeries = null;

    if (chartStatus) {
      chartStatus.textContent =
        "CHART UNAVAILABLE · ANALYSIS CAN CONTINUE";
    }
  }
}

function getSymbol(pair = null) {
  const selected = pair ||
    (pairSelect && pairSelect.value) ||
    PAIRS[0];

  return String(selected).replace("/", "");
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

// --------------------------------------------------
// TECHNICAL INDICATORS
// --------------------------------------------------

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
      (averageGain * (period - 1) +
      Math.max(change, 0)) / period;

    averageLoss =
      (averageLoss * (period - 1) +
      Math.max(-change, 0)) / period;
  }

  if (averageLoss === 0) {
    return averageGain === 0 ? 50 : 100;
  }

  return 100 -
    (100 / (1 + averageGain / averageLoss));
}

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

function calculateATR(bars, period = 14) {
  if (bars.length <= period) return null;

  const ranges = [];

  for (let i = 1; i < bars.length; i++) {
    const high = Number(bars[i].high);
    const low = Number(bars[i].low);
    const previousClose = Number(bars[i - 1].close);

    ranges.push(
      Math.max(
        high - low,
        Math.abs(high - previousClose),
        Math.abs(low - previousClose)
      )
    );
  }

  let atr = ranges.slice(0, period)
    .reduce((sum, value) => sum + value, 0) / period;

  for (let i = period; i < ranges.length; i++) {
    atr = (
      atr * (period - 1) + ranges[i]
    ) / period;
  }

  return atr;
}

// --------------------------------------------------
// MARKET DATA
// --------------------------------------------------

async function fetchCandles(symbol, interval, limit = 150) {
  const url =
    `${API_BASE}/${symbol}/ohlc?interval=${encodeURIComponent(interval)}&limit=${limit}`;

  const response = await fetch(url, {
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`${interval} HTTP ${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data.bars)) {
    throw new Error(`${interval}: missing bars array`);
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
      (a, b) =>
        Date.parse(a.openTime) -
        Date.parse(b.openTime)
    );

  if (bars.length < 60) {
    throw new Error(
      `${interval}: only ${bars.length} completed candles`
    );
  }

  return bars;
}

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
    console.warn("Quote unavailable:", error);
    return null;
  }
}

// --------------------------------------------------
// ANALYSIS ENGINE
// --------------------------------------------------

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
    ![
      ema20,
      ema50,
      macd.histogram,
      atr
    ].every(Number.isFinite)
  ) {
    throw new Error("Insufficient indicator data");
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

  const buyCount = Object.values(checks)
    .filter(value => value === "BUY").length;

  const sellCount = Object.values(checks)
    .filter(value => value === "SELL").length;

  return {
    checks,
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

function combineAnalysis(base, h1Bars, h4Bars) {
  const h1 = trendDirection(h1Bars);
  const h4 = trendDirection(h4Bars);

  const votes = [
    ...Object.values(base.checks),
    h1,
    h4
  ];

  const buyVotes = votes.filter(
    value => value === "BUY"
  ).length;

  const sellVotes = votes.filter(
    value => value === "SELL"
  ).length;

  const direction = buyVotes > sellVotes
    ? "BUY"
    : sellVotes > buyVotes
      ? "SELL"
      : "WAIT";

  const aligned =
    direction !== "WAIT" &&
    votes.every(value => value === direction);

  const signal = aligned &&
    (direction === "BUY"
      ? base.rsi < 70
      : base.rsi > 30)
      ? direction
      : "WAIT";

  const score = Math.max(buyVotes, sellVotes);

  const reason = signal === "BUY"
    ? "All five checks agree. M15 indicators and H1/H4 trends are bullish."
    : signal === "SELL"
      ? "All five checks agree. M15 indicators and H1/H4 trends are bearish."
      : `No confirmed setup. M15: ${base.buyCount} bullish / ${base.sellCount} bearish. H1: ${h1}. H4: ${h4}.`;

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

async function getFullAnalysis(
  symbol,
  interval = PRIMARY_TIMEFRAME
) {
  const [entryBars, h1Bars, h4Bars] =
    await Promise.all([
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

// --------------------------------------------------
// DASHBOARD DISPLAY
// --------------------------------------------------

function updateIndicators(result, symbol) {
  if (rsiDisplay) {
    rsiDisplay.textContent = result.rsi.toFixed(2);
  }

  if (ema20Display) {
    ema20Display.textContent =
      formatPrice(result.ema20, symbol);
  }

  if (ema50Display) {
    ema50Display.textContent =
      formatPrice(result.ema50, symbol);
  }

  if (macdDisplay) {
    macdDisplay.textContent =
      result.macd.histogram.toFixed(6);
  }
}

function displaySignal(signal, reason) {
  if (signalDisplay) {
    signalDisplay.textContent = signal;
    signalDisplay.className = signal.toLowerCase();
  }

  if (signalReason) {
    signalReason.textContent = reason;
  }
}

function displayChart(bars) {
  if (!candleSeries || !chart) return;

  candleSeries.setData(
    bars.map(bar => ({
      time: Math.floor(
        Date.parse(bar.openTime) / 1000
      ),
      open: Number(bar.open),
      high: Number(bar.high),
      low: Number(bar.low),
      close: Number(bar.close)
    }))
  );

  chart.timeScale().fitContent();
}

function updateTradePlan(result, symbol) {
  currentPlan =
    result && result.signal !== "WAIT"
      ? {
          ...result,
          pair: pairSelect ? pairSelect.value : PAIRS[0],
          symbol
        }
      : null;

  if (recordPaperButton) {
    recordPaperButton.disabled = !currentPlan;
  }

  if (!result || result.signal === "WAIT") {
    [
      planDirection,
      planEntry,
      planStop,
      planTarget,
      planAtr,
      planRR
    ].filter(Boolean).forEach(
      field => field.textContent = "—"
    );

    if (planStatus) {
      planStatus.textContent = "No confirmed setup";
    }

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

  if (planDirection) {
    planDirection.textContent = result.signal;
  }

  if (planEntry) {
    planEntry.textContent = formatPrice(entry, symbol);
  }

  if (planStop) {
    planStop.textContent = formatPrice(stop, symbol);
  }

  if (planTarget) {
    planTarget.textContent = formatPrice(target, symbol);
  }

  if (planAtr) {
    planAtr.textContent =
      `${(result.atr / getPipSize(symbol)).toFixed(1)} pips`;
  }

  if (planRR) {
    planRR.textContent = "1 : 2";
  }

  if (planStatus) {
    planStatus.textContent =
      "Illustrative levels · completed candle";
  }
}

// --------------------------------------------------
// SIGNAL JOURNAL
// --------------------------------------------------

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

  const duplicate = history.some(item =>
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
  } catch (error) {
    console.warn("Could not save signal history:", error);
  }

  renderHistory();
}

function renderHistory() {
  if (!historyBody || !historyCount) return;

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
    const symbol = getSymbol(item.pair);

    const cells = [
      new Date(item.time).toLocaleString(),
      item.pair,
      item.signal,
      `${item.score}/5`,
      formatPrice(Number(item.price), symbol)
    ];

    cells.forEach((value, index) => {
      const cell = document.createElement("td");
      cell.textContent = value;

      if (index === 1) {
        cell.className = "pair-name";
      }

      if (index === 2) {
        const pill = document.createElement("span");
        pill.className =
          `signal-pill ${String(value).toLowerCase()}`;
        pill.textContent = value;
        cell.textContent = "";
        cell.appendChild(pill);
      }

      row.appendChild(cell);
    });

    historyBody.appendChild(row);
  });
}

// --------------------------------------------------
// SELECTED PAIR ANALYSIS
// --------------------------------------------------

async function analyzeSelectedPair() {
  if (!pairSelect || !timeframeSelect) {
    console.error(
      "Analysis unavailable: pair/timeframe selector missing."
    );
    return;
  }

  const pair = pairSelect.value || PAIRS[0];
  const symbol = getSymbol(pair);
  const interval =
    timeframeSelect.value || PRIMARY_TIMEFRAME;

  if (analyzeButton) {
    analyzeButton.disabled = true;
    analyzeButton.textContent = "Analysing...";
  }

  if (chartStatus) {
    chartStatus.textContent =
      "LOADING MARKET DATA";
  }

  if (chartTitle) {
    chartTitle.textContent =
      `${pair} Price Chart · ${interval.toUpperCase()}`;
  }

  displaySignal(
    "WAIT",
    "Checking market data and trend confirmation..."
  );

  updateTradePlan(null, symbol);

  try {
    const [selectedBars, quote, full] =
      await Promise.all([
        fetchCandles(symbol, interval),
        fetchQuote(symbol),
        getFullAnalysis(symbol, PRIMARY_TIMEFRAME)
      ]);

    const selectedAnalysis =
      calculateBaseAnalysis(selectedBars);

    displayChart(selectedBars);
    updateIndicators(selectedAnalysis, symbol);

    if (chartStatus) {
      chartStatus.textContent = quote
        ? "CANDLES LOADED · INDICATIVE QUOTE AVAILABLE"
        : "CANDLES LOADED · QUOTE UNAVAILABLE";
    }

    const quoteText = quote
      ? ` Indicative mid-price: ${formatPrice(quote.mid, symbol)}.`
      : ` Last completed candle close: ${formatPrice(full.currentPrice, symbol)}.`;

    displaySignal(
      full.signal,
      `${full.reason}${quoteText} Research signal only.`
    );

    updateTradePlan(full, symbol);
    recordSignal(pair, full);

  } catch (error) {
    console.error("Pair analysis failed:", error);

    if (chartStatus) {
      chartStatus.textContent = "DATA UNAVAILABLE";
    }

    displaySignal(
      "WAIT",
      `Analysis failed for ${pair}: ${error.message}`
    );

    updateTradePlan(null, symbol);

  } finally {
    if (analyzeButton) {
      analyzeButton.disabled = false;
      analyzeButton.textContent = "Analyse Selected Pair";
    }
  }
}

// --------------------------------------------------
// WATCHLIST AND SCANNER
// --------------------------------------------------

function renderWatchlist(results) {
  if (!watchlistBody) return;

  const order = {
    BUY: 0,
    SELL: 1,
    WAIT: 2,
    ERROR: 3
  };

  const sorted = [...results].sort(
    (a, b) =>
      order[a.signal] - order[b.signal] ||
      b.score - a.score
  );

  watchlistBody.innerHTML = "";

  sorted.forEach(item => {
    const row = document.createElement("tr");
    const symbol = getSymbol(item.pair);

    const price = Number.isFinite(item.price)
      ? formatPrice(item.price, symbol)
      : "—";

    row.innerHTML = `
      <td class="pair-name">${item.pair}</td>
      <td>${price}</td>
      <td><span class="signal-pill ${item.signal.toLowerCase()}">${item.signal}</span></td>
      <td>${item.score}/5</td>
      <td class="${item.signal === "ERROR" ? "data-error" : "data-ok"}">
        ${item.signal === "ERROR" ? "Unavailable" : "M15/H1/H4 loaded"}
      </td>
    `;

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

function renderOpportunities(results) {
  if (!opportunityList) return;

  opportunityList.innerHTML = "";

  const opportunities = results.filter(
    item =>
      item.signal === "BUY" ||
      item.signal === "SELL"
  );

  if (!opportunities.length) {
    opportunityList.innerHTML =
      '<p class="empty-state">No fully aligned setups in the latest scan.</p>';
    return;
  }

  opportunities.forEach(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      `opportunity-item ${item.signal.toLowerCase()}`;

    button.textContent =
      `${item.pair} · ${item.signal} · Alignment ${item.score}/5`;

    button.addEventListener("click", () => {
      pairSelect.value = item.pair;
      analyzeSelectedPair();

      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    });

    opportunityList.appendChild(button);
  });
}

async function scanOnePair(
  pair,
  interval = PRIMARY_TIMEFRAME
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

async function scanAllPairs() {
  if (!scanButton || !watchlistBody || !scanStatus) {
    console.error("Scanner controls are incomplete.");
    return;
  }

  scanButton.disabled = true;
  scanButton.textContent = "Scanning 10 pairs...";

  scanStatus.textContent =
    "Checking M15, H1 and H4...";

  watchlistBody.innerHTML =
    '<tr><td colspan="5" class="empty-state">Scanning currency pairs...</td></tr>';

  const results = [];

  try {
    for (let start = 0; start < PAIRS.length; start += 2) {
      const batch = PAIRS.slice(start, start + 2);

      const batchResults = await Promise.all(
        batch.map(async pair => {
          try {
            return await scanOnePair(
              pair,
              timeframeSelect
                ? timeframeSelect.value
                : PRIMARY_TIMEFRAME
            );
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
      .forEach(item =>
        recordSignal(item.pair, item.result)
      );

    renderWatchlist(results);
    renderOpportunities(results);

    const available = results.filter(
      item => item.signal !== "ERROR"
    ).length;

    const buys = results.filter(
      item => item.signal === "BUY"
    ).length;

    const sells = results.filter(
      item => item.signal === "SELL"
    ).length;

    scanStatus.textContent =
      `${available}/10 complete · ${buys} BUY · ${sells} SELL · ${10 - available} errors`;

  } catch (error) {
    console.error("Scanner failed:", error);
    scanStatus.textContent =
      `Scanner error: ${error.message}`;

  } finally {
    scanButton.disabled = false;
    scanButton.textContent = "Scan All Currency Pairs";
  }
}

// --------------------------------------------------
// RISK CALCULATOR
// --------------------------------------------------

function getRiskBudget() {
  if (!accountBalanceInput || !riskPercentInput) {
    return null;
  }

  const balance = Number(accountBalanceInput.value);
  const percent = Number(riskPercentInput.value);

  if (
    !Number.isFinite(balance) ||
    balance <= 0 ||
    !Number.isFinite(percent) ||
    percent <= 0 ||
    percent > 5
  ) {
    return null;
  }

  return balance * percent / 100;
}

function updateRiskBudget() {
  if (!riskBudgetValue) return;

  const budget = getRiskBudget();

  riskBudgetValue.textContent =
    budget === null
      ? "Check inputs"
      : `$${budget.toFixed(2)}`;
}

// --------------------------------------------------
// PAPER TRADING JOURNAL
// --------------------------------------------------

function readPaperTrades() {
  try {
    const trades = JSON.parse(
      localStorage.getItem(PAPER_KEY) || "[]"
    );

    return Array.isArray(trades) ? trades : [];

  } catch {
    return [];
  }
}

function savePaperTrades(trades) {
  try {
    localStorage.setItem(
      PAPER_KEY,
      JSON.stringify(trades.slice(0, 100))
    );

    return true;

  } catch (error) {
    if (paperStatus) {
      paperStatus.textContent =
        "Could not save paper trade in browser storage.";
    }

    return false;
  }
}

function recordPaperTrade() {
  if (!currentPlan) return;

  const budget = getRiskBudget();

  if (budget === null) {
    if (paperStatus) {
      paperStatus.textContent =
        "Enter a valid balance and risk percentage.";
    }
    return;
  }

  const trades = readPaperTrades();

  const duplicate = trades.some(
    trade =>
      trade.pair === currentPlan.pair &&
      trade.signal === currentPlan.signal &&
      trade.status === "OPEN"
  );

  if (duplicate) {
    if (paperStatus) {
      paperStatus.textContent =
        "An open paper trade already exists for this pair and direction.";
    }
    return;
  }

  const trade = {
    id: `${Date.now()}-${currentPlan.pair.replace("/", "")}`,
    pair: currentPlan.pair,
    signal: currentPlan.signal,
    entry: currentPlan.entry,
    stop: currentPlan.stop,
    target: currentPlan.target,
    riskBudget: budget,
    riskPercent: Number(riskPercentInput.value),
    createdAt: new Date().toISOString(),
    status: "OPEN",
    outcome: "Pending"
  };

  trades.unshift(trade);

  if (savePaperTrades(trades)) {
    if (paperStatus) {
      paperStatus.textContent =
        `Paper ${trade.signal} recorded for ${trade.pair}. No broker order was placed.`;
    }

    renderPaperTrades();
  }
}

function closePaperTrade(id, outcome) {
  const trades = readPaperTrades();

  const trade = trades.find(
    item => item.id === id
  );

  if (!trade || trade.status !== "OPEN") return;

  trade.status = "CLOSED";
  trade.outcome = outcome;
  trade.closedAt = new Date().toISOString();

  if (savePaperTrades(trades)) {
    renderPaperTrades();
  }
}

function renderPaperTrades() {
  if (!paperBody || !paperCount) return;

  const trades = readPaperTrades();

  paperCount.textContent = `${trades.length} trades`;
  paperBody.innerHTML = "";

  if (!trades.length) {
    paperBody.innerHTML =
      '<tr><td colspan="7" class="empty-state">No paper trades recorded yet.</td></tr>';
    return;
  }

  trades.slice(0, 50).forEach(trade => {
    const row = document.createElement("tr");

    const values = [
      `${trade.pair} · ${trade.signal}`,
      formatPrice(trade.entry, getSymbol(trade.pair)),
      formatPrice(trade.stop, getSymbol(trade.pair)),
      formatPrice(trade.target, getSymbol(trade.pair)),
      `$${Number(trade.riskBudget).toFixed(2)}`,
      trade.status
    ];

    values.forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });

    const actions = document.createElement("td");

    if (trade.status === "OPEN") {
      [
        ["Target", "WIN"],
        ["Stop", "LOSS"],
        ["Cancel", "CANCELLED"]
      ].forEach(([label, outcome]) => {
        const button = document.createElement("button");

        button.type = "button";
        button.textContent = label;

        button.addEventListener("click", () => {
          closePaperTrade(trade.id, outcome);
        });

        actions.appendChild(button);
      });

    } else {
      actions.textContent = trade.outcome;
    }

    row.appendChild(actions);
    paperBody.appendChild(row);
  });
}

// --------------------------------------------------
// EVENT LISTENERS
// --------------------------------------------------

if (pairSelect) {
  pairSelect.addEventListener(
    "change",
    analyzeSelectedPair
  );
}

if (timeframeSelect) {
  timeframeSelect.addEventListener(
    "change",
    analyzeSelectedPair
  );
}

if (analyzeButton) {
  analyzeButton.addEventListener(
    "click",
    analyzeSelectedPair
  );
}

if (scanButton) {
  scanButton.addEventListener(
    "click",
    scanAllPairs
  );
}

if (accountBalanceInput) {
  accountBalanceInput.addEventListener(
    "input",
    updateRiskBudget
  );
}

if (riskPercentInput) {
  riskPercentInput.addEventListener(
    "input",
    updateRiskBudget
  );
}

if (recordPaperButton) {
  recordPaperButton.addEventListener(
    "click",
    recordPaperTrade
  );
}

// --------------------------------------------------
// START APPLICATION
// --------------------------------------------------

initialisePairSelector();
initialiseChart();
renderHistory();
renderPaperTrades();
updateRiskBudget();

console.log(
  "Forex AI Assistant V4.1 initialised."
);

if (pairSelect && pairSelect.value) {
  analyzeSelectedPair();
}
