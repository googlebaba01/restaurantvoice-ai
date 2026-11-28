import { VoiceInput, speak, stopSpeaking, voiceSupport } from './voice.js';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const qty = (n) => (n == null || n === 0 ? '' : String(Math.round(n * 100) / 100));
const SOURCE = { voice: '🎙 voice', seed: 'record', reversal: '↶ reversal', pos: 'POS' };
const inr = (n) => `₹${Math.round(n ?? 0).toLocaleString('en-IN')}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
const LANG_TAG = { hi: 'Hindi', 'hi-en': 'Hinglish', en: 'English' };
const STATUS = {
  awaiting_confirmation: 'Awaiting confirmation', needs_choice: 'Choose one', needs_field: 'One more detail', saved: 'Saved ✓',
  pending_approval: 'Pending approval', answered: 'Answered', rejected: 'Not allowed', unheard: "Couldn't hear", not_understood: 'Not understood',
  cancelled: 'Cancelled', superseded: 'Replaced', reversed: 'Undone', reply: 'Reply', needs_review: 'Needs review', approved: 'Approved', withdrawn: 'Withdrawn',
};
const INTENT = {
  stock_usage: 'Stock used', wastage: 'Wastage', stock_receipt: 'Stock received', expense: 'Expense', order_add: 'Table order',
  order_remove: 'Table order', query: 'Question', stock_unclear: 'Stock entry', unknown: 'Voice entry', confirm: 'Reply', cancel: 'Reply', correction: 'Correction',
};

// What each role can try, and the "real conditions" a judge can simulate without a noisy kitchen.
const SAMPLES = {
  kitchen: ['Teen kilo paneer use hua', 'Do litre doodh kharab ho gaya', 'Paav kilo hari mirch use hui', 'तीन किलो पनीर यूज़ हुआ'],
  inventory: ['Supplier se 12 kg tamatar aaye', 'Ek peti cold drink aayi', 'Paanch kilo eerulli aaya', 'Paneer kitna bacha hai?'],
  cashier: ['650 rupaye petty cash se cleaning supplies ke liye diye', 'Gas cylinder 1800 UPI se', 'Gas ka paisa diya', 'Evening shift mein kitna cash aaya?'],
  waiter: ['Table 6 pe do cold drink add karo', 'Table 6 se ek butter naan hatao', 'Table 2 pe ek dal makhani aur do butter naan'],
  manager: ['Evening shift mein kitna cash aaya?', 'Kaun sa stock kam hai?', 'Aaj kitni sale hui?', 'Do kilo tamatar kharab ho gaya'],
  owner: ["Show today's sales and margin for both outlets", 'Aaj dono outlets ki sale batao', 'Is hafte Koramangala ka kharcha kitna hai?'],
};
const SIMS = {
  kitchen: [
    { label: 'Noisy kitchen: 3 or 30?', transcript: 'tees kilo pyaaz use hua', confidence: 0.62, signal: { noisy: true }, alternatives: ['tees kilo pyaaz use hua', 'teen kilo pyaaz use hua'] },
    { label: 'Unusual amount', transcript: '30 kilo paneer use hua', confidence: 0.93 },
    { label: 'Unknown item', transcript: 'do kilo shimla mirch use hui', confidence: 0.9 },
    { label: 'Whisper', transcript: 'do kilo tamatar use hua', confidence: 0.8, signal: { whisper: true } },
  ],
  inventory: [
    { label: 'Kannada word: learn it', transcript: 'Paanch kilo eerulli aaya', confidence: 0.9 },
    { label: 'Noisy: 3 or 30?', transcript: 'tees kilo pyaaz aaya', confidence: 0.6, signal: { noisy: true } },
  ],
  cashier: [
    { label: 'Over ₹2,000 limit', transcript: 'Teen hazaar paanch sau ka repair cash mein', confidence: 0.9 },
    { label: 'Duplicate (say twice)', transcript: '650 rupaye petty cash se cleaning supplies ke liye diye', confidence: 0.92 },
    { label: 'Noisy amount', transcript: 'pachaas rupaye chai ke liye petty cash se', confidence: 0.64, signal: { noisy: true } },
  ],
  waiter: [
    { label: 'Whisper at the table', transcript: 'Table 6 pe do cold drink add karo', confidence: 0.84, signal: { whisper: true } },
    { label: 'Not my role', transcript: '500 rupaye ka expense likho cash', confidence: 0.9 },
  ],
  manager: [{ label: 'Mixed language', transcript: 'Indiranagar mein today kitni sale hui', confidence: 0.9 }],
  owner: [{ label: 'Hinglish question', transcript: 'Aaj dono outlets ka margin kitna hai?', confidence: 0.9 }],
  all: [{ label: "Couldn't hear", transcript: 'kilo hua', confidence: 0.41, signal: { noisy: true } }],
};

const S = {
  boot: null,
  token: sessionStorage.getItem('rv-token'),
  user: JSON.parse(sessionStorage.getItem('rv-user') || 'null'),
  lang: localStorage.getItem('rv-lang') || 'hi-IN',
  kitchen: localStorage.getItem('rv-kitchen') === '1',
  quiet: localStorage.getItem('rv-quiet') === '1',
  card: null,
  open: null,
  notice: null,
  dash: null,
  tab: null,
  outlet: 'indiranagar',
  pickUser: null,
  undoTimer: null,
};

async function api(path, { body, method } = {}) {
  const res = await fetch(path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(S.token ? { 'x-session': S.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.endsWith('/login')) {
    signOut();
    throw new Error('Please sign in again');
  }
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(text, kind = '') {
  const t = $('#toast');
  t.textContent = text;
  t.className = `toast show ${kind}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => (t.className = 'toast'), 3600);
}

// ------------------------------------------------------------------ login

