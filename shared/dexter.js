/* DexterPixel — the shared pixel-art Dexter and a tiny retro drawing toolkit.
   Standalone: no framework, no build step. Include with <script src="vendor/dexter.js"></script>.

   const px = DexterPixel.create(canvas);          // low-res canvas, integer-scaled so pixels stay crisp
   px.rect / dot / line / disc / dither / text / sky / cloud / mix / dark / hash   (all draw in game pixels)
   px.hero(x, y, { outfit, mode, phase, t, flip, scale, cape, swing, aimX, aimY })   (x,y = feet position)

   Built-in modes:  run walk idle wave fall land lay reach throw cheer hammer punch kick hit sit type read think explain surprised point pull   (list: DexterPixel.MODES)
   Top-down:        px.hero(x, y, { dir:'down|up|left|right', mode:'walk4' (walking) or anything else (standing), phase })  ~22px tall, same outfit/look
   Look:            look: { skin:'#hex', hair:'#hex', hairStyle, accessory, accessoryColor }   lists in DexterPixel.LOOKS
   Detail:          shading is ON by default (detail:3, bolder cel shading, same size). detail:0 = the old flat look; DexterPixel.defaultDetail = 0 switches it off for a whole app; ?detail=0 in the URL previews the flat look.
                    detail:1 = lighter shading;  detail:2 = double pixel density, 72px tall (Scale2x + finer shading; use a canvas with 2x the game pixels)
   Options:         mood: 'ouch' | 'grin' | 'talk' | 'wow' | undefined (mouth), cape:true, bookColor (read mode)
   px.hero returns the hand position [dx, dy] relative to the feet (unflipped), with world coordinates on .x and .y.
   Add your own:    px.defineMode('typing', (c) => { ...draw with c.R, c.L, c.limb, c.head... })
   Outfits:         hoodie uniform suit tenet ghost odys army dream coat  (add with DexterPixel.OUTFITS.name = {...})

   The character is facing right; pass flip:true to face left. The sprite gets a 1px dark outline automatically. */
