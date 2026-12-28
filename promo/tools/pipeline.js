// Runs the promo pipeline described in promo/pipeline.json, step by step.
//
//   node pipeline.js [--config path] [--skip-video | --skip-upload]
//                    [--only a,b | --from id] [--dry-run] [--privacy <level>]
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PROMO_DIR = path.join(__dirname, '..');
const DEFAULT_CONFIG = path.join(PROMO_DIR, 'pipeline.json');
const PRIVACIES = ['public', 'unlisted', 'private'];

function usage() {
  return `uso: node pipeline.js [opciones]

  --config <ruta>      Otro pipeline.json (por defecto promo/pipeline.json)
  --skip-video         Salta los pasos de stage "video" (sólo sube)
  --skip-upload        Salta los pasos de stage "upload"
  --only <id,id>       Corre sólo esos pasos
  --from <id>          Empieza en ese paso
  --dry-run            Imprime los pasos sin correrlos
  --privacy <nivel>    ${PRIVACIES.join('|')} — se pasa al paso de subida
  --help               Esta ayuda`;
}

function parseArgs(argv) {
  const opts = {
    only: null,
    from: null,
    privacy: null,
    config: DEFAULT_CONFIG,
    dryRun: false,
    skipVideo: false,
    skipUpload: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} necesita un valor`);
      return argv[++i];
    };
    if (a === '--config') opts.config = take();
    else if (a === '--only') opts.only = take().split(',').filter(Boolean);
    else if (a === '--from') opts.from = take();
    else if (a === '--privacy') {
      opts.privacy = take();
      if (!PRIVACIES.includes(opts.privacy)) throw new Error(`privacy inválida: ${opts.privacy}`);
    } else if (a === '--skip-video') opts.skipVideo = true;
    else if (a === '--skip-upload') opts.skipUpload = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help') opts.help = true;
    else throw new Error(`opción desconocida: ${a}`);
  }
  if (opts.only && (opts.skipVideo || opts.skipUpload)) {
    throw new Error('--only no combina con --skip-video/--skip-upload');
  }
  if (opts.only && opts.from) {
    throw new Error('--only no combina con --from');
  }
  return opts;
}

// Returns the steps to run, in order; --privacy is injected into the upload step's argv.
function selectSteps(steps, opts) {
  const ids = new Set(steps.map(s => s.id));
  if (ids.size !== steps.length) throw new Error('pipeline.json tiene ids repetidos');
  let out = steps;
  if (opts.only) {
    for (const id of opts.only) if (!ids.has(id)) throw new Error(`paso desconocido: ${id}`);
    const wanted = new Set(opts.only);
    out = out.filter(s => wanted.has(s.id));
  } else {
    if (opts.skipVideo) out = out.filter(s => s.stage !== 'video');
    if (opts.skipUpload) out = out.filter(s => s.stage !== 'upload');
  }
  if (opts.from) {
    const at = steps.findIndex(s => s.id === opts.from);
    if (at === -1) throw new Error(`paso desconocido: ${opts.from}`);
    out = out.filter(s => steps.indexOf(s) >= at);
  }
  if (!out.length) throw new Error('los filtros no dejaron ningún paso');
  if (opts.privacy) {
    out = out.map(s => (s.stage === 'upload' ? { ...s, run: [...s.run, '--privacy', opts.privacy] } : s));
  }
  return out;
}

function loadConfig(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message, '\n');
    console.error(usage());
    process.exit(1);
  }
  if (opts.help) {
    console.log(usage());
    return;
  }
  let steps;
  try {
    steps = selectSteps(loadConfig(opts.config).steps, opts);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  for (const step of steps) {
    const cwd = path.join(PROMO_DIR, step.cwd);
    console.log(`[${step.id}] ${step.description ?? ''}\n  $ ${step.run.join(' ')}  (en ${cwd})`);
    if (opts.dryRun) continue;
    const r = spawnSync(step.run[0], step.run.slice(1), {
      cwd,
      env: { ...process.env, ...step.env },
      stdio: 'inherit',
    });
    if (r.status !== 0) {
      console.error(`falló el paso "${step.id}" (salida ${r.status ?? r.error})`);
      process.exit(1);
    }
  }
}

if (require.main === module) main();

module.exports = { parseArgs, selectSteps, loadConfig };