function renderLogin() {
  const staff = $('#staff');
  staff.innerHTML = S.boot.users
    .map((u) => `<button type="button" class="staff-tile" data-user="${u.id}">
        <div class="n">${esc(u.name)}</div>
        <div class="r">${esc(u.roleLabel)}${u.outlet ? ` · ${esc(S.boot.outlets.find((o) => o.id === u.outlet).name)}` : ' · both outlets'}</div>
        <div class="l">${esc(u.speaks)}</div></button>`)
    .join('');
  staff.onclick = (e) => {
    const tile = e.target.closest('.staff-tile');
    if (!tile) return;
    S.pickUser = S.boot.users.find((u) => u.id === tile.dataset.user);
    staff.querySelectorAll('.staff-tile').forEach((b) => b.setAttribute('aria-pressed', String(b === tile)));
    $('#pin-form').hidden = false;
    $('#pin-who').textContent = `PIN for ${S.pickUser.name} (${S.pickUser.roleLabel})`;
    $('#pin-help').textContent = `Demo PIN: ${S.pickUser.demoPin}`;
    $('#pin').value = '';
    $('#pin').focus();
  };
  $('#pin-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/login', { body: { userId: S.pickUser.id, pin: $('#pin').value } });
      S.token = r.token;
      S.user = r.user;
      sessionStorage.setItem('rv-token', r.token);
      sessionStorage.setItem('rv-user', JSON.stringify(r.user));
      enterApp();
    } catch (err) {
      $('#pin-help').textContent = `${err.message}. Demo PIN: ${S.pickUser.demoPin}`;
    }
  };
  $('#login').hidden = false;
  $('#app').hidden = true;
}

function signOut() {
  if (S.token) api('/api/logout', { body: {} }).catch(() => {});
  S.token = null;
  S.user = null;
  S.card = null;
  S.dash = null;
  sessionStorage.removeItem('rv-token');
  sessionStorage.removeItem('rv-user');
  stopSpeaking();
  renderLogin();
}

function enterApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  S.card = null;
  S.open = null;
  S.notice = null;
  S.tab = null;
  S.outlet = S.user.outlet ?? 'indiranagar';
  renderCard();
  renderVoiceControls();
  renderTry();
  $('#transcript').innerHTML = `<span class="muted">Namaste ${esc(S.user.short)}. ${S.kitchen ? 'Tap' : 'Hold'} the mic and speak — Hindi, English or Hinglish.</span>`;
  refresh();
}

// ------------------------------------------------------------------ voice controls

const voice = new VoiceInput({
  onInterim: (said, interim) => {
    $('#transcript').innerHTML = `<div class="said">${esc(said)} <span class="interim">${esc(interim)}</span></div>`;
  },
  onFinal: (result, signal) => {
    showSignal(signal);
    if (!result) send({ transcript: '', confidence: 0, signal });
    else send({ transcript: result.transcript, confidence: result.confidence, alternatives: result.alternatives, signal });
  },
  onLevel: (l) => ($('#meter-fill').style.width = `${Math.round(l * 100)}%`),
  onState: (st) => {
    $('#mic').classList.toggle('listening', st === 'listening');
    $('#mic').setAttribute('aria-pressed', String(st === 'listening'));
    $('#mic-hint').textContent = st === 'listening' ? (S.kitchen ? 'Listening… stops on silence' : 'Listening… release to send') : micHint();
  },
  onError: (code) => {
    const msg = {
      'not-allowed': 'Microphone blocked. Allow mic access, or type / use the samples below.',
      unsupported: 'Voice input needs Chrome or Edge. You can type or use the samples below.',
      network: 'Speech service unreachable (Chrome speech needs internet). Type or use the samples.',
      'audio-capture': 'No microphone found. Type or use the samples below.',
    }[code] ?? `Voice error: ${code}`;
    toast(msg, 'alert');
  },
});

const micHint = () => (S.kitchen ? 'Kitchen mode: tap once, then speak' : 'Hold to speak');

function renderVoiceControls() {
  document.querySelectorAll('.seg-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lang === S.lang)));
  $('#kitchen-mode').checked = S.kitchen;
  $('#quiet-mode').checked = S.quiet;
  $('#mic-hint').textContent = micHint();
  showSignal(null);
  if (!voiceSupport.recognition || !voiceSupport.secure) {
    $('#mic-hint').textContent = !voiceSupport.secure ? 'Mic needs https or localhost: type or use samples' : 'Voice needs Chrome/Edge: type or use samples';
  }
}

function showSignal(signal) {
  const b = [];
  if (signal?.noisy) b.push('<span class="badge noisy">● Noisy</span>');
  if (signal?.whisper) b.push('<span class="badge whisper">● Whisper</span>');
  if (S.quiet) b.push('<span class="badge quiet">Quiet mode: no spoken replies</span>');
  $('#signal-badges').innerHTML = b.join('');
}

function wireMic() {
  const mic = $('#mic');
  const start = () => {
    stopSpeaking();
    voice.start(S.lang, { kitchen: S.kitchen });
  };
  mic.addEventListener('pointerdown', (e) => {
    if (S.kitchen) return;
    e.preventDefault();
    mic.setPointerCapture?.(e.pointerId);
    start();
  });
  const release = () => !S.kitchen && voice.stop();
  mic.addEventListener('pointerup', release);
  mic.addEventListener('pointercancel', release);
  mic.addEventListener('click', () => {
    if (!S.kitchen) return;
    if (voice.active) voice.stop();
    else start();
  });
  mic.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !S.kitchen) {
      e.preventDefault();
      start();
    }
  });
  mic.addEventListener('keyup', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !S.kitchen) voice.stop();
  });
  document.querySelectorAll('.seg-btn').forEach((b) =>
    b.addEventListener('click', () => {
      S.lang = b.dataset.lang;
      localStorage.setItem('rv-lang', S.lang);
      renderVoiceControls();
    }),
  );
  $('#kitchen-mode').addEventListener('change', (e) => {
    S.kitchen = e.target.checked;
    localStorage.setItem('rv-kitchen', S.kitchen ? '1' : '0');
    renderVoiceControls();
  });
  $('#quiet-mode').addEventListener('change', (e) => {
    S.quiet = e.target.checked;
    localStorage.setItem('rv-quiet', S.quiet ? '1' : '0');
    if (S.quiet) stopSpeaking();
    renderVoiceControls();
  });
  $('#typebox').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#type-input').value.trim();
    if (!text) return;
    $('#type-input').value = '';
    send({ transcript: text, typed: true });
  });
}

