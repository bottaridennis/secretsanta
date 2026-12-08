import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=fcc9d208a1';

const app = document.getElementById('app');
const CONFIGURED = !SUPABASE_URL.startsWith('__') && !SUPABASE_KEY.startsWith('__');

/* =========================================================================
   HTML templating: interpolated values are escaped unless wrapped in raw()
   ========================================================================= */
class Raw { constructor(value) { this.value = value; } toString() { return this.value; } }
const raw = (value) => new Raw(value);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
function toHtml(value) {
  if (value == null || value === false) return '';
  if (value instanceof Raw) return value.value;
  if (Array.isArray(value)) return value.map(toHtml).join('');
  return escapeHtml(value);
}
function html(strings, ...values) {
  return raw(strings.reduce((out, s, i) => out + s + (i < values.length ? toHtml(values[i]) : ''), ''));
}
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* =========================================================================
   API (Supabase RPC)
   ========================================================================= */
class ApiError extends Error {}

async function rpc(fn, args = {}) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
      body: JSON.stringify(args),
    });
  } catch {
    throw new ApiError('Connessione non riuscita. Controlla internet e riprova.');
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = data?.message || '';
    if (/uuid/i.test(msg)) throw new ApiError('Questo link non è valido.');
    if (data?.code === 'P0001' && msg) throw new ApiError(msg); // messaggi scritti da noi nel database
    throw new ApiError('Qualcosa è andato storto. Riprova tra poco.');
  }
  return data;
}

const api = {
  createGroup: ({ name, budget, date, message, organizer }) => rpc('ss_create_group', {
    p_name: name, p_budget: budget, p_event_date: date || null, p_message: message,
    p_organizer_name: organizer, p_organizer_email: null, p_organizer_wishlist: null,
  }),
  invite: (code) => rpc('ss_group_by_invite', { p_invite: code }),
  join: (code, name, wishlist) => rpc('ss_join', { p_invite: code, p_name: name, p_email: null, p_wishlist: wishlist }),
  me: (token) => rpc('ss_me', { p_token: token }),
  saveWishlist: (token, text) => rpc('ss_update_wishlist', { p_token: token, p_wishlist: text }),
  markSeen: (token) => rpc('ss_mark_seen', { p_token: token }),
  leave: (token) => rpc('ss_leave', { p_token: token }),
  admin: (token) => rpc('ss_admin', { p_admin: token }),
  update: (token, g) => rpc('ss_admin_update', { p_admin: token, p_name: g.name, p_budget: g.budget, p_event_date: g.date || null, p_message: g.message }),
  remove: (token, id) => rpc('ss_admin_remove', { p_admin: token, p_participant: id }),
  draw: (token) => rpc('ss_admin_draw', { p_admin: token }),
  reset: (token) => rpc('ss_admin_reset', { p_admin: token }),
  deleteGroup: (token) => rpc('ss_admin_delete', { p_admin: token }),
};

/* =========================================================================
   Local storage: the groups this device knows about
   ========================================================================= */
const store = {
  KEY: 'secret-santa:groups',
  list() {
    try { return JSON.parse(localStorage.getItem(this.KEY)) || []; } catch { return []; }
  },
  save(list) {
    try { localStorage.setItem(this.KEY, JSON.stringify(list.slice(0, 30))); } catch { /* private mode */ }
  },
  upsert(entry) {
    const others = this.list().filter((e) => !(e.kind === entry.kind && e.id === entry.id));
    const prev = this.list().find((e) => e.kind === entry.kind && e.id === entry.id) || {};
    this.save([{ ...prev, ...entry, at: Date.now() }, ...others]);
  },
  remove(predicate) { this.save(this.list().filter((e) => !predicate(e))); },
  findMember(code) { return this.list().find((e) => e.kind === 'me' && e.invite === code); },
};
const revealed = {
  key: (t) => `secret-santa:revealed:${t}`,
  get(t) { try { return localStorage.getItem(this.key(t)) === '1'; } catch { return false; } },
  set(t, v) { try { v ? localStorage.setItem(this.key(t), '1') : localStorage.removeItem(this.key(t)); } catch { /* ignore */ } },
};
const flash = {
  set(key) { sessionStorage.setItem(`ss:flash:${key}`, '1'); },
  take(key) { const v = sessionStorage.getItem(`ss:flash:${key}`); sessionStorage.removeItem(`ss:flash:${key}`); return !!v; },
};

/* =========================================================================
   Helpers
   ========================================================================= */
const siteRoot = () => location.href.split('#')[0];
const linkTo = (path) => `${siteRoot()}#${path}`;
const go = (path) => { location.hash = path; };
const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function formatDate(iso) {
  if (!iso) return '';
  return new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}
