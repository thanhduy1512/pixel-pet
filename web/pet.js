/* Pixel Pet: Dexter stays in one spot on the desktop and keeps your todos.
   Runs inside the Swift shell (mac/main.swift), which owns the window, todos, alarms, voice and the menu bar.
   Also runs in a plain browser for development (alarms then fire from setTimeout, no voice).

   Swift -> JS:  Pet.set({ appearance, petDef, fx, fy, idle, claude, claudeAt }), Pet.todos({ open, history, dueHistory }),
                 Pet.alarm({ todo, early }), Pet.hover(bool), Pet.voice({ text, final, error }), Pet.openTodo(), Pet.showList()
   JS -> Swift:  { type: 'ready' | 'hits' | 'drag' | 'pos' | 'focus' | 'blur' | 'add' | 'done' | 'snooze' | 'voice' | 'log', ... } */
(function () {
  'use strict';
  var canvas = document.getElementById('c'), bubble = document.getElementById('bubble'), tools = document.getElementById('tools');
  var opts = { autoSize: false };
  var px = DexterPixel.create(canvas, opts);
  var native = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pet);

  var cfg = { size: 3, fx: 0.96, fy: 1 };                  // size = screen px per game px; fx/fy = where he stands (0..1 of the screen)
  var look = PetLook.apply(PetLook.defaults());             // outfit + look options for px.hero (see appearance.js)
  var uiPrefs = PetLook.defaults().ui;                      // toolbar position + UI style
  var sprite = null;                                        // an imported sprite pet, or null for Dexter
  var world = { idle: 0, claude: '', claudeAt: 0 };         // idle = seconds since last keyboard/mouse input
  var data = { open: [], history: [], dueHistory: [] };     // from Swift: open todos (sorted by due), past task texts, past deadline answers
  var me = { x: 60, y: 0, flip: false, act: 'idle', mode: 'idle', mood: undefined, phase: 0, until: 0, held: false, vx: 0, runT: -1 };   // vx/runT: drag speed and when it last moved sideways
  var ui = null, alarmQ = [], drag = null, t = 0, last = 0, lastHits = '';
  var hover = false, hoverOffT = 0, listening = false;

  function post(m) { if (native) window.webkit.messageHandlers.pet.postMessage(m); }
  window.addEventListener('error', function (e) { post({ type: 'log', msg: e.message + ' (pet.js:' + e.lineno + ')' }); });

  /* ---------- size and spot ---------- */
  function fit() {
    var w = innerWidth, h = innerHeight, dpr = devicePixelRatio || 1, sd = cfg.size * dpr;
    opts.targetHeight = h * dpr / sd; opts.targetWidth = w * dpr / sd;   // makes dexter.js pick exactly `size` px per game px
    px.resize(w, h);
    place();
  }
  function ground() { return Math.floor(innerHeight / px.S) - 2; }
  function maxX() { return Math.floor(innerWidth / px.S) - 12; }
  function clampX(x) { var b = PetLook.box(sprite); return Math.max(b.ax, Math.min(Math.floor(innerWidth / px.S) - (b.w - b.ax) - 2, x)); }
  function clampY(y) { return Math.max(PetLook.box(sprite).ay + 1, Math.min(ground(), y)); }
  function place() { me.x = clampX(cfg.fx * innerWidth / px.S); me.y = clampY(cfg.fy * innerHeight / px.S); }

  /* ---------- behaviour ---------- */
  var ACTS = { idle: 'idle', read: 'read', think: 'think', wave: 'wave', cheer: 'cheer', sleep: 'lay', type: 'type', surprised: 'surprised', land: 'land', alarm: 'wave' };
  function act(name, secs, mood) { me.act = name; me.mode = ACTS[name]; me.mood = mood; me.until = t + (secs || 3); me.since = t; }
  function kind() { return ui ? ui.kind : ''; }
  function blocking() { return kind() === 'ask' || kind() === 'alarm'; }     // nothing else may replace these
  function busy() { return blocking() || kind() === 'list'; }

  function pick() {
    if (kind() === 'alarm') return act(Math.random() < 0.5 ? 'alarm' : 'cheer', 1.2, 'wow');
    if (kind() === 'ask') return act(listening ? 'idle' : 'think', 2, listening ? 'talk' : undefined);
    if (world.claude === 'working') return act('type', 4);
    if (world.idle > 180) { if (!ui) say('z z Z', 0, 'zz'); return act('sleep', 4); }
    var r = Math.random();                                          // stays in his spot, no chatter
    if (r < 0.75) return act('idle', 5 + Math.random() * 6);
    if (r < 0.88) return act('read', 6 + Math.random() * 6);
    return act('think', 3);
  }

  function update(dt) {
    t += dt;
    if (ui && ui.until && t > ui.until) setUI(null);
    if (kind() === 'list' && !hover && t - hoverOffT > 6) setUI(null);   // list closes itself when you move away
    if (!blocking() && alarmQ.length && !me.held) { setUI(Object.assign({ kind: 'alarm' }, alarmQ.shift())); pick(); }
    if (me.held) {                                          // dragged: run toward where you pull him, dangle when you stop
      var running = dragRunning();
      if (!running) { me.vx = 0; me.phase += dt * 4; }
      me.mode = running ? 'run' : 'fall'; me.mood = running ? 'grin' : 'wow';
      return;
    }
    me.phase += dt * 3;
    if (me.act === 'sleep' && world.idle < 2) { wake(); return; }
    if (t >= me.until) pick();
  }

  function dragRunning() { return t - me.runT < 0.15; }

  function wake() { if (kind() === 'zz') setUI(null); act('surprised', 1, 'wow'); }

  function onClaude(s) {
    if (busy() || me.held) return;
    if (s === 'done') { act('cheer', 2.5, 'grin'); say('Claude is done!', 3); }
    else if (s === 'waiting') { act('wave', 2.5, 'talk'); say('Claude needs you', 4); }
    else if (s === 'working') act('type', 4);
  }

  /* ---------- drawing ---------- */
  function dexRect() { var s = px.S, b = PetLook.box(sprite); return [(me.x - b.ax) * s, (me.y - b.ay) * s, b.w * s, b.h * s]; }
  function rectOf(el) { var b = el.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }

  function draw() {
    px.clear();
    var img = sprite && PetLook.image(sprite);
    if (img && PetLook.ready(img)) PetLook.drawSprite(px, sprite, img, me.held ? (dragRunning() ? 'run' : 'held') : me.act, me.held ? t : t - (me.since || 0), me.x, me.y, me.flip);
    else if (!sprite) px.hero(Math.round(me.x), Math.round(me.y), { outfit: look.outfit, look: look.look, mode: me.mode, phase: me.phase, t: t, flip: me.flip, mood: me.mood });
    var s = px.S, bx = PetLook.box(sprite), top = (me.y - bx.ay) * s, left = (me.x - bx.ax) * s;
    var showTools = (hover || t - hoverOffT < 0.8) && kind() !== 'ask' && kind() !== 'alarm' && !me.held, above = 0;
    if (tools.hidden === showTools) tools.hidden = !showTools;
    if (showTools) {
      var below = uiPrefs.toolbar !== 'side', tw = tools.offsetWidth, th = tools.offsetHeight, tx, ty;
      tools.classList.toggle('row', below);
      if (below) {                                            // a row under the pet, or over its head when it sits on the screen edge
        tx = Math.max(4, Math.min(innerWidth - tw - 4, left + (bx.w * s - tw) / 2));
        ty = top + bx.h * s + 6;
        if (ty + th > innerHeight - 4) { ty = top - th - 6; above = th + 6; }
      } else {                                                // a column beside the pet
        tx = left + (bx.w + 1) * s; ty = Math.max(4, top);
        if (tx + tw > innerWidth - 4) tx = left - s - tw;
      }
      tools.style.transform = 'translate(' + Math.round(tx) + 'px,' + Math.round(ty) + 'px)';
    }
    if (ui) {
      var w = bubble.offsetWidth, h = bubble.offsetHeight;
      var x = Math.max(6, Math.min(innerWidth - w - 6, me.x * s - w / 2)), y = top - 3 * s - h - above;
      if (y < 6) y = Math.min(innerHeight - h - 6, me.y * s + 6);   // no room above his head: show it below his feet
      bubble.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    }
    // Tell Swift where the clickable parts are; everywhere else clicks pass through to the desktop.
    var rects = [dexRect()];
    if (ui) rects.push(rectOf(bubble));
    if (showTools) rects.push(rectOf(tools));
    var key = JSON.stringify(rects.map(function (r) { return r.map(Math.round); }));
    if (key !== lastHits) { lastHits = key; post({ type: 'hits', rects: JSON.parse(key) }); }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (now - last < 1000 / 31) return;                      // ~30 fps is plenty for pixel art
    var dt = Math.min(0.1, (now - last) / 1000); last = now;
    update(dt); draw();
  }

  /* ---------- bubbles ---------- */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function btns(list) { return '<div class="row">' + list.map(function (b) { return '<button data-a="' + b[0] + '">' + b[1] + '</button>'; }).join('') + '</div>'; }
  function say(text, secs, k) { setUI({ kind: k || 'say', html: '<p>' + esc(text) + '</p>', until: secs ? t + secs : 0 }); }
  var MIC = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 1h4v1h1v7h-1v1H6V9H5V2h1zM3 7h1v2h1v1h1v1h4v-1h1V9h1V7h1v2h-1v1h-1v1h-2v2h2v1H5v-1h2v-2H5v-1H4V9H3z"/></svg>';
  var SNIP = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 1h4v2H3v2H1zM11 1h4v4h-2V3h-2zM1 11h2v2h2v2H1zM13 11h2v4h-4v-2h2zM5 6h6v1H5zM5 9h4v1H5z"/></svg>';
  var LIST = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h2v2H2zM6 3h8v2H6zM2 7h2v2H2zM6 7h8v2H6zM2 11h2v2H2zM6 11h8v2H6z"/></svg>';

  function setUI(u) {
    var wasAsk = kind() === 'ask';
    if (wasAsk && listening && (!u || u.kind !== 'ask')) voice(false);
    ui = u;
    if (!ui) bubble.hidden = true;
    else {
      bubble.className = 'bubble ' + ui.kind;
      bubble.innerHTML = ui.kind === 'ask' ? askHTML(ui) : ui.kind === 'alarm' ? alarmHTML(ui) : ui.kind === 'list' ? listHTML() : ui.html;
      bubble.hidden = false;
      var inp = bubble.querySelector('input');
      if (inp) { suggest(); setTimeout(function () { inp.focus(); }, 40); }
    }
    var isAsk = kind() === 'ask';
    if (isAsk && !wasAsk) post({ type: 'focus' });            // Swift makes the window key so you can type
    if (!isAsk && wasAsk) post({ type: 'blur' });             // ...and gives focus back to the app you were in
  }

  function field(ph, value) {
    return '<div class="field"><div class="wrap"><div class="ghost"></div><input maxlength="140" autocomplete="off" spellcheck="false" data-ph="' + ph + '" value="' + esc(value || '') + '"></div>' +
      '<button class="mic' + (listening ? ' on' : '') + '" data-a="mic" title="Speak" aria-label="Speak">' + MIC + '</button></div>' +
      '<div class="chips"></div><p class="err" hidden></p>';
  }

  function askHTML(u) {
    if (u.step === 'task') return '<p>What should I remember?</p>' + field('call mom tomorrow 5pm', u.text) + '<p class="det" hidden></p>' + btns([['cancel', 'Cancel'], ['ok', 'Next']]);
    return '<p>When is <b>' + esc(u.text) + '</b> due?</p>' + field('17:30, in 20m, fri 2pm, none') + btns([['back', 'Back'], ['ok', 'Set alarm']]);
  }

  function alarmHTML(u) {
    if (u.early) return '<p>In 10 min: <b>' + esc(u.todo.text) + '</b></p>' + btns([['ack', 'OK']]);
    return '<p>Time! <b>' + esc(u.todo.text) + '</b></p>' + btns([['snooze', '+10 min'], ['done', 'Done']]);
  }

  function listHTML() {
    var n = data.open.length, now = Date.now();
    if (!n) return '<p>No tasks left. Nice!</p>' + btns([['close', 'Close'], ['new', 'New task']]);
    return '<p><b>' + n + '</b> task' + (n > 1 ? 's' : '') + ' left</p><ul class="tasks">' +
      data.open.map(function (td) {
        var late = td.due && td.due < now;
        return '<li' + (late ? ' class="late"' : '') + '><button class="tick" data-a="tick" data-id="' + esc(td.id) + '" title="Mark done" aria-label="Mark done"></button>' +
          '<span>' + esc(td.text) + '</span><em>' + (td.due ? (late ? 'late ' : '') + label(td.due) : '') + '</em></li>';
      }).join('') + '</ul>' + btns([['close', 'Close'], ['new', 'New task']]);
  }

  /* ---------- suggestions: ghost text (Tab fills it) and a feed of past answers ---------- */
  function uniq(list) { var seen = {}; return list.filter(function (s) { var k = s.toLowerCase(); if (!s || seen[k]) return false; seen[k] = 1; return true; }); }
  function pool() {
    if (ui.step === 'task') {
      var openSet = {}; data.open.forEach(function (td) { openSet[td.text.toLowerCase()] = 1; });
      return uniq(data.history).filter(function (s) { return !openSet[s.toLowerCase()]; });   // skip ones already on the list
    }
    return uniq(data.dueHistory.concat(['in 30m', 'in 1h', '17:00', 'tomorrow 9am', 'none']));
  }

  function suggest() {
    var inp = bubble.querySelector('input'); if (!inp || kind() !== 'ask') return;
    var v = inp.value, lv = v.trim().toLowerCase();
    var list = pool().filter(function (s) { var k = s.toLowerCase(); return k !== lv && (!lv || k.indexOf(lv) >= 0); });
    list.sort(function (a, b) { return (b.toLowerCase().indexOf(lv) === 0) - (a.toLowerCase().indexOf(lv) === 0); });  // prefix matches first
    var top = list[0] || '';
    ui.suggest = top;
    var ghost = bubble.querySelector('.ghost');
    // Todoist-style: a date inside the task is highlighted and becomes the deadline
    var det = ui.step === 'task' && v ? extractDue(v, new Date()) : null;
    if (det && det.phrase.toLowerCase() === ui.ignore) det = null;
    ui.det = det;
    var typed = det ? esc(v.slice(0, det.start)) + '<mark>' + esc(det.phrase) + '</mark>' + esc(v.slice(det.end)) : esc(v);
    var more = v && top.toLowerCase().indexOf(v.toLowerCase()) === 0 ? esc(top.slice(v.length)) + '<i>Tab</i>' : '';
    ghost.innerHTML = v ? '<span>' + typed + '</span>' + more : top ? esc(top) + '<i>Tab</i>' : '';   // empty box: the whole suggestion, then the hint
    ghost.scrollLeft = inp.scrollLeft;
    var dl = bubble.querySelector('.det'), ok = bubble.querySelector('[data-a=ok]');
    if (dl) {
      dl.hidden = !det;
      dl.innerHTML = det ? 'Due <b>' + esc(label(det.due)) + '</b><button data-a="nodue" title="Not a date: ignore it" aria-label="Ignore this date">×</button>' : '';
      ok.textContent = det ? 'Add' : 'Next';
    }
    inp.placeholder = top ? '' : inp.dataset.ph;                  // never a placeholder under the ghost text
    bubble.querySelector('.chips').innerHTML = list.slice(0, 4).map(function (s) { return '<button data-a="chip" data-v="' + esc(s) + '">' + esc(s) + '</button>'; }).join('');
  }

  function fill(text) { var inp = bubble.querySelector('input'); if (!inp) return; inp.value = text; suggest(); inp.focus(); }
  function showErr(text) { var e = bubble.querySelector('.err'); if (e) { e.textContent = text; e.hidden = !text; } }

  /* ---------- voice (Swift runs macOS speech recognition and streams text back) ---------- */
  function voice(on) {
    if (on && !native) { showErr('Voice works in the Mac app.'); return; }
    listening = on; post({ type: 'voice', on: on });
    var m = bubble.querySelector('.mic'); if (m) m.classList.toggle('on', on);
    if (on) { showErr(''); act('idle', 2, 'talk'); }
  }

  /* ---------- actions ---------- */
  function openTodo(withVoice) {
    if (blocking()) return;
    if (me.act === 'sleep') wake();
    setUI({ kind: 'ask', step: 'task' }); act('think', 2);
    if (withVoice) setTimeout(function () { voice(true); }, 60);
  }
  function showList() { if (blocking()) return; setUI({ kind: 'list' }); hoverOffT = t; }

  /* ---------- snip text (Swift runs screencapture + Vision OCR and puts the text on the clipboard) ---------- */
  function oneLine(text) { return String(text).split(/\s*\n\s*/).join(' ').trim(); }
  function startSnip() {
    if (!native) { say('Snip works in the Mac app.', 3); return; }
    post({ type: 'snip' });
  }
  function snipped(r) {
    if (r.cancel) return act('idle', 1);
    if (r.error) { if (!blocking()) say(r.error, 4); return act('surprised', 1.2, 'wow'); }
    var text = r.text || '';
    if (kind() === 'ask' && text) { fill(oneLine(text).slice(0, 200)); return act('cheer', 1.2, 'grin'); }   // snipped while writing a task: it goes into the box
    if (blocking()) return;
    if (me.act === 'sleep') wake();
    if (!text) { act('surprised', 1.2, 'wow'); return say("I couldn't find any text there.", 3); }
    var line = oneLine(text), lines = text.split('\n').length;
    act('cheer', 2, 'grin');
    setUI({ kind: 'snip', text: text, until: t + 6,
      html: '<p>Copied' + (lines > 1 ? ' ' + lines + ' lines' : '') + '!</p><p class="snipped">' + esc(line.length > 90 ? line.slice(0, 90) + '…' : line) + '</p>' +
        btns([['snipTask', 'Make it a task'], ['close', 'OK']]) });
  }

  function onAction(a, el) {
    if (a === 'new') return openTodo(false);
    if (a === 'snipTask' && ui && ui.kind === 'snip') { var st = oneLine(ui.text).slice(0, 200); setUI(null); openTodo(false); return fill(st); }
    if (a === 'close') return setUI(null);
    if (a === 'tick') {
      var id = el.dataset.id;
      post({ type: 'done', id: id });
      data.open = data.open.filter(function (td) { return td.id !== id; });
      setUI({ kind: 'list' }); updateBadge(); act('cheer', 1.5, 'grin');
      return;
    }
    if (!ui) return;
    var inp = bubble.querySelector('input'), val = inp ? inp.value.trim() : '';
    if (ui.kind === 'ask') {
      if (a === 'chip') return fill(el.dataset.v);
      if (a === 'nodue') { ui.ignore = ui.det && ui.det.phrase.toLowerCase(); suggest(); inp.focus(); return; }
      if (a === 'mic') return voice(!listening);
      if (listening) voice(false);
      if (a === 'cancel') { setUI(null); act('idle', 2); }
      else if (a === 'back') setUI({ kind: 'ask', step: 'task', text: ui.text });
      else if (a === 'ok' && ui.step === 'task') {
        if (val && ui.det) addTodo(withoutPhrase(inp.value, ui.det), ui.det.due, ui.det.phrase.trim());   // date was in the text: done in one step
        else if (val) setUI({ kind: 'ask', step: 'due', text: val });
      }
      else if (a === 'ok') {
        var due = parseDue(val, new Date());
        if (due === undefined) { showErr("Hmm, I didn't get that. Try 17:30, in 20m, tomorrow 9am, fri 2pm or none."); return; }
        addTodo(ui.text, due, val);
      }
      return;
    }
    if (ui.kind === 'alarm') {
      var aid = ui.todo.id;
      if (a === 'done') { post({ type: 'done', id: aid }); setUI(null); act('cheer', 2, 'grin'); say('Nice work!', 2); }
      else if (a === 'snooze') { post({ type: 'snooze', id: aid, mins: 10 }); setUI(null); act('idle', 2); say('OK, 10 more minutes.', 2); }
      else { setUI(null); act('idle', 1); }
    }
  }

  function addTodo(text, due, dueText) {
    var todo = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: text, due: due, created: Date.now(), dueText: dueText };
    post({ type: 'add', todo: todo });
    if (!native) {   // browser dev: keep the lists and alarms here
      data.open.push(todo); data.history.unshift(todo.text); if (dueText) data.dueHistory.unshift(dueText); updateBadge();
      if (due) setTimeout(function () { Pet.alarm({ todo: todo }); }, Math.min(due - Date.now(), 2147483647));
    }
    setUI(null); act('cheer', 2, 'grin');
    say(due ? 'Got it! Alarm set for ' + label(due) + '.' : 'Got it! Noted, no deadline.', 3);
  }

  function onClick(e) { var b = e.target.closest('button'); if (b) { e.preventDefault(); onAction(b.dataset.a, b); } }
  bubble.addEventListener('click', onClick);
  bubble.addEventListener('input', function (e) { if (e.target.tagName === 'INPUT') { suggest(); showErr(''); } });
  bubble.addEventListener('keyup', function (e) { var g = bubble.querySelector('.ghost'); if (g && e.target.tagName === 'INPUT') g.scrollLeft = e.target.scrollLeft; });
  bubble.addEventListener('keydown', function (e) {
    var inInput = e.target.tagName === 'INPUT';
    if (e.key === 'Tab' && inInput && ui && ui.suggest && e.target.value.trim().toLowerCase() !== ui.suggest.toLowerCase()) { e.preventDefault(); fill(ui.suggest); }
    else if (e.key === 'Enter' && inInput) { e.preventDefault(); onAction('ok'); }
    else if (e.key === 'Escape') { e.preventDefault(); onAction(kind() === 'ask' ? 'cancel' : 'close'); }
  });

  function updateBadge() {
    var b = tools.querySelector('.badge'), n = data.open.length;
    b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n;
  }

  /* Todoist-style: finds a date phrase inside a task, e.g. "call mom tomorrow 5pm" -> { start, end, phrase, due }.
     Longest phrase wins, later in the sentence first. Guards against false hits: a lone number needs "at"/"by",
     a duration needs "in", and "sun"/"sat" alone need "on"/"by". */
  function extractDue(text, now) {
    var re = /\S+/g, toks = [], m, best = null;
    while ((m = re.exec(text))) toks.push({ s: m.index, e: m.index + m[0].length });
    for (var len = Math.min(5, toks.length); len >= 1 && !best; len--) {
      for (var i = toks.length - len; i >= 0; i--) {
        var phrase = text.slice(toks[i].s, toks[i + len - 1].e), core = phrase.toLowerCase().replace(/[,.!?;:]+$/, '');
        if (/^(at|by|on|in|due)\b/.test(core) && len === 1) continue;
        if (/^(none|no|nope|skip|never|no deadline|-)$/.test(core)) continue;
        if (/^\d{1,2}$/.test(core)) continue;                                        // "buy 5 apples"
        if (/^(\d+(\.\d+)?|an?) ?[a-z]+$/.test(core) && !/^\d{1,2}(:\d{2})? ?[ap]\.?m\.?$/.test(core)) continue;   // "2 m cable", but "5pm" is fine
        if (/^(sun|sat)$/.test(core)) continue;                                      // "sun cream"
        var due = parseDue(core, now);
        if (due && text.slice(0, toks[i].s).trim() + text.slice(toks[i + len - 1].e).trim()) { best = { start: toks[i].s, end: toks[i + len - 1].e, due: due }; break; }
      }
    }
    if (!best) return null;
    var before = text.slice(0, best.start), cm = before.match(/(?:^|\s)((?:at|by|on|due|in)\s+)$/i);   // swallow "at" in "at 5pm"
    if (cm) best.start -= cm[1].length;
    best.phrase = text.slice(best.start, best.end);
    return best;
  }
  function withoutPhrase(text, d) { return (text.slice(0, d.start) + ' ' + text.slice(d.end)).replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim(); }

  /* "17:30", "5pm", "in 20m", "2h", "tomorrow 9am", "fri 14:00", "tonight", "noon", "none" -> ms, null (no deadline) or undefined (not understood) */
  function parseDue(s, now) {
    s = s.toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
    if (!s || /^(none|no|nope|skip|never|no deadline|-)$/.test(s)) return null;
    var m = s.match(/^(?:in )?(\d+(?:\.\d+)?|an?) ?(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|wk|wks|weeks?)$/);
    if (m) { var u = m[2][0], n = /^an?$/.test(m[1]) ? 1 : +m[1]; return now.getTime() + Math.round(n * (u === 'm' ? 6e4 : u === 'h' ? 36e5 : u === 'd' ? 864e5 : 6048e5)); }
    var nw = new Date(now);
    if (s === 'next week') { nw.setDate(nw.getDate() + ((8 - nw.getDay()) % 7 || 7)); nw.setHours(9, 0, 0, 0); return nw.getTime(); }   // next Monday 9:00
    if (s === 'weekend' || s === 'this weekend') { nw.setDate(nw.getDate() + ((6 - nw.getDay() + 7) % 7)); nw.setHours(10, 0, 0, 0); if (nw <= now) nw.setDate(nw.getDate() + 7); return nw.getTime(); }

    var days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], addDays = 0, dayGiven = false, wd = -1, tonight = false;
    s = s.replace(/\b(today|tonight|tomorrow|tmrw|tmr|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/, function (w, k) {
      dayGiven = true;
      if (k === 'tomorrow' || k === 'tmrw' || k === 'tmr') addDays = 1;
      else if (k === 'tonight') tonight = true;
      else if (k !== 'today') wd = days.indexOf(k.slice(0, 3));
      return ' ';
    }).replace(/\b(at|by|on)\b/g, ' ').replace(/\b([ap])\.?m\.?/g, '$1m').replace(/\s+/g, ' ').trim();

    var h = tonight ? 20 : 9, mi = 0;
    if (s === 'noon') h = 12;
    else if (s === 'eod') h = 17;
    else if (s) {
      var tm = s.match(/^(\d{1,2})(?:[:.h](\d{2}))? ?(am|pm)?$/);
      if (!tm) return undefined;
      h = +tm[1]; mi = +(tm[2] || 0);
      if (tm[3] === 'pm' && h < 12) h += 12;
      else if (tm[3] === 'am' && h === 12) h = 0;
      else if (!tm[3] && h >= 1 && h <= 6) h += 12;          // "5" almost always means 17:00
      if (h > 23 || mi > 59) return undefined;
    } else if (!dayGiven) return undefined;

    var d = new Date(now); d.setHours(h, mi, 0, 0);
    if (wd >= 0) { d.setDate(d.getDate() + (wd - d.getDay() + 7) % 7); if (d <= now) d.setDate(d.getDate() + 7); }
    else { d.setDate(d.getDate() + addDays); if (!dayGiven && d <= now) d.setDate(d.getDate() + 1); }
    return d > now ? d.getTime() : undefined;
  }

  function label(ms) {
    var d = new Date(ms), n = new Date(), tmr = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
    var hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === n.toDateString()) return hm;
    if (d.toDateString() === tmr.toDateString()) return 'tomorrow ' + hm;
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + ' ' + hm;
  }

  /* ---------- mouse: drag = move him (he stays where you drop him), click = wave, double-click = new todo ---------- */
  function onDex(e) { var r = dexRect(); return e.clientX >= r[0] && e.clientX <= r[0] + r[2] && e.clientY >= r[1] && e.clientY <= r[1] + r[3]; }

  canvas.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || !onDex(e)) return;
    drag = { x: e.clientX, y: e.clientY, ox: me.x - e.clientX / px.S, oy: me.y - e.clientY / px.S, moved: false };
    post({ type: 'drag', on: true }); e.preventDefault();
  });
  window.addEventListener('mousemove', function (e) {
    if (!native) setHover(onDex(e) || (!tools.hidden && tools.contains(e.target)) || (!bubble.hidden && bubble.contains(e.target)));
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) {
      drag.moved = true; me.held = true; me.mode = 'fall'; me.mood = 'wow';
      if (kind() === 'zz') setUI(null);
    }
    if (me.held) {
      var nx = clampX(e.clientX / px.S + drag.ox), dx = nx - me.x;
      me.x = nx; me.y = clampY(e.clientY / px.S + drag.oy);
      me.vx = me.vx * 0.5 + dx * 0.5;                       // smoothed, so a wobble does not flip him back and forth
      if (Math.abs(me.vx) > 0.25) { me.runT = t; me.flip = me.vx < 0; me.phase += Math.min(1.2, Math.abs(dx) * 0.25) + 0.15; }
    }
  });
  window.addEventListener('mouseup', function () {
    if (!drag) return;
    var moved = drag.moved; drag = null; post({ type: 'drag', on: false });
    if (!moved) return poke();
    me.held = false; me.vx = 0; me.runT = -1; act('land', 0.4);
    cfg.fx = me.x * px.S / innerWidth; cfg.fy = me.y * px.S / innerHeight;
    post({ type: 'pos', fx: cfg.fx, fy: cfg.fy });
  });
  canvas.addEventListener('dblclick', function (e) { if (onDex(e)) openTodo(false); });

  function poke() {
    if (blocking()) return;
    if (me.act === 'sleep') return wake();
    act('wave', 1.4, 'grin');
  }
  function setHover(on) { if (hover && !on) hoverOffT = t; hover = on; }

  /* ---------- API for the Swift shell ---------- */
  window.Pet = {
    set: function (o) {
      if (typeof o.fx === 'number' && typeof o.fy === 'number') { cfg.fx = o.fx; cfg.fy = o.fy; place(); }
      if ('petDef' in o) { sprite = o.petDef && o.petDef.type === 'sprite' ? (PetLook.validate(o.petDef).def || null) : null; if (sprite) sprite.id = o.petDef.id; place(); }
      if (o.appearance) {                                   // from the settings window, applied live
        var a = PetLook.normalize(o.appearance);
        look = PetLook.apply(a);
        uiPrefs = a.ui; PetLook.applyTheme(document.documentElement, uiPrefs);
        if (a.size !== cfg.size) { cfg.size = a.size; fit(); }
      }
      if ('idle' in o) world.idle = o.idle;
      if ('claude' in o) world.claude = o.claude || '';
      if ('claudeAt' in o && o.claudeAt !== world.claudeAt) { var first = !world.claudeAt; world.claudeAt = o.claudeAt; if (!first) onClaude(world.claude); }
    },
    todos: function (d) {
      data.open = d.open || []; data.history = d.history || []; data.dueHistory = d.dueHistory || [];
      updateBadge();
      if (kind() === 'list') setUI({ kind: 'list' });
      else if (kind() === 'ask') suggest();
    },
    voice: function (v) {
      if (v.error) { listening = false; var m = bubble.querySelector('.mic'); if (m) m.classList.remove('on'); showErr(v.error); return; }
      if (kind() === 'ask' && typeof v.text === 'string' && v.text) fill(v.text);
      if (v.final) { listening = false; var mm = bubble.querySelector('.mic'); if (mm) mm.classList.remove('on'); }
    },
    hover: setHover,
    snipping: function () { if (!blocking()) setUI(null); act('think', 3); },
    snipped: snipped,
    alarm: function (a) { alarmQ.push(a); },
    openTodo: function () { openTodo(false); },
    showList: showList,
    _parseDue: parseDue,
    _extractDue: extractDue,
    _draw: function () { draw(); },   // for tests: draw one frame now
    _me: function () { return { mode: me.mode, flip: me.flip, held: me.held, act: me.act }; }   // for tests
  };

  tools.innerHTML = '<button data-a="new" title="New task" aria-label="New task">+</button>' +
    '<button data-a="talk" title="Say a task" aria-label="Say a task">' + MIC + '</button>' +
    '<button data-a="snip" title="Snip text from the screen" aria-label="Snip text from the screen">' + SNIP + '</button>' +
    '<button data-a="list" title="Tasks left" aria-label="Tasks left">' + LIST + '<span class="badge" hidden>0</span></button>';
  tools.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'new') openTodo(false);
    else if (b.dataset.a === 'talk') openTodo(true);
    else if (b.dataset.a === 'snip') startSnip();
    else if (b.dataset.a === 'list') { if (kind() === 'list') setUI(null); else showList(); }
  });

  window.addEventListener('resize', fit);
  fit(); act('idle', 3);
  post({ type: 'ready' });
  requestAnimationFrame(frame);
})();