function renderTry() {
  const role = S.user.role;
  $('#samples').innerHTML = (SAMPLES[role] ?? []).map((t, i) => `<button type="button" class="chip" data-sample="${i}">“${esc(t)}”</button>`).join('');
  const sims = [...(SIMS[role] ?? []), ...SIMS.all];
  $('#simulations').innerHTML = sims.map((s, i) => `<button type="button" class="chip sim" data-sim="${i}">${esc(s.label)}</button>`).join('');
  $('#samples').onclick = (e) => {
    const b = e.target.closest('[data-sample]');
    if (b) simulate({ transcript: SAMPLES[role][Number(b.dataset.sample)], confidence: 0.92 });
  };
  $('#simulations').onclick = (e) => {
    const b = e.target.closest('[data-sim]');
    if (b) simulate(sims[Number(b.dataset.sim)]);
  };
}

// Play a sample as if it were spoken: animated meter, typed-out transcript, then send.
async function simulate(sim) {
  stopSpeaking();
  const signal = { noisy: !!sim.signal?.noisy, whisper: !!sim.signal?.whisper };
  showSignal(signal);
  $('#mic').classList.add('listening');
  const words = sim.transcript.split(' ');
  for (let i = 1; i <= words.length; i++) {
    const base = signal.whisper ? 0.12 : 0.45;
    const noise = signal.noisy ? 0.35 : 0.05;
    $('#meter-fill').style.width = `${Math.round(Math.min(1, base + Math.random() * 0.25 + noise * Math.random()) * 100)}%`;
    $('#transcript').innerHTML = `<div class="said">${esc(words.slice(0, i).join(' '))}</div>`;
    await new Promise((r) => setTimeout(r, 90));
  }
  $('#meter-fill').style.width = '0%';
  $('#mic').classList.remove('listening');
  const alternatives = (sim.alternatives ?? []).map((t, k) => ({ transcript: t, confidence: k === 0 ? sim.confidence : 0 }));
  send({ transcript: sim.transcript, confidence: sim.confidence ?? 0.92, alternatives, signal });
}

// ------------------------------------------------------------------ commands

const OPEN = new Set(['awaiting_confirmation', 'needs_choice', 'needs_field']);

async function send({ transcript, confidence = 0.92, alternatives = [], signal = {}, typed = false }) {
  const pendingId = S.open && OPEN.has(S.open.status) ? S.open.id : null;
  $('#mic').classList.add('thinking');
  try {
    const cmd = await api('/api/voice', { body: { commandId: uid(), transcript, confidence, alternatives, signal, typed, pendingId, outletId: S.outlet } });
    showTranscript(transcript, cmd, signal, typed);
    showCard(cmd, signal);
  } catch (err) {
    toast(err.message, 'alert');
  } finally {
    $('#mic').classList.remove('thinking');
  }
}

function showTranscript(transcript, cmd, signal, typed) {
  if (!transcript) {
    $('#transcript').innerHTML = '<span class="muted">(nothing heard)</span>';
    return;
  }
  const isReply = cmd.id === S.card?.id && cmd.transcript !== transcript;
  const roman = isReply ? null : cmd.roman;
  const showRoman = roman && roman.toLowerCase() !== transcript.toLowerCase().replace(/[^\p{L}\p{N}\s.]/gu, '').replace(/\s+/g, ' ').trim();
  $('#transcript').innerHTML = `
    <div class="said">${esc(transcript)}</div>
    ${showRoman ? `<div class="roman">${esc(roman)}</div>` : ''}
    <div class="meta">
      <span class="tag">${isReply ? 'Reply to the card' : typed ? 'Typed' : esc(LANG_TAG[cmd.lang] ?? 'Hinglish')}</span>
      ${typed || isReply ? '' : `<span>confidence ${Math.round((cmd.asrConfidence ?? 0) * 100)}%</span>`}
      ${signal?.noisy ? '<span class="badge noisy">Noisy</span>' : ''}${signal?.whisper ? '<span class="badge whisper">Whisper</span>' : ''}
    </div>`;
}

function showCard(cmd, signal = cmd.signal) {
  const transient = ['unheard', 'not_understood'].includes(cmd.status);
  if (OPEN.has(cmd.status)) {
    S.open = cmd;
    S.card = cmd;
    S.notice = null;
  } else if (transient && S.open && cmd.id !== S.open.id) {
    // Couldn't hear the answer: keep the waiting card and show the problem on it.
    S.card = S.open;
    S.notice = cmd.reply?.text ?? null;
  } else {
    S.open = null;
    S.card = cmd;
    S.notice = null;
  }
  renderCard();
  const quiet = S.quiet || signal?.whisper || cmd.signal?.whisper;
  if (cmd.reply) {
    if (quiet) {
      navigator.vibrate?.(160);
      const c = $('#card-slot .card');
      c?.classList.add('flash-quiet');
    } else speak(cmd.reply.speak, cmd.reply.voiceLang);
  }
  if (cmd.alert?.kind === 'low_stock') {
    const it = S.boot.items.find((i) => i.id === cmd.alert.itemId);
    toast(`⚠ Low stock: ${it?.name} ${qty(cmd.alert.balance)} ${it?.unitLabel} (reorder at ${cmd.alert.reorder})`, 'alert');
  }
  refresh();
}

