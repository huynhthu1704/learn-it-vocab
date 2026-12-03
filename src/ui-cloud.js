/* ---------- cloud (Firebase): account, preferences, reports, admin, AI, personal lists ---------- */
let cloudUser = null, cloudAdmin = false, cloudMeta = null, cloudSaveT = null, cloudStatus = '';
// Feature flags (src/flags.mjs). Start from the last copy this browser saw so links don't flash, then use Firestore;
// a failed read, or no read started within 6 s (cloud.js failed), means every feature is on (REQ-006). Admins always
// see everything. Learners get the flags from meta/info, which the content load reads anyway.
// The fallback fires 6 s after start-up but never before the page's load event, so a cloud.js that is only slow
// still arrives and starts the read first (FLAGS.reading() in initCloud); one that fails lets the fallback run.
const afterLoad = (fn, ms) => setTimeout(() => { if (document.readyState === 'complete') fn(); else window.addEventListener('load', fn, { once: true }); }, ms);
const FLAGS = createFlagStore({ timer: afterLoad, cached: (() => { try { return JSON.parse(localStorage.getItem('itv-flags')); } catch (e) { return null; } })() });
const feat = name => isOn(FLAGS.get(), name, cloudAdmin);
const notAvailable = () => `<div class="card" style="padding:28px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px">${svg('flag', '#5B6475', 36, 1.8)}<h3 style="font-size:20px;margin:0">This feature is not available right now.</h3><a class="btn secondary sm" href="#home">Back to Home</a></div>`;
// Pages a switch can turn off, and their flag. Home, Browse words, My profile and Admin always stay on.
const GATED = { lists: 'ai', workplace: 'workplace', flashcards: 'flashcards', quiz: 'quiz' };
// Show a page, or only its not-available card when its switch is off. Returns whether the page is on.
function gateView(v) {
  const el = $('#v-' + v); if (!GATED[v] || !el) return true;
  const on = feat(GATED[v]);
  el.classList.toggle('feat-off', !on);
  if (!on && !el.querySelector(':scope > .feat-na')) el.insertAdjacentHTML('beforeend', `<div class="wrap feat-na">${notAvailable()}</div>`);
  return on;
}
const flagHide = (sel, off) => document.querySelectorAll(sel).forEach(el => el.classList.toggle('flag-off', off));
// Show or hide the flagged links and buttons; re-render the open page only when what it shows may have changed.
// Called with rerender only after start-up (from the flag store or sign-in), when currentView exists.
function applyFlags(rerender) {
  document.querySelectorAll('[data-nav="lists"]').forEach(a => { a.style.display = feat('ai') ? '' : 'none'; });
  for (const v of ['workplace', 'flashcards', 'quiz']) flagHide(`[data-nav="${v}"]`, !feat(v));
  Object.keys(GATED).forEach(gateView);
  const wp = feat('workplace'), fc = feat('flashcards'), qz = feat('quiz');
  flagHide('#wpSection', !wp);
  flagHide('#v-home .ctas a[href="#quiz"], #cPractice', !qz);
  flagHide('#ctaFlash, #cLearn', !fc); flagHide('#ctaBrowse', fc);
  flagHide('[data-needs="flashcards"]', !fc); flagHide('[data-needs="quiz"]', !qz); // result buttons drawn before the flags changed
  const lv = $('#lvGo'); if (lv) lv.setAttribute('href', fc ? '#flashcards' : '#browse');
  flagHide('#streakChip, #knownChip', !feat('chips'));
  updateDue();
  // Workplace English off: Flashcards and Quiz offer IT vocabulary only, and a Workplace English deck or quiz restarts.
  for (const id of ['#fcSource', '#qzSource']) {
    const sel = $(id), opt = sel.querySelector('option[value="corp"]');
    opt.hidden = opt.disabled = !wp;
    if (!wp && sel.value === 'corp') { sel.value = 'vocab'; if (id === '#qzSource') QZ = null; sel.onchange(); }
  }
  // An open word card redraws only when a part it gates changed (AI boxes, feedback row, report link), so focus,
  // open details and the related words are kept otherwise.
  const cardKey = ['ai', 'feedback', 'report'].map(feat).join(), cardChanged = cardKey !== applyFlags.cardKey; applyFlags.cardKey = cardKey;
  if (!rerender) return;
  if (cardChanged && $('#overlay').classList.contains('open')) openWord($('#modal').dataset.id);
  if (currentView === 'lists') renderLists(); else if (currentView === 'progress') renderAccount();
  else if (currentView === 'browse' || currentView === 'home') refreshVisible();
  else if (currentView === 'workplace') renderCorp();
  else if (currentView === 'flashcards' && FC && gateView('flashcards')) renderFC();
  else if (currentView === 'flashcards' || currentView === 'quiz') openPractice(currentView);
}
FLAGS.onChange((f, changed) => { try { localStorage.setItem('itv-flags', JSON.stringify(f)); } catch (e) {} applyFlags(changed); });
applyFlags(false);
// Until an admin syncs (old layout), fill in what the built-in data has and Firestore does not yet.
function mergeBuiltin(list, builtin, layout) {
  if ((layout || 1) >= 2) return builtin === BUILTIN_WORDS ? list.filter(o => !MERGED[o.id]) : list;
  list = list.filter(o => !MERGED[o.id]);
  const have = new Map(list.map(o => [o.id, o])), bi = new Map(builtin.map(o => [o.id, o]));
  const out = list.map(o => { const b = bi.get(o.id); if (!b) return o; const m = { ...o }; if (!m.f && b.f) m.f = b.f; if (b.r) m.r = [...new Set([...(m.r || []), ...b.r])]; return m; });
  for (const b of builtin) if (!have.has(b.id)) out.push(b);
  return out.sort((a, b) => a.id - b.id);
}
function applyContent(c) {
  WORDS = mergeBuiltin(c.words, BUILTIN_WORDS, c.meta.layout); CORP = mergeBuiltin(c.corp, BUILTIN_CORP, c.meta.layout); BY_ID = new Map(WORDS.map(w => [w.id, w])); cloudMeta = c.meta;
  fillTopics(); modalList = []; FC = null; QZ = null;
  refreshVisible(); renderFocus(); if (currentView === 'workplace') renderCorp();
}
const prefsPayload = () => ({ langs: S.langs, ui: S.ui, plain: S.plain, role: S.role, level: S.level || 0, levelPrompted: S.levelPrompted || 0, placement: S.placement || null, accent: S.accent, rate: S.rate, prefsAt: S.prefsAt || 0 });
const isMobile = () => matchMedia('(max-width: 760px)').matches;
// What the admin Insights page reads. No names or e-mails: learners are counted, not identified.
const progressPayload = () => ({ known: S.known, learning: S.learning, saved: S.saved, days: S.days, quizzes: S.quizzes, best: S.best, prefs: prefsPayload(),
  review: S.review || {}, ck: S.ck || {}, cl: S.cl || {}, stats: S.stats || {}, meta: { firstSeen: S.firstSeen || today(), lastSeen: today(), device: isMobile() ? 'mobile' : 'desktop', lists: S.listCount || 0, listWords: S.listWords || 0 } });
function queueCloudSave() {
  if (!cloudUser || !window.Cloud) return;
  clearTimeout(cloudSaveT);
  cloudSaveT = setTimeout(async () => { try { await Cloud.saveProgress(cloudUser.uid, progressPayload()); cloudStatus = 'Progress synced ' + new Date().toLocaleTimeString(); } catch (e) { cloudStatus = 'Could not sync progress: ' + e.message; } if (currentView === 'progress') renderAccount(); }, 1500);
}
// Add progress from another source (the cloud copy, or progress an older version saved in this browser) to S.
function mergeProgress(c) {
  migrateMerged(c);
  S.known = { ...(c.known || {}), ...S.known };
  S.learning = { ...(c.learning || {}), ...S.learning }; for (const k in S.known) delete S.learning[k];
  S.saved = { ...(c.saved || {}), ...S.saved };
  for (const [d, n] of Object.entries(c.days || {})) S.days[d] = Math.max(S.days[d] || 0, n);
  S.quizzes = Math.max(S.quizzes, c.quizzes || 0); S.best = Math.max(S.best, c.best || 0);
  const fs = (c.meta && c.meta.firstSeen) || c.firstSeen; if (fs && (!S.firstSeen || fs < S.firstSeen)) S.firstSeen = fs;
  if (c.stats && !S.stats) S.stats = c.stats;
  S.ck = { ...(c.ck || {}), ...(S.ck || {}) }; S.cl = { ...(c.cl || {}), ...(S.cl || {}) }; for (const k in S.ck) delete S.cl[k];
  if (c.review) S.review = { ...c.review, ...(S.review || {}) };
  S.review = S.review || {}; for (const id in S.review) if (!S.learning[id]) delete S.review[id];
  for (const id in S.learning) if (!S.review[id]) S.review[id] = { s: 0, d: today() }; // still-learning words without a review date are due now
}
async function syncProgress() {
  try {
    let legacy = null; try { legacy = JSON.parse(localStorage.getItem(LEGACY_STORE) || 'null'); } catch (e) {}
    if (legacy) mergeProgress(legacy);
    const c = await Cloud.loadProgress(cloudUser.uid);
    if (c) {
      mergeProgress(c);
      if (c.prefs && (c.prefs.prefsAt || 0) > (S.prefsAt || 0)) { Object.assign(S, c.prefs); applyLanguage(); }
    }
    if (!S.firstSeen) S.firstSeen = today();
    if (S.levelPending) { markLevelKnown(S.level); delete S.levelPending; } // level picked before signing in
    persistLocal(); updateChips(); updateDue();
    await Cloud.saveProgress(cloudUser.uid, progressPayload());
    if (legacy) { try { localStorage.removeItem(LEGACY_STORE); } catch (e) {} }
    cloudStatus = 'Progress synced with your account';
  } catch (e) { cloudStatus = 'Could not load your saved progress: ' + e.message; }
  refreshVisible();
}
const G_ICON = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z"/><path fill="#FBBC05" d="M10.6 28.6A14.6 14.6 0 0 1 9.5 24c0-1.6.3-3.2.8-4.6l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.8-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.4 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
async function doSignIn(btn) { try { await withButton(btn, () => Cloud.signIn()); } catch (e) { if (e.code !== 'auth/popup-closed-by-user') toast('Sign-in failed: ' + (e.code || e.message)); } }
const signInButton = (id, label = 'Sign in with Google') => `<button class="btn secondary" id="${id}">${G_ICON} ${label}</button>`;
function renderNavAccount() {
  const el = $('#navAccount'); const C = window.Cloud; if (!el) return;
  $('#navAdmin').style.display = cloudAdmin ? '' : 'none';
  if (!C || !C.enabled) { el.innerHTML = ''; return; }
  if (!cloudUser) { el.innerHTML = `<button class="gbtn" id="navSignIn" title="Sign in with Google" aria-label="Sign in with Google">${G_ICON}<span class="hide-sm">Sign in</span></button>`; $('#navSignIn').onclick = () => doSignIn($('#navSignIn')); return; }
  const u = cloudUser; const ini = (u.displayName || u.email || '?').trim()[0].toUpperCase();
  el.innerHTML = `<a class="avatar" href="#progress" title="${esc(u.displayName || u.email)}" data-notr>${u.photoURL ? `<img src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : ini}</a>`;
}
function renderAccount() {
  renderNavAccount();
  const el = $('#accountCard'); if (!el) return;
  const C = window.Cloud;
  if (!C || !C.enabled) { el.innerHTML = `<h3 style="font-size:20px;margin-bottom:6px">Account</h3><p style="color:var(--muted);margin:0">Cloud sync is not set up on this copy of the site, so progress is kept only until you close the page.</p>`; return; }
  if (!cloudUser) {
    el.innerHTML = `<h3 style="font-size:20px;margin-bottom:6px">Account</h3><p style="color:var(--muted);margin:0 0 14px">Sign in to save words, mark them as known or still learning, and get review reminders, on every device. ${feat('report') && feat('ai') ? 'You can also report mistakes and build your own word lists.' : feat('report') ? 'You can also report mistakes.' : feat('ai') ? 'You can also build your own word lists.' : ''}</p>${signInButton('signInBtn')}`;
    $('#signInBtn').onclick = () => doSignIn($('#signInBtn'));
    return;
  }
  const u = cloudUser;
  el.innerHTML = `<h3 style="font-size:20px;margin-bottom:6px">Account</h3>
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
      <div><span data-notr><b>${esc(u.displayName || u.email)}</b> <span style="color:var(--muted)">${esc(u.email || '')}</span></span>${cloudAdmin ? ' <span class="pill" style="background:#FEF3C7;color:#B45309">Admin</span>' : ''}
        <div class="hint" style="text-align:left;margin-top:4px">${esc(cloudStatus || 'Progress syncs automatically.')}</div>
