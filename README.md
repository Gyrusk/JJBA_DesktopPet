<div align="center">

<img src="docs/shots/desktop.png" alt="JoJo characters on a real Windows 11 desktop: some sitting on the taskbar, one asleep, two chatting on top of a window" width="100%">

# Stand Pet

**JoJo characters living quietly on your Windows desktop.**
They walk along the taskbar, sit on top of your windows, nap, chat with their friends, glare at their
rivals, and every so often summon their Stand. You can forget they're running, and smile when you notice them.

<sub>106 characters · personalities and relationships for every one of them · small, local Stand abilities · nothing in the background</sub>

</div>

---

## What it's like

- **They live on your desktop, not over it.** The taskbar is the ground and the tops of your windows are
  ledges. Drag a window and whoever stands on it rides along; close it and they drop. Everything they
  draw stays right around them: no full-screen effects, no screen shake, no big text.
- **They have a life.** Each character has a personality (sociable, curious, energetic, lazy…), energy
  that runs down and comes back, and a short memory. Left alone they idle, wander, look around, watch
  your cursor, hop onto a window, sit down, stretch, doze off, or bring their Stand out for a while.
- **They know each other.** Friends walk over and chat in small speech bubbles, then sit together.
  Joseph and Caesar bicker. DIO's servants gather around DIO. Josuke and Okuyasu hang out. Arch-rivals
  keep their distance or stare each other down, and every so often (rarely, by default) square off for a
  few seconds of small sparks. Three or more friends sometimes gather in a group.
- **They notice you.** Walk away for a few minutes and they doze off; come back and someone looks up.
  Pick one up and they complain; throw one and they remember it.
- **Stand abilities stay in their world.** Time stop freezes the *other characters* (they go grey); King
  Crimson skips a moment and Diavolo is somewhere else; Killer Queen sets off a small explosion; Crazy
  Diamond fixes whoever got knocked down; Gold Experience grows flowers and butterflies; Hierophant Green
  fires a handful of emeralds; Made in Heaven speeds everyone up. Your actual desktop is never touched.

| | |
|---|---|
| <img src="docs/shots/timestop.png" alt="Time stop: the other characters frozen and grey, a small ring around Jotaro"> | <img src="docs/shots/menu.png" alt="Right-click menu of a character: Interact, Summon Stand, Use Ability, Perform Action, Behaviour, Interact With, Character Settings, Remove"> |
| **Time stop**, scaled down: only the pets stop. | **Right-click any character** for its own menu. |

## Using it

| Do this | What happens |
|---|---|
| Click a character | They react (a line, a pose). Click a sleeping one to wake them. |
| Double-click | Summon or dismiss their Stand |
| Drag | Carry them. Let go to drop them; fling to throw (if *Fling to throw* is on) |
| Right-click | **Interact · Summon/Dismiss Stand · Use Ability · Perform Action** (sit, sleep, pose, taunt, walk, signature move — only what that character can do) **· Behaviour** (autonomous, stay here, follow the cursor, follow another character, passive) **· Interact With…** (go and chat, friendly spar, use an ability on them) **· Character Settings** (size, volume, favourite) **· Remove** |
| Tray icon | **Add Character · Manage Characters · Hide/Show All · Pause/Resume · Peaceful Mode · Do Not Disturb · Mute · Group Photo · Settings · Exit** |

The right-click menu is a native Windows menu, so it works with the keyboard, follows your DPI and stays on screen at the edges.

### The character manager

<img src="docs/shots/manager.png" alt="The character manager: search, filters by part, Stand, heroes or villains and affiliation, a grid of characters and a detail pane with personality and bonds" width="100%">

Search and filter the whole cast (part, Stand, heroes/villains, affiliation, favourites), see each
character's personality and notable bonds, preview their animations, and add them with **+** or a
double-click. *On the desktop* lists who is out, with size, volume, mute and behaviour for each.
*Groups* puts a whole cast out at once: Stardust Crusaders, Team Bucciarati, Diamond is Unbreakable, the
Joestar family, the villains, DIO's mansion, or groups you saved yourself. Up to 12 characters at a time.

### Settings

- **Activity** calm / normal / lively, **interactions** rare / normal / often
- **Combat**: *Peaceful* (never), *Ambient* (default: rare, short spars between real rivals),
  *Active* (more often), *Manual* (only when you ask from the menu). A spar is two characters, a few
  seconds, a few sparks; picking either of them up ends it.
- **Cinematic moments** (off by default): the old manga VS band and ability cut-ins, for when you want them.
- Speech bubbles, dozing off while you're away, a **bedtime** (they sleep between two times you choose),
  gravity, throwing, standing on windows, default size, volume, mute, **do not disturb**
- **Performance**: frame-rate cap (automatic, 60, 30), battery saver (automatic on battery, always,
  never), hide while a fullscreen app or game is in front
