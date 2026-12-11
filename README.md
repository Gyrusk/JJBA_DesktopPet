<div align="center">

<img src="docs/shots/desktop.png" alt="Jotaro standing on top of the Windows Calculator while it is dragged across a real Windows 11 desktop, Notepad full of ora ora beside it" width="100%">

# スタンド　STAND PET

**A Stand user lives on your desktop.**
They wander along your taskbar, climb onto your windows, summon their Stand when you double-click them,
fly when you throw them, pick fights with their rivals, and stop time across your whole screen.

<sub>106 characters · 52 Stands wired up · rival fights · 6 desktop-wide Stand abilities · runs at your monitor's refresh rate</sub>

<sub>Every picture here is a frame from one live, unedited run on a real Windows 11 desktop: stock wallpaper, real Notepad and Calculator, real mouse and keyboard.</sub>

</div>

---

## What it does

|  |  |
|---|---|
| <img src="docs/shots/vs.png" alt="Versus cut-in: Jotaro Kujo against DIO"> | **Rivals show up.** Ask for a fight (or wait — they come on their own). A manga VS cut-in slams across the screen, ゴゴゴ rises off both of them, they summon their Stands, close the distance and clash. |
| <img src="docs/shots/clash.png" alt="Star Platinum and The World clashing, ORA against MUDA"> | **ORA vs MUDA.** Each side shouts its own rush (オラ, 無駄, ドラ, アリ, ボラ…), real MUGEN hit sparks and hit sounds fire at the point of impact, the screen shakes, and someone flies. |
| <img src="docs/shots/ko.png" alt="The loser knocked out with the word Retired, the winner posing"> | **再起不能.** The loser tumbles through the proper MUGEN knockdown — bounce, lie, get up. The winner strikes their victory pose and says their line. |
| <img src="docs/shots/cutin.png" alt="Gold Experience super cut-in band"> | **Every Stand has a super.** Hit *Ability* and the character's portrait cuts in across your desktop before their Stand goes all out. |

### Stand abilities — on your actual desktop

The screen itself is the stage. Abilities take a frozen picture of your desktop (the pets keep themselves
out of it) and bend it:

<img src="docs/shots/timestop.png" alt="Star Platinum's time stop: an inverted sphere bursting out over a real desktop, 時よ止まれ" width="100%">

| Stand | What happens to your screen |
|---|---|
| **The World** · **Star Platinum** | 「時よ止まれ」 — an inverted sphere bursts out of them and collapses; the world goes grey and still, everyone else freezes, seconds tick by… 「そして時は動き出す」. |
| **King Crimson** | Time is erased: the desktop smears sideways in crimson slices, and when it comes back they're simply somewhere else. |
| **Killer Queen** | *Bites the Dust* — sepia, scanlines, a clock running backwards, and every character rewinds five seconds. |
| **Gold Experience Requiem** | Return to zero — the same rewind, in gold. |
| **Whitesnake / Made in Heaven** · **D4C** | Time accelerates: days and nights flash across your screen and everyone moves at triple speed. |
| **Everyone else** | A full manga cut-in, then their Stand's rush or their signature move. |

### Living on your desktop

- **Physics.** Grab anyone and fling them. They tumble with their own MUGEN hit animations, bounce off the
  screen edges, hit the ground with a ドゴォ, lie there, and get back up.
- **Window tops are platforms.** Open windows become ledges. Characters hop up onto them, walk along them,
  ride along when you drag the window, and drop off when you close it.
- **A party.** Up to three companions wander on their own alongside your main.
- **They notice you.** Type fast and their Stand rushes with you. Walk away for a while and they taunt you;
  come back and they greet you.
- **Every monitor.** The layer spans all your displays (same-DPI setups) and follows display changes.

## The panel

<img src="docs/shots/panel-hero.png" alt="The Stand Pet panel: Jotaro with his party, the cast grid" width="100%">

A manga page, not a dashboard. Right-click any character, click the tray icon or press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>P</kbd>.

| | |
|---|---|
| <img src="docs/shots/panel-arrow.png" alt="The Bow and Arrow: Stroheim revealed"> | **The Arrow.** Pierce, and someone new awakens. Unmet characters come up more often; keep them as your main or add them to the party. |
| <img src="docs/shots/panel-stages.png" alt="Stage gallery with backdrop and wallpaper buttons"> | **Stages.** 83 stage backdrops from the pack — use one behind the panel, or set it as your Windows wallpaper with a click (only if you click it — the app never touches your wallpaper on its own). |
| <img src="docs/shots/panel-settings.png" alt="Settings: frame rate, fullscreen hiding, live stats"> | **Settings.** Size, volume, physics, window platforms, rivals, typing rush, frame rate, a desktop shortcut — and a live FPS / refresh-rate readout. |

## Built to stay out of your way

- **Smooth at any refresh rate.** The world simulates at a fixed 120 Hz and every displayed frame
  interpolates between steps, so a 144 / 165 / 200 Hz panel gets proportionally smoother motion and a
  60 Hz laptop costs nothing extra. Drawing is vsynced, so G-Sync / FreeSync behave.
- **Cheap when calm.** A transparent window on Windows costs in proportion to the *area that changes*, so
  each character paints into its own small canvas, moved by the compositor, repainted only when its
  sprite frame changes. Screen-sized layers are touched only while an effect is on screen. Measured on a
  16-thread laptop with a 200 Hz panel: **~6 % of one core idle**, ~100 fps while things are flying.
