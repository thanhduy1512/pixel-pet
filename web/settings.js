/* Settings window: which pet, size, Dexter's outfit (presets or custom colours) and look; import / export pet files.
   Every change is sent to Swift, which saves it and passes it to the pet right away.
   Swift -> JS: Settings.load(appearance, pets, snip), Settings.imported({ def } | { error }), Settings.snip(state), Settings.focusSnip(record)
   snip state: { label, ok (registered), isDefault, default, recording?, saved?, cancelled? }
   JS -> Swift: { type: 'ready' | 'save' | 'close' | 'import' | 'savePet' | 'removePet' | 'export' | 'snipRecord' | 'snipCancel' | 'snipReset' } */
(function () {
  'use strict';
  var D = DexterPixel, L = D.LOOKS;
  var native = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.settings);
  var st = PetLook.defaults(), pets = [], t = 0;
  var SIZES = { 1: 'Tiny', 2: 'Small', 3: 'Medium', 4: 'Large', 5: 'XL', 6: 'XXL' };
  var $ = function (id) { return document.getElementById(id); };
  function post(m) { if (native) window.webkit.messageHandlers.settings.postMessage(m); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function current() { for (var i = 0; i < pets.length; i++) if (pets[i].id === st.pet) return pets[i]; return null; }

  /* ---------- canvases ---------- */
  function makePx(canvas, w, h, scale) {
    var o = { autoSize: false }, p = D.create(canvas, o), dpr = devicePixelRatio || 1;
    o.targetHeight = h * dpr / (scale * dpr); o.targetWidth = w * dpr / (scale * dpr);
    p.resize(w, h);
    return p;
  }
  var preview = makePx($('preview'), 200, 250, st.size); preview.size = st.size;

  var thumbs = [];
  PetLook.PRESETS.concat(['custom']).forEach(function (name) {
    var b = document.createElement('button');
    b.className = 'outfit'; b.dataset.outfit = name; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<canvas></canvas>' + name;
    $('outfits').appendChild(b);
    thumbs.push({ name: name, px: makePx(b.querySelector('canvas'), 56, 80, 2) });
  });

  function drawDexter(p, a, name, mode, tt) {
    var o = PetLook.apply(a, name);
    p.hero(Math.round(p.W / 2), p.H - 3, { outfit: o.outfit, look: o.look, mode: mode, phase: tt * 3, t: tt });
  }
  function drawPet(p, def, action, since) {     // sprite pets are drawn at the canvas' own scale, centred
    var img = PetLook.image(def);
    if (!PetLook.ready(img)) { img.onload = render; return; }
    PetLook.drawSprite(p, def, img, action, since, Math.round(p.W / 2 - def.frame.w / 2 + def.anchor.x), p.H - 3 - (def.frame.h - 1 - def.anchor.y));
  }

  function drawThumbs() {
    thumbs.forEach(function (th) { th.px.clear(); drawDexter(th.px, Object.assign({}, st, { outfit: th.name }), '__thumb_' + th.name, 'idle', 0); });
  }

  var ACTIONS = ['idle', 'wave', 'read', 'think', 'cheer', 'sleep'];
  function frame(now) {
    requestAnimationFrame(frame);
    t = now / 1000;
    var slot = Math.floor(t / 2.5), action = ACTIONS[slot % ACTIONS.length], def = current();
    preview.clear();
    if (def) drawPet(preview, def, action, t - slot * 2.5);
    else drawDexter(preview, st, '__preview', action === 'sleep' ? 'idle' : action, t);
  }

  /* ---------- pet cards ---------- */
  function renderPets() {
    var list = [{ id: 'dexter', name: 'Dexter' }].concat(pets);
    $('pets').innerHTML = list.map(function (p) {
      return '<div class="pet" role="button" tabindex="0" data-pet="' + esc(p.id) + '" aria-pressed="' + (p.id === st.pet) + '"><canvas></canvas>' + esc(p.name) +
        (p.id === 'dexter' ? '' : '<button class="x" data-remove="' + esc(p.id) + '" title="Remove ' + esc(p.name) + '" aria-label="Remove ' + esc(p.name) + '">×</button>') + '</div>';
    }).join('');
    list.forEach(function (p, i) {
      var c = $('pets').children[i].querySelector('canvas');
      var scale = p.id === 'dexter' ? 2 : Math.max(1, Math.min(3, Math.floor(50 / Math.max(p.frame.w, p.frame.h * 0.7))));
      var px2 = makePx(c, 56, 80, scale);
      if (p.id === 'dexter') drawDexter(px2, Object.assign({}, st), '__card', 'idle', 0); else drawPet(px2, p, 'idle', 0);
    });
  }

  /* ---------- controls ---------- */
  function swatches(id, colors, key, withNone) {
    var list = (withNone ? [''] : []).concat(colors);
    $(id).innerHTML = list.map(function (c) {
      return '<button class="swatch' + (c ? '' : ' none') + '" data-key="' + key + '" data-val="' + c + '" title="' + (c || 'Default') + '" aria-label="' + (c || 'Default') + '"' + (c ? ' style="background:' + c + '"' : '') + '></button>';
    }).join('');
  }
  function chips(id, values, key) {
    $(id).innerHTML = values.map(function (v) { return '<button class="chip" data-key="' + key + '" data-val="' + v + '">' + v + '</button>'; }).join('');
  }
  swatches('skin', L.skins, 'skin', true);
  swatches('hair', L.hairColors, 'hair', true);
  chips('hairStyle', L.hairStyles, 'hairStyle');
  chips('accessory', L.accessories, 'accessory');
  swatches('accessoryColor', L.accessoryColors, 'accessoryColor', true);
  $('colors').innerHTML = ['top', 'trim', 'pants', 'shoe'].map(function (k) { return '<label><input type="color" data-part="' + k + '">' + k + '</label>'; }).join('');

  var THEME_LABELS = { pixel: 'Pixel', soft: 'Soft', glass: 'Glass', mac: 'Mac', paper: 'Paper', neon: 'Neon', custom: 'Custom', random: 'Random' };
  $('themes').innerHTML = PetLook.THEME_NAMES.map(function (n) {
    var th = PetLook.THEMES[n], dots = th ? '<i style="background:' + th.bg + '"></i><i style="background:' + th.accent + '"></i>'
      : n === 'pixel' ? '<i style="background:var(--px-bg-2)"></i><i style="background:var(--px-accent)"></i>' : '';
    return '<button class="chip theme" data-theme="' + n + '">' + dots + THEME_LABELS[n] + '</button>';
  }).join('');
  $('fonts').innerHTML = Object.keys(PetLook.FONTS).map(function (f) {
    return '<button class="chip" data-font="' + f + '" style="font-family:' + PetLook.FONTS[f].replace(/"/g, "'") + '">' + f + '</button>';
  }).join('');

  function render() {
    if (st.pet !== 'dexter' && !current()) st.pet = 'dexter';
    var def = current();
    $('size').value = st.size; $('sizeLabel').textContent = SIZES[st.size];
    if (preview.size !== st.size) { preview = makePx($('preview'), 200, 250, st.size); preview.size = st.size; }
    $('petName').textContent = def ? def.name : 'Dexter';
    $('dexterOnly').hidden = !!def;
    document.querySelectorAll('.outfit').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.outfit === st.outfit)); });
    $('customBox').hidden = st.outfit !== 'custom';
    document.querySelectorAll('[data-part]').forEach(function (i) { i.value = st.custom[i.dataset.part]; });
    document.querySelectorAll('[data-key]').forEach(function (b) {
      var k = b.dataset.key, cur = st.look[k] || (k === 'hairStyle' ? 'default' : k === 'accessory' ? 'none' : '');
      b.setAttribute('aria-pressed', String(cur === b.dataset.val));
    });
    $('accColorBox').hidden = !st.look.accessory || st.look.accessory === 'none';
    var u = st.ui;
    document.querySelectorAll('[data-ui]').forEach(function (b) { b.setAttribute('aria-pressed', String(u[b.dataset.ui] === b.dataset.v)); });
    document.querySelectorAll('[data-theme]').forEach(function (b) { b.setAttribute('aria-pressed', String(u.theme === b.dataset.theme)); });
    document.querySelectorAll('[data-font]').forEach(function (b) { b.setAttribute('aria-pressed', String(u.custom.font === b.dataset.font)); });
    document.querySelectorAll('[data-tc]').forEach(function (i) { i.value = u.custom[i.dataset.tc]; });
    $('radius').value = u.custom.radius; $('radiusLabel').textContent = u.custom.radius + ' px';
    $('customTheme').hidden = u.theme !== 'custom'; $('randomTheme').hidden = u.theme !== 'random';
    $('sample').querySelector('.tools').style.flexDirection = u.toolbar === 'side' ? 'column' : 'row';
    PetLook.applyTheme($('sample'), u);
    drawThumbs();
    renderPets();
  }

  function changed() { render(); post({ type: 'save', value: st }); }
  function say(text, isErr) { var m = $('petMsg'); m.textContent = text; m.className = 'msg' + (isErr ? ' err' : ''); m.hidden = !text; }

  $('size').addEventListener('input', function (e) { st.size = +e.target.value; changed(); });
  $('outfits').addEventListener('click', function (e) { var b = e.target.closest('.outfit'); if (b) { st.outfit = b.dataset.outfit; changed(); } });
  document.querySelector('main').addEventListener('click', function (e) {
    var b = e.target.closest('[data-key]'); if (!b) return;
    var v = b.dataset.val, k = b.dataset.key;
    if (!v || (k === 'hairStyle' && v === 'default') || (k === 'accessory' && v === 'none')) delete st.look[k]; else st.look[k] = v;
    changed();
  });
  $('colors').addEventListener('input', function (e) { if (e.target.dataset.part) { st.custom[e.target.dataset.part] = e.target.value; changed(); } });
  $('pets').addEventListener('click', function (e) {
    var x = e.target.closest('[data-remove]');
    if (x) {
      var id = x.dataset.remove, def = pets.filter(function (p) { return p.id === id; })[0];
      pets = pets.filter(function (p) { return p.id !== id; });
      post({ type: 'removePet', id: id });
      if (st.pet === id) st.pet = 'dexter';
      say(def ? 'Removed ' + def.name + '.' : ''); changed();
      return;
    }
    var card = e.target.closest('[data-pet]'); if (card) { st.pet = card.dataset.pet; say(''); changed(); }
  });
  $('pets').addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.pet) { e.preventDefault(); e.target.click(); } });
  document.querySelector('main').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ui],[data-theme],[data-font]'); if (!b) return;
    if (b.dataset.ui) st.ui[b.dataset.ui] = b.dataset.v;
    else if (b.dataset.theme) { st.ui.theme = b.dataset.theme; if (b.dataset.theme === 'random' && st.ui.seed === 1) st.ui.seed = newSeed(); }
    else { st.ui.custom.font = b.dataset.font; }
    changed();
  });
  function newSeed() { return 2 + Math.floor(Math.random() * 1e9); }
  $('shuffle').addEventListener('click', function () { st.ui.seed = newSeed(); changed(); });
  document.querySelector('.tc').addEventListener('input', function (e) { if (e.target.dataset.tc) { st.ui.custom[e.target.dataset.tc] = e.target.value; changed(); } });
  $('radius').addEventListener('input', function (e) { st.ui.custom.radius = +e.target.value; changed(); });
  $('randomLook').addEventListener('click', function () { st = PetLook.randomLook(st); changed(); });
  $('reset').addEventListener('click', function () { var p = st.pet, u = st.ui; st = PetLook.defaults(); st.pet = p; st.ui = u; changed(); });
  $('done').addEventListener('click', function () { post({ type: 'close' }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !recording) post({ type: 'close' }); });

  /* ---------- import / export ---------- */
  $('import').addEventListener('click', function () { say(''); if (native) post({ type: 'import' }); else $('file').click(); });

  function onImported(res) {
    if (!res || res.error) return say(res ? res.error : 'Nothing imported.', true);
    var v = PetLook.validate(res.def);
    if (v.error) return say(v.error, true);
    var def = v.def;
    if (def.type === 'dexter') {                    // a saved look: apply it to Dexter
      st = Object.assign(def.appearance, { pet: 'dexter', ui: st.ui });   // a look file never changes your UI style
      say('Applied "' + def.name + '" to Dexter.'); changed();
      return;
    }
    PetLook.checkSheet(def, function (err) {
      if (err) return say(err, true);
      var slug = def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'pet';
      def.id = slug + '-' + Date.now().toString(36);
      pets.push(def);
      post({ type: 'savePet', def: def });
      st.pet = def.id; if (def.scale) st.size = def.scale;
      say('Imported ' + def.name + '.'); changed();
    });
  }

  // Browser fallback (development): pick the JSON and its sheet together.
  $('file').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files), json = files.filter(function (f) { return /\.json$/i.test(f.name); })[0];
    e.target.value = '';
    if (!json) return say('Pick a .json pet file (and its sheet image).', true);
    json.text().then(function (txt) {
      var raw; try { raw = JSON.parse(txt); } catch (err) { return onImported({ error: 'The file is not valid JSON: ' + err.message }); }
      if (raw.type !== 'sprite' || String(raw.sheet || '').indexOf('data:') === 0) return onImported({ def: raw });
      var img = files.filter(function (f) { return f.name === String(raw.sheet).split('/').pop(); })[0];
      if (!img) return onImported({ error: 'Also pick the sheet image "' + raw.sheet + '".' });
      var r = new FileReader(); r.onload = function () { raw.sheet = r.result; onImported({ def: raw }); }; r.readAsDataURL(img);
    });
  });

  $('export').addEventListener('click', function () {
    var def = current(), out, file;
    if (def) { out = Object.assign({}, def); delete out.id; file = def.name; }
    else { out = { format: PetLook.FORMAT, name: 'My Dexter', type: 'dexter', appearance: { size: st.size, outfit: st.outfit, custom: st.custom, look: st.look } }; file = 'my-dexter'; }
    file = file.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json';
    if (native) return post({ type: 'export', def: out, filename: file });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })); a.download = file; a.click();
  });

  $('template').addEventListener('click', function () {
    var files = PetTemplate.files();
    if (native) return post({ type: 'template', files: files });
    files.forEach(function (f, i) {   // browser dev: one download per file
      setTimeout(function () {
        var a = document.createElement('a');
        a.href = f.text != null ? URL.createObjectURL(new Blob([f.text], { type: 'text/plain' })) : 'data:image/png;base64,' + f.base64;
        a.download = f.path; a.click();
      }, i * 300);
    });
  });

  /* ---------- snip hotkey ----------
     Native: Swift records the combo (it needs the macOS key code) and unregisters the hotkey meanwhile.
     Browser (development): recorded here, and "taken" is faked for ⇧⌘3 so the message can be seen. */
  var snip = { label: '⇧⌘4', ok: true, isDefault: true, 'default': '⇧⌘4' }, recording = false;
  function renderSnip(s) {
    if (s) { snip = Object.assign({}, snip, s); recording = !!s.recording; }
    var k = $('snipKey'), m = $('snipMsg');
    k.textContent = recording ? 'Press keys…' : snip.label;
    k.className = 'key' + (recording ? ' rec' : '');
    $('snipChange').textContent = recording ? 'Cancel' : 'Change…';
    $('snipReset').textContent = 'Reset to ' + snip['default'];
    $('snipReset').disabled = recording || snip.isDefault;
    var text = '', err = false;
    if (recording) text = 'Hold ⌘, ⌃ or ⌥ (and ⇧ if you like) and press a key. Esc cancels.';
    else if (!snip.ok) { err = true; text = snip.label + ' is taken, so it does nothing right now: by macOS\'s screenshot shortcut or by the Snip app if it is running. Turn that off or pick another combo.'; }
    else if (s && s.saved) text = 'Saved. Press ' + snip.label + ' in any app to snip text.';
    m.textContent = text; m.className = 'msg' + (err ? ' err' : ''); m.hidden = !text;
  }
  function browserRecord(e) {
    if (e.key === 'Escape' && !(e.metaKey || e.ctrlKey || e.altKey)) { e.preventDefault(); e.stopPropagation(); return endBrowserRecord({ cancelled: true }); }
    if (!(e.metaKey || e.ctrlKey || e.altKey) || /^(Meta|Control|Alt|Shift)$/.test(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    var name = /^Key[A-Z]$|^Digit\d$/.test(e.code) ? e.code.slice(-1) : e.code === 'Space' ? 'Space' : /^F\d+$/.test(e.code) ? e.code : e.key.toUpperCase();
    var label = (e.ctrlKey ? '⌃' : '') + (e.altKey ? '⌥' : '') + (e.shiftKey ? '⇧' : '') + (e.metaKey ? '⌘' : '') + name;
    endBrowserRecord({ label: label, ok: label !== '⇧⌘3', isDefault: label === snip['default'], saved: true });
  }
  function endBrowserRecord(s) { document.removeEventListener('keydown', browserRecord, true); renderSnip(Object.assign({ recording: false }, s)); }
  function startRecord() {
    if (native) return post({ type: 'snipRecord' });
    document.addEventListener('keydown', browserRecord, true);
    renderSnip({ recording: true });
  }
  $('snipChange').addEventListener('click', function () {
    if (!recording) return startRecord();
    if (native) post({ type: 'snipCancel' }); else endBrowserRecord({ cancelled: true });
  });
  $('snipReset').addEventListener('click', function () {
    if (native) post({ type: 'snipReset' }); else renderSnip({ label: snip['default'], ok: true, isDefault: true, saved: true });
  });
  renderSnip();

  /* ---------- tabs ---------- */
  var TABS = ['pet', 'style', 'snip'];
  function showTab(name, focus) {
    TABS.forEach(function (n) {
      var t = $('tab-' + n), on = n === name;
      t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      $('panel-' + n).hidden = !on;
      if (on && focus) t.focus();
    });
    $('reset').hidden = name !== 'pet';   // it resets Dexter's look only
  }
  document.querySelector('.tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
  document.querySelector('.tabs').addEventListener('keydown', function (e) {
    var i = TABS.indexOf(document.activeElement.dataset.tab), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (i < 0 || !d) return;
    e.preventDefault(); showTab(TABS[(i + d + TABS.length) % TABS.length], true);
  });

  window.Settings = {
    snip: renderSnip,
    focusSnip: function (record) { showTab('snip'); $('snipChange').focus(); if (record && !recording) startRecord(); },
    templateSaved: function (where) { say(where ? 'Template saved to ' + where + '. Open PROMPT.md to start.' : 'Could not save the template.', !where); },
    load: function (a, list, snipState) { if (snipState) renderSnip(snipState); st = PetLook.normalize(a); pets = (list || []).filter(function (p) { return PetLook.validate(p).def; }); render(); },
    imported: onImported
  };
  render();
  requestAnimationFrame(frame);
  post({ type: 'ready' });
})();
