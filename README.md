# CueDeck — Live Theatre Sound Desk

An offline, keyboard-driven desktop & browser app for running live theatre plays: sequential **GO mode** with a script **teleprompter**, **Equal-Power / S-Curve / Linear** fade curves, **per-cue transitions** (`Crossfade` / `Hard Cut` / `Layer`), **visual waveforms & trim/auto-fade**, **stereo & animated auto-pan**, a built-in **10-second Soundcheck Toolkit**, multi-show library (*Theatre 1*, *Theatre 2*, …), `.cuedeck` export/import, SFX ducking, and live FX (Muffle, Reverb, Echo).

---

## What's New in 1.1.0

- **Sequential GO Mode & Teleprompter (`Enter`, `↑`/`↓`):** Switch between **Deck** (`Ctrl/Cmd+1`) and **GO** (`Ctrl/Cmd+2`). Display **NOW PLAYING** (countdown + OUT line) and **STANDBY (NEXT)** (large `GO on:` script quote + notes). Press `Enter` to fire the armed cue and automatically arm the next one.
- **Equal-Power / S-Curve / Linear Fade Curves:** Smooth, natural-sounding audio curves globally in the top bar or overridden per cue inside **⚙ Settings**.
- **Per-Cue Transitions:** Choose `Crossfade others`, `Hard cut all others` (instant `0.02s` silence for dramatic stops), or `Layer (keep others)` independently per cue.
- **Start/End Trim Points, Auto-Fade & Visual Waveform:** Every card shows an interactive waveform with fade triangles. In Edit Mode, drag the **green start** and **red end** markers (or use `⇤ Playhead` / `⇥ Playhead`), and choose **Fade out** or **Hard cut** at the end.
- **Stereo Pan & Animated Auto-Pan:** Position any cue Left ↔ Center ↔ Right (e.g., offstage knock from stage left), or enable **Auto-pan sweep** to glide a sound across the stage over time (e.g., a car driving away).
- **Built-in Soundcheck Toolkit (`Ctrl/Cmd+K`):** One-click **Pink Noise** or **1 kHz Tone** routed to **LEFT**, **BOTH**, **RIGHT**, or **⇄ Alternate** (1 s flip) bypassing Master & FX to verify PA wiring in 10 seconds.

---

## Download & Install (Offline Desktop App)

Download the latest release from GitHub **Releases**:

- **Windows (x64):**
  - `CueDeck-Setup-1.1.0.exe` — full installer (Desktop & Start Menu shortcuts).
  - `CueDeck-Portable-1.1.0.exe` — standalone portable exe, no install needed.
- **macOS (Universal — Intel & Apple Silicon M1 / M2 / M3 / M4 / M5):**
  - `CueDeck-1.1.0-mac-universal.dmg` (or `.zip`) — drag **CueDeck** into **Applications**.

### macOS First Launch Note
This app is ad-hoc signed and **not notarized** with an Apple Developer ID. On first launch:
1. Right-click **CueDeck** in Applications → click **Open** → confirm **Open** (or go to **System Settings → Privacy & Security → Open Anyway**).
2. If macOS says the app is *"damaged and can't be opened"*, run once in Terminal:
   ```bash
   xattr -cr /Applications/CueDeck.app
   ```

> **Browser-only option:** You can also double-click `index.html` directly in **Chrome** or **Edge** with no installation.

---

## GO Mode & Teleprompter

1. Switch to **GO** view (top bar or `Ctrl/Cmd+2`).
2. Add **Scene/Page**, **GO on (Trigger IN line)**, **Fade/Cut OUT line**, **Operator Notes**, and a **Color Tag** inside any cue's **⚙ Settings** drawer (Deck View).
3. Press **`Enter`** (or click the giant green **GO** button) to fire the highlighted yellow **STANDBY** cue and advance to the next one.
4. Use **`↑` / `↓`** (or click any row) to adjust Standby manually if an actor skips a line.
5. In **Deck View**, a slim **STANDBY** bar stays pinned above the deck so you can still fire `Enter` without leaving the deck.

---

## Fade Curves, Transitions & Trim

- **Fade Curve:** Choose **Equal-power** (default — prevents volume dips during crossfades), **S-curve** (gentle ease-in/out), or **Linear** globally in the top bar or per cue.
- **Per-Cue Transition (`⚙ Settings → Playback`):**
  - *Follow global* — uses the **Auto-Crossfade** checkbox for music, or *Layer* for SFX.
  - *Crossfade others* — fades out and pauses other music.
  - *Hard cut all others* — snaps all other music and SFX to silence (`0.02s`) immediately before starting this cue.
  - *Layer* — keeps other music and SFX playing underneath.