- *React to fast typing* (off by default: it needs a global keyboard hook)
- Every character's position, size, volume and behaviour is remembered between runs.

## Built to stay out of your way

- **Never takes focus, never blocks the mouse.** The layer is a non-focusable, click-through window; only
  the visible pixels of a character catch the mouse. Everything else goes straight to whatever is under it.
- **Costs almost nothing while things are calm.** When nobody moves, there is no frame loop at all: it
  sleeps until the next animation frame or decision and paints only that character's small canvas.
- **Fullscreen apps and games**: the pets hide entirely. Lock screen: paused.
- **Window tracking is event-driven.** A tiny helper (compiled once, on your machine, from
  `src/native/winwatch.cs` with the C# compiler built into Windows) sleeps until Windows reports that a
  window moved, opened or closed. It exits with the app; it can't outlive it.
- **Nothing in the background.** Stand Pet runs only while you have it open. It never adds itself to
  Windows start-up (it removes any entry an older version left behind). *Exit* in the tray and every
  part of it stops.
- **No network.** Everything works offline. There are no AI models, downloads or telemetry.

### Measured

On the development machine (Windows 11, RTX 4060 laptop, 1920×1080 at 200 Hz, 16 threads), with
`npm run bench` (`test/bench/bench.ps1`: CPU of every process of the app, dwm.exe CPU, GPU 3D engine,
working set and frame timestamps), before and after this rewrite:

| | Old engine | New engine |
|---|---|---|
| 1 character idle — CPU (% of one core) | 10.4 % | **3.9 %** |
| 4 characters walking — CPU | 22.3 % | **20.6 %** |
| Memory (working set, all processes) | 525–533 MB | **365–371 MB** |
| Frames painted while idle | 43/s | **14/s** (only when a sprite changes) |
| dwm.exe CPU / GPU | 0 % / ≤1 % | 0 % / ≤1 % |
| Our own JS per frame (p50 / p99 / worst) | — | **0.1 / 0.4 / 2.6 ms** |

*Frame pacing.* On this laptop even an empty Chromium window's animation callbacks arrive anywhere from
5 to 21 ms apart (median 12.4 ms), because Windows varies the panel's refresh with load; the old
engine's "60 fps cap" made this worse by skipping frames on top. The new loop paints whenever the
compositor asks, interpolates every position to that frame's real timestamp (so motion stays correct at
any cadence), and its own work never takes long enough to cause a hitch. Its intervals now match the
empty-window baseline.

