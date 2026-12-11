// The Neura sources the extension writes (src/runtime/templates.ts) are kept as fixtures. The first test fails when a
// template changes without its fixture; the second checks every fixture with a compiler when NEURA_COMPILER names one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const fixtures = path.join(root, 'tests', 'fixtures', 'generated');
const templates = { exports: {} };
new Function('module', 'exports', esbuild.transformSync(fs.readFileSync(path.join(root, 'src/runtime/templates.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code)(templates, templates.exports);
const t = templates.exports;
const expected = {
  'application.nra': t.application, 'library.nra': t.library, 'example-tests.nra': t.tests,
  'multi/main.nra': t.multiApplication, 'multi/arithmetic.nra': t.library,
};

test('generated project sources match the fixtures that the compiler check covers', () => {
  for (const [name, text] of Object.entries(expected)) assert.equal(fs.readFileSync(path.join(fixtures, name), 'utf8'), text, name);
});
test('generated sources use no retired 0.3.1 spelling', () => {
  for (const text of Object.values(expected)) assert.doesNotMatch(text, /import:|let\.(?:override|extensions?)|match\.is|new with|=> set|\bnot\b|\.\. /);
});
test('the compiler named by NEURA_COMPILER accepts every generated source', { skip: !process.env.NEURA_COMPILER && 'set NEURA_COMPILER to a neura 0.3.1 executable' }, () => {
  const neura = process.env.NEURA_COMPILER;
  const run = (...args) => { const r = spawnSync(neura, args, { encoding: 'utf8', cwd: os.tmpdir() }); assert.equal(r.status, 0, `neura ${args.join(' ')}\n${r.stdout}${r.stderr}`); return r.stdout; };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'neura-generated-'));
  try {
    for (const name of Object.keys(expected)) run('check', path.join(fixtures, name));
    const app = path.join(work, 'app.nvr'); run('build', path.join(fixtures, 'application.nra'), '-o', app);
    assert.match(run('run', app), /Hello, Neura!/);
    const multi = path.join(work, 'multi.nvr'); run('build', path.join(fixtures, 'multi', 'main.nra'), '-o', multi);
    assert.match(run('run', multi), /2 \+ 3 = 5/);
    assert.match(run('test', path.join(fixtures, 'example-tests.nra')), /1 passed, 0 failed/);
  } finally { fs.rmSync(work, { recursive: true }); }
});
