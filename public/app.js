import { h, $, api, ApiError, session, toast, fmtCents, fmtBps, fmtDate, fmtDateTime, download, copyText, prepareImage, ocrImage } from './lib.js';

const app = $('#app');
const state = { user: null, config: null, pending: {} };

// ------------------------------------------------------------------ shell
const ICONS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  plus: 'M12 5v14M5 12h14',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};
const icon = (name) => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
};

function renderNav(route) {
  const nav = $('#nav');
  const tab = $('#tabbar');
  nav.replaceChildren();
  tab.replaceChildren();
  const on = (r) => (route === r ? 'on' : '');
  if (state.user) {
    nav.append(
      h('a', { href: '#/', class: on('home') }, 'Home'),
      h('a', { href: '#/new', class: on('new') }, 'New check'),
      h('a', { href: '#/history', class: on('history') }, 'History'),
      h('button', { onclick: signOut }, 'Sign out'),
    );
    tab.append(
      h('a', { href: '#/', class: on('home') }, icon('home'), 'Home'),
      h('a', { href: '#/new', class: on('new') }, icon('plus'), 'New check'),
      h('a', { href: '#/history', class: on('history') }, icon('list'), 'History'),
      h('button', { onclick: signOut }, icon('user'), 'Sign out'),
    );
  } else {
    nav.append(h('a', { href: '#/auth' }, 'Sign in'));
    tab.classList.add('hidden');
  }
  if (state.user) tab.classList.remove('hidden');
}

async function signOut() {
  await api('POST', '/api/auth/signout', {}).catch(() => {});
  state.user = null;
  state.pending = {};
  location.hash = '#/';
  route();
}

session.onUnauthenticated = () => {
  if (!state.user) return; // initial /api/me probe for a signed-out visitor
  state.user = null;
  toast('Your session expired. Please sign in again.', true);
  location.hash = '#/auth';
};

const loading = (msg = 'Loading...') => h('div', { class: 'loading' }, h('span', { class: 'spinner' }), ' ', msg);
const errorBox = (msg) => h('div', { class: 'callout bad', role: 'alert' }, msg);

function mount(...nodes) {
  app.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
}

// ------------------------------------------------------------------ router
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
}

async function route() {
  const { parts, query } = parseHash();
  const [a, b, c, d] = parts;
  const guarded = !(parts.length === 0 && !state.user) && a !== 'auth' && a !== 'demo';
  if (guarded && !state.user && parts.length) { location.hash = '#/auth'; return; }
  let nav = 'home';
  mount(loading());
  window.scrollTo(0, 0);
  try {
    if (a === 'auth') { nav = ''; await authView(query); }
    else if (a === 'demo') { nav = ''; await demoView(); }
    else if (!a) { await (state.user ? homeView() : welcomeView()); }
    else if (a === 'new') { nav = 'new'; await newView(); }
    else if (a === 'history') { nav = 'history'; await historyView(); }
    else if (a === 'a' && b && c === 'review') { nav = ''; await reviewView(b); }
    else if (a === 'a' && b && c === 'letter') { nav = ''; await letterView(b, d); }
    else if (a === 'a' && b) { nav = ''; await reportView(b); }
    else mount(h('div', { class: 'card center' }, h('h2', {}, 'Page not found'), h('a', { class: 'btn btn-primary', href: '#/' }, 'Go home')));
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return;
    mount(h('div', { class: 'card' }, h('h2', {}, e.status === 404 ? 'Not found' : 'Something went wrong'), errorBox(e.message), h('a', { class: 'btn btn-ghost', href: '#/' }, 'Back to home')));
  }
  renderNav(nav);
  app.focus({ preventScroll: true });
}
window.addEventListener('hashchange', route);

// ------------------------------------------------------------------ welcome + auth
function welcomeView() {
  mount(
    h('section', { class: 'hero' },
      h('span', { class: 'eyebrow' }, 'FOR SAN FRANCISCO RENTERS'),
      h('h1', {}, 'Know whether your rent increase is justified.'),
      h('p', { class: 'lead' }, 'Upload your notice. RentRight checks it against San Francisco rent rules, shows its math and its sources, and helps you ask your landlord the right questions.'),
      h('div', { class: 'row', style: 'justify-content:center' },
        h('a', { class: 'btn btn-primary', href: '#/demo' }, 'Try the demo (no sign-in)'),
        h('a', { class: 'btn btn-ghost', href: '#/auth?mode=signup' }, 'Check my own notice'),
        h('a', { class: 'btn btn-ghost', href: '#/auth' }, 'Sign in')),
    ),
    h('div', { class: 'steps' },
      step(1, 'Upload', 'Photo, PDF or image of your notice. Add details you know, like the last increase.'),
      step(2, 'Review', 'We read the notice and show what we found. You correct anything before analysis.'),
      step(3, 'Understand', 'A clear report: what checks out, what needs checking, and the sources behind each rule.'),
    ),
    h('div', { class: 'card blush' },
      h('h3', {}, 'Careful by design'),
      h('p', { class: 'small' }, 'RentRight never assumes a unit is rent controlled just because it is in San Francisco, never calls an increase illegal on thin evidence, and never contacts your landlord. It finds questions worth asking, not verdicts.')),
  );
}
const step = (n, t, d) => h('div', { class: 'card step' }, h('div', { class: 'num' }, n), h('h3', {}, t), h('p', { class: 'small muted' }, d));

