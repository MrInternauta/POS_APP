const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseArgs, selectSteps, loadConfig } = require('../pipeline');

const PROMO = path.join(__dirname, '..', '..');
const CONFIG = path.join(PROMO, 'pipeline.json');
const steps = () => loadConfig(CONFIG).steps;
const opts = (over = {}) => ({ only: null, from: null, privacy: null, skipVideo: false, skipUpload: false, ...over });

test('--skip-video selects only the upload step', () => {
  const out = selectSteps(steps(), opts({ skipVideo: true }));
  assert.deepEqual(
    out.map(s => s.id),
    ['upload']
  );
});

test('--skip-upload drops the upload step', () => {
  const out = selectSteps(steps(), opts({ skipUpload: true }));
  assert.ok(!out.some(s => s.stage === 'upload'));
  assert.ok(out.length > 0);
});

test('--only keeps the pipeline order', () => {
  const out = selectSteps(steps(), opts({ only: ['render', 'shoot'] }));
  assert.deepEqual(
    out.map(s => s.id),
    ['shoot', 'render']
  );
});

test('an unknown id in --only throws', () => {
  assert.throws(() => selectSteps(steps(), opts({ only: ['nope'] })), /paso desconocido: nope/);
});

test('--only combined with --skip-* throws', () => {
  assert.throws(() => parseArgs(['--only', 'seed', '--skip-video']), /--only no combina/);
});

test('--from starts at that step', () => {
  const out = selectSteps(steps(), opts({ from: 'record' }));
  assert.deepEqual(
    out.map(s => s.id),
    ['record', 'render', 'copy', 'upload']
  );
});

test('--from with an unknown id throws', () => {
  assert.throws(() => selectSteps(steps(), opts({ from: 'nada' })), /paso desconocido: nada/);
});

test('--privacy is passed through into the upload step argv', () => {
  const out = selectSteps(steps(), opts({ privacy: 'private', skipVideo: true }));
  const upload = out.find(s => s.id === 'upload');
  assert.deepEqual(upload.run.slice(-2), ['--privacy', 'private']);
});

test('a filter combination that leaves no steps throws', () => {
  assert.throws(() => selectSteps(steps(), opts({ only: ['seed'], from: 'upload' })), /no dejaron ningún paso/);
});

test('the real pipeline.json parses and its steps are well formed', () => {
  const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  const ids = new Set();
  for (const s of cfg.steps) {
    assert.ok(
      s.id && s.stage && s.cwd && Array.isArray(s.run) && s.run.length,
      `paso incompleto: ${JSON.stringify(s)}`
    );
    assert.ok(fs.existsSync(path.join(PROMO, s.cwd)), `no existe el cwd de ${s.id}`);
    assert.ok(!ids.has(s.id), `id repetido: ${s.id}`);
    ids.add(s.id);
  }
  assert.ok(cfg.youtube?.file && cfg.youtube?.title);
});
