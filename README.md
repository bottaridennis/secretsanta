# Babbo Natale Segreto

Sito per organizzare il Babbo Natale Segreto con amici, famiglia o colleghi. È una sola pagina
HTML senza dipendenze (`site/index.html`) e salva i dati su Supabase.

- L'organizzatore crea il gruppo (nome, budget, data, messaggio) e riceve un **link organizzatore**.
- Condivide il **link di invito**: ognuno si iscrive con nome, email facoltativa e lista dei
  desideri, e riceve un **link personale**.
- L'organizzatore fa l'**estrazione** (minimo 3 persone, nessuno pesca se stesso). Ognuno vede solo
  a chi fa il regalo e la sua lista; nemmeno l'organizzatore vede gli abbinamenti.

## Pubblicazione su GitHub Pages

1. Aggiungi due secret, come *environment secret* dell'ambiente `github-pages`
   (**Settings → Environments → github-pages**) oppure come *repository secret*
   (**Settings → Secrets and variables → Actions**): il job di pubblicazione li vede in entrambi i casi.
   - `SUPABASE_URL`: l'indirizzo del progetto, tipo `https://xxxx.supabase.co`
   - `SUPABASE_KEY`: la chiave pubblica *publishable* (`sb_publishable_…`) o *anon*.
     Mai la chiave `service_role` / `sb_secret_…`: la build la rifiuta.
2. Ogni push su `main` esegue `.github/workflows/deploy.yml`, che inserisce i secret nella pagina
   e pubblica il risultato sul ramo `gh-pages`.
3. Dopo la prima esecuzione: **Settings → Pages → Source: Deploy from a branch**, ramo `gh-pages`,
   cartella `/ (root)`.

Il sito sarà su `https://<utente>.github.io/secretsanta/`.

La chiave *publishable* finisce comunque nella pagina pubblicata ed è pensata per esserlo: la
sicurezza sta nel database. Tenerla nei secret serve a non scriverla nel codice e a poterla
cambiare senza modificare i file.

## Prova in locale

```sh
SUPABASE_URL=https://xxxx.supabase.co SUPABASE_KEY=sb_publishable_... node scripts/build.mjs
python3 -m http.server -d dist 8000
```

## Database

Lo schema è in `supabase/migrations/`. Le tabelle `groups` e `participants` hanno RLS attiva e
nessun permesso per il browser: il sito usa solo le funzioni `ss_*`, che controllano i token
segreti contenuti nei link (organizzatore, personale, codice invito).