// ------------------------------------------------------------------ demo (no account, nothing is stored)
async function demoView() {
  const info = await api('GET', '/api/demo');
  const out = h('div', {});
  const rcSel = h('select', { id: 'demo-rc', 'aria-label': 'Is the unit known to be rent controlled?' },
    h('option', { value: 'unknown' }, 'Not sure (the notice does not say)'),
    h('option', { value: 'yes' }, 'Yes, I know it is rent controlled'),
    h('option', { value: 'no' }, 'No, I know it is not'));
  const run = h('button', { class: 'btn btn-primary', type: 'button' }, 'Run the check on this notice');
  run.addEventListener('click', async () => {
    run.disabled = true;
    out.replaceChildren(h('div', { class: 'card', role: 'status' }, 'Reading the notice and checking the rules and sources... this can take a few seconds.'));
    try {
      const r = await api('POST', '/api/demo/run', { rentControlled: rcSel.value });
      showDemoResult(out, r);
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      out.replaceChildren(h('div', { class: 'callout warn', role: 'alert' }, e.message || 'Something went wrong. Please try again.'));
    } finally { run.disabled = false; }
  });

  mount(
    h('div', { class: 'card blush' },
      h('span', { class: 'eyebrow' }, 'DEMO - NO SIGN-IN'),
      h('h1', { style: 'font-size:1.5rem;margin:.2rem 0 .4rem' }, 'See RentRight work on a sample notice'),
      h('p', { class: 'small', style: 'margin:0' }, 'This is a made-up notice from a made-up landlord. Nothing you do here is saved, and no account is needed. To check your own notice, ', h('a', { href: '#/auth?mode=signup' }, 'create a free account'), '.')),
    h('div', { class: 'card' },
      h('h3', {}, "1. The landlord's notice"),
      h('div', { class: 'callout warn', style: 'font-weight:700' }, info.banner),
      h('pre', { class: 'demo-notice', tabindex: '0', 'aria-label': 'Sample rent increase notice' }, info.noticeText),
      h('p', { class: 'small' }, h('a', { href: info.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open the sample as a PDF'))),
    h('div', { class: 'card' },
      h('h3', {}, '2. One thing the notice does not say'),
      h('p', { class: 'small muted' }, 'RentRight never assumes a unit is rent controlled just because it is in San Francisco. Try both answers and see how the analysis changes. The last increase is set to ' + info.lastIncreaseDate + '.'),
      h('label', { for: 'demo-rc' }, 'Is the unit known to be rent controlled?'), rcSel,
      h('div', { class: 'row', style: 'margin-top:.8rem' }, run)),
    out,
  );
}

function showDemoResult(out, d) {
  const names = { 'openai+heuristic': 'OpenAI plus the built-in extractor', openai: 'OpenAI', heuristic: 'the built-in text extractor (OpenAI is not configured on this server, or it was unavailable)' };
  const method = names[d.extraction.method] || d.extraction.method;
  const f = d.fields;
  const rows = [
    ['Landlord', f.landlordName], ['Tenant', f.tenantName], ['Address', f.address],
    ['Notice date', f.noticeDate], ['Effective date', f.effectiveDate],
    ['Current rent', f.currentRent && ('$' + f.currentRent)], ['Proposed rent', f.proposedRent && ('$' + f.proposedRent)],
    ['Reasons', (f.reasons || []).join('; ')],
    ['Additional charges', (f.additionalCharges || []).map((c) => c.description + ' ($' + c.amount + ')').join('; ')],
  ].filter((r) => r[1]);
  const signup = () => h('a', { class: 'btn btn-primary', href: '#/auth?mode=signup' }, 'Create an account to check my own notice');
  out.replaceChildren(
    h('div', { class: 'card' },
      h('h3', {}, 'What was read from the notice'),
      h('p', { class: 'small muted' }, 'Read with ' + method + '. In the real flow you check and correct these before the analysis runs.'),
      ...(d.extraction.notes || []).map((n) => h('div', { class: 'callout info' }, n)),
      h('dl', { class: 'kv' }, ...rows.flatMap((r) => [h('dt', {}, r[0]), h('dd', {}, String(r[1]))]))),
    ...reportNodes(d.report, {
      actions: [signup()],
      nextActions: [signup()],
      footer: [h('div', { class: 'card' },
        h('h3', {}, 'A sample letter'),
        h('div', { class: 'callout info' }, 'Nothing has been sent. This is only a preview. In the app you can edit the letter, copy it or save it as a PDF, then send it yourself if you decide to.'),
        h('textarea', { class: 'letter-box', readonly: true, rows: 14, 'aria-label': 'Sample letter text' }, d.letter.body))],
    }),
  );
}

function authView(query) {
  if (state.user) { location.hash = '#/'; return; }
  let mode = query.get('mode') === 'signup' ? 'signup' : 'signin';
  const err = query.get('error');
  const errMsg = h('div', { role: 'alert' });
  const email = h('input', { type: 'email', id: 'em', autocomplete: 'email', required: true, inputmode: 'email' });
  const pw = h('input', { type: 'password', id: 'pw', required: true, minlength: 8, autocomplete: mode === 'signup' ? 'new-password' : 'current-password' });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const hintPw = h('p', { class: 'hint' }, 'At least 8 characters.');
  const refresh = () => {
    tabs.replaceChildren(
      h('button', { type: 'button', role: 'tab', class: mode === 'signin' ? 'on' : '', onclick: () => { mode = 'signin'; refresh(); } }, 'Sign in'),
      h('button', { type: 'button', role: 'tab', class: mode === 'signup' ? 'on' : '', onclick: () => { mode = 'signup'; refresh(); } }, 'Create account'));
    submit.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
    pw.setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
    hintPw.hidden = mode !== 'signup';
  };
  refresh();
  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    errMsg.replaceChildren();
    submit.disabled = true;
    try {
      const r = await api('POST', `/api/auth/${mode}`, { email: email.value, password: pw.value });
      state.user = r.user;
      location.hash = '#/';
      if (parseHash().parts.length === 0) route();
    } catch (ex) {
      errMsg.replaceChildren(errorBox(ex.message));
    } finally { submit.disabled = false; }
  } },
  h('div', { class: 'stack' },
    h('div', {}, h('label', { class: 'f', for: 'em' }, 'Email'), email),
    h('div', {}, h('label', { class: 'f', for: 'pw' }, 'Password'), pw, hintPw),
    errMsg, submit));
  const google = state.config?.providers?.google
    ? [h('div', { class: 'divider' }, 'or'), h('a', { class: 'btn btn-ghost btn-block', href: '/api/auth/google' }, 'Continue with Google')]
    : [];
  mount(h('div', { class: 'card', style: 'max-width:440px;margin:1.5rem auto' },
    h('h1', { style: 'font-size:1.6rem' }, 'Welcome to RentRight'),
    h('p', { class: 'muted small' }, 'Your documents and results are private to your account.'),
    err ? errorBox(err === 'google_unavailable' ? 'Google sign-in is not available right now. Use email instead.' : 'Sign-in did not complete. Please try again.') : null,
    tabs, form, ...google));
}

// ------------------------------------------------------------------ home
const STATUS_ICON = { supported: '✓', needs_info: '?', potential_issue: '!' };
function statusBadge(status, label) {
  return status
    ? h('span', { class: `badge ${status}` }, h('span', { 'aria-hidden': 'true' }, STATUS_ICON[status] || ''), label)
    : h('span', { class: 'badge none' }, 'In progress');
}

async function homeView() {
  const { analyses } = await api('GET', '/api/analyses');
  mount(
    h('section', { class: 'card tint' },
      h('h1', { style: 'font-size:1.7rem' }, 'Got a rent increase notice?'),
      h('p', { class: 'muted' }, 'Upload it and see what checks out and what is worth asking about.'),
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-primary', href: '#/new' }, 'Check a notice'),
        h('a', { class: 'btn btn-ghost', href: '#/new?sample=1', onclick: (e) => { e.preventDefault(); sessionStorage.setItem('rr_sample', '1'); location.hash = '#/new'; } }, 'Try the fictional sample'))),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h3', {}, 'What RentRight can do'),
        h('ul', { class: 'asklist small' },
          h('li', {}, 'Read your notice and let you correct it.'),
          h('li', {}, 'Calculate the annual allowable and banked increase from official percentages.'),
          h('li', {}, 'Check notice timing and what the notice should say.'),
          h('li', {}, 'Cite the rules it used, with links and retrieval dates.'),
          h('li', {}, 'Draft a polite information-request letter you can edit.'))),
      h('div', { class: 'card' }, h('h3', {}, 'What it cannot establish'),
        h('ul', { class: 'asklist small' },
          h('li', {}, 'Whether a unit is exempt or rent controlled without the facts to show it.'),
          h('li', {}, 'Whether a landlord holds a license or can justify extra charges.'),
          h('li', {}, 'Whether an increase is unlawful. That takes a full record and often the Rent Board or an attorney.'),
          h('li', {}, 'It never sends anything for you.')))),
    h('h2', { style: 'margin-top:1.5rem' }, 'Recent checks'),
    analyses.length ? analyses.slice(0, 3).map(analysisCard) : h('div', { class: 'card muted center' }, 'No checks yet. Your first one takes about a minute.'),
    analyses.length > 3 ? h('a', { href: '#/history' }, 'See all history') : null,
  );
}

