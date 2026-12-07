/* "Download template": a starter kit for making your own pet, alone or with another AI.
   PetTemplate.files() -> [{ path, text } | { path, base64 }]  (the Mac app writes them into a folder you pick) */
(function () {
  'use strict';
  var F = 32;                                                     // frame size in pixels
  var ROWS = [                                                    // row -> animation, frames, fps, what to draw
    ['idle', 4, 4, 'standing still, breathing or blinking'],
    ['wave', 4, 6, 'greeting: a little wave or hop (clicked, Claude needs you)'],
    ['cheer', 4, 8, 'happy jump (task added, task done, Claude finished)'],
    ['sleep', 2, 1, 'asleep, eyes closed (you are away from the keyboard)'],
    ['run', 4, 10, 'running to the RIGHT (while being dragged; mirrored for left)'],
    ['held', 2, 4, 'dangling, picked up but not moving'],
    ['think', 2, 2, 'thinking (while you type a task)']
  ];

  /* ---------- placeholder pet: a slime, so the template imports and works right away ---------- */
  var INK = '#1c1b22', BODY = '#5fd38d', SHADE = '#38a76a', SHINE = '#c8f7da', CHEEK = '#ff8fa3';
  function slime(g, ox, oy, o) {
    var w = o.w || 22, h = o.h || 16, cx = ox + 16 + (o.dx || 0), base = oy + 31 - (o.lift || 0);
    function px(x, y, c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); }
    for (var y = 0; y < h; y++) {                                  // dome: flat bottom, round top
      var t = y / h, half = Math.round((w / 2) * Math.sqrt(1 - Math.pow(Math.max(0, t - 0.15) / 0.85, 2)));
      for (var x = -half; x <= half; x++) {
        var edge = x === -half || x === half || y === 0 || y === h - 1 || (t > 0.15 && Math.abs(x) >= half - 0);
        px(cx + x, base - y, edge ? INK : (y < 3 ? SHADE : BODY));
      }
    }
    var top = base - h + 1;
    var sx = cx - Math.round(w / 4), sy = top + Math.round(h * 0.3);   // shine on the upper left
    px(sx, sy, SHINE); px(sx + 1, sy, SHINE); px(sx, sy + 1, SHINE);
    var ey = base - Math.round(h * 0.55);
    if (o.eyes === 'shut') { [-4, -3, 3, 4].forEach(function (d) { px(cx + d, ey + 1, INK); }); }
    else { [-4, 4].forEach(function (d) { px(cx + d, ey, INK); px(cx + d, ey + 1, INK); }); }
    if (o.cheeks) { px(cx - 6, ey + 2, CHEEK); px(cx + 6, ey + 2, CHEEK); }
    if (o.mouth === 'open') { px(cx, ey + 3, INK); px(cx - 1, ey + 3, INK); px(cx, ey + 4, INK); px(cx - 1, ey + 4, INK); }
    else if (o.mouth !== 'none') { px(cx - 1, ey + 3, INK); px(cx, ey + 3, INK); }
    if (o.arm) { var ay = base - Math.round(h * 0.45) - o.arm; px(cx + Math.round(w / 2) + 1, ay, INK); px(cx + Math.round(w / 2) + 2, ay - 1, INK); px(cx + Math.round(w / 2) + 1, ay - 1, BODY); }
    if (o.z) { g.fillStyle = INK; g.fillRect(ox + 24, oy + 4 + o.z, 4, 1); g.fillRect(ox + 26, oy + 5 + o.z, 1, 1); g.fillRect(ox + 25, oy + 6 + o.z, 1, 1); g.fillRect(ox + 24, oy + 7 + o.z, 4, 1); }
    if (o.dots) for (var d = 0; d < o.dots; d++) px(ox + 22 + d * 3, oy + 6, INK);
  }
  var FRAMES = {
    idle:  [{}, { h: 15, w: 23 }, {}, { eyes: 'shut' }],
    wave:  [{ arm: 0 }, { arm: 3, mouth: 'open' }, { arm: 6, mouth: 'open' }, { arm: 3 }],
    cheer: [{ h: 13, w: 24 }, { lift: 5, h: 18, w: 20, mouth: 'open', cheeks: true }, { lift: 8, h: 17, w: 20, mouth: 'open', cheeks: true }, { lift: 3, h: 16 }],
    sleep: [{ h: 12, w: 24, eyes: 'shut', mouth: 'none', z: 0 }, { h: 13, w: 24, eyes: 'shut', mouth: 'none', z: -2 }],
    run:   [{ dx: 2, h: 15, w: 22 }, { dx: 3, lift: 3, h: 16, w: 20 }, { dx: 2, h: 14, w: 23 }, { dx: 1, lift: 2, h: 16, w: 21 }],
    held:  [{ h: 20, w: 16, mouth: 'open' }, { h: 21, w: 15, mouth: 'open', dx: 1 }],
    think: [{ dots: 1, mouth: 'none' }, { dots: 3, mouth: 'none' }]
  };

  function sheetCanvas() {
    var c = document.createElement('canvas'); c.width = F * 4; c.height = F * ROWS.length;
    var g = c.getContext('2d');
    ROWS.forEach(function (r, row) { FRAMES[r[0]].forEach(function (o, i) { slime(g, i * F, row * F, o); }); });
    return c;
  }

  /* ---------- guide: the same grid, 4x, with labels, frame numbers and the feet point ---------- */
  function guideCanvas() {
    var S = 4, LW = 150, c = document.createElement('canvas'); c.width = LW + F * 4 * S; c.height = F * ROWS.length * S;
    var g = c.getContext('2d'), sheet = sheetCanvas();
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    for (var row = 0; row < ROWS.length; row++) for (var col = 0; col < 4; col++) {
      g.fillStyle = (row + col) % 2 ? '#f1f2f6' : '#e6e8ef';
      g.fillRect(LW + col * F * S, row * F * S, F * S, F * S);
    }
    g.imageSmoothingEnabled = false; g.drawImage(sheet, LW, 0, sheet.width * S, sheet.height * S);
    g.strokeStyle = '#7186ff'; g.lineWidth = 2; g.font = 'bold 15px -apple-system, sans-serif';
    ROWS.forEach(function (r, row) {
      var y = row * F * S;
      g.fillStyle = '#1c1b22'; g.fillText(r[0], 10, y + 30);
      g.fillStyle = '#6b7080'; g.font = '12px -apple-system, sans-serif';
      g.fillText('row ' + row + ' · ' + r[1] + ' frames', 10, y + 50); g.fillText(r[2] + ' fps', 10, y + 66);
      g.font = 'bold 15px -apple-system, sans-serif';
      for (var col = 0; col < 4; col++) {
        var x = LW + col * F * S;
        g.strokeRect(x + 1, y + 1, F * S - 2, F * S - 2);
        g.fillStyle = col < r[1] ? '#7186ff' : '#c0c4d0'; g.font = '11px -apple-system, sans-serif';
        g.fillText(col < r[1] ? 'frame ' + (col + 1) : 'unused', x + 6, y + 14);
        g.fillStyle = '#e23b2e'; g.fillRect(x + 16 * S - 3, y + 31 * S - 1, 6, 4);   // anchor (feet)
        g.font = 'bold 15px -apple-system, sans-serif';
      }
    });
    return c;
  }

  function b64(canvas) { return canvas.toDataURL('image/png').split(',')[1]; }

  function petJSON() {
    var anims = {};
    ROWS.forEach(function (r, row) { anims[r[0]] = { row: row, frames: r[1], fps: r[2] }; });
    return JSON.stringify({ format: 'pixel-pet/1', name: 'My pet', type: 'sprite', sheet: 'my-pet.png', frame: { w: F, h: F }, anchor: { x: 16, y: 31 }, scale: 3, faces: 'right', animations: anims }, null, 2) + '\n';
  }

  function prompt() {
    return [
      '# Make a desktop pet for Pixel Pet',
      '',
      'Copy everything below the line into ChatGPT, Claude, Gemini or another AI that can make images, together with `sheet-guide.png` (and `my-pet.png` as an example of the layout). Replace the description in [brackets].',
      '',
      '---',
      '',
      'I want an ORIGINAL pixel-art desktop pet: **[describe your pet, e.g. a small blue ghost with a party hat]**.',
      'Please make it as a sprite sheet and a JSON file for the "pixel-pet/1" format.',
      '',
      '## Sprite sheet (my-pet.png)',
      '- PNG with a **transparent background**, exactly **128 × 224 pixels**: a grid of **' + F + ' × ' + F + ' px frames**, 4 columns × ' + ROWS.length + ' rows. No gaps, no margins, no labels or grid lines.',
      '- Real pixel art: hard edges, no anti-aliasing, no blur, a dark 1 px outline, a small palette (8 to 16 colours).',
      '- The pet faces **RIGHT** in every frame. Its feet (or bottom) touch the bottom of the frame at **x = 16, y = 31** in every frame, so it does not jump around between frames. Keep it inside the frame with 1 to 2 px of space at the sides.',
      '- Rows, top to bottom (frames go left to right; leave unused cells empty):',
    ].concat(ROWS.map(function (r, i) { return '  ' + (i + 1) + '. row ' + i + ' `' + r[0] + '`: ' + r[1] + ' frames, ' + r[3] + '.'; })).concat([
      '- `sheet-guide.png` shows the same grid 4× larger with each row named and the feet point marked in red.',
      '',
      '## JSON (my-pet.json)',
      'Use this, change only "name" (and "fps" if you like). If you drew a different frame size or number of frames, update "frame" and "frames" to match the PNG exactly.',
      '```json',
      petJSON().trim(),
      '```',
      '',
      '## Rules',
      '- Original design only: do not copy an existing character, game, brand or mascot.',
      '- Give me the PNG as a downloadable file (not a photo of it) and the JSON as text.',
      '',
      '---',
      '',
      'Then save both files in one folder with the PNG named exactly as in "sheet" and open Pixel Pet > Settings > Pet > **Import pet…** and pick the JSON.',
      'Only `idle` is required. Missing animations fall back (cheer → wave → idle, run → held → idle, …). Optional extra rows: `read`, `type` (Claude working), `surprised`, `alarm`, `land`.',
      ''
    ]).join('\n');
  }

  function readme() {
    return [
      '# Pixel Pet template',
      '',
      '1. `my-pet.json` + `my-pet.png` already work: Settings > Pet > Import pet… > `my-pet.json` gives you a little slime.',
      '2. To make your own: open `PROMPT.md`, copy the prompt into an AI that makes images, attach `sheet-guide.png`, describe your pet.',
      '   Or draw it yourself on top of `my-pet.png` in any pixel editor (Aseprite, Piskel, Pixelorama, Photoshop with nearest-neighbour).',
      '3. Save the new PNG over `my-pet.png` (same size), rename the pet in `my-pet.json`, then import it.',
      '',
      'Files: `PROMPT.md` (prompt for another AI), `my-pet.json` (the pet file), `my-pet.png` (the sheet, 4 × ' + ROWS.length + ' frames of ' + F + ' px),',
      '`sheet-guide.png` (the same grid 4× with labels; do not import this one), `examples/` (Mochi the cat, a smaller 20 × 16 pet).',
      'Format details: the README of pixel-pet, section "Pet file format".',
      ''
    ].join('\n');
  }

  window.PetTemplate = {
    files: function () {
      return [
        { path: 'README.md', text: readme() },
        { path: 'PROMPT.md', text: prompt() },
        { path: 'my-pet.json', text: petJSON() },
        { path: 'my-pet.png', base64: b64(sheetCanvas()) },
        { path: 'sheet-guide.png', base64: b64(guideCanvas()) }
      ];
    },
    sheetCanvas: sheetCanvas, guideCanvas: guideCanvas
  };
})();
