// Sube el video promocional a YouTube con los metadatos de promo/pipeline.json.
//
//   node youtube-upload.js [--config path] [--file mp4] [--title t]
//                          [--privacy <public|unlisted|private>] [--dry-run]
const fs = require('fs');
const path = require('path');
const yt = require('./lib/youtube');

const PROMO_DIR = path.join(__dirname, '..');
const DEFAULT_CONFIG = path.join(PROMO_DIR, 'pipeline.json');

function usage() {
  return `uso: node youtube-upload.js [opciones]

  --config <ruta>      Otro pipeline.json (por defecto promo/pipeline.json)
  --file <mp4>         Otro video (por defecto youtube.file del config)
  --title <texto>      Otro título
  --privacy <nivel>    ${yt.PRIVACIES.join('|')}
  --dry-run            Imprime los metadatos resueltos y el tamaño; no llama a la red
  --help               Esta ayuda

El client secret y el token viven en ~/.config/minipos-promo/ (o YT_CLIENT_SECRETS).`;
}

function parseArgs(argv) {
  const o = { config: DEFAULT_CONFIG };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} necesita un valor`);
      return argv[++i];
    };
    if (a === '--config') o.config = take();
    else if (a === '--file') o.file = take();
    else if (a === '--title') o.title = take();
    else if (a === '--privacy') o.privacyStatus = take();
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--help') o.help = true;
    else throw new Error(`opción desconocida: ${a}`);
  }
  if (o.privacyStatus && !yt.PRIVACIES.includes(o.privacyStatus)) {
    throw new Error(`privacy inválida: ${o.privacyStatus}`);
  }
  return o;
}

async function main() {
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

  const cfg = JSON.parse(fs.readFileSync(opts.config, 'utf8'));
  const file = path.resolve(PROMO_DIR, opts.file ?? cfg.youtube.file);
  const meta = yt.buildMetadata(cfg.youtube, { title: opts.title, privacyStatus: opts.privacyStatus });
  try {
    yt.validate(meta, file);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }

  if (opts.dryRun) {
    console.log('archivo:', file, `(${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
    console.log(JSON.stringify(meta, null, 2));
    return;
  }

  let secrets, token;
  try {
    secrets = yt.loadSecrets();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  token = await yt.getAccessToken(secrets);
  const video = await yt.uploadVideo(meta, file, token);

  const url = `https://youtu.be/${video.id}`;
  console.log(url);
  console.log('privacyStatus:', video.status?.privacyStatus);
  if (video.status?.privacyStatus !== meta.status.privacyStatus) {
    console.warn(
      `AVISO: quedó como "${video.status?.privacyStatus}", no "${meta.status.privacyStatus}".\n` +
        `Un proyecto de API sin verificar sube los videos bloqueados a private; ` +
        `cámbialo a mano en YouTube Studio.`
    );
  }
  fs.writeFileSync(
    path.join(PROMO_DIR, 'playstore', 'youtube.json'),
    JSON.stringify(
      {
        id: video.id,
        url,
        privacyStatus: video.status?.privacyStatus,
        uploadedAt: new Date().toISOString(),
        file: path.relative(PROMO_DIR, file),
      },
      null,
      2
    ) + '\n'
  );
}

if (require.main === module)
  main().catch(e => {
    console.error('FAILED', e.message);
    process.exit(1);
  });

module.exports = { parseArgs };