- **Gets out of the way.** A fullscreen game or video in front hides the pets entirely (so they never sit
  on top of your game's frames), the lock screen pauses them, and on battery the frame rate drops.
- **Nothing in the background.** Stand Pet runs only while you have it open; it never registers itself to
  start with Windows. Quit from the tray and the window watcher, the keyboard hook and everything else stop.
- **Pixel-exact clicks.** Only the opaque pixels of a character catch the mouse; everything else clicks
  straight through to your desktop.

## Install

Windows 10 or 11, [Node.js](https://nodejs.org) 20+, [Python](https://python.org) 3.10+.

The repository holds code only — **no sprites, sounds or stage art are included**. You build the asset
library yourself from the MUGEN packs you downloaded:

1. **Clone**

   ```powershell
   git clone https://github.com/Gyrusk/JJBA_DesktopPet.git
   cd JJBA_DesktopPet
   ```

2. **Put the packs next to the code**

   ```
   JJBA_DesktopPet/
   ├─ Made In Mugen/Made In Mugen (publicar)/   ← the Made in MUGEN build
   ├─ products-main/                            ← amarimono's characters
   ├─ stand-pet/
   └─ tools/
   ```

3. **Build the library** (decodes every SFF/SND/AIR into PNG, WAV and JSON, wires up the Stands, picks
   the stages; pure standard-library Python, takes a few minutes)

   ```powershell
   python -I tools/setup.py
   ```

   Packs somewhere else? `python -I tools/setup.py --mugen "D:\packs\Made In Mugen (publicar)" --amarimono "D:\packs\products-main"`

4. **Run**

   ```powershell
   cd stand-pet
   npm install
   npm start
   ```

   Want an icon? Panel → *Settings* → **Put a shortcut on the desktop**.

## Controls

| Do this | They do this |
|---|---|
| Click | A line, a taunt or their signature move |
| Double-click · <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>S</kbd> | Summon / dismiss their Stand |
| Drag and let go fast | Throw them |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd> · type fast | Stand rush |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Z</kbd> | Stand ability (time stop, erase, rewind, acceleration, cut-in) |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>F</kbd> | Pick a fight with a rival (or a party member) |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>A</kbd> | The Arrow |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>P</kbd> · right-click | The panel |

Everything also lives in the tray menu.

## How it works

```
tools/                     Python, standard library only
  mugen_extract.py         SFF v1/v2 (PCX, RLE8, RLE5, LZ5, PNG), SND, AIR, DEF readers
  extract_all.py           whole pack → assets/library (PNG + WAV + JSON), in parallel
  char_semantics.py        reads each character's CNS/ST state code: which animation and sound is
                           the intro, the win, the taunt, the specials, the hurt voice
  assign_stands.py         finds each character's Stand animations, names every Stand
  build_pets.py            → stand-pet/pets.json (the roster), merges overrides/
  build_stages.py          → stand-pet/stages.json (recombines RGB-split stage layers)
stand-pet/                 Electron
  src/main.js              transparent always-on-top layer across monitors, tray, hotkeys, settings,
                           keyboard-rate hook, idle watch, screen capture, wallpaper (on click only)
  src/native/windows.ps1   window tops + fullscreen detection (Win32 EnumWindows / DWM, per-monitor DPI)
  src/sprites.js           MUGEN animation player (60 ticks/s, axis-correct mirroring), alpha-mask hit test
  src/pet.js               the world: physics, AI, Stands, fights, abilities, effects, layered renderer
  src/panel.*              the manga-page panel
  overrides/<id>.json      hand-tuned Stands and voice lines (Jotaro is the reference)
```

Characters animate with their own MUGEN animation data, not approximations: idle (0), walk (20), intro
(190+), win (181), taunt (195), jump (40s), the common knockdown set (5000s, 5100 bounce, 5110 lie,
5120 get up) and the Stand ranges (10000+). Voice lines come from the `PlaySnd` calls in the states that
use those animations.

### Testing

`stand-pet` has a scripted runner that drives the real app and saves screenshots:

```powershell
$env:PET_SNAPSHOT = "$PWD\shots"; $env:PET_STEPS = '@test/stress.steps.json'; npm start
```

`test/stress.js` spawns all 106 characters six at a time, summons, rushes and knocks every one of them
down, and reports anything that throws, never draws or lands somewhere impossible.

`test/live/director.ps1` is the live test behind the screenshots: it records the real screen (ffmpeg,
Desktop Duplication + NVENC), opens Notepad and Calculator, starts the app with `test/live/live.steps.json`
and plays the human part with real input — double-click to summon, typing in Notepad, dragging and closing
the window a character stands on, grab-and-throw. Then the panel tour, all on one clock.

## Credits

Fan project for personal use. *JoJo's Bizarre Adventure* belongs to Hirohiko Araki / Shueisha / LUCKY LAND
COMMUNICATIONS. Sprites, sounds and stages come from the community MUGEN packs — **Made in MUGEN** and
**amarimono's** characters — and each character's own authors, credited in the panel. None of those assets
are distributed here.

<div align="center"><sub>made by <a href="https://github.com/Gyrusk">Gyrusk</a></sub></div>
