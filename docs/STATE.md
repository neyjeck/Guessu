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
- **Active Branch:** `staging`
- **Latest Release Branch:** `main` (initial scaffolding synced)
- **CI Pipeline:** `.github/workflows/ci.yml` configured for `main`, `dev`, and `feat/**`
- **Database Status:** Prisma migrations through `add_retro_packs_granted_flag` applied (`User.retroPacksGranted`, `Card`, `UserPack`, `UserCard`, `UserProfileCard` + `CardType`/`CardRarity`/`PackTier` enums; `AnimeComment` pool + `GameMode.COMMENTS`, `AnimeOpening` with 664 active openings across 152 franchises, `User.rating` DESC index, `Friendship`, `AnimeImagePack` v2, 30,549-row catalog / 21,444 roots / 9,105 sequels, `pg_trgm` & GIN indexes).

## Completed Milestones
- [x] Repository architecture, Docker Compose (PostgreSQL 16 `pg_trgm` + Redis 7), and NestJS modular monolith scaffolded.
- [x] Production Auth (`feat/auth`, `feat/auth-tests`), Google OAuth 2.0 (`feat/google-oauth`), and SMTP Email OTP Verification & Password Reset (`feat/otp-password-reset`).
- [x] 3-Source Anime Data Pipeline, On-the-Fly AI Clue Generator, Multilingual Autocomplete & i18n (`feat/anime-data-and-ai`).
- [x] Core Solo Game Loop & Minimalist Frontend Test Bench (`feat/solo-game-mvp`).
- [x] Full Catalog Importer, Lazy Enrichment, Search Fixes & Strict AI Clue Rules (`feat/full-catalog-and-gameplay-fixes`).
- [x] Popularity-Based Streak Difficulty Progression & Top-2,000 Metadata Backfill (`feat/popularity-progression`, `fix/popular-anime-pool`, `fix/db-gaps-and-clean-clues`).
- [x] AI Clue Quality, Sanitization, Translation & Token Optimization (`fix/ai-clue-quality`, `fix/ai-env-and-translation`, `fix/db-gaps-and-clean-clues`, `fix/ai-token-budget-and-models`, `fix/ai-json-resilience`).
- [x] Franchise Root-Only Selection & Forgiving Sequel Guessing (`feat/franchise-root-only`).
- [x] Player Profile, Favorites Showcases, Avatar Upload & Settings (`feat/profile-and-settings`): extended `User` schema, added `/api/users/me`, avatar uploads, AniList character search, `ProfilePage.tsx`, and `SettingsPage.tsx` (`uk`/`en`/`ru`).
- [x] Endless 4-Step Image Guessing Mode & Tiered Pools (`feat/image-guessing-mode`, `feat/image-pools-franchise-search-lang`, `fix/image-quota-fallback-and-autocomplete`, `fix/fandom-403-and-groq-models`, `refactor/remove-locations-and-powers`): `AnimeImagePack` v2 tiered character pools (`characters`/`female`/`male`), anti-spoiler media proxy, `ImageGameTest.tsx`, and `AnimeAutocompleteInput` fixes.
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
- [x] Opening Mode Polish, Synced Audio, Fair Anti-Repetition & Zero-Buffering Stream Proxy (`fix/opening-polish-and-streaming`): shared `useAudioSettings`, 100% `UA/EN/RU` i18n, 2-step uniform franchise selection + 80-franchise Solo / 30-franchise room anti-repetition, and 32 KB O(1) audio streaming proxy.
- [x] 5-Stage Shikimori Comment Guessing Mode — Solo & Online (`feat/comment-guessing-mode`):
  - Added `AnimeComment` multi-comment pool table (`add_anime_comments` migration) + `GameMode.COMMENTS` and idempotent `npm run comments:sync` (`backend/scripts/sync-comments.ts`, local BBCode/Cyrillic/1–10 sentence pre-filter + single compact JSON-only LLM tagging call + exact TS span computation preserving profanity & formatting).
  - Built `CommentGameModule` (`/api/comment-game/*`, RAM-cached eligible franchise pools, O(1) franchise validation, uniform franchise + non-repeating seen-comment selection, 80-franchise Solo Redis+DB / 30-franchise Multiplayer anti-repetition, server-side redaction stripping until Stage 5, Solo MMR `+25/+20/+15/+10/+5/-10`) and integrated `'comments'` mode into `MultiplayerService` / lobbies.
  - Built `CommentStageFeed`, `AnimeVerdictCard` (fixing Verdict Card layout so localized + original title, cover, year, and points ALWAYS render on win & loss), `CommentGamePage`, Online Multiplayer Comment Mode view, Type-Anywhere keyboard support, responsive mobile sticky dock, and 100% `UA/EN/RU` UI localization with untranslated Russian comments + `RU` pill.