function analysisCard(a, onDelete) {
  const money = a.currentRentCents && a.proposedRentCents ? `${fmtCents(a.currentRentCents)} → ${fmtCents(a.proposedRentCents)}${a.percentBps !== null ? ` (${fmtBps(a.percentBps)})` : ''}` : 'Details not analysed yet';
  return h('div', { class: 'card item' },
    h('a', { class: 'main', href: a.status === 'analysed' ? `#/a/${a.id}` : `#/a/${a.id}/review` },
      h('div', { class: 't' }, a.title),
      h('div', { class: 's' }, money),
      h('div', { class: 's' }, `${fmtDateTime(a.createdAt)} · ${a.documents} document${a.documents === 1 ? '' : 's'} · ${a.letters} letter${a.letters === 1 ? '' : 's'}`),
      h('div', { style: 'margin-top:.4rem' }, statusBadge(a.resultStatus, a.resultLabel))),
    onDelete ? h('button', { class: 'btn btn-danger btn-sm', 'aria-label': `Delete ${a.title}`, onclick: () => onDelete(a) }, 'Delete') : null);
}

async function historyView() {
  const render = (list) => {
    mount(
      h('h1', { style: 'font-size:1.6rem' }, 'History'),
      h('p', { class: 'muted small' }, 'Reopen a past check, edit or regenerate letters, or delete anything you no longer want stored.'),
      list.length ? list.map((a) => analysisCard(a, async (x) => {
        if (!confirm(`Delete "${x.title}"? This permanently removes the uploaded notice, the analysis and any letters.`)) return;
        try {
          await api('DELETE', `/api/analyses/${x.id}`);
          toast('Deleted');
          render(list.filter((i) => i.id !== x.id));
        } catch (e) { toast(e.message, true); }
      })) : h('div', { class: 'card center' }, h('p', {}, 'Nothing here yet.'), h('a', { class: 'btn btn-primary', href: '#/new' }, 'Check a notice')),
    );
  };
  render((await api('GET', '/api/analyses')).analyses);
}

// ------------------------------------------------------------------ new check (upload)
const RC_OPTIONS = [['unknown', 'Not sure'], ['yes', 'Yes, I know it is rent controlled'], ['no', 'No, I know it is not']];

