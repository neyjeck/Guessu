/**
 * Franchise-only title helpers shared across AnimeService, GameService, and ImageGameService:
 *  - Detects obvious season/part/sequel indicators as a defensive runtime guard
 *  - Cleans trailing "Season 1" / "1st Season" / "Сезон 1" suffixes for display
 *  - Normalizes base franchise names for search result deduplication
 */

export const EXPLICIT_SEQUEL_TITLE_PATTERNS: readonly RegExp[] = [
  /\bSeason\s*[2-9]\d*\b/i,
  /\b(?:2nd|3rd|[4-9]th|\d{2,}th)\s+Season\b/i,
  /\bFinal\s+Season\b/i,
  /\bThe\s+Final\b/i,
  /\bPart\s*[2-9]\d*\b/i,
  /\bCour\s*[2-9]\d*\b/i,
  /\b(?:2nd|3rd|[4-9]th)\s+Stage\b/i,
  /\bS[2-9]\b/i,
  /(?:^|[\s:\-–—(])Сезон\s*[2-9]\d*(?:$|[\s:\-–—)])/i,
  /(?:^|[\s:\-–—(])[2-9]\d*\s+сезон(?:$|[\s:\-–—)])/i,
  /(?:^|[\s:\-–—(])Частина\s*[2-9]\d*(?:$|[\s:\-–—)])/i,
  /(?:^|[\s:\-–—(])Часть\s*[2-9]\d*(?:$|[\s:\-–—)])/i,
];

const SEASON_ONE_SUFFIX_RE =
  /(?:\s*[:\-–—]\s*|\s+)(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон)\s*$/i;

export interface TitleBearingAnime {
  titleEn?: string | null;
  titleRomaji?: string | null;
  titleUk?: string | null;
  titleRu?: string | null;
}

/**
 * Returns `true` if any localized title contains explicit sequel/season/part markers.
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
 * Strips trailing `"Season 1"` / `"1st Season"` / `"Сезон 1"` suffixes so root anime
 * display strictly as the whole franchise name.
 */
export function cleanFranchiseTitle(
  title: string | null | undefined,
): string | null {
  if (typeof title !== 'string') return null;
  const trimmed = title.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(SEASON_ONE_SUFFIX_RE, '').trim();
  return cleaned || trimmed;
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
 * Returns a shallow copy of an anime record with trailing Season 1 suffixes removed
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
