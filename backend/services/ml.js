// Lightweight supervised ML layer: logistic regression trained on recent Toobit candles.
// Labels are derived only from candles that occur after each feature row. No future candle
// is used as an input feature. This is experimental and must remain paper-only.
const HORIZON = 8;
const MIN_TRAIN = 80;
const MIN_VALIDATION = 20;
const FEATURE_COUNT = 9;

function mean(values) { return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length); }
function std(values, avg) {
  return Math.sqrt(mean(values.map(x => (x - avg) ** 2))) || 1;
}
function sigmoid(x) {
  const z = Math.max(-30, Math.min(30, x));
  return 1 / (1 + Math.exp(-z));
}
function emaSeries(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period) return out;
  let current = mean(values.slice(0, period));
  out[period - 1] = current;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    current = values[i] * alpha + current * (1 - alpha);
    out[i] = current;
  }
  return out;
}
function rsiAt(closes, index, period = 14) {
  if (index < period) return null;
  let gains = 0, losses = 0;
  for (let i = index - period + 1; i <= index; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta > 0) gains += delta;
    else losses -= delta;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  return 100 - 100 / (1 + gains / losses);
}
function featureRows(candles) {
  const closes = candles.map(c => c.close);
  const fast = emaSeries(closes, 9);
  const slow = emaSeries(closes, 21);
  const macdFast = emaSeries(closes, 12);
  const macdSlow = emaSeries(closes, 26);
  const rows = Array(candles.length).fill(null);
  for (let i = 30; i < candles.length; i++) {
    const price = closes[i];
    if (!(price > 0)) continue;
    const window = candles.slice(i - 19, i + 1);
    const high = Math.max(...window.map(c => c.high));
    const low = Math.min(...window.map(c => c.low));
    const volumeAvg = mean(window.map(c => c.volume));
    let tr = 0;
    for (let j = i - 13; j <= i; j++) {
      const prev = closes[j - 1];
      tr += Math.max(candles[j].high - candles[j].low,
        Math.abs(candles[j].high - prev), Math.abs(candles[j].low - prev));
    }
    const atr = tr / 14;
    const range = Math.max(high - low, price * 1e-9);
    const candleRange = Math.max(candles[i].high - candles[i].low, price * 1e-9);
    const ret5 = (price / closes[i - 5] - 1) * 100;
    const ret20 = (price / closes[i - 20] - 1) * 100;
    const volumeRatio = volumeAvg > 0 ? candles[i].volume / volumeAvg : 1;
    rows[i] = {
      x: [
        ret5, ret20, ((fast[i] - slow[i]) / price) * 100,
        (rsiAt(closes, i) - 50) / 50,
        ((macdFast[i] - macdSlow[i]) / price) * 100,
        (atr / price) * 100, Math.max(-3, Math.min(5, volumeRatio - 1)),
        (candles[i].close - candles[i].open) / candleRange,
        ((price - low) / range) * 2 - 1
      ],
      atr
    };
  }
  return rows;
}
function makeDataset(candles) {
  const rows = featureRows(candles);
  const split = Math.floor(candles.length * 0.7);
  const train = [], validation = [];
  for (let i = 30; i < candles.length - HORIZON; i++) {
    const row = rows[i];
    if (!row) continue;
    const future = candles[i + HORIZON].close;
    const move = (future - candles[i].close) / candles[i].close;
    const threshold = Math.max((row.atr / candles[i].close) * 0.2, 0.0008);
    if (Math.abs(move) < threshold) continue;
    const sample = { x: row.x, y: move > 0 ? 1 : 0 };
    if (i < split - HORIZON) train.push(sample);
    else if (i >= split) validation.push(sample);
  }
  return { rows, train, validation };
}
function trainLogistic(samples) {
  const means = Array.from({ length: FEATURE_COUNT }, (_, j) => mean(samples.map(s => s.x[j])));
  const scales = means.map((m, j) => std(samples.map(s => s.x[j]), m));
  const normalize = x => x.map((v, j) => Math.max(-6, Math.min(6, (v - means[j]) / scales[j])));
  const data = samples.map(s => ({ x: normalize(s.x), y: s.y }));
  const weights = Array(FEATURE_COUNT + 1).fill(0);
  const lr = 0.12, l2 = 0.025, epochs = 320;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradient = Array(weights.length).fill(0);
    for (const sample of data) {
      let z = weights[0];
      for (let j = 0; j < FEATURE_COUNT; j++) z += weights[j + 1] * sample.x[j];
      const error = sigmoid(z) - sample.y;
      gradient[0] += error;
      for (let j = 0; j < FEATURE_COUNT; j++) gradient[j + 1] += error * sample.x[j];
    }
    const rate = lr / data.length;
    weights[0] -= rate * gradient[0];
    for (let j = 0; j < FEATURE_COUNT; j++) {
      weights[j + 1] -= rate * (gradient[j + 1] + l2 * weights[j + 1]);
    }
  }
  return {
    means, scales, weights,
    predict(x) {
      let z = weights[0];
      for (let j = 0; j < FEATURE_COUNT; j++) {
        const value = Math.max(-6, Math.min(6, (x[j] - means[j]) / scales[j]));
        z += weights[j + 1] * value;
      }
      return sigmoid(z);
    }
  };
}
function evaluate(model, samples) {
  const actualPositive = samples.filter(s => s.y === 1).length;
  const actualNegative = samples.length - actualPositive;
  let tp = 0, tn = 0, fp = 0, fn = 0, brier = 0;
  for (const s of samples) {
    const p = model.predict(s.x);
    const predicted = p >= 0.5 ? 1 : 0;
    if (predicted === 1 && s.y === 1) tp++;
    else if (predicted === 0 && s.y === 0) tn++;
    else if (predicted === 1) fp++;
    else fn++;
    brier += (p - s.y) ** 2;
  }
  const sensitivity = actualPositive ? tp / actualPositive : 0;
  const specificity = actualNegative ? tn / actualNegative : 0;
  return {
    accuracy: Number(((tp + tn) / samples.length).toFixed(4)),
    balancedAccuracy: Number(((sensitivity + specificity) / 2).toFixed(4)),
    brier: Number((brier / samples.length).toFixed(4))
  };
}
function trainAndPredict(candles) {
  if (!Array.isArray(candles) || candles.length < 180) {
    return { ready: false, side: 'WAIT', reason: 'برای آموزش مدل حداقل ۱۸۰ کندل معتبر لازم است.' };
  }
  const { rows, train, validation } = makeDataset(candles);
  if (train.length < MIN_TRAIN || validation.length < MIN_VALIDATION) {
    return { ready: false, side: 'WAIT', reason: 'نمونه‌های برچسب‌خورده برای ارزیابی خارج از نمونه کافی نیست.' };
  }
  if (new Set(train.map(s => s.y)).size < 2 || new Set(validation.map(s => s.y)).size < 2) {
    return { ready: false, side: 'WAIT', reason: 'داده تاریخی تنوع کافی برای آموزش دو کلاس ندارد.' };
  }
  const model = trainLogistic(train);
  const quality = evaluate(model, validation);
  const latest = rows.at(-1);
  if (!latest) return { ready: false, side: 'WAIT', reason: 'ویژگی‌های آخرین کندل قابل محاسبه نیست.' };
  const probabilityUp = model.predict(latest.x);
  const ready = quality.balancedAccuracy >= 0.52 && quality.brier < 0.27;
  const side = !ready ? 'WAIT' : probabilityUp >= 0.62 ? 'BUY' : probabilityUp <= 0.38 ? 'SELL' : 'WAIT';
  return {
    ready, side, probabilityUp: Number((probabilityUp * 100).toFixed(2)),
    confidence: Number((Math.max(probabilityUp, 1 - probabilityUp) * 100).toFixed(2)),
    quality: { ...quality, validationSamples: validation.length, trainingSamples: train.length },
    horizonBars: HORIZON, method: 'REGULARIZED_LOGISTIC_REGRESSION_WALK_FORWARD',
    reason: !ready ? 'کیفیت اعتبارسنجی خارج از نمونه هنوز به حداقل لازم نرسیده است.'
      : side === 'WAIT' ? 'احتمال جهت‌دار برای صدور سیگنال کافی نیست.'
      : 'مدل با داده‌های قدیمی‌تر آموزش دیده و روی بخش زمانی جداگانه ارزیابی شده است.'
  };
}
function analyzeWithML(ruleSignal, candles) {
  const ml = trainAndPredict(candles);
  if (!ml.ready || ml.side === 'WAIT' || ml.side !== ruleSignal.side) {
    return {
      ...ruleSignal, side: 'WAIT', score: Math.min(ruleSignal.score, ml.ready ? 59 : 49),
      ai: ml, mode: 'ML_GATED_PAPER_ONLY',
      reasons: [...(ruleSignal.reasons || []), 'فیلتر یادگیری ماشین: ' + ml.reason],
      notice: 'مدل یادگیری ماشین آزمایشی است؛ در صورت نبود کیفیت کافی یا اختلاف جهت، سیگنال صادر نمی‌شود.'
    };
  }
  const risk = Math.max(ruleSignal.atr || 0, ruleSignal.price * 0.008,
    Math.abs(ruleSignal.price - (ruleSignal.ema21 || ruleSignal.price)) * 0.8);
  const buy = ml.side === 'BUY';
  return {
    ...ruleSignal, side: ml.side,
    score: Math.round(Math.min(100, (ruleSignal.score * 0.4) + (ml.confidence * 0.6))),
    stopLoss: buy ? ruleSignal.price - risk : ruleSignal.price + risk,
    takeProfits: [1, 2, 3, 4, 5].map(n => buy ? ruleSignal.price + risk * n : ruleSignal.price - risk * n),
    riskReward: [1, 2, 3, 4, 5], ai: ml, mode: 'ML_GATED_PAPER_ONLY',
    reasons: [...(ruleSignal.reasons || []), 'مدل یادگیری ماشین: احتمال رشد ' + ml.probabilityUp + '%',
      'اعتبارسنجی زمانی: دقت متوازن ' + (ml.quality.balancedAccuracy * 100).toFixed(1) + '%'],
    notice: 'سیگنال با توافق موتور تکنیکال و مدل یادگیری ماشین صادر شده است؛ فقط آزمایشی و بدون تضمین سود.'
  };
}
module.exports = { trainAndPredict, analyzeWithML, featureRows, makeDataset };
