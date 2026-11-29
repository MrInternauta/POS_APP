# Notas para agentes — POS_APP (Mini POS)

## Pendiente
- **YouTube upload automático (pendiente del dueño).** `promo/tools/youtube-upload.js` funciona, pero falta el OAuth
  client: en Google Cloud Console habilitar *YouTube Data API v3*, configurar la pantalla de consentimiento (External,
  el dueño como *test user*) y crear un OAuth client **Desktop app**. Guardar el JSON en
  `~/.config/minipos-promo/client_secret.json` (chmod 600). Una API key **no** sirve: subir requiere OAuth.
  La primera corrida abre el navegador una vez; luego `node promo/tools/pipeline.js --skip-video` sólo sube.
  El video del 2026-11-27 lo subió el dueño a mano.

## Comandos
- App: `npx ng serve --port 8100`; `npm run lint`; `npm test` (Karma).
- Promo (ver `promo/README.md`): `cd promo/tools && npm test`; `cd promo/video && npm test`.
- Flujo completo del video: `node promo/tools/pipeline.js [--skip-video|--skip-upload|--only a,b|--from id|--dry-run]`
  (definido en `promo/pipeline.json`).
- Backend local: `POS-Nest` en `localhost:3000/api` (prefijo `/api`), Postgres local `postgres_dev` en el puerto 5430.
  `promo/tools/seed.js` sólo corre contra una base local y borra/rehace la tienda de demo.

## Coordinación
- Varios agentes trabajan en este checkout; leer `promo/COORDINATION.md` antes de tocar `promo/`.
