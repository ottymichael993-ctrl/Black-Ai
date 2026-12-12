
const SYMBOLS = {
  "XAU/USD": "XAU/USD",
  "EUR/USD": "EUR/USD",
  "GBP/USD": "GBP/USD",
  "USD/JPY": "USD/JPY",
  "BTC/USD": "BTC/USD",
  "ETH/USD": "ETH/USD",
  "SOL/USD": "SOL/USD",
  "AAPL": "AAPL",
  "TSLA": "TSLA"
};

const ALLOWED_TIMEFRAMES = ["15min", "1h", "4h"];

function ema(values, period) {
  if (values.length < period) return null;

  const k = 2 / (period + 1);
  let result = values.slice(0, period)
    .reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < values.length; i++) {
    result = values[i] * k + result * (1 - k);
  }

  return result;
}

function rsi(values, period = 14) {
  if (values.length < period + 1) return null;

  let gains = 0;
  let losses = 0;

  for (let i = values.length - period; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    if (change > 0) gains += change;
    else losses -= change;
  }

  if (losses === 0) return 100;

  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

function macd(values) {
  if (values.length < 35) return null;

  const fast = ema(values, 12);
  const slow = ema(values, 26);

  if (fast === null || slow === null) return null;

  return fast - slow;
}

function atr(candles, period = 14) {
  if (candles.length < period + 1) return null;

  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }

  const recent = ranges.slice(-period);

  return recent.reduce((a, b) => a + b, 0) / period;
}

function analyze(candles) {
  const closes = candles.map(c => c.close);

  const lastPrice = closes[closes.length - 1];

  const rsiValue = rsi(closes);
  const ema50 = ema(closes, 50);
  const ema200 = ema(closes, 200);
  const macdValue = macd(closes);
  const atrValue = atr(candles);

  if (
    rsiValue === null ||
    ema50 === null ||
    ema200 === null ||
    macdValue === null ||
    atrValue === null
  ) {
    return {
      error: "Not enough candles for reliable analysis."
    };
  }

  let bullish = 0;
  let bearish = 0;

  if (lastPrice > ema50) bullish++;
  else bearish++;

  if (ema50 > ema200) bullish++;
  else bearish++;

  if (macdValue > 0) bullish++;
  else bearish++;

  if (rsiValue > 50 && rsiValue < 70) bullish++;
  if (rsiValue < 50 && rsiValue > 30) bearish++;

  let direction = "WAIT";

  if (bullish >= 3 && bullish > bearish) {
    direction = "BUY";
  } else if (bearish >= 3 && bearish > bullish) {
    direction = "SELL";
  }

  const confidence = Math.round(
    Math.max(bullish, bearish) / 4 * 100
  );

  return {
    price: lastPrice,

    signal: {
      direction,
      confidence,
      reason:
        direction === "BUY"
          ? "Bullish indicator alignment."
          : direction === "SELL"
          ? "Bearish indicator alignment."
          : "Indicators do not provide sufficient confirmation."
    },

    indicators: {
      rsi: Number(rsiValue.toFixed(2)),
      emaTrend: ema50 > ema200 ? "BULLISH" : "BEARISH",
      macd: Number(macdValue.toFixed(5)),
      atr: Number(atrValue.toFixed(5))
    },

    prices: closes.slice(-60),

    analysis:
      "Analysis based on EMA, RSI, MACD and ATR. " +
      "This is an educational indicator model, not a prediction guarantee."
  };
}

exports.handler = async function(event) {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "POST required." })
    };
  }

  try {
    const body = JSON.parse(event.body || "{}");

    const asset = body.asset;
    const timeframe = body.timeframe;

    if (!SYMBOLS[asset]) {
      throw new Error("Unsupported market.");
    }

    if (!ALLOWED_TIMEFRAMES.includes(timeframe)) {
      throw new Error("Unsupported timeframe.");
    }

    const apiKey = process.env.TWELVE_DATA_API_KEY;

    if (!apiKey) {
      throw new Error("Market data API key is not configured.");
    }

    const url = new URL(
      "https://api.twelvedata.com/time_series"
    );

    url.searchParams.set("symbol", SYMBOLS[asset]);
    url.searchParams.set("interval", timeframe);
    url.searchParams.set("outputsize", "250");
    url.searchParams.set("apikey", apiKey);

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error("Market data provider unavailable.");
    }

    const data = await response.json();

    if (data.status === "error" || !Array.isArray(data.values)) {
      throw new Error(data.message || "Market data unavailable.");
    }

    const candles = data.values
      .map(c => ({
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close)
      }))
      .reverse();

    if (candles.length < 201) {
      throw new Error("Insufficient historical candles.");
    }

    const result = analyze(candles);

    if (result.error) {
      throw new Error(result.error);
    }

    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(result)
    };

  } catch (error) {
    return {
      statusCode: 400,
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        error: error.message
      })
    };
  }
};
  