function countdown(iso) {
  if (!iso) return '';
  const days = Math.round((new Date(`${iso}T12:00:00`) - new Date(`${todayISO()}T12:00:00`)) / 86400000);
  if (days > 1) return `tra ${days} giorni`;
  if (days === 1) return 'domani';
  if (days === 0) return 'oggi!';
  return '';
}
function listNames(names, max = 3) {
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0] || '';
  const others = names.length - max;
  return `${names.slice(0, max).join(', ')} e ${others === 1 ? 'un altro' : `altri ${others}`}`;
}

const AVATAR_COLORS = ['#0f3d2e', '#175a43', '#c2183b', '#9f1230', '#b7791f', '#2f6f8f', '#6b4fa0', '#a8442a'];
function avatar(name, cls = '') {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return html`<span class="avatar ${cls}" style="--c:${AVATAR_COLORS[h % AVATAR_COLORS.length]}" aria-hidden="true">${initials}</span>`;
}

function groupPills(g, { withCountdown = true } = {}) {
  const when = countdown(g.event_date);
  return html`<div class="pills">
    ${g.budget ? html`<span class="pill pill--gold">💶 ${g.budget}</span>` : ''}
    ${g.event_date ? html`<span class="pill">📅 ${formatDate(g.event_date)}</span>` : ''}
    ${withCountdown && when ? html`<span class="pill pill--berry">⏳ ${when}</span>` : ''}
  </div>`;
}

const icons = {
  share: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>'),
  copy: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'),
  whatsapp: raw('<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.5-.3z"/></svg>'),
  x: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'),
  chevron: raw('<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>'),
};

function giftArt(cls = '') {
  return html`<svg class="${cls}" viewBox="0 0 120 120" aria-hidden="true">
    <g class="gift__box">
      <rect x="20" y="54" width="80" height="56" rx="6" fill="#c2183b"/>
      <rect x="20" y="54" width="80" height="10" fill="#9f1230" opacity=".5"/>
      <rect x="54" y="54" width="12" height="56" fill="#f2c14e"/>
    </g>
    <g class="gift__lid">
      <rect x="14" y="38" width="92" height="18" rx="5" fill="#e23656"/>
      <rect x="54" y="38" width="12" height="18" fill="#f2c14e"/>
      <path d="M60 38c-10-16-28-12-22-3 2 3 9 3 22 3zM60 38c10-16 28-12 22-3-2 3-9 3-22 3z" fill="none" stroke="#f2c14e" stroke-width="6" stroke-linejoin="round"/>
    </g>
  </svg>`;
}

function shareBlock({ url, text, title, primary = 'Condividi' }) {
  const message = `${text}\n${url}`;
  return html`<div class="stack" style="display:flex;flex-direction:column;gap:10px">
    <div class="btn-row">
      ${navigator.share ? html`<button type="button" class="btn btn--primary" data-share data-title="${title}" data-text="${text}" data-url="${url}">${icons.share}${primary}</button>` : ''}
      <a class="btn btn--whatsapp" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">${icons.whatsapp}WhatsApp</a>
    </div>
    <div class="copy-field">
      <input class="input" readonly value="${url}" aria-label="Link da condividere">
      <button type="button" class="btn btn--sm" data-copy="${url}">${icons.copy}Copia</button>
    </div>
  </div>`;
}

/* ---------- toast, dialog ---------- */
function toast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  $('.toasts').append(el);
  setTimeout(() => el.remove(), 2400);
}

function confirmDialog({ title, body, confirm = 'Conferma', danger = false }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.innerHTML = String(html`<form method="dialog">
      <h2>${title}</h2><p>${body}</p>
      <div class="btn-row">
        <button class="btn" value="cancel">Annulla</button>
        <button class="btn ${danger ? 'btn--primary' : 'btn--pine'}" value="ok" autofocus>${confirm}</button>
      </div></form>`);
    document.body.append(dlg);
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok'); dlg.remove(); });
    dlg.showModal();
  });
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Link copiato ✓'); }
  catch { window.prompt('Copia il link:', text); }
}

document.addEventListener('click', async (e) => {
  const copyBtn = e.target.closest('[data-copy]');
  if (copyBtn) return copyText(copyBtn.dataset.copy);
  const shareBtn = e.target.closest('[data-share]');
  if (shareBtn) {
    const { title, text, url } = shareBtn.dataset;
    try { await navigator.share({ title, text, url }); } catch (err) { if (err?.name !== 'AbortError') copyText(url); }
  }
});
document.addEventListener('focusin', (e) => { if (e.target.matches('.copy-field input')) e.target.select(); });

