---
tags:
  - api
  - auth
  - security
  - contract
  - anime-guesser
---

# API Contract — Authentication & Sessions

← Back to [[INDEX]] | Related: [[ARCHITECTURE]], [[STATE]]

## 1. Security & Cookie Architecture

Authentication in **Anime Guesser** uses a dual-token **JWT + Redis Session** strategy designed for zero client-side token exposure:

- **No Token Leakage in JSON or `localStorage`:** Both `access_token` and `refresh_token` are delivered exclusively via `HttpOnly`, `SameSite=Strict` cookies (`Secure=true` in production).
- **Short-Lived Access Token (`access_token`):**
  - **TTL:** `15m` (`900,000 ms`)
  - **Payload:** `{ sub: userId, username, role, type: "access" }`
- **Rotating Refresh Token (`refresh_token`) + Redis Session Store:**
  - **TTL:** `7d` (`604,800 s`)
  - **Payload:** `{ sub: userId, sessionId, type: "refresh" }`
  - **Redis Key:** `refresh_token:<userId>:<sessionId>` with a 7-day TTL.
  - **Rotation & Replay Detection:** Every call to `POST /api/auth/refresh` atomically deletes the old `sessionId` in Redis and issues a new `sessionId` and token pair. If a previously rotated or revoked `refresh_token` is presented, all active sessions for that user (`refresh_token:<userId>:*`) are immediately revoked.
- **Password Hashing:** `argon2id` (`argon2` package) with constant-time verification (including dummy hash verification when a username/email does not exist to prevent timing-based user enumeration).
- **Anti-Injection & Serialization:**
  - Global `ValidationPipe` with `{ whitelist: true, forbidNonWhitelisted: true, transform: true }`.
  - Global `ClassSerializerInterceptor` with `@Exclude()` on `passwordHash` in `UserResponseEntity`.
  - `helmet` HTTP security headers and Redis-backed `@nestjs/throttler` rate limiting (`5 req / 60s` per IP on `/api/auth/register` and `/api/auth/login`).

---

## 2. Shared Data Structures

### `UserResponseEntity` (Safe User Profile)

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "username": "otaku_detective",
  "nickname": "otaku_detective",
  "email": "challenger@example.com",
  "isEmailVerified": false,
  "role": "USER",
  "avatarUrl": "/uploads/avatars/550e8400-1732128000000-a1b2c3d4.webp",
  "bio": "Mecha & psychological thriller enthusiast.",
  "favoriteAnime": [
    {
      "id": "1",
      "title": "Steins;Gate",
      "coverUrl": "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx9253-7pdcVzQ7.jpg"
    }
  ],
  "favoriteCharacters": [
    {
      "id": 417,
      "name": "Lelouch Lamperouge",
      "imageUrl": "https://s4.anilist.co/file/anilistcdn/character/large/b417-4x.png",
      "animeTitle": "Code Geass: Lelouch of the Rebellion"
    }
  ],
  "theme": "midnight",
  "profileTheme": "default",
  "badgeTitle": "Rookie Guesser",
  "isPublicProfile": true,
  "showStats": true,
  "showFavorites": true,
  "gamesPlayed": 12,
  "gamesWon": 9,
  "rating": 1180,
  "currentStreak": 4,
  "maxStreak": 7,
  "createdAt": "2026-11-17T09:00:00.000Z",
  "updatedAt": "2026-11-20T20:30:00.000Z"
}
```

> **Note:** `passwordHash` and `googleId` are decorated with `@Exclude()` and are never serialized in any API response.

---

## 3. Endpoints

### `POST /api/auth/register`

Creates a new user account, initializes a 7-day Redis refresh session, sets `access_token` and `refresh_token` `HttpOnly` cookies, and returns the created user profile.

- **Rate Limit:** 5 requests / 60 seconds per IP.
- **Request Body (`RegisterDto`):**
  ```json
  {
    "username": "otaku_detective",
    "email": "challenger@example.com",
    "password": "Password123"
  }
  ```
  - `username`: 3–20 characters, trimmed, alphanumeric and underscores only (`/^[a-zA-Z0-9_]+$/`).
  - `email`: Valid email format, trimmed and normalized to lowercase.
  - `password`: 8–128 characters, must contain at least 1 uppercase letter, 1 lowercase letter, and 1 number.
- **Responses:**
  - `201 Created`: Returns `UserResponseEntity` and `Set-Cookie` headers for `access_token` and `refresh_token`.
  - `400 Bad Request`: Validation error (invalid fields or non-whitelisted properties).
  - `409 Conflict`: Username or email is already registered.
  - `429 Too Many Requests`: Rate limit exceeded.

---

### `POST /api/auth/login`

Authenticates an existing user by username or email using constant-time `argon2id` verification, creates a new Redis session, sets `HttpOnly` cookies, and returns the user profile.

- **Rate Limit:** 5 requests / 60 seconds per IP.
- **Request Body (`LoginDto`):**
  ```json
  {
    "login": "otaku_detective",
    "password": "Password123"
  }
  ```
  - `login`: Username or email address (trimmed, min 3 characters).
  - `password`: Plaintext password (min 8 characters).
- **Responses:**
  - `200 OK`: Returns `UserResponseEntity` and `Set-Cookie` headers for `access_token` and `refresh_token`.
  - `401 Unauthorized`: Invalid credentials.
  - `429 Too Many Requests`: Rate limit exceeded.

---

### `POST /api/auth/refresh`

Validates the `refresh_token` `HttpOnly` cookie against Redis, rotates the session ID in Redis (`refresh_token:<userId>:<sessionId>`), sets fresh `access_token` and `refresh_token` cookies, and returns the updated user profile.

- **Rate Limit:** 20 requests / 60 seconds per IP.
- **Cookies Required:** `refresh_token`
- **Responses:**
  - `200 OK`: Returns `UserResponseEntity` and rotated `Set-Cookie` headers.
  - `401 Unauthorized`: Missing, expired, or revoked refresh token (clears auth cookies and revokes all user sessions if replay is detected).

---

### `POST /api/auth/logout`

Deletes the active refresh session from Redis and clears both `access_token` and `refresh_token` cookies.

- **Cookies Read:** `refresh_token` (optional; cookies are cleared even if expired).
- **Responses:**
  - `200 OK`:
    ```json
    {
      "message": "Logged out successfully"
    }
    ```

---

### `GET /api/auth/me`

Returns the authenticated user's profile. Protected by `JwtAuthGuard`.

- **Cookies Required:** `access_token` (or `Authorization: Bearer <token>` header).
- **Responses:**
  - `200 OK`: Returns `UserResponseEntity`.
  - `401 Unauthorized`: Missing or expired `access_token`.

---

### `GET /api/auth/google`

Initiates the Google OAuth 2.0 login/registration flow via Passport (`passport-google-oauth20`), requesting `email` and `profile` scopes and redirecting (`302`) to Google's consent screen.

- **Responses:**
  - `302 Found`: Redirects to Google OAuth 2.0 consent screen.

---

### `GET /api/auth/google/callback`

Handles the Google OAuth 2.0 callback:

1. Looks up an existing user by `googleId`.
2. If not found, checks for an existing account by verified `email` and links `googleId` (plus `avatarUrl` if empty).
3. Otherwise creates a new account with an auto-generated sanitized unique `username` (`3–20` chars, `[a-zA-Z0-9_]`) and `passwordHash = null`.
4. Initializes a 7-day Redis refresh session, sets `HttpOnly`, `SameSite=Strict` `access_token` and `refresh_token` cookies, and redirects (`302`) to `FRONTEND_URL` (no tokens are ever passed in URL query parameters).
5. On failure or user cancellation, redirects (`302`) to `${FRONTEND_URL}?auth_error=google_cancelled|google_auth_failed`.

- **Required Backend Environment Variables:**
  - `GOOGLE_CLIENT_ID`
  - `GOOGLE_CLIENT_SECRET`
  - `GOOGLE_CALLBACK_URL` (e.g. `http://localhost:3000/api/auth/google/callback`)
  - `FRONTEND_URL` (e.g. `http://localhost:5173`)

