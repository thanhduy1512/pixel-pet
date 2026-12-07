/* How the pet looks, shared by the pet (pet.js) and the settings window (settings.js).

   appearance = { pet: 'dexter' | imported pet id, size: 1..6 (screen px per game px),
                  outfit: preset name | 'custom', custom: { top, trim, pants, shoe }, look: { skin, hair, hairStyle, accessory, accessoryColor } }

   Pet file format "pixel-pet/1" (see README):
     { format: 'pixel-pet/1', name, type: 'dexter', appearance: {...} }                     a saved Dexter look
     { format: 'pixel-pet/1', name, type: 'sprite', sheet, frame: { w, h }, anchor?: { x, y }, scale?,
       faces?: 'right' | 'left',
       animations: { idle: { row, col?, frames, fps?, loop? }, wave, cheer, sleep, think, read, type, surprised, alarm, held, run, land } }
   Only idle is required; a missing animation falls back along ANIM below. */
(function () {
  'use strict';
  var O = DexterPixel.OUTFITS, base = O.hoodie;
  var PRESETS = Object.keys(O).filter(function (k) { return k.indexOf('__') !== 0; });
  var FORMAT = 'pixel-pet/1';

  function defaults() {
    return { pet: 'dexter', size: 3, outfit: 'hoodie', custom: { top: base.top, trim: base.trim, pants: base.pants, shoe: base.shoe }, look: {}, ui: uiDefaults() };
  }

  /* Fill in missing keys (older saves only had size + outfit). */
  function normalize(a) {
    var d = defaults(); a = a || {};
    return {
      pet: typeof a.pet === 'string' && a.pet ? a.pet : 'dexter',
      size: Math.max(1, Math.min(6, Math.round(a.size || d.size))),
      outfit: a.outfit === 'custom' || PRESETS.indexOf(a.outfit) >= 0 ? a.outfit : d.outfit,
      custom: Object.assign(d.custom, a.custom || {}),
      look: Object.assign({}, a.look || {}),
      ui: normalizeUI(a.ui)
    };
  }

  /* Registers outfit `name` (default '__pet') for this appearance and returns the options for px.hero. */
  function apply(a, name) {
    name = name || '__pet';
    var src = a.outfit === 'custom' ? Object.assign({}, base, a.custom) : (O[a.outfit] || base);
    var out = Object.assign({}, src);
    if (a.look.skin) out.skin = a.look.skin;                 // hands match the face
    O[name] = out;
    return { outfit: name, look: a.look };
  }

  /* ---------- pet files ---------- */
  var ANIM = {   // what the pet is doing -> animations to try, in order
    idle: ['idle'], read: ['read', 'idle'], think: ['think', 'idle'], wave: ['wave', 'happy', 'idle'],
    cheer: ['cheer', 'happy', 'wave', 'idle'], sleep: ['sleep', 'idle'], type: ['type', 'work', 'idle'],
    surprised: ['surprised', 'wave', 'idle'], land: ['land', 'idle'], alarm: ['alarm', 'wave', 'cheer', 'idle'],
    held: ['held', 'surprised', 'wave', 'idle'], run: ['run', 'walk', 'held', 'surprised', 'wave', 'idle']
  };

  /* Checks a parsed pet file. Returns { def } (cleaned up) or { error } (a sentence for the user). The image itself is checked by checkSheet. */
  function validate(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The file is not a JSON object.' };
    if (String(raw.format || '').indexOf(FORMAT) !== 0) return { error: 'Missing "format": "' + FORMAT + '".' };
    var name = String(raw.name || 'My pet').trim().slice(0, 40) || 'My pet';
    if (raw.type === 'dexter') {
      if (!raw.appearance || typeof raw.appearance !== 'object') return { error: 'A "dexter" pet needs an "appearance" object.' };
      return { def: { format: FORMAT, type: 'dexter', name: name, appearance: normalize(raw.appearance) } };
    }
    if (raw.type !== 'sprite') return { error: '"type" must be "sprite" or "dexter".' };
    if (typeof raw.sheet !== 'string' || raw.sheet.indexOf('data:image/') !== 0) return { error: '"sheet" must name an image file next to the JSON (PNG, GIF, JPEG or WebP).' };
    var f = raw.frame || {}, w = f.w | 0, h = f.h | 0;
    if (w < 4 || h < 4 || w > 256 || h > 256) return { error: '"frame" needs "w" and "h" between 4 and 256 pixels.' };
    var anims = {}, src = raw.animations || {};
    for (var k in src) {
      var a = src[k] || {}, n = a.frames | 0;
      if (n < 1 || n > 64 || (a.row | 0) < 0) return { error: 'Animation "' + k + '" needs "row" (0 or more) and "frames" (1 to 64).' };
      anims[k] = { row: a.row | 0, col: Math.max(0, a.col | 0), frames: n, fps: Math.max(0.5, Math.min(30, +a.fps || 6)), loop: a.loop !== false };
    }
    if (!anims.idle) return { error: 'An "idle" animation is required.' };
    var an = raw.anchor || {};
    return { def: {
      format: FORMAT, type: 'sprite', name: name, id: typeof raw.id === 'string' ? raw.id : undefined, sheet: raw.sheet,
      frame: { w: w, h: h },
      anchor: { x: an.x == null ? Math.floor(w / 2) : Math.max(0, Math.min(w, an.x | 0)), y: an.y == null ? h - 1 : Math.max(0, Math.min(h, an.y | 0)) },
      scale: raw.scale ? Math.max(1, Math.min(6, raw.scale | 0)) : undefined,
      faces: raw.faces === 'left' ? 'left' : 'right',
      animations: anims
    } };
  }

  /* Loads the sheet and checks every animation fits inside it. cb(error, img) */
  function checkSheet(def, cb) {
    var img = new Image();
    img.onload = function () {
      for (var k in def.animations) {
        var a = def.animations[k];
        if ((a.col + a.frames) * def.frame.w > img.width || (a.row + 1) * def.frame.h > img.height) {
          return cb('Animation "' + k + '" goes past the edge of the ' + img.width + '×' + img.height + ' sheet.');
        }
      }
      cb(null, img);
    };
    img.onerror = function () { cb('The sheet image could not be read.'); };
    img.src = def.sheet;
  }

  var cache = {};
  function image(def) {
    var k = def.id || 'tmp';
    if (!cache[k] || cache[k].src !== def.sheet) { cache[k] = new Image(); cache[k].src = def.sheet; }
    return cache[k];
  }
  function ready(img) { return img.complete && img.naturalWidth > 0; }

  /* Draws a sprite pet with its feet (anchor) at x, y. `since` = seconds into the current action; `left` = face left (mirrors the sheet as needed). */
  function drawSprite(px, def, img, action, since, x, y, left) {
    var names = ANIM[action] || ['idle'], a = def.animations.idle;
    for (var i = 0; i < names.length; i++) if (def.animations[names[i]]) { a = def.animations[names[i]]; break; }
    var n = Math.floor(Math.max(0, since) * a.fps);
    n = a.loop ? n % a.frames : Math.min(n, a.frames - 1);
    var w = def.frame.w, h = def.frame.h;
    var g = px.g, sx = (a.col + n) * w, sy = a.row * h, dy = Math.round(y - def.anchor.y);
    g.imageSmoothingEnabled = false;
    if (!!left === (def.faces === 'left')) { g.drawImage(img, sx, sy, w, h, Math.round(x - def.anchor.x), dy, w, h); return; }
    g.save(); g.translate(Math.round(x), 0); g.scale(-1, 1);          // mirror around the anchor
    g.drawImage(img, sx, sy, w, h, -def.anchor.x, dy, w, h);
    g.restore();
  }

  /* Body box in game pixels, relative to the feet: { ax, ay } = feet offset from the box's top-left, w, h. */
  function box(def) { return def ? { ax: def.anchor.x, ay: def.anchor.y, w: def.frame.w, h: def.frame.h } : { ax: 10, ay: 37, w: 20, h: 39 }; }

  /* ---------- UI style (bubble, dialog, buttons) ---------- */
  var FONTS = {
    grotesk: '"Space Grotesk", system-ui, sans-serif', system: '-apple-system, system-ui, sans-serif',
    rounded: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', serif: 'Georgia, "Iowan Old Style", serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
  };
  // bg = panel, deep = inputs, raised = buttons, on = text on the accent colour
  var THEMES = {
    pixel: null,   // the shared pixel tokens as they are
    soft:  { bg: '#fffaf2', deep: '#ffffff', raised: '#f3ece0', ink: '#2b2622', ink2: '#6f665d', ink3: '#a59b90', line: '#e6dccd', accent: '#e8875a', on: '#ffffff',
             font: FONTS.rounded, mono: FONTS.rounded, radius: 14, border: 1, shadow: '0 6px 20px rgba(0,0,0,.18)' },
    glass: { bg: 'rgba(28,30,38,.6)', deep: 'rgba(0,0,0,.25)', raised: 'rgba(255,255,255,.1)', ink: '#f5f7ff', ink2: '#c3c8d8', ink3: '#8b91a5', line: 'rgba(255,255,255,.18)', accent: '#8fb4ff', on: '#0b1020',
             font: FONTS.system, mono: FONTS.mono, radius: 12, border: 1, shadow: '0 8px 30px rgba(0,0,0,.35)', blur: 'blur(18px) saturate(1.4)' },
    mac:   { bg: 'rgba(250,250,250,.86)', deep: '#ffffff', raised: 'rgba(0,0,0,.06)', ink: '#1d1d1f', ink2: '#6e6e73', ink3: '#a1a1a6', line: 'rgba(0,0,0,.12)', accent: '#0a84ff', on: '#ffffff',
             font: FONTS.system, mono: FONTS.mono, radius: 10, border: 1, shadow: '0 10px 30px rgba(0,0,0,.2)', blur: 'blur(20px) saturate(1.6)' },
    paper: { bg: '#ffffff', deep: '#fbfbf8', raised: '#f1f0ea', ink: '#111111', ink2: '#555555', ink3: '#999999', line: '#d9d7cf', accent: '#111111', on: '#ffffff',
             font: FONTS.serif, mono: '"Courier New", monospace', radius: 3, border: 1, shadow: '2px 2px 0 rgba(0,0,0,.12)' },
    neon:  { bg: '#07070d', deep: '#000000', raised: '#14142a', ink: '#e9fbff', ink2: '#8ad8e8', ink3: '#4f7d88', line: '#2a2a55', accent: '#ff3df2', on: '#07070d',
             font: '"Avenir Next", system-ui, sans-serif', mono: FONTS.mono, radius: 8, border: 2, shadow: '0 0 14px rgba(255,61,242,.55)' }
  };
  var THEME_NAMES = Object.keys(THEMES).concat(['custom', 'random']);

  function uiDefaults() { return { toolbar: 'below', theme: 'pixel', custom: { bg: '#15161a', ink: '#f3f4f6', accent: '#7186ff', radius: 6, font: 'system' }, seed: 1 }; }
  function normalizeUI(u) {
    var d = uiDefaults(); u = u || {};
    var c = Object.assign(d.custom, u.custom || {});
    c.radius = Math.max(0, Math.min(20, +c.radius || 0)); if (!FONTS[c.font]) c.font = 'system';
    return { toolbar: u.toolbar === 'side' ? 'side' : 'below', theme: THEME_NAMES.indexOf(u.theme) >= 0 ? u.theme : 'pixel', custom: c, seed: +u.seed || 1 };
  }

  function hex2(n) { return ('0' + Math.round(Math.max(0, Math.min(255, n))).toString(16)).slice(-2); }
  function hsl(h, s, l) {   // -> #rrggbb
    s /= 100; l /= 100;
    var k = function (n) { return (n + h / 30) % 12; }, a = s * Math.min(l, 1 - l);
    var f = function (n) { return l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); };
    return '#' + hex2(f(0) * 255) + hex2(f(8) * 255) + hex2(f(4) * 255);
  }
  function lum(c) { var v = [1, 3, 5].map(function (i) { return parseInt(c.substr(i, 2), 16) / 255; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
  function rng(seed) { var x = seed >>> 0 || 1; return function () { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; }

  /* A full theme from three colours, a corner radius and a font (used by custom and random). */
  function build(bg, ink, accent, radius, font) {
    var M = DexterPixel.mix, dark = lum(bg) < 0.5;
    return { bg: bg, deep: M(bg, dark ? '#000000' : '#ffffff', 0.35), raised: M(bg, ink, 0.1), ink: ink, ink2: M(ink, bg, 0.35), ink3: M(ink, bg, 0.55), line: M(bg, ink, 0.2),
             accent: accent, on: lum(accent) > 0.55 ? '#111111' : '#ffffff', font: FONTS[font] || FONTS.system, mono: FONTS.mono, radius: radius, border: radius > 10 ? 1 : 2,
             shadow: radius > 6 ? '0 8px 24px rgba(0,0,0,.25)' : '3px 3px 0 ' + M(bg, '#000000', 0.6) };
  }
  function randomTheme(seed) {
    var r = rng(seed * 2654435761), h = Math.floor(r() * 360), dark = r() < 0.55, fonts = Object.keys(FONTS);
    var bg = hsl(h, 10 + r() * 30, dark ? 8 + r() * 10 : 92 + r() * 6), ink = hsl(h, 15, dark ? 94 : 12);
    var accent = hsl((h + 120 + r() * 120) % 360, 65 + r() * 30, dark ? 62 : 46);
    return build(bg, ink, accent, [0, 3, 6, 10, 14, 20][Math.floor(r() * 6)], fonts[Math.floor(r() * fonts.length)]);
  }

  function theme(ui) {
    if (ui.theme === 'custom') return build(ui.custom.bg, ui.custom.ink, ui.custom.accent, ui.custom.radius, ui.custom.font);
    if (ui.theme === 'random') return randomTheme(ui.seed);
    return THEMES[ui.theme] || null;
  }

  var VARS = ['--px-bg-2', '--px-bg', '--px-bg-3', '--px-ink', '--px-ink-2', '--px-ink-3', '--px-line', '--px-accent', '--pet-on', '--px-font-sans', '--px-font-mono',
              '--pet-radius', '--pet-radius-sm', '--pet-radius-xs', '--pet-border', '--pet-shadow', '--pet-shadow-sm', '--pet-blur'];
  /* Puts a UI style on an element (the page root, or a sample in settings). Pixel = remove overrides. */
  function applyTheme(el, ui) {
    var t = theme(ui);
    VARS.forEach(function (v) { el.style.removeProperty(v); });
    if (!t) return;
    var vals = [t.bg, t.deep, t.raised, t.ink, t.ink2, t.ink3, t.line, t.accent, t.on, t.font, t.mono,
                t.radius + 'px', Math.round(t.radius * 0.6) + 'px', Math.round(t.radius * 0.3) + 'px', t.border + 'px', t.shadow, t.shadow, t.blur || 'none'];
    VARS.forEach(function (v, i) { el.style.setProperty(v, vals[i]); });
  }

  /* A random Dexter: preset or custom outfit, random colours, hair and accessory. */
  function randomLook(a) {
    var L = DexterPixel.LOOKS, pick = function (list) { return list[Math.floor(Math.random() * list.length)]; }, h = Math.random() * 360;
    var out = Object.assign({}, a, { look: {} });
    if (Math.random() < 0.4) { out.outfit = 'custom'; out.custom = { top: hsl(h, 60, 55), trim: hsl((h + 180) % 360, 70, 80), pants: hsl((h + 30) % 360, 25, 25), shoe: hsl(h, 10, Math.random() < 0.5 ? 90 : 12) }; }
    else out.outfit = pick(PRESETS);
    out.look.skin = pick(L.skins); out.look.hair = pick(L.hairColors); out.look.hairStyle = pick(L.hairStyles);
    var acc = pick(L.accessories); if (acc !== 'none') { out.look.accessory = acc; out.look.accessoryColor = pick(L.accessoryColors); }
    if (out.look.hairStyle === 'default') delete out.look.hairStyle;
    return out;
  }

  window.PetLook = {
    THEMES: THEMES, THEME_NAMES: THEME_NAMES, FONTS: FONTS, applyTheme: applyTheme, randomLook: randomLook,
    defaults: defaults, normalize: normalize, apply: apply, PRESETS: PRESETS, FORMAT: FORMAT,
    validate: validate, checkSheet: checkSheet, image: image, ready: ready, drawSprite: drawSprite, box: box
  };
})();
