<div align="center">

<img src="docs/shots/desktop.png" alt="JoJo characters hanging out on a real Windows 11 desktop: two chatting on top of Notepad, one crouched on the Calculator, Jotaro with Star Platinum out, Joseph napping on the taskbar" width="100%">

# Stand Pet

**106 JoJo characters, living on your desktop. Quietly. Mostly.**

They nap on your taskbar, chat on top of your windows, stare down their rivals,
and every now and then someone stops time. *Yare yare daze.*

</div>

---

## What they get up to

- 🚶 **Wander, sit, stretch, nap.** Windows are ledges: drag one and whoever's standing on it rides along.
- 💬 **They know each other.** All 79 characters, Parts 1–7, have their own voice and nearly 140 hand-written scenes:
  Joseph predicts your next line, Kira leaves for bed at eleven, Mista panics when exactly four of them
  are on screen, Ghiaccio loses it over idioms, Rohan refuses. Arch-rivals glare… and *occasionally*
  throw a few punches (or never, in Peaceful mode).
- 👀 **They notice what you're doing** (from the app's name only, never window titles): Rohan critiques
  your code, Gyro requests the cheese song. Go fullscreen on a video and a few of them sit in the
  corner to watch with you. Games hide them completely.
- ⏱️ **Stand abilities, pet-sized.** Time stop freezes the *other characters*, King Crimson skips a
  moment, Crazy Diamond fixes whoever got knocked over. Your actual desktop is never touched.
- 🖱️ **Pick them up, toss them around.** They remember it.
- 😴 **Walk away and they doze off.** Come back and someone looks up.

| | |
|---|---|
| <img src="docs/shots/timestop.png" alt="Time stop: everyone else frozen grey"> | <img src="docs/shots/menu.png" alt="Right-click menu of Jotaro"> |
| **ZA WARUDO**, but polite about it. | **Right-click anyone** for their own menu. |

<img src="docs/shots/manager.png" alt="Character manager with search, filters and Jotaro's personality" width="100%">

**The manager** (tray icon → *Manage Characters*): search the cast, check personalities, add up to 12
at once, or drop a whole crew in (Stardust Crusaders, Team Bucciarati, DIO's mansion…).

## Install

### 🎁 The easy way: installer

Grab **`Stand Pet Setup 2.1.0.exe`** from [Releases](../../releases), run it, done.
It's not code-signed, so Windows SmartScreen may ask: **More info → Run anyway**.

### 🛠️ From source + the asset pack

Needs Windows 10/11 and [Node.js](https://nodejs.org) 20+.

1. Clone the repo:
   ```powershell
   git clone https://github.com/Gyrusk/JJBA_DesktopPet.git
   cd JJBA_DesktopPet
   ```
2. Get **`StandPet-assets.zip`** (ask whoever shared this with you) and unzip it **into the repo folder**.
   You should end up with `JJBA_DesktopPet/assets/library/…`.
3. Run it:
   ```powershell
   cd stand-pet
   npm install
   npm start
   ```

### 🧪 From the original MUGEN packs

No zip? Build the assets yourself. You'll also need [Python](https://python.org) 3.10+.
Put *Made in MUGEN* in `Made In Mugen/Made In Mugen (publicar)/` and amarimono's characters in
`products-main/` next to `stand-pet/`, then:

```powershell
python -I tools/setup.py
```

Want your own installer? `cd stand-pet` and `npm run dist`; it lands in `stand-pet/dist/`.

## Controls

| | |
|---|---|
| **Click** | Say hi (or wake them up) |
| **Double-click** | Summon / dismiss their Stand |
| **Drag** | Carry them. Fling to throw. |
| **Right-click** | Actions, abilities, behaviour, size, volume, remove |
| **Tray icon** | Add characters, hide all, pause, Peaceful mode, mute, settings, exit |

Too lively? *Settings* has calm/lively, Peaceful mode, a bedtime, Do Not Disturb, and a frame cap.
Fullscreen games and videos hide them automatically.

## Light on your PC

No background processes, no start-with-Windows, no internet, nothing touching your other apps.
When nobody's moving, it barely runs at all: **~4% of one CPU core and ~365 MB** with a character
idling (the old version used 10% and 525 MB). Tests: `npm test` and `npm run test:app`.

## Credits

A personal fan project. ✨

- ***JoJo's Bizarre Adventure*** © Hirohiko Araki / Shueisha / LUCKY LAND COMMUNICATIONS.
- **Sprites and sounds**: the community MUGEN packs **Made in MUGEN** and **amarimono's** characters,
  plus each character's own authors (credited per character in the manager). They aren't stored in
  this repository.
- **Code**: [Gyrusk](https://github.com/Gyrusk).

<div align="center"><sub>ゴゴゴゴゴ</sub></div>
