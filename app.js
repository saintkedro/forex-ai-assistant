
const API_BASE = "https://biquote.io/api";

const pairSelect = document.getElementById("pair");
const timeframeSelect = document.getElementById("timeframe");
const analyzeButton = document.getElementById("analyze-btn");

const signalDisplay = document.getElementById("signal");
const signalReason = document.getElementById("signal-reason");

const rsiDisplay = document.getElementById("rsi");
const ema20Display = document.getElementById("ema20");
const ema50Display = document.getElementById("ema50");
const macdDisplay = document.getElementById("macd");
const chartDisplay = document.getElementById("chart");

// Initialize TradingView Lightweight Chart
chartDisplay.innerHTML = "";
const chart = LightweightCharts.createChart(chartDisplay, {
  width: chartDisplay.clientWidth,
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
  },

  crosshair: {
    vertLine: { color: "#64748b" },
    horzLine: { color: "#64748b" }
  }
});

const candleSeries = chart.addSeries(
  LightweightCharts.CandlestickSeries,
  {
    upColor: "#22c55e",
    downColor: "#ef4444",
    borderVisible: false,
    wickUpColor: "#22c55e",
    wickDownColor: "#ef4444"
  }
);

// Resize chart to fit the phone screen
const chartObserver = new ResizeObserver(() => {
  chart.applyOptions({
    width: chartDisplay.clientWidth
  });
});

chartObserver.observe(chartDisplay);


let latestBars = [];

function getSymbol() {
  return pairSelect.value.replace("/", "");
}

// Calculate EMA series
function calculateEMASeries(values, period) {
  const multiplier = 2 / (period + 1);
  let ema = values[0];

  return values.map((value, index) => {
    if (index === 0) return ema;
    ema = (value - ema) * multiplier + ema;
    return ema;
  });
}

// Calculate standard Wilder RSI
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

  const rs = averageGain / averageLoss;
  return 100 - (100 / (1 + rs));
}

// Calculate MACD line, signal line and histogram
function calculateMACD(values) {
  const ema12 = calculateEMASeries(values, 12);
  const ema26 = calculateEMASeries(values, 26);

  const macdLine = ema12.map((value, index) =>
    value - ema26[index]
  );

  const signalLine = calculateEMASeries(macdLine, 9);

  const histogram = macdLine.map((value, index) =>
    value - signalLine[index]
  );

  return {
    line: macdLine.at(-1),
    signal: signalLine.at(-1),
    histogram: histogram.at(-1)
  };
}

// Fetch historical candles
async function fetchCandles(symbol, interval) {
  const url =
    `${API_BASE}/${symbol}/ohlc?interval=${interval}&limit=150`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Market data error: HTTP ${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data.bars)) {
    throw new Error("Invalid candle data received.");
  }

  // Exclude the currently forming candle.
  // API returns newest candles first.
  const bars = data.bars
    .filter(bar =>
      !bar.isOpen &&
      Number.isFinite(Number(bar.close))
    )
    .reverse();

  if (bars.length < 60) {
    throw new Error(
      `Not enough completed candles. Received ${bars.length}.`
    );
  }

  return bars;
}

// Fetch a fresh market quote.
// If the market is closed or quote is stale,
// the historical candles can still be analysed.
async function fetchQuote(symbol) {
  try {
    const response = await fetch(
      `${API_BASE}/${symbol}?allowStale=false`
    );

    if (!response.ok) return null;

    const quote = await response.json();

    if (
      quote.marketState !== "open" ||
      quote.stale ||
      !Number.isFinite(Number(quote.mid))
    ) {
      return null;
    }

    return quote;
  } catch (error) {
    console.warn("Fresh quote unavailable:", error);
    return null;
  }
}

// Display a market signal
function displaySignal(signal, reason) {
  signalDisplay.textContent = signal;
  signalDisplay.className = signal.toLowerCase();
  signalReason.textContent = reason;
}

