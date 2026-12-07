---
tags:
  - state
  - tracker
  - guessu
---

# Project State Tracker

← Back to [[INDEX]] | Next steps: [[BACKLOG]] | API: [[API_CONTRACT]] | Rules: [[GIT_WORKFLOW]]

> **Note:** Keep this file strictly under 100 lines. Read at the start of every session and update upon task completion.

## Current Context
- **Active Branch:** `staging` (merged `fix/opening-polish-and-streaming` on top of `feat/opening-guessing-mode` milestone)
- **Latest Release Branch:** `main` (initial scaffolding synced)
- **CI Pipeline:** `.github/workflows/ci.yml` configured for `main`, `dev`, and `feat/**`
- **Database Status:** Prisma migrations through `add_anime_openings` applied (`AnimeOpening` model with 664 active openings across 152 popular franchises, `GameMode.OPENING`, `User.rating` DESC index, `Friendship`, `AnimeImagePack` v2, 30,549-row catalog / 21,444 roots / 9,105 sequels, `pg_trgm` & GIN indexes).

## Completed Milestones
- [x] Repository architecture, Docker Compose (PostgreSQL 16 `pg_trgm` + Redis 7), and NestJS modular monolith scaffolded.
- [x] Production Auth (`feat/auth`, `feat/auth-tests`), Google OAuth 2.0 (`feat/google-oauth`), and SMTP Email OTP Verification & Password Reset (`feat/otp-password-reset`).
- [x] 3-Source Anime Data Pipeline, On-the-Fly AI Clue Generator, Multilingual Autocomplete & i18n (`feat/anime-data-and-ai`).
- [x] Core Solo Game Loop & Minimalist Frontend Test Bench (`feat/solo-game-mvp`).
- [x] Full Catalog Importer, Lazy Enrichment, Search Fixes & Strict AI Clue Rules (`feat/full-catalog-and-gameplay-fixes`).
- [x] Popularity-Based Streak Difficulty Progression & Top-2,000 Metadata Backfill (`feat/popularity-progression`, `fix/popular-anime-pool`, `fix/db-gaps-and-clean-clues`).
- [x] AI Clue Quality, Sanitization, Translation & Token Optimization (`fix/ai-clue-quality`, `fix/ai-env-and-translation`, `fix/db-gaps-and-clean-clues`, `fix/ai-token-budget-and-models`, `fix/ai-json-resilience`).
- [x] Franchise Root-Only Selection & Forgiving Sequel Guessing (`feat/franchise-root-only`).
- [x] Player Profile, Favorites Showcases, Avatar Upload & Settings (`feat/profile-and-settings`):
  - Extended `User` schema (`bio`, `favoriteAnime`, `favoriteCharacters`, `theme`, `isPublicProfile`, `showStats`, `showFavorites`, `gamesPlayed`, `gamesWon`) via `add_user_profile_and_settings` migration.
  - Added `GET /api/users/me`, `PATCH /api/users/me`, `POST /api/users/me/avatar` (Multer upload served at `/uploads/avatars/...`), and `GET /api/anime/characters/search` (AniList GraphQL proxy with in-memory + Redis caching).
  - Updated `GameService` / `UsersService.recordGameOutcome` to track `gamesPlayed` and `gamesWon` on round completion.
  - Built `ProfilePage.tsx` (avatar upload/URL, nickname, bio, 5-stat grid, 5-slot Favorite Anime & Favorite Character showcases with search modals) and `SettingsPage.tsx` (language switcher, 4 low-glare themes including `warm-parchment` `#E6E1D6`, and privacy controls) localized in `uk`, `en`, and `ru`.
- [x] Endless 4-Step Image Guessing Mode & Anti-Spoiler Media Proxy (`feat/image-guessing-mode`):
  - Added `AnimeImagePack` model (`add_anime_image_packs` migration) plus 24h Redis negative caching (`img_pack_skip:<animeId>:<category>`).
  - Built `ImageSourceService`, `ImageGameService`, `ImageGameController` (`POST /api/image-game/start|next|guess|surrender`, `GET /api/image-game/media/:roundToken/:step`), and `ImageGameTest.tsx`.