/* ---------- forms ---------- */
async function withBusy(button, task) {
  const label = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Un attimo…';
  try { return await task(); } finally { button.disabled = false; button.innerHTML = label; }
}
function showFormError(form, message) {
  let box = $('.alert--error', form);
  if (!box) {
    box = document.createElement('div');
    box.className = 'alert alert--error';
    box.setAttribute('role', 'alert');
    form.prepend(box);
  }
  box.textContent = message;
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function requireField(input, message) {
  const ok = input.value.trim().length > 0;
  input.setAttribute('aria-invalid', String(!ok));
  if (!ok) { input.focus(); throw new ApiError(message); }
  return input.value.trim();
}

/* =========================================================================
   Views
   ========================================================================= */
function render(view) { app.innerHTML = String(view); }

function errorView(title, message, { home = true } = {}) {
  render(html`<section class="card waiting">
    <div style="font-size:3rem" aria-hidden="true">🎄</div>
    <h1 style="font-size:1.6rem">${title}</h1>
    <p class="muted">${message}</p>
    ${home ? html`<a class="btn btn--pine" href="#/">Torna alla home</a>` : ''}
  </section>`);
}

/* ---------- Home ---------- */
function homeView() {
  document.title = 'Babbo Natale Segreto';
  const groups = store.list();
  render(html`
    <section class="card card--pine hero">
      <div class="snow" aria-hidden="true"></div>
      <p class="eyebrow">Natale ${new Date().getFullYear()}</p>
      <h1>Il Babbo Natale Segreto, <em>senza bigliettini</em>.</h1>
      <p class="lead">Crei il gruppo, mandi un link, ognuno scrive cosa desidera. L'estrazione la facciamo noi, e resta un segreto.</p>
      <div><a class="btn btn--gold btn--lg" href="#/nuovo">Crea un gruppo</a></div>
      ${giftArt('hero__art')}
    </section>

    ${groups.length ? html`<section class="card">
      <h2>I tuoi gruppi</h2>
      <nav aria-label="I tuoi gruppi">
        ${groups.map((e) => html`<a class="group-link" href="#/${e.kind === 'admin' ? 'admin' : 'io'}/${e.id}">
          ${avatar(e.group)}
          <span class="who"><span class="name">${e.group}</span>
            <span class="small muted">${e.kind === 'admin' ? 'Organizzatore' : `Partecipi come ${e.name}`}</span></span>
          ${icons.chevron}
        </a>`)}
      </nav>
    </section>` : ''}

    <section class="page-head" style="margin-top:8px"><h2>Come funziona</h2></section>
    <ol class="how">
      <li><span class="how__n">1</span><div><h3>Crea il gruppo</h3><p>Nome, budget e data dello scambio: ci vuole un minuto.</p></div></li>
      <li><span class="how__n">2</span><div><h3>Manda il link</h3><p>Su WhatsApp o dove vuoi. Ognuno si iscrive da solo e scrive la sua lista dei desideri.</p></div></li>
      <li><span class="how__n">3</span><div><h3>Fai l'estrazione</h3><p>Ognuno scopre solo a chi fa il regalo. Nessuno pesca se stesso, nemmeno tu vedi gli abbinamenti.</p></div></li>
    </ol>
  `);
}

/* ---------- Create ---------- */
const BUDGETS = ['10 €', '20 €', '30 €', '50 €'];

function budgetField(current = '') {
  const preset = !current || BUDGETS.includes(current);
  return html`<fieldset class="field">
    <legend>Budget per il regalo <span class="opt">facoltativo</span></legend>
    <div class="chips">
      ${BUDGETS.map((b) => html`<label class="chip-option"><input type="radio" name="budgetChoice" value="${b}" ${raw(current === b ? 'checked' : '')}><span>${b}</span></label>`)}
      <label class="chip-option"><input type="radio" name="budgetChoice" value="other" ${raw(!preset ? 'checked' : '')}><span>Altro</span></label>
    </div>
    <input class="input" name="budgetOther" maxlength="40" placeholder="Es. 15 € oppure «fatto a mano»" value="${preset ? '' : current}" ${raw(preset ? 'hidden' : '')}>
  </fieldset>`;
}
function bindBudget(form) {
  const other = form.elements.budgetOther;
  let last = $$('input[name=budgetChoice]', form).find((r) => r.checked)?.value;
  $$('input[name=budgetChoice]', form).forEach((radio) => {
    // clicking the selected chip again clears it
    radio.addEventListener('click', () => {
      if (radio.value === last) { radio.checked = false; last = undefined; } else { last = radio.value; }
      other.hidden = !(radio.checked && radio.value === 'other');
      if (!other.hidden) other.focus();
    });
  });
}
function readBudget(form) {
  const choice = form.elements.budgetChoice.value;
  return choice === 'other' ? form.elements.budgetOther.value.trim() : choice;
}

function createView() {
  document.title = 'Nuovo gruppo · Babbo Natale Segreto';
  render(html`
    <a class="back" href="#/">← Indietro</a>
    <header class="page-head">
      <h1>Nuovo gruppo</h1>
      <p class="lead">Ti servono solo due nomi. Il resto puoi aggiungerlo dopo.</p>
    </header>
    <form class="card form" id="create" novalidate>
      <div class="field">
        <label for="name">Come si chiama il gruppo?</label>
        <input class="input" id="name" name="name" maxlength="80" autocomplete="off" placeholder="Es. Famiglia Rossi, Ufficio, Calcetto" required>
      </div>
      <div class="field">
        <label for="organizer">Il tuo nome</label>
        <input class="input" id="organizer" name="organizer" maxlength="60" autocomplete="given-name" placeholder="Come ti chiamano gli altri" required>
        <p class="hint">Partecipi anche tu all'estrazione.</p>
      </div>
      ${budgetField()}
      <div class="field">
        <label for="date">Quando vi scambiate i regali? <span class="opt">facoltativo</span></label>
        <input class="input" id="date" name="date" type="date" min="${todayISO()}">
      </div>
      <div class="field">
        <label for="message">Un messaggio per il gruppo <span class="opt">facoltativo</span></label>
        <textarea class="input" id="message" name="message" maxlength="1000" placeholder="Es. Ci vediamo il 24 da nonna, regali già incartati!"></textarea>
      </div>
      <button class="btn btn--primary btn--lg btn--block" type="submit">Crea il gruppo</button>
    </form>
  `);
  const form = $('#create');
  bindBudget(form);
  $('#name').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const name = requireField(form.elements.name, 'Dai un nome al gruppo.');
      const organizer = requireField(form.elements.organizer, 'Scrivi il tuo nome.');
      const result = await withBusy(e.submitter || $('button[type=submit]', form), () => api.createGroup({
        name, organizer, budget: readBudget(form), date: form.elements.date.value, message: form.elements.message.value,
      }));
      store.upsert({ kind: 'me', id: result.token, group: name, name: organizer, invite: result.invite_code });
      store.upsert({ kind: 'admin', id: result.admin_token, group: name, invite: result.invite_code });
      flash.set(`welcome-admin:${result.admin_token}`);
      go(`/admin/${result.admin_token}`);
    } catch (err) { showFormError(form, err.message); }
  });
}