function chipClass(c) {
  if (c.tone === 'warn') return 'warn';
  return c.confidence >= 0.85 ? 'hi' : c.confidence >= 0.6 ? 'mid' : 'lo';
}

function renderCard() {
  const slot = $('#card-slot');
  const cmd = S.card;
  clearInterval(S.undoTimer);
  if (!cmd) {
    slot.innerHTML = '';
    return;
  }
  const open = OPEN.has(cmd.status);
  const tone = cmd.status === 'saved' ? 'saved' : cmd.status === 'pending_approval' ? 'pending' : cmd.status === 'answered' ? 'answered' : open ? 'awaiting' : ['rejected', 'unheard', 'not_understood'].includes(cmd.status) ? 'problem' : '';
  const quiet = S.quiet || cmd.signal?.whisper;
  const editable = (f) => open && ['quantity', 'amount', 'method'].includes(f);
  const chips = (cmd.chips ?? [])
    .map((c) => `<span class="fchip ${chipClass(c)} ${editable(c.field) ? 'editable' : ''}" ${editable(c.field) ? `data-edit="${c.field}" tabindex="0" role="button" title="Tap to correct"` : ''}>
      <span class="dot" aria-hidden="true"></span>${esc(c.label)}${c.note ? ` <span class="note">(${esc(c.note)})</span>` : ''}
      <span class="sr-only">confidence ${Math.round(c.confidence * 100)}%</span></span>`)
    .join('');
  let choices = '';
  if (cmd.status === 'needs_choice' && cmd.choices) {
    choices = `<div class="choices">${cmd.choices.options
      .map((o) => `<button type="button" class="choice" data-choose="${esc(o.value)}" data-field="${cmd.choices.field}">${esc(o.label)}${o.sub ? `<span class="sub">${esc(o.sub)}</span>` : ''}</button>`)
      .join('')}</div>`;
    if (cmd.choices.allowAll) {
      choices += `<select class="select-all" data-choose-select aria-label="Pick another item"><option value="">Other item…</option>${S.boot.items
        .map((i) => `<option value="${i.id}">${esc(i.name)} (${esc(i.hi)})</option>`)
        .join('')}</select>`;
    }
  }
  let actions = '';
  if (cmd.status === 'awaiting_confirmation') {
    actions = `<div class="card-actions">
      <button type="button" class="btn good" data-act="confirm">✓ Save</button>
      <button type="button" class="btn" data-act="cancel">✗ Cancel</button>
      <span class="tap-note">${cmd.requiresTap ? 'Tap ✓ — money, whispered or unclear entries need a tap' : 'or say “haan” / “nahi”'}</span></div>`;
  } else if (open) {
    actions = `<div class="card-actions"><button type="button" class="btn" data-act="cancel">✗ Cancel</button>
      <span class="tap-note">${cmd.status === 'needs_field' ? 'Say the missing detail, e.g. “1800 UPI”' : 'Tap one, or say it'}</span></div>`;
  } else if ((cmd.status === 'saved' || cmd.status === 'pending_approval') && cmd.undoUntil && cmd.intent !== 'query') {
    actions = `<div class="card-actions"><button type="button" class="btn" data-act="undo">↶ Undo <span id="undo-left"></span></button></div>`;
  }
  slot.innerHTML = `<article class="card ${tone}">
    <div class="card-head"><div class="card-title">${esc(INTENT[cmd.intent] ?? 'Voice entry')}</div><span class="pill ${cmd.status}">${esc(STATUS[cmd.status] ?? cmd.status)}</span></div>
    ${S.notice ? `<div class="tap-note" role="alert">⚠ ${esc(S.notice)} This entry is still waiting.</div>` : ''}
    ${cmd.reply ? `<div class="reply"><span class="speaker">${quiet ? 'Shown silently (quiet)' : 'RestaurantVoice says'}</span>${esc(cmd.reply.text)}</div>` : ''}
    ${chips ? `<div class="chiprow">${chips}</div>` : ''}
    ${choices}${actions}
    <div class="card-foot"><span>Parsed by ${cmd.parsedBy === 'llm' ? 'AI fallback' : 'rules'}</span>${cmd.needsApproval ? '<span>Over limit: manager approval</span>' : ''}${cmd.flags?.insufficient != null ? '<span>Stock short: manager review</span>' : ''}</div>
  </article>`;

  if (cmd.undoUntil && (cmd.status === 'saved' || cmd.status === 'pending_approval')) {
    const tick = () => {
      const left = Math.max(0, Math.round((cmd.undoUntil - (cmd.now + (Date.now() - cmd._recv))) / 1000));
      const el = $('#undo-left');
      if (el) el.textContent = left ? `(${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')})` : '';
      if (!left) {
        clearInterval(S.undoTimer);
        slot.querySelector('[data-act="undo"]')?.remove();
      }
    };
    cmd._recv ??= Date.now();
    tick();
    S.undoTimer = setInterval(tick, 1000);
  }
}