- [x] Gemini 3.8 Fix, Tiered Image Pools, Franchise-Only Search & In-Game Language Switcher (`feat/image-pools-franchise-search-lang`):
  - Centralized `resolveGeminiModel()` (`gemini-3.8-flash`, auto-upgrading legacy `gemini-2.5-flash`) across `AiClueService` and `ImageSourceService`.
  - Upgraded `AnimeImagePack` to `version: 2` tiered pools (`HARD`/`MEDIUM_HARD`/`MEDIUM`/`EASY`) with pure random per-round sampling and lazy rebuild of legacy 4-item arrays.
  - Added `scripts/mark_all_sequels.py` (`npm run catalog:mark-sequels`, also run in `sync_popularity.py` & `import_full_catalog.py`), enforced strict `isSequel: false` + deduplication + Season 1 suffix stripping in `AnimeService.searchMultilingual`.
  - Added `POST /api/game/language` for live mid-round clue language refresh without resetting round/streak, plus `GameLanguageSwitcher` (`UA | EN | RU`) on both Text Clues and Image Mode views with full Image Mode i18n.
- [x] Quota-Proof Image Mode Fallback & Autocomplete Selection Fix (`fix/image-quota-fallback-and-autocomplete`):
  - Added `prop=pageimages|info` wiki article byte length fetching and a 3-stage `locations`/`powers` classifier in `ImageSourceService`: Gemini (`gemini-3.8-flash`) with 90s in-memory quota cooldown -> Groq (`llama-3.3-70b-versatile`) JSON fallback -> deterministic length-sorted fallback, plus transient-error protection for 24h Redis `img_pack_skip` negative caching.
  - Fixed `AnimeAutocompleteInput` dropdown re-opening on item selection using `skipNextSearchRef`, debounce/abort cancellation, `selectedAnime` tracking, and `onClear` sync across Text Clues, Image Mode, and Profile modals.
