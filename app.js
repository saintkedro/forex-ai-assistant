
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

// Generate sample prices for development only.
// These are NOT real market prices.
function generateSamplePrices(count = 100) {
  let price = 1.0850;
  const prices = [];

  for (let i = 0; i < count; i++) {
    price += (Math.random() - 0.48) * 0.0015;
    prices.push(price);
  }

  return prices;
}

// Calculate Exponential Moving Average
function calculateEMA(prices, period) {
  const multiplier = 2 / (period + 1);
  let ema = prices[0];

  for (let i = 1; i < prices.length; i++) {
    ema = (prices[i] - ema) * multiplier + ema;
  }

  return ema;
}

// Calculate Relative Strength Index
function calculateRSI(prices, period = 14) {
  if (prices.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = prices.length - period; i < prices.length; i++) {
    const change = prices[i] - prices[i - 1];

    if (change > 0) {
      gains += change;
    } else {
      losses += Math.abs(change);
    }
  }

  if (losses === 0) return 100;

  const averageGain = gains / period;
  const averageLoss = losses / period;
  const relativeStrength = averageGain / averageLoss;

  return 100 - (100 / (1 + relativeStrength));
}

// Calculate MACD
function calculateMACD(prices) {
  const ema12 = calculateEMA(prices, 12);
  const ema26 = calculateEMA(prices, 26);

  return ema12 - ema26;
}

// Analyse the market
function analyzeMarket() {
  const prices = generateSamplePrices();
  const pair = pairSelect.value;
  const timeframe = timeframeSelect.value;

  const rsi = calculateRSI(prices);
  const ema20 = calculateEMA(prices, 20);
  const ema50 = calculateEMA(prices, 50);
  const macd = calculateMACD(prices);

  const currentPrice = prices[prices.length - 1];

  // Display technical indicators
  rsiDisplay.textContent = rsi.toFixed(2);
  ema20Display.textContent = ema20.toFixed(5);
  ema50Display.textContent = ema50.toFixed(5);
  macdDisplay.textContent = macd.toFixed(6);

  // Basic directional scoring
  let bullishScore = 0;
  let bearishScore = 0;

  if (ema20 > ema50) bullishScore++;
  if (ema20 < ema50) bearishScore++;

  if (macd > 0) bullishScore++;
  if (macd < 0) bearishScore++;

  if (rsi > 50 && rsi < 70) bullishScore++;
  if (rsi < 50 && rsi > 30) bearishScore++;

  let signal = "WAIT";
  let reason = "The market conditions are mixed. No clear opportunity.";

  if (bullishScore >= 3) {
    signal = "BUY";
    reason = "Bullish conditions detected: EMA trend, MACD and RSI support upward momentum.";
  } else if (bearishScore >= 3) {
    signal = "SELL";
    reason = "Bearish conditions detected: EMA trend, MACD and RSI support downward momentum.";
  }

  // Update signal display
  signalDisplay.textContent = signal;
  signalDisplay.className = signal.toLowerCase();

  signalReason.textContent =
    reason + " Pair: " + pair +
    ". Timeframe: " + timeframe +
    ". Sample price: " + currentPrice.toFixed(5) +
    ". SIMULATED DATA — NOT A LIVE TRADING SIGNAL.";

  chartDisplay.innerHTML =
    "<p>Sample analysis completed. Live chart integration pending.</p>";
}

// Button interaction
analyzeButton.addEventListener("click", analyzeMarket);

console.log("Forex AI Assistant initialized.");
      
