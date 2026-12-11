const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/lib/onlyoffice-loader.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});

function browser() {
  const scripts = new Set();
  const window = { setTimeout, clearTimeout };
  const document = {
    baseURI: 'https://app.example/dashboard',
    querySelector: () => scripts.values().next().value,
    head: { appendChild: (script) => scripts.add(script) },
    createElement() {
      const script = new EventTarget();
      script.dataset = {};
      script.remove = () => scripts.delete(script);
      return script;
    },
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, window, document, URL, CSS: { escape: value => value } });
  return { load: exports.loadOnlyOfficeApi, scripts, window };
}

test('network error removes the broken script so the next attempt can load', async () => {
  const { load, scripts, window } = browser();
  const first = load('/onlyoffice', 100);
  const broken = [...scripts][0];
  broken.dispatchEvent(new Event('error'));
  await assert.rejects(first);
  assert.equal(scripts.size, 0);

  const second = load('/onlyoffice', 100);
  const retry = [...scripts][0];
  assert.notEqual(retry, broken);
  window.DocsAPI = { DocEditor() {} };
  retry.dispatchEvent(new Event('load'));
  await second;
});

test('timed-out attempts reject every waiter and leave a fresh retry available', async () => {
  const { load, scripts, window } = browser();
  const first = load('/onlyoffice', 5);
  const second = load('/onlyoffice', 5);
  assert.equal(scripts.size, 1);
  const results = await Promise.allSettled([first, second]);
  assert.deepEqual(results.map(result => result.status), ['rejected', 'rejected']);
  assert.equal(scripts.size, 0);

  const retry = load('/onlyoffice', 100);
  window.DocsAPI = { DocEditor() {} };
  [...scripts][0].dispatchEvent(new Event('load'));
  await retry;
  await load('/onlyoffice', 100);
  assert.equal(scripts.size, 1);
});

test('a script load without DocsAPI rejects instead of opening an empty viewer', async () => {
  const { load, scripts } = browser();
  const attempt = load('/onlyoffice', 100);
  [...scripts][0].dispatchEvent(new Event('load'));
  await assert.rejects(attempt);
  assert.equal(scripts.size, 0);
});