---

### `POST /api/auth/verify-email`

Validates a 6-digit email verification OTP code against Redis (`otp:verify:<email>`), marks `User.isEmailVerified = true`, deletes the OTP from Redis, and returns the updated `UserResponseEntity`.

- **Rate Limit:** 3 requests / 60 seconds per IP.
- **Brute-Force Protection:** After 3 failed verification attempts, the OTP key in Redis is immediately invalidated and deleted.
- **Request Body (`VerifyEmailDto`):**
  ```json
  {
    "email": "challenger@example.com",
    "code": "482910"
  }
  ```
- **Responses:**
  - `200 OK`: Returns updated `UserResponseEntity` with `"isEmailVerified": true`.
  - `400 Bad Request`: Invalid, expired, or locked-out verification code.
  - `429 Too Many Requests`: Rate limit exceeded.

---

### `POST /api/auth/resend-verification`

Generates a new 6-digit verification OTP (`crypto.randomInt(100000, 999999)`), stores its SHA-256 hash in Redis (`otp:verify:<email>`, 10m TTL) with a 60-second resend cooldown (`otp_cooldown:verify:<email>`, 60s TTL), and dispatches the verification email via Nodemailer SMTP.

- **Rate Limit:** 3 requests / 60 seconds per IP.
- **Atomic Delivery Guarantee:** If `MailService` fails to send the email via SMTP, both the OTP and cooldown keys are immediately deleted from Redis and a `503 Service Unavailable` response is returned so the user can retry immediately.
- **Request Body (`ResendVerificationDto`):**
  ```json
  {
    "email": "challenger@example.com"
  }
  ```
- **Responses:**
  - `200 OK`: `{ "message": "Verification code has been sent to your email." }`
  - `400 Bad Request`: Account not found or already verified.
  - `429 Too Many Requests`: Cooldown active (60s) or IP rate limit exceeded.
  - `503 Service Unavailable`: SMTP delivery failure.

---

### `POST /api/auth/forgot-password`

Initiates the password reset flow.

- **Rate Limit:** 3 requests / 60 seconds per IP.
- **Anti-Enumeration Rule:** Always returns `200 OK` with `{ "message": "If an account with that email exists, a verification code has been sent." }` regardless of whether the email exists in PostgreSQL.
- **Behavior:**
  - If a local account exists (`passwordHash !== null`), generates a 6-digit reset OTP (`otp:reset:<email>`, 10m TTL, 60s cooldown) and sends the password reset email via SMTP.
  - If a Google OAuth-only account exists (`passwordHash === null`), sends a reminder email to sign in with Google.