async function newView() {
  let file = null;
  const useSample = sessionStorage.getItem('rr_sample') === '1';
  sessionStorage.removeItem('rr_sample');
  const status = h('div', { 'aria-live': 'polite' });
  const preview = h('div');
  const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'hidden', id: 'cam' });
  const picker = h('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg,image/webp', class: 'hidden', id: 'pick' });
  const inp = (id, label, extra = {}, hint) => h('div', {}, h('label', { class: 'f', for: id }, label, hint ? h('span', { class: 'hint' }, ` ${hint}`) : null), h('input', { id, ...extra }));
  const go = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Read my notice');
  const drop = h('div', { class: 'drop' },
    h('div', { class: 'big' }, 'Add your rent increase notice'),
    h('p', { class: 'muted small' }, 'Take a photo or choose a PDF or image (up to 5 MB). Documents are stored privately.'),
    h('div', { class: 'row', style: 'justify-content:center' },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => camera.click() }, 'Take a photo'),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => picker.click() }, 'Upload PDF or image')),
    camera, picker, preview);

  const setFile = (f) => {
    file = f;
    preview.replaceChildren();
    if (!f) return;
    const thumb = f.type.startsWith('image/') ? h('img', { alt: 'Selected notice preview', src: URL.createObjectURL(f) }) : h('span', { class: 'badge none' }, 'PDF');
    preview.append(h('div', { class: 'filechip' }, thumb, h('div', { class: 'name' }, f.name), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => setFile(null) }, 'Remove')));
  };
  for (const el of [camera, picker]) el.addEventListener('change', () => { if (el.files[0]) setFile(el.files[0]); el.value = ''; });
  ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); });

  const rc = h('select', { id: 'rc' }, RC_OPTIONS.map(([v, l]) => h('option', { value: v }, l)));
  const inputs = {
    address: inp('address', 'Address or ZIP', { autocomplete: 'street-address', placeholder: '123 Main St, San Francisco, CA 94110' }, '(optional)'),
    cur: inp('cur', 'Current monthly rent', { inputmode: 'decimal', placeholder: '2,500.00' }, '(optional)'),
    prop: inp('prop', 'Proposed monthly rent', { inputmode: 'decimal', placeholder: '2,625.00' }, '(optional)'),
    last: inp('last', 'Date of your last rent increase', { type: 'date' }, '(optional, enables banked-increase check)'),
    year: inp('year', 'Year the building was built', { inputmode: 'numeric', placeholder: '1952', maxlength: 4 }, '(optional)'),
  };
  const collect = () => {
    const out = {};
    const v = (id) => $(`#${id}`).value.trim();
    const addr = v('address');
    if (addr) { if (/^\d{5}(-\d{4})?$/.test(addr)) out.zip = addr; else out.address = addr; }
    if (v('cur')) out.currentRent = v('cur');
    if (v('prop')) out.proposedRent = v('prop');
    if (v('last')) out.lastIncreaseDate = v('last');
    if (v('year')) out.buildYear = v('year');
    if (rc.value !== 'unknown') out.rentControlled = rc.value;
    return out;
  };

  async function run(chosen, extraInputs = {}) {
    go.disabled = true;
    const say = (m, pct) => status.replaceChildren(h('div', { class: 'callout info' }, h('span', { class: 'spinner' }), ' ', m, pct !== undefined ? h('div', { class: 'progress' }, h('i', { style: `width:${Math.round(pct * 100)}%` })) : null));
    let id;
    try {
      say('Setting up your check...');
      const a = await api('POST', '/api/analyses', { inputs: { ...collect(), ...extraInputs } });
      id = a.id;
      if (!chosen) { location.hash = `#/a/${id}/review`; return; }
      say('Securing your document...');
      const prepared = await prepareImage(chosen);
      const up = await api('POST', `/api/analyses/${id}/documents`, prepared, { 'Content-Type': prepared.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(prepared.name || 'notice') });
      let result = up;
      if (up.extraction.needsClientOcr && prepared.type.startsWith('image/')) {
        say('Reading your notice in this browser (first use downloads the reader, about 10 MB)...', 0);
        const text = await ocrImage(prepared, (p) => say('Reading your notice in this browser...', p));
        say('Extracting details...');
        const ex = await api('POST', `/api/analyses/${id}/extract-text`, { text, documentId: up.document.id });
        result = { ...ex, document: up.document };
      }
      state.pending[id] = result;
      location.hash = `#/a/${id}/review`;
    } catch (e) {
      status.replaceChildren(errorBox(e.message), id ? h('p', {}, h('a', { href: `#/a/${id}/review` }, 'Continue and enter the details manually')) : null);
    } finally { go.disabled = false; }
  }

  const form = h('form', { onsubmit: (e) => { e.preventDefault(); run(file); } },
    h('div', { class: 'stack' }, drop,
      h('div', { class: 'card' },
        h('h3', {}, 'Anything you know helps'),
        h('p', { class: 'muted small' }, 'All optional. If the notice says something different, we will flag it and you decide.'),
        h('div', { class: 'grid2' }, inputs.address, inputs.year, inputs.cur, inputs.prop, inputs.last,
          h('div', {}, h('label', { class: 'f', for: 'rc' }, 'Is the unit known to be rent controlled?'), rc))),
      status, go,
      h('div', { class: 'divider' }, 'or'),
      h('div', { class: 'row', style: 'justify-content:center' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => run(null) }, 'Enter details without a document'),
        h('button', { class: 'btn btn-ghost', type: 'button', id: 'sample', onclick: loadSample }, 'Try the fictional sample notice'))));

  async function loadSample() {
    try {
      const r = await fetch('/samples/fictional-notice.pdf');
      if (!r.ok) throw new Error('Could not load the sample notice.');
      const blob = await r.blob();
      const f = new File([blob], 'fictional-sample-notice.pdf', { type: 'application/pdf' });
      setFile(f);
      $('#last').value = '2025-03-01';
      toast('Sample loaded. Last increase set to Mar 1, 2025.');
      run(f);
    } catch (e) { status.replaceChildren(errorBox(e.message)); }
  }

  mount(h('h1', { style: 'font-size:1.6rem' }, 'Check a rent increase'), h('p', { class: 'muted' }, 'Step 1 of 3. Add your notice. You will review what we read before anything is analysed.'), form);
  if (useSample) loadSample();
}