function wireCard() {
  const slot = $('#card-slot');
  slot.addEventListener('click', async (e) => {
    const cmd = S.card;
    if (!cmd) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    const choose = e.target.closest('[data-choose]');
    const edit = e.target.closest('[data-edit]');
    try {
      if (act === 'confirm') showCard(await api(`/api/commands/${cmd.id}/confirm`, { body: { via: 'tap' } }), cmd.signal);
      else if (act === 'cancel') showCard(await api(`/api/commands/${cmd.id}/cancel`, { body: {} }), cmd.signal);
      else if (act === 'undo') showCard(await api(`/api/commands/${cmd.id}/undo`, { body: {} }), cmd.signal);
      else if (choose) {
        const field = choose.dataset.field;
        const numeric = ['number', 'table', 'line_qty', 'cost'].includes(field);
        const value = numeric ? Number(choose.dataset.choose) : choose.dataset.choose;
        showCard(await api(`/api/commands/${cmd.id}/choose`, { body: { field, value, menuId: cmd.choices?.menuId } }), cmd.signal);
      } else if (edit && !edit.querySelector('input,select')) startEdit(edit, cmd);
    } catch (err) {
      toast(err.message, 'alert');
    }
  });
  slot.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-choose-select]') || !e.target.value) return;
    try {
      showCard(await api(`/api/commands/${S.card.id}/choose`, { body: { field: 'itemId', value: e.target.value } }), S.card.signal);
    } catch (err) {
      toast(err.message, 'alert');
    }
  });
  slot.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-edit]')) startEdit(e.target, S.card);
  });
}

function startEdit(chip, cmd) {
  const field = chip.dataset.edit;
  const current = field === 'amount' ? cmd.fields.amount : field === 'quantity' ? cmd.fields.quantity : cmd.fields.method;
  chip.innerHTML =
    field === 'method'
      ? `<select aria-label="Payment method">${['cash', 'petty_cash', 'upi', 'card'].map((m) => `<option value="${m}" ${m === current ? 'selected' : ''}>${m.replace('_', ' ')}</option>`).join('')}</select>`
      : `<input type="number" step="any" min="0" value="${esc(current ?? '')}" aria-label="Correct ${field}">`;
  const input = chip.querySelector('input,select');
  input.focus();
  const commit = async () => {
    const value = field === 'method' ? input.value : Number(input.value);
    try {
      showCard(await api(`/api/commands/${cmd.id}/edit`, { body: { field, value } }), cmd.signal);
    } catch (err) {
      toast(err.message, 'alert');
      renderCard();
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') renderCard();
  });
  input.addEventListener('change', () => field === 'method' && commit());
  input.addEventListener('blur', () => field !== 'method' && setTimeout(() => S.card?.id === cmd.id && commit(), 0), { once: true });
}

// ------------------------------------------------------------------ dashboard

let refreshTimer = null;
async function refresh() {
  clearTimeout(refreshTimer);
  if (!S.token) return;
  try {
    S.dash = await api(`/api/dashboard?outlet=${S.outlet}`);
    renderContext();
    renderBoard();
    renderRecent();
  } catch {
    /* keep last view */
  }
  refreshTimer = setTimeout(refresh, 4000);
}

function renderContext() {
  const d = S.dash;
  $('#context').innerHTML = `
    <span class="ctx"><strong>${esc(S.user.name)}</strong> · ${esc(S.user.roleLabel)}</span>
    <span class="ctx">${esc(S.user.outlet ? d.outlet.name : 'Both outlets')}</span>
    <span class="ctx">${esc(d.shift.en)} shift · ${esc(d.shift.hours)}</span>`;
  $('#clock').textContent = `${S.boot.clock.demo ? 'Demo clock' : 'IST'} ${d.clock}`;
}

function tabsFor(views) {
  const t = [];
  if (views.owner) t.push(['owner', 'Owner overview']);
  if (views.manager) t.push(['manager', S.user.role === 'owner' ? 'Outlet & approvals' : 'Shift & approvals', views.manager.approvals.length]);
  if (views.cashier) t.push(['cashier', 'Cash & expenses']);
  if (views.inventory) t.push(['inventory', 'Inventory']);
  if (views.orders) t.push(['orders', 'Table orders']);
  t.push(['activity', 'Voice log']);
  return t;
}

function renderBoard() {
  const views = S.dash.views;
  const tabs = tabsFor(views);
  if (!S.tab || !tabs.some(([id]) => id === S.tab)) S.tab = tabs[0][0];
  $('#tabs').innerHTML = tabs
    .map(([id, label, count]) => `<button type="button" class="tab" role="tab" aria-selected="${id === S.tab}" data-tab="${id}">${esc(label)}${count ? `<span class="count">${count}</span>` : ''}</button>`)
    .join('');
  const render = { owner: viewOwner, manager: viewManager, cashier: viewCashier, inventory: viewInventory, orders: viewOrders, activity: viewActivity }[S.tab];
  const focusInside = $('#views').contains(document.activeElement) && document.activeElement.matches('input');
  if (focusInside) return; // don't wipe a field the user is typing in
  $('#views').innerHTML = render(views[S.tab]);
  if (S.tab === 'owner') wireChart();
}

