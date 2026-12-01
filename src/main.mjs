import { calculate, convertResistance, readResistance, readVoltage } from './model.mjs';

const byId = id => document.getElementById(id);
const rows = [];
const modes = [
  { id: 'series', name: '直列', reason: '道は1本。全抵抗に同じ電流が流れ、抵抗が大きいほど分担する電圧が大きくなります。' },
  { id: 'parallel', name: '並列', reason: '各枝の両端は電源の両端につながります。電圧は等しく、抵抗が小さい枝ほど大きな電流が流れます。' }
];
const totals = [['resistance', '合成抵抗', 'Ω'], ['current', '全電流', 'A'], ['power', '全消費電力', 'W']];
const branchFields = [['v', '電圧', 'V', 'voltage'], ['i', '電流', 'A', 'current'], ['p', '電力', 'W', 'power']];

function display(value) {
  if (value === undefined) return '—';
  if (value === 0) return '0';
  const text = value < 1e-4 || value >= 1e6 ? value.toExponential(5) : value.toPrecision(6);
  const [mantissa, exponent] = text.split('e');
  const trimmed = mantissa.includes('.') ? mantissa.replace(/0+$/, '').replace(/\.$/, '') : mantissa;
  return exponent === undefined ? trimmed : `${trimmed}e${exponent}`;
}

function diagram(mode, count) {
  const serial = mode.id === 'series';
  const last = serial ? 308 : 284;
  const path = d => `<path d='${d}'/>`;
  const label = (x, y, text) => `<text x='${x}' y='${y}' text-anchor='middle'>${text}</text>`;
  const rect = (x, y, w, h) => `<rect x='${x}' y='${y}' width='${w}' height='${h}'/>`;
  const dot = (x, y) => `<circle cx='${x}' cy='${y}' r='3.5'/>`;
  const elements = [path('M28 82 V43 M10 82 H46 M18 94 H38'), path(`M28 94 V128 H${last}`), label(8, 76, '＋'), label(8, 108, '−'), label(28, 151, '電源')];
  if (serial) {
    let previous = 28;
    for (let i = 0; i < count; i++) {
      const x = 42 + (i + .5) * (last - 42) / count;
      elements.push(path(`M${previous} 43 H${x - 16}`), rect(x - 16, 36, 32, 14), label(x, 27, `R${i + 1}`));
      previous = x + 16;
    }
    elements.push(path(`M${previous} 43 H${last} V128`));
  } else {
    elements.push(path(`M28 43 H${last}`));
    for (let i = 0; i < count; i++) {
      const x = 84 + i * (last - 84) / (count - 1);
      elements.push(path(`M${x} 43 V68 M${x} 101 V128`), rect(x - 7, 68, 14, 33), dot(x, 43), dot(x, 128), label(x + 23, 90, `R${i + 1}`));
    }
  }
  const description = serial ? `電源の＋極からR1を通り、R${count}まで順につながって−極に戻る1本の閉回路。` : `電源の＋極と−極につながる2本の導線の間に${count}本の枝があり、各枝に抵抗が1個ずつある。黒丸は接続点。`;
  return `<svg class='diagram' viewBox='0 0 332 162' role='img' aria-labelledby='${mode.id}-svg-title ${mode.id}-svg-desc'><title id='${mode.id}-svg-title'>${mode.name}回路</title><desc id='${mode.id}-svg-desc'>${description}</desc>${elements.join('')}</svg>`;
}

function rebuildPanels() {
  byId('circuits').innerHTML = modes.map(mode => {
    const metrics = totals.map(([key, name, unit]) => `<div class='metric ${key}'><dt>${name}</dt><dd class='quantity'><span id='${mode.id}-${key}'>—</span> ${unit}</dd></div>`).join('');
    const headings = branchFields.map(([, name, unit]) => `<th scope='col'>${name} (${unit})</th>`).join('');
    const body = rows.map((_, index) => {
      const n = index + 1;
      const cells = branchFields.map(([key, name, unit]) => `<td data-label='${name} (${unit})'><span id='${mode.id}-${key}-${n}'>—</span></td>`).join('');
      return `<tr><th scope='row'>R${n}</th>${cells}</tr>`;
    }).join('');
    return `<article class='circuit ${mode.id}' aria-labelledby='${mode.id}-title'><header><h3 id='${mode.id}-title'>${mode.name}</h3><p>${mode.reason}</p></header>${diagram(mode, rows.length)}<dl>${metrics}</dl><table><caption>${mode.name}での各抵抗の値</caption><thead><tr><th scope='col'>抵抗</th>${headings}</tr></thead><tbody>${body}</tbody></table></article>`;
  }).join('');
  byId('add-row').disabled = rows.length >= 4;
  byId('remove-row').disabled = rows.length <= 2;
}

