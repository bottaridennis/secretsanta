// Prepara il sito per GitHub Pages: copia site/ in dist/ e inserisce la
// configurazione di Supabase letta dalle variabili d'ambiente (i secret del repository).
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_KEY=sb_publishable_... node scripts/build.mjs
//
// Con --allow-missing la build va a buon fine anche senza secret (serve per i
// controlli sulle pull request): il sito mostrerà un avviso di configurazione.
import fs from 'node:fs';
import path from 'node:path';

const allowMissing = process.argv.includes('--allow-missing');
const src = path.resolve('site');
const out = path.resolve('dist');

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const key = (process.env.SUPABASE_KEY || '').trim();

if (!url || !key) {
  const msg = 'Secret SUPABASE_URL e/o SUPABASE_KEY mancanti. Aggiungili in Settings → Secrets and variables → Actions.';
  if (!allowMissing) fail(msg);
  console.warn(`⚠ ${msg} Build senza configurazione.`);
} else {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) fail(`SUPABASE_URL non valido: deve essere tipo https://xxxx.supabase.co`);
  if (/service_role|^sb_secret_/.test(key) || /"role":"service_role"/.test(decodeJwtPayload(key))) {
    fail('SUPABASE_KEY è una chiave segreta (service_role / sb_secret): usa la chiave pubblica "publishable" o "anon".');
  }
}

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });

const indexPath = path.join(out, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
if (!html.includes('__SUPABASE_URL__') || !html.includes('__SUPABASE_KEY__')) {
  fail('Segnaposto __SUPABASE_URL__ / __SUPABASE_KEY__ non trovati in site/index.html.');
}
if (url && key) {
  html = html.replaceAll('__SUPABASE_URL__', url).replaceAll('__SUPABASE_KEY__', key);
  console.log('✓ Configurazione Supabase inserita');
}
fs.writeFileSync(indexPath, html);

// GitHub Pages: niente Jekyll
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`✓ Sito pronto in ${path.relative(process.cwd(), out)}/`);

function decodeJwtPayload(token) {
  const part = token.split('.')[1];
  if (!part) return '';
  try { return Buffer.from(part, 'base64url').toString('utf8').replace(/\s/g, ''); } catch { return ''; }
}
