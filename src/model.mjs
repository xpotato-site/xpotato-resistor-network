const decimal = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i;
const rangeMessage = '数値で表せる計算範囲を超えています。電圧または抵抗値を変更してください。';

function parts(raw) {
  const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  const match = decimal.exec(text);
  if (!match) throw new RangeError('半角数字で値を入力してください。小数と指数表記も使えます。');
  return match;
}

function numberFrom(raw) {
  const [text, , mantissa] = parts(raw);
  const value = Number(text);
  if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(mantissa))) throw new RangeError(rangeMessage);
  return value === 0 ? 0 : value;
}

function checkResistance(value) {
  if (value === 0) throw new RangeError('0 Ω は短絡です。このモデルでは扱えません。');
  if (!Number.isFinite(value) || value < 0) throw new RangeError('0 より大きい有限の抵抗値を入力してください。');
  return value;
}

export function readVoltage(raw) {
  const voltage = numberFrom(raw);
  if (voltage < 0) throw new RangeError('電源電圧は 0 V 以上にしてください。');
  return voltage;
}

function unitExponent(unit) {
  if (unit === 'ohm') return 0;
  if (unit === 'kohm') return 3;
  throw new RangeError('抵抗値の単位は Ω または kΩ を選んでください。');
}

// Move the decimal point in the input text so a unit toggle keeps all entered digits.
export function convertResistance(raw, from, to) {
  const shift = unitExponent(from) - unitExponent(to);
  const [text, sign, mantissa, exponent] = parts(raw);
  if (shift === 0) return text;
  if (exponent !== undefined) {
    const next = Number(exponent) + shift;
    if (!Number.isSafeInteger(next)) throw new RangeError(rangeMessage);
    return `${sign}${mantissa}e${next}`;
  }
  let [whole, fraction = ''] = mantissa.split('.');
  if (shift > 0) {
    fraction = fraction.padEnd(shift, '0');
    whole += fraction.slice(0, shift);
    fraction = fraction.slice(shift);
  } else {
    whole = whole.padStart(-shift, '0');
    fraction = whole.slice(shift) + fraction;
    whole = whole.slice(0, shift);
  }
  whole = whole.replace(/^0+/, '') || '0';
  fraction = fraction.replace(/0+$/, '');
  return sign + whole + (fraction ? `.${fraction}` : '');
}

export function readResistance(raw, unit) {
  return checkResistance(numberFrom(convertResistance(raw, unit, 'ohm')));
}

function finiteResult(value, positive) {
  if (!Number.isFinite(value) || (positive && value === 0)) throw new RangeError(rangeMessage);
  return value === 0 ? 0 : value;
}

export function calculate(voltage, resistances) {
  if (!Number.isFinite(voltage) || voltage < 0) throw new RangeError('電源電圧は有限で 0 V 以上にしてください。');
  if (!Array.isArray(resistances) || resistances.length < 2 || resistances.length > 4) throw new RangeError('抵抗は2～4個にしてください。');
  const ohms = Array.from(resistances, checkResistance);
  const source = voltage === 0 ? 0 : voltage;
  const powered = source > 0;
  const minimum = Math.min(...ohms);
  const seriesR = finiteResult(ohms.reduce((sum, r) => sum + r, 0), true);
  const scaledSum = ohms.reduce((sum, r) => sum + minimum / r, 0);
  const parallelR = finiteResult(minimum / scaledSum, true);
  const seriesI = finiteResult(source / seriesR, powered);
  function branch(v, i) {
    return { voltage: v, current: i, power: finiteResult(v * i, powered) };
  }
  const seriesBranches = ohms.map(r => branch(finiteResult(seriesI * r, powered), seriesI));
  const parallelBranches = ohms.map(r => branch(source, finiteResult(source / r, powered)));
  function sumField(branches, field) {
    return finiteResult(branches.reduce((sum, item) => sum + item[field], 0), powered);
  }
  return {
    series: { resistance: seriesR, current: seriesI, power: sumField(seriesBranches, 'power'), branches: seriesBranches },
    parallel: { resistance: parallelR, current: sumField(parallelBranches, 'current'), power: sumField(parallelBranches, 'power'), branches: parallelBranches }
  };
}