function outletPicker() {
  if (S.user.role !== 'owner') return '';
  return `<select class="select-all" data-outlet aria-label="Outlet">${S.boot.outlets.map((o) => `<option value="${o.id}" ${o.id === S.outlet ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
}

function tile(k, v, s = '', cls = '') {
  return `<div class="tile ${cls}"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
}

function viewOwner(v) {
  const m = v.marginToday;
  const outletName = (id) => S.boot.outlets.find((o) => o.id === id).name;
  const mix = v.today.mixPct;
  return `
  <div class="view-head"><h2>Today, both outlets</h2><span class="sub">Live from voice entries + sales records · updated ${esc(S.dash.clock)}</span></div>
  <div class="grid tiles">
    ${tile('Sales today', inr(v.today.total), `${v.today.orders} orders · avg ${inr(v.today.aov)}`)}
    ${tile('Expenses today', inr(v.expensesToday.total), `${v.expensesToday.count} entries`)}
    ${tile(`Margin before salaries &amp; rent<span class="est">Estimate</span>`, `${m.pct}%`, `Not yet recorded: ${m.missing.join(', ')}`, 'estimate')}
    ${tile('This week', inr(v.week.total), `${v.week.orders} orders`)}
  </div>
  <div class="grid two section-gap">
    ${v.perOutlet.map((o) => `<div class="panel"><h3>${esc(o.name)}</h3><div class="grid tiles">
      ${tile('Sales', inr(o.today.total), `${o.today.orders} orders`)}${tile(`Margin<span class="est">Est.</span>`, `${o.margin.pct}%`, '', 'estimate')}</div></div>`).join('')}
  </div>
  <div class="panel section-gap">
    <h3>Sales, last 7 days</h3>
    <div class="legend">${v.perOutlet.map((o, i) => `<span><i style="background:var(--series-${i + 1})"></i>${esc(o.name)}</span>`).join('')}</div>
    ${trendChart(v.trend, v.perOutlet.map((o) => o.outletId))}
    <details class="table-view"><summary>Show as table</summary><table><thead><tr><th>Day</th>${v.perOutlet.map((o) => `<th class="num">${esc(o.name)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
      ${v.trend.map((d) => `<tr><td>${dayLabel(d)}</td>${v.perOutlet.map((o) => `<td class="num">${inr(d.byOutlet[o.outletId])}</td>`).join('')}<td class="num">${inr(d.total)}</td></tr>`).join('')}</tbody></table></details>
    <div class="caption">Today is partial (demo clock ${esc(S.dash.clock)}). ${esc(outletName('indiranagar'))} vs ${esc(outletName('koramangala'))}.</div>
  </div>
  <div class="panel section-gap">
    <h3>Payment mix today</h3>
    <div class="mix" role="img" aria-label="UPI ${mix.upi}%, cash ${mix.cash}%, card ${mix.card}%">
      ${[['upi', 'UPI', 1], ['cash', 'Cash', 2], ['card', 'Card', 3]].map(([k, l, s]) => `<div style="flex:${Math.max(mix[k], 0.5)};background:var(--series-${s})">${mix[k] >= 9 ? `${l} ${mix[k]}%` : ''}</div>`).join('')}
    </div>
    <div class="mix-legend">${[['upi', 'UPI', 1], ['cash', 'Cash', 2], ['card', 'Card', 3]].map(([k, l, s]) => `<span><i style="background:var(--series-${s})"></i>${l}: ${inr(v.today.mix[k])} (${mix[k]}%)</span>`).join('')}</div>
  </div>
  <p class="caption">Margin = sales − recipe ingredient cost (incl. masala, cream, gas per plate) − recorded expenses. It is an estimate until salaries, rent and electricity are recorded.</p>`;
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLabel = (d) => (d.isToday ? 'Today' : `${WD[d.weekday]} ${d.dateKey.slice(8)}`);

function trendChart(trend, outletIds) {
  const W = 640, H = 230, L = 52, B = 28, T = 16;
  const plotW = W - L - 8, plotH = H - B - T;
  const max = Math.max(1, ...trend.flatMap((d) => outletIds.map((id) => d.byOutlet[id])));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const y = (v) => T + plotH - (v / top) * plotH;
  const gw = plotW / trend.length;
  const bw = Math.min(24, (gw - 16) / 2);
  const grid = [];
  for (let v = 0; v <= top; v += step) grid.push(`<line x1="${L}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`}</text>`);
  const bars = trend.map((d, i) => {
    const gx = L + i * gw + gw / 2;
    const marks = outletIds.map((id, k) => {
      const x = gx - bw - 1 + k * (bw + 2);
      const v = d.byOutlet[id];
      const yy = y(v);
      const h = Math.max(0, T + plotH - yy);
      const r = Math.min(4, h);
      const path = h > 0 ? `M${x},${T + plotH} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${T + plotH} Z` : '';
      const label = d.isToday ? `<text class="today-label" x="${x + bw / 2}" y="${yy - 5}" text-anchor="middle">${Math.round(v / 1000)}k</text>` : '';
      return `<path class="bar" d="${path}" fill="var(--series-${k + 1})"/>${label}`;
    }).join('');
    const tip = `${dayLabel(d)} · ${outletIds.map((id) => `${S.boot.outlets.find((o) => o.id === id).name} ${inr(d.byOutlet[id])}`).join(' · ')}`;
    return `<g><rect class="hit" x="${L + i * gw}" y="${T}" width="${gw}" height="${plotH}" data-tip="${esc(tip)}"/>${marks}<text class="axis-x" x="${gx}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${d.isToday ? 'var(--ink)' : 'var(--ink-3)'}" font-weight="${d.isToday ? 700 : 400}">${dayLabel(d)}</text></g>`;
  }).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily sales for the last 7 days by outlet"><g class="grid axis">${grid.join('')}</g>${bars}</svg><div class="tooltip" id="chart-tip"></div></div>`;
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function wireChart() {
  const chart = $('#views .chart');
  if (!chart) return;
  const tip = $('#chart-tip');
  chart.querySelectorAll('.hit').forEach((r) => {
    r.addEventListener('pointerenter', () => {
      tip.textContent = r.dataset.tip;
      const box = r.getBoundingClientRect();
      const host = chart.getBoundingClientRect();
      tip.style.left = `${box.left - host.left + box.width / 2}px`;
      tip.style.top = `${box.top - host.top + 18}px`;
      tip.classList.add('show');
    });
    r.addEventListener('pointerleave', () => tip.classList.remove('show'));
  });
}

function viewManager(v) {
  const c = v.cash;
  const variance = c.variance == null ? 'not counted yet' : `${c.variance >= 0 ? '+' : '−'}${inr(Math.abs(c.variance))} vs expected`;
  return `
  <div class="view-head"><h2>${esc(S.dash.outlet.name)} · ${esc(S.dash.shift.en)} shift</h2>${outletPicker()}</div>
  <div class="grid tiles">
    ${tile('Sales today', inr(v.sales.total), `${v.sales.orders} orders · UPI ${v.sales.mixPct.upi}%`)}
    ${tile('Active tables', v.activeTables, 'see Table orders')}
    ${tile('Cash in drawer (expected)', inr(c.expected), `float ${inr(c.float)} + cash sales ${inr(c.cashSales)} − cash out ${inr(c.cashExpenses)}`)}
    ${tile('Counted cash', c.counted == null ? '—' : inr(c.counted), variance, c.variance ? 'estimate' : '')}
  </div>
  <div class="grid two section-gap">
    <div class="panel"><h3>Pending approvals</h3>
      ${v.approvals.length ? v.approvals.map((a) => `<div class="approve-row"><div><strong>${inr(a.amount)}</strong> · ${esc(a.category ?? '')} · ${esc(a.method ?? '')}<div class="caption">${esc(a.requestedByName)} at ${esc(a.time)} · ${esc(a.reason)}${a.note ? ` · “${esc(a.note)}”` : ''}</div></div>
        <div class="card-actions"><button class="btn good small" data-approve="${a.id}" data-decision="approve">Approve</button><button class="btn small" data-approve="${a.id}" data-decision="reject">Reject</button></div></div>`).join('') : '<p class="muted">Nothing waiting.</p>'}
    </div>
    <div class="panel"><h3>Low stock</h3>
      ${v.lowStock.length ? `<table><tbody>${v.lowStock.map((r) => `<tr><td>${esc(r.name)}</td><td class="num status-low">${qty(r.closing)} ${esc(r.unit)}</td><td class="num muted">reorder at ${r.reorder}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">All items above reorder level.</p>'}
    </div>
  </div>
  <div class="panel section-gap"><h3>Close the shift: count the drawer</h3>
    <form class="cash-form" data-cashform><input type="number" min="0" step="1" placeholder="Counted ₹" aria-label="Counted cash" required><button class="btn" type="submit">Save count</button></form>
    <table class="section-gap"><thead><tr><th>Shift</th><th class="num">Expected</th><th class="num">Counted</th><th class="num">Variance</th></tr></thead><tbody>
      ${v.cashHistory.map((h) => `<tr><td>${esc(h.dateKey)} ${esc(h.shiftLabel)}</td><td class="num">${inr(h.expected)}</td><td class="num">${inr(h.counted)}</td><td class="num ${h.variance < 0 ? 'status-low' : ''}">${h.variance === 0 ? '0' : `${h.variance > 0 ? '+' : '−'}${inr(Math.abs(h.variance))}`}</td></tr>`).join('')}
    </tbody></table></div>`;
}

function viewCashier(v) {
  const c = v.cash;
  return `
  <div class="view-head"><h2>${esc(S.dash.shift.en)} shift cash</h2><span class="sub">Expenses over ${inr(v.limit)} go to the manager for approval</span></div>
  <div class="grid tiles">
    ${tile('Expected in drawer', inr(c.expected), `float ${inr(c.float)} + cash sales ${inr(c.cashSales)} − cash out ${inr(c.cashExpenses)}`)}
    ${tile('Cash sales this shift', inr(c.cashSales))}
    ${tile('Cash paid out this shift', inr(c.cashExpenses))}
  </div>
  <div class="panel section-gap"><h3>Expenses today</h3><table><thead><tr><th>Time</th><th>Who</th><th>What</th><th>Paid by</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>
    ${v.expensesToday.map((e) => `<tr class="${S.card?.recordId === e.id ? 'flash' : ''}"><td>${esc(e.time)}</td><td>${esc(e.userName ?? '')}</td><td>${esc(e.category.replace('_', ' '))}${e.source === 'voice' ? ' 🎙' : ''}</td><td>${esc(e.method.replace('_', ' '))}</td><td class="num">${inr(e.amount)}</td><td><span class="pill ${e.status}">${esc(STATUS[e.status] ?? e.status)}</span></td></tr>`).join('')}
  </tbody></table></div>`;
}

function viewInventory(v) {
  return `
  <div class="view-head"><h2>Stock today · ${esc(S.dash.outlet.name)}</h2>${outletPicker()}</div>
  <div class="panel"><table><thead><tr><th>Item</th><th class="num">Opening</th><th class="num">Received</th><th class="num">Used</th><th class="num">Wasted</th><th class="num">Adj.</th><th class="num">Closing</th><th></th></tr></thead><tbody>
    ${v.ledger.map((r) => `<tr class="${S.card?.fields?.itemId === r.itemId && S.card?.status === 'saved' ? 'flash' : ''}"><td><strong>${esc(r.name)}</strong> <span class="muted">${esc(r.hi)}</span></td><td class="num">${qty(r.opening) || 0}</td><td class="num">${qty(r.receipts)}</td><td class="num">${qty(r.usage)}</td><td class="num">${qty(r.wastage)}</td><td class="num">${qty(r.adjustments)}</td><td class="num"><strong>${qty(r.closing) || 0}</strong> ${esc(r.unit)}</td><td>${r.low ? `<span class="lowbadge">▼ Low (reorder ${r.reorder})</span>` : '<span class="okbadge">OK</span>'}</td></tr>`).join('')}
  </tbody></table>
  <div class="caption">Closing = opening + received − used − wasted ± adjustments. Every change is a ledger entry; undo adds a reversal, nothing is deleted.</div></div>
  <div class="panel section-gap"><h3>Today's stock entries</h3><table><thead><tr><th>Time</th><th>Who</th><th>Item</th><th>Type</th><th class="num">Qty</th><th>Source</th><th>Status</th></tr></thead><tbody>
    ${v.movements.slice(0, 15).map((m) => `<tr><td>${esc(m.time)}</td><td>${esc(m.userName ?? '')}</td><td>${esc(m.itemName)}</td><td>${esc(m.type)}</td><td class="num">${qty(m.qty)} ${esc(m.unit)}</td><td>${esc(SOURCE[m.source] ?? m.source)}</td><td><span class="pill ${m.status}">${esc(STATUS[m.status] ?? m.status)}</span></td></tr>`).join('')}
  </tbody></table></div>`;
}

function viewOrders(v) {
  return `
  <div class="view-head"><h2>Table orders · ${esc(S.dash.outlet.name)}</h2>${outletPicker()}</div>
  <div class="grid tables">${v.tables
    .map((t) => `<div class="tcard ${t.lines.length ? '' : 'empty'} ${t.highlight ? 'highlight' : ''}"><h4><span>Table ${t.tableNo}</span><span>${t.total ? inr(t.total) : ''}</span></h4>
      ${t.lines.length ? `<ul>${t.lines.map((l) => `<li>${l.qty} × ${esc(l.name)}</li>`).join('')}</ul>` : '<span>Free</span>'}</div>`)
    .join('')}</div>`;
}

function viewActivity(v) {
  return `
  <div class="view-head"><h2>Voice log</h2><span class="sub">Every voice command: what was said, how it was read, and what happened</span></div>
  <ol class="acts">${v.commands
    .filter((c) => c.status !== 'reply')
    .map((c) => `<li class="act"><div class="when">${esc(c.time)}</div><div>
      <div><span class="who">${esc(c.userName)}</span> · <span class="orig">“${esc(c.transcript || '(nothing heard)')}”</span></div>
      ${c.roman && c.roman !== (c.transcript || '').toLowerCase() ? `<div class="roman">${esc(c.roman)}</div>` : ''}
      <div class="meta"><span class="tag">${esc(LANG_TAG[c.lang] ?? '')}</span><span>conf ${Math.round((c.asrConfidence ?? 0) * 100)}%</span>${c.signal?.whisper ? '<span class="badge whisper">whisper</span>' : ''}${c.signal?.noisy ? '<span class="badge noisy">noisy</span>' : ''}<span>${c.parsedBy === 'llm' ? 'AI fallback' : 'rules'}</span>${c.summary ? `<span>→ ${esc(c.summary)}</span>` : ''}</div>
      ${c.replyText ? `<div class="roman">Reply: ${esc(c.replyText)}</div>` : ''}
      <details><summary>Parsed action &amp; history</summary><pre>${esc(JSON.stringify({ intent: c.intent, fields: c.fields, history: c.history }, null, 2))}</pre></details>
    </div><span class="pill ${c.status}">${esc(STATUS[c.status] ?? c.status)}</span></li>`)
    .join('')}</ol>`;
}

function renderRecent() {
  const mine = (S.dash.views.activity.commands ?? []).filter((c) => c.userName === S.user.short && c.status !== 'reply').slice(0, 5);
  $('#recent').innerHTML = mine.length
    ? mine.map((c) => `<li><span>${esc(c.summary ?? c.transcript)}</span><span class="pill ${c.status}">${esc(STATUS[c.status] ?? c.status)}</span></li>`).join('')
    : '<li class="muted">Nothing yet.</li>';
}

function wireBoard() {
  $('#tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    S.tab = t.dataset.tab;
    renderBoard();
  });
  $('#views').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-approve]');
    if (!b) return;
    try {
      await api(`/api/approvals/${b.dataset.approve}`, { body: { decision: b.dataset.decision } });
      toast(b.dataset.decision === 'approve' ? 'Approved and saved' : 'Rejected');
      refresh();
    } catch (err) {
      toast(err.message, 'alert');
    }
  });
  $('#views').addEventListener('change', (e) => {
    if (e.target.matches('[data-outlet]')) {
      S.outlet = e.target.value;
      refresh();
    }
  });
  $('#views').addEventListener('submit', async (e) => {
    if (!e.target.matches('[data-cashform]')) return;
    e.preventDefault();
    const input = e.target.querySelector('input');
    try {
      const r = await api('/api/cash-count', { body: { amount: Number(input.value) } });
      toast(`Count saved. Variance ${r.variance >= 0 ? '+' : '−'}${inr(Math.abs(r.variance))}`);
      input.value = '';
      input.blur();
      refresh();
    } catch (err) {
      toast(err.message, 'alert');
    }
  });
}

// ------------------------------------------------------------------ boot

async function boot() {
  S.boot = await api('/api/bootstrap');
  $('#brand-sub').textContent = `${S.boot.restaurant.name} · ${S.boot.restaurant.city}`;
  const ai = $('#ai-status');
  ai.textContent = S.boot.llm.message;
  ai.classList.toggle('on', S.boot.llm.enabled);
  wireMic();
  wireCard();
  wireBoard();
  $('#switch-user').onclick = signOut;
  $('#reset-demo').onclick = async () => {
    await api('/api/reset', { body: {} });
    S.card = null;
    S.boot = await api('/api/bootstrap');
    toast('Demo data reset');
    if (S.user) enterApp();
  };
  // Demo shortcut: /?as=kiran signs in with that person's demo PIN (shown on the login screen anyway).
  const as = new URLSearchParams(location.search).get('as');
  const asUser = as && S.boot.users.find((u) => u.id === as);
  if (asUser) {
    history.replaceState(null, '', location.pathname);
    const r = await api('/api/login', { body: { userId: asUser.id, pin: asUser.demoPin } });
    Object.assign(S, { token: r.token, user: r.user });
    sessionStorage.setItem('rv-token', r.token);
    sessionStorage.setItem('rv-user', JSON.stringify(r.user));
    enterApp();
    return;
  }
  if (S.token && S.user) {
    try {
      await api('/api/dashboard');
      enterApp();
      return;
    } catch {
      /* fall through to login */
    }
  }
  renderLogin();
}

boot().catch((err) => {
  document.body.insertAdjacentHTML('afterbegin', `<div class="unsupported">Could not start: ${esc(err.message)}</div>`);
});