(function (root) {
  'use strict';

  var OUTFITS = {
    uniform: { top: '#1d2f5c', trim: '#d84040', pants: '#14203f', shoe: '#0b0b10', skin: '#f9d2bf', scarf: true },
    hoodie:  { top: '#7186ff', trim: '#dfe4ff', pants: '#2a2d3a', shoe: '#f3f4f6', skin: '#f9d2bf', hood: true },
    suit:    { top: '#eef1f7', trim: '#ff9a3d', pants: '#d5dbe8', shoe: '#8d96a8', skin: '#f9d2bf', helmet: true },
    tenet:   { top: '#1b1e2b', trim: '#e23b2e', pants: '#14151f', shoe: '#050508', skin: '#f9d2bf' },
    ghost:   { top: '#7a1d18', trim: '#ff6a5a', pants: '#4a1210', shoe: '#200808', skin: '#c97b6a' },
    odys:    { top: '#d8b878', trim: '#8a4a2a', pants: '#9b7a4a', shoe: '#4a3320', skin: '#f9d2bf' },
    army:    { top: '#6b7a4a', trim: '#b9c28a', pants: '#4a5535', shoe: '#1a1a14', skin: '#f9d2bf' },
    dream:   { top: '#2e3a5c', trim: '#9fb4ff', pants: '#1c2238', shoe: '#0a0d18', skin: '#f9d2bf' },
    coat:    { top: '#6b4a2d', trim: '#d9b06a', pants: '#2a2d3a', shoe: '#17110d', skin: '#f9d2bf' }
  };

  /* Hair, taken pixel-for-pixel from a reference sprite and halved to this scale.
     [y, x, width, tone] relative to the face centre. tone 0 = outline, 1 = fill. */
  var HAIR = [[-7,-4,1,0],[-7,-3,1,1],[-7,-2,1,0],[-6,-3,3,1],[-6,1,1,0],[-5,-8,1,1],[-5,-7,5,0],[-5,-2,5,1],[-5,3,1,0],[-5,4,1,1],[-4,-7,5,1],[-4,-2,1,0],[-4,-1,5,1],[-4,4,1,0],[-3,-7,1,0],[-3,-6,11,1],[-3,5,2,0],[-2,-6,1,0],[-2,-5,11,1],[-2,6,1,0],[-1,-7,1,0],[-1,-6,6,1],[-1,0,1,0],[-1,1,4,1],[-1,5,1,0],[0,-8,1,0],[0,-7,1,1],[0,-6,2,0],[0,-2,1,1],[0,-1,1,0],[0,1,1,1],[0,2,1,0],[0,3,3,1],[0,6,1,0],[1,-8,4,0],[1,2,1,0],[1,3,3,1]];
  var HAIR_FILL = '#3a3345', HAIR_LINE = '#1c1b22';

  function hexToRgb(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
  function mix(a, b, t) { var A = hexToRgb(a), B = hexToRgb(b); return 'rgb(' + A.map(function (v, i) { return Math.round(v + (B[i] - v) * t); }).join(',') + ')'; }
  function dark(c, k) { return mix(c, '#000000', k == null ? 0.3 : k); }
  function hash(n) { n = Math.imul(n ^ 61, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16; return (n >>> 0) / 4294967296; }

  function create(canvas, options) {
    options = options || {};
    var g = canvas.getContext('2d', options.willReadFrequently ? { willReadFrequently: true } : undefined);   // options.willReadFrequently: set it if you call getImageData on this canvas
    var px = { canvas: canvas, g: g, W: 320, H: 190, S: 3, t: 0, OUTFITS: OUTFITS, modes: {} };

    /* ---- sizing: whole device pixels per game pixel, so nothing is ever blurry ---- */
    px.resize = function (w, h) {
      w = w || canvas.clientWidth || window.innerWidth; h = h || canvas.clientHeight || window.innerHeight;
      var dpr = window.devicePixelRatio || 1, target = options.targetHeight || 190, tw = options.targetWidth || 240;
      var Sd = Math.max(2, Math.round(Math.min(h * dpr / target, w * dpr / tw)));
      px.S = Sd / dpr; px.W = Math.ceil(w / px.S); px.H = Math.ceil(h / px.S);
      canvas.width = px.W; canvas.height = px.H;
      canvas.style.width = (px.W * px.S) + 'px'; canvas.style.height = (px.H * px.S) + 'px';
      g.imageSmoothingEnabled = false;
      return px;
    };
    if (options.autoSize !== false) {
      px.resize(); window.addEventListener('resize', function () { px.resize(); }); window.addEventListener('orientationchange', function () { setTimeout(function () { px.resize(); }, 120); });
      /* re-fit when devicePixelRatio changes (browser zoom, moving between screens) */
      (function watchDpr() { if (!window.matchMedia) return; var mq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)'); var fn = function () { px.resize(); watchDpr(); }; if (mq.addEventListener) mq.addEventListener('change', fn, { once: true }); })();
    }

    /* ---- drawing helpers (all coordinates are game pixels) ---- */
    px.rect = function (x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.max(0, Math.round(w)), Math.max(0, Math.round(h))); };
    px.dot = function (x, y, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), 1, 1); };
    px.line = function (x0, y0, x1, y1, c, th) {
      th = th || 1; x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy, n = 0, o = th >> 1;
      g.fillStyle = c;
      for (;;) {
        g.fillRect(x0 - o, y0 - o, th, th);
        if ((x0 === x1 && y0 === y1) || n++ > 600) break;
        var e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; }
      }
    };
    px.disc = function (cx, cy, r, c) {
      g.fillStyle = c; cx = Math.round(cx); cy = Math.round(cy);
      for (var y = -r; y <= r; y++) { var w = Math.floor(Math.sqrt(r * r - y * y + 0.5)); g.fillRect(cx - w, cy + y, 2 * w + 1, 1); }
    };
    /* checkerboard-dithered disc: a soft glow without semi-transparent colours */
    px.dither = function (cx, cy, r, c) {
      g.fillStyle = c; cx = Math.round(cx); cy = Math.round(cy);
      for (var y = -r; y <= r; y++) { var w = Math.floor(Math.sqrt(r * r - y * y + .5)); for (var x = -w; x <= w; x++) if (((x + y + 1000) & 1) === 0) g.fillRect(cx + x, cy + y, 1, 1); }
    };
    /* crisp pixel text: "Press Start 2P" thresholded to hard on/off pixels, cached. Load the font in your page's CSS. */
    var TC = {}, TN = 0;
    px.text = function (str, x, y, c, size, align) {
      size = size || 8; var font = size + 'px "Press Start 2P", monospace', key = str + '|' + size + '|' + c, e = TC[key];
      var ready = !document.fonts || document.fonts.check(font);
      if (!e) {
        var m = document.createElement('canvas'), t = m.getContext('2d'); t.font = font;
        var w = Math.ceil(t.measureText(str).width) + 2; m.width = w; m.height = size + 2; t = m.getContext('2d');
        t.font = font; t.textBaseline = 'top'; t.fillStyle = c; t.fillText(str, 1, 1);
        var id = t.getImageData(0, 0, w, size + 2), d = id.data; for (var i = 3; i < d.length; i += 4) d[i] = d[i] > 110 ? 255 : 0; t.putImageData(id, 0, 0);
        e = { cv: m, w: w };
        if (ready) { if (TN++ > 500) { TC = {}; TN = 0; } TC[key] = e; }
      }
      var ox = align === 'center' ? -e.w / 2 : (align === 'right' ? -e.w : 0);
      g.drawImage(e.cv, Math.round(x + ox - 1), Math.round(y - 1));
    };
    px.mix = mix; px.dark = dark; px.hash = hash;
    px.sky = function (top, bot, y0, y1, bands) {
      y0 = y0 || 0; y1 = y1 == null ? px.H : y1; bands = bands || 10; var h = (y1 - y0) / bands;
      for (var i = 0; i < bands; i++) px.rect(0, y0 + i * h, px.W, Math.ceil(h) + 1, mix(top, bot, i / (bands - 1)));
    };
    px.cloud = function (x, y, w, c) {
      c = c || '#ffffff'; var h = Math.max(3, w * .28);
      px.rect(x + w * .1, y + h * .5, w * .8, h * .6, c); px.rect(x + w * .25, y, w * .35, h, c); px.rect(x + w * .5, y + h * .2, w * .3, h * .8, c);
    };
    px.clear = function (c) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; if (c) px.rect(0, 0, px.W, px.H, c); else g.clearRect(0, 0, px.W, px.H); };
    /* draw into another context for a moment (e.g. an offscreen sprite); returns the previous one */
    px.use = function (ctx) { var old = g; g = ctx; px.g = ctx; return old; };

    /* ---- the character ---- */
    px.defineMode = function (name, fn) { px.modes[name] = fn; return px; };

    function heroRaw(x, y, o) {
      var look = o.look || {}, out = OUTFITS[o.outfit || 'hoodie'] || OUTFITS.hoodie, f = o.flip ? -1 : 1, mode = o.mode || 'run', ph = o.phase || 0, t = o.t || 0;
      if (look.skin) { out = Object.assign({}, out); out.skin = look.skin; }
      var skinShade = look.skin ? dark(look.skin, .22) : '#ca8871', hairFill = look.hair || HAIR_FILL, hairLine = look.hair ? dark(look.hair, .55) : HAIR_LINE, style = look.hairStyle || 'default', acc = look.accessory || 'none', accCol = look.accessoryColor || (acc === 'headband' ? '#e23b2e' : '#d84040');
      var top2 = dark(out.top, .28), pants2 = dark(out.pants, .3);
      function R(dx, dy, w, h, c) { var X = x + f * dx; if (f < 0) X -= w; g.fillStyle = c; g.fillRect(Math.round(X), Math.round(y + dy), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); }
      function L(x0, y0, x1, y1, c, th) { px.line(x + f * x0, y + y0, x + f * x1, y + y1, c, Math.max(1, Math.round(th || 2))); }
      function limb(hx, hy, a1, l1, a2, l2, c, th, endc) {
        var kx = hx + Math.sin(a1) * l1, ky = hy + Math.cos(a1) * l1, ex = kx + Math.sin(a2) * l2, ey = ky + Math.cos(a2) * l2;
        L(hx, hy, kx, ky, c, th); L(kx, ky, ex, ey, c, th); if (endc) R(ex - 1, ey - 1, 2, 2, endc); return [ex, ey];
      }
      function head(dx, dy, mood) {
        R(dx - 4, dy, 9, 7, out.skin);
        R(dx - 4, dy + 3, 1, 2, skinShade);                       // ear / back of the head
        if (mood === 'wow') { R(dx + 2, dy + 2, 2, 3, '#ffffff'); R(dx + 3, dy + 3, 1, 2, '#1b1014'); } else R(dx + 2, dy + 3, 1, 2, '#1b1014');   // one eye (side view); wide when surprised
        R(dx + 1, dy + (mood === 'wow' ? 1 : 2), 2, 1, style === 'bald' ? skinShade : hairFill);   // brow
        if (mood === 'wow') { R(dx + 2, dy + 5, 2, 2, '#8a3a30'); } else if (mood === 'talk') { R(dx + 2, dy + 5, 2, Math.sin(t * 14) > 0 ? 2 : 1, '#8a3a30'); } else if (mood === 'ouch') { R(dx + 2, dy + 5, 2, 2, '#8a3a30'); } else if (mood === 'grin') { R(dx + 1, dy + 5, 3, 1, '#8a3a30'); R(dx + 2, dy + 6, 1, 1, '#8a3a30'); } else R(dx + 2, dy + 5, 2, 1, '#8a3a30');
        if (style === 'long') { R(dx - 7, dy + 2, 1, 10, hairLine); R(dx - 6, dy + 2, 3, 10, hairFill); R(dx - 6, dy + 11, 3, 1, hairLine); }
        if (style === 'ponytail') { R(dx - 8, dy + 1, 1, 8, hairLine); R(dx - 7, dy + 1, 2, 7, hairFill); R(dx - 8, dy, 4, 1, accCol === '#d84040' ? '#e23b2e' : accCol); }
        for (var i = 0; i < HAIR.length; i++) { var h = HAIR[i]; if (style === 'bald' || (style === 'short' && h[0] < -4)) continue; R(dx - h[1] - h[2] + 1, dy + h[0], h[2], 1, h[3] ? hairFill : hairLine); }
        if (style === 'short') R(dx - 5, dy - 5, 9, 1, hairLine);
        if (style === 'spiky') { R(dx - 4, dy - 10, 1, 3, hairLine); R(dx - 3, dy - 10, 1, 3, hairFill); R(dx, dy - 11, 1, 4, hairLine); R(dx + 1, dy - 11, 1, 4, hairFill); R(dx + 3, dy - 9, 1, 3, hairLine); R(dx + 4, dy - 9, 1, 3, hairFill); }
        if (acc === 'glasses') { var gl = '#0a0a14'; R(dx + 1, dy + 2, 4, 1, gl); R(dx + 1, dy + 5, 4, 1, gl); R(dx + 1, dy + 3, 1, 2, gl); R(dx + 4, dy + 3, 1, 2, gl); R(dx + 2, dy + 3, 2, 2, '#bfe6ff'); R(dx - 3, dy + 3, 4, 1, gl); }
        if (acc === 'cap') { R(dx - 6, dy - 7, 12, 7, accCol); R(dx - 6, dy - 7, 12, 1, dark(accCol, .3)); R(dx + 3, dy - 1, 7, 2, dark(accCol, .2)); R(dx - 6, dy - 1, 9, 1, dark(accCol, .3)); }
        if (acc === 'headband') { R(dx - 5, dy - 1, 10, 2, accCol); R(dx - 9, dy, 4, 1, accCol); R(dx - 10, dy + 1, 2, 2, accCol); }
        if (out.helmet) { R(dx - 10, dy - 10, 20, 1, '#9fd4ff'); R(dx - 10, dy - 10, 1, 19, '#9fd4ff'); R(dx + 9, dy - 10, 1, 19, '#9fd4ff'); R(dx - 10, dy + 8, 20, 1, '#9fd4ff'); }
        if (out.hood) R(dx - 5, dy + 7, 11, 2, out.top);
      }
      function cape(x0, y0, wave) { var c = '#d93a3a', k = Math.sin(t * 9) * 1.2; L(x0, y0, x0 - 9, y0 + 3 + wave + k, c, 3); L(x0 - 9, y0 + 3 + wave + k, x0 - 12, y0 + 12 + wave, c, 2); }
      var ctx = { R: R, L: L, limb: limb, head: head, cape: cape, out: out, o: o, t: t, ph: ph, f: f, x: x, y: y, top2: top2, pants2: pants2, px: px };

      if (px.modes[mode]) return px.modes[mode](ctx);
      var fn = BUILTIN[mode]; if (fn) return fn(ctx);
      return standard(ctx, mode);
    }

    /* walking, running and standing poses share one skeleton */
    function standard(c, mode) {
      var R = c.R, L = c.L, limb = c.limb, head = c.head, out = c.out, o = c.o, t = c.t, ph = c.ph, top2 = c.top2, pants2 = c.pants2;
      var run = mode === 'run' || mode === 'walk', amp = mode === 'walk' ? 0.55 : 0.95;
      var bob = mode === 'walk' ? (Math.sin(ph * 2) > 0 ? -1 : 0) : run ? -Math.round(Math.abs(Math.sin(ph)) * 1.4) : (Math.sin(t * 2.6) > 0.2 ? -1 : 0);
      var la, lb, aa, ab, fa, fb, kneeA, kneeB;
      if (mode === 'fall') { la = 0.7; lb = -0.5; kneeA = -0.2; kneeB = -1.0; aa = -2.7; ab = -2.2; fa = -2.7; fb = -2.2; bob = 0; }
      else if (run) {
        la = Math.sin(ph) * amp; lb = Math.sin(ph + Math.PI) * amp;
        kneeA = la - (0.55 + 0.55 * Math.sin(ph + 1.6)); kneeB = lb - (0.55 + 0.55 * Math.sin(ph + Math.PI + 1.6));
        aa = -Math.sin(ph) * amp; ab = -Math.sin(ph + Math.PI) * amp; fa = aa + 0.9 * amp / 0.95; fb = ab + 0.9 * amp / 0.95;
      } else { la = 0.05; lb = -0.08; kneeA = la; kneeB = lb; aa = 0.12; ab = -0.1; fa = aa + .1; fb = ab + .1; }
      if (mode === 'cheer') { aa = 2.5; fa = 2.95; ab = -2.5; fb = -2.95; bob = -Math.round(Math.abs(Math.sin(t * 7)) * 2); }
      if (mode === 'wave') { aa = 2.2; fa = 2.9 + Math.sin(t * 9) * 0.5; }
      /* overhead swing: swing 0 = arm raised behind the head, 1 = arm forward and down */
      if (mode === 'throw' || mode === 'hammer') { var sw = o.swing == null ? 0 : o.swing; aa = 3.9 - sw * 2.3; fa = aa - 0.15; ab = 0.1; fb = 0.1; }
      if (mode === 'reach') { var ang = Math.atan2(o.aimX || 0.3, o.aimY || -1); aa = ang; ab = ang + 0.25; fa = ang; fb = ang + 0.25; }
      if (mode === 'pull') { var pw = o.swing == null ? 0 : o.swing; aa = 2.95 - pw * 1.15; fa = aa + 0.1; ab = -(2.75 - pw * 0.95); fb = ab - 0.1; bob = Math.round(pw * 1.5); }   // both hands on a string overhead; swing 0 = reaching up, 1 = pulled down to the chest
      var hx0 = 0, mood = o.mood;
      if (mode === 'think') { aa = 0.9; fa = 3.44; hx0 = 1; }                                          // hand to chin, head leaning in
      if (mode === 'explain') { aa = 1.15 + Math.sin(t * 3) * 0.12; fa = 1.55 + Math.sin(t * 3 + 1) * 0.25; mood = mood || 'talk'; }   // open palm, mouth moving
      if (mode === 'surprised') { aa = 2.4; fa = 3.0; ab = -2.2; fb = -2.9; mood = mood || 'wow'; bob = 0; }  // both hands up, wide eyes
      if (mode === 'point') { aa = fa = o.aim == null ? 1.75 : o.aim; ab = 0.15; fb = 0.15; }          // straight arm; aim = radians (0 down, PI/2 forward, PI up); default slightly above level
      var sh = -19 + bob;
      if (o.cape) c.cape(-1, sh + 1, run ? Math.sin(ph) : 0);
      limb(-1, -10, lb, 5, kneeB, 5, pants2, 3, out.shoe);
      limb(0, sh, ab, 4.5, fb, 4.5, top2, 2, out.skin);
      R(-3, sh - 1, 6, 10, out.top);
      if (out.scarf) { R(-3, sh - 1, 6, 2, out.trim); R(-1, sh + 1, 2, 3, out.trim); } else R(-3, sh + 7, 6, 1, out.trim);
      if (out.helmet) R(-6, sh, 3, 7, '#c3cad9');
      limb(1, -10, la, 5, kneeA, 5, out.pants, 3, out.shoe);
      head(hx0, sh - 8, mood);
      var hand = limb(1, sh, aa, 4.5, fa, 4.5, out.top, 2, out.skin);
      if (mode === 'explain' || mode === 'point') R(hand[0] - 1, hand[1] - 1, mode === 'point' ? 3 : 3, mode === 'point' ? 2 : 3, out.skin);
      if (mode === 'hammer') { var hx = Math.sin(fa), hy = Math.cos(fa); L(hand[0], hand[1], hand[0] + hx * 8, hand[1] + hy * 8, '#8a6a3a', 1); R(hand[0] + hx * 8 - 2, hand[1] + hy * 8 - 2, 5, 4, '#aab2c4'); }
      return hand;
    }

    var BUILTIN = {
      lay: function (c) {
        var R = c.R, out = c.out;
        R(-16, -9, 9, 8, out.skin); R(-17, -11, 11, 5, HAIR_FILL); R(-18, -9, 2, 3, HAIR_LINE);
        R(-7, -6, 9, 6, out.top); R(2, -6, 9, 3, out.pants); R(2, -3, 9, 3, c.pants2); R(11, -6, 2, 3, out.shoe); R(11, -3, 2, 3, out.shoe);
      },
      land: function (c) {
        var R = c.R, L = c.L, limb = c.limb, out = c.out;
        if (c.o.cape) c.cape(1, -14, 2);
        limb(-1, -7, 0.4, 5, 1.8, 6, c.pants2, 3, out.shoe); limb(1, -7, -1.3, 6, 0.1, 6, out.pants, 3, out.shoe);
        L(0, -8, 3, -15, out.top, 6); limb(2, -15, -0.2, 5, -0.5, 6, c.top2, 2, out.skin);
        var h = limb(3, -15, -0.5, 5, -0.15, 6, out.top, 2, out.skin); R(h[0] - 1, h[1], 3, 2, out.skin); c.head(4, -22);
      },
      /* a straight punch: swing 0 = guard up, 1 = arm fully extended */
      punch: function (c) {
        var R = c.R, limb = c.limb, out = c.out, sw = c.o.swing == null ? .5 : c.o.swing;
        limb(-1, -10, -0.9, 5, -0.3, 5, c.pants2, 3, out.shoe);               // back leg planted
        limb(1, -10, 0.7, 5, 0.9, 5, out.pants, 3, out.shoe);                 // front leg lunging
        limb(0, -17, -0.6 - sw * .6, 4.5, -1.1, 4.5, c.top2, 2, out.skin);    // guard hand
        R(-3, -19 + 2, 6, 10, out.top); if (out.scarf) R(-3, -18, 6, 2, out.trim); else R(-3, -10, 6, 1, out.trim);
        c.head(2, -26, 'grin');
        var a = 1.0 + sw * .55, hand = limb(1, -17, a, 4.8, 1.55, 3.5 + sw * 2, out.top, 2, out.skin); R(hand[0] - 1, hand[1] - 1, 3, 3, out.skin);
        return hand;
      },
      /* a high kick: swing 0 = chambered, 1 = leg fully extended */
      kick: function (c) {
        var R = c.R, limb = c.limb, out = c.out, sw = c.o.swing == null ? .6 : c.o.swing;
        limb(-1, -10, -0.15, 5, -0.2, 5, c.pants2, 3, out.shoe);              // standing leg
        limb(1, -10, 0.9 + sw * .7, 5, 1.4 + sw * .15, 5, out.pants, 3, out.shoe);
        limb(0, -17, -0.7, 4.5, -1.3, 4.5, c.top2, 2, out.skin);
        R(-3, -18, 6, 10, out.top); if (out.scarf) R(-3, -18, 6, 2, out.trim); else R(-3, -10, 6, 1, out.trim);
        limb(1, -17, 2.2, 4.5, 2.6, 4.5, out.top, 2, out.skin);
        c.head(-1, -26, 'grin');
      },
      /* flinching from a hit: head and body thrown back, one arm flung out, one guarding */
      hit: function (c) {
        var R = c.R, limb = c.limb, out = c.out;
        limb(-1, -10, -0.7, 5, -0.2, 5, c.pants2, 3, out.shoe); limb(1, -10, 0.6, 5, 0.1, 5, out.pants, 3, out.shoe);
        limb(-2, -17, -1.5, 4.5, -1.9, 4.5, c.top2, 2, out.skin);
        R(-5, -18, 6, 10, out.top); if (out.scarf) R(-5, -18, 6, 2, out.trim); else R(-5, -10, 6, 1, out.trim);
        c.head(-3, -26, 'ouch');
        limb(-1, -17, 2.3, 4.5, 2.9, 4.5, out.top, 2, out.skin);
      },
      /* sitting down, for the sofa */
      sit: function (c) { return sitting(c, 1.1, 1.6, 1.2, 1.9); },
      /* sitting and typing: leans in, hands busy (put a laptop about 8px in front of the knees) */
      type: function (c) { var k = Math.sin(c.t * 22) > 0 ? .12 : -.12; return sitting(c, 1.35, 1.55 + k, 1.4, 1.6 - k, 1); },
      /* standing and reading a book held in both hands */
      read: function (c) {
        var R = c.R, limb = c.limb, out = c.out, bob = Math.sin(c.t * 2.2) > .3 ? -1 : 0, sh = -19 + bob, bk = c.o.bookColor || '#d97757';
        limb(-1, -10, -0.05, 5, -0.05, 5, c.pants2, 3, out.shoe);
        limb(0, sh, 1.0, 4.5, 1.9, 4, c.top2, 2, out.skin);
        R(-3, sh - 1, 6, 10, out.top); if (out.scarf) { R(-3, sh - 1, 6, 2, out.trim); R(-1, sh + 1, 2, 3, out.trim); } else R(-3, sh + 7, 6, 1, out.trim);
        limb(1, -10, 0.05, 5, 0.05, 5, out.pants, 3, out.shoe);
        c.head(1, sh - 7, c.o.mood);
        R(4, sh + 1, 6, 8, bk); R(4, sh + 1, 1, 8, c.px.dark(bk, .4)); R(5, sh + 2, 4, 6, '#f3f4f6'); R(7, sh + 2, 1, 6, '#c9ccd6');
        return limb(1, sh, 1.2, 4.5, 1.9, 3.5, out.top, 2, out.skin);
      }
    };
    function sitting(c, a1, a2, b1, b2, lean) {
      var R = c.R, L = c.L, limb = c.limb, out = c.out, bob = Math.sin(c.t * 2.2) > .3 ? -1 : 0, sh = -14 + bob, ln = lean ? 1 : 0;
      L(-1, -5, 7, -5, out.pants, 3); L(7, -5, 7, 1, out.pants, 3); R(6, 0, 5, 2, out.shoe);   // thigh forward, shin down
      L(-1, -5, 6, -3, c.pants2, 3);
      limb(ln, sh, b1, 4.5, b2, 4.5, c.top2, 2, out.skin);
      R(-3 + ln, sh - 1, 6, 9, out.top); if (out.scarf) R(-3 + ln, sh - 1, 6, 2, out.trim); else R(-3 + ln, sh + 6, 6, 1, out.trim);
      c.head(ln, sh - 8, c.o.mood);
      return limb(1 + ln, sh, a1, 4.5, a2, 4.5, out.top, 2, out.skin);
    }

    /* Top-down (3/4, farm-game) Dexter: dir 'down'|'up'|'left'|'right'. Walking when mode is 'walk4' (phase advances the 4-frame cycle). Same outfit/look. About 22px tall. */
    function heroTop(x, y, o) {
      var look = o.look || {}, out = OUTFITS[o.outfit || 'hoodie'] || OUTFITS.hoodie, dir = o.dir || 'down', f = dir === 'left' ? -1 : 1, side = dir === 'left' || dir === 'right';
      var fr = o.mode === 'walk4' ? Math.floor(o.phase || 0) & 3 : 0, step = fr === 1 ? -1 : fr === 3 ? 1 : 0, b = (fr & 1) ? 1 : 0;
      var skin = look.skin || out.skin, shade = dark(skin, .22), hf = look.hair || '#3a3345', hl = look.hair ? dark(look.hair, .55) : '#1c1b22', style = look.hairStyle || 'default', acc = look.accessory || 'none';
      var accCol = look.accessoryColor || (acc === 'headband' ? '#e23b2e' : '#d84040'), eye = '#14141c', pantsD = dark(out.pants, .25), topD = dark(out.top, .2);
      if (style === 'bald') { hf = skin; hl = shade; }
      function R(a, c0, w, h, col) { px.rect(x + a, y + c0, w, h, col); }
      function RX(a, c0, w, h, col) { px.rect(x + (f > 0 ? a : -a - w + 1), y + c0, w, h, col); }   /* right-facing coords, mirrored for left */
      var j;
      /* legs */
      if (side) { var sf = step * 2; RX(-1 - sf, -6, 3, 4, pantsD); RX(-1 - sf, -2, 3, 2, out.shoe); RX(-1 + sf, -6, 3, 4, out.pants); RX(-1 + sf, -2, 3, 2, out.shoe); }
      else { var lo = step === 1 ? -1 : 0, ro = step === -1 ? -1 : 0;
        R(-4, -6, 3, 4 + lo, out.pants); R(-4, -2 + lo, 3, 2, out.shoe); R(1, -6, 3, 4 + ro, out.pants); R(1, -2 + ro, 3, 2, out.shoe); }
      var t0 = -14 - b;                                              // torso top (bobs on steps)
      if (dir === 'up' && (o.cape || acc === 'cape')) R(-5, t0, 10, 10, accCol);
      /* torso and arms */
      if (side) {
        RX(-3, t0, 7, 8, out.top); RX(-3, t0 + 7, 7, 1, out.trim);
        RX(-1 + step * 2, t0 + 1, 3, 6, topD); RX(-1 + step * 2, t0 + 7, 3, 1, skin);          // near arm swings
      } else {
        R(-4, t0, 8, 8, out.top); R(-4, t0 + 7, 8, 1, out.trim);
        if (dir === 'down') { if (out.hood) { R(-2, t0, 1, 3, out.trim); R(1, t0, 1, 3, out.trim); } if (out.scarf) R(-4, t0, 8, 2, out.trim); }
        else if (out.hood) R(-3, t0, 6, 2, topD);
        var al = step === -1 ? 1 : 0, ar = step === 1 ? 1 : 0;
        R(-6, t0 + 1 + al, 2, 6, topD); R(-6, t0 + 7 + al, 2, 1, skin); R(4, t0 + 1 + ar, 2, 6, topD); R(4, t0 + 7 + ar, 2, 1, skin);
      }
      /* head: x -5..4, 9 tall */
      var h0 = t0 - 9;
      if (side) {
        RX(-5, h0, 10, 9, skin); RX(4, h0 + 5, 1, 1, shade);                                      // face, nose
        RX(-5, h0, 10, 3, hf); RX(-5, h0 + 3, 5, 5, hf); RX(-5, h0 + 8, 5, 1, hl); RX(-5, h0 - 1, 9, 1, hl); RX(4, h0, 1, 2, hl);
        RX(-1, h0 + 4, 1, 4, shade);                                                              // ear
        RX(2, h0 + 4, 1, 2, eye);
        if (acc === 'glasses') { RX(1, h0 + 3, 3, 1, '#14141c'); RX(1, h0 + 6, 3, 1, '#14141c'); RX(1, h0 + 4, 1, 2, '#14141c'); RX(3, h0 + 4, 1, 2, '#14141c'); }
        if (style === 'long') RX(-6, h0 + 2, 3, 10, hf), RX(-6, h0 + 11, 3, 1, hl);
        if (style === 'ponytail') { RX(-7, h0 + 3, 2, 7, hf); RX(-8, h0 + 3, 1, 7, hl); }
        if (style === 'spiky') { RX(-3, h0 - 3, 2, 3, hf); RX(0, h0 - 4, 2, 4, hf); RX(3, h0 - 3, 2, 3, hf); RX(-3, h0 - 4, 1, 1, hl); RX(0, h0 - 5, 1, 1, hl); RX(3, h0 - 4, 1, 1, hl); }
        if (acc === 'cap') { RX(-5, h0 - 1, 10, 4, accCol); RX(3, h0 + 2, 4, 1, dark(accCol, .3)); }
        if (acc === 'headband') RX(-5, h0 + 3, 10, 1, accCol);
      } else if (dir === 'down') {
        R(-5, h0, 10, 9, skin);
        R(-5, h0, 10, 3, hf); R(-5, h0 + 3, 1, 3, hf); R(4, h0 + 3, 1, 3, hf); R(-5, h0 - 1, 10, 1, hl); R(-4, h0 + 2, 8, 1, hl);
        R(-3, h0 + 4, 1, 2, eye); R(2, h0 + 4, 1, 2, eye); R(-1, h0 + 7, 2, 1, shade);
        if (acc === 'glasses') { R(-4, h0 + 3, 3, 1, '#14141c'); R(1, h0 + 3, 3, 1, '#14141c'); R(-4, h0 + 6, 3, 1, '#14141c'); R(1, h0 + 6, 3, 1, '#14141c'); R(-1, h0 + 4, 2, 1, '#14141c'); }
        if (style === 'long') { R(-6, h0 + 2, 2, 10, hf); R(4, h0 + 2, 2, 10, hf); R(-6, h0 + 11, 2, 1, hl); R(4, h0 + 11, 2, 1, hl); }
        if (style === 'spiky') { for (j = -4; j <= 2; j += 3) { R(j, h0 - 3, 2, 3, hf); R(j, h0 - 4, 1, 1, hl); } }
        if (acc === 'cap') { R(-5, h0 - 1, 10, 4, accCol); R(-5, h0 + 3, 10, 1, dark(accCol, .3)); }
        if (acc === 'headband') R(-5, h0 + 2, 10, 1, accCol);
      } else {
        R(-5, h0, 10, 9, hf); R(-5, h0 + 8, 10, 1, hl); R(-5, h0 - 1, 10, 1, hl); R(-5, h0 + 7, 1, 1, shade); R(4, h0 + 7, 1, 1, shade);
        if (style === 'long') { R(-6, h0 + 2, 12, 10, hf); R(-6, h0 + 11, 12, 1, hl); }
        if (style === 'ponytail') { R(-1, h0 + 8, 2, 6, hf); R(-1, h0 + 13, 2, 1, hl); }
        if (style === 'spiky') { for (j = -4; j <= 2; j += 3) { R(j, h0 - 3, 2, 3, hf); R(j, h0 - 4, 1, 1, hl); } }
        if (acc === 'cap') R(-5, h0 - 1, 10, 6, accCol);
        if (acc === 'headband') R(-5, h0 + 2, 10, 1, accCol);
      }
      return null;
    }

    /* draw Dexter: render the sprite alone, add a 1px dark outline, then stamp it with nearest-neighbour scaling.
       detail: 1 = same size with automatic cel shading (light from the top left: lighter top/left edges, darker bottom/right edges);
               2 = double pixel density (Scale2x edge smoothing, then finer shading; the character is 2x as big in game pixels, 72px tall: use it on a canvas with 2x the game pixels). */
    var spr = document.createElement('canvas'), sol = document.createElement('canvas'), spr2 = document.createElement('canvas'), sol2 = document.createElement('canvas');
    spr.width = spr.height = sol.width = sol.height = 96; spr2.width = spr2.height = sol2.width = sol2.height = 192;
    var sg = spr.getContext('2d', { willReadFrequently: true }), og = sol.getContext('2d'), sg2 = spr2.getContext('2d'), og2 = sol2.getContext('2d');
    function scale2x(img) {                                           /* EPX: smooth diagonals without blending colours */
      var W = img.width, H = img.height, s32 = new Uint32Array(img.data.buffer), out = new ImageData(W * 2, H * 2), o32 = new Uint32Array(out.data.buffer), x, y;
      function at(xx, yy, d) { return (xx < 0 || yy < 0 || xx >= W || yy >= H) ? d : s32[yy * W + xx]; }
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        var P = s32[y * W + x], A = at(x, y - 1, P), B = at(x + 1, y, P), C = at(x - 1, y, P), D = at(x, y + 1, P), p1 = P, p2 = P, p3 = P, p4 = P;
        if (C === A && C !== D && A !== B) p1 = A; if (A === B && A !== C && B !== D) p2 = B; if (D === C && D !== B && C !== A) p3 = C; if (B === D && B !== A && D !== C) p4 = D;
        var i = y * 2 * W * 2 + x * 2; o32[i] = p1; o32[i + 1] = p2; o32[i + W * 2] = p3; o32[i + W * 2 + 1] = p4;
      }
      return out;
    }
    function shade(img, bnd, strong) {                                        /* automatic cel shading on a sprite's opaque pixels */
      var W = img.width, H = img.height, d = img.data, src = new Uint8ClampedArray(d), x, y;
      function alpha(xx, yy) { return (xx < 0 || yy < 0 || xx >= W || yy >= H) ? 0 : src[(yy * W + xx) * 4 + 3]; }
      function same(i, xx, yy) { if (xx < 0 || yy < 0 || xx >= W || yy >= H) return false; var j = (yy * W + xx) * 4; return src[j] === src[i] && src[j + 1] === src[i + 1] && src[j + 2] === src[i + 2] && src[j + 3] > 0; }
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        var i = (y * W + x) * 4; if (src[i + 3] === 0) continue;
        var up = alpha(x, y - bnd) === 0, dn = alpha(x, y + bnd) === 0, lf = alpha(x - bnd, y) === 0, rt = alpha(x + bnd, y) === 0, k = 0;
        var dnDiff = !dn && !same(i, x, y + bnd), upDiff = !up && !same(i, x, y - bnd);
        if (strong) {                                                /* detail 3: bolder 3-tone shading with a dithered second shadow ring */
          if (up) k += .24; if (lf) k += .13; if (dn) k -= .34; if (rt) k -= .24; if (dnDiff) k -= .17; if (upDiff) k += .09;
          if (!dn && !rt && (((x + y) & 1) === 0)) {   /* dithered 2nd shadow ring, only on parts at least 4px thick (no stipple on thin limbs) */
            if (alpha(x + 2 * bnd, y) === 0 && alpha(x - bnd, y) && alpha(x - 2 * bnd, y)) k -= .14; else if (alpha(x, y + 2 * bnd) === 0 && alpha(x, y - bnd) && alpha(x, y - 2 * bnd)) k -= .14;
          }
        } else { if (up) k += .16; if (lf) k += .09; if (dn) k -= .24; if (rt) k -= .15; if (dnDiff) k -= .12; if (upDiff) k += .06; }
        if (!k) continue;
        for (var c = 0; c < 3; c++) d[i + c] = k > 0 ? src[i + c] + (255 - src[i + c]) * k : src[i + c] * (1 + k);
      }
    }
    px.hero = function (x, y, o) {
      o = o || {};
      if (o.look && o.look.accessory === 'cape' && !o.cape) { o = Object.assign({}, o); o.cape = true; }
      var main = g, sc = o.scale || 1; if (sc > 1) sc = Math.round(sc);   /* integer scale keeps pixels crisp */
      var det = (o.detail == null ? api.defaultDetail : o.detail) | 0, S = det === 2 ? 2 : 1, N = 96 * S, T = S === 2 ? spr2 : spr, TO = S === 2 ? sol2 : sol, tg = S === 2 ? sg2 : sg, ot = S === 2 ? og2 : og;
      g = sg; px.g = sg; sg.setTransform(1, 0, 0, 1, 0, 0); sg.clearRect(0, 0, 96, 96); sg.imageSmoothingEnabled = false;
      var ret = (o.dir || o.mode === 'walk4') ? heroTop(48, 76, o) : heroRaw(48, 76, o);
      g = main; px.g = main;
      if (det) {
        var img = sg.getImageData(0, 0, 96, 96);
        if (det === 2) { var big = scale2x(img); shade(big, 2); sg2.setTransform(1, 0, 0, 1, 0, 0); sg2.clearRect(0, 0, 192, 192); sg2.putImageData(big, 0, 0); }
        else { shade(img, 1, det >= 3); sg.putImageData(img, 0, 0); }
      }
      ot.setTransform(1, 0, 0, 1, 0, 0); ot.globalCompositeOperation = 'source-over'; ot.clearRect(0, 0, N, N);
      ot.drawImage(T, 1, 0); ot.drawImage(T, -1, 0); ot.drawImage(T, 0, 1); ot.drawImage(T, 0, -1);
      ot.globalCompositeOperation = 'source-in'; ot.fillStyle = '#0a0a14'; ot.fillRect(0, 0, N, N); ot.globalCompositeOperation = 'source-over';
      var dx = Math.round(x - 48 * S * sc), dy = Math.round(y - 76 * S * sc), sz = Math.round(N * sc);
      main.imageSmoothingEnabled = false; main.drawImage(TO, dx, dy, sz, sz); main.drawImage(T, dx, dy, sz, sz);
      if (ret) { ret.x = x + (o.flip ? -1 : 1) * ret[0] * S * sc; ret.y = y + ret[1] * S * sc; }
      return ret;
    };
    return px;
  }

  var MODES = ['idle', 'walk', 'run', 'wave', 'cheer', 'sit', 'type', 'read', 'punch', 'kick', 'hit', 'hammer', 'throw', 'reach', 'point', 'pull', 'think', 'explain', 'surprised', 'fall', 'land', 'lay'];
  var LOOKS = {
    skins: ['#f9d2bf', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'],
    hairColors: ['#3a3345', '#1c1b22', '#6b4a2d', '#c9a15a', '#e2563b', '#7186ff', '#e8eaf0', '#a371f7'],
    hairStyles: ['default', 'short', 'long', 'spiky', 'bald', 'ponytail'],
    accessories: ['none', 'glasses', 'cap', 'headband', 'cape'],
    accessoryColors: ['#d84040', '#7186ff', '#3ddc97', '#ffa75a', '#f3f4f6', '#1c1b22']
  };
  var api = { defaultDetail: 3, create: create, LOOKS: LOOKS, OUTFITS: OUTFITS, MODES: MODES, mix: mix, dark: dark, hash: hash, version: '1.5.0' };
  try { var dq = typeof location !== 'undefined' && new URLSearchParams(location.search).get('detail'); if (dq !== null && dq !== false && dq !== '' && !isNaN(dq)) api.defaultDetail = +dq; } catch (e) {}   /* ?detail=0 previews the old flat look */
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DexterPixel = api;
})(typeof window !== 'undefined' ? window : this);