- **Request Body (`ForgotPasswordDto`):**
  ```json
  {
    "email": "challenger@example.com"
  }
  ```

---

### `POST /api/auth/reset-password`

Verifies the 6-digit password reset OTP (`otp:reset:<email>`), hashes `newPassword` with `argon2id`, updates `User.passwordHash` and `User.isEmailVerified = true`, deletes the OTP from Redis, and **revokes all active refresh sessions (`refresh_token:<userId>:*`) in Redis** to force logout across all devices.

- **Rate Limit:** 3 requests / 60 seconds per IP.
- **Request Body (`ResetPasswordDto`):**
  ```json
  {
    "email": "challenger@example.com",
    "code": "839201",
    "newPassword": "NewSecurePassword123"
  }
  ```
- **Responses:**
  - `200 OK`: `{ "message": "Password has been reset successfully. Please sign in with your new password." }`
  - `400 Bad Request`: Invalid/expired OTP, 3-attempt lockout triggered, or weak password.
  - `429 Too Many Requests`: Rate limit exceeded.

- **Required SMTP Environment Variables (`backend/.env`):**
  - `SMTP_HOST` (e.g. `smtp.gmail.com`)
  - `SMTP_PORT` (e.g. `587` or `465`)
  - `SMTP_SECURE` (`true` for 465, `false` for 587)
  - `SMTP_USER`
  - `SMTP_PASS`
  - `SMTP_FROM` (e.g. `"Anime Guesser <no-reply@animeguesser.local>"`)
  - `OTP_HASH_SECRET`

---

## 4. Frontend Silent Refresh Flow (`frontend/src/api/client.ts`)

1. All Axios requests run with `withCredentials: true`.
2. When any protected API request returns `401 Unauthorized` (excluding `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`), the response interceptor triggers a shared `POST /api/auth/refresh` request.
3. Upon successful token rotation, the browser updates its `HttpOnly` cookies and Axios transparently retries the original request once (`_retry = true`).
4. If `POST /api/auth/refresh` fails with `401`, the user state in `AuthContext` resets to `null` (Guest mode).

---

## 5. Full Catalog, Lazy Enrichment & Multilingual Search (`AnimeModule`)

### Full Catalog Importer (`scripts/import_full_catalog.py`)

Run `npm run catalog:import` inside `backend/` (wraps `python3 ../scripts/import_full_catalog.py`) to download `anime-offline-database-minified.json`, filter valid formats (`TV`, `MOVIE`, `OVA`, `ONA`, `SPECIAL`) excluding adult tags (`hentai`, `erotica`) and `MUSIC`, batch-enrich `uk` / `ru` / `en` labels from Wikidata SPARQL (`wdt:P4086` / `wdt:P8729`), and bulk-upsert 15,000+ records into PostgreSQL via `psycopg2.extras.execute_values` while preserving existing enriched dossiers.

### Lazy On-Demand Enrichment (`AnimeEnrichmentService.ensureEnriched`)

Called automatically in `GameService.startSoloRound()` and background round pre-warming before clue generation:
- Returns immediately if `anime.isEnriched === true` and `anime.dossier` is populated.
- Otherwise fetches in parallel with a strict **4-second timeout** per external source:
  1. **AniList GraphQL API** (by `anilistId` or title): `title.english`, `title.native`, `description`, `genres`, top `tags`, and main/supporting `characters`.
  2. **Wikipedia API**: plot summary and fallback `uk`/`ru` interlanguage titles.
  3. **Fandom MediaWiki API**: `Trivia`, memes, quotes, and character quirks.
- Saves `dossier`, `titleEn`, `titleJa`, and `isEnriched: true` back to PostgreSQL for instant reuse on subsequent games.

### `GET /api/anime/search?q=<query>&limit=15`

Performs NULL-safe case-insensitive substring (`ILIKE '%q%'`) + PostgreSQL `pg_trgm` trigram similarity (`SIMILARITY(...) > 0.15`) matching across `COALESCE(titleEn, '')`, `COALESCE(titleRomaji, '')`, `COALESCE(titleUk, '')`, `COALESCE(titleRu, '')`, `COALESCE(titleJa, '')`, and `array_to_string(synonyms, ' ')`.

- **Franchise-Only Guarantee (Zero Seasons):** Strictly filters `isSequel = false`, applies a defensive season/part regex guard, strips trailing `"Season 1"` / `"1st Season"` / `"Сезон 1"` display suffixes, and deduplicates results by `rootAnilistId` and normalized base title across the full 30,000+ catalog.
- **Query Parameters (`SearchAnimeDto`):**
  - `q`: Search query string (trimmed, **minimum 2 characters**).
  - `limit`: Optional maximum results (default `15`, range `1–25`).
- **Ranking Priority:**
  1. Exact title matches first, prefix matches (`ILIKE 'q%'`) second, substring matches (`ILIKE '%q%'`) third, fuzzy trigram matches fourth.
  2. Highest trigram `SIMILARITY()` and `popularity DESC`.
- **Response (`200 OK` — `AnimeSearchResult[]`):**
  ```json
  [
    {
      "id": 1,
      "anilistId": 10793,
      "titleEn": "Guilty Crown",
      "titleRomaji": "Guilty Crown",
      "titleJa": "ギルティクラウン",
      "titleUk": "Корона грішника",
      "titleRu": "Корона грешника",
      "synonyms": ["GC", "Корона провини"],
      "coverUrl": "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx10793-f576138c.jpg",
      "type": "TV",
      "year": 2011
    }
  ]
  ```

