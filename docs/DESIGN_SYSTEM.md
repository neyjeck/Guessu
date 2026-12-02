---
tags:
  - design-system
  - frontend
  - anime-guesser
---

# Design System — Tokyo Editorial / Archival Dossier

← Back to [[INDEX]] | State: [[STATE]]

This document defines the visual language, color tokens, typography scale, layout geometry, and strict anti-slop rules for **ATERU (`当てろ`)**, the Anime Guesser web application.

## 1. Visual Philosophy

**Tokyo Editorial / Archival Dossier** pairs the restraint of Japanese editorial print design (hairline structural grids, numbered section indices, contact-sheet photography framing, tabular numerals) with warm sumi-ink dark surfaces and a single **Hanko Vermilion** accent.

Every screen should read like a sharp, tactile archival dossier: quiet surfaces, deliberate hierarchy, generous negative space, and one unmistakable primary call to action per view.

## 2. Color Palette & CSS Custom Properties

All colors are declared as CSS custom properties in `frontend/src/index.css` and consumed across every component.

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg-base` | `#0E0E0D` | Warm sumi-ink canvas background |
| `--bg-surface` | `#161614` | Primary cards, panels, and modal surfaces |
| `--bg-elevated` | `#1E1E1B` | Elevated elements, inputs, active segments, and tooltips |
| `--bg-hover` | `#252521` | Subtle hover surface |
| `--border-color` | `#2A2A26` | Crisp `1px` structural hairline borders and dividers |
| `--border-strong` | `#3D3D37` | Hover, interactive, and focused structural borders |
| `--text-primary` | `#F2EFE9` | Warm archival paper primary copy and headings |
| `--text-secondary` | `#9B978E` | Secondary body copy, labels, and captions |
| `--text-muted` | `#66635C` | Metadata, indices, katakana tags, and inactive states |
| `--accent-primary` | `#E03E2D` | **Hanko Vermilion** — primary CTA, active indicators, unread dots |
| `--accent-hover` | `#C93222` | Primary CTA hover state |
| `--accent-border` | `#E03E2D` | Focus rings and signature accent borders |
| `--accent-soft` | `rgba(224, 62, 45, 0.14)` | Low-contrast vermilion tint for selected states |
| `--accent-text` | `#F4A59C` | High-contrast vermilion-tinted text on dark surfaces |
| `--state-correct` | `#3FA36C` | Confirmed match, win states, and verified checks |
| `--state-warning` | `#D99B26` | Streaks, medium tiers, and caution banners |
| `--state-danger` | `#D64545` | Wrong guesses, surrender actions, and destructive errors |

### Theme Compatibility

The application preserves user theme preference IDs (`midnight`, `obsidian`, `sakura-dusk`, `warm-parchment`) for API compatibility, remapped cleanly to archival palettes:

- **`midnight` (Default — Sumi Ink):** `#0E0E0D` canvas / `#161614` surface / `#E03E2D` Hanko Vermilion.
- **`obsidian` (Charcoal Print):** `#111110` canvas / `#191917` surface / `#E03E2D` Hanko Vermilion.
- **`sakura-dusk` (Urushi Lacquer):** `#141110` canvas / `#1C1816` surface / `#E03E2D` Hanko Vermilion.
- **`warm-parchment` (Archival Washi):** `#ECE7DC` warm paper canvas / `#E2DCD0` surface / `#C93222` Hanko Vermilion / `#1A1917` sumi ink text.

## 3. Typography

Fonts are loaded via Google Fonts in `frontend/index.html` with full `latin` and `cyrillic` glyph coverage (`uk`, `en`, `ru`):

- **Display / Headings (`--font-display`):** `'Unbounded'`, weights `500`, `600`, `700`. Used for hero headlines, section titles, brand wordmark, and modal headers. Tight tracking (`-0.02em` to `-0.03em`).
- **Body / UI / Chat (`--font-body`):** `'Onest'`, weights `400`, `500`, `600`. Used for clues, forms, navigation labels, and descriptive prose.
- **Monospace (`--font-mono`):** `'JetBrains Mono'`, weights `400`, `500`, `600` with `font-variant-numeric: tabular-nums`. Used for timers, leaderboard ranks, MMR scores, lobby codes, step counters (`01 / 06`), and archival section tags (`ARCHIVE //`, `FILE //`, `01 //`).

## 4. Geometry, Layout & Iconography

- **Sharp Intentional Radii:**
  - `--radius-sm: 4px` (buttons, inputs, tags, badges, segmented controls)
  - `--radius-md: 6px` (cards, modals, preview widgets, dropdowns)
  - Avoid bubbly `rounded-3xl` cards or pill buttons (`border-radius: 999px`) on structural UI elements. Circular geometry is reserved strictly for small status dots and optional circular avatars.
- **Editorial Dividers:**
  - Prefer crisp `1px solid var(--border-color)` horizontal and vertical hairlines over floating shadow-heavy cards.
  - Feature strips and tabular metadata use exposed `1px` grid hairlines.
- **Iconography:**
  - Use `lucide-react` exclusively with `strokeWidth={1.75}`.
  - Never use Unicode emojis as UI icons.

## 5. Strict Anti-AI-Slop Rules

All UI work across the repository MUST enforce these constraints:

1. **Zero decorative gradients:** No purple, pink, or blue `linear-gradient` / `radial-gradient` backgrounds or text gradients.
2. **Zero neon glow shadows:** No colored drop-shadows or glowing halos. Elevation comes from `1px` border contrast and surface stepping (`#0E0E0D` -> `#161614` -> `#1E1E1B`).
3. **Zero ambient background blobs:** No floating blurred orbs, mesh backgrounds, or noisy animated particle layers.
4. **Zero unnecessary glassmorphism:** No `backdrop-filter: blur(...)` on panels or modal overlays. Use clean opaque/translucent sumi overlays (`rgba(14, 14, 13, 0.84)`).
5. **Single Language Switcher Rule:** Exactly **one** `UA · EN · RU` language switcher exists in the entire application — pinned on the right side of the persistent top navigation bar. Never duplicate language controls inside pages, modals, or game toolbars.
6. **Single Primary CTA per View:** Use `#E03E2D` Hanko Vermilion sparingly so the primary action is immediately unmistakable.