// Run technical analysis
function runAnalysis(bars) {
  const closes = bars.map(bar => Number(bar.close));

  const ema20Series = calculateEMASeries(closes, 20);
  const ema50Series = calculateEMASeries(closes, 50);

  const ema20 = ema20Series.at(-1);
  const ema50 = ema50Series.at(-1);

  const rsi = calculateRSI(closes, 14);
  const macd = calculateMACD(closes);

  const currentPrice = closes.at(-1);

  if (
    rsi === null ||
    !Number.isFinite(ema20) ||
    !Number.isFinite(ema50)
  ) {
    throw new Error("Technical indicators could not be calculated.");
  }

  rsiDisplay.textContent = rsi.toFixed(2);
  ema20Display.textContent = ema20.toFixed(5);
  ema50Display.textContent = ema50.toFixed(5);
  macdDisplay.textContent = macd.histogram.toFixed(6);

  const bullish =
    ema20 > ema50 &&
    macd.histogram > 0 &&
    rsi > 50 &&
    rsi < 70;

  const bearish =
    ema20 < ema50 &&
    macd.histogram < 0 &&
    rsi < 50 &&
    rsi > 30;

  let signal = "WAIT";
  let reason = "The indicators do not show sufficient agreement.";

  if (bullish) {
    signal = "BUY";
    reason =
      "Bullish conditions: EMA 20 is above EMA 50, " +
      "MACD histogram is positive and RSI supports upward momentum.";
  } else if (bearish) {
    signal = "SELL";
    reason =
      "Bearish conditions: EMA 20 is below EMA 50, " +
      "MACD histogram is negative and RSI supports downward momentum.";
  }

  return {
    signal,
    reason,
    currentPrice,
    ema20,
    ema50,
    rsi,
    macd,
    candle: bars.at(-1)
  };
}

// Main analysis function
async function analyzeMarket() {
  const symbol = getSymbol();
  const interval = timeframeSelect.value;

  analyzeButton.disabled = true;
  analyzeButton.textContent = "Analysing market...";

  displaySignal(
    "WAIT",
    "Retrieving actual Forex market data..."
  );

  try {
    const [bars, quote] = await Promise.all([
      fetchCandles(symbol, interval),
      fetchQuote(symbol)
    ]);

    latestBars = bars;

    const result = runAnalysis(bars);

    const digits = symbol.endsWith("JPY") ? 3 : 5;

    const latestPrice = quote
      ? Number(quote.mid)
      : result.currentPrice;

    const candleTime = new Date(
      result.candle.openTime
    ).toLocaleString();

    
// Convert API candles into TradingView chart format
const chartData = bars.map(bar => ({
  time: Math.floor(
    new Date(bar.openTime).getTime() / 1000
  ),
  open: Number(bar.open),
  high: Number(bar.high),
  low: Number(bar.low),
  close: Number(bar.close)
}));

candleSeries.setData(chartData);
chart.timeScale().fitContent();


    const marketStatus = quote
      ? "Fresh quote available."
      : "Fresh quote unavailable. Using historical candles only.";

    displaySignal(
      result.signal,
      `${result.reason} ${marketStatus} This is a technical research signal, not a trade instruction.`
    );

    console.log("Forex analysis:", {
      symbol,
      interval,
      ...result,
      freshQuote: Boolean(quote)
    });

  } catch (error) {
    console.error(error);

    displaySignal(
      "WAIT",
      `Unable to complete analysis: ${error.message}. Check your connection and try again.`
    );

    console.warn(
  "Market data unavailable. Existing chart retained.");
  } finally {
    analyzeButton.disabled = false;
    analyzeButton.textContent = "Analyse Market";
  }
}

// User interactions
analyzeButton.addEventListener("click", analyzeMarket);

pairSelect.addEventListener("change", analyzeMarket);

timeframeSelect.addEventListener("change", analyzeMarket);

console.log("Forex AI Assistant: real market data integration loaded.");

// Initial market analysis
analyzeMarket();