### `AnimeService.getRandomAnime(excludeIds: string[], currentStreak: number)`

Selects a random eligible `Anime` record (requiring non-null `coverUrl` and `anilistId`) ordered by `popularity DESC`, scaling the candidate pool by the player's `currentStreak`:
- `currentStreak < 4` (Rounds 1–4): random from the **top 100** mainstream hits (`popularity > 0`, `type IN ('TV', 'MOVIE')`).
- `currentStreak < 10` (Rounds 5–10): random from the **top 400** mainstream hits (`popularity > 0`, `type IN ('TV', 'MOVIE')`).
- `currentStreak < 20` (Rounds 11–20): random from the **top 1,500** ranked titles (`popularity > 0`).
- `currentStreak >= 20`: random from the **entire catalog** (30,000+ titles).

Always excludes `excludeIds` (last `30` played anime IDs stored in Redis `game:solo:<userId>`), and gracefully falls back to localized titles (`titleUk` or `titleRu` populated) if `popularity > 0` scores have not been synced yet (`npm run catalog:sync-popularity`).

---

## 6. On-the-Fly AI Clue Generation (`AiModule` / `AiClueService`)

### `AiClueService.generateClues(anime: Anime, lang: 'uk' | 'en' | 'ru')`

Generates **6 completely distinct progressive clues on the fly** (`temperature: 0.9`) from the anime's enriched `dossier` (AniList + Wikipedia + Fandom), strictly and natively in the user's selected UI language (`uk`, `en`, or `ru`) with zero English fallback for `uk`/`ru`.

- **Strict JSON Output Schema (`GeneratedClueSet`):**
  ```json
  {
    "hard": ["Obscure Fandom trivia, background meme, world rule, or side-character quirk 1", "Hard clue 2"],
    "medium": ["Core plot premise, central conflict, or ironic problem-solving summary 3", "Medium clue 4"],
    "easy": ["Iconic plot twist, signature power/item, famous meme, or major character name/catchphrase 5", "Easy clue 6"]
  }
  ```
- **Strict Tier & No-Repeat Rules:**
  - **HARD (Clues 1 & 2):** Obscure Fandom trivia, background memes, specific world rules, or minor side-character quirks. **No main character names and no anime title.**
  - **MEDIUM (Clues 3 & 4):** Core plot premise, central conflict, or ironic summary of how the protagonist solves problems. **No main character names (refer by role/traits) and no repetition of Hard clues.**
  - **EASY (Clues 5 & 6):** Iconic plot twists, signature powers/items, famous memes, or major character names/catchphrases — without stating the anime title and without repeating or paraphrasing Clues 1–4.
  - All 6 clues must describe 6 completely distinct facts/aspects.
- **Resilience & Language-Scoped Caching:**
  1. **Primary LLM:** Groq (`openai/gpt-oss-120b` / `qwen/qwen3.8-27b` / `openai/gpt-oss-20b`) via `GROQ_API_KEY`.
  2. **Fallback LLM:** Google Gemini (`gemini-3.8-flash` via shared `resolveGeminiModel`, auto-upgrading any legacy `gemini-2.5-flash` env value) via `GEMINI_API_KEY` on rate-limit (`429`), language validation failure, or network error.
  3. **Language-Scoped Redis Backup Cache:** Cached under `ai_clues:<animeId>:<lang>` (30d TTL) and served if both LLM providers are unreachable, with deterministic localized dossier synthesis as final fallback.

---

## 7. Solo Game Engine (`GameModule` — Redis-Backed State)

All solo game endpoints are protected by `JwtAuthGuard` (`HttpOnly` `access_token` cookie). Active round state is stored per user in Redis under `game:solo:<userId>` with a 2-hour TTL (`7200s`), tracking:
- `targetAnimeId`: string (strictly server-side while `status === 'IN_PROGRESS'`)
- `lang`: `'uk' | 'en' | 'ru'` (synced from `POST /api/game/start` payload)
- `clues`: 6 progressive clue objects (`step: 1..6`, `difficulty: 'HARD' | 'MEDIUM' | 'EASY'`, `text: string`)
- `unlockedStep`: `1..6`
- `guesses`: `{ animeId: string, title: string, isCorrect: boolean }[]`
- `recentAnimeIds`: last `30` played anime IDs to prevent repeats
- `status`: `'IN_PROGRESS' | 'WON' | 'LOST'`

### `POST /api/game/start`

Selects a random eligible anime via `AnimeService.getRandomAnime(recentAnimeIds)` (using a language-scoped pre-warmed buffer `game:solo:next:<userId>:<lang>` when available), runs `AnimeEnrichmentService.ensureEnriched(anime.id)`, generates 6 fresh clues via `AiClueService` in the requested language, saves session state in Redis with `unlockedStep = 1`, and returns **only Clue #1** alongside `lang` and current user stats.

- **Request Body (`StartGameDto`):**
  ```json
  {
    "lang": "uk"
  }
  ```
