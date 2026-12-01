import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, convertResistance, readResistance, readVoltage } from '../src/model.mjs';

function close(actual, expected) {
  if (expected === 0) return assert.equal(actual, 0);
  assert.ok(Number.isFinite(actual) && Math.abs(actual / expected - 1) <= 1e-12, `${actual} ≠ ${expected}`);
}

test('6 V、100 Ω、300 Ω の手計算', () => {
  const { series, parallel } = calculate(6, [100, 300]);
  for (const [c, r, i, p, voltages, currents, powers] of [
    [series, 400, .015, .09, [1.5, 4.5], [.015, .015], [.0225, .0675]],
    [parallel, 75, .08, .48, [6, 6], [.06, .02], [.36, .12]]
  ]) {
    close(c.resistance, r); close(c.current, i); close(c.power, p);
    c.branches.forEach((b, index) => {
      close(b.voltage, voltages[index]); close(b.current, currents[index]); close(b.power, powers[index]);
    });
  }
});

test('単位の換算と往復で抵抗値を保つ', () => {
  assert.equal(convertResistance('100', 'ohm', 'kohm'), '0.1');
  assert.equal(convertResistance('.300', 'kohm', 'ohm'), '300');
  for (const raw of ['0.10000000000000001', '1.005', '9.87654321e-10']) {
    const converted = convertResistance(raw, 'kohm', 'ohm');
    const restored = convertResistance(converted, 'ohm', 'kohm');
    assert.equal(readResistance(raw, 'kohm'), readResistance(converted, 'ohm'));
    assert.equal(readResistance(raw, 'kohm'), readResistance(restored, 'kohm'));
  }
  assert.equal(convertResistance('0.10000000000000001', 'kohm', 'ohm'), '100.00000000000001');
  assert.deepEqual(calculate(6, [100, 300]), calculate(6, [readResistance('.1', 'kohm'), readResistance('.3', 'kohm')]));
});

test('2～4個だけを受け付ける', () => {
  for (const n of [2, 3, 4]) {
    const result = calculate(9, Array(n).fill(30));
    assert.equal(result.series.branches.length, n);
    assert.equal(result.parallel.branches.length, n);
    close(result.series.resistance, 30 * n); close(result.parallel.resistance, 30 / n);
  }
  for (const rs of [null, [], [1], [1, 2, 3, 4, 5], Array(2)]) assert.throws(() => calculate(6, rs), RangeError);
});

test('0 V で合成抵抗を保ち、電圧・電流・電力は正のゼロ', () => {
  for (const v of [0, -0]) {
    const { series, parallel } = calculate(v, [100, 300]);
    close(series.resistance, 400); close(parallel.resistance, 75);
    for (const c of [series, parallel]) {
      assert.equal(c.current, 0); assert.equal(c.power, 0);
      for (const b of c.branches) for (const x of Object.values(b)) assert.equal(x, 0);
    }
  }
});

test('短絡、不正入力、計算範囲外を明示する', () => {
  assert.throws(() => calculate(0, [0, 100]), /短絡/);
  assert.throws(() => readResistance('-0', 'kohm'), /短絡/);
  for (const r of [-3, NaN, Infinity, '100', undefined]) assert.throws(() => calculate(6, [100, r]), RangeError);
  for (const v of [-1, Infinity, NaN, '6']) assert.throws(() => calculate(v, [1, 2]), RangeError);
  for (const raw of ['', ' ', '0x10', '3 V', '1e999', '1e-999', '-1']) assert.throws(() => readVoltage(raw), RangeError);
  assert.equal(readVoltage(' 0.00 '), 0);
  assert.throws(() => readResistance('1', 'mohm'), RangeError);
  assert.throws(() => readResistance('1e308', 'kohm'), RangeError);
  assert.throws(() => calculate(1, [1e308, 1e308]), RangeError);
  assert.throws(() => calculate(1e200, [1, 1]), RangeError);
  assert.throws(() => calculate(1e-200, [1, 1]), RangeError);
});

test('キルヒホッフの法則と電力の収支', () => {
  const v = 7.25;
  for (const rs of [[1, 7], [22, 2200, 330], [47, 120, 680, 15000]]) {
    const { series, parallel } = calculate(v, rs);
    close(series.branches.reduce((s, b) => s + b.voltage, 0), v);
    close(parallel.branches.reduce((s, b) => s + b.current, 0), parallel.current);
    for (const c of [series, parallel]) {
      close(c.current, v / c.resistance);
      close(c.power, v * c.current);
      close(c.branches.reduce((s, b) => s + b.power, 0), c.power);
      c.branches.forEach((b, i) => {
        close(b.voltage, b.current * rs[i]); close(b.power, b.voltage * b.current);
        if (c === series) close(b.current, series.current);
        else close(b.voltage, v);
      });
    }
  }
});

test('非常に小さい抵抗でも逆数のオーバーフローを避ける', () => {
  const { parallel } = calculate(1e-308, [1e-309, 2e-309]);
  close(parallel.resistance, 1e-309 / 1.5);
  close(parallel.current, 15);
  close(parallel.power, 1.5e-307);
});
