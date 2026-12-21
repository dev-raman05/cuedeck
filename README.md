# CueDeck — Live Theatre Sound Desk

An offline, keyboard-driven desktop & browser app for running live theatre shows: trigger music with smooth fades, pause and resume seamlessly, keep individual fade-in/fade-out times per song, save and switch between multiple shows (e.g. **Theatre 1**, **Theatre 2**) with one click, layer SFX, duck music automatically, and toggle live audio effects (Muffle, Reverb, Echo).

---

## Download & Install (Offline Desktop App)

Download the latest release from GitHub **Releases**:

- **Windows (x64):**
  - `CueDeck-Setup-1.0.0.exe` — full installer (adds Desktop & Start Menu shortcuts).
  - `CueDeck-Portable-1.0.0.exe` — single standalone exe, no install needed.
- **macOS (Universal — Intel & Apple Silicon M1/M2/M3/M4):**
  - `CueDeck-1.0.0-mac-universal.dmg` (or `.zip`) — drag **CueDeck** into **Applications**.

### macOS First Launch Note
This app is ad-hoc signed and **not notarized** with an Apple Developer ID. On first launch:
1. Right-click **CueDeck** in Applications → click **Open** → confirm **Open** (or go to **System Settings → Privacy & Security → Open Anyway**).
2. If macOS says the app is *"damaged and can't be opened"*, run this once in Terminal:
   ```bash
   xattr -cr /Applications/CueDeck.app
   ```

> **Browser-only option:** You can still double-click `index.html` directly in **Chrome** or **Edge** with no installation.

---

## Multi-Show Library (Theatre 1, Theatre 2, …)

- **One-click open:** On the start screen, click any saved show directly under the main **Start** button.
- **Show Library (`Ctrl+O` / `Cmd+O`):** Click the show switcher button in the top-left bar to open the library. Click any show row to load it immediately (if sound is playing, CueDeck asks before stopping it).
- **Save As… (`Ctrl+Shift+S` / `Cmd+Shift+S`):** Duplicate the current show under a new name (great for rehearsal vs. performance runs or *Theatre 1* / *Theatre 2*).
- **Auto-Save:** Every cue, audio file, key mapping, fade time, and setting saves automatically inside the app's local storage. Watch the **Saved ✓** status indicator in the top bar.

## Backup & Move Between Computers (`.cuedeck` Files)

- **Export (`Ctrl+E` / `Cmd+E`):** From the **File** menu or Show Library, export any show to a single portable `.cuedeck` file containing all settings, cues, and embedded audio.
- **Import (`Ctrl+I` / `Cmd+I`):** Import a `.cuedeck` file on any Windows or Mac computer running CueDeck—no internet required.

---

## Per-Song Fade In & Fade Out

- **Global defaults:** The **Fade In (s)** and **Fade Out (s)** sliders/boxes in the top bar apply to all cues that don't have a custom value.
- **Individual per-song fades:** Every music card has its own **In** and **Out** boxes (in seconds), visible in both **Edit Mode** and **Show Mode**. Leave blank to follow the global setting (shown as placeholder text).
- **SFX fades:** Every SFX card also has **In** (blank = instant `0 s`) and **Out** (blank = global Fade Out), visible in both modes.
- **Smooth mid-fade reversals:** Pressing a key while a song is fading out smoothly reverses the ramp from its current volume—no clicks or jumps.
- **Auto-Crossfade:** When enabled, starting or resuming a music cue fades out and **pauses** any other playing music cue so you can resume it where it left off.

---

## Keyboard Reference

| Key | Action |
|---|---|
| **Cue key** (music) | Play / Fade-in from start, or Pause with fade-out. Pressing while paused resumes with fade-in. |
| **Cue key** (SFX) | **One-shot:** instant overlapping trigger. **Toggle:** start/stop with fade (pair with **Loop** for rain/crowd ambiences). |
| **FX key** | Smoothly toggles **Muffle**, **Reverb**, or **Echo** over **FX Fade (s)**. |
| **Space** | Toggle the last-used music cue (or the first music cue if none used yet). |
| **Shift + Cue key** | Stop and rewind that cue with its fade-out. |
| **Esc** | Fade out all music and SFX using the global **Fade Out** time. |
| **Esc × 2** (within 1 s) | Hard stop everything (0.05 s fade). |

### Desktop Menu Shortcuts (No Reload Keys!)
To protect live performances, `Ctrl+R` / `Cmd+R` / `F5` reload accelerators are intentionally disabled in the desktop app.
- `Ctrl/Cmd + O` — Open Show Library
- `Ctrl/Cmd + Shift + S` — Save As New Show
- `Ctrl/Cmd + E` — Export Current Show (`.cuedeck`)
- `Ctrl/Cmd + I` — Import Show (`.cuedeck`)

---

## SFX Modes, Ducking & Live Effects

- **One-shot:** Each keypress fires a fresh copy so hits overlap cleanly.
- **Toggle:** Press once to start, press again to fade out. Pair with **Loop** for continuous ambiences.
- **Duck:** Check **Duck** on an SFX card to automatically lower playing music to the **Duck** slider level while that SFX plays, then smoothly restore music afterward.
- **Live Effects:** **Muffle** (low-pass filter), **Reverb** (hall tail), and **Echo** (repeating delay) all transition smoothly over **FX Fade (s)**.
- **Show Mode:** Hides edit/delete/reorder/key-assign buttons during a live show (per-cue **In**/**Out** fade controls stay accessible).

---

## For Maintainers (Build & Release)

```powershell
# Install dependencies (Windows PowerShell: use npm.cmd / npx.cmd)
npm.cmd install

# Run the desktop app locally
npm.cmd start

# Run automated Electron smoke test
npm.cmd run smoke

# Build Windows installers locally (outputs to dist/)
npm.cmd run dist:win
```

### Publishing Windows + macOS (Universal) Releases on GitHub
1. Create a new empty repository on GitHub (e.g. `cuedeck`).
2. Push this repo and a version tag:
   ```powershell
   git remote add origin https://github.com/<your-username>/cuedeck.git
   git push -u origin main
   git tag v1.0.0
   git push origin v1.0.0
   ```
3. GitHub Actions (`.github/workflows/release.yml`) automatically builds:
   - Windows x64 (`CueDeck-Setup-1.0.0.exe` and `CueDeck-Portable-1.0.0.exe`)
   - macOS Universal (`CueDeck-1.0.0-mac-universal.dmg` and `.zip`)
   and publishes them to the GitHub Release page.

---

## License

MIT — see [LICENSE](LICENSE).
