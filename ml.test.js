const test = require('node:test');
const assert = require('node:assert/strict');
const { featureRows, trainAndPredict } = require('./backend/services/ml');

function candles(count = 600) {
  const rows = [];
  let previous = 100;
  for (let i = 0; i < count; i++) {
    const close = 100 + i * 0.012 + 5 * Math.sin(i / 10) + 1.8 * Math.sin(i / 2.7);
    const open = previous;
    const spread = 0.35 + Math.abs(Math.sin(i / 4)) * 0.55;
    rows.push({
      time: 1700000000000 + i * 3600000,
      open, close,
      high: Math.max(open, close) + spread,
      low: Math.min(open, close) - spread,
      volume: 1000 + (i % 19) * 31 + Math.abs(Math.sin(i / 8)) * 200
    });
    previous = close;
  }
  return rows;
}

test('feature rows do not use candles after their own timestamp', () => {
  const original = candles();
  const altered = original.map(c => ({ ...c }));
  for (let i = 101; i < altered.length; i++) {
    altered[i].close *= 1.7;
    altered[i].high *= 1.7;
    altered[i].low *= 1.7;
  }
  const a = featureRows(original)[100];
  const b = featureRows(altered)[100];
  assert.ok(a && b);
  assert.deepEqual(a.x, b.x);
});

test('walk-forward learner returns a bounded and paper-only prediction', () => {
  const result = trainAndPredict(candles());
  assert.equal(result.method, 'REGULARIZED_LOGISTIC_REGRESSION_WALK_FORWARD');
  assert.ok(['BUY', 'SELL', 'WAIT'].includes(result.side));
  assert.equal(typeof result.ready, 'boolean');
  if (result.probabilityUp !== undefined) {
    assert.ok(result.probabilityUp >= 0 && result.probabilityUp <= 100);
    assert.ok(result.quality.balancedAccuracy >= 0 && result.quality.balancedAccuracy <= 1);
    assert.ok(result.quality.brier >= 0 && result.quality.brier <= 1);
  }
});