/* ---------- Join ---------- */
async function joinView(code) {
  code = code.toUpperCase();
  const g = await api.invite(code);
  if (!g) return errorView('Invito non trovato', 'Il link potrebbe essere sbagliato, oppure il gruppo è stato eliminato. Chiedi a chi ti ha invitato di rimandartelo.');
  document.title = `${g.name} · Babbo Natale Segreto`;
  const mine = store.findMember(code);
  const names = g.names || [];

  render(html`
    <section class="card card--pine">
      <div class="snow" aria-hidden="true"></div>
      <p class="eyebrow">Sei invitato! 🎁</p>
      <h1>${g.name}</h1>
      ${groupPills(g)}
      ${g.message ? html`<p class="note">${g.message}</p>` : ''}
      ${names.length ? html`<div style="display:flex;align-items:center;gap:12px">
        <div class="avatar-stack">${names.slice(0, 5).map((n) => avatar(n))}</div>
        <p class="small" style="opacity:.9">${listNames(names)} ${names.length === 1 ? 'partecipa' : 'partecipano'}</p>
      </div>` : ''}
    </section>

    ${mine ? html`<section class="card">
      <div class="alert alert--ok">Su questo dispositivo sei già iscritto come <strong>&nbsp;${mine.name}</strong>.</div>
      <a class="btn btn--pine btn--block" href="#/io/${mine.id}">Vai alla tua pagina</a>
    </section>` : g.drawn ? html`<section class="card">
      <div class="alert">L'estrazione è già stata fatta, quindi non ci si può più iscrivere. Se pensi di dover partecipare, scrivi all'organizzatore.</div>
    </section>` : html`
    <form class="card form" id="join" novalidate>
      <h2>Partecipa</h2>
      <div class="field">
        <label for="jname">Il tuo nome</label>
        <input class="input" id="jname" name="name" maxlength="60" autocomplete="given-name" placeholder="Come ti conoscono nel gruppo" required>
      </div>
      <div class="field">
        <label for="jwish">La tua lista dei desideri <span class="opt">facoltativa</span></label>
        <textarea class="input" id="jwish" name="wishlist" maxlength="2000" placeholder="Idee, taglie, colori, hobby… e magari cosa NON vuoi ricevere."></textarea>
        <p class="hint">La vedrà solo chi ti farà il regalo. Puoi cambiarla quando vuoi.</p>
      </div>
      <button class="btn btn--primary btn--lg btn--block" type="submit">Partecipa</button>
    </form>`}
  `);

  const form = $('#join');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const name = requireField(form.elements.name, 'Scrivi il tuo nome.');
      const result = await withBusy(e.submitter || $('button[type=submit]', form), () => api.join(code, name, form.elements.wishlist.value));
      store.upsert({ kind: 'me', id: result.token, group: g.name, name, invite: code });
      flash.set(`welcome:${result.token}`);
      go(`/io/${result.token}`);
    } catch (err) {
      const extra = /già un partecipante/.test(err.message) ? '. Se sei tu da un altro telefono, apri il sito da quello oppure usa un nome diverso.' : '';
      showFormError(form, err.message + extra);
    }
  });
}

