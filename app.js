
const API_BASE = "https://biquote.io/api";

// ==========================================
// 1. HTML ELEMENTS
// ==========================================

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
const chartStatus = document.getElementById("chart-status");


// ==========================================
// 2. INITIALIZE TRADINGVIEW CHART
// ==========================================

if (!window.LightweightCharts) {
  throw new Error("TradingView chart library failed to load.");
}

chartDisplay.innerHTML = "";

const chart = LightweightCharts.createChart(chartDisplay, {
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

// Automatically resize chart on mobile screens.

const chartObserver = new ResizeObserver(() => {
  chart.applyOptions({
    width: Math.max(1, chartDisplay.clientWidth)
  });
});

chartObserver.observe(chartDisplay);


// ==========================================
// 3. HELPER FUNCTIONS
// ==========================================

function getSymbol() {
  return pairSelect.value.replace("/", "");
}

function getPriceDigits(symbol) {
  return symbol.endsWith("JPY") ? 3 : 5;
}


// ==========================================
// 4. EMA CALCULATION
// ==========================================

function calculateEMASeries(values, period) {
  if (values.length === 0) return [];

  const multiplier = 2 / (period + 1);

  let ema = values[0];

  return values.map((value, index) => {
    if (index === 0) return ema;

    ema = (value - ema) * multiplier + ema;

    return ema;
  });
}


// ==========================================
// 5. RSI CALCULATION
// ==========================================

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

  const rs = averageGain / averageLoss;

  return 100 - (100 / (1 + rs));
}


// ==========================================
// 6. MACD CALCULATION
// ==========================================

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


// ==========================================
// 7. FETCH HISTORICAL FOREX CANDLES
// ==========================================

async function fetchCandles(symbol, interval) {
  const url =
    `${API_BASE}/${symbol}/ohlc?interval=${interval}&limit=150`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(
      `Market data error: HTTP ${response.status}`
    );
  }

  const data = await response.json();

  if (!Array.isArray(data.bars)) {
    throw new Error("Invalid candle data received.");
  }

  // Remove currently forming candles.
  // Validate OHLC values and timestamps.
  // Sort candles from oldest to newest.

  const bars = data.bars
    .filter(bar => {
      return (
        bar.isOpen === false &&
        Number.isFinite(Number(bar.open)) &&
        Number.isFinite(Number(bar.high)) &&
        Number.isFinite(Number(bar.low)) &&
        Number.isFinite(Number(bar.close)) &&
        Number.isFinite(Date.parse(bar.openTime)) &&
        Number(bar.high) >= Number(bar.low) &&
        Number(bar.high) >= Number(bar.open) &&
        Number(bar.high) >= Number(bar.close) &&
        Number(bar.low) <= Number(bar.open) &&
        Number(bar.low) <= Number(bar.close)
      );
    })
    .sort((a, b) =>
      Date.parse(a.openTime) - Date.parse(b.openTime)
    );

  if (bars.length < 60) {
    throw new Error(
      `Not enough completed candles. Received ${bars.length}.`
    );
  }

  return bars;
}


// ==========================================
// 8. FETCH CURRENT FOREX QUOTE
// ==========================================

async function fetchQuote(symbol) {
  try {
    const response = await fetch(
      `${API_BASE}/${symbol}`
    );

    if (!response.ok) return null;

    const quote = await response.json();

    const mid = Number(quote.mid);

    if (!Number.isFinite(mid) || mid <= 0) {
      return null;
    }

    return {
      ...quote,
      mid
    };

  } catch (error) {
    console.warn("Quote unavailable:", error);

    return null;
  }
}


// ==========================================
// 9. DISPLAY TRADING SIGNAL
// ==========================================

function displaySignal(signal, reason) {
  signalDisplay.textContent = signal;

  signalDisplay.className = signal.toLowerCase();

  signalReason.textContent = reason;
}


// ==========================================
// 10. TECHNICAL MARKET ANALYSIS
// ==========================================

function runAnalysis(bars, symbol) {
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
    !Number.isFinite(ema50) ||
    !Number.isFinite(macd.histogram)
  ) {
    throw new Error(
      "Technical indicators could not be calculated."
    );
  }

  // Update dashboard indicators.

  const digits = getPriceDigits(symbol);

  rsiDisplay.textContent = rsi.toFixed(2);

  ema20Display.textContent = ema20.toFixed(digits);

  ema50Display.textContent = ema50.toFixed(digits);

  macdDisplay.textContent = macd.histogram.toFixed(6);


  // BUY CONDITIONS

  const bullish =
    ema20 > ema50 &&
    macd.histogram > 0 &&
    rsi > 50 &&
    rsi < 70;


  // SELL CONDITIONS

  const bearish =
    ema20 < ema50 &&
    macd.histogram < 0 &&
    rsi < 50 &&
    rsi > 30;


  // DEFAULT SIGNAL

  let signal = "WAIT";

  let reason =
    "The indicators do not show sufficient agreement.";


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


// ==========================================
// 11. DISPLAY CANDLESTICK CHART
// ==========================================

function displayChart(bars) {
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
}


// ==========================================
// 12. MAIN MARKET ANALYSIS FUNCTION
// ==========================================

async function analyzeMarket() {
  const symbol = getSymbol();

  const interval = timeframeSelect.value;

  analyzeButton.disabled = true;

  analyzeButton.textContent = "Analysing market...";

  chartStatus.textContent = "LOADING MARKET DATA";

  displaySignal(
    "WAIT",
    "Retrieving Forex market data..."
  );

  try {

    // Retrieve historical candles and current quote.

    const [bars, quote] = await Promise.all([
      fetchCandles(symbol, interval),
      fetchQuote(symbol)
    ]);


    // Calculate indicators and signal.

    const result = runAnalysis(bars, symbol);


    // Display actual market candles.

    displayChart(bars);


    // Update chart status.

    chartStatus.textContent = quote
      ? "DATA LOADED · QUOTE AVAILABLE"
      : "DATA LOADED · HISTORICAL PRICE";


    // Determine available quote information.

    const marketStatus = quote
      ? `Indicative quote: ${quote.mid}`
      : "Using the last completed candle close.";


    // Display the signal.

    displaySignal(
      result.signal,
      `${result.reason} ${marketStatus} This is an experimental technical research signal, not a trade instruction.`
    );


    // Log analysis results for debugging.

    console.log("Forex analysis:", {
      symbol,
      interval,
      ...result,
      quoteAvailable: Boolean(quote)
    });

  } catch (error) {

    console.error("Analysis error:", error);

    chartStatus.textContent = "DATA UNAVAILABLE";

    displaySignal(
      "WAIT",
      `Unable to complete analysis: ${error.message}. Check your internet connection and try again.`
    );

    console.warn(
      "Market data unavailable. Existing chart retained."
    );

  } finally {

    analyzeButton.disabled = false;

    analyzeButton.textContent = "Analyse Market";
  }
}


// ==========================================
// 13. USER INTERACTIONS
// ==========================================

analyzeButton.addEventListener(
  "click",
  analyzeMarket
);

pairSelect.addEventListener(
  "change",
  analyzeMarket
);

timeframeSelect.addEventListener(
  "change",
  analyzeMarket
);


// ==========================================
// 14. START THE APPLICATION
// ==========================================

console.log(
  "Forex AI Assistant: market data integration loaded."
);

analyzeMarket();