- **Response (`200 OK` — `SoloGameResponse`):**
  ```json
  {
    "status": "IN_PROGRESS",
    "lang": "uk",
    "unlockedStep": 1,
    "maxSteps": 6,
    "unlockedClues": [
      {
        "step": 1,
        "difficulty": "HARD",
        "text": "Вигаданий гурт із цього всесвіту став реальним музичним колективом..."
      }
    ],
    "guesses": [],
    "userStats": {
      "currentStreak": 3,
      "maxStreak": 7,
      "rating": 1080
    },
    "answer": null
  }
  ```

### `POST /api/game/guess`

Submits an anime guess (`{ "animeId": "1" }`) or skips to the next clue (`{ "skip": true }`).

- **Request Body (`SubmitGuessDto`):**
  ```json
  {
    "animeId": "1",
    "skip": false
  }
  ```
- **Scoring, Rating & Streak Rules:**
  - **Correct Guess (`guessedAnime.id === targetAnime.id` OR `guessedAnime.rootAnilistId === targetAnime.anilistId` — forgiving franchise matching):**
    - Marks round `'WON'`.
    - Rating delta by `unlockedStep`: Step 1 = `+25`, Step 2 = `+20`, Step 3 = `+16`, Step 4 = `+12`, Step 5 = `+9`, Step 6 = `+6`.
    - Atomically increments `currentStreak` (`+1`), updates `maxStreak` if beaten, adds `ratingDelta` to `rating` in PostgreSQL (clamped `>= 0`), invalidates Redis `leaderboard:global:top100`, and returns `ratingDelta`, `newRating`, `answer`, and `allClues`.
  - **Wrong Guess or Skip (`unlockedStep < 6`):**
    - Does **not** reset `currentStreak`; increments `unlockedStep` by `1` and returns `unlockedClues` (`1..unlockedStep`) and updated `guesses`.
  - **Wrong Guess or Skip on Final Step (`unlockedStep === 6`):**
    - Marks round `'LOST'`, applies `ratingDelta = -10` (clamped `>= 0`), resets `currentStreak` to `0` in PostgreSQL, invalidates Redis `leaderboard:global:top100`, and returns `ratingDelta`, `newRating`, `answer`, and `allClues`.

### `POST /api/game/give-up`

Immediately marks the active round as `'LOST'`, atomically applies `ratingDelta = -10` (clamped `>= 0`), increments `gamesPlayed` (`+1`), resets `currentStreak` to `0` in PostgreSQL, invalidates Redis `leaderboard:global:top100`, and returns `{ status: 'LOST', ratingDelta, newRating, userStats, answer, allClues }`.

### `POST /api/game/language`

Refreshes the active solo round's clues and guess titles in the newly selected language (`{ "lang": "uk" | "en" | "ru" }`) **without** resetting the target anime, unlocked step, guesses, or player streak. Reuses per-session cached translations (`cluesByLang`) when toggling back to an already-loaded language.

---

## 8. User Profile, Avatar Upload, Character Search & Settings (`UsersModule` / `AnimeModule`)

### `GET /api/users/me`

Returns the authenticated user's full profile (explicit Prisma `select`, never selecting `passwordHash` or `googleId`), live global `rank` and `tier`, game statistics (`rating`, `currentStreak`, `maxStreak`, `gamesPlayed`, `gamesWon`), `favoriteAnime` (up to 5 slots), `favoriteCharacters` (up to 5 slots), `theme`, and privacy controls (`isPublicProfile`, `showStats`, `showFavorites`). Protected by `JwtAuthGuard`.

### `PATCH /api/users/me`

Validates and updates the authenticated user's profile, showcase slots, appearance theme, and privacy preferences. Protected by `JwtAuthGuard`.

- **Request Body (`UpdateProfileDto` — all fields optional):**
  - `nickname` (or `username`): string (`3–24` characters, trimmed, checked for case-insensitive uniqueness across `User.username`).
  - `bio`: string or `null` (max `250` characters).
  - `avatarUrl`: valid HTTP/HTTPS URL, `/uploads/avatars/...` path, or `null`.
  - `favoriteAnime`: array of up to `5` objects `{ id: string, title: string, coverUrl: string }`.
  - `favoriteCharacters`: array of up to `5` objects `{ id: number, name: string, imageUrl: string, animeTitle?: string }`.
  - `theme`: `'midnight' | 'obsidian' | 'sakura-dusk' | 'warm-parchment'`.
  - `isPublicProfile`: boolean.
  - `showStats`: boolean.
  - `showFavorites`: boolean.
- **Responses:**
  - `200 OK`: Returns updated `UserResponseEntity`.
  - `400 Bad Request`: Validation error.
  - `409 Conflict`: Nickname is already taken.

### `POST /api/users/me/avatar`

Accepts a direct `multipart/form-data` image upload (`jpg`, `jpeg`, `png`, `webp`, max `3 MB`) via Multer, stores the file in `backend/uploads/avatars/`, serves it statically at `/uploads/avatars/<filename>`, updates `User.avatarUrl`, and returns the updated `UserResponseEntity`. Protected by `JwtAuthGuard`.

### `GET /api/anime/characters/search?q=<query>`

Proxies character search to the public **AniList GraphQL API** (`Page(page: 1, perPage: 12) { characters(search: $q, sort: FAVOURITES_DESC) { id name { full } image { large } media(perPage: 1, sort: POPULARITY_DESC) { nodes { title { romaji english } } } } }`) with two-tier caching (1-hour in-memory + 24-hour Redis `anime:char_search:<q>`).