- [x] Fandom 403 Proxy Resilience & Groq Model Alignment (`fix/fandom-403-and-groq-models`):
  - Added `upstream-image.util.ts` (`fetchUpstreamImage`) with URL normalization, no-Referer -> Fandom Referer -> stripped `/revision/latest` -> server-side `wsrv.nl` WebP proxy strategies, strict `image/*` validation, and automatic `AnimeImagePack` invalidation on playback failure.
  - Added `piprop=original|thumbnail` fetching, `.gif` filtering, and 5-way concurrent candidate URL pre-validation in `ImageSourceService` before caching pools.
  - Centralized `resolveGroqModels()` in `groq-model.util.ts` (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b` + `GROQ_MODELS`/`GROQ_MODEL` overrides, stripping deprecated `llama-3.3-70b-versatile`) across `AiClueService` and `ImageSourceService`.
- [x] Image Mode Simplification (`refactor/remove-locations-and-powers`):
  - Restricted Image Guessing Mode strictly to AniList character categories (`characters`, `female`, `male`) across DTOs, `ImageSourceService`, `ImageGameService`, `ImageGameTest.tsx`, `uk`/`en`/`ru` i18n dictionaries, and `API_CONTRACT.md`.
  - Removed all Fandom MediaWiki scraping, Gemini/Groq image candidate bucketing, `powers` tag pre-filtering, and `upstream-image.util.ts` (`wsrv.nl` workarounds), and purged leftover `locations`/`powers` rows from `AnimeImagePack`.
- [x] Online Multiplayer Lobbies & Friends System (`feat/online-multiplayer-and-friends`):
  - Added `Friendship` model (`add_friendships` migration), global `PresenceModule`, `FriendsModule` (`/api/friends/*`), and `GET /api/users/:id/profile` (privacy-aware + localized favorite anime titles).
  - Built Redis-backed `MultiplayerModule` (`/multiplayer` Socket.IO gateway + `GET /api/multiplayer/media/:code/:roundToken/:step` anti-spoiler proxy) with first-to-guess-wins party rounds, automatic `10s` (image) / `15s` (text) step timers, 2-player `lobby:vote-next-step`, 30s reconnect grace period, and live friend invites.
  - Built `MultiplayerContext`, `PlayTogetherModal`, `MultiplayerLobby`, `MultiplayerGame`, `FriendsMenu`, and `UserProfileModal` with direct `?lobby=CODE` invite links, real-time invite toasts, and 100% `uk`/`en`/`ru` i18n.
- [x] Strict Whole-Franchise-Only Catalog Consolidation (`fix/strict-franchise-only-catalog`):
  - Rebuilt `scripts/mark_all_sequels.py` with a 3-layer consolidation pass (Layer A AniList relations graph + `MAX(popularity)` root rollup, Layer B comprehensive sequel/arc/OVA/movie/special/PV regex pass, Layer C prefix & delimiter Union-Find grouping + stale sequel `AnimeImagePack` purge), marking 9,105 sequels across 30,549 rows.
  - Hardened `AnimeService.searchMultilingual` with smart sequel-to-root resolution (`"Shippuden"` -> `Naruto`, `"Mugen Train"` -> `Demon Slayer`), expanded runtime sequel guards, `, season 1` / `(1 сезон)` / `(TV)` cleanup, prefix deduplication, and shared `matchesAnimeFranchise` / root-only target enforcement across Solo Text, Image Mode, and Online Multiplayer.

- [x] Rating System & Top 100 Leaderboard (`feat/rating-and-top100-leaderboard`):
  - Added `User_rating_idx` descending index (`add_user_rating` migration) and `RatingService` with atomic PostgreSQL updates (clamped `>= 0`), Redis `leaderboard:global:top100` (30s TTL) invalidation, and step/placement formulas across Solo Text (`+25..+6 / -10`), Solo Image (`+25..+7 / -10`), and 2+ player Multiplayer (`+35..+55 / +15 / +5 / -10 / 0`).
  - Built `GET /api/leaderboard?scope=global|friends` (strict Top 100, explicit safe `select`, live Socket.IO `isOnline`, `Bronze`–`Master` tiers, and `currentUser` exact global rank + `pointsToTop100`) and exposed `rating`/`rank`/`tier` in `GET /api/users/me` and `GET /api/users/:id/profile`.
  - Built `LeaderboardPage.tsx` (Top 3 Podium, scrollable `#4`–`#100` list with clickable profiles, Global/Friends tabs, sticky "My Rank" bar), animated rating delta badges across all 3 game modes, rank/tier badges in Profile & `UserProfileModal`, and 100% `uk`/`en`/`ru` localization.
- [x] Phase 1 UI Redesign — Tokyo Editorial / Archival Dossier (`feat/redesign-phase1-foundation-landing`):
  - Documented design tokens & anti-slop rules in `docs/DESIGN_SYSTEM.md`; loaded `Unbounded`, `Onest`, and `JetBrains Mono` (`cyrillic` + `latin`) in `frontend/index.html`; updated global CSS custom properties (`#0E0E0D` sumi ink, `#161614` surface, `#2A2A26` hairlines, `#F2EFE9` paper, `#E03E2D` Hanko Vermilion) and removed all gradients, purple accents, and backdrop blur.
  - Built unified editorial top navigation bar (`Guessu` wordmark) with strictly **one** `UA · EN · RU` language switcher in the entire app (removed all duplicate switchers from Text Mode, Image Mode, Play Together, Lobby, Multiplayer Game, Friends, Leaderboard, UserProfileModal, and Settings).
  - Created `LandingPage.tsx` (asymmetric hero with overlapping archival Clue Dossier + 4-frame Contact Sheet widget, 4-column hairline feature index, minimal footer) and redesigned `AuthView`/`AuthModal` with "Back to Home", `?lobby=CODE` preservation, and 100% `uk`/`en`/`ru` localization.

- [x] Phase 2 UI Redesign — Archivist Chat & 35mm Contact Sheet Dossier (`feat/redesign-phase2-game-modes`):
  - Upgraded `AnimeAutocompleteInput` with `dropdownDirection="up"` and `onSubmitSelection` support for upward-opening chat/dock menus without layout clipping.
  - Redesigned `SoloGameTest.tsx` into a centered full-viewport "Archivist Chat" stream with fixed status header (`ARCHIVIST // AI CLUES`, step counter, streak, New Round), left clue bubbles, 3-dot typing indicator, right outgoing guess bubbles with cover thumbnails and inline wrong/correct feedback, inline round-end Archival Verdict card, and fixed bottom composer.
  - Redesigned `ImageGameTest.tsx` into a single-screen "35mm Contact Sheet / Character Dossier" with segmented category tabs, Focal Inspection Stage (archival frame tag + prev/next frame navigation), 4-frame contact sheet with architectural diagonal hatch & click-to-reveal shortcut + round-end character captions, attempt chips, and inline Verdict Banner — 100% localized in `uk`/`en`/`ru`.

- [x] Phase 3 UI Redesign — Multiplayer Party Chat, Lobby Ticket, Top 100 Leaderboard, Friends & Player Dossier (`feat/redesign-phase3-social-multiplayer`):
  - Added `lobby:player-attempted` room broadcast (`{ userId, nickname, guessedTitle, timestamp }`) in `MultiplayerService` on incorrect guesses without leaking the target answer; wired chronological `partyFeed` & `partyAttempts` in `MultiplayerContext`.
  - Upgraded `MultiplayerGame.tsx` with party Archivist Chat (round indicator, flat timer bar, player ticker, live peer miss bubbles, vote divider pills, inline stamped Winner Card), synced Contact Sheet + live activity strip + stamped Winner Overlay for Image Mode, and editorial Final Standings table (`01`/`02`/`03` typographic ranks + rating deltas).
  - Redesigned `PlayTogetherModal.tsx` (sharp dark dialog, segmented selectors, spaced mono code input), `MultiplayerLobby.tsx` (Archival Ticket room code pass, live roster + collapsible Invite Friends drawer, Rules Manifesto), `LeaderboardPage.tsx` (Top 3 Showcase Strip with gold/silver/bronze hairline accents + high-density `#04..#100` table + sticky My Rank bar), `FriendsMenu.tsx`, `UserProfileModal.tsx`, `ProfilePage.tsx`, and `SettingsPage.tsx` — verified zero duplicate language switchers and 100% `uk`/`en`/`ru` localization.
- [x] Guessu Rebrand & Rookie Badge Removal (`refactor/rebrand-guessu-remove-rookie-badge`): rebranded wordmark, email templates, and docs to `Guessu`; removed all `Rookie Guesser` / `badgeTitle` UI badges while retaining rating, rank, and tier.
- [x] Full Mobile (`360px–639px`) & Tablet (`640px–1023px`) Responsive Frontend (`feat/responsive-mobile-tablet-ui`): `viewport-fit=cover`, `100dvh` containers, safe-area insets, single-row tablet header, mobile bottom nav, and strictly **one** `UA · EN · RU` switcher.
- [x] Production Docker Compose + Caddy HTTPS Deployment & Security Hardening (`chore/production-docker-deploy`): relative same-origin API/Socket.IO resolution, multi-stage `frontend`/`backend` Dockerfiles, `GET /api/health`, `trust proxy`, strict `CORS_ORIGIN`, `docker-compose.prod.yml`, `Caddyfile`, and `docs/DEPLOY.md`.
- [x] Performance, Global Type-to-Search & Solo Anti-Abuse (`fix/perf-typeahead-and-anti-abuse`): compact in-memory anime search index (`< 15ms` search & O(1) franchise guess validation), upgraded `AnimeAutocompleteInput` (`90ms` debounce + LRU cache), `useGlobalTypeToSearch`, server-side active round persistence (`GET /api/game/active`, `GET /api/image-game/active`), and `-10 MMR` forfeit enforcement on `forceNew: true`.
- [x] Text Clues Verdict Card, Online Clue Language Sync & Unanimous Skip Votes (`fix/online-clues-verdict-and-votes`): fixed `.archival-verdict-card` height collapse + `no-referrer` poster fallback, authoritative room `clueLang` + `generatingLobbies` lock, Cyrillic/English AI clue guards, and unanimous active-unguessed skip votes (`votesCount`/`votesRequired`).
- [x] Anime Opening Guessing Mode — Solo & Online Multiplayer (`feat/opening-guessing-mode`): added `AnimeOpening` model (`add_anime_openings`), `npm run openings:sync` (664 openings across 152 root franchises), `OpeningGameModule` (`/api/opening-game/*`, 4 audio tiers `0–15s`, Solo MMR `+25/+18/+12/+7/-10`), Online Multiplayer `'opening'` mode (3s preload intermission, tier + speed scoring, unanimous skip votes), and `OpeningAudioDeck` + `OpeningGamePage`.
- [x] Opening Mode Polish, Synced Audio, Fair Anti-Repetition & Zero-Buffering Stream Proxy (`fix/opening-polish-and-streaming`):
  - Created shared `useAudioSettings` store (`localStorage`, default `50%` / unmuted, iOS Safari fallback) synced live across Settings **Audio / Звук** panel (`JetBrains Mono` readout, mute toggle, slider) and `OpeningAudioDeck` (Solo & Online).
  - Audited 100% of Opening Mode, Multiplayer, and Settings strings across `UA / EN / RU` with dynamic live switching (zero hardcoded labels/errors).
  - Upgraded to 2-step uniform franchise selection (`crypto.randomInt` + unplayed-opening preference), 80-franchise Solo Redis+DB anti-repetition per `(userId, category)` with clean 5-round reset, and Multiplayer per-match `usedFranchiseIds` + 30-franchise cross-rematch retention.
  - Hardened `GET`/`HEAD /api/opening-game/audio/:token` with O(1) RAM+Redis token lookup (zero DB hits), 32 KB `pipeline` backpressure streaming (`200`/`206`/`416`), `X-Accel-Buffering: no`, and instant upstream abort on client disconnect.

## Tasks In Progress
- [ ] Ready for production deployment (`docs/DEPLOY.md`) and release cut (`dev` -> `main` upon user approval).

## Known Issues / Tech Debt
- Ensure valid `GROQ_API_KEY` (and optional `GEMINI_API_KEY`) are set in `backend/.env` for live LLM clue generation.
- Install Python dependencies (`pip install -r scripts/requirements.txt`) before running `npm run catalog:import` or `npm run catalog:sync-popularity`.
