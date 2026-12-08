# Babbo Natale Segreto

Sito per organizzare il Babbo Natale Segreto con amici, famiglia o colleghi: niente account,
niente app da installare, solo link. Frontend statico senza dipendenze (`site/`), dati su Supabase.

## Come funziona

- **Organizzatore**: crea il gruppo con due nomi (gruppo e il proprio), budget e data facoltativi.
  Condivide il link di invito, segue chi si iscrive, fa l'estrazione e vede chi ha già scoperto
  il proprio abbinamento (non *chi* ha pescato). Può modificare il gruppo, rimuovere persone,
  annullare l'estrazione o **eliminare il gruppo** con tutti i dati.
- **Partecipante**: si iscrive dal link con nome e lista dei desideri (facoltativa). Dopo
  l'estrazione scarta il pacco e scopre a chi fare il regalo e la sua lista. La propria lista si
  salva da sola; prima dell'estrazione può ritirarsi.
- Ogni dispositivo ricorda i propri gruppi: riaprendo il sito, la home li mostra.

## Struttura

| Percorso | Contenuto |
| :--- | :--- |
| `site/index.html` | Pagina, meta tag per anteprime WhatsApp/social |
| `site/app.js` | App: router con `#`, viste, chiamate a Supabase |
| `site/styles.css` | Stile (mobile first, contrasti AA, rispetta "riduci movimento") |
| `site/config.js` | Segnaposto per URL e chiave Supabase, riempiti dalla build |
| `scripts/build.mjs` | Copia `site/` in `dist/`, inserisce i secret, versiona CSS/JS |
| `supabase/migrations/` | Schema e funzioni del database |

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
npm run check
SUPABASE_URL=https://xxxx.supabase.co SUPABASE_KEY=sb_publishable_... node scripts/build.mjs
python3 -m http.server -d dist 8000
```

## Database

Lo schema è in `supabase/migrations/`. Le tabelle `groups` e `participants` hanno RLS attiva e
nessun permesso per il browser: il sito usa solo le funzioni `ss_*`, che controllano i token
segreti contenuti nei link (organizzatore, personale, codice invito).