- **Response (`200 OK` — `CharacterSearchResult[]`):**
  ```json
  [
    {
      "id": 417,
      "name": "Lelouch Lamperouge",
      "imageUrl": "https://s4.anilist.co/file/anilistcdn/character/large/b417-4x.png",
      "animeTitle": "Code Geass: Lelouch of the Rebellion"
    }
  ]
  ```


---

## 9. Endless Image Guessing Mode & Anti-Spoiler Proxy (`ImageGameModule`)

Provides a 4-step progressive image guessing game (ordered strictly from **Step 1 `HARD`** to **Step 4 `EASY`**) across 3 selectable AniList character categories: `'characters' | 'female' | 'male'`.

- **Lazy PostgreSQL Tiered Pool Cache (`AnimeImagePack`, `version: 2`):** Stores full difficulty-bucketed pools (`{ version: 2, buckets: { HARD, MEDIUM_HARD, MEDIUM, EASY } }`) by `(animeId, category)`. Legacy flat 4-item arrays are treated as stale and lazily rebuilt.
  - `characters` / `female` / `male`: fetches up to 50 valid AniList characters, sorts by obscurity (`role` weight + `favourites` ascending), and distributes all valid candidates across all 4 buckets (`>= 1` per bucket).
- **Pure Random Per-Round Sampling:** `POST /api/image-game/start` samples 1 unique random entry per tier (`HARD` -> step 1, `MEDIUM_HARD` -> step 2, `MEDIUM` -> step 3, `EASY` -> step 4, falling back to the closest adjacent bucket if needed) with no per-user seen-image Redis history.
- **Negative Skip Cache:** Anime that cannot yield 4 valid images for a category are negative-cached in Redis under `img_pack_skip:<animeId>:<category>` (24h TTL) — never written on transient errors.
- **Session Storage:** Stored separately in Redis under `game:image:<userId>` (2h TTL) with a reverse token lookup `game:image:token:<roundToken>` -> `userId`.
- **Zero-Spoiler Guarantee:** While `status === 'PLAYING'`, responses never include `animeId`, anime title, image `label`s, or raw upstream URLs. All images are served through the server-side proxy `/api/image-game/media/:roundToken/:step`.

### `POST /api/image-game/start`

Protected by `JwtAuthGuard`. Starts a new endless image round (retrying up to 10 random eligible root anime until a valid 4-image pack is resolved), preserves `streak` when continuing endless play, resets `currentStep = 1`, and returns only Step 1's proxy URL and tier.

- **Request Body (`StartImageGameDto`):**
  ```json
  {
    "category": "characters"
  }
  ```
- **Response (`200 OK` — `ImageGameResponse`):**
  ```json
  {
    "roundToken": "a1b2c3d4e5f67890a1b2c3d4e5f67890",
    "category": "characters",
    "status": "PLAYING",
    "currentStep": 1,
    "totalSteps": 4,
    "streak": 2,
    "images": [
      {
        "step": 1,
        "tier": "HARD",
        "url": "/api/image-game/media/a1b2c3d4e5f67890a1b2c3d4e5f67890/1"
      }
    ],
    "guesses": [],
    "userStats": {
      "currentStreak": 2,
      "maxStreak": 7,
      "rating": 1180
    },
    "answer": null
  }
  ```

### `POST /api/image-game/next`

Protected by `JwtAuthGuard`. Increments `currentStep` (up to `4`) and returns the newly unlocked image (`newImage`) alongside all unlocked `images`.

### `POST /api/image-game/guess`

Protected by `JwtAuthGuard`. Submits `{ "animeId": "1" }` using franchise-forgiving matching (`guessedAnime.id === targetAnime.id || guessedAnime.rootAnilistId === targetAnime.anilistId`).
- **Correct:** Increments `streak`, awards step-scaled rating (`Step 1 HARD = +25`, `Step 2 MEDIUM_HARD = +18`, `Step 3 MEDIUM = +12`, `Step 4 EASY = +7`) atomically via `RatingService`, sets `status = 'WON'`, and returns `ratingDelta`, `newRating`, `answer`, and all 4 `images` with their `label`s.
- **Wrong (Steps 1–3):** Automatically unlocks the next image step (`currentStep + 1`).
- **Wrong (Step 4):** Marks round `'LOST'`, applies `ratingDelta = -10` (clamped `>= 0`), resets `streak` to `0`, updates PostgreSQL stats atomically, and returns `ratingDelta`, `newRating`, `answer`, and all 4 image `label`s.

### `POST /api/image-game/surrender`

Protected by `JwtAuthGuard`. Immediately ends the round as `'LOST'`, applies `ratingDelta = -10` (clamped `>= 0`), resets `streak` to `0`, updates PostgreSQL stats atomically, and returns `ratingDelta`, `newRating`, `answer`, and all 4 image `label`s.

### `GET /api/image-game/media/:roundToken/:step`

Token-verified anti-spoiler image proxy (no JWT required). Validates `roundToken` against Redis, enforces `step <= session.currentStep` while `status === 'PLAYING'` (`403 Forbidden` otherwise), fetches the upstream AniList image server-side (preventing DevTools URL spoilers), and streams the binary image with `Content-Type`, `Cache-Control: private, max-age=3600`, and `Cross-Origin-Resource-Policy: cross-origin` headers.


---