/* ---------- Participant ---------- */
function confettiBurst(container) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#c2183b', '#f2c14e', '#175a43', '#e23656', '#ffffff'];
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.innerHTML = Array.from({ length: 40 }, () => {
    const s = [
      `--x:${Math.random() * 100}%`, `--dx:${(Math.random() - .5) * 160}px`, `--r:${Math.random() * 360}deg`,
      `--d:${1.6 + Math.random() * 1.4}s`, `--delay:${Math.random() * .3}s`, `--c:${colors[Math.floor(Math.random() * colors.length)]}`,
    ].join(';');
    return `<i style="${s}"></i>`;
  }).join('');
  container.append(layer);
  setTimeout(() => layer.remove(), 3500);
}

function revealCard(d, token) {
  const open = revealed.get(token);
  const r = d.recipient;
  return html`<section class="card card--accent reveal ${open ? 'is-open' : ''}" id="reveal" style="position:relative">
    ${open ? '' : html`
      <p class="eyebrow">L'estrazione è fatta</p>
      <button type="button" class="reveal__gift" id="unwrap" aria-label="Scarta il regalo e scopri a chi lo fai">${giftArt()}</button>
      <h2>Tocca il pacco per scoprire a chi fai il regalo</h2>
      <p class="muted small">Assicurati che nessuno stia guardando lo schermo 👀</p>`}
    <div class="reveal__result" ${raw(open ? '' : 'aria-hidden="true"')}>
      <p class="muted">Fai il regalo a</p>
      <p class="reveal__name">${r.name}</p>
      <div class="wish">
        <h3>La sua lista dei desideri</h3>
        ${r.wishlist ? html`<p class="note">${r.wishlist}</p>`
          : html`<p class="note muted">Non ha ancora scritto niente. Ripassa più avanti: se la aggiunge, la trovi qui.</p>`}
      </div>
      <button type="button" class="btn btn--ghost btn--sm" id="rewrap">Nascondi il nome</button>
    </div>
  </section>`;
}

