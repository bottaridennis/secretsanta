// Prepara il sito per GitHub Pages: copia site/ in dist/ e inserisce la
// configurazione di Supabase letta dalle variabili d'ambiente (i secret).
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_KEY=sb_publishable_... node scripts/build.mjs
//
// SITE_URL (facoltativo, es. https://utente.github.io/secretsanta/) serve per
// l'anteprima dei link su WhatsApp e social, che vogliono un indirizzo completo.
// Con --allow-missing la build riesce anche senza secret (controlli sulle PR).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const allowMissing = process.argv.includes('--allow-missing');
const src = path.resolve('site');
const out = path.resolve('dist');

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}
function decodeJwtPayload(token) {
  const part = token.split('.')[1];
  if (!part) return '';
  try { return Buffer.from(part, 'base64url').toString('utf8').replace(/\s/g, ''); } catch { return ''; }
}

const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const key = (process.env.SUPABASE_KEY || '').trim();
let siteUrl = (process.env.SITE_URL || '').trim();
if (siteUrl && !siteUrl.endsWith('/')) siteUrl += '/';

if (!url || !key) {
  const msg = 'Secret SUPABASE_URL e/o SUPABASE_KEY mancanti. Aggiungili all\'ambiente github-pages o ai repository secret.';
  if (!allowMissing) fail(msg);
  console.warn(`⚠ ${msg} Build senza configurazione.`);
} else {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) fail('SUPABASE_URL non valido: deve essere tipo https://xxxx.supabase.co');
  if (/^sb_secret_/.test(key) || /"role":"service_role"/.test(decodeJwtPayload(key))) {
    fail('SUPABASE_KEY è una chiave segreta (service_role / sb_secret): usa la chiave pubblica "publishable" o "anon".');
  }
}
if (siteUrl && !/^https:\/\/\S+\/$/.test(siteUrl)) fail(`SITE_URL non valido: ${siteUrl}`);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });

const read = (f) => fs.readFileSync(path.join(out, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(out, f), s);
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex').slice(0, 10);

// 1. Configurazione Supabase
let config = read('config.js');
if (!config.includes('__SUPABASE_URL__') || !config.includes('__SUPABASE_KEY__')) {
  fail('Segnaposto __SUPABASE_URL__ / __SUPABASE_KEY__ non trovati in site/config.js.');
}
if (url && key) {
  config = config.replaceAll('__SUPABASE_URL__', url).replaceAll('__SUPABASE_KEY__', key);
  write('config.js', config);
  console.log('✓ Configurazione Supabase inserita');
}

// 2. Versioni nei nomi dei file, così dopo un deploy nessuno resta con la versione vecchia in cache
let app = read('app.js').replace("from './config.js'", `from './config.js?v=${hash('config.js')}'`);
write('app.js', app);
let index = read('index.html')
  .replace('href="styles.css"', `href="styles.css?v=${hash('styles.css')}"`)
  .replace('src="app.js"', `src="app.js?v=${hash('app.js')}"`)
  .replaceAll('__SITE_URL__', siteUrl);
write('index.html', index);
console.log(`✓ Asset versionati${siteUrl ? `, anteprima link su ${siteUrl}` : ''}`);

// 3. File che devono esserci
for (const f of ['index.html', 'app.js', 'config.js', 'styles.css', 'icon.svg', 'og.png', 'apple-touch-icon.png', 'icon-512.png', 'manifest.webmanifest']) {
  if (!fs.existsSync(path.join(out, f))) fail(`File mancante: ${f}`);
}

// 4. GitHub Pages: niente Jekyll
write('.nojekyll', '');
console.log(`✓ Sito pronto in ${path.relative(process.cwd(), out)}/`);
