#!/usr/bin/env python3
"""
Full-Catalog Sequel / Season Marker Script (`scripts/mark_all_sequels.py`).

Scans EVERY row in the PostgreSQL `"Anime"` table (30,000+ entries) and sets
`"isSequel" = TRUE` for any entry whose `titleRomaji`, `titleEn`, `titleUk`, or
`titleRu` matches season/part/sequel indicators:
  - Explicit patterns (case-insensitive):
    Season 2+, 2nd/3rd/4th+ Season, Final Season, The Final, Part 2+, Cour 2+,
    2nd/3rd+ Stage, S2-S9, Сезон 2+, 2+ сезон, Частина 2+, Часть 2+
  - Trailing Roman numerals (`II`, `III`, `IV`, `V`, `VI`) or trailing sequel
    numbers (`2`-`9`) when a matching base title exists elsewhere in `"Anime"`.

Also populates missing `rootAnilistId` links whenever a matching root franchise
row with an `anilistId` is found by normalized base title.
"""

from __future__ import annotations

import os
import pathlib
import re
import sys
import time
from collections import defaultdict
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import psycopg2
import psycopg2.extras

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent

# Explicit season / part / sequel indicators (case-insensitive)
EXPLICIT_SEQUEL_PATTERNS = [
    re.compile(r"\bSeason\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\b(?:2nd|3rd|[4-9]th|\d{2,}th)\s+Season\b", re.IGNORECASE),
    re.compile(r"\bFinal\s+Season\b", re.IGNORECASE),
    re.compile(r"\bThe\s+Final\b", re.IGNORECASE),
    re.compile(r"\bPart\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\bCour\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\b(?:2nd|3rd|[4-9]th)\s+Stage\b", re.IGNORECASE),
    re.compile(r"\bS[2-9]\b", re.IGNORECASE),
    re.compile(r"\bСезон\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\b[2-9]\d*\s+сезон\b", re.IGNORECASE),
    re.compile(r"\bЧастина\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\bЧасть\s*[2-9]\d*\b", re.IGNORECASE),
]

# Trailing Roman numerals or sequel numbers checked against existing base titles
TRAILING_ROMAN_RE = re.compile(r"^(.*?)(?:\s+(II|III|IV|V|VI))\s*$", re.IGNORECASE)
TRAILING_NUMBER_RE = re.compile(r"^(.*?)(?:\s+([2-9]))\s*$")

# Trailing "Season 1" / "1st Season" / "Сезон 1" suffix stripped when normalizing base titles
SEASON_ONE_SUFFIX_RE = re.compile(
    r"(?:\s*[:\-–—]\s*|\s+)(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон)\s*$",
    re.IGNORECASE,
)

# Used to strip explicit sequel suffixes when resolving rootAnilistId by base title
STRIP_EXPLICIT_SUFFIX_RE = re.compile(
    r"(?:\s*[:\-–—]\s*|\s+)(?:"
    r"Season\s*[2-9]\d*|"
    r"(?:2nd|3rd|[4-9]th|\d{2,}th)\s+Season|"
    r"Final\s+Season|"
    r"The\s+Final|"
    r"Part\s*[2-9]\d*|"
    r"Cour\s*[2-9]\d*|"
    r"(?:2nd|3rd|[4-9]th)\s+Stage|"
    r"S[2-9]\b|"
    r"Сезон\s*[2-9]\d*|"
    r"[2-9]\d*\s+сезон|"
    r"Частина\s*[2-9]\d*|"
    r"Часть\s*[2-9]\d*"
    r").*$",
    re.IGNORECASE,
)


def load_env_files() -> None:
    """Loads environment variables from `.env` and `backend/.env`."""
    try:
        from dotenv import load_dotenv  # type: ignore

        load_dotenv(ROOT_DIR / ".env")
        load_dotenv(ROOT_DIR / "backend" / ".env")
        return
    except ImportError:
        pass

    for env_path in (ROOT_DIR / ".env", ROOT_DIR / "backend" / ".env"):
        if not env_path.exists():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


def sanitize_psycopg2_dsn(database_url: str) -> str:
    """Strips Prisma-specific `?schema=public` URI query parameters unsupported by psycopg2."""
    parsed = urlparse(database_url)
    if not parsed.query:
        return database_url
    filtered_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k != "schema"
    ]
    return urlunparse(parsed._replace(query=urlencode(filtered_params)))


def normalize_base_title(title: str | None) -> str:
    """Normalizes a title for base-franchise lookup (strips Season 1 suffix and punctuation)."""
    if not title:
        return ""
    cleaned = SEASON_ONE_SUFFIX_RE.sub("", title.strip()).strip()
    cleaned = re.sub(r"[\s:;\-–—_.,!?/()'\"`’]+", " ", cleaned.lower()).strip()
    return cleaned


def matches_explicit_sequel_title(titles: list[str]) -> bool:
    """Returns True if any localized title matches explicit season/part/sequel indicators."""
    for title in titles:
        for pattern in EXPLICIT_SEQUEL_PATTERNS:
            if pattern.search(title):
                return True
    return False


