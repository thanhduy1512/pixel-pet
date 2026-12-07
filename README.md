# pixel-pet: Dexter on your Mac desktop

A native macOS menu-bar app. Dexter stands in one spot you choose (bottom-right at first), idles quietly, falls asleep when you are away and keeps your todos with alarms. He only talks for todos, alarms and Claude status.

## Install (download)
1. Download `PixelPet.zip` from the latest release, unzip it and move **Pixel Pet** to your Applications folder.
2. Open it. macOS says it can't verify the developer (the app is not signed with a paid Apple certificate): go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
3. Dexter appears at the bottom-right; the paw in the menu bar has everything else. macOS asks for permissions the first time you use a feature: **Notifications** (alarms), **Microphone** + **Speech Recognition** (voice tasks), **Screen Recording** (Snip text: allow it, then quit and reopen Pixel Pet).
4. Snip text uses **⇧⌘4**, which is also macOS's screenshot shortcut: turn that off in System Settings → Keyboard → Keyboard Shortcuts → Screenshots, or pick another combo in Settings → Snip hotkey.

macOS 13 or later, Apple silicon and Intel. Everything stays on your Mac: no network access, no data collection. MIT License (see `LICENSE`).

## Build and run
```bash
./build.sh --run
```
Needs Xcode command-line tools (swiftc). Output: `build/PixelPet.app` (git-ignored, this Mac's chip only, version `dev`). Copy it to `/Applications` to keep it. To start at login, add it under System Settings > General > Login Items.

## Release (for other people)
```bash
./release.sh 0.2.0            # universal (Apple silicon + Intel), ad-hoc signed → dist/PixelPet.zip
SIGN=1 ./release.sh 0.2.0     # Developer ID signed + notarized (setup at the top of release.sh)
```
Upload `dist/PixelPet.zip` to a GitHub release. Unsigned builds: users unzip, move the app to Applications, open it, then click **Open Anyway** in System Settings > Privacy & Security once. Both scripts sign with the hardened runtime and `mac/PixelPet.entitlements` (microphone), so test voice input on a `./build.sh` build before releasing.

## Using it
- **Drag** Dexter anywhere on the screen: he runs toward where you pull him (facing left or right), dangles when you hold still, and stays where you drop him, also after a restart. **Click**: he waves. Clicks anywhere else go through to your apps.
- **Hover** Dexter: four buttons appear under him (over his head when he sits at the screen bottom; Settings > Style > Buttons can put them beside him): **+** new task, **mic** say a task, **snip** grab text from the screen, **list** tasks left (badge = how many).
- **New task** (+, double-click Dexter, or menu > Add todo…, ⌘N in the menu): he asks *What should I remember?*, then *When is it due?*
  - **Dates inside the task** (like Todoist): type `call mom tomorrow 5pm`, `pay rent by fri`, `standup at 9:30`, `send report in 2 hours`, `dentist next week`, `water plants this weekend`. The date is highlighted, a *Due …* line shows when it is, the button turns into **Add** and the todo is saved in one step without the date words. **×** on the Due line ignores a wrong match. To avoid false hits, a lone number needs `at`/`by` (`call bob at 5`), a duration needs `in`, and `sun`/`sat` alone are not dates (`buy sun cream`). No date in the text: he asks *When is it due?* as before.
  - **Tab** fills the grey suggestion (best match from your past tasks). Chips under the input are your recent tasks / deadlines: click one to fill it in.
  - **Mic** next to the input: speak, the text appears as you talk and stops after a short pause. Uses macOS speech recognition (on-device when supported). macOS asks for Microphone and Speech Recognition permission the first time.
  - Deadlines he understands: `17:30`, `5pm`, `5` (= 17:00), `in 20m`, `2h`, `tomorrow 9am`, `fri 14:00`, `friday` (9:00), `tonight` (20:00), `noon`, `eod`, `next week` (Monday 9:00), `weekend` (Saturday 10:00), `in 2 weeks`, `none`.
- **Snip text** (snip button, menu > Snip text, or the hotkey **⇧⌘4** from any app, same as the Snip app): drag a box over anything on screen and the text in it goes to your clipboard (pop sound; a beep means no text was found; Esc cancels). Dexter cheers with *Copied!* and a preview; **Make it a task** opens a new task with that text (dates in it are found as usual). Snipping while the task box is open puts the text straight into it. On-device OCR (Apple Vision), nothing leaves your Mac. Change it in **Settings > Snip hotkey** tab (Change…, then press a combo with ⌘, ⌃ or ⌥; Esc cancels; Reset to ⇧⌘4). ⇧⌘4 is also macOS's own area-screenshot shortcut: turn that off in System Settings → Keyboard → Keyboard Shortcuts → Screenshots. If the combo can't be registered, Settings and the menu say it is taken. The first snip asks for **Screen Recording** permission: allow it, then quit and reopen Pixel Pet (each rebuild changes the ad-hoc signature, so macOS may ask again). Same feature as the standalone [Snip](https://github.com/thanhduy1512/snip-ocr) app (⇧⌘4); the two can't hold the same combo at once, so quit Snip or give one of them another combo.
- **Tasks left** (list button or menu > Show tasks left): soonest first, late ones marked; tick the box to finish one.
- **Alarms**: at the deadline he waves with a *Time!* bubble (Done / +10 min), plays a sound and posts a macOS notification. Todos due more than 30 min out also get a heads-up 10 min before.
- **Settings** (menu bar paw > Settings…, ⌘,): UI style for bubbles and buttons (Pixel, Soft, Glass, Mac, Paper, Neon, Custom colours / corners / font, or Random with Shuffle), button position, Random look for Dexter, size (Tiny to XXL), outfit (9 presets or Custom with your own top / trim / pants / shoe colours), skin, hair colour, hair style, accessory and its colour. Live preview at real size; every change shows on the pet right away and is saved.
- **Pets** (Settings > Pet): pick Dexter or an imported pet. **Import pet…** takes a pet JSON file (format below); **Export…** saves the current pet or Dexter look as one; × removes an imported pet. Try `examples/mochi.json` (a cat) and `examples/dexter-night.json` (a Dexter look). **Download template** saves a `pixel-pet-template` folder (you pick where; Finder opens it): `PROMPT.md` to paste into another AI that makes images, a working `my-pet.json` + `my-pet.png` slime (32 px frames, 7 animations) to import or draw over, `sheet-guide.png` (the grid 4× with row names and the feet point), `examples/` and a short `README.md`.
- **Menu bar paw**: Add todo, Show tasks left, Snip text (with its hotkey), Todos (click one to mark it done), Settings, Hide/Show, Quit.
- Asleep after 3 minutes without keyboard or mouse input; wakes when you come back.

## Pet file format (`pixel-pet/1`)
One JSON file. Two kinds:

**A sprite pet** (any character you draw). The sheet is a PNG/GIF/JPEG/WebP next to the JSON (or a `data:image/...` URL); on import it is copied into the app, so the file can move afterwards.
```json
{
  "format": "pixel-pet/1",
  "name": "Mochi",
  "type": "sprite",
  "sheet": "mochi.png",
  "frame": { "w": 20, "h": 16 },
  "anchor": { "x": 10, "y": 15 },
  "scale": 4,
  "animations": {
    "idle":  { "row": 0, "frames": 2, "fps": 1.5 },
    "wave":  { "row": 1, "frames": 2, "fps": 4 },
    "sleep": { "row": 2, "frames": 2, "fps": 1 },
    "cheer": { "row": 3, "frames": 2, "fps": 5 },
    "run":   { "row": 4, "frames": 2, "fps": 8 }
  }
}
```
| Key | Meaning |
|---|---|
| `frame` | size of one frame in pixels (4 to 256). Frames sit in a grid. |
| `anchor` | the pet's feet inside a frame: this point stays where you drop it. Default: bottom centre. |
| `faces` | which way the sheet is drawn: `right` (default) or `left`. The pet is mirrored when it moves the other way. |
| `scale` | suggested size (1 to 6 screen px per sheet px), applied on import. Optional. |
| `animations.<name>` | `row` (0 = top), `frames` (1 to 64, left to right), `col` (start column, default 0), `fps` (default 6), `loop` (default true). |

Only `idle` is required. The pet asks for these names and falls back when one is missing:
`wave` → happy → idle · `cheer` → happy → wave → idle · `sleep` → idle · `think`, `read` → idle · `type` → work → idle (Claude working) · `surprised` → wave → idle (waking up) · `alarm` → wave → cheer → idle · `run` → walk → held → … (dragged sideways; mirrored for the direction) · `held` → surprised → wave → idle (dragged but not moving) · `land` → idle (dropped).

**A Dexter look** (applied to Dexter on import):
```json
{ "format": "pixel-pet/1", "name": "Night Dexter", "type": "dexter",
  "appearance": { "size": 3, "outfit": "dream", "look": { "hairStyle": "spiky", "accessory": "headband" } } }
```
`appearance`: `size`, `outfit` (hoodie uniform suit tenet ghost odys army dream coat, or `custom` with `custom: { top, trim, pants, shoe }` colours), `look: { skin, hair, hairStyle, accessory, accessoryColor }` (choices as in Settings).

## Claude Code reactions (optional)
The app reads one word from `~/.pixel-pet/claude`: `working` (Dexter types), `waiting` (waves: "Claude needs you"), `done` (cheers). Add these hooks to `~/.claude/settings.json`:
```json
"hooks": {
  "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "mkdir -p ~/.pixel-pet && echo working > ~/.pixel-pet/claude" }] }],
  "Notification":     [{ "hooks": [{ "type": "command", "command": "mkdir -p ~/.pixel-pet && echo waiting > ~/.pixel-pet/claude" }] }],
  "Stop":             [{ "hooks": [{ "type": "command", "command": "mkdir -p ~/.pixel-pet && echo done > ~/.pixel-pet/claude" }] }]
}
```

## Files
- `mac/main.swift`: transparent full-screen panel (floating, all Spaces, click-through except over Dexter and his bubble), WKWebView, menu bar, todos and alarms (Swift owns the timing, so alarms fire even when the page is busy), idle time, Claude status file.
- `mac/Info.plist`: `LSUIElement` (no Dock icon).
- `web/index.html`, `web/pet.css`, `web/pet.js`: Dexter's behaviour, speech bubble, todo dialog, deadline parser.
- `web/settings.html`, `web/settings.js`: the settings window, pet cards, import/export. `web/appearance.js`: appearance + pet file validation and sprite drawing, shared by pet and settings.
- `examples/`: `mochi.json` + `mochi.png` (an original 20×16 cat, 5 animations) and `dexter-night.json`. Drawn with `shared/dexter.js`; styled with `shared/pixel-ui.css` tokens.
- `build.sh` / `release.sh` (both use `mac/bundle.sh`): compile with swiftc, fill the version into `mac/Info.plist`, copy `dexter.js` + `pixel-ui.css` into the bundle (from `shared/` in this repo, or from the design system when built inside pixel-apps), sign with the hardened runtime.

Data: imported pets in `~/Library/Application Support/PixelPet/pets/` (one JSON each, sheet embedded); suggestion history (last 50 tasks, 12 deadlines) in user defaults; todos in `~/Library/Application Support/PixelPet/todos.json` (finished ones dropped after 7 days); appearance (JSON) and position in user defaults.

Develop the page in a browser (inside the pixel-apps checkout): serve its root (`pixel-shared` in `.claude/launch.json`) and open `/pixel-pet/web/`. There, alarms fire from `setTimeout` instead of Swift.

## Ideas for later
Global hotkey for Add todo, a snip history, sitting on top of windows, several screens, recurring todos, typing a deadline into the first answer ("call mom at 5pm").