- [x] Collectible Cards & Packs — Part 1: Database Schema & Local Card Sync (`feat/cards-packs-system`):
  - Added `CardType`, `CardRarity` (`E..SSS`), and `PackTier` (`COMMON..JADE`) enums plus `Card`, `UserPack`, `UserCard`, and `UserProfileCard` models (`add_cards_and_packs` migration) with inverse `User` relations and composite unique/lookup indexes.
  - Added idempotent local `npm run sync:cards` script (`backend/scripts/sync-cards.ts`) syncing rank-tiered `ANIME` cards from PostgreSQL and 3-factor balanced `CHARACTER` cards from AniList GraphQL batches (`id_in`, `429 Retry-After` + exponential backoff, hard `SUPPORTING` ceiling <= `A`), ready for SQL dump deployment to 1 GB RAM production.

- [x] Collectible Cards & Packs — Part 2: Backend Pack Drop Engine, Atomic Pack Opening, Inventory & Profile Showcase API (`feat/cards-packs-system`):
  - Built `CardsModule` (`CardsPoolService` with cursor-hydrated Redis ID sets `cards:pool:{type}:{rarity}` + downward rarity fallback via `SRANDMEMBER`, `PackDropService` with `SET pack_drop:{roundKey}:{userId} 1 EX 3600 NX` + mutually-exclusive `0..999` drop roll + 50/50 pack type roll, and `InventoryController`/`InventoryService` for `GET /api/inventory/packs`, paginated `GET /api/inventory/cards`, and atomic transactional `POST /api/inventory/packs/open` with exact basis-point odds & JADE slot-3 guaranteed `SSS`).
  - Integrated `PackDropService.rollAndAward` across all solo modes (Text Clues, Image, Openings, Comments) and Online Multiplayer (`lobby:guess-result`, ack, `winner.droppedPack`) with safe guest skipping.
  - Disabled legacy arbitrary `favoriteAnime`/`favoriteCharacters` pinning, added `PUT /api/profile/showcase` with strict owned `count > 0` transactional validation (max 6 slots `1..6`), and exposed `showcaseCards` (`slot ASC`) on own & public user profiles.
- [x] Collectible Cards & Packs — Part 3: Frontend Collectible Cards, Packs, Inventory, Flip Opening, Drop Toast, Showcase & i18n (`feat/cards-packs-system`):
  - Built Tokyo Editorial / Archival Dossier `CollectibleCard` (`2:3`, 8 escalating rarity finishes `E..SSS` topped by Imperial Jade + Warm Gold trim), `PackVisual` (5 tiers × `ANIME`/`CHARACTER`, GPU-only `transform`/`opacity` sheen), `PackOpeningModal` (anti-abuse atomic open, `~350ms` split transition, 3D `rotateY(180deg)` flip with `SSS` jade edge hint), and non-intrusive `PackDropToast` wired across all 4 Solo modes + Online Multiplayer via `InventoryContext`.
  - Built `InventoryPage` (`/inventory`, Packs + Cards sub-tabs with type/rarity/sort/debounced search & pagination) + Inventory navbar/mobile tab with vermilion pack counter badge, replaced legacy profile favorites with owned 6-slot Card Showcase + `ShowcaseEditorModal` (`PUT /api/profile/showcase`) in `ProfilePage` & `UserProfileModal`, and localized 100% of UI & card strings across `UA · EN · RU`.

