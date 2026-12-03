# Stackfall

A free, ad-free falling-block puzzle game made to be played on a phone.
It runs in the browser, can be added to your home screen like a normal app,
and works offline.

## How to play

Clear rows by filling them completely. Every 10 rows the level goes up and
pieces fall faster. The game ends when the stack reaches the top.

| On a phone | On a computer | Does |
|---|---|---|
| Tap | ↑ or X | Rotate (Z rotates the other way) |
| Drag left / right | ← → | Move |
| Drag down slowly | ↓ | Move down faster |
| Flick down | Space | Drop instantly |
| Flick up, or tap HOLD | C or Shift | Save the piece for later |
| Pause button | P or Esc | Pause |

Pick a difficulty on the start screen. It only changes how fast the game
starts; it speeds up from there as usual.

| Difficulty | Starts at | Falling speed at start |
|---|---|---|
| Easy | Level 1 | 1 row per second |
| Medium | Level 4 | about 2× faster |
| Hard | Level 7 | about 5× faster |

The outline at the bottom shows where the piece will land. NEXT shows the
next three pieces.

### Scoring

| Rows at once | Points (× level) |
|---|---|
| 1 | 100 |
| 2 | 300 |
| 3 | 500 |
| 4 | 800 (1.5× if the previous clear was also 4 rows) |

Clearing rows with several pieces in a row adds a combo bonus. Dropping
pieces yourself earns 1 point per row (slow) or 2 points per row (flick).

## Put it on your phone

Open the game's web address on your phone, then:

- **Android (Chrome):** tap **Install app** on the start screen, or the ⋮ menu → **Add to Home screen**.
- **iPhone (Safari):** tap the Share button → **Add to Home Screen**.
  Vibration isn't available on iPhone, so that setting is hidden there.

Installed copies update themselves: the app checks for a new version each
time it opens and switches to it on the start screen.

## Files

| File | What it is |
|---|---|
| `index.html` | The page: top bar, board, menus |
| `style.css` | How it looks |
| `game.js` | The whole game: rules, drawing, touch controls |
| `manifest.webmanifest` | Name and icon for installing it as an app |
| `sw.js` | Saves the game on the phone so it works offline |
| `icons/` | App icons, drawn by `tools/make-icons.ps1` |

After changing the game, raise `VERSION` in `sw.js` (for example to
`stackfall-v2`) so installed copies pick up the update.