// ------------------------------------------------------------------ review / correct extracted fields
const METHOD_TEXT = {
  openai: 'Read by OpenAI.',
  'openai+heuristic': 'Read by OpenAI, with the built-in extractor filling gaps.',
  heuristic: 'Read with the built-in text extractor (no AI reader is configured on this server).',
  'client-ocr+heuristic': 'Read in your browser with OCR, then parsed by the built-in extractor.',
  none: 'No text could be read automatically.',
};
const SELECTS = {
  unitType: [['unknown', 'Not sure'], ['apartment', 'Apartment or multi-unit'], ['single_family', 'Single-family home'], ['condo', 'Condominium']],
  rentControlled: [['unknown', 'Not sure'], ['yes', 'Yes'], ['no', 'No']],
  deliveryMethod: [['unknown', 'Not sure'], ['personal', 'Handed to me / posted on the door'], ['mail', 'Sent by mail']],
};
const GROUPS = [
  ['The notice', [['landlordName', 'Landlord', 'text'], ['tenantName', 'Tenant', 'text'], ['address', 'Address', 'text', 'wide'], ['zip', 'ZIP', 'text']]],
  ['The rent', [['currentRent', 'Current monthly rent ($)', 'money'], ['proposedRent', 'Proposed monthly rent ($)', 'money'], ['increaseAmount', 'Increase stated on notice ($)', 'money'], ['increasePercent', 'Increase stated on notice (%)', 'money']]],
  ['Dates', [['noticeDate', 'Notice date', 'date'], ['effectiveDate', 'Effective date', 'date'], ['lastIncreaseDate', 'Last rent increase', 'date'], ['tenancyStartDate', 'Tenancy start', 'date']]],
  ['The unit', [['buildYear', 'Year built', 'text'], ['unitType', 'Unit type', 'select'], ['rentControlled', 'Known to be rent controlled?', 'select'], ['deliveryMethod', 'How was the notice delivered?', 'select']]],
];
const CORE = ['currentRent', 'proposedRent', 'noticeDate', 'effectiveDate'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function reviewView(id) {
  const a = await api('GET', `/api/analyses/${id}`);
  const pend = state.pending[id];
  const baseFields = pend ? pend.fields : a.confirmed?.fields ? a.confirmed.fields : { ...(a.extracted?.fields || {}), ...(a.inputs || {}) };
  const conflicts = pend?.conflicts || [];
  const prov = { ...(pend?.provenance || a.confirmed?.provenance || {}) };
  if (!pend && !a.confirmed) for (const k of Object.keys(a.inputs || {})) prov[k] = 'entered';
  const extraction = pend?.extraction || (a.extracted ? { method: a.extracted.method, notes: a.extracted.notes, missingInformation: a.extracted.missingInformation } : null);
  const inputsEls = {};
  const chips = {};
  const errs = {};
  const chipFor = (k) => {
    const hasVal = inputsEls[k] && String(inputsEls[k].value || '').trim() !== '' && inputsEls[k].value !== 'unknown';
    const p = prov[k];
    if (p === 'entered') return h('span', { class: 'chip entered' }, 'You entered');
    if (p === 'notice') return h('span', { class: 'chip notice' }, 'From notice');
    if (!hasVal && CORE.includes(k)) return h('span', { class: 'chip missing' }, 'Missing');
    return null;
  };
  const refreshChip = (k) => { chips[k].replaceChildren(chipFor(k) || ''); };
  const fieldEl = (k, label, kind, wide) => {
    const v = baseFields[k];
    let el;
    if (kind === 'select') el = h('select', { id: `f-${k}` }, SELECTS[k].map(([val, l]) => h('option', { value: val, selected: (v || 'unknown') === val }, l)));
    else if (kind === 'date') el = h('input', { id: `f-${k}`, type: !v || ISO.test(v) ? 'date' : 'text', value: v || '' });
    else el = h('input', { id: `f-${k}`, type: 'text', inputmode: kind === 'money' ? 'decimal' : k === 'buildYear' ? 'numeric' : 'text', value: v ?? '' });
    inputsEls[k] = el;
    chips[k] = h('span');
    const err = h('div', { class: 'field-err', role: 'alert' });
    errs[k] = err;
    el.addEventListener('input', () => { prov[k] = 'entered'; el.classList.remove('invalid'); err.textContent = ''; refreshChip(k); });
    el.addEventListener('change', () => { prov[k] = 'entered'; refreshChip(k); });
    return h('div', { class: wide ? 'wide' : '', style: wide ? 'grid-column:1/-1' : '' }, h('label', { class: 'f', for: `f-${k}` }, label, chips[k]), el, err);
  };
  const groups = GROUPS.map(([title, fs]) => h('fieldset', { class: 'card' }, h('legend', {}, title), h('div', { class: 'grid2' }, fs.map(([k, l, kind, w]) => fieldEl(k, l, kind, w)))));
  for (const k of Object.keys(chips)) refreshChip(k);

  // reasons, charges, banked, exemption
  const reasons = h('textarea', { id: 'f-reasons', placeholder: 'One reason per line, exactly as the notice states it', 'aria-label': 'Reasons stated on the notice' }, (baseFields.reasons || []).join('\n'));
  const chargesBox = h('div', { class: 'stack' });
  const addCharge = (c = {}) => {
    const row = h('div', { class: 'row', style: 'flex-wrap:nowrap' },
      h('input', { 'aria-label': 'Charge description', placeholder: 'e.g. Parking', value: c.description || '', 'data-k': 'd' }),
      h('input', { 'aria-label': 'Charge amount', placeholder: '$ / month', inputmode: 'decimal', value: c.amount ?? '', style: 'max-width:9rem', 'data-k': 'a' }),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Remove charge', onclick: () => row.remove() }, '×'));
    chargesBox.append(row);
  };
  (baseFields.additionalCharges || []).forEach(addCharge);
  const banked = h('input', { type: 'checkbox', id: 'f-banked', checked: !!baseFields.bankedReferenced, style: 'width:auto;min-height:0' });
  const bankedPct = h('input', { id: 'f-bankedPct', inputmode: 'decimal', placeholder: 'e.g. 1.6', value: baseFields.bankedPercent ?? '' });
  const exempt = h('input', { id: 'f-exempt', placeholder: 'e.g. "Costa-Hawkins" or "owner-occupied"', value: baseFields.exemptionClaimed ?? '' });
  const other = h('fieldset', { class: 'card' }, h('legend', {}, 'Other things the notice says'),
    h('div', { class: 'stack' },
      h('div', {}, h('label', { class: 'f', for: 'f-reasons' }, 'Reasons given for the increase'), reasons),
      h('div', {}, h('label', { class: 'f' }, 'Additional charges on the notice'), chargesBox, h('button', { class: 'btn btn-ghost btn-sm', type: 'button', style: 'margin-top:.5rem', onclick: () => addCharge() }, '+ Add a charge')),
      h('div', {}, h('label', { class: 'f' }, h('span', { style: 'display:inline-flex;gap:.5rem;align-items:center' }, banked, 'The notice refers to banked increases')), h('label', { class: 'f', for: 'f-bankedPct' }, 'Banked percentage stated (%)'), bankedPct),
      h('div', {}, h('label', { class: 'f', for: 'f-exempt' }, 'Exemption the landlord claims, if any'), exempt)));

  const status = h('div', { 'aria-live': 'polite' });
  const run = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Run the analysis');
  const collect = () => {
    const f = {};
    for (const [k, el] of Object.entries(inputsEls)) { const v = el.value.trim(); if (v && v !== 'unknown') f[k] = v; else if (el.tagName === 'SELECT') f[k] = v; }
    const rs = reasons.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (rs.length) f.reasons = rs;
    const ch = [...chargesBox.children].map((r) => ({ description: r.querySelector('[data-k=d]').value.trim(), amount: r.querySelector('[data-k=a]').value.trim() || null })).filter((c) => c.description);
    if (ch.length) f.additionalCharges = ch;
    if (banked.checked) f.bankedReferenced = true;
    if (bankedPct.value.trim()) f.bankedPercent = bankedPct.value.trim();
    if (exempt.value.trim()) f.exemptionClaimed = exempt.value.trim();
    return f;
  };
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    for (const k of Object.keys(errs)) { errs[k].textContent = ''; inputsEls[k].classList.remove('invalid'); }
    status.replaceChildren(h('div', { class: 'callout info' }, h('span', { class: 'spinner' }), ' Checking the rules and retrieving sources. This can take up to 30 seconds...'));
    run.disabled = true;
    try {
      await api('POST', `/api/analyses/${id}/analyse`, { fields: collect(), provenance: prov });
      delete state.pending[id];
      location.hash = `#/a/${id}`;
    } catch (ex) {
      status.replaceChildren(errorBox(ex.fields ? 'Please fix the highlighted details.' : ex.message));
      let first = true;
      for (const fe of ex.fields || []) {
        const k = fe.field;
        if (errs[k]) { errs[k].textContent = fe.message; inputsEls[k].classList.add('invalid'); if (first) { inputsEls[k].focus(); first = false; } }
        else status.append(errorBox(fe.message));
      }
    } finally { run.disabled = false; }
  } }, h('div', { class: 'stack' }, ...groups, other, status, run));

  const method = extraction?.method;
  mount(
    h('h1', { style: 'font-size:1.6rem' }, 'Review what we found'),
    h('p', { class: 'muted' }, 'Step 2 of 3. Check every number against your notice, fill in anything missing, then run the analysis.'),
    method ? h('div', { class: 'callout info' }, h('strong', {}, METHOD_TEXT[method] || 'Details extracted.'), (extraction.notes || []).map((n) => h('div', { class: 'small' }, n))) : h('div', { class: 'callout info' }, 'No document was read. Enter what you know; missing items will show up as questions in the report.'),
    conflicts.length ? h('div', { class: 'callout warn', role: 'alert' }, h('strong', {}, 'The notice and your entries disagree. We kept your entry:'), h('ul', { class: 'asklist' }, conflicts.map((c) => h('li', {}, `${c.field}: notice says ${c.notice}, you entered ${c.entered}.`)))) : null,
    extraction?.missingInformation?.length ? h('div', { class: 'callout warn' }, h('strong', {}, 'The notice may be missing:'), h('ul', { class: 'asklist' }, extraction.missingInformation.map((m) => h('li', {}, m)))) : null,
    form,
  );
}