- **Trim & Auto-End (`⚙ Settings → Trim & Auto-End`):** Drag the green/red markers directly on the waveform in Edit Mode, type exact seconds, or click **`⇤ Playhead`** / **`⇥ Playhead`** on music cues. Choose **Fade out** (starts fading early so silence lands right at the end marker) or **Hard cut** (stops sharply at the marker).

---

## Stereo Pan & Auto-Pan

Open **⚙ Settings → Stage Position** on any cue:
- Slide **Pan** from **L 100** to **R 100**, or tap **L / C / R**.
- Check **Auto-pan sweep** to animate the cue smoothly from its starting **Pan** to **Sweep to** over **Over (s)** seconds (e.g. a car driving from stage left to offstage right).

---

## Soundcheck Toolkit

Click **🔊 Soundcheck** (or press **`Ctrl/Cmd+K`**):
- Choose **Pink Noise** or **1 kHz Tone**.
- Click **◀ LEFT**, **BOTH**, **RIGHT ▶**, or **⇄ Alternate** (flips L/R every second).
- Walk the auditorium to confirm LEFT comes out of the stage-left speaker. The signal bypasses **Master** and **FX** so your show mix is never touched. Closing the modal or pressing **`Esc`** stops the signal automatically.

---

## Multi-Show Library & `.cuedeck` Backups

- **One-click open:** Click any saved show directly on the start screen or open the **Show Library** (`Ctrl/Cmd+O` / `📁 Name ▾`).
- **Save As… (`Ctrl/Cmd+Shift+S`):** Duplicate the current show under a new name.
- **Auto-Save:** Every edit saves locally to IndexedDB (watch **Saved ✓** in the top bar).
- **Export / Import (`.cuedeck` v2):** Share a single portable file embedding all audio, trim points, fades, curves, transitions, pan sweeps, script lines, and notes (`Ctrl/Cmd+E` / `Ctrl/Cmd+I`). Older v1 `.cuedeck` files import seamlessly too.

---

## Keyboard Reference

| Key | Action |
|---|---|
| **`Enter` / `Num ↵`** | **GO** — fire the Standby cue and advance to the next one |
| **`↓` / `↑`** | Move Standby to next / previous cue in the GO sequence |
| **`Space`** | Toggle the last-used music cue (or first music cue) |
| **Cue key** (music) | Play / fade in, pause / fade out, or resume |
| **Cue key** (SFX) | **One-shot:** instant overlapping hit. **Toggle:** start / stop with fade |
| **FX key** | Smoothly toggle **Muffle**, **Reverb**, or **Echo** over **FX Fade (s)** |
| **`Shift + Cue key`** | Stop and rewind that cue to its **Start** trim point |
| **`Esc`** | Fade out everything (also stops Soundcheck test signal) |
| **`Esc × 2`** (within 1 s) | Hard stop everything (`0.05s` fade) |

> **Reserved keys:** `Space`, `Esc`, `Enter`, `NumpadEnter`, `↑`, and `↓` are reserved and cannot be assigned to individual cues.

### Desktop Menu Shortcuts (No Reload Keys!)
Reload shortcuts (`Ctrl+R` / `Cmd+R` / `F5`) are intentionally disabled in the desktop app to protect live shows.
- `Ctrl/Cmd + 1` — Deck View
- `Ctrl/Cmd + 2` — GO View (Teleprompter)
- `Ctrl/Cmd + K` — Soundcheck Toolkit
- `Ctrl/Cmd + O` — Open Show Library
- `Ctrl/Cmd + Shift + S` — Save As New Show
- `Ctrl/Cmd + E` — Export Current Show (`.cuedeck`)
- `Ctrl/Cmd + I` — Import Show (`.cuedeck`)

---

## For Maintainers (Build & GitHub Release)

```powershell
# Windows PowerShell: use npm.cmd / npx.cmd
npm.cmd install
npm.cmd start
npm.cmd run smoke
npm.cmd run dist:win
```

### Publishing Windows + macOS Universal (Intel + M1–M5) Releases on GitHub
1. Create a new empty repository on GitHub (e.g. `cuedeck`).
2. Push this folder and a version tag:
   ```powershell
   git remote add origin https://github.com/<your-username>/cuedeck.git
   git push -u origin main
   git tag v1.1.0
   git push origin v1.1.0
   ```
3. GitHub Actions (`.github/workflows/release.yml`) automatically builds:
   - `CueDeck-Setup-1.1.0.exe` and `CueDeck-Portable-1.1.0.exe` (Windows x64)
   - `CueDeck-1.1.0-mac-universal.dmg` and `.zip` (macOS Intel + Apple Silicon M1–M5)
   and attaches them to the GitHub Release.

---

## License

MIT — see [LICENSE](LICENSE).