## 10. Friends System & Public / Friend Profiles (`FriendsModule`, `UsersModule`)

All Friends endpoints require authentication (`JwtAuthGuard`). Real-time online presence (`isOnline`) is derived from active Socket.IO connections tracked in `PresenceService`.

### `GET /api/friends`

Returns `{ friends, incomingRequests, outgoingRequests }`.
- `friends`: `{ id, nickname, avatarUrl, isOnline, friendshipId, since }[]` (sorted online-first, then alphabetically).
- `incomingRequests` / `outgoingRequests`: `{ id, createdAt, user: { id, nickname, avatarUrl, isOnline } }[]`.

### `GET /api/friends/search?q=<query>`

Case-insensitive substring search across `User.username` (min 2 chars, limit 15, excludes current user). Returns `{ id, nickname, avatarUrl, isOnline, friendshipStatus: 'NONE' | 'PENDING_OUTGOING' | 'PENDING_INCOMING' | 'ACCEPTED', requestId: string | null }[]`.

### `POST /api/friends/request`

Body: `{ "targetUserId": "<uuid>" }`. Prevents self-add and duplicates. If an incoming `PENDING` request from `targetUserId` already exists, automatically accepts it and emits `friend:request-accepted`; otherwise creates a `PENDING` `Friendship` and emits `friend:request-received` to `user:<targetUserId>`.

### `POST /api/friends/requests/:id/accept`

Verifies the current user is `addresseeId`, marks the friendship `ACCEPTED`, and emits `friend:request-accepted` to `requesterId`.

### `POST /api/friends/requests/:id/decline`

Declines an incoming request or cancels an outgoing pending request (`addresseeId` or `requesterId`), deletes the record, and emits `friend:updated` to the other party.

### `DELETE /api/friends/:friendUserId`

Removes an `ACCEPTED` friendship in either direction and emits `friend:updated` to `friendUserId`.

### `GET /api/users/:id/profile`

Protected by `OptionalJwtAuthGuard`. Uses an explicit Prisma `select` (never selecting or leaking `email`, `passwordHash`, or `googleId`). Returns public/friend profile view:
- Always includes: `id`, `nickname`, `avatarUrl`, `badgeTitle`, `rating`, `rank`, `tier`, `createdAt`, `isOnline`, `friendshipStatus` (`'SELF' | 'NONE' | 'PENDING_OUTGOING' | 'PENDING_INCOMING' | 'ACCEPTED'`), `friendRequestId`, `isPrivate`.
- Privacy enforcement: if `isPublicProfile === false` and requester is neither `SELF` nor an `ACCEPTED` friend, returns `isPrivate: true` with `bio: null`, `stats: null`, `favoriteAnime: []`, `favoriteCharacters: []`.
- Otherwise returns `bio`, `stats` (`rating`, `rank`, `tier`, `currentStreak`, `maxStreak`, `gamesPlayed`, `gamesWon` — if self, friend, or `showStats`), enriched `favoriteAnime` (`{ id, title, titleUk, titleEn, titleRu, titleRomaji, coverUrl }[]`), and `favoriteCharacters` (if self, friend, or `showFavorites`).

---

## 11. Online Multiplayer Lobbies & Media Proxy (`MultiplayerModule`)

Real-time Socket.IO namespace: **`/multiplayer`** (authenticated via `socket.handshake.auth.token`, `Authorization: Bearer`, or `HttpOnly` `access_token` cookie; joins personal room `user:<userId>` for online presence and live notifications).

- **Redis State:** `lobby:<code>` (3h TTL, 6-char uppercase code excluding `0, O, I, 1`) and `lobby:user:<userId>` (3h TTL) for automatic page-refresh reconnection. Disconnects trigger a 30-second grace timer before player removal and host transfer.
- **Party Rules:**
  - **First-to-Guess Wins:** First player submitting a matching guess (franchise-forgiving match, 1.5s per-player cooldown, per-lobby lock) immediately wins the round, cancels the active step timer, awards step-scaled points, transitions to `ROUND_RESULT`, and auto-advances after 7 seconds.
  - **Step Auto-Unlock Timers:** Defaults to **`10s`** per image (`4` steps) and **`15s`** per text clue (`6` steps). Expiry unlocks the next step automatically; final-step expiry ends the round with `winner: null`.
  - **2-Player "Next Clue" Vote (`lobby:vote-next-step`):** Requires `Math.min(2, connectedPlayersCount)` votes per step to immediately advance to the next step (or skip/end the round on the final step).

### Client → Server Socket.IO Events (`/multiplayer`)
- `lobby:create` (`{ mode, imageCategory, roundsCount, stepTimeSec?, maxPlayers, language }`)
- `lobby:join` (`{ code }`)
- `lobby:invite-friend` (`{ code?, targetUserId }`)
- `lobby:update-settings` (`{ code?, mode?, imageCategory?, roundsCount?, stepTimeSec?, maxPlayers?, language? }`) — Host only in `WAITING`
- `lobby:kick` (`{ code?, targetUserId }`) — Host only
- `lobby:leave` (`{ code? }`)
- `lobby:start` (`{ code? }`) — Host only in `WAITING`
- `lobby:guess` (`{ code?, animeId }`)
- `lobby:vote-next-step` (`{ code? }`)
- `lobby:next-round` (`{ code? }`) — Host shortcut during `ROUND_RESULT`
- `lobby:play-again` (`{ code? }`) — Host reset during `FINISHED`