// ------------------------------------------------------------------ report
const CHECK_LABEL = { pass: 'Checks out', fail: 'Potential issue', unknown: 'Needs information', info: 'Worth knowing' };
const CHECK_ICON = { pass: '✓', fail: '!', unknown: '?', info: 'i' };
const RETRIEVAL_LABEL = { live: 'Retrieved live', snapshot: 'Saved snapshot', reference: 'Reference summary' };
const COVERAGE_LABEL = { established: 'Rent control established', likely: 'May be covered', not_covered: 'Probably not covered', unknown: 'Unknown', exempt_claimed: 'Exemption claimed' };

async function reportView(id) {
  const a = await api('GET', `/api/analyses/${id}`);
  const r = a.report;
  if (!r) { location.hash = `#/a/${id}/review`; return; }
  const delBtn = h('button', { class: 'btn btn-danger btn-sm', onclick: async () => {
    if (!confirm('Delete this analysis, its uploaded notice and its letters?')) return;
    try { await api('DELETE', `/api/analyses/${id}`); toast('Deleted'); location.hash = '#/history'; } catch (e) { toast(e.message, true); }
  } }, 'Delete this analysis');

  const docs = a.documents.map((d) => h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
    try {
      const res = await api('GET', `/api/analyses/${id}/documents/${d.id}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { toast(e.message, true); }
  } }, `View ${d.filename}`));

  mount(...reportNodes(r, {
    actions: [
      h('a', { class: 'btn btn-primary', href: `#/a/${id}/letter` }, a.letters.length ? 'Letters to my landlord' : 'Draft a letter to my landlord'),
      h('a', { class: 'btn btn-ghost', href: `#/a/${id}/review` }, 'Edit details and re-run'),
    ],
    nextActions: [h('a', { class: 'btn btn-primary', href: `#/a/${id}/letter` }, a.letters.length ? 'Open my letters' : 'Draft a letter')],
    footer: [
    h('div', { class: 'card' }, h('h3', {}, 'Your files'), h('div', { class: 'row' }, docs.length ? docs : h('span', { class: 'muted small' }, 'No document was uploaded for this analysis.'), delBtn)),
    ],
  }));
}