*Why still Electron.* The measured costs are dominated by Chromium's per-frame overhead (~2.5 ms of CPU
per presented frame across its processes), which the new engine attacks by presenting far fewer frames.
A native rewrite (C#/WinUI or C++/Direct2D with per-pet layered windows) would cut memory and per-frame
cost further, but would mean rewriting the MUGEN player, the manager UI and the test harness; at ~4 %
of one core idle and 0 % compositor load, the gain didn't justify it now. The engine
(`src/engine/`) has no Electron dependencies, so it could move later.

*What wasn't measured:* mixed-DPI multi-monitor setups (the layer then stays on the primary display),
60 Hz panels, integrated-GPU laptops, and battery drain over hours.

## Install

Windows 10 or 11, [Node.js](https://nodejs.org) 20+, [Python](https://python.org) 3.10+.

The repository holds code only: **no sprites, sounds or stage art are included**. You build the asset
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

3. **Build the library** (decodes every SFF/SND/AIR into PNG, WAV and JSON and wires up the Stands; pure
   standard-library Python, takes a few minutes)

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

   Want an icon? Tray → *Settings* → **Put a shortcut on the desktop**.

### Packaging an installer

```powershell
cd stand-pet
npm run dist
```

This copies only the library files the app uses into `stand-pet/runtime-lib` (`tools/collect_runtime.py`)
and builds a per-user NSIS installer into `stand-pet/dist`. The installer contains the sprites and sounds,
so keep it to yourself.

## Development

```
stand-pet/
  src/main.js            Electron main: the layer window, tray, native menus, manager window, settings,
                         idle/power events, the lib:// asset protocol, the scripted test runner
  src/main/settings.js   settings file (versioned, sanitised, atomic writes, migrates old files)
  src/main/watcher.js    starts the window watcher (compiles winwatch.cs once; PowerShell fallback)
  src/main/packs.js      custom character packs
  src/native/            winwatch.cs (event-driven), windows.ps1 (polling fallback)
  src/pet.js             the layer: roster sync, input (hover, drag, throw), commands, wiring
  src/engine/
    core.js              world state, simulation clock, surfaces, timers, sound
    loop.js              frame pacing: paints when needed, sleeps when nothing moves
    actor.js             one character: animation, physics, Stand, its own canvas
    anims.js             which MUGEN animation each behaviour uses, with fallbacks
    brain.js             utility AI: activities, social visits, groups, follow modes
    social.js            personalities and relationships (from data/lore.json)
    combat.js            ambient spars: modes, cooldowns, limits
    abilities.js         Stand abilities that only affect the pets
    fx.js                small per-effect canvases, speech bubbles
    cinematic.js         the optional VS / cut-in bands
  src/manager.*          the character manager
  data/lore.json         who everyone is: part, affiliations, traits, lines, canon relationships
  data/abilities.json    which Stand gets which ability
  pets.json              the roster (generated by tools/build_pets.py; overrides/ wins)
```

**How behaviour is decided.** Every few seconds an idle character scores what it could do next from its
traits, energy, the time of day, whether you're around, who is nearby and how it feels about them, and
what it remembers (thrown recently? just chatted with them? lost to them?), then picks one at random,
weighted by those scores. Activities are small tasks (walk, sit, sleep, look, hop, visit and chat, glare,
avoid, gather, spar, use an ability) that can be interrupted at any time, e.g. by you picking them up.

**Relationships for every pair.** `data/lore.json` lists ~140 canon (and a few clearly marked
crossover) relationships. Everything else falls back through rules: the same person in another era →
*another self*; shared affiliation → that group's bond (family, friends, allies, a leader and followers);
opposed affiliations → enemies; heroes vs villains from different parts → mild enemies; otherwise
strangers. Bonds have *warmth* (seek each other out) and *heat* (might confront).

**Animations.** Characters use their own MUGEN animation data: stand 0, turn 5, crouch 10/11/12 (sitting),
walk 20, jump 40s, win 180s, intro 190s, taunt 195, get-hit 5000s, lying down 5110 (sleeping), get up
5120, dizzy 5300, and their Stand ranges. `src/engine/anims.js` resolves each behaviour per character
with fallbacks and skips one-shot animations so long they would look like a cutscene.

**Custom packs.** Put a folder in `%APPDATA%\stand-pet\packs\<pack>\` with a `pets.json` in the same
format as `stand-pet/pets.json` (paths relative to the pack folder) and, optionally, a `lore.json` with
`characters` and `relations` in the format of `data/lore.json`. They show up in the manager after a
restart, as `pack:<pack>/<id>`. Packs are only read as JSON, images and sounds.

### Tests

```powershell
npm test            # unit: settings, all 11,236 character pairs, animation fallbacks for every character, abilities, packs
npm run test:app    # the real app on your machine, about 5 minutes (see below)
npm run bench       # CPU / GPU / memory / frame pacing
```

`test/app/run.ps1` drives the real app with a throwaway settings file:

1. all 106 characters, 12 at a time: each one sits, sleeps, poses, taunts, walks, does its signature move,
   summons its Stand and uses its ability; checks that every one is drawn and stays in bounds
2. spars between four rival pairs, a grab breaking a spar, no spars at all in Peaceful
3. a 3-hour soak (accelerated simulation) with eight characters, checking for stuck states and growth
4. 60 rounds of spawning and removing random casts, checking memory and leftovers
5. settings and positions surviving a restart
6. force-killing the app and checking that nothing (window watcher included) keeps running

Last run (Windows 11, the machine above): **13/13 unit tests, app tests all passed**: 106/106 characters
loaded and drawn, 848 actions with 0 errors; four rival spars each ended on their own in 3–8 s; grabbing
a character ends its spar; autonomous spars per 30 simulated minutes with Jotaro and DIO left side by
side: Peaceful 0, Ambient 2, Active 4; 3-hour soak with no stuck character and a flat 13 MB heap; 60
spawn/remove rounds with no leftovers; settings and positions restored exactly; 0 processes left after
killing the app.

## Decisions

- **No start with Windows.** It runs only when you start it, by choice: no background processes when
  you're not using it.
- **No AI model.** Characters are driven by a small utility AI plus hand-written lines per character,
  which is enough for short speech bubbles and needs no download, GPU or network. A local language
  model would cost hundreds of MB to GBs and noticeable CPU/GPU for something a pet says in five words.
- **Cinematics are opt-in.** The manga VS band and cut-ins from the earlier version still exist behind
  *Settings → Cinematic moments*, drawn in a band around the characters, never full screen.
- **Effects that touched the real desktop are gone**: screen capture, desktop-wide filters, screen
  shake, and changing the wallpaper.

## Credits

Fan project for personal use. *JoJo's Bizarre Adventure* belongs to Hirohiko Araki / Shueisha / LUCKY LAND
COMMUNICATIONS. Sprites and sounds come from the community MUGEN packs (**Made in MUGEN** and
**amarimono's** characters) and each character's own authors, credited in the manager. None of those
assets are in this repository.

<div align="center"><sub>made by <a href="https://github.com/Gyrusk">Gyrusk</a></sub></div>