</div>
      <div class="mrow">${cloudAdmin ? '<a class="btn primary sm" href="#admin">Open admin</a>' : ''}${feat('ai') ? '<a class="btn secondary sm" href="#lists">My word lists</a>' : ''}<button class="btn secondary sm" id="signOutBtn">Sign out</button></div></div>`;
  $('#signOutBtn').onclick = () => Cloud.logOut();
}

/* ---------- language preferences ---------- */
function setPrefs(patch) {
  Object.assign(S, patch); S.prefsAt = Date.now(); save(); applyLanguage();
  refreshVisible(); if (currentView === 'workplace') renderCorp(); if (currentView === 'lists') renderLists();
  if (currentView === 'flashcards' && FC && FC.queue.length) renderFC();
  if ($('#overlay').classList.contains('open')) openWord($('#modal').dataset.id);
}
const UI_OPTS = () => [['en', 'English only'], ...myLangs().map(l => [l, LANGS[l].name + ' only']), ...(myLangs().length ? [['multi', 'English + my languages']] : [])];
function langControls(prefix) {
  return `<div class="stack">
    <div><div style="font-weight:700;margin-bottom:8px">Show meanings and translations in</div>
      <div class="lchks">${Object.entries(LANGS).map(([k, L]) => `<label class="lchk ${myLangs().includes(k) ? 'on' : ''}"><input type="checkbox" data-${prefix}lang="${k}" ${myLangs().includes(k) ? 'checked' : ''}><span data-notr>${L.name}</span></label>`).join('')}</div></div>
    <div class="fgrid">
      <label class="fld">Website interface<select data-${prefix}ui>${UI_OPTS().map(([v, n]) => `<option value="${v}" ${S.ui === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="fld">My role<select data-${prefix}role><option value="">Choose your role</option>${Object.entries(ROLES).map(([k, R]) => `<option value="${k}" ${S.role === k ? 'selected' : ''}>${R.name}</option>`).join('')}</select></label>
      <div class="fld"><span>My level</span><div class="mrow"><select data-${prefix}level style="flex:1"><option value="">Not set</option>${Object.entries(LEVELS).map(([k, L]) => `<option value="${k}" ${String(S.level) === k ? 'selected' : ''}>${L.name}</option>`).join('')}</select><button class="btn secondary sm" data-leveltest type="button">Take the test</button></div></div>
      <label class="fld full">Plain-language explanations on word cards<select data-${prefix}plain><option value="auto" ${S.plain === 'auto' ? 'selected' : ''}>Automatic: on for HR, business, sales and managers</option><option value="on" ${S.plain === 'on' ? 'selected' : ''}>Always show</option><option value="off" ${S.plain === 'off' ? 'selected' : ''}>Only in the word details</option></select></label>
    </div></div>`;
}
function wireLangControls(root, prefix, after) {
  root.querySelectorAll(`[data-${prefix}lang]`).forEach(cb => cb.onchange = () => {
    const order = Object.keys(LANGS); const set = new Set(myLangs()); cb.checked ? set.add(cb.dataset[prefix + 'lang']) : set.delete(cb.dataset[prefix + 'lang']);
    const langs = [...myLangs().filter(l => set.has(l)), ...order.filter(l => set.has(l) && !myLangs().includes(l))];
    setPrefs({ langs, ui: S.ui !== 'en' && S.ui !== 'multi' && !langs.includes(S.ui) ? 'en' : S.ui }); after();
  });
  const sel = (k, f) => { const el = root.querySelector(`[data-${prefix}${k}]`); if (el) el.onchange = () => { setPrefs({ [f]: el.value }); after(); }; };
  sel('ui', 'ui'); sel('role', 'role'); sel('plain', 'plain');
  const lv = root.querySelector(`[data-${prefix}level]`); if (lv) lv.onchange = () => { if (lv.value) { $('#langPop').classList.remove('on'); finishLevel(+lv.value, 'chosen'); } };
  const lt = root.querySelector('[data-leveltest]'); if (lt) lt.onclick = () => { $('#langPop').classList.remove('on'); startLevelTest(); };
}
function renderLangCard() {
  const el = $('#langCard'); if (!el) return;
  el.innerHTML = `<h3 style="font-size:20px;margin-bottom:6px">${svg('globe', '#2563EB', 20, 2)} Languages</h3><p style="color:var(--muted);margin:0 0 14px">English is always shown. Pick any of Vietnamese, Korean and French: meanings, example translations, explanations and stories appear in each one, with its own listen button. ${cloudUser ? 'Saved to your account.' : 'Saved in this browser. Sign in to use them on every device.'}</p>${langControls('p')}`;
  wireLangControls(el, 'p', renderLangCard);
}
function renderLangBtn() { $('#navLang').innerHTML = svg('globe', '#1B1F2A', 16, 2) + `<span data-notr>${myLangs().length ? myLangs().map(l => LANGS[l].short).join('·') : 'EN'}</span>`; }
$('#navLang').onclick = e => { e.stopPropagation(); const p = $('#langPop'); p.classList.toggle('on'); if (p.classList.contains('on')) renderLangPop(); };
function renderLangPop() { const p = $('#langPop'); p.innerHTML = langControls('n') + '<div style="margin-top:12px;display:flex;justify-content:space-between;align-items:center"><a href="#progress" class="btn ghost sm">More settings</a><button class="btn primary sm" id="langDone">Done</button></div>'; wireLangControls(p, 'n', renderLangPop); $('#langDone').onclick = () => p.classList.remove('on'); }
document.addEventListener('click', e => { if (!e.target.closest('#langPop,#navLang')) $('#langPop').classList.remove('on'); });

/* ---------- interface translation (English → Vietnamese, Korean, French) ---------- */
// I18N maps an English interface string to [Vietnamese, Korean, French]. Numbers are written as {0}, {1}…
// Text inside elements marked data-notr (words, examples, names) is content and is never translated here.
const I18N = /*__I18N__*/{};
const LIDX = { vi: 0, ko: 1, fr: 2 };
const missingUI = new Set(); window.__missingUI = missingUI;
function trUI(en, lang) {
  const t = en.trim(); if (!t || !/[A-Za-z]/.test(t)) return null;
  const hit = I18N[t]; if (hit) return hit[LIDX[lang]] || null;
  const nums = []; const key = t.replace(/\d+(?::\d\d)+(?:\s?[AP]M)?|\d[\d,.]*%?/g, m => `{${nums.push(m) - 1}}`);
  const fill = s => s && s.replace(/\{(\d)\}/g, (m, i) => nums[i] ?? m);
  if (nums.length && I18N[key]) return fill(I18N[key][LIDX[lang]]);
  const m = key.match(/^(.*?)\s*\((\{\d\})\)$/); // "Agile & Scrum (45)"
  if (m && I18N[m[1]]) return fill(I18N[m[1]][LIDX[lang]] + ` (${m[2]})`);
  const m2 = key.match(/^(.+?):\s*(.+)$/); // "Level 1: Beginner"
  if (m2 && I18N[m2[1]] && I18N[m2[2]]) return fill(I18N[m2[1]][LIDX[lang]] + ': ' + I18N[m2[2]][LIDX[lang]]);
  const m3 = t.match(/^([^:]{3,40}:)\s+(.+)$/s); // "Could not save: <error>"
  if (m3 && I18N[m3[1]]) return I18N[m3[1]][LIDX[lang]] + ' ' + m3[2];
  if (key.includes(' · ')) { const parts = key.split(' · ').map(x => I18N[x] ? I18N[x][LIDX[lang]] : /^[\W\d{}]*$/.test(x) ? x : null); if (parts.every(x => x != null)) return fill(parts.join(' · ')); }
  missingUI.add(key); return null;
}
const uiTargets = () => S.ui === 'multi' ? myLangs() : LANGS[S.ui] ? [S.ui] : [];
const SKIP = 'script,style,code,svg,[data-notr],[data-tl],[data-i18n-html],.ipa,textarea,input';
function translateNode(n, targets, multi) {
  if (n.__en === undefined) n.__en = n.nodeValue;
  const en = n.__en, lead = en.match(/^\s*/)[0], trail = en.match(/\s*$/)[0];
  if (!targets.length) { if (n.nodeValue !== en) n.nodeValue = en; return; }
  const seen = new Set([en.trim()]);
  const trs = targets.map(l => [l, trUI(en, l)]).filter(([, t]) => t && !seen.has(t) && seen.add(t));
  if (!trs.length) return;
  const parent = n.parentNode;
  if (!multi) { n.nodeValue = lead + trs[0][1] + trail; return; }
  if (parent.nodeName === 'OPTION' || parent.nodeName === 'TITLE') { n.nodeValue = lead + en.trim() + ' / ' + trs.map(t => t[1]).join(' / ') + trail; return; }
  let ref = n;
  for (const [l, t] of trs) { const sp = document.createElement('span'); sp.className = 'tl'; sp.lang = l; sp.dataset.tl = ''; sp.textContent = t; parent.insertBefore(sp, ref.nextSibling); ref = sp; }
}
function translateAttrs(el, targets) {
  for (const a of ['placeholder', 'title', 'aria-label']) {
    if (!el.hasAttribute(a)) continue;
    el.__attrEn = el.__attrEn || {}; if (el.__attrEn[a] === undefined) el.__attrEn[a] = el.getAttribute(a);
    const en = el.__attrEn[a]; const t = targets.map(l => trUI(en, l)).filter(Boolean);
    el.setAttribute(a, t.length ? (S.ui === 'multi' ? [en, ...t].join(' / ') : t[0]) : en);
  }
}
function translateTree(root) {
  if (!root) return;
  if (root.nodeType === 3) { if (root.parentElement && !root.parentElement.closest(SKIP)) translateNode(root, uiTargets(), S.ui === 'multi'); return; }
  if (root.nodeType !== 1 || root.closest(SKIP)) return;
  const targets = uiTargets(), multi = S.ui === 'multi';
  root.querySelectorAll('[data-tl]').forEach(x => x.remove());
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeType === 1 ? (n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT });
  const texts = []; for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
  texts.forEach(n => translateNode(n, targets, multi));
  [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')].forEach(el => el.matches && !el.closest('[data-notr]') && translateAttrs(el, targets));
}
const uiObserver = new MutationObserver(recs => {
  uiObserver.disconnect();
  for (const r of recs) for (const n of r.addedNodes) if (n.isConnected && !(n.dataset && n.dataset.tl !== undefined)) translateTree(n);
  uiObserver.observe(document.body, { childList: true, subtree: true });
});
function translateHTML(el, targets) {
  if (el.__html === undefined) el.__html = el.innerHTML.trim();
  const hit = I18N[el.__html]; el.innerHTML = el.__html;
  if (!targets.length || !hit) return;
  if (S.ui !== 'multi') { el.innerHTML = hit[LIDX[targets[0]]]; return; }
  for (const l of targets) { const sp = document.createElement('span'); sp.className = 'tl'; sp.lang = l; sp.dataset.tl = ''; sp.innerHTML = hit[LIDX[l]]; el.appendChild(sp); }
}
function applyLanguage() {
  uiObserver.disconnect();
  document.querySelectorAll('[data-tl]').forEach(x => x.remove());
  translateTree(document.body);
  document.querySelectorAll('[data-i18n-html]').forEach(el => translateHTML(el, uiTargets()));
  document.documentElement.lang = LANGS[S.ui] ? S.ui : 'en';
  document.body.classList.toggle('ui-multi', S.ui === 'multi');
  renderLangBtn();
  uiObserver.observe(document.body, { childList: true, subtree: true });
}

/* ---------- small dialog (reports, confirmations) ---------- */
function openDlg(html) { $('#dlgBox').innerHTML = `<button class="close" data-dlgclose aria-label="Close">${svg('x', '#1B1F2A', 20, 2)}</button>` + html; $('#dlg').classList.add('open'); }
function closeDlg() { $('#dlg').classList.remove('open', 'center'); $('#dlgBox').classList.remove('wide', 'narrow'); $('#dlgBox').style.textAlign = ''; }
$('#dlg').addEventListener('click', e => { if (e.target === $('#dlg') || e.target.closest('[data-dlgclose]')) closeDlg(); });
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function setPath(o, p, v) { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach(k => { a[k] = { ...(a[k] || {}) }; a = a[k]; }); a[ks[ks.length - 1]] = v; return o; }
const findItem = (kind, id) => kind === 'corporate' ? CORP.find(c => c.id === id) : BY_ID.get(id);
const itemName = (kind, o) => kind === 'corporate' ? o.p : o.t;

/* ---------- first visit: pick your role ----------
   The role decides which words come first and whether word cards explain things in plain language. */
function openRolePicker(fromProfile) {
  openDlg(`<h3 style="font-size:24px">What do you do?</h3><p style="color:var(--muted);margin:0">Pick your role and we'll show the words you need first. You can change it any time in My profile.</p>
    <div class="rolepick">${Object.entries(ROLES).map(([k, R]) => `<button class="rp ${S.role === k ? 'on' : ''}" data-pickrole="${k}"><span class="itile" style="background:${R.t}">${svg(R.icon, R.c, 22, 2)}</span><span><b>${R.name}</b><small>${R.d}</small></span></button>`).join('')}</div>
    <div class="mrow" style="justify-content:space-between;align-items:center"><button class="btn ghost sm" id="rpSkip">${fromProfile ? 'Cancel' : 'Skip for now'}</button><span class="count">You can still browse every word.</span></div>`);
  $('#dlgBox').classList.add('wide');
  $('#dlgBox').querySelectorAll('[data-pickrole]').forEach(b => b.onclick = () => {
    const r = b.dataset.pickrole; S.rolePrompted = 1;
    setPrefs({ role: r }); if (typeof setFocusRole === 'function') setFocusRole(r);
    closeDlg(); toast('Done! Words for your role now come first.'); setTimeout(() => maybeAskLevel(), 400);
  });
  $('#rpSkip').onclick = () => { S.rolePrompted = 1; save(); closeDlg(); setTimeout(() => maybeAskLevel(), 400); };
}
// Ask once, on the first visit, unless a link already chose a role (e.g. #home?role=ba) or the visitor is on the admin page.
function maybeAskRole() {
  if (S.role || S.rolePrompted || S.focusRole) { if (!S.role && S.focusRole) { S.role = S.focusRole; save(); } setTimeout(maybeAskLevel, 1200); return; }
  setTimeout(() => FLAGS.when(() => { if (feat('prompts') && !S.role && !S.rolePrompted && currentView !== 'admin' && !$('#dlg').classList.contains('open') && !$('#overlay').classList.contains('open')) openRolePicker(); }), 1200);
}

/* ---------- level check: pick a level or take a 9-word test; Intermediate and Advanced mark Beginner words as known ---------- */
// Three words per level, chosen to be common to every IT role (tech and business), with one clear meaning each.
const LEVEL_TEST = [['deadline', 1], ['bug', 1], ['invoice', 1], ['scope creep', 2], ['rollback', 2], ['churn', 2], ['due diligence', 3], ['single point of failure', 3], ['vendor lock-in', 3]];
// Intermediate and Advanced learners already know the Beginner words.
function markLevelKnown(level) { let n = 0; if (level >= 2) for (const w of WORDS) if (w.l === 1 && !S.known[w.id] && !S.learning[w.id]) { S.known[w.id] = 1; n++; } return n; }
// Guests can't mark words: for them the level is remembered and the Beginner words are marked when they sign in.
function setUserLevel(level, how, score) {
  S.level = level; S.levelPrompted = 1; S.placement = { level, how, score: score ?? null, at: today() };
  let n = 0; if (isGuest()) S.levelPending = level >= 2 ? 1 : 0; else n = markLevelKnown(level);
  S.prefsAt = Date.now(); save();
  F.level = String(level); $('#fcLevel').value = String(level); $('#qzLevel').value = String(level); FC = null; QZ = null;
  syncFilterUI(); refreshVisible(); updateChips();
  return n;
}
function openLevelPicker() {
  openDlg(`<h3 style="font-size:24px">What's your IT English level?</h3><p style="color:var(--muted);margin:0">We'll start you at the right words. If you're Intermediate or Advanced, Beginner words are marked as known so you can skip them.</p>
    <div class="rolepick" style="grid-template-columns:1fr">${Object.entries(LEVELS).map(([k, L]) => `<button class="rp" data-picklevel="${k}"><span class="itile" style="background:${L.t}"><b style="color:${L.c};font-size:18px">${k}</b></span><span><b>${L.name}</b><small>${L.d}</small></span></button>`).join('')}
    <button class="rp" id="lvTest"><span class="itile" style="background:#FEF3C7">${svg('quality', '#B45309', 22, 2)}</span><span><b>Not sure? Take a 1-minute test</b><small>9 words, from easy to hard</small></span></button></div>
    <div class="mrow" style="justify-content:flex-start"><button class="btn ghost sm" id="lvSkip">Skip for now</button></div>`);
  $('#dlgBox').classList.add('narrow'); $('#dlgBox').style.textAlign = 'left';
  $('#dlgBox').querySelectorAll('[data-picklevel]').forEach(b => b.onclick = () => finishLevel(+b.dataset.picklevel, 'chosen'));
  $('#lvTest').onclick = startLevelTest;
  $('#lvSkip').onclick = () => { S.levelPrompted = 1; save(); closeDlg(); };
}
function finishLevel(level, how, score) {
  const n = setUserLevel(level, how, score);
  const L = LEVELS[level];
  openDlg(`<div class="invite"><span class="itile" style="background:${L.t};width:64px;height:64px;border-radius:18px;display:grid;place-items:center"><b style="color:${L.c};font-size:28px">${level}</b></span>
    <h3 style="font-size:24px;margin:0">${how === 'test' ? 'Your level:' : 'Level set:'} ${L.name}</h3>
    ${score != null ? `<p style="margin:0;color:var(--muted)"><span>You got</span> <b>${score}/${LEVEL_TEST.length}</b> <span>words right.</span></p>` : ''}
    <p style="margin:0;color:var(--muted)">${n ? `<b>${fmt(n)}</b> <span>Beginner words are marked as known. Unmark any word you're not sure about.</span>` : S.levelPending ? 'Sign in and the Beginner words will be marked as known, so you can skip them.' : 'Start with the words at this level. You can change your level any time in My profile.'}</p>
    <a class="btn primary lg" href="${feat('flashcards') ? '#flashcards' : '#browse'}" id="lvGo" style="width:100%">Start learning ${L.name} words</a></div>`);
  $('#dlg').classList.add('center'); $('#dlgBox').classList.add('narrow');
  $('#lvGo').onclick = () => closeDlg();
}
let LT = null;
function startLevelTest() {
  const pool = l => WORDS.filter(w => w.l === l && meaningOf(w));
  LT = { i: 0, right: { 1: 0, 2: 0, 3: 0 }, qs: LEVEL_TEST.map(([t, l]) => { const w = WORDS.find(x => x.t === t) || shuffle(pool(l))[0];
    const dis = shuffle(pool(w.l).filter(x => x.id !== w.id && meaningOf(x) !== meaningOf(w))).slice(0, 3);
    return { w, opts: shuffle([w, ...dis]) }; }) };
  renderLevelQ();
}
function renderLevelQ() {
  const q = LT.qs[LT.i];
  if (!q) {
    const r = LT.right, score = r[1] + r[2] + r[3];
    const level = r[3] >= 2 && r[2] >= 2 ? 3 : r[2] >= 2 && r[1] >= 2 ? 2 : 1;
    track('count', 'levelTests'); finishLevel(level, 'test', score); return;
  }
  const L = LEVELS[q.w.l];
  openDlg(`<div class="count">Question ${LT.i + 1} of ${LT.qs.length}</div><div class="progress"><i style="width:${LT.i / LT.qs.length * 100}%"></i></div>
    <h3 style="font-size:20px;margin:6px 0 0">What does this mean?</h3>
    <div data-notr style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><b style="font-size:28px">${esc(q.w.t)}</b>${spkBtn(q.w.t, L.c, L.t, 34)}</div>
    <div class="opts" data-notr>${q.opts.map(o => `<button class="opt" data-lt="${o.id}">${esc(meaningOf(o))}</button>`).join('')}</div>
    <button class="btn ghost sm" data-lt="0" style="align-self:flex-start">I don't know this word</button>`);
  $('#dlgBox').classList.add('narrow'); $('#dlgBox').style.textAlign = 'left';
  $('#dlgBox').querySelectorAll('[data-lt]').forEach(b => b.onclick = () => { if (+b.dataset.lt === q.w.id) LT.right[q.w.l]++; LT.i++; renderLevelQ(); });
}
function maybeAskLevel() {
  if (!FLAGS.known()) { FLAGS.when(maybeAskLevel); return; }
  if (!feat('prompts') || S.levelPrompted || S.level || currentView === 'admin') return;
  if ($('#dlg').classList.contains('open') || $('#overlay').classList.contains('open')) { setTimeout(maybeAskLevel, 1500); return; }
  openLevelPicker();
}

/* ---------- sign-in invitation: 5 seconds after arriving, once per visit, for visitors who are not signed in ---------- */
let signInAuthKnown = false;
function openSignInInvite(then) {
  openDlg(`<div class="invite">
    <div class="invite-mark">${$('.logo svg') ? $('.logo svg').outerHTML : ''}</div>
    <h3 style="font-size:24px;margin:0">Save your progress with Google</h3>
    <p style="color:var(--muted);margin:0">It's free and takes one click. Sign in and the words you learn follow you to every phone and computer.</p>
    <ul class="invite-list">
      <li>${svg('check', '#16A34A', 18, 2.5)}<span>Keep your known words, streak and saved words on every device</span></li>
      <li>${svg('check', '#16A34A', 18, 2.5)}<span>Get review reminders for the words you're still learning</span></li>
      ${feat('ai') ? `<li>${svg('check', '#16A34A', 18, 2.5)}<span>Build your own word lists from your notes and documents</span></li>` : ''}
      ${feat('report') ? `<li>${svg('check', '#16A34A', 18, 2.5)}<span>Report wrong meanings and help improve the site</span></li>` : ''}
    </ul>
    <button class="btn primary lg" id="inviteSignIn" style="width:100%">${G_ICON.replace('width="18" height="18"', 'width="20" height="20"')} Sign in with Google</button>
    <button class="btn ghost sm" id="inviteLater">Maybe later</button>
    <p class="hint" style="margin:0">We only use your Google name and e-mail to sign you in.</p></div>`);
  $('#dlg').classList.add('center'); $('#dlgBox').classList.add('narrow');
  try { sessionStorage.setItem('itv-invite', '1'); } catch (e) {} // counts as this visit's invitation, so the automatic one doesn't show again
  $('#inviteSignIn').onclick = async () => { await doSignIn($('#inviteSignIn')); if (cloudUser) { closeDlg(); toast('Welcome! Your progress is now saved to your account.'); if (typeof then === 'function') setTimeout(then, 300); } };
  $('#inviteLater').onclick = () => closeDlg();
}
function scheduleSignInInvite() {
  let shown = false; try { shown = sessionStorage.getItem('itv-invite') === '1'; } catch (e) {}
  if (shown || !window.Cloud || !Cloud.enabled) return;
  const tryShow = () => {
    let seen = false; try { seen = sessionStorage.getItem('itv-invite') === '1'; } catch (e) {}
    if (cloudUser || seen || currentView === 'admin' || (FLAGS.known() && !feat('prompts'))) return; // switched off (Admin → Features), signed in, or already invited this visit (e.g. after clicking ★)
    if (!signInAuthKnown || !FLAGS.known() || $('#dlg').classList.contains('open') || $('#overlay').classList.contains('open')) { setTimeout(tryShow, 2000); return; } // wait for the role picker or a word card to close
    openSignInInvite();
  };
  setTimeout(tryShow, 5000);
}

/* ---------- report a problem ---------- */
const REPORT_FIELDS = {
  words: [['v', 'Vietnamese meaning'], ['d', 'English definition'], ['k', 'Korean meaning'], ['f', 'French meaning'], ['e', 'Example sentence'], ['x.vi', 'Example in Vietnamese'], ['x.ko', 'Example in Korean'], ['x.fr', 'Example in French'], ['s.en', 'Plain explanation'], ['i', 'Pronunciation (IPA)'], ['p', 'Part of speech'], ['other', 'Something else']],
  corporate: [['v', 'Vietnamese meaning'], ['d', 'English meaning'], ['k', 'Korean meaning'], ['f', 'French meaning'], ['ctx', 'When to use'], ['ex', 'Example'], ['x.vi', 'Example in Vietnamese'], ['av', 'Avoid'], ['other', 'Something else']],
};
const fieldLabel = (kind, f) => (REPORT_FIELDS[kind].find(x => x[0] === f) || EDIT_FIELDS[kind].find(x => x[0] === f) || [f, f])[1];
function openReport(kind, id) {
  const o = findItem(kind, id); if (!o) return;
  if (!window.Cloud || !Cloud.enabled) { toast('Reports need the online version of the site.'); return; }
  if (!cloudUser) {
    openDlg(`<h3 style="font-size:22px">Report a problem</h3><p style="color:var(--muted);margin:0">Sign in first, so we can tell you when your correction is reviewed.</p>${signInButton('dlgSignIn')}`);
    $('#dlgSignIn').onclick = async () => { await doSignIn($('#dlgSignIn')); if (cloudUser) openReport(kind, id); };
    return;
  }
  const first = myLangs()[0] ? LANGS[myLangs()[0]].key : 'd';
  openDlg(`<h3 style="font-size:22px">Report a problem</h3><p style="margin:0;color:var(--muted)"><span>Word:</span> <b data-notr>${esc(itemName(kind, o))}</b></p>
    <label class="fld">What is wrong?<select id="rpField">${REPORT_FIELDS[kind].map(([k, n]) => `<option value="${k}" ${k === first ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="fld"><span>It says now</span><div id="rpCur" class="log" data-notr style="font-family:inherit;font-size:14px"></div></div>
    <label class="fld">Your correction<textarea id="rpSug" placeholder="Write the correct text"></textarea></label>
    <label class="fld">Why? (optional)<textarea id="rpNote" placeholder="For example: in Agile, this means a team of teams, not a train" style="min-height:56px"></textarea></label>
    <div class="mrow" style="justify-content:flex-end"><button class="btn secondary" data-dlgclose>Cancel</button><button class="btn primary" id="rpSend">Send for review</button></div>`);
  const cur = () => { const f = $('#rpField').value; const v = f === 'other' ? '' : getPath(o, f); $('#rpCur').textContent = v ? String(v) : '(empty)'; if (f !== 'other' && !$('#rpSug').dataset.touched) $('#rpSug').value = v || ''; };
  $('#rpField').onchange = cur; $('#rpSug').oninput = () => { $('#rpSug').dataset.touched = 1; }; cur();
  $('#rpSend').onclick = () => withButton($('#rpSend'), async () => {
    const field = $('#rpField').value, suggestion = $('#rpSug').value.trim(), note = $('#rpNote').value.trim();
    const current = field === 'other' ? '' : String(getPath(o, field) || '');
    if (!suggestion || (suggestion === current && !note)) { toast('Write your correction first.'); return; }
    try { await Cloud.submitReport({ kind, itemId: o.id, term: itemName(kind, o), field, current, suggestion, note }); closeDlg(); toast('Thank you! An admin will review your correction.'); }
    catch (e) { toast('Could not send: ' + (e.code || e.message)); }
  });
}

/* ---------- admin ---------- */
const EDIT_FIELDS = {
  words: [['t', 'Term'], ['a', 'Full form (if the term is an abbreviation)'], ['p', 'Part of speech'], ['i', 'Pronunciation (IPA)'], ['ai', 'Full form IPA'], ['l', 'Level', 'level'], ['c', 'Topic', 'topic'], ['r', 'Roles', 'roles'],
    ['d', 'English definition', 'area'], ['v', 'Vietnamese meaning'], ['k', 'Korean meaning'], ['f', 'French meaning'],
    ['e', 'Example (English)', 'area'], ['x.vi', 'Example in Vietnamese', 'area'], ['x.ko', 'Example in Korean', 'area'], ['x.fr', 'Example in French', 'area'],
    ['s.en', 'Plain explanation (English)', 'area'], ['s.vi', 'Plain explanation (Vietnamese)', 'area'], ['s.ko', 'Plain explanation (Korean)', 'area'], ['s.fr', 'Plain explanation (French)', 'area'],
    ['st.en', 'Story (English)', 'area'], ['st.vi', 'Story (Vietnamese)', 'area'], ['st.ko', 'Story (Korean)', 'area'], ['st.fr', 'Story (French)', 'area']],
  corporate: [['p', 'Phrase'], ['type', 'Type', 'type'], ['cat', 'Category', 'cat'], ['tone', 'Tone', 'tone'],
    ['d', 'English meaning', 'area'], ['v', 'Vietnamese meaning'], ['k', 'Korean meaning'], ['f', 'French meaning'],
    ['ctx', 'When to use', 'area'], ['ct.vi', 'When to use (Vietnamese)', 'area'], ['ct.ko', 'When to use (Korean)', 'area'], ['ct.fr', 'When to use (French)', 'area'],
    ['ex', 'Example', 'area'], ['x.vi', 'Example in Vietnamese', 'area'], ['x.ko', 'Example in Korean', 'area'], ['x.fr', 'Example in French', 'area'], ['av', 'Avoid', 'area']],
};
const ADM = { tab: 'insights', kind: 'words', editId: null, q: '', repStatus: 'open', reports: null, fromReport: null, run: null, log: [] };
function admItems(kind) { return kind === 'corporate' ? CORP : WORDS; }
function replaceLocal(kind, item) {
  if (kind === 'corporate') { const i = CORP.findIndex(c => c.id === item.id); if (i >= 0) CORP[i] = item; else CORP.push(item); }
  else { const i = WORDS.findIndex(w => w.id === item.id); if (i >= 0) WORDS[i] = item; else { WORDS.push(item); } BY_ID.set(item.id, item); }
}
// Admin edits go to Firestore; the built-in copy is used until the first sync, so sync first.
function needsSync() { return !cloudMeta || (cloudMeta.layout || 1) < 2; }
function renderAdmin() {
  const area = $('#adminArea');
  if (!window.Cloud || !Cloud.enabled) { area.innerHTML = '<p>Firebase is not set up on this copy of the site.</p>'; $('#adminTabs').innerHTML = ''; return; }
  if (!cloudUser) { area.innerHTML = `<div class="card" style="padding:24px"><p style="margin-top:0">Sign in with an admin account.</p>${signInButton('admSignIn')}</div>`; $('#admSignIn').onclick = () => doSignIn($('#admSignIn')); $('#adminTabs').innerHTML = ''; return; }
  if (!cloudAdmin) { area.innerHTML = `<div class="card" style="padding:24px"><p style="margin:0">This account is not an admin. To make it one, add a document with this user ID in the <b>admins</b> collection in the Firebase console: <code>${esc(cloudUser.uid)}</code></p></div>`; $('#adminTabs').innerHTML = ''; return; }
  const open = ADM.reports && ADM.repStatus === 'open' ? ADM.reports.length : null;
  $('#adminTabs').innerHTML = [['insights', 'Insights'], ['reports', 'Reports' + (open ? ` (${open})` : '')], ['edit', 'Edit words'], ['ai', 'AI tools'], ['content', 'Content & sync'], ['features', 'Features']].map(([k, n]) => `<button data-atab="${k}" class="${ADM.tab === k ? 'on' : ''}">${n}</button>`).join('');
  $('#adminTabs').onclick = e => { const b = e.target.closest('[data-atab]'); if (b) { ADM.tab = b.dataset.atab; if (ADM.tab === 'features' && !ADM.flagSaving) ADM.flags = null; renderAdmin(); } };
  const warn = needsSync() ? `<div class="avoid" style="margin-bottom:16px">${svg('flag', '#DC2626', 18, 2)}<div><b>One-time step:</b> open <b>Content & sync</b> and click <b>Sync built-in words to Firestore</b> before editing, so every word (now ${fmt(BUILTIN_WORDS.length)}) is in the database.</div></div>` : '';
  area.innerHTML = warn + '<div id="admBody"></div>';
  ({ insights: admInsights, reports: admReports, edit: admEdit, ai: admAI, content: admContent, features: admFeatures })[ADM.tab]($('#admBody'));
}
async function admReports(el) {
  el.innerHTML = `<div class="frow" style="margin-bottom:16px"><div class="seg" id="repSeg">${segHTML([['open', 'Waiting'], ['accepted', 'Accepted'], ['rejected', 'Rejected']], ADM.repStatus, 'rs')}</div><button class="btn ghost sm" id="repReload">Refresh</button></div><div class="stack" id="repList"><div class="hint"><span class="spinner sm"></span> Loading reports…</div></div>`;
  $('#repSeg').onclick = e => { const b = e.target.closest('[data-rs]'); if (b) { ADM.repStatus = b.dataset.rs; ADM.reports = null; renderAdmin(); } };
  $('#repReload').onclick = () => { ADM.reports = null; renderAdmin(); };
  if (!ADM.reports) { try { loading(true); ADM.reports = await Cloud.listReports(ADM.repStatus); } catch (e) { $('#repList').innerHTML = `<p>Could not load reports: ${esc(e.code || e.message)}</p>`; return; } finally { loading(false); } if (ADM.tab === 'reports') renderAdmin(); return; }
  const list = ADM.reports;
  if (!list.length) { $('#repList').innerHTML = `<div class="empty" style="padding:30px 0">No reports here.</div>`; return; }
  $('#repList').innerHTML = list.map(r => {
    const kind = r.kind || 'words'; const o = findItem(kind, r.itemId); const now = o && r.field !== 'other' ? getPath(o, r.field) : '';
    return `<div class="rep" data-rid="${r.id}">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><b data-notr style="font-size:18px">${esc(r.term || '')}</b> <span class="pill" style="background:var(--bg);color:var(--muted)">${esc(fieldLabel(kind, r.field))}</span></div><span class="count" data-notr>${esc(r.name || r.email || '')}${r.createdAt ? ' · ' + r.createdAt.toLocaleDateString() : ''}</span></div>
      <div class="cmp"><div><b>Now</b><span data-notr>${esc(now || r.current || '(empty)')}</span></div><div style="background:#ECFDF3"><b>Suggested</b><span data-notr>${esc(r.suggestion)}</span></div></div>
      ${r.note ? `<div style="font-size:14px"><b>Note:</b> <span data-notr>${esc(r.note)}</span></div>` : ''}
      ${ADM.repStatus === 'open' ? `<div class="mrow">${r.field !== 'other' && o ? `<button class="btn primary sm" data-racc="${r.id}">${svg('check', '#fff', 16, 2.5)} Accept suggestion</button>` : ''}${o ? `<button class="btn secondary sm" data-redit="${r.id}">${svg('edit', '#1B1F2A', 16, 2)} Edit before accepting</button>` : ''}<button class="btn ghost sm" data-rrej="${r.id}" style="color:var(--red)">Reject</button></div>` : `<div class="hint" style="text-align:left">${esc(r.status)}${r.reviewedBy ? ' by ' + esc(r.reviewedBy) : ''}</div>`}
    </div>`;
  }).join('');
  $('#repList').onclick = async e => {
    const b = e.target.closest('[data-racc],[data-redit],[data-rrej]'); if (!b) return;
    const r = list.find(x => x.id === (b.dataset.racc || b.dataset.redit || b.dataset.rrej)); const kind = r.kind || 'words';
    if (b.dataset.redit) { ADM.tab = 'edit'; ADM.kind = kind; ADM.editId = r.itemId; ADM.fromReport = r.id; renderAdmin(); return; }
    await withButton(b, async () => {
      try {
        if (b.dataset.racc) {
          if (needsSync()) { toast('Sync built-in words to Firestore first (Content & sync).'); return; }
          const item = setPath(structuredClone(findItem(kind, r.itemId)), r.field, r.suggestion);
          await Cloud.saveItems(kind, [item], { edited: true }); replaceLocal(kind, item);
          await Cloud.updateReport(r.id, { status: 'accepted', applied: r.suggestion }); toast('Correction published.');
        } else { await Cloud.updateReport(r.id, { status: 'rejected' }); toast('Report rejected.'); }
        ADM.reports = list.filter(x => x.id !== r.id); renderAdmin();
      } catch (err) { toast('Failed: ' + (err.code || err.message)); }
    });
  };
}
function fieldInput(kind, [k, label, type], o) {
  const v = getPath(o, k); const id = 'ef_' + k.replace('.', '_');
  const opts = (pairs, cur) => pairs.map(([val, n]) => `<option value="${val}" ${String(cur) === String(val) ? 'selected' : ''}>${esc(n)}</option>`).join('');
  let input;
  if (type === 'area') input = `<textarea id="${id}" data-f="${k}" data-notr>${esc(v || '')}</textarea>`;
  else if (type === 'level') input = `<select id="${id}" data-f="${k}" data-num>${opts(Object.entries(LEVELS).map(([n, L]) => [n, L.name]), v)}</select>`;
  else if (type === 'topic') input = `<select id="${id}" data-f="${k}">${opts(Object.entries(TOPIC_NAMES), v)}</select>`;
  else if (type === 'type') input = `<select id="${id}" data-f="${k}">${opts(Object.entries(TYPES), v)}</select>`;
  else if (type === 'cat') input = `<select id="${id}" data-f="${k}">${opts(Object.entries(CATS).map(([c, C]) => [c, C.n]), v)}</select>`;
  else if (type === 'tone') input = `<select id="${id}" data-f="${k}">${opts([['formal', 'Formal'], ['neutral', 'Neutral'], ['casual', 'Casual']], v)}</select>`;
  else if (type === 'roles') return `<div class="fld full"><span>${label}</span><div class="lchks">${Object.entries(ROLES).map(([r, R]) => `<label class="lchk ${(v || []).includes(r) ? 'on' : ''}" style="padding:6px 10px;font-size:13px"><input type="checkbox" data-role="${r}" ${(v || []).includes(r) ? 'checked' : ''}>${R.short}</label>`).join('')}</div></div>`;
  else input = `<input id="${id}" data-f="${k}" value="${esc(v || '')}" data-notr>`;
  return `<label class="fld ${type === 'area' || k === 'd' ? 'full' : ''}">${label}${input}</label>`;
}
function admEdit(el) {
  const kind = ADM.kind; const items = admItems(kind);
  const q = norm(ADM.q.trim());
  const res = (q ? items.filter(o => norm(itemName(kind, o)).includes(q) || norm(o.v || '').includes(q)) : items.slice(0, 0)).slice(0, 60);
  const o = ADM.editId != null ? (findItem(kind, ADM.editId) || ADM.draft) : null;
  el.innerHTML = `<div style="display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:20px" class="admgrid">
    <div class="stack">
      <div class="seg" id="ekSeg">${segHTML([['words', 'Words'], ['corporate', 'Workplace English']], kind, 'ek')}</div>
      <label class="search"><span data-icon="search" data-c="#5B6475" data-s="18"></span><input id="eq" type="search" placeholder="Find a word to edit" value="${esc(ADM.q)}" autocomplete="off"></label>
      <div class="pickrow" id="ePick" data-notr>${res.map(x => `<button data-eid="${x.id}" class="${o && x.id === o.id ? 'on' : ''}"><span>${esc(itemName(kind, x))}</span><span class="count">#${x.id}</span></button>`).join('') || `<div class="hint">${q ? 'No match.' : 'Type to search.'}</div>`}</div>
      <button class="btn secondary sm" id="eNew">+ Add a new ${kind === 'corporate' ? 'item' : 'word'}</button>
    </div>
    <div id="eForm">${o ? '' : '<div class="card" style="padding:24px;color:var(--muted)">Pick a word on the left, or open any word card and click “Edit this word”.</div>'}</div></div>`;
  hydrateIcons(el);
  $('#ekSeg').onclick = e => { const b = e.target.closest('[data-ek]'); if (b) { ADM.kind = b.dataset.ek; ADM.editId = null; renderAdmin(); } };
  let t; $('#eq').oninput = e => { clearTimeout(t); t = setTimeout(() => { ADM.q = e.target.value; renderAdmin(); setTimeout(() => { const i = $('#eq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 200); };
  $('#ePick').onclick = e => { const b = e.target.closest('[data-eid]'); if (b) { ADM.editId = +b.dataset.eid; ADM.draft = null; renderAdmin(); } };
  $('#eNew').onclick = () => { const id = Math.max(0, ...items.map(x => x.id), ...(kind === 'words' ? BUILTIN_WORDS : BUILTIN_CORP).map(x => x.id)) + 1; ADM.draft = kind === 'words' ? { id, t: '', p: 'n', i: '', l: 1, c: 'code', r: ['dev'], d: '', v: '', k: '', f: '', e: '' } : { id, p: '', type: 'expr', cat: 'meetings', tone: 'neutral', d: '', v: '', k: '', f: '', ctx: '', ex: '', av: '' }; ADM.editId = id; renderAdmin(); };
  if (!o) return;
  const form = $('#eForm');
  form.innerHTML = `<div class="card" style="padding:22px">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px"><h3 style="font-size:22px" data-notr>${esc(itemName(kind, o) || 'New item')} <span class="count">#${o.id}</span></h3>
      <div class="mrow"><button class="btn secondary sm" id="eAI">${svg('sparkle', '#7C3AED', 16, 2)} AI: fill empty fields</button>${kind === 'words' && findItem(kind, o.id) ? `<button class="btn ghost sm" data-open="${o.id}">Preview</button>` : ''}</div></div>
    ${ADM.fromReport ? `<div class="plain" style="margin-bottom:12px">Saving will also mark the report as accepted.</div>` : ''}
    <div class="fgrid">${EDIT_FIELDS[kind].map(f => fieldInput(kind, f, o)).join('')}</div>
    <div class="mrow" style="margin-top:18px;justify-content:flex-end"><button class="btn primary" id="eSave">Save and publish</button></div></div>`;
  form.querySelectorAll('.lchk input').forEach(cb => cb.onchange = () => cb.parentElement.classList.toggle('on', cb.checked));
  const collect = () => {
    const item = structuredClone(o);
    form.querySelectorAll('[data-f]').forEach(inp => { const v = inp.dataset.num !== undefined ? +inp.value : inp.value.trim(); if (v !== '' || getPath(item, inp.dataset.f) !== undefined) setPath(item, inp.dataset.f, v); });
    if (kind === 'words') item.r = [...form.querySelectorAll('[data-role]:checked')].map(c => c.dataset.role);
    return item;
  };
  $('#eSave').onclick = () => withButton($('#eSave'), async () => {
    const item = collect();
    if (!itemName(kind, item)) { toast('The term cannot be empty.'); return; }
    if (needsSync()) { toast('Sync built-in words to Firestore first (Content & sync).'); return; }
    try {
      await Cloud.saveItems(kind, [item], { edited: true }); replaceLocal(kind, item); ADM.draft = null;
      if (ADM.fromReport) { await Cloud.updateReport(ADM.fromReport, { status: 'accepted', applied: 'edited' }); ADM.fromReport = null; ADM.reports = null; }
      toast('Saved and published.'); renderAdmin();
    } catch (e) { toast('Save failed: ' + (e.code || e.message)); }
  });
  $('#eAI').onclick = () => withButton($('#eAI'), async () => {
    try {
      const item = collect(); const before = JSON.stringify(item);
      await aiFillItem(kind, item);
      if (JSON.stringify(item) === before) { toast('Nothing to fill: all fields have text.'); return; }
      form.querySelectorAll('[data-f]').forEach(inp => { const v = getPath(item, inp.dataset.f); if (v !== undefined && !inp.value) inp.value = v; });
      toast('AI filled the empty fields. Check them, then save.');
    } catch (e) { toast(aiError(e)); }
  });
}

/* ---------- AI (Gemini through Firebase AI Logic) ---------- */
function aiError(e) {
  const m = String(e.code || '') + ' ' + String(e.message || e);
  const raw = ' (' + m.replace(/Error fetching from \S+:/, '').trim().slice(0, 220) + ')';
  if (/App Check/i.test(m)) return 'AI is blocked by App Check: Firebase console → App Check → APIs → Firebase AI Logic is “Enforced” but the site has no App Check key. Set it to Unenforced.' + raw;
  if (/api-not-enabled|SERVICE_DISABLED|has not been used in project|API has not been enabled/i.test(m)) return 'AI is not turned on yet: Firebase console → AI Logic → Get started → Gemini Developer API.' + raw;
  if (/quota|\[429|RESOURCE_EXHAUSTED/i.test(m)) return 'AI limit reached for now. Wait a minute and try again.' + raw;
  if (/billing|FAILED_PRECONDITION/i.test(m)) return 'This AI model needs billing on the Firebase project (Blaze plan).' + raw;
  if (/no longer available|\[404/i.test(m)) return 'The AI model is not available. Reload the page (Ctrl+Shift+R) to get the latest version of the site.' + raw;
  return 'AI error' + raw;
}
const COMPLEX_TOPICS = ['architecture', 'cloud', 'security', 'data', 'ai', 'agile', 'release', 'process', 'performance', 'network', 'business', 'money'];
const isComplex = w => w.l === 3 || (w.l === 2 && COMPLEX_TOPICS.includes(w.c)) || /\s/.test(w.t) && w.l >= 2;
const AUDIENCE = 'an English vocabulary website for people who work in IT in Vietnam and Korea: students, developers, testers, BAs, PMs, HR, sales and managers';
const NAMES = 'Use names like Minh, Lan, Tuấn, Ji-woo, Min-jun or Sophie.';
const LANG_RULE = 'Vietnamese (vi), Korean (ko) and French (fr) must sound natural, like a colleague talking. Keep IT words that professionals normally say in English (API, sprint, deploy, backlog) in English inside the translation when that is how people really talk.';
const AI_TASKS = {
  meanings: { kind: 'words', label: 'Missing meanings', desc: 'Writes any empty English definition and Vietnamese, Korean or French meaning.', batch: 25,
    need: w => !w.d || !w.v || !w.k || !w.f,
    prompt: l => `You write short dictionary entries for ${AUDIENCE}. For each term give a simple English definition (en, max 20 words) and short meanings in Vietnamese (vi), Korean (ko) and French (fr). ${LANG_RULE}\nReturn JSON: [{"id": number, "en": string, "vi": string, "ko": string, "fr": string}].\nItems: ${JSON.stringify(l.map(w => ({ id: w.id, term: w.t, partOfSpeech: w.p, topic: TOPIC_NAMES[w.c], example: w.e, en: w.d || undefined })))}`,
    apply: (w, r) => { const p = {}; if (!w.d && r.en) p.d = r.en; if (!w.v && r.vi) p.v = r.vi; if (!w.k && r.ko) p.k = r.ko; if (!w.f && r.fr) p.f = r.fr; return p; } },
  examples: { kind: 'words', label: 'Translate examples', desc: 'Translates every English example sentence into Vietnamese, Korean and French, so each gets its own listen button.', batch: 30,
    need: w => w.e && !(w.x && w.x.vi && w.x.ko && w.x.fr),
    prompt: l => `Translate each English example sentence from ${AUDIENCE}. ${LANG_RULE}\nReturn JSON: [{"id": number, "vi": string, "ko": string, "fr": string}].\nItems: ${JSON.stringify(l.map(w => ({ id: w.id, term: w.t, example: w.e })))}`,
    apply: (w, r) => ({ x: { ...(w.x || {}), ...(r.vi ? { vi: r.vi } : {}), ...(r.ko ? { ko: r.ko } : {}), ...(r.fr ? { fr: r.fr } : {}) } }) },
  plain: { kind: 'words', label: 'Plain-language explanations', desc: 'Explains each word in everyday language for people without a tech background, in all four languages.', batch: 20,
    need: w => !(w.s && w.s.en && w.s.vi && w.s.ko && w.s.fr),
    prompt: l => `Explain each IT term for someone with no technical background (HR, sales, managers) on ${AUDIENCE}. Use 1 or 2 short sentences in everyday language, with a simple comparison from daily life when it helps. No jargon. Then give the same explanation in Vietnamese, Korean and French. ${LANG_RULE}\nReturn JSON: [{"id": number, "en": string, "vi": string, "ko": string, "fr": string}].\nItems: ${JSON.stringify(l.map(w => ({ id: w.id, term: w.t, definition: w.d })))}`,
    apply: (w, r) => ({ s: { en: r.en, vi: r.vi, ko: r.ko, fr: r.fr } }) },
  story: { kind: 'words', label: 'Stories for complex words', desc: 'Writes a short real-life story (about 80 words) for advanced and complex words, in all four languages.', batch: 6,
    need: w => isComplex(w) && !(w.st && w.st.en),
    prompt: l => `For each complex IT term, write a short, concrete story (60 to 90 words, English) set in a software company that shows what the term means and why it matters. ${NAMES} Use the term naturally at least once. Then translate the story into Vietnamese, Korean and French. ${LANG_RULE}\nReturn JSON: [{"id": number, "en": string, "vi": string, "ko": string, "fr": string}].\nItems: ${JSON.stringify(l.map(w => ({ id: w.id, term: w.t, definition: w.d })))}`,
    apply: (w, r) => ({ st: { en: r.en, vi: r.vi, ko: r.ko, fr: r.fr } }) },
  corp: { kind: 'corporate', label: 'Translate Workplace English', desc: 'Translates “When to use” and the example of each Workplace English item.', batch: 20,
    need: c => !(c.x && c.x.vi && c.x.ko && c.x.fr && c.ct && c.ct.vi && c.ct.ko && c.ct.fr),
    prompt: l => `Translate the "whenToUse" note and the "example" of each workplace English phrase from ${AUDIENCE}. Keep the English phrase itself in English inside the example translation. ${LANG_RULE}\nReturn JSON: [{"id": number, "whenToUse": {"vi": string, "ko": string, "fr": string}, "example": {"vi": string, "ko": string, "fr": string}}].\nItems: ${JSON.stringify(l.map(c => ({ id: c.id, phrase: c.p, whenToUse: c.ctx, example: c.ex })))}`,
    apply: (c, r) => ({ ct: { ...(c.ct || {}), ...(r.whenToUse || {}) }, x: { ...(c.x || {}), ...(r.example || {}) } }) },
};
async function aiRunBatch(task, list) {
  const T = AI_TASKS[task];
  const out = await Cloud.aiJSON(T.prompt(list));
  const arr = Array.isArray(out) ? out : out.items || out.results || [];
  const patches = [];
  for (const r of arr) { const o = list.find(x => x.id === +r.id); if (!o) continue; const p = T.apply(o, r); if (p && Object.keys(p).length) patches.push({ o, p }); }
  return patches;
}
async function aiFillItem(kind, item) {
  for (const [k, T] of Object.entries(AI_TASKS)) {
    if (T.kind !== kind || !T.need(item)) continue;
    if (k === 'story' && !isComplex(item) && item.st) continue;
    const patches = await aiRunBatch(k, [item]);
    for (const { p } of patches) for (const [f, v] of Object.entries(p)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) { item[f] = { ...(item[f] || {}) }; for (const [l, t] of Object.entries(v)) if (!item[f][l] && t) item[f][l] = t; }
      else if (!item[f] && v) item[f] = v;
    }
  }
}
function admAI(el) {
  const counts = Object.fromEntries(Object.entries(AI_TASKS).map(([k, T]) => [k, admItems(T.kind).filter(T.need).length]));
  const running = ADM.run;
  el.innerHTML = `<p style="color:var(--muted);margin-top:0">AI writes the text; you stay in control: every result can be checked and corrected in <b>Edit words</b>, and learners can report mistakes. Runs save as they go, so you can stop at any time. On the free Gemini plan each batch can take 1–3 minutes: keep this tab open while it runs.</p>
    <div class="agrid">${Object.entries(AI_TASKS).map(([k, T]) => `<div class="aitool"><h4>${svg('sparkle', '#7C3AED', 18, 2)} ${T.label}</h4><p>${T.desc}</p>
      <div class="count"><span>${fmt(counts[k])}</span> <span>still to do</span></div>
      <div class="mrow"><select class="sel" data-n="${k}">${[10, 50, 200, 1000, 5000].map(n => `<option value="${n}">${n === 5000 ? 'All' : 'Next ' + n}</option>`).join('')}</select><button class="btn primary sm" data-run="${k}" ${running || !counts[k] ? 'disabled' : ''}>Run</button></div></div>`).join('')}</div>
    <div class="card" style="padding:16px;margin-top:18px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><b>${running ? `<span class="spinner sm"></span> ${AI_TASKS[running.task].label}: ${running.done} / ${running.total}` : 'Activity'}</b>${running ? '<button class="btn secondary sm" id="aiStop">Stop</button>' : ''}</div>
      ${running ? `<div class="progress" style="margin:10px 0"><i style="width:${running.done / Math.max(1, running.total) * 100}%"></i></div>` : ''}
      <div class="log" data-notr>${esc(ADM.log.slice(-40).join('\n') || 'Nothing run yet.')}</div></div>`;
  el.querySelectorAll('[data-run]').forEach(b => b.onclick = () => runAI(b.dataset.run, +el.querySelector(`[data-n="${b.dataset.run}"]`).value));
  if ($('#aiStop')) $('#aiStop').onclick = () => { ADM.run.stop = true; $('#aiStop').textContent = 'Stopping…'; };
}
async function runAI(task, max) {
  if (needsSync()) { toast('Sync built-in words to Firestore first (Content & sync).'); return; }
  const T = AI_TASKS[task]; const todo = admItems(T.kind).filter(T.need).slice(0, max);
  ADM.run = { task, done: 0, total: todo.length, stop: false }; const R = ADM.run;
  const log = m => { ADM.log.push(`${new Date().toLocaleTimeString()}  ${m}`); if (currentView === 'admin' && ADM.tab === 'ai') renderAdmin(); };
  log(`${T.label}: starting ${todo.length} items`); loading(true);
  let fails = 0;
  for (let i = 0; i < todo.length && !R.stop; i += T.batch) {
    const list = todo.slice(i, i + T.batch);
    try {
      {
        const patches = await aiRunBatch(task, list);
        await Cloud.saveItems(T.kind, patches.map(({ o, p }) => ({ id: o.id, ...p })));
        for (const { o, p } of patches) Object.assign(o, p);
        log(`saved ${patches.length}: ${patches.slice(0, 4).map(x => itemName(T.kind, x.o)).join(', ')}${patches.length > 4 ? '…' : ''}`);
      }
      fails = 0;
    } catch (e) { fails++; log(aiError(e)); if (fails >= 3 || /not turned on|billing|App Check|not available/.test(aiError(e))) { toast(aiError(e)); break; } await new Promise(r => setTimeout(r, 4000)); i -= T.batch; continue; }
    R.done = Math.min(R.total, i + list.length); if (currentView === 'admin' && ADM.tab === 'ai') renderAdmin();
  }
  loading(false); log(`${T.label}: ${R.stop ? 'stopped' : 'finished'} (${R.done} / ${R.total})`); ADM.run = null;
  if (currentView === 'admin') renderAdmin(); toast(`${T.label}: ${R.done} done.`);
}
function admContent(el) {
  const fsWords = cloudMeta ? cloudMeta.words : 0;
  el.innerHTML = `<div class="stack">
    <div class="card" style="padding:22px"><h3 style="font-size:19px;margin-bottom:6px">Sync built-in words to Firestore</h3>
      <p style="color:var(--muted);margin:0 0 12px">The site's data files have <b>${fmt(BUILTIN_WORDS.length)}</b> words and <b>${BUILTIN_CORP.length}</b> Workplace English items. Firestore has <b>${cloudMeta ? fmt(fsWords) : 'nothing yet'}</b>${cloudMeta && cloudMeta.publishedAt ? ` (updated ${cloudMeta.publishedAt.toLocaleString()})` : ''}.
      Sync adds new words and refreshes the built-in fields (meanings, IPA, roles) of words nobody edited online. Your edits, accepted reports, AI translations, explanations and stories are kept.</p>
      <button class="btn primary sm" id="syncBtn">Sync built-in words to Firestore</button></div>
    <div class="card" style="padding:22px"><h3 style="font-size:19px;margin-bottom:6px">Rebuild bundles</h3>
      <p style="color:var(--muted);margin:0 0 12px">Edited a document by hand in the Firebase console? Rebuild so visitors see it. (Edits made on this page publish by themselves.)</p>
      <button class="btn secondary sm" id="rebuildBtn" ${cloudMeta ? '' : 'disabled'}>Rebuild after console edits</button></div>
    <div class="card" style="padding:22px"><h3 style="font-size:19px;margin-bottom:6px">Turn on AI (once)</h3>
      <p style="color:var(--muted);margin:0">Firebase console → <b>AI Logic</b> → <b>Get started</b> → choose <b>Gemini Developer API</b>. Text tools work on the free plan. To stop other sites using your AI quota, turn on <b>App Check</b> later.</p></div></div>`;
  $('#syncBtn').onclick = () => withButton($('#syncBtn'), async () => {
    try { busy('Syncing to Firestore… 0%'); const r = await Cloud.syncBuiltin(BUILTIN_WORDS, BUILTIN_CORP, Object.keys(MERGED).map(Number), (n, t) => busy(`Syncing to Firestore… ${Math.round(n / t * 100)}%`)); busy('Loading the new content…'); const c = await Cloud.loadContent(); if (c) applyContent(c); toast(`Synced: ${fmt(r.words)} words, ${r.corporate} items (${r.added} added, ${r.updated} updated).`); }
    catch (e) { toast('Sync failed: ' + (e.code || e.message)); } finally { busy(''); renderAdmin(); }
  });
  $('#rebuildBtn').onclick = () => withButton($('#rebuildBtn'), async () => {
    try { const r = await Cloud.rebuildBundles(); const c = await Cloud.loadContent(); if (c) applyContent(c); toast(`Rebuilt: ${r.words} words, ${r.corporate} items.`); } catch (e) { toast('Rebuild failed: ' + (e.code || e.message)); }
    renderAdmin();
  });
}

/* ---------- admin → features ---------- */
// Admin → Features: switch site features on and off for learners (REQ-001). Saved to Firestore meta/info.flags.
// The switches always come from a fresh read of meta/info (never the cache), and a click saves only that one flag,
// so a stale or failed read can never switch other features back on. Opening Admin or the tab reads them again.
async function admFeatures() {
  const box = () => (currentView === 'admin' && ADM.tab === 'features' ? $('#admBody') : null); // always draw into the live tab
  const intro = '<p style="color:var(--muted);margin:0 0 14px">Changes reach learners on their next page load. Admins always see every feature.</p>';
  if (!ADM.flags) {
    if (box()) box().innerHTML = intro + '<div class="hint" style="text-align:left"><span class="spinner sm"></span> Loading…</div>';
    try { ADM.flags = resolveFlags(await Cloud.loadFlags()); FLAGS.set(ADM.flags); }
    catch (e) {
      if (!box()) return;
      box().innerHTML = intro + `<div class="avoid">${svg('flag', '#DC2626', 18, 2)}<div>Could not load the feature switches: ${esc(e.code || e.message)}. Nothing was changed. <button class="btn secondary sm" id="flagRetry">Try again</button></div></div>`;
      $('#flagRetry').onclick = () => admFeatures(); return;
    }
  }
  const el = box(); if (!el) return;
  const F = ADM.flags;
  el.innerHTML = intro + `<div class="stack">${FLAG_LIST.map(f => `<div class="card frow-flag"><div><b>${esc(f.label)}</b><div class="count">${esc(f.desc)}</div></div>
      <button class="switch" role="switch" aria-checked="${F[f.name]}" aria-label="${esc(f.label)}" data-flag="${f.name}" ${ADM.flagSaving ? 'disabled' : ''}><span class="knob"></span><span class="lbl">${F[f.name] ? 'On' : 'Off'}</span></button></div>`).join('')}</div>`;
  el.querySelectorAll('[data-flag]').forEach(b => b.onclick = async () => {
    const name = b.dataset.flag, value = !ADM.flags[name], before = ADM.flags;
    ADM.flags = { ...before, [name]: value }; ADM.flagSaving = true; admFeatures();
    try { await Cloud.saveFlags({ [name]: value }); FLAGS.set(ADM.flags); toast('Saved. Learners see it on their next visit.'); }
    catch (e) { ADM.flags = before; toast('Could not save: ' + (e.code || e.message)); }
    ADM.flagSaving = false; admFeatures();
  });
}

/* ---------- my word lists (upload a file → AI finds the words) ---------- */
const LST = { lists: null, open: null, cand: null, text: '', file: '', busy: false };
async function fileToText(f) {
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') {
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise; let out = '';
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) { const c = await (await doc.getPage(i)).getTextContent(); out += c.items.map(x => x.str).join(' ') + '\n'; }
    return out;
  }
  if (ext === 'docx') {
    if (!window.mammoth) await new Promise((ok, fail) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js'; s.onload = ok; s.onerror = () => fail(new Error('Could not load the Word reader')); document.head.appendChild(s); });
    return (await window.mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value;
  }
  if (/^(png|jpe?g|webp)$/.test(ext)) throw new Error('Images are not supported yet. Upload a PDF, Word or text file.');
  const t = await f.text();
  return /^(html?|xml)$/.test(ext) ? new DOMParser().parseFromString(t, 'text/html').body.textContent : t;
}
function renderLists() {
  const el = $('#listsArea'); if (!el) return;
  if (!gateView('lists')) return;
  if (!window.Cloud || !Cloud.enabled) { el.innerHTML = '<p>Word lists need the online version of the site.</p>'; return; }
  if (!cloudUser) { el.innerHTML = `<div class="card" style="padding:28px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px">${svg('list', '#2563EB', 40, 1.8)}<h3 style="font-size:22px">Build your own word lists</h3><p style="color:var(--muted);margin:0;max-width:520px">Upload lecture notes, a requirement document or an email. AI picks out the key words and adds meanings in English, Vietnamese, Korean and French. Sign in to keep your lists.</p>${signInButton('lsSignIn')}</div>`; $('#lsSignIn').onclick = () => doSignIn($('#lsSignIn')); return; }
  if (LST.open) return renderOneList(el);
  if (LST.cand) return renderCandidates(el);
  el.innerHTML = `<div class="card" style="padding:22px;margin-bottom:24px">
      <div class="drop" id="drop">${svg('upload', '#2563EB', 36, 1.8)}<b style="font-size:18px">Drop a file here or choose one</b><span class="count">PDF, Word (.docx), text, Markdown, CSV or HTML. Any language.</span>
        <label class="btn primary sm" style="cursor:pointer">Choose a file<input type="file" id="lsFile" accept=".pdf,.docx,.txt,.md,.csv,.html,.htm,.json" hidden></label><span id="lsFileName" class="count" data-notr>${esc(LST.file)}</span></div>
      <label class="fld" style="margin-top:14px">Or paste text<textarea id="lsText" placeholder="Paste a paragraph, email or lecture notes" style="min-height:110px">${esc(LST.text)}</textarea></label>
      <div class="frow" style="margin-top:12px"><select class="sel" id="lsN"><option value="20">About 20 words</option><option value="40" selected>About 40 words</option><option value="60">About 60 words</option></select>
        <select class="sel" id="lsRole"><option value="">For any role</option>${Object.entries(ROLES).map(([k, R]) => `<option value="${k}" ${S.role === k ? 'selected' : ''}>For ${R.name}</option>`).join('')}</select>
        <button class="btn primary" id="lsGo">${svg('sparkle', '#fff', 18, 2)} Find the words</button></div></div>
    <h2 style="font-size:24px;margin-bottom:12px">My lists</h2><div class="stack" id="lsMine"><div class="hint" style="text-align:left"><span class="spinner sm"></span> Loading…</div></div>`;
  const setFile = async f => { if (!f) return; try { loading(true); $('#lsFileName').textContent = 'Reading ' + f.name + '…'; LST.text = (await fileToText(f)).replace(/\s+\n/g, '\n').trim(); LST.file = f.name; $('#lsText').value = LST.text.slice(0, 20000); $('#lsFileName').textContent = `${f.name} · ${fmt(LST.text.length)} characters`; } catch (e) { $('#lsFileName').textContent = ''; toast('Could not read the file: ' + e.message); } finally { loading(false); } };
  $('#lsFile').onchange = e => setFile(e.target.files[0]);
  const d = $('#drop'); d.ondragover = e => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = () => d.classList.remove('over'); d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); setFile(e.dataTransfer.files[0]); };
  $('#lsText').oninput = e => { LST.text = e.target.value; };
  $('#lsGo').onclick = () => withButton($('#lsGo'), async () => {
    const text = (LST.text || '').trim(); if (text.length < 40) { toast('Add a file or paste some text first.'); return; }
    busy('AI is reading your document…');
    try { LST.cand = await extractWords(text.slice(0, 30000), +$('#lsN').value, $('#lsRole').value); renderLists(); }
    catch (e) { toast(aiError(e)); } finally { busy(''); }
  });
  loadMyLists();
}
async function loadMyLists() {
  try { if (!LST.lists) LST.lists = await Cloud.listLists(cloudUser.uid); } catch (e) { $('#lsMine').innerHTML = `<p>Could not load your lists: ${esc(e.code || e.message)}</p>`; return; }
  const lc = LST.lists.length, lw = LST.lists.reduce((n, l) => n + (l.items || []).length, 0);
  if (S.listCount !== lc || S.listWords !== lw) { S.listCount = lc; S.listWords = lw; save(); }
  const m = $('#lsMine'); if (!m) return;
  m.innerHTML = LST.lists.length ? LST.lists.map(l => `<div class="card listcard"><div><b style="font-size:18px" data-notr>${esc(l.name)}</b><div class="count"><span>${(l.items || []).length} words</span>${l.source ? ` · <span data-notr>${esc(l.source)}</span>` : ''}${l.createdAt ? ' · ' + l.createdAt.toLocaleDateString() : ''}</div></div><button class="btn secondary sm" data-lopen="${l.id}">Open</button></div>`).join('') : '<p style="color:var(--muted);margin:0">No lists yet. Upload a file above to make your first one.</p>';
  m.onclick = e => { const b = e.target.closest('[data-lopen]'); if (b) { LST.open = LST.lists.find(l => l.id === b.dataset.lopen); renderLists(); window.scrollTo(0, 0); } };
}
async function extractWords(text, n, role) {
  const out = await Cloud.aiJSON(`You help people who work in IT learn English vocabulary. Read the document below. It can be in any language (often Vietnamese, Korean, English or French).
Pick about ${n} of the most useful IT, business and workplace words or short phrases in it${role ? ` for a ${ROLES[role].name.replace(/s$/, '')}` : ''}. Prefer terms a learner would really meet at work or in an IT course. Skip names of people and very common everyday words.
For every item give the English term (if the document is not in English, give the standard English term), part of speech (n, v, adj, adv or phrase), American IPA between slashes, a simple English definition (max 20 words), short meanings in Vietnamese, Korean and French, one natural English example sentence connected to the document, the example translated into Vietnamese, Korean and French, and "source": the words exactly as they appear in the document.
${LANG_RULE}
Return JSON: {"language": "the document's language in English", "title": "a short name for this word list (max 6 words, English)", "words": [{"term": string, "pos": string, "ipa": string, "en": string, "vi": string, "ko": string, "fr": string, "example": string, "x": {"vi": string, "ko": string, "fr": string}, "source": string}]}

Document:
"""${text}"""`);
  const lib = new Map(WORDS.map(w => [w.t.toLowerCase(), w.id]));
  return { title: out.title || (LST.file || 'My words').replace(/\.\w+$/, ''), language: out.language || '', items: (out.words || []).filter(x => x.term).map((x, i) => ({ id: i + 1, t: x.term, p: x.pos || '', i: x.ipa || '', d: x.en || '', v: x.vi || '', k: x.ko || '', f: x.fr || '', e: x.example || '', x: x.x || {}, src: x.source || '', lib: lib.get(x.term.toLowerCase()) || 0, on: true })) };
}
function miniCard(w, opts = {}) {
  const c = '#2563EB', t = '#E8F0FE';
  return `<div class="wcard" style="cursor:default"><div class="body">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">${opts.check ? `<input type="checkbox" data-cand="${w.id}" ${w.on ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--blue);margin-top:4px">` : ''}<div class="term" data-notr style="flex:1">${esc(w.t)}</div>${w.lib ? `<button class="pill" style="background:#DCFCE7;color:#15803D;border:0" data-open="${w.lib}">In the library</button>` : ''}${opts.remove ? `<button class="btn ghost sm" data-lrm="${w.id}" title="Remove" style="padding:4px">${svg('trash', '#9AA3B2', 16, 2)}</button>` : ''}</div>
    <div class="prow" data-notr>${spkBtn(w.t, c, t)}<span class="ipa" style="font-size:14px">${esc(w.i)}</span>${w.p ? `<span class="pill" style="background:${t};color:${c}">${esc(w.p)}</span>` : ''}</div>
    ${defsHTML(w)}${w.e ? exampleHTML(w, c, t, 26, false) : ''}
    ${w.src && w.src.toLowerCase() !== w.t.toLowerCase() ? `<div class="count"><span>In the document:</span> <span data-notr>“${esc(w.src)}”</span></div>` : ''}</div></div>`;
}
function renderCandidates(el) {
  const C = LST.cand;
  el.innerHTML = `<div class="card" style="padding:20px;margin-bottom:18px"><div class="frow"><label class="fld" style="flex:1;min-width:220px">List name<input id="lcName" value="${esc(C.title)}" data-notr></label></div>
    <p class="count" style="margin:10px 0 0"><span>AI found ${C.items.length} words.</span> ${C.language ? `<span>Document language:</span> <span data-notr>${esc(C.language)}</span>. ` : ''}<span>Untick the ones you don't want, then save.</span></p>
    <div class="mrow" style="margin-top:12px"><button class="btn primary" id="lcSave">Save list</button><button class="btn secondary" id="lcAll">Select all</button><button class="btn ghost" id="lcCancel">Cancel</button></div></div>
    <div class="wgrid" id="lcGrid">${C.items.map(w => miniCard(w, { check: true })).join('')}</div>`;
  $('#lcGrid').onchange = e => { const cb = e.target.closest('[data-cand]'); if (cb) C.items.find(x => x.id === +cb.dataset.cand).on = cb.checked; };
  $('#lcAll').onclick = () => { C.items.forEach(x => x.on = true); renderLists(); };
  $('#lcCancel').onclick = () => { LST.cand = null; renderLists(); };
  $('#lcSave').onclick = () => withButton($('#lcSave'), async () => {
    const items = C.items.filter(x => x.on).map(({ on, ...x }) => x); if (!items.length) { toast('Pick at least one word.'); return; }
    try { await Cloud.saveList(cloudUser.uid, { name: $('#lcName').value.trim() || C.title, source: LST.file || 'Pasted text', language: C.language, items }); LST.cand = null; LST.lists = null; LST.text = ''; LST.file = ''; toast('List saved.'); renderLists(); }
    catch (e) { toast('Could not save: ' + (e.code || e.message)); }
  });
}
function renderOneList(el) {
  const L = LST.open; const items = L.items || [];
  el.innerHTML = `<button class="btn ghost sm" id="loBack">${svg('back', '#1B1F2A', 18, 2)} All lists</button>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin:10px 0 18px"><div><h2 style="font-size:28px" data-notr>${esc(L.name)}</h2><div class="count"><span>${items.length} words</span>${L.source ? ` · <span data-notr>${esc(L.source)}</span>` : ''}</div></div>
      <div class="mrow">${items.some(x => x.lib) ? '<button class="btn secondary sm" id="loSave">★ Save library words</button>' : ''}<button class="btn ghost sm" id="loDel" style="color:var(--red)">Delete list</button></div></div>
    <div class="wgrid" id="loGrid">${items.map(w => miniCard(w, { remove: true })).join('')}</div>`;
  $('#loBack').onclick = () => { LST.open = null; renderLists(); };
  if ($('#loSave')) $('#loSave').onclick = () => { let n = 0; items.forEach(x => { if (x.lib && BY_ID.has(x.lib) && !S.saved[x.lib]) { S.saved[x.lib] = 1; n++; } }); save(); toast(`${n} words saved ★`); };
  let armed = false;
  $('#loDel').onclick = () => withButton($('#loDel'), async () => { if (!armed) { armed = true; setTimeout(() => { armed = false; }, 4000); toast('Click Delete list again to confirm.'); return; } await Cloud.deleteList(cloudUser.uid, L.id); LST.open = null; LST.lists = null; toast('List deleted.'); renderLists(); });
  $('#loGrid').onclick = async e => { const b = e.target.closest('[data-lrm]'); if (!b) return; L.items = items.filter(x => x.id !== +b.dataset.lrm); try { await Cloud.saveList(cloudUser.uid, { id: L.id, items: L.items }); renderLists(); } catch (err) { toast('Could not save: ' + err.message); } };
}

/* ---------- anonymous visit counter (everyone, signed in or not; numbers only) ---------- */
const TZ_COUNTRY = { 'Asia/Ho_Chi_Minh': 'Vietnam', 'Asia/Saigon': 'Vietnam', 'Asia/Seoul': 'South Korea', 'Asia/Bangkok': 'Thailand', 'Asia/Singapore': 'Singapore', 'Asia/Tokyo': 'Japan', 'Asia/Shanghai': 'China', 'Asia/Hong_Kong': 'Hong Kong', 'Asia/Taipei': 'Taiwan', 'Asia/Manila': 'Philippines', 'Asia/Jakarta': 'Indonesia', 'Asia/Kuala_Lumpur': 'Malaysia', 'Asia/Kolkata': 'India', 'Asia/Calcutta': 'India', 'Australia/Sydney': 'Australia', 'Australia/Melbourne': 'Australia', 'Europe/Paris': 'France', 'Europe/London': 'United Kingdom', 'Europe/Berlin': 'Germany', 'Europe/Amsterdam': 'Netherlands', 'Europe/Brussels': 'Belgium', 'Europe/Zurich': 'Switzerland', 'America/Montreal': 'Canada', 'America/Toronto': 'Canada', 'America/Vancouver': 'Canada', 'America/New_York': 'United States', 'America/Chicago': 'United States', 'America/Denver': 'United States', 'America/Los_Angeles': 'United States' };
const keyOf = s => String(s || 'unknown').replace(/[.\/#$\[\]~*`]/g, '_').slice(0, 60) || 'unknown';
const VISIT = { pages: {}, views: 0, started: false };
function countPage(v) { if (!VISIT.started) return; VISIT.pages[v] = (VISIT.pages[v] || 0) + 1; VISIT.views++; }
function flushPages() {
  if (!VISIT.views || !window.Cloud || !Cloud.enabled) return;
  const counts = { views: VISIT.views, pages: {} }; for (const [k, v] of Object.entries(VISIT.pages)) counts.pages[keyOf(k)] = v;
  VISIT.pages = {}; VISIT.views = 0; Cloud.recordVisit(today(), counts).catch(() => {});
}
function startVisit() {
  let skip = false; try { skip = localStorage.getItem('itv-admin') === '1'; } catch (e) {}
  if (skip || VISIT.started) return; VISIT.started = true;
  countPage(currentView);
  let first = false, newToday = false, newSession = false;
  try { first = !localStorage.getItem('itv-first'); if (first) localStorage.setItem('itv-first', today()); newToday = localStorage.getItem('itv-day') !== today(); localStorage.setItem('itv-day', today()); newSession = !sessionStorage.getItem('itv-s'); sessionStorage.setItem('itv-s', '1'); } catch (e) { newSession = true; }
  if (newSession) {
    const params = new URLSearchParams(LANDING.split('?').slice(1).join('&'));
    let src = params.get('utm_source') || (params.get('role') ? 'link role=' + params.get('role') : '');
    if (!src) { try { const h = document.referrer ? new URL(document.referrer).hostname : ''; src = h && h !== location.hostname ? h.replace(/^www\./, '') : 'direct'; } catch (e) { src = 'direct'; } }
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || ''); const region = TZ_COUNTRY[tz] || tz.split('/')[0] || 'unknown';
    const counts = { sessions: 1, src: { [keyOf(src)]: 1 }, region: { [keyOf(region)]: 1 }, device: { [isMobile() ? 'mobile' : 'desktop']: 1 }, lang: { [keyOf((navigator.language || 'unknown').slice(0, 2))]: 1 } };
    if (newToday) counts.visitors = 1; if (first) counts.newVisitors = 1;
    Cloud.recordVisit(today(), counts).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPages(); });
  setInterval(flushPages, 120000);
}

let cloudStarted = false;
async function initCloud() {
  if (cloudStarted || !window.Cloud) return; cloudStarted = true;
  const C = window.Cloud;
  if (!C.enabled) { FLAGS.set(null); renderAccount(); return; }
  startVisit();
  loading(true);
  FLAGS.reading(); // the flags come with meta/info; wait for it however slow, instead of the 6 s fallback
  try { const c = await C.loadContent(FLAGS.set); if (c && c.words.length) applyContent(c); } catch (e) { console.warn('Firestore content not loaded, using built-in copy', e); }
  if (!FLAGS.known()) FLAGS.set(null); // meta/info could not be read: every feature on
  loading(false);
  scheduleSignInInvite();
  C.onUser(async u => {
    signInAuthKnown = true; if (u && $('#dlg').classList.contains('center')) closeDlg();
    if (!u && cloudUser) { clearTimeout(cloudSaveT); clearProgress(); persistLocal(); updateChips(); updateDue(); refreshVisible(); if (currentView === 'progress') renderProgress(); } // signed out: don't leave this learner's progress on screen
    cloudUser = u; LST.lists = null; ADM.reports = null; renderNavAccount(); if (u) loading(true);
    cloudAdmin = u ? await C.isAdmin(u.uid) : false;
    try { if (cloudAdmin) localStorage.setItem('itv-admin', '1'); } catch (e) {}
    if (u && !cloudAdmin && VISIT.started) { let k = ''; try { k = sessionStorage.getItem('itv-si'); sessionStorage.setItem('itv-si', '1'); } catch (e) {} if (!k) C.recordVisit(today(), { signedIn: 1 }).catch(() => {}); }
    if (u) { await syncProgress(); loading(false); }
    renderAccount(); renderNavAccount(); applyFlags(Object.values(FLAGS.get()).includes(false));
    if (currentView === 'admin') renderAdmin(); if (currentView === 'lists') renderLists(); if (currentView === 'progress') renderLangCard();
    if (u && cloudAdmin && !ADM.reports) { try { ADM.reports = await C.listReports('open'); if (ADM.reports.length) { $('#navAdmin').textContent = `Admin (${ADM.reports.length})`; } if (currentView === 'admin') renderAdmin(); } catch (e) {} }
  });
  renderAccount();
}
window.addEventListener('cloud-ready', initCloud);