def mark_all_sequels_in_db(database_url: str) -> tuple[int, int]:
    """
    Scans the entire `"Anime"` table, marks all sequel/season entries with
    `"isSequel" = TRUE`, and links missing `"rootAnilistId"` values where possible.

    Returns `(newly_marked_count, total_sequels_count)`.
    """
    dsn = sanitize_psycopg2_dsn(database_url)
    started = time.monotonic()

    conn = psycopg2.connect(dsn)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        "id",
                        "anilistId",
                        "titleRomaji",
                        "titleEn",
                        "titleUk",
                        "titleRu",
                        "isSequel",
                        "rootAnilistId",
                        "popularity"
                    FROM "Anime";
                    """
                )
                rows = cur.fetchall()

                # Index every normalized title -> list of (id, anilistId, isSequel, popularity)
                title_index: dict[str, list[tuple[int, int | None, bool, int]]] = defaultdict(list)
                for row in rows:
                    row_id, anilist_id, t_romaji, t_en, t_uk, t_ru, is_seq, _root_id, pop = row
                    seen_norms: set[str] = set()
                    for raw_t in (t_romaji, t_en, t_uk, t_ru):
                        norm = normalize_base_title(raw_t)
                        if len(norm) >= 2 and norm not in seen_norms:
                            seen_norms.add(norm)
                            title_index[norm].append(
                                (row_id, anilist_id, bool(is_seq), int(pop or 0))
                            )

                def find_matching_base_row(
                    base_norm: str, self_id: int
                ) -> tuple[bool, int | None]:
                    candidates = title_index.get(base_norm)
                    if not candidates:
                        return False, None
                    others = [c for c in candidates if c[0] != self_id]
                    if not others:
                        return False, None
                    # Prefer non-sequel rows with highest popularity and an anilistId
                    others.sort(
                        key=lambda c: (
                            0 if not c[2] else 1,
                            0 if c[1] is not None else 1,
                            -c[3],
                            c[0],
                        )
                    )
                    return True, others[0][1]

                updates: list[tuple[int, int | None]] = []
                explicit_hits = 0
                trailing_hits = 0

                for row in rows:
                    row_id, _anilist_id, t_romaji, t_en, t_uk, t_ru, is_seq, root_id, _pop = row
                    titles = [
                        t.strip()
                        for t in (t_romaji, t_en, t_uk, t_ru)
                        if isinstance(t, str) and t.strip()
                    ]
                    if not titles:
                        continue

                    matched_explicit = matches_explicit_sequel_title(titles)
                    matched_trailing = False
                    resolved_root_id: int | None = root_id

                    if matched_explicit:
                        if resolved_root_id is None:
                            for t in titles:
                                stripped = STRIP_EXPLICIT_SUFFIX_RE.sub("", t).strip()
                                base_norm = normalize_base_title(stripped)
                                if len(base_norm) >= 2:
                                    found, candidate_root = find_matching_base_row(
                                        base_norm, row_id
                                    )
                                    if found and candidate_root is not None:
                                        resolved_root_id = candidate_root
                                        break
                    else:
                        for t in titles:
                            m = TRAILING_ROMAN_RE.match(t) or TRAILING_NUMBER_RE.match(t)
                            if not m:
                                continue
                            base_part = m.group(1).strip(" :-–—")
                            base_norm = normalize_base_title(base_part)
                            if len(base_norm) < 2:
                                continue
                            found, candidate_root = find_matching_base_row(
                                base_norm, row_id
                            )
                            if found:
                                matched_trailing = True
                                if resolved_root_id is None and candidate_root is not None:
                                    resolved_root_id = candidate_root
                                break

                    should_be_sequel = matched_explicit or matched_trailing
                    if should_be_sequel:
                        if not is_seq or (root_id is None and resolved_root_id is not None):
                            updates.append((row_id, resolved_root_id))
                            if not is_seq:
                                if matched_explicit:
                                    explicit_hits += 1
                                else:
                                    trailing_hits += 1

                if updates:
                    psycopg2.extras.execute_values(
                        cur,
                        """
                        UPDATE "Anime" AS a
                        SET
                            "isSequel" = TRUE,
                            "rootAnilistId" = COALESCE(a."rootAnilistId", v."rootAnilistId")
                        FROM (VALUES %s) AS v("id", "rootAnilistId")
                        WHERE a."id" = v."id";
                        """,
                        updates,
                        template="(%s::int, %s::int)",
                        page_size=2000,
                    )

                cur.execute(
                    """
                    SELECT
                        COUNT(*),
                        COUNT(*) FILTER (WHERE "isSequel" = TRUE),
                        COUNT(*) FILTER (WHERE "isSequel" = FALSE)
                    FROM "Anime";
                    """
                )
                total_rows, total_sequels, total_roots = cur.fetchone()

        elapsed = time.monotonic() - started
        newly_marked = explicit_hits + trailing_hits
        print(
            f"[MarkSequels] Scanned {total_rows} anime in {elapsed:.2f}s -> "
            f"newly_marked={newly_marked} (explicit={explicit_hits}, trailing_numeral={trailing_hits}), "
            f"updated_rows={len(updates)}, total_sequels={total_sequels}, root_franchises={total_roots}"
        )
        return newly_marked, total_sequels
    finally:
        conn.close()


def main() -> None:
    load_env_files()
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        print(
            "[MarkSequels] ERROR: DATABASE_URL is not set. Configure backend/.env or export DATABASE_URL.",
            file=sys.stderr,
        )
        sys.exit(1)

    mark_all_sequels_in_db(database_url)


if __name__ == "__main__":
    main()
