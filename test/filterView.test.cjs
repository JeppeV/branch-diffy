const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

test('inline inputs send live edits, show current validation, and support clearing and command focus', () => {
  const sent = [];
  const elements = new Map();
  let receive;
  for (const id of ['include', 'exclude', 'include-error', 'exclude-error']) {
    elements.set(id, {
      id, value: '', attributes: {}, listeners: {},
      addEventListener(event, listener) { this.listeners[event] = listener; },
      setAttribute(name, value) { this.attributes[name] = value; },
      focus() { this.focused = true; },
      select() { this.selected = true; },
    });
  }
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../media/fileFilters.js'), 'utf8'), {
    acquireVsCodeApi: () => ({ postMessage: (message) => sent.push(JSON.parse(JSON.stringify(message))) }),
    document: { getElementById: (id) => elements.get(id) },
    window: { addEventListener: (_event, listener) => { receive = (data) => listener({ data }); } },
  });
  assert.deepEqual(sent, [{ type: 'ready' }]);
  receive({ type: 'state', include: '*.ts', exclude: '*.md', focus: 'exclude' });
  const include = elements.get('include');
  const exclude = elements.get('exclude');
  assert.equal(include.value, '*.ts');
  assert.equal(exclude.value, '*.md');
  assert.equal(exclude.focused, true);
  assert.equal(exclude.selected, true);
  include.value = '*.{ts';
  include.listeners.input();
  assert.deepEqual(sent.at(-1), { type: 'change', filter: 'include', value: '*.{ts' });
  receive({ type: 'validation', filter: 'include', value: '*.{ts', error: 'Unmatched brace' });
  assert.equal(include.attributes['aria-invalid'], 'true');
  assert.equal(elements.get('include-error').textContent, 'Unmatched brace');
  assert.equal(elements.get('include-error').hidden, false);
  include.value = '*.ts';
  include.listeners.input();
  receive({ type: 'validation', filter: 'include', value: '*.ts' });
  assert.equal(include.attributes['aria-invalid'], 'false');
  assert.equal(elements.get('include-error').hidden, true);
  receive({ type: 'validation', filter: 'include', value: '*.{ts', error: 'Stale error' });
  assert.equal(include.attributes['aria-invalid'], 'false');
  receive({ type: 'focus', filter: 'include' });
  assert.equal(include.focused, true);
  assert.equal(include.selected, true);
  receive({ type: 'state', include: '', exclude: '' });
  assert.equal(include.value, '');
  assert.equal(exclude.value, '');
  assert.equal(sent.length, 3, 'Host updates do not send edits back to the extension');
});