- [x] Kinetic Game UI Redesign — Part 1: Design System Foundation, Dynamic Hue Engine, Navigation Shell, Landing & Auth (`feat/kinetic-game-redesign`):
  - Rewrote `docs/DESIGN_SYSTEM.md`, loaded `Rubik`/`Manrope`/`JetBrains Mono` (`cyrillic` + `latin`), and built the 8-mode `--hue` engine (`data-hue-mode`), opaque hue-tinted surfaces, custom scrollbars, `.btn-tactile` / `.game-header-banner` / `.stat-pill` primitives, unified single `UA · EN · RU` navbar, mobile bottom nav + mode sheet, `LandingPage`, and `AuthModal`/`AuthView`.
- [x] Kinetic Game UI Redesign — Part 2: All Solo Game Modes, Shared Autocomplete & Online Multiplayer (`feat/kinetic-game-redesign`):
  - Unified `.game-header-banner` + `.stat-pill` + `data-hue-mode` across Text Clues, Image Mode (`34/42/46dvh` stage + `grid-cols-4` step tiles), Openings Mode (kinetic beat/audio bar), Comments Mode (mint-teal Quote Dossier cards & striped blackout redaction), Shared `AnimeAutocompleteInput` (`16px`/`14px`, `38dvh` dropdown), and Online Multiplayer (`PlayTogetherModal`, `MultiplayerLobby` Room Code Ticket & roster, `MultiplayerGame` GPU countdown bar crimson in final 5s, Live Ticker, Final Podium, amber Invite Toasts).
- [x] Kinetic Game UI Redesign — Part 3: Inventory, Cards/Packs, Top 100 Leaderboard, Friends, Profile & Final QA (`feat/kinetic-game-redesign`):
  - Redesigned `InventoryPage` (`data-hue-mode="inventory"` `.game-header-banner` with docked Packs/Cards tabs, opaque filter toolbar, `16px`/`14px` search), harmonized `CollectibleCard` (8 rarities) & `PackVisual` (5 tiers) with `Rubik`/`JetBrains Mono` & GPU-only sheens, upgraded `PackOpeningModal` (`max-w-[1040px]`, `.btn-tactile`) & slide-in `PackDropToast`.
  - Redesigned `LeaderboardPage` (`data-hue-mode="leaderboard"` `.game-header-banner`, Gold/Silver/Bronze Top 3 Showcase Strip, separated rounded osu!-style `#4..#100` rows, sticky "My Rank" bar above mobile nav), `ProfilePage` & `UserProfileModal` (visual profile banner pulling `#1` showcase card art with scrim, overlapping rounded-square avatar, 4-tile stat strip with live Cards Collected count, 6-slot Card Showcase + full-height mobile `ShowcaseEditorModal` drawer), `FriendsMenu` (compact osu! user bars & non-truncating mobile actions), and `SettingsPage`.
  - Audited `375px`/`768px`/`1440px` layouts, strictly **one** `UA · EN · RU` switcher, zero `backdrop-filter`/AI-slop gradients, and clean `tsc --noEmit && vite build`.
- [x] One-Time Retroactive Pack Grant Script (`staging`): added `User.retroPacksGranted` migration (`add_retro_packs_granted_flag`; new registrations default to `true`), shared `resolvePackTierFromRoll`/`resolvePackTypeFromRoll` helpers in `cards.constants.ts`, cursor-paginated `backend/scripts/grant-retroactive-packs.ts` (`--dry-run` default / `--apply` atomic per-user transaction), and production `dist/scripts/` Docker build + `npm run packs:grant-retro`.
- [x] Frontend Copy & UI Label Cleanup (`staging`): removed all legacy archival/dossier/contact-sheet/35mm copywriting, decorative `//` separators, redundant modal/section eyebrow kickers, and the Image Mode contact-sheet header strip across `LanguageContext.tsx` (`uk`/`en`/`ru`) and all frontend components/pages.

## Tasks In Progress
- [ ] Production deployment (`docs/DEPLOY.md`) and release cut (`dev` -> `main` upon user approval).

## Known Issues / Tech Debt
- Ensure valid `GROQ_API_KEY` (and optional `GEMINI_API_KEY`) are set in `backend/.env` for live LLM clue generation.
- Install Python dependencies (`pip install -r scripts/requirements.txt`) before running `npm run catalog:import` or `npm run catalog:sync-popularity`.