function render(result) {
  const maximum = result && Math.max(result.series.current, result.parallel.current);
  for (const { id } of modes) {
    const circuit = result?.[id];
    for (const [key] of totals) byId(`${id}-${key}`).textContent = display(circuit?.[key]);
    rows.forEach((_, i) => {
      for (const [key, , , property] of branchFields) {
        byId(`${id}-${key}-${i + 1}`).textContent = display(circuit?.branches[i][property]);
      }
    });
    const current = circuit?.current;
    byId(`${id}-plot-value`).textContent = circuit ? `${display(current)} A` : '—';
    byId(`${id}-bar`).style.width = `${maximum > 0 ? current / maximum * 100 : 0}%`;
  }
  byId('scale').textContent = !result ? '有効な条件を入力すると電流を表示します。' : maximum === 0 ? '両回路とも 0 A です。' : `共通の目盛り　左端 0 A ／ 右端 ${display(maximum)} A`;
}

function refresh() {
  const errors = [];
  function read(input, name, parse) {
    try {
      const value = parse(input.value);
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-errormessage');
      return value;
    } catch (error) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-errormessage', 'status');
      errors.push(`${name}：${error.message}`);
    }
  }
  const voltage = read(byId('voltage'), '電源電圧', readVoltage);
  const resistances = rows.map(({ input, select }, i) => read(input, `R${i + 1}`, text => readResistance(text, select.value)));
  let result;
  if (!errors.length) {
    try { result = calculate(voltage, resistances); }
    catch (error) { errors.push(error.message); }
  }
  render(result);
  const status = byId('status');
  status.classList.toggle('error', errors.length > 0);
  status.textContent = errors.length ? errors.join('　') : `${rows.length}個の抵抗を両方の回路に反映しました。`;
}

function appendRow(value) {
  const n = rows.length + 1;
  const element = document.createElement('div');
  element.innerHTML = `<label for='resistance-${n}'>R${n} の抵抗値</label><div class='input-pair'><input id='resistance-${n}' type='text' inputmode='decimal' autocomplete='off' spellcheck='false' aria-describedby='unit-${n}'><select id='unit-${n}' aria-label='R${n} の抵抗値の単位'><option value='ohm'>Ω</option><option value='kohm'>kΩ</option></select></div>`;
  byId('resistor-rows').append(element);
  const input = byId(`resistance-${n}`);
  const select = byId(`unit-${n}`);
  input.value = value;
  let previous = select.value;
  input.addEventListener('input', refresh);
  select.addEventListener('change', () => {
    if (input.value.trim()) {
      try { input.value = convertResistance(input.value, previous, select.value); }
      catch { select.value = previous; }
    }
    previous = select.value;
    refresh();
  });
  rows.push({ element, input, select });
}

function reset() {
  byId('voltage').value = '6';
  byId('resistor-rows').replaceChildren();
  rows.length = 0;
  appendRow('100');
  appendRow('300');
  rebuildPanels();
  refresh();
}
byId('voltage').addEventListener('input', refresh);
byId('add-row').addEventListener('click', () => {
  if (rows.length >= 4) return;
  appendRow('100');
  rebuildPanels();
  refresh();
  rows.at(-1).input.focus();
});
byId('remove-row').addEventListener('click', () => {
  if (rows.length <= 2) return;
  rows.pop().element.remove();
  rebuildPanels();
  refresh();
  rows.at(-1).input.focus();
});
byId('reset').addEventListener('click', reset);
reset();