async function meView(token) {
  const d = await api.me(token);
  if (!d) {
    store.remove((e) => e.kind === 'me' && e.id === token);
    return errorView('Pagina non trovata', 'Questo link non è più valido: forse il gruppo è stato eliminato o sei stato rimosso.');
  }
  const g = d.group;
  document.title = `${g.name} · Babbo Natale Segreto`;
  store.upsert({ kind: 'me', id: token, group: g.name, name: d.name, invite: g.invite_code });
  const welcome = flash.take(`welcome:${token}`);
  const myLink = linkTo(`/io/${token}`);
  const inviteLink = linkTo(`/invito/${g.invite_code}`);
  const people = g.participants || [];

  render(html`
    <header class="page-head">
      <p class="eyebrow">Ciao ${d.name} 👋</p>
      <h1>${g.name}</h1>
      ${groupPills(g)}
      ${g.message ? html`<p class="note">${g.message}</p>` : ''}
    </header>

    ${welcome ? html`<section class="card card--accent">
      <h2>Ci sei! 🎉</h2>
      <p>Questo telefono si ricorda di te: per tornare qui ti basta riaprire il sito. Se cambi dispositivo ti serve il tuo <strong>link personale</strong>: mandalo a te stesso, per sicurezza.</p>
      ${shareBlock({ url: myLink, title: 'Il mio link personale', text: `Il mio link personale per "${g.name}" (non condividerlo):`, primary: 'Mandalo a me' })}
    </section>` : ''}

    ${d.recipient ? revealCard(d, token) : html`<section class="card waiting">
      <svg class="waiting__art" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="40" r="16" fill="#fff" stroke="#ebe2d3" stroke-width="2"/><circle cx="32" cy="20" r="11" fill="#fff" stroke="#ebe2d3" stroke-width="2"/><path d="M32 21l8 2-8 2z" fill="#f28c28"/><circle cx="28" cy="18" r="1.6" fill="#1b2420"/><circle cx="36" cy="18" r="1.6" fill="#1b2420"/><path d="M21 12h22l-4-9H25z" fill="#c2183b"/><circle cx="32" cy="36" r="1.6" fill="#1b2420"/><circle cx="32" cy="43" r="1.6" fill="#1b2420"/></svg>
      <h2>In attesa dell'estrazione</h2>
      <p class="muted">Quando l'organizzatore farà l'estrazione, qui scoprirai a chi fare il regalo. Nel frattempo scrivi la tua lista dei desideri.</p>
    </section>`}

    <section class="card">
      <div class="card__head"><h2>La tua lista dei desideri</h2></div>
      <p class="hint" style="margin-top:-8px">La vede solo chi ti farà il regalo. Si salva da sola.</p>
      <label class="visually-hidden" for="wish">La tua lista dei desideri</label>
      <textarea class="input" id="wish" maxlength="2000" placeholder="Idee, taglie, colori, hobby… e magari cosa NON vuoi ricevere.">${d.wishlist || ''}</textarea>
      <p class="save-status" id="save-status" aria-live="polite"></p>
    </section>

    ${!g.drawn ? html`<section class="card">
      <h2>Invita altre persone</h2>
      <p class="muted small" style="margin-top:-6px">Chi riceve questo link può iscriversi al gruppo.</p>
      ${shareBlock({ url: inviteLink, title: g.name, text: `🎅 Partecipa al Babbo Natale Segreto "${g.name}"!` })}
    </section>` : ''}

    <section class="card">
      <div class="card__head"><h2>Chi partecipa</h2><span class="count">${people.length}</span></div>
      <ul class="people">${people.map((n) => html`<li>${avatar(n)}<span class="who"><span class="name">${n}${n === d.name ? ' (tu)' : ''}</span></span></li>`)}</ul>
    </section>

    <details class="card">
      <summary>Il tuo link personale</summary>
      <div class="stack">
        <p class="small muted">Serve per aprire questa pagina da un altro dispositivo. Non mandarlo agli altri: chi lo ha vede a chi fai il regalo.</p>
        <div class="copy-field"><input class="input" readonly value="${myLink}" aria-label="Il tuo link personale"><button type="button" class="btn btn--sm" data-copy="${myLink}">${icons.copy}Copia</button></div>
        ${!g.drawn ? html`<div class="danger-zone">
          <p class="small muted">Non puoi più partecipare? Puoi ritirarti finché l'estrazione non è stata fatta.</p>
          <button type="button" class="btn btn--danger btn--sm" id="leave">Esci dal gruppo</button>
        </div>` : ''}
      </div>
    </details>
  `);

  // reveal
  const card = $('#reveal');
  $('#unwrap')?.addEventListener('click', () => {
    card.classList.add('is-open');
    $('.reveal__result', card).removeAttribute('aria-hidden');
    revealed.set(token, true);
    confettiBurst(card);
    api.markSeen(token).catch(() => {});
    setTimeout(() => { $$(':scope > :not(.reveal__result):not(.confetti)', card).forEach((el) => el.remove()); }, 900);
  });
  $('#rewrap')?.addEventListener('click', () => { revealed.set(token, false); route(); });

  // wishlist autosave
  const wish = $('#wish');
  const status = $('#save-status');
  let timer; let saved = wish.value;
  const save = async () => {
    clearTimeout(timer);
    if (wish.value === saved) return;
    const value = wish.value;
    status.className = 'save-status'; status.textContent = 'Salvataggio…';
    try { await api.saveWishlist(token, value); saved = value; status.className = 'save-status is-ok'; status.textContent = 'Salvata ✓'; }
    catch (err) { status.className = 'save-status is-err'; status.textContent = err.message; }
  };
  wish.addEventListener('input', () => { status.textContent = ''; clearTimeout(timer); timer = setTimeout(save, 900); });
  wish.addEventListener('blur', save);

  $('#leave')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Uscire dal gruppo?', body: `Non parteciperai più all'estrazione di "${g.name}".`, confirm: 'Esci dal gruppo', danger: true });
    if (!ok) return;
    try {
      await api.leave(token);
      store.remove((e) => e.kind === 'me' && e.id === token);
      toast('Sei uscito dal gruppo');
      go('/');
    } catch (err) { toast(err.message); }
  });

  // se la pagina torna visibile prima dell'estrazione, ricarica: magari è stata appena fatta
  const onVisible = async () => {
    if (document.visibilityState !== 'visible' || g.drawn) return;
    try { const next = await api.me(token); if (!next || next.group.drawn) route(); } catch { /* offline */ }
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => { document.removeEventListener('visibilitychange', onVisible); save(); };
}

/* ---------- Organizer ---------- */
function stepper(g) {
  const n = g.participants.length;
  const allSeen = g.drawn && g.participants.every((p) => p.seen);
  const steps = [
    ['Invita almeno 3 persone', n >= 3 || g.drawn],
    ['Fai l\'estrazione', g.drawn],
    ['Tutti scoprono a chi regalare', allSeen],
  ];
  const current = g.drawn ? 2 : n >= 3 ? 1 : 0;
  return html`<ol class="stepper" aria-label="Avanzamento">
    ${steps.map(([label, done], i) => html`<li class="${done ? 'is-done' : i === current ? 'is-current' : ''}">${label}</li>`)}
  </ol>`;
}

function peopleList(g) {
  return html`<ul class="people">${g.participants.map((p) => html`<li>
    ${avatar(p.name)}
    <span class="who">
      <span class="name">${p.name}</span>
      <span class="status">${g.drawn
        ? (p.seen ? html`<span class="ok">✓ Ha scoperto il suo abbinamento</span>` : 'Non ha ancora aperto la sua pagina')
        : (p.has_wishlist ? html`<span class="ok">✓ Lista dei desideri scritta</span>` : 'Lista dei desideri da scrivere')}</span>
    </span>
    ${g.drawn ? '' : html`<button type="button" class="icon-btn" data-remove="${p.id}" data-name="${p.name}" aria-label="Rimuovi ${p.name}">${icons.x}</button>`}
  </li>`)}</ul>`;
}

function drawCard(g, token) {
  const n = g.participants.length;
  if (g.drawn) {
    const seen = g.participants.filter((p) => p.seen).length;
    const mine = store.list().find((e) => e.kind === 'me' && e.invite === g.invite_code);
    return html`<section class="card card--pine" id="draw">
      <div class="snow" aria-hidden="true"></div>
      <p class="eyebrow">Fatto!</p>
      <h2>L'estrazione è fatta 🎉</h2>
      <p style="opacity:.9">${seen} su ${n} hanno già scoperto a chi fare il regalo. Ricorda agli altri di riaprire il sito dal telefono con cui si sono iscritti.</p>
      <div class="btn-row">
        ${mine ? html`<a class="btn btn--gold" href="#/io/${mine.id}">Scopri a chi fai il regalo</a>` : ''}
        <a class="btn btn--whatsapp" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`🎅 L'estrazione di "${g.name}" è fatta! Riapri il sito dal telefono con cui ti sei iscritto per scoprire a chi fai il regalo:\n${siteRoot()}`)}">${icons.whatsapp}Avvisa il gruppo</a>
      </div>
    </section>`;
  }
  const missing = Math.max(0, 3 - n);
  return html`<section class="card" id="draw">
    <h2>Estrazione</h2>
    <p class="muted">Quando ci sono tutti, fai l'estrazione: ognuno riceve una persona diversa da sé e nessuno, nemmeno tu, vede gli altri abbinamenti. Dopo non ci si può più iscrivere.</p>
    ${missing ? html`<div class="alert">Servono almeno 3 persone: ${missing === 1 ? 'ne manca ancora una' : `ne mancano ancora ${missing}`}.</div>` : ''}
    <button type="button" class="btn btn--primary btn--lg btn--block" id="do-draw" ${raw(missing ? 'disabled' : '')}>🎲 Fai l'estrazione</button>
  </section>`;
}

async function adminView(token) {
  let g = await api.admin(token);
  if (!g) {
    store.remove((e) => e.kind === 'admin' && e.id === token);
    return errorView('Gruppo non trovato', 'Questo link organizzatore non è valido, oppure il gruppo è stato eliminato.');
  }
  document.title = `${g.name} · Organizzatore`;
  store.upsert({ kind: 'admin', id: token, group: g.name, invite: g.invite_code });
  const welcome = flash.take(`welcome-admin:${token}`);
  const inviteLink = linkTo(`/invito/${g.invite_code}`);
  const adminLink = linkTo(`/admin/${token}`);

  render(html`
    <header class="page-head">
      <p class="eyebrow">Pannello organizzatore</p>
      <h1>${g.name}</h1>
      ${groupPills(g)}
    </header>

    <section class="card" id="progress">${stepper(g)}</section>

    ${!g.drawn ? html`<section class="card ${welcome ? 'card--accent' : ''}">
      <h2>${welcome ? 'Gruppo creato! Ora invita gli altri' : 'Invita i partecipanti'}</h2>
      <p class="muted" style="margin-top:-6px">Manda questo link nel gruppo WhatsApp o a chi vuoi: ognuno si iscrive da solo.</p>
      ${shareBlock({ url: inviteLink, title: g.name, text: `🎅 Partecipa al Babbo Natale Segreto "${g.name}"!${g.budget ? ` Budget: ${g.budget}.` : ''}`, primary: 'Condividi invito' })}
    </section>` : ''}

    <section class="card">
      <div class="card__head"><h2>Partecipanti</h2><span class="count" id="count">${g.participants.length}</span></div>
      <div id="people">${peopleList(g)}</div>
    </section>

    <div id="draw-slot">${drawCard(g, token)}</div>

    <details class="card">
      <summary>Impostazioni del gruppo</summary>
      <div class="stack">
        <form class="form" id="edit" novalidate style="gap:16px">
          <div class="field"><label for="ename">Nome del gruppo</label><input class="input" id="ename" name="name" maxlength="80" value="${g.name}" required></div>
          ${budgetField(g.budget || '')}
          <div class="field"><label for="edate">Data dello scambio</label><input class="input" id="edate" name="date" type="date" value="${g.event_date || ''}"></div>
          <div class="field"><label for="emsg">Messaggio per il gruppo</label><textarea class="input" id="emsg" name="message" maxlength="1000">${g.message || ''}</textarea></div>
          <button class="btn btn--pine" type="submit">Salva modifiche</button>
        </form>
        <div class="danger-zone">
          <h3>Link organizzatore</h3>
          <p class="small muted">Serve per gestire il gruppo da un altro dispositivo. Tienilo per te.</p>
          <div class="copy-field"><input class="input" readonly value="${adminLink}" aria-label="Link organizzatore"><button type="button" class="btn btn--sm" data-copy="${adminLink}">${icons.copy}Copia</button></div>
        </div>
        <div class="danger-zone">
          ${g.drawn ? html`<button type="button" class="btn btn--danger" id="reset">Annulla l'estrazione</button>` : ''}
          <button type="button" class="btn btn--danger" id="delete">Elimina il gruppo</button>
        </div>
      </div>
    </details>
  `);

  const refreshDynamic = (next) => {
    const wasDrawn = g.drawn;
    g = next;
    if (wasDrawn !== g.drawn) return route();
    $('#people').innerHTML = String(peopleList(g));
    $('#count').textContent = g.participants.length;
    $('#progress').innerHTML = String(stepper(g));
    $('#draw-slot').innerHTML = String(drawCard(g, token));
  };
  const reload = async () => {
    try { const next = await api.admin(token); if (next) refreshDynamic(next); else route(); } catch { /* offline: riprova al prossimo giro */ }
  };

  app.addEventListener('click', onClick);
  async function onClick(e) {
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      const ok = await confirmDialog({ title: `Rimuovere ${rm.dataset.name}?`, body: 'Non parteciperà all\'estrazione. Potrà iscriversi di nuovo con il link di invito.', confirm: 'Rimuovi', danger: true });
      if (!ok) return;
      try { await api.remove(token, rm.dataset.remove); toast(`${rm.dataset.name} rimosso`); reload(); } catch (err) { toast(err.message); }
      return;
    }
    if (e.target.closest('#do-draw')) {
      const n = g.participants.length;
      const ok = await confirmDialog({ title: `Estrarre con ${n} persone?`, body: 'Dopo l\'estrazione nessuno potrà più iscriversi. Ognuno troverà sulla sua pagina a chi fare il regalo.', confirm: 'Fai l\'estrazione' });
      if (!ok) return;
      try { await withBusy(e.target.closest('#do-draw'), () => api.draw(token)); toast('Estrazione fatta! 🎉'); route(); } catch (err) { toast(err.message); }
      return;
    }
    if (e.target.closest('#reset')) {
      const ok = await confirmDialog({ title: 'Annullare l\'estrazione?', body: 'Gli abbinamenti attuali spariscono e potrai rifare l\'estrazione. Avvisa tutti: chi ha già guardato avrà un nome diverso.', confirm: 'Annulla estrazione', danger: true });
      if (!ok) return;
      try { await api.reset(token); toast('Estrazione annullata'); route(); } catch (err) { toast(err.message); }
      return;
    }
    if (e.target.closest('#delete')) {
      const ok = await confirmDialog({ title: `Eliminare "${g.name}"?`, body: 'Il gruppo, i partecipanti, le liste dei desideri e gli abbinamenti vengono cancellati per sempre. I link smetteranno di funzionare.', confirm: 'Elimina per sempre', danger: true });
      if (!ok) return;
      try {
        await api.deleteGroup(token);
        store.remove((x) => x.invite === g.invite_code);
        toast('Gruppo eliminato');
        go('/');
      } catch (err) { toast(err.message); }
    }
  }

  const edit = $('#edit');
  bindBudget(edit);
  edit.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const name = requireField(edit.elements.name, 'Il nome non può essere vuoto.');
      await withBusy(e.submitter || $('button[type=submit]', edit), () => api.update(token, {
        name, budget: readBudget(edit), date: edit.elements.date.value, message: edit.elements.message.value,
      }));
      toast('Modifiche salvate');
      route();
    } catch (err) { showFormError(edit, err.message); }
  });

  // aggiorna la lista mentre la pagina è aperta
  const interval = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 12000);
  const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    clearInterval(interval);
    document.removeEventListener('visibilitychange', onVisible);
    app.removeEventListener('click', onClick);
  };
}

/* =========================================================================
   Router (hash based: works on GitHub Pages without server config)
   ========================================================================= */
const routes = [
  [/^\/?$/, homeView],
  [/^\/nuovo$/, createView],
  [/^\/(?:invito|join)\/([A-Za-z0-9]{4,16})$/, joinView],
  [/^\/(?:io|me)\/([0-9a-f-]{36})$/i, meView],
  [/^\/admin\/([0-9a-f-]{36})$/i, adminView],
];
let cleanup = null;

async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const path = decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  const match = routes.map(([re, view]) => [path.match(re), view]).find(([m]) => m);
  window.scrollTo(0, 0);
  if (!match) return errorView('Pagina non trovata', 'Il link sembra incompleto.');
  const [m, view] = match;
  app.innerHTML = '<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>Caricamento…</div>';
  try {
    cleanup = (await view(...m.slice(1))) || null;
  } catch (err) {
    errorView('Ops!', err instanceof ApiError ? err.message : 'Qualcosa è andato storto. Ricarica la pagina.');
    if (!(err instanceof ApiError)) console.error(err);
  }
  app.focus({ preventScroll: true });
}

if (!CONFIGURED) {
  errorView('Sito non configurato', 'Mancano i secret SUPABASE_URL e SUPABASE_KEY nella pubblicazione.', { home: false });
} else {
  window.addEventListener('hashchange', route);
  route();
}