### Server → Client Socket.IO Events (`/multiplayer`)
- `lobby:state`, `lobby:round-loading`, `lobby:round-started`, `lobby:step-unlocked`, `lobby:next-step-votes`, `lobby:guess-result`, `lobby:player-attempted`, `lobby:round-ended`, `lobby:game-finished`, `lobby:invite-received`, `lobby:kicked`, `lobby:error`
  - `lobby:player-attempted` (`{ userId, nickname, guessedTitle, timestamp }`): Broadcast to the entire lobby room whenever a player submits an incorrect guess in `lobby:guess` (never exposing the target anime), powering the real-time party chat and image activity feed.
- `friend:request-received`, `friend:request-accepted`, `friend:updated`, `friend:presence`

### `GET /api/multiplayer/media/:code/:roundToken/:step`

Anti-spoiler image proxy for multiplayer image rounds (`@SkipThrottle()`). Validates lobby `code` and `roundToken` in Redis, enforces `step <= roundState.currentStep` while `status === 'PLAYING'` (`403 Forbidden` otherwise), fetches the upstream AniList character portrait server-side, and streams it with `Cross-Origin-Resource-Policy: cross-origin`.

---

## 12. Rating System & Top 100 Leaderboard (`LeaderboardModule`)

### Rating Formula (`RatingService`)

All rating mutations execute atomically in PostgreSQL (`GREATEST(0, rating + delta)` so `rating >= 0` is strictly enforced) and immediately invalidate the Redis global leaderboard cache (`leaderboard:global:top100`).

- **Default Rating:** `1000` (`User.rating`, indexed via `@@index([rating(sort: Desc)])`).
- **Solo Text Clues (`GameService`):** Win Step 1 = `+25`, Step 2 = `+20`, Step 3 = `+16`, Step 4 = `+12`, Step 5 = `+9`, Step 6 = `+6`; Loss / Give up = `-10`.
- **Solo Image Mode (`ImageGameService`):** Win Step 1 (`HARD`) = `+25`, Step 2 (`MEDIUM_HARD`) = `+18`, Step 3 (`MEDIUM`) = `+12`, Step 4 (`EASY`) = `+7`; Loss / Surrender = `-10`.
- **Online Multiplayer (`MultiplayerService` on `FINISHED`):** Applied **only** when the finished lobby has at least **2 players** (`ratingAdjusted: true`). Placement deltas:
  - 1st place: `+35` (`+5` per extra opponent beyond 1, capped at `+55`)
  - 2nd place (3+ players): `+15`
  - 3rd place (4+ players): `+5`
  - Last place: `-10`
  - Others: `0`
  - Each player in `lobby:game-finished` and `lobby:state` receives `ratingDelta` and `newRating`.
- **Rank Tiers:**
  - `< 1100`: `BRONZE`
  - `1100–1299`: `SILVER`
  - `1300–1499`: `GOLD`
  - `1500–1799`: `PLATINUM`
  - `1800–2099`: `DIAMOND`
  - `2100+`: `MASTER`

### `GET /api/leaderboard?scope=global|friends`

Protected by `OptionalJwtAuthGuard` (`scope=friends` requires authentication and returns `401 Unauthorized` for guests). Strictly capped at **Top 100** (`take: 100`), ordered deterministically by `rating DESC`, `maxStreak DESC`, `gamesWon DESC`, `createdAt ASC`, using an explicit Prisma `select` with zero sensitive fields (`email`, `passwordHash`, `googleId`, or tokens are never selected).

- **Global Scope (`scope=global`):** Cached in Redis under `leaderboard:global:top100` (TTL `30s`) with live Socket.IO `isOnline` status overlaid on each request.
- **Friends Scope (`scope=friends`, JWT required):** Returns the requesting user plus all `ACCEPTED` friends sorted by rating (up to 100) with relative ranks.
- **Current User Summary (`currentUser`):** When authenticated, always returns the user's exact global rank (`prisma.user.count({ where: { rating: { gt: me.rating } } }) + 1`), `rating`, `tier`, `isInTop100`, and `pointsToTop100` (`null` when inside Top 100, otherwise exact points needed to enter Top 100).

- **Response (`200 OK` — `LeaderboardResponse`):**
  ```json
  {
    "scope": "global",
    "totalEntries": 100,
    "entries": [
      {
        "rank": 1,
        "id": "550e8400-e29b-41d4-a716-446655440000",
        "username": "otaku_detective",
        "nickname": "otaku_detective",
        "avatarUrl": "/uploads/avatars/avatar.webp",
        "profileTheme": "default",
        "badgeTitle": "Rookie Guesser",
        "rating": 1840,
        "tier": "DIAMOND",
        "currentStreak": 5,
        "maxStreak": 14,
        "gamesPlayed": 48,
        "gamesWon": 39,
        "winRate": 81,
        "isOnline": true
      }
    ],
    "currentUser": {
      "id": "550e8400-e29b-41d4-a716-446655440001",
      "nickname": "challenger",
      "avatarUrl": null,
      "rating": 1025,
      "rank": 114,
      "tier": "BRONZE",
      "maxStreak": 4,
      "gamesPlayed": 10,
      "gamesWon": 6,
      "winRate": 60,
      "isInTop100": false,
      "pointsToTop100": 86
    }
  }
  ```
