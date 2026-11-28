/**
 * Franchise-only title & matching helpers shared across AnimeService, GameService,
 * ImageGameService, and MultiplayerService:
 *  - Detects obvious season/part/arc/OVA/movie/special sequel indicators at runtime
 *  - Cleans trailing "Season 1" / ", season 1" / "1st Season" / "Сезон 1" / "(TV)" suffixes
 *  - Normalizes base franchise names & delimiter prefixes for search deduplication
 *  - Performs forgiving franchise-level guess matching
 */

export const EXPLICIT_SEQUEL_TITLE_PATTERNS: readonly RegExp[] = [
  // Seasons / Parts / Cours / Stages / Finals
  /\bSeason\s*[2-9]\d*\b/i,
  /\b(?:2nd|3rd|[4-9]th|\d{2,}th)\s+Season\b/i,
  /\bFinal\s+Season\b/i,
  /\bThe\s+Final\b/i,
  /\bPart\s*[2-9]\d*\b/i,
  /\bCour\s*[2-9]\d*\b/i,
  /\b(?:2nd|3rd|[4-9]th|\d{2,}th)\s+Stage\b/i,
  /\bS[2-9]\b/i,
  /(?:^|[\s:,\-–—(])Сезон\s*[2-9]\d*(?:$|[\s:,\-–—)])/i,
  /(?:^|[\s:,\-–—(])[2-9]\d*\s*-?\s*(?:й|ий)?\s*сезон(?:$|[\s:,\-–—)])/i,
  /(?:^|[\s:,\-–—(])Частина\s*[2-9]\d*(?:$|[\s:,\-–—)])/i,
  /(?:^|[\s:,\-–—(])Часть\s*[2-9]\d*(?:$|[\s:,\-–—)])/i,
  /(?:^|[\s:,\-–—(])(?:фінал|финал)(?:$|[\s:,\-–—)!.])/i,
  // Japanese sequel & arc indicators
  /-hen\b/i,
  /\bhen\b/i,
  /\bkanketsu(?:-?hen)?\b/i,
  /\bzoku\b/i,
  /[:\-–—]\s*shin\b/i,
  /\bshippuu?den\b/i,
  /\bsennen\s+kessen\b/i,
  /\bthousand[- ]year\s+blood\s+war\b/i,
  /\bentertainment\s+district\b/i,
  /\bswordsmith\s+village\b/i,
  /\bhashira\s+training\b/i,
  /\bmugen\s+(?:train|ressha)\b/i,
  /\bnext\s+generations?\b/i,
  /\bultra\s+romantic\b/i,
  /\bafter\s+story\b/i,
  /\balicization\b/i,
  /\bwar\s+of\s+underworld\b/i,
  // Movies / OVAs / OADs / Specials / Recaps / PVs / Mini / Chibi
  /\bthe\s+movie\b/i,
  /\bgekijouban\b/i,
  /\bmovie\s*\d+\b/i,
  /(?:[:\-–—]\s*|\s+)movie\b/i,
  /\bovas?\b/i,
  /\boads?\b/i,
  /\bspecials?\b/i,
  /\brecap\b/i,
  /\bsummary\b/i,
  /\bpicture\s+drama\b/i,
  /\bmini\s+anime\b/i,
  /\bchibi\b/i,
  /\bpreview\b/i,
  /\bpvs?\b/i,
  /\bmanner\s+eizou\b/i,
  /\bkouhen\b/i,
  /\bzenpen\b/i,
  /\bremix\b/i,
];

const SEASON_ONE_SUFFIX_RE =
  /(?:\s*[,:\-–—]\s*|\s+)(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон|\(\s*(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон|TV)\s*\))\s*$/i;

export interface TitleBearingAnime {
  titleEn?: string | null;
  titleRomaji?: string | null;
  titleUk?: string | null;
  titleRu?: string | null;
}

export interface FranchiseIdentifiableAnime {
  id: number;
  anilistId?: number | null;
  rootAnilistId?: number | null;
}

/**
 * Returns `true` if any localized title contains explicit sequel/season/part/OVA/movie markers.
 */
export function hasExplicitSequelIndicator(anime: TitleBearingAnime): boolean {
  const candidates = [
    anime.titleRomaji,
    anime.titleEn,
    anime.titleUk,
    anime.titleRu,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    for (const pattern of EXPLICIT_SEQUEL_TITLE_PATTERNS) {
      if (pattern.test(raw)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Strips trailing `"Season 1"` / `", season 1"` / `"1st Season"` / `"Сезон 1"` / `"(TV)"`
 * suffixes so root anime display strictly as the whole franchise name.
 */
export function cleanFranchiseTitle(
  title: string | null | undefined,
): string | null {
  if (typeof title !== 'string') return null;
  let cleaned = title.trim();
  if (!cleaned) return null;
  while (true) {
    const next = cleaned.replace(SEASON_ONE_SUFFIX_RE, '').trim();
    if (!next || next === cleaned) break;
    cleaned = next;
  }
  return cleaned;
}

/**
 * Produces a canonical lowercase alphanumeric key for franchise deduplication.
 */
export function normalizeFranchiseBaseTitle(
  title: string | null | undefined,
): string {
  const cleaned = cleanFranchiseTitle(title);
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .replace(/[\s:;\-–—_.,!?/()'\"`’]+/g, ' ')
    .trim();
}

/**
 * Extracts the primary franchise prefix before major subtitle delimiters (`: `, ` - `, ` — `, ` – `).
 */
export function extractFranchisePrefix(
  title: string | null | undefined,
): string {
  const cleaned = cleanFranchiseTitle(title);
  if (!cleaned) return '';
  const split = cleaned.split(/\s*(?::\s+|\s+-\s+|\s+—\s+|\s+–\s+)\s*/)[0] ?? '';
  return normalizeFranchiseBaseTitle(split);
}

/**
 * Returns a shallow copy of an anime record with trailing Season 1 / (TV) suffixes removed
 * from `titleEn`, `titleRomaji`, `titleUk`, and `titleRu`.
 */
export function cleanAnimeDisplayTitles<T extends TitleBearingAnime>(
  anime: T,
): T {
  return {
    ...anime,
    titleEn: cleanFranchiseTitle(anime.titleEn),
    titleRomaji: cleanFranchiseTitle(anime.titleRomaji),
    titleUk: cleanFranchiseTitle(anime.titleUk),
    titleRu: cleanFranchiseTitle(anime.titleRu),
  };
}

/**
 * Forgiving franchise-level equality check used across Solo Text, Image Mode, and Multiplayer.
 */
export function matchesAnimeFranchise(
  guessed: FranchiseIdentifiableAnime,
  target: FranchiseIdentifiableAnime,
): boolean {
  if (guessed.id === target.id) return true;
  if (
    guessed.anilistId != null &&
    target.anilistId != null &&
    guessed.anilistId === target.anilistId
  ) {
    return true;
  }
  if (
    guessed.rootAnilistId != null &&
    target.anilistId != null &&
    guessed.rootAnilistId === target.anilistId
  ) {
    return true;
  }
  if (
    target.rootAnilistId != null &&
    guessed.anilistId != null &&
    target.rootAnilistId === guessed.anilistId
  ) {
    return true;
  }
  if (
    guessed.rootAnilistId != null &&
    target.rootAnilistId != null &&
    guessed.rootAnilistId === target.rootAnilistId
  ) {
    return true;
  }
  return false;
}
