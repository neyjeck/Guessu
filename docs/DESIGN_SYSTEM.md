---
tags:
  - design-system
  - frontend
  - guessu
---

# Design System — Kinetic Game UI (Guessu Edition)

← Back to [[INDEX]] | State: [[STATE]]

This document defines the visual language, dynamic per-section hue engine, opaque layered surface architecture, typography, tactile primitives, and strict anti-slop rules for **Guessu**.

---

## 1. Visual Philosophy

**Kinetic Game UI — Guessu Edition** draws inspiration from the tactile, high-density, game-first polish of **osu! web / osu!lazer** while establishing a **100% original Guessu identity**:

- **Opaque, Hue-Tinted Layered Dark Surfaces:** Every canvas, panel, card, and elevated control sits on an opaque, chroma-tinted dark neutral derived from the active section's `--hue`. Never flat `#000000` and never generic gray.
- **Physical, Tactile Feedback:** Primary controls and mode tabs feel like real arcade/game switches — crisp `3px` bottom lips that brighten subtly on hover and physically depress on press.
- **Instant Section Context via Dynamic Hue:** Switching between Text Clues, Character Images, Openings, Comments, Multiplayer, Inventory, Leaderboard, and Profile shifts the interface's `--hue` cleanly without layout shifts.
- **Guessu Signature Geometry:** Tilted kinetic emblem (`skewX(-10deg)` vermilion badge — never osu!'s pink circle) and a subtle 3–4% opacity inline SVG chevron/lattice micro-pattern across game header banners.

---

## 2. Dynamic Per-Section Hue Engine (`data-hue-mode`)

The root document (`<html>`) and `.app-root` carry a `data-hue-mode` attribute synchronized with the active route or game mode. Any nested showcase card may also declare `data-hue-mode="..."` to preview a mode's native accent locally.

| `data-hue-mode` | `--hue` | Identity Name | Used For |
| :--- | :---: | :--- | :--- |
| `home` / `text` | `354` | Signature Guessu Vermilion-Coral | Landing, Auth, Solo Text Clues |
| `images` | `204` | Cobalt Cyan | Character Image Dossier Mode |
| `openings` | `332` | Electric Crimson-Rose | Anime Opening Audio Mode |
| `comments` | `162` | Archive Mint-Teal | 5-Stage Shikimori Comment Mode |
| `multiplayer` | `34` | Tournament Amber-Gold | Party Lobbies & Live Matches |
| `inventory` | `152` | Imperial Jade | Packs, Collectible Cards & Inventory |
| `leaderboard` | `224` | Royal Indigo-Steel | Global & Friends Top-100 Ladder |
| `profile` / `friends` | `256` | Slate Violet | Player Profile, Settings & Friends |

---

## 3. Surface & Color Tokens

All core surfaces and accents derive directly from `var(--hue)` in `frontend/src/index.css`:

| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-base` | `hsl(var(--hue), 14%, 9%)` | Root viewport canvas |
| `--bg-inset` | `hsl(var(--hue), 16%, 8%)` | Dark inset pills, tracks, and form inputs |
| `--bg-nav` | `hsl(var(--hue), 16%, 11%)` | Sticky top bar surface |
| `--bg-nav-bottom` | `hsl(var(--hue), 16%, 10%)` | Mobile/tablet fixed bottom bar surface |
| `--bg-surface` | `hsl(var(--hue), 13%, 13%)` | Primary panels, modals, auth card, chat shell |
| `--bg-card` | `hsl(var(--hue), 12%, 17%)` | Interactive cards, mode tiles, item rows |
| `--bg-elevated` | `hsl(var(--hue), 12%, 22%)` | Raised controls, popovers, active chips |
| `--bg-hover` | `hsl(var(--hue), 12%, 26%)` | Hover state for elevated controls |
| `--border-subtle` | `hsl(var(--hue), 12%, 25%)` | Standard structural `1px` border |
| `--border-strong` | `hsl(var(--hue), 14%, 34%)` | Hover, focused, and active structural border |
| `--accent` | `hsl(var(--hue), 82%, 60%)` | Primary active accent, indicator bars, CTAs |
| `--accent-deep` | `hsl(var(--hue), 72%, 42%)` | `3px` tactile button lip, pressed depth, hover fill |
| `--accent-soft` | `hsla(var(--hue), 82%, 60%, 0.14)` | Low-contrast tinted highlight |
| `--accent-text` | `hsl(var(--hue), 88%, 76%)` | High-contrast accent text on dark surfaces |
| `--text-primary` | `#F4F3F6` | Primary headlines and copy |
| `--text-secondary` | `#B2B0BA` | Secondary labels and descriptions |
| `--text-muted` | `#7A7885` | Captions, metadata, inactive controls |
| `--state-correct` | `#39B97A` | Win states, verified checks, positive MMR |
| `--state-warning` | `#E8A838` | Streaks, medium hints, caution notices |
| `--state-danger` | `#E55353` | Wrong guesses, destructive actions, errors |

### Backwards-Compatible Aliases & Theme Preferences

Legacy aliases (`--border-color` → `--border-subtle`, `--accent-primary` → `--accent`, `--accent-hover` → `--accent-deep`, `--accent-border` → `--accent`) remain wired to `--hue` so every existing component inherits the dynamic hue engine automatically. User theme preferences (`midnight`, `obsidian`, `sakura-dusk`, `warm-parchment`) stay API-compatible, with `warm-parchment` preserving a crisp light-mode override.

---

## 4. Typography (`uk` · `en` · `ru`)

Loaded via Google Fonts in `frontend/index.html` with full Latin and Cyrillic coverage (including Ukrainian `і, ї, є, ґ`):

- **Display / UI Controls / Headers (`--font-display`):** `'Rubik', sans-serif` (weights `500`, `600`, `700`, `800`). Energetic, slightly geometric game presence with crisp Cyrillic legibility.
- **Body / Clues / Comments (`--font-body`):** `'Manrope', sans-serif` (weights `400`, `500`, `600`, `700`). Clean reading clarity across long clues and user comments.
- **Telemetry / Numbers (`--font-mono`):** `'JetBrains Mono', monospace` with `font-variant-numeric: tabular-nums`. Used strictly for scores, ranks (`#14`), timers, multipliers (`×3`), MMR deltas, and room codes.

---

## 5. Signature Guessu Tactile Primitives

Reusable utility classes defined in `frontend/src/index.css`:

1. **`.btn-tactile`** (`.btn-tactile-primary`, `.btn-tactile-secondary`, `.btn-tactile-ghost`):
   - Crisp opaque surface, `border-radius: 8px`, darkened `3px` bottom lip (`border-bottom: 3px solid ...`).
   - Brightens subtly on `:hover` and physically depresses on `:active` (`transform: translateY(1px)` with `1px` bottom border and zero layout shift).
2. **`.game-header-banner`**:
   - Full-width hue-tinted header strip featuring Guessu's **inline SVG geometric chevron/lattice micro-pattern** at `3–4%` opacity (never circles), crisp icon + title on the left, live `.stat-pill` badges on the right, and optional bottom-docked sub-tabs with a `3px` rounded `--accent` underline.
3. **`.stat-pill`**:
   - Compact dark inset badge (`background: hsl(var(--hue), 16%, 8%)`, `border: 1px solid var(--border-subtle)`, `border-radius: 6px`) with a `3px` colored left accent notch or icon and tabular monospace readout.

---

## 6. Mobile, Performance & Strict Anti-AI-Slop Rules

### Mobile & Accessibility Foundations
- `viewport-fit=cover` with accessible zoom preserved (no `user-scalable=no`).
- `100dvh` full-height layouts and `env(safe-area-inset-bottom)` padding on bottom bars and sticky composers.
- Mobile form inputs render at `16px` (`< 640px`) and `14px` (`>= 640px`) to prevent iOS Safari focus zoom.
- Interactive touch targets maintain `min-height: 42px` on touch viewports with zero horizontal overflow (`overflow-x: clip`).

### Performance Rule
- Animations MUST use GPU-composited properties (`transform`, `opacity`) exclusively. Never animate `box-shadow`, `filter`, `width`, `height`, or layout geometry. Respect `prefers-reduced-motion: reduce`.

### Strict Anti-AI-Slop Rules (Enforced Everywhere)
1. **Zero purple-to-cyan SaaS gradients:** Never apply multi-stop decorative gradients to cards, buttons, or headings.
2. **Zero frosted glass spam:** Never use `backdrop-filter: blur(...)` on cards, navbars, or panels. Use opaque hue-tinted layers.
3. **Zero blurry neon glows:** Never add glowing colored `box-shadow` halos. Hierarchy comes from surface stepping, crisp `1px` borders, and tactile bottom lips.
4. **Zero floating sparkles or UI emojis:** Use `lucide-react` (`strokeWidth={1.75}`–`2`) and crisp geometric SVG motifs only.
5. **Original Guessu identity:** Never copy osu!'s pink circle logo or proprietary Torus font.
6. **Strictly ONE Language Switcher:** Exactly **one** compact `UA · EN · RU` segmented switcher exists in the entire app (pinned in the persistent top navbar). Never duplicate language selectors inside pages, modals, or settings toolbars.