// The report body, shared by saved analyses and the signed-out demo. `actions` sit under the verdict, `nextActions`
// under the recommended action, `footer` after the disclaimer.
function reportNodes(r, { actions, nextActions, footer }) {
  const inc = r.increase;
  const titleOf = Object.fromEntries(r.checks.map((c) => [c.id, c.title]));
  const evById = Object.fromEntries(r.evidence.map((e) => [e.ruleId, e]));
  const gotoEv = (ruleId) => (e) => { e.preventDefault(); const t = document.getElementById(`ev-${ruleId}`); t?.scrollIntoView({ behavior: 'smooth', block: 'center' }); t?.animate([{ background: '#ffe3ff' }, { background: '#fff' }], 1200); };
  const rulesLinks = (rules) => (rules?.length ? h('div', { class: 'ck-rules small' }, 'Sources: ', rules.filter((x) => evById[x]).map((x) => h('a', { href: '#', onclick: gotoEv(x) }, evById[x].title))) : null);
  const checkItem = (c) => h('li', {}, h('span', { class: `ic ${c.result}`, 'aria-hidden': 'true' }, CHECK_ICON[c.result]),
    h('div', {}, h('div', { class: 'ck-title' }, c.title, h('span', { class: 'sr' }, ` (${CHECK_LABEL[c.result]})`)), h('div', { class: 'ck-detail' }, c.detail), rulesLinks(c.rules)));
  const kv = (k, v) => (v === null || v === undefined || v === '' ? null : [h('dt', {}, k), h('dd', {}, v)]);
  const warnings = (r.warnings || []).map((w) => (typeof w === 'string' ? w : w.message));

  return [
    h('div', { class: `card verdict ${r.status}` },
      h('div', { class: 'row between' }, statusBadge(r.status, r.statusLabel), h('span', { class: 'small muted' }, `Analysed ${fmtDateTime(r.evaluatedAt)}`)),
      h('h1', { style: 'font-size:1.45rem;margin-top:.6rem' }, r.summary),
      h('div', { class: 'row', style: 'margin-top:.6rem' }, ...actions)),
    warnings.length ? h('div', { class: 'callout warn' }, warnings.map((w) => h('div', {}, w))) : null,
    r.calculation.hypothetical ? h('div', { class: 'callout warn' }, 'No effective date was available, so today\'s allowable percentage was used. Add the effective date for an accurate result.') : null,

    section(1, 'Your rent increase', h('dl', { class: 'kv' },
      kv('Landlord', inc.landlordName), kv('Tenant', inc.tenantName), kv('Address', inc.address || inc.zip),
      kv('Notice date', inc.noticeDate && fmtDate(inc.noticeDate)), kv('Effective date', inc.effectiveDate && fmtDate(inc.effectiveDate)),
      kv('Current rent', fmtCents(inc.currentRentCents)), kv('Proposed rent', fmtCents(inc.proposedRentCents)),
      kv('Increase', inc.increaseCents !== null && inc.increaseCents !== undefined ? `${fmtCents(inc.increaseCents)} (${fmtBps(inc.percentBps)})` : null),
      kv('Stated on notice', inc.statedIncreaseCents || inc.statedPercentBps ? [inc.statedIncreaseCents ? fmtCents(inc.statedIncreaseCents) : null, inc.statedPercentBps ? fmtBps(inc.statedPercentBps) : null].filter(Boolean).join(' / ') : null),
      kv('Last increase', inc.lastIncreaseDate && fmtDate(inc.lastIncreaseDate)),
      kv('Reasons given', inc.reasons?.length ? inc.reasons.join('; ') : null),
      kv('Additional charges', inc.additionalCharges?.length ? inc.additionalCharges.map((c) => `${c.description}${c.amountCents ? ` (${fmtCents(c.amountCents)})` : ''}`).join('; ') : null))),

    section(2, 'Applicable rules', [
      h('p', {}, h('strong', {}, COVERAGE_LABEL[r.coverage.level] || r.coverage.level), r.coverage.basis?.length ? ': ' + r.coverage.basis.join(' ') : ''),
      r.coverage.conflicts?.length ? h('div', { class: 'callout warn' }, r.coverage.conflicts.map((x) => h('div', {}, x))) : null,
      h('p', { class: 'small muted' }, 'Rules used in this analysis (details and links in section 6):'),
      h('ul', { class: 'asklist' }, r.evidence.map((e) => h('li', {}, h('a', { href: '#', onclick: gotoEv(e.ruleId) }, e.title), ` – ${e.publisher}`))),
    ]),

    section(3, 'Calculation', [
      h('table', { class: 'calc' }, h('tbody', {}, r.calculation.rows.map((row) => h('tr', { class: /^Maximum increase/.test(row.label) ? 'total' : '' }, h('td', {}, row.label, row.note ? h('span', { class: 'n' }, row.note) : null), h('td', {}, row.value))))),
      r.calculation.rateRetrieval !== 'live' ? h('p', { class: 'small muted', style: 'margin-top:.6rem' }, `Percentages come from the Rent Board's published table (${r.calculation.rateRetrieval === 'snapshot' ? 'bundled snapshot' : r.calculation.rateRetrieval}), as of ${fmtDate(r.calculation.rateRetrievedAt)}.`) : null,
      (r.calculation.rateNotes || []).map((n) => h('p', { class: 'small muted' }, n)),
    ]),

    section(4, 'What checks out', r.checksOut.length ? h('ul', { class: 'checks' }, r.checksOut.map(checkItem)) : h('p', { class: 'muted' }, 'Nothing could be confirmed yet from the information provided.')),

    section(5, 'What needs checking', [
      r.needsChecking.length ? h('ul', { class: 'checks' }, r.needsChecking.map(checkItem)) : h('p', { class: 'muted' }, 'No open questions from the information provided.'),
      r.notes?.length ? [h('h3', { style: 'margin-top:1rem' }, 'Good to know'), h('ul', { class: 'checks' }, r.notes.map(checkItem))] : null,
    ]),

    section(6, 'Evidence', [
      researchStatus(r.research),
      r.evidence.map((e) => h('div', { class: 'ev', id: `ev-${e.ruleId}` },
        h('div', { class: 'row between', style: 'align-items:flex-start' }, h('a', { href: e.sourceUrl, target: '_blank', rel: 'noopener noreferrer', style: 'font-weight:700' }, e.title)),
        h('div', { class: 'small muted' }, `${e.publisher} · ${e.sourceTitle}`),
        h('div', { style: 'margin:.35rem 0' }, h('span', { class: `tag ${e.retrieval}` }, RETRIEVAL_LABEL[e.retrieval] || e.retrieval), h('span', { class: 'tag kind' }, e.passageKind === 'verbatim' ? 'Exact excerpt' : 'Summary of the source'), h('span', { class: 'small muted' }, ` Retrieved ${fmtDate(e.retrievedAt)}`)),
        h('blockquote', {}, e.passage),
        e.note ? h('div', { class: 'small muted' }, e.note) : null,
        e.usedBy?.length ? h('div', { class: 'small muted' }, 'Used for: ', e.usedBy.map((u) => titleOf[u] || u).join('; ')) : null,
        h('div', { class: 'small' }, h('a', { href: e.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open source ↗')))),
    ]),

    section(7, 'Recommended next action', [
      h('p', {}, r.nextAction),
      r.askLandlord?.length ? [h('h3', {}, 'Questions you could ask your landlord'), h('ol', { class: 'asklist' }, r.askLandlord.map((q) => h('li', {}, q)))] : null,
      h('p', { class: 'small muted' }, 'RentRight never sends anything. If you choose to write, you review and send the letter yourself.'),
      h('div', { class: 'row' }, ...nextActions,
        h('a', { class: 'btn btn-ghost', href: 'https://www.sf.gov/information--rent-board-counseling', target: '_blank', rel: 'noopener noreferrer' }, 'SF Rent Board counseling ↗')),
    ]),

    h('div', { class: 'card blush' }, h('p', { class: 'small', style: 'margin:0' }, r.disclaimer)),
    ...footer,
  ];
}

function researchStatus(rs) {
  if (!rs) return null;
  const msg = rs.offlineFallback
    ? `Live research was unavailable, so this report uses the bundled snapshot of sources. ${rs.liveRules} of ${rs.totalRules} rules were retrieved live.`
    : `${rs.liveRules} of ${rs.totalRules} rules were retrieved live from official pages on ${fmtDateTime(rs.retrievedAt)}. The rest use reference summaries because those sites block automated retrieval, so their links should be opened to read the original text.`;
  return h('div', { class: `callout ${rs.offlineFallback ? 'warn' : 'info'}` }, msg);
}

function section(n, title, ...body) {
  return h('section', { class: 'card', 'aria-labelledby': `s${n}` }, h('h2', { id: `s${n}` }, `${n}. ${title}`), body);
}

// ------------------------------------------------------------------ letters
async function letterView(id, letterId) {
  const a = await api('GET', `/api/analyses/${id}`);
  if (!a.report) { location.hash = `#/a/${id}/review`; return; }
  const back = h('a', { href: `#/a/${id}`, class: 'small' }, '← Back to report');

  if (!letterId) {
    const nameIn = h('input', { id: 'sn', autocomplete: 'name' });
    const addrIn = h('input', { id: 'sa', autocomplete: 'street-address' });
    const polish = h('input', { type: 'checkbox', id: 'pol', style: 'width:auto;min-height:0' });
    const st = h('div', { 'aria-live': 'polite' });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Draft the letter');
    mount(back, h('h1', { style: 'font-size:1.6rem;margin-top:.5rem' }, 'Letter to your landlord'),
      a.letters.length ? h('div', { class: 'card' }, h('h3', {}, 'Your letters'), a.letters.map((l) => h('div', { class: 'item', style: 'padding:.5rem 0' }, h('a', { class: 'main', href: `#/a/${id}/letter/${l.id}` }, h('div', { class: 't' }, `Letter from ${fmtDate(l.createdAt)}`), h('div', { class: 's' }, `${l.saved ? 'Saved' : 'Draft'} · ${fmtDateTime(l.updatedAt)} · ${l.generatedBy === 'template' ? 'Standard template' : 'AI-polished'}`))))) : null,
      h('form', { class: 'card', onsubmit: async (e) => {
        e.preventDefault(); btn.disabled = true;
        st.replaceChildren(h('div', { class: 'callout info' }, h('span', { class: 'spinner' }), ' Drafting...'));
        try {
          const r = await api('POST', `/api/analyses/${id}/letters`, { senderName: nameIn.value, senderAddress: addrIn.value, polish: polish.checked });
          if (r.note) toast(r.note);
          location.hash = `#/a/${id}/letter/${r.letter.id}`;
        } catch (ex) { st.replaceChildren(errorBox(ex.message)); btn.disabled = false; }
      } },
      h('div', { class: 'stack' },
        h('p', { class: 'muted' }, 'A polite, specific information request that cites the sources used. It makes no accusations, and you decide whether to send it.'),
        h('div', {}, h('label', { class: 'f', for: 'sn' }, 'Your name ', h('span', { class: 'hint' }, '(optional)')), nameIn),
        h('div', {}, h('label', { class: 'f', for: 'sa' }, 'Your address ', h('span', { class: 'hint' }, '(optional)')), addrIn),
        state.config?.sponsors?.openai?.configured ? h('label', { class: 'f' }, h('span', { style: 'display:inline-flex;gap:.5rem;align-items:center' }, polish, 'Polish the wording with AI (facts and figures are locked)')) : null,
        st, btn)));
    return;
  }

  const letter = a.letters.find((l) => l.id === letterId);
  if (!letter) throw new ApiError(404, { error: { message: 'Letter not found' } });
  let saved = letter.body;
  const ta = h('textarea', { class: 'letter-box', 'aria-label': 'Letter text', spellcheck: 'true' }, letter.body);
  const dirty = h('span', { class: 'small muted' }, letter.saved ? 'Saved to your account' : 'Draft (not saved to your account yet)');
  ta.addEventListener('input', () => { dirty.textContent = ta.value === saved ? (letter.saved ? 'Saved to your account' : 'Draft (not saved to your account yet)') : 'Unsaved changes'; });
  const save = async (mark = true) => {
    const r = await api('PUT', `/api/letters/${letterId}`, { body: ta.value, saved: mark ? true : undefined });
    saved = r.letter.body; letter.saved = r.letter.saved;
    dirty.textContent = 'Saved to your account';
    return r;
  };
  mount(back, h('h1', { style: 'font-size:1.6rem;margin-top:.5rem' }, 'Review and edit your letter'),
    h('div', { class: 'callout info' }, 'Nothing has been sent. Edit freely, then copy or download it and send it yourself if you choose to.'),
    h('div', { class: 'card' }, ta, h('div', { style: 'margin-top:.5rem' }, dirty)),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary', onclick: async () => { try { await save(); toast('Saved to your account'); } catch (e) { toast(e.message, true); } } }, 'Save to my account'),
      h('button', { class: 'btn btn-ghost', onclick: async () => toast((await copyText(ta.value)) ? 'Copied to clipboard' : 'Copy failed. Select the text and copy manually.', false) }, 'Copy'),
      h('button', { class: 'btn btn-ghost', onclick: async () => {
        try {
          if (ta.value !== saved) await save(false);
          const res = await api('GET', `/api/letters/${letterId}/pdf`);
          download(await res.blob(), 'rentright-letter.pdf');
        } catch (e) { toast(e.message, true); }
      } }, 'Download PDF'),
      h('a', { class: 'btn btn-ghost', href: `#/a/${id}/letter` }, 'Regenerate / other letters'),
      h('button', { class: 'btn btn-danger', onclick: async () => {
        if (!confirm('Delete this letter?')) return;
        try { await api('DELETE', `/api/letters/${letterId}`); toast('Letter deleted'); location.hash = `#/a/${id}/letter`; } catch (e) { toast(e.message, true); }
      } }, 'Delete')),
  );
}

// ------------------------------------------------------------------ boot
async function boot() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
  try { state.config = await api('GET', '/api/config'); } catch { state.config = {}; }
  try { state.user = (await api('GET', '/api/me')).user; } catch { state.user = null; }
  route();
}
boot();
