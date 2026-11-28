#!/usr/bin/env python3
"""
3-Layer Whole-Franchise-Only Consolidation Script (`scripts/mark_all_sequels.py`).

Enforces a strict Zero-Seasons policy across the entire 30,000+ PostgreSQL `"Anime"` catalog:
  - Layer A: AniList Relations Graph (`PREQUEL`, `SEQUEL`, `PARENT`, `SIDE_STORY`, `SUMMARY`,
    `SPIN_OFF`, and recap/movie/OVA/alternative-version `ALTERNATIVE` edges) for all ranked /
    popular anime (`popularity > 0`), with polite rate-limit backoff and disk caching.
  - Layer B: Comprehensive sequel / arc / movie / OVA / OAD / special / PV / recap regex pass
    across `titleRomaji`, `titleEn`, `titleUk`, and `titleRu` for ALL 30,000+ rows.
  - Layer C: Prefix & Delimiter Franchise Grouping across ALL 30,000+ rows (grouping longer
    entries whose title starts with an existing shorter root title `len >= 6` followed by a
    franchise delimiter or sequel/arc suffix).

Uses Union-Find to consolidate each franchise into ONE clean root (`isSequel = FALSE`,
`popularity = MAX(franchise popularity)`), marks all child seasons/arcs/movies/OVAs/specials
as `isSequel = TRUE` linked via `rootAnilistId`, and purges any `AnimeImagePack` rows
belonging to `isSequel = TRUE` entries.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import sys
import time
from collections import defaultdict
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
VENV_PYTHON = ROOT_DIR / "scripts" / ".venv" / "bin" / "python"

# Auto-reexec inside `scripts/.venv` if system python lacks psycopg2 / requests
try:
    import psycopg2
    import psycopg2.extras
    import requests
except ImportError:
    if VENV_PYTHON.exists() and os.path.abspath(sys.executable) != str(VENV_PYTHON):
        os.execv(str(VENV_PYTHON), [str(VENV_PYTHON), *sys.argv])
    raise

ANILIST_GRAPHQL_URL = "https://graphql.anilist.co"
USER_AGENT = (
    "AnimeGuesserFranchiseConsolidator/4.0 "
    "(https://github.com/anime-guesser; contact@animeguesser.local)"
)
RELATIONS_CACHE_PATH = pathlib.Path("/tmp/anime_guesser_anilist_relations_cache.json")

ANILIST_RELATIONS_BATCH_QUERY = """
query ($ids: [Int]) {
  Page(page: 1, perPage: 50) {
    media(id_in: $ids, type: ANIME) {
      id
      format
      popularity
      seasonYear
      startDate {
        year
        month
        day
      }
      title {
        romaji
        english
      }
      relations {
        edges {
          relationType
          node {
            id
            type
            format
            popularity
            seasonYear
            startDate {
              year
              month
              day
            }
            title {
              romaji
              english
            }
          }
        }
      }
    }
  }
}
"""

# ---------------------------------------------------------------------------
# Layer B — Comprehensive Sequel / Arc / Extra Regex Patterns
# ---------------------------------------------------------------------------

UNCONDITIONAL_SEQUEL_PATTERNS: list[re.Pattern[str]] = [
    # Seasons / Parts / Cours / Stages / Finals (EN / RU / UK)
    re.compile(r"\bseason\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\b(?:2nd|3rd|[4-9]th|\d{2,}th)\s+season\b", re.IGNORECASE),
    re.compile(r"\bfinal\s+season\b", re.IGNORECASE),
    re.compile(r"\bthe\s+final\b", re.IGNORECASE),
    re.compile(r"\bpart\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\bcour\s*[2-9]\d*\b", re.IGNORECASE),
    re.compile(r"\b(?:2nd|3rd|[4-9]th|\d{2,}th)\s+stage\b", re.IGNORECASE),
    re.compile(r"\bs[2-9]\b", re.IGNORECASE),
    re.compile(r"(?:^|[\s:,\-–—(])сезон\s*[2-9]\d*(?:$|[\s:,\-–—)])", re.IGNORECASE),
    re.compile(r"(?:^|[\s:,\-–—(])[2-9]\d*\s*-?\s*(?:й|ий)?\s*сезон(?:$|[\s:,\-–—)])", re.IGNORECASE),
    re.compile(r"(?:^|[\s:,\-–—(])частина\s*[2-9]\d*(?:$|[\s:,\-–—)])", re.IGNORECASE),
    re.compile(r"(?:^|[\s:,\-–—(])часть\s*[2-9]\d*(?:$|[\s:,\-–—)])", re.IGNORECASE),
    re.compile(r"(?:^|[\s:,\-–—(])(?:фінал|финал)(?:$|[\s:,\-–—)!.])", re.IGNORECASE),
    # Japanese sequel / arc suffixes
    re.compile(r"-hen\b", re.IGNORECASE),
    re.compile(r"\bhen\b", re.IGNORECASE),
    re.compile(r"\bkanketsu(?:-?hen)?\b", re.IGNORECASE),
    re.compile(r"\bzoku\b", re.IGNORECASE),
    re.compile(r"[:\-–—]\s*shin\b", re.IGNORECASE),
    re.compile(r"\bshippuu?den\b", re.IGNORECASE),
    re.compile(r"\bsennen\s+kessen\b", re.IGNORECASE),
    re.compile(r"\bthousand[- ]year\s+blood\s+war\b", re.IGNORECASE),
    re.compile(r"\bentertainment\s+district\b", re.IGNORECASE),
    re.compile(r"\bswordsmith\s+village\b", re.IGNORECASE),
    re.compile(r"\bhashira\s+training\b", re.IGNORECASE),
    re.compile(r"\bmugen\s+(?:train|ressha)\b", re.IGNORECASE),
    re.compile(r"\bnext\s+generations?\b", re.IGNORECASE),
    re.compile(r"\bultra\s+romantic\b", re.IGNORECASE),
    re.compile(r"\bafter\s+story\b", re.IGNORECASE),
    re.compile(r"\balicization\b", re.IGNORECASE),
    re.compile(r"\bwar\s+of\s+underworld\b", re.IGNORECASE),
    # Movies / OVAs / OADs / Specials / Recaps / PVs / Mini / Chibi
    re.compile(r"\bthe\s+movie\b", re.IGNORECASE),
    re.compile(r"\bgekijouban\b", re.IGNORECASE),
    re.compile(r"\bmovie\s*\d+\b", re.IGNORECASE),
    re.compile(r"(?:[:\-–—]\s*|\s+)movie\b", re.IGNORECASE),
    re.compile(r"\bovas?\b", re.IGNORECASE),
    re.compile(r"\boads?\b", re.IGNORECASE),
    re.compile(r"\bspecials?\b", re.IGNORECASE),
    re.compile(r"\brecap\b", re.IGNORECASE),
    re.compile(r"\bsummary\b", re.IGNORECASE),
    re.compile(r"\bpicture\s+drama\b", re.IGNORECASE),
    re.compile(r"\bmini\s+anime\b", re.IGNORECASE),
    re.compile(r"\bchibi\b", re.IGNORECASE),
    re.compile(r"\bpreview\b", re.IGNORECASE),
    re.compile(r"\bpvs?\b", re.IGNORECASE),
    re.compile(r"\bmanner\s+eizou\b", re.IGNORECASE),
    re.compile(r"\bkouhen\b", re.IGNORECASE),
    re.compile(r"\bzenpen\b", re.IGNORECASE),
]

# Trailing / conditional sequel suffixes checked against existing base titles in DB
CONDITIONAL_SUFFIX_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"^(.*?)\s+([2-9]\d*|0)\s*$"),
    re.compile(r"^(.*?)\s+(II|III|IV|V|VI|VII)\s*$"),
    re.compile(r"^(.*?)(!!)\s*$"),
    re.compile(r"^(.*?)(')\s*$"),
    re.compile(r"^(.*?)\s*(x2)\b.*$", re.IGNORECASE),
    re.compile(r"^(.*?)\s+(2nd|3rd|[4-9]th)\b.*$", re.IGNORECASE),
    re.compile(r"^(.*?)[:\-–—\s]+(brotherhood)\b.*$", re.IGNORECASE),
]
CONDITIONAL_PREFIX_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"^\s*shin\s+(.+)$", re.IGNORECASE),
    re.compile(r"^\s*zoku\s+(.+)$", re.IGNORECASE),
]

# Clean Season 1 / (TV) display suffixes for normalization
SEASON_ONE_OR_TV_RE = re.compile(
    r"(?:\s*[,:\-–—]\s*|\s+)(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон|\(TV\))\s*$",
    re.IGNORECASE,
)

# Delimiters / keywords that indicate a child entry starting with an existing root title
FRANCHISE_FOLLOWUP_RE = re.compile(
    r"^(?:"
    r"\s*[:\-–—~/]\s*"
    r"|\s+\("
    r"|['!]"
    r"|\s*x2\b"
    r"|\s+x\s+"
    r"|\s+(?:"
    r"[0-9]+"
    r"|(?:II|III|IV|V|VI|VII)(?:\b|$)"
    r"|season\b|part\b|cour\b|stage\b|final\b|the\s+final\b|the\s+movie\b|movie\b"
    r"|ova\b|ovas\b|oad\b|oads\b|specials?\b|recap\b|summary\b|pv\b|pvs\b"
    r"|shippuu?den\b|next\b|brotherhood\b|alicization\b|after\b|ultra\b"
    r"|2nd\b|3rd\b|4th\b|5th\b|6th\b|7th\b|second\b|third\b|fourth\b"
    r"|zoku\b|shin\b|kai\b|gt\b|super\b|sd\b|gaiden\b|zero\b|r2\b|crystal\b"
    r"|chibi\b|mini\b|short\b|compact\b|narutimate\b|soyokazeden\b|modulo\b|official\b"
    r"|сезон\b|частина\b|часть\b|фінал\b|финал\b"
    r"))",
    re.IGNORECASE,
)

# Standalone non-sequel movie/OVA franchises shouldn't be broken by ALTERNATIVE edges
RECAP_OR_EXTRA_FORMATS = {"MOVIE", "OVA", "SPECIAL", "ONA"}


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


def strip_season_one(title: str | None) -> str:
    if not title:
        return ""
    cleaned = title.strip()
    while True:
        next_cleaned = SEASON_ONE_OR_TV_RE.sub("", cleaned).strip()
        if next_cleaned == cleaned or not next_cleaned:
            break
        cleaned = next_cleaned
    return cleaned


def normalize_exact_key(title: str | None) -> str:
    cleaned = strip_season_one(title)
    if not cleaned:
        return ""
    return re.sub(r"[\s:;\-–—_.,!?/()'\"`’]+", " ", cleaned.lower()).strip()


def matches_unconditional_sequel(titles: list[str]) -> bool:
    for title in titles:
        for pattern in UNCONDITIONAL_SEQUEL_PATTERNS:
            if pattern.search(title):
                return True
    return False


class UnionFind:
    def __init__(self, items: list[int]) -> None:
        self.parent: dict[int, int] = {x: x for x in items}

    def find(self, x: int) -> int:
        root = x
        while self.parent[root] != root:
            root = self.parent[root]
        while self.parent[x] != root:
            nxt = self.parent[x]
            self.parent[x] = root
            x = nxt
        return root

    def union(self, a: int, b: int) -> None:
        ra = self.find(a)
        rb = self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def load_relations_cache() -> dict[str, Any]:
    if not RELATIONS_CACHE_PATH.exists():
        return {}
    try:
        raw = json.loads(RELATIONS_CACHE_PATH.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def save_relations_cache(cache: dict[str, Any]) -> None:
    try:
        RELATIONS_CACHE_PATH.write_text(
            json.dumps(cache, ensure_ascii=False),
            encoding="utf-8",
        )
    except Exception:
        pass


def fetch_anilist_relations_batch(
    anilist_ids: list[int],
    delay_seconds: float = 0.75,
) -> dict[int, dict[str, Any]]:
    """
    Fetches AniList `relations.edges` for all given AniList IDs in batches of 50 with
    polite rate-limit backoff and persistent progress caching in `/tmp`.
    """
    raw_cache = load_relations_cache()
    result: dict[int, dict[str, Any]] = {}
    missing: list[int] = []

    for aid in anilist_ids:
        cached = raw_cache.get(str(aid))
        if isinstance(cached, dict):
            result[aid] = cached
        else:
            missing.append(aid)

    if not missing:
        print(
            f"[Layer A] Loaded all {len(result)} AniList relation graphs from cache."
        )
        return result

    print(
        f"[Layer A] Fetching AniList relations for {len(missing)} anime "
        f"({len(result)} cached, batch=50, delay={delay_seconds}s)..."
    )

    session = requests.Session()
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
    }

    batch_size = 50
    total_batches = (len(missing) + batch_size - 1) // batch_size

    try:
        for batch_idx in range(total_batches):
            chunk = missing[batch_idx * batch_size : (batch_idx + 1) * batch_size]
            media_list: list[dict[str, Any]] = []

            for attempt in range(1, 6):
                try:
                    resp = session.post(
                        ANILIST_GRAPHQL_URL,
                        json={
                            "query": ANILIST_RELATIONS_BATCH_QUERY,
                            "variables": {"ids": chunk},
                        },
                        headers=headers,
                        timeout=25,
                    )
                    if resp.status_code == 429 or resp.status_code >= 500:
                        retry_after = int(
                            resp.headers.get("Retry-After", str(8 * attempt))
                        )
                        wait_s = min(max(retry_after, 5), 70)
                        print(
                            f"[Layer A] Batch {batch_idx + 1}/{total_batches}: "
                            f"HTTP {resp.status_code} (attempt {attempt}/5). Sleeping {wait_s}s..."
                        )
                        time.sleep(wait_s)
                        continue

                    resp.raise_for_status()
                    payload = resp.json()
                    media_list = (
                        payload.get("data", {}).get("Page", {}).get("media") or []
                    )
                    break
                except requests.RequestException as exc:
                    if attempt == 5:
                        print(
                            f"[Layer A] Batch {batch_idx + 1}/{total_batches} failed: {exc}"
                        )
                    else:
                        time.sleep(3 * attempt)

            seen_in_batch: set[int] = set()
            for item in media_list:
                if not isinstance(item, dict) or not isinstance(item.get("id"), int):
                    continue
                aid = item["id"]
                seen_in_batch.add(aid)
                edges_clean: list[dict[str, Any]] = []
                for edge in (item.get("relations") or {}).get("edges") or []:
                    if not isinstance(edge, dict):
                        continue
                    node = edge.get("node") or {}
                    if str(node.get("type") or "").upper() != "ANIME":
                        continue
                    nid = node.get("id")
                    if not isinstance(nid, int):
                        continue
                    edges_clean.append(
                        {
                            "relationType": str(edge.get("relationType") or "").upper(),
                            "id": nid,
                            "format": str(node.get("format") or "").upper(),
                            "popularity": int(node.get("popularity") or 0),
                            "year": node.get("seasonYear")
                            or (node.get("startDate") or {}).get("year"),
                            "titleRomaji": (node.get("title") or {}).get("romaji"),
                            "titleEn": (node.get("title") or {}).get("english"),
                        }
                    )

                entry_obj = {
                    "id": aid,
                    "format": str(item.get("format") or "").upper(),
                    "popularity": int(item.get("popularity") or 0),
                    "year": item.get("seasonYear")
                    or (item.get("startDate") or {}).get("year"),
                    "edges": edges_clean,
                }
                result[aid] = entry_obj
                raw_cache[str(aid)] = entry_obj

            # Cache missing/deleted IDs as empty so we don't re-query them endlessly
            for aid in chunk:
                if aid not in seen_in_batch and str(aid) not in raw_cache:
                    empty_obj = {"id": aid, "format": "", "popularity": 0, "year": None, "edges": []}
                    result[aid] = empty_obj
                    raw_cache[str(aid)] = empty_obj

            if (batch_idx + 1) % 5 == 0 or (batch_idx + 1) == total_batches:
                save_relations_cache(raw_cache)
                print(
                    f"[Layer A] Progress: {batch_idx + 1}/{total_batches} batches "
                    f"({len(result)} graphs collected)"
                )

            if batch_idx + 1 < total_batches:
                time.sleep(delay_seconds)
    finally:
        save_relations_cache(raw_cache)
        session.close()

    return result


def mark_all_sequels_in_db(
    database_url: str,
    skip_anilist: bool = False,
    anilist_limit: int = 2500,
    delay_seconds: float = 0.75,
) -> tuple[int, int]:
    """
    Runs all 3 consolidation layers across the entire `"Anime"` table, updates
    `isSequel`, `rootAnilistId`, and rolled-up root `popularity`, and deletes
    stale `AnimeImagePack` rows belonging to `isSequel = TRUE` anime.
    """
    dsn = sanitize_psycopg2_dsn(database_url)
    started = time.monotonic()

    conn = psycopg2.connect(dsn)
    try:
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
                    "type",
                    "year",
                    "popularity",
                    "isSequel",
                    "rootAnilistId"
                FROM "Anime";
                """
            )
            raw_rows = cur.fetchall()

        records: dict[int, dict[str, Any]] = {}
        anilist_to_db_id: dict[int, int] = {}

        for row in raw_rows:
            (
                row_id,
                anilist_id,
                t_romaji,
                t_en,
                t_uk,
                t_ru,
                anime_type,
                year,
                pop,
                is_seq,
                root_aid,
            ) = row
            titles = [
                t.strip()
                for t in (t_romaji, t_en, t_uk, t_ru)
                if isinstance(t, str) and t.strip()
            ]
            clean_titles = [strip_season_one(t) for t in titles if strip_season_one(t)]
            records[row_id] = {
                "id": row_id,
                "anilistId": anilist_id,
                "titleRomaji": t_romaji,
                "titleEn": t_en,
                "titleUk": t_uk,
                "titleRu": t_ru,
                "titles": titles,
                "cleanTitles": clean_titles,
                "type": (anime_type or "").upper(),
                "year": int(year) if isinstance(year, int) and year > 0 else None,
                "popularity": int(pop or 0),
                "origIsSequel": bool(is_seq),
                "origRootAnilistId": root_aid,
                "regexSequel": False,
                "hasEarlierTvPrequel": False,
                "layerAParentLink": False,
            }
            if isinstance(anilist_id, int):
                anilist_to_db_id[anilist_id] = row_id

        all_ids = list(records.keys())
        uf = UnionFind(all_ids)

        # -------------------------------------------------------------------
        # LAYER B (Part 1): Unconditional Regex Classification on ALL 30k rows
        # -------------------------------------------------------------------
        unconditional_hits = 0
        for rec in records.values():
            if matches_unconditional_sequel(rec["titles"]):
                rec["regexSequel"] = True
                unconditional_hits += 1

        # Build exact normalized title index -> list of row IDs
        exact_title_index: dict[str, list[int]] = defaultdict(list)
        for rec in records.values():
            seen_keys: set[str] = set()
            for t in rec["titles"]:
                key = normalize_exact_key(t)
                if len(key) >= 2 and key not in seen_keys:
                    seen_keys.add(key)
                    exact_title_index[key].append(rec["id"])

        # -------------------------------------------------------------------
        # LAYER A: AniList Relations Graph (all ranked popularity > 0 + chains)
        # -------------------------------------------------------------------
        layer_a_edges = 0
        if not skip_anilist:
            ranked_aids = [
                rec["anilistId"]
                for rec in sorted(
                    records.values(),
                    key=lambda r: (-r["popularity"], r["id"]),
                )
                if rec["anilistId"] is not None and rec["popularity"] > 0
            ]
            if len(ranked_aids) < anilist_limit:
                extra_aids = [
                    rec["anilistId"]
                    for rec in sorted(records.values(), key=lambda r: r["id"])
                    if rec["anilistId"] is not None and rec["popularity"] == 0
                ][: max(0, anilist_limit - len(ranked_aids))]
                target_aids = ranked_aids + extra_aids
            else:
                target_aids = ranked_aids

            relations_map = fetch_anilist_relations_batch(
                target_aids, delay_seconds=delay_seconds
            )

            # Second wave: fetch any discovered PREQUEL / PARENT AniList IDs in DB
            wave2_ids: list[int] = []
            for info in relations_map.values():
                for edge in info.get("edges") or []:
                    rel_type = edge["relationType"]
                    nid = edge["id"]
                    if (
                        rel_type in ("PREQUEL", "PARENT")
                        and nid in anilist_to_db_id
                        and nid not in relations_map
                    ):
                        wave2_ids.append(nid)
            wave2_ids = list(dict.fromkeys(wave2_ids))
            if wave2_ids:
                print(
                    f"[Layer A] Fetching wave-2 prequel/parent chains for {len(wave2_ids)} IDs..."
                )
                relations_map.update(
                    fetch_anilist_relations_batch(
                        wave2_ids, delay_seconds=delay_seconds
                    )
                )

            # Apply AniList franchise relations to Union-Find
            for aid, info in relations_map.items():
                src_db_id = anilist_to_db_id.get(aid)
                if src_db_id is None:
                    continue
                src_rec = records[src_db_id]
                src_fmt = info.get("format") or src_rec["type"]
                src_year = info.get("year") or src_rec["year"]

                for edge in info.get("edges") or []:
                    rel = edge["relationType"]
                    nid = edge["id"]
                    dst_db_id = anilist_to_db_id.get(nid)
                    if dst_db_id is None or dst_db_id == src_db_id:
                        continue
                    dst_rec = records[dst_db_id]
                    dst_fmt = edge.get("format") or dst_rec["type"]
                    dst_year = edge.get("year") or dst_rec["year"]

                    if rel in ("PREQUEL", "SEQUEL", "PARENT", "SIDE_STORY", "SUMMARY"):
                        uf.union(src_db_id, dst_db_id)
                        layer_a_edges += 1
                        if rel == "PREQUEL":
                            # Only flag src as having an earlier TV prequel when dst is a TV/TV_SHORT
                            # entry that is NOT a later-released prequel movie/OVA (like Jujutsu Kaisen 0)
                            if dst_fmt in ("TV", "TV_SHORT") and (
                                dst_year is None
                                or src_year is None
                                or dst_year <= src_year
                            ):
                                src_rec["hasEarlierTvPrequel"] = True
                            if src_fmt in RECAP_OR_EXTRA_FORMATS:
                                src_rec["layerAParentLink"] = True
                        elif rel == "PARENT":
                            src_rec["layerAParentLink"] = True
                        elif rel == "SEQUEL":
                            if src_fmt in ("TV", "TV_SHORT") and (
                                src_year is None
                                or dst_year is None
                                or src_year <= dst_year
                            ):
                                dst_rec["hasEarlierTvPrequel"] = True
                        elif rel in ("SIDE_STORY", "SUMMARY"):
                            dst_rec["layerAParentLink"] = True

                    elif rel == "ALTERNATIVE":
                        # Group ALTERNATIVE when one side is clearly a recap/movie/OVA/Brotherhood
                        # or shares a normalized title prefix
                        src_is_extra = (
                            src_fmt in RECAP_OR_EXTRA_FORMATS
                            or src_rec["regexSequel"]
                            or any("brotherhood" in t.lower() for t in src_rec["titles"])
                        )
                        dst_is_extra = (
                            dst_fmt in RECAP_OR_EXTRA_FORMATS
                            or dst_rec["regexSequel"]
                            or any("brotherhood" in t.lower() for t in dst_rec["titles"])
                        )
                        if src_is_extra or dst_is_extra:
                            uf.union(src_db_id, dst_db_id)
                            layer_a_edges += 1

        # -------------------------------------------------------------------
        # LAYER B (Part 2): Conditional Trailing/Prefix Sequel Markers
        # -------------------------------------------------------------------
        conditional_hits = 0
        for rec in records.values():
            matched_base_db_id: int | None = None
            for raw_title in rec["titles"]:
                for pat in CONDITIONAL_SUFFIX_PATTERNS:
                    m = pat.match(raw_title)
                    if not m:
                        continue
                    base_part = m.group(1).strip(" :-–—,")
                    base_key = normalize_exact_key(base_part)
                    if len(base_key) < 2:
                        continue
                    candidates = [
                        cid for cid in exact_title_index.get(base_key, []) if cid != rec["id"]
                    ]
                    if candidates:
                        matched_base_db_id = candidates[0]
                        break
                if matched_base_db_id is not None:
                    break

                for pat in CONDITIONAL_PREFIX_PATTERNS:
                    m = pat.match(raw_title)
                    if not m:
                        continue
                    base_key = normalize_exact_key(m.group(1))
                    if len(base_key) < 3:
                        continue
                    candidates = [
                        cid for cid in exact_title_index.get(base_key, []) if cid != rec["id"]
                    ]
                    if candidates:
                        matched_base_db_id = candidates[0]
                        break
                if matched_base_db_id is not None:
                    break

            if matched_base_db_id is not None:
                rec["regexSequel"] = True
                uf.union(rec["id"], matched_base_db_id)
                conditional_hits += 1

        # Also union rows with identical normalized base titles (e.g. Season 1 duplicate rows)
        for key, row_ids in exact_title_index.items():
            if len(row_ids) > 1 and len(key) >= 4:
                anchor = row_ids[0]
                for other_id in row_ids[1:]:
                    uf.union(anchor, other_id)

        # -------------------------------------------------------------------
        # LAYER C: Prefix & Delimiter Franchise Grouping (ALL 30,000+ rows)
        # -------------------------------------------------------------------
        # Build lookup of clean candidate root titles (lowercased, len >= 6)
        root_title_map: dict[str, int] = {}
        # Prefer clean, popular TV entries as the representative for each lowercase title
        sorted_for_prefix = sorted(
            records.values(),
            key=lambda r: (
                1 if r["regexSequel"] else 0,
                0 if r["type"] == "TV" else (1 if r["type"] == "MOVIE" else 2),
                -r["popularity"],
                r["year"] if r["year"] is not None else 9999,
                r["id"],
            ),
        )

        # Index prefixes by their first 6 characters for O(1) candidate lookup across 30k+ rows
        prefixes_by_head6: dict[str, list[tuple[str, int]]] = defaultdict(list)
        for rec in sorted_for_prefix:
            if rec["regexSequel"]:
                continue
            for ct in rec["cleanTitles"]:
                low = ct.lower().strip()
                if len(low) < 6:
                    continue
                if low not in root_title_map:
                    root_title_map[low] = rec["id"]
                    prefixes_by_head6[low[:6]].append((low, rec["id"]))

        # Sort each bucket by prefix length ascending (shortest base franchise first)
        for head, items in prefixes_by_head6.items():
            items.sort(key=lambda pair: len(pair[0]))

        layer_c_links = 0
        for rec in records.values():
            for raw_t in rec["titles"]:
                low = raw_t.lower().strip()
                if len(low) < 7:
                    continue
                bucket = prefixes_by_head6.get(low[:6])
                if not bucket:
                    continue
                for prefix, root_db_id in bucket:
                    if len(prefix) >= len(low):
                        break
                    if root_db_id == rec["id"]:
                        continue
                    if not low.startswith(prefix):
                        continue
                    remainder = raw_t.strip()[len(prefix) :]
                    if FRANCHISE_FOLLOWUP_RE.match(remainder):
                        uf.union(root_db_id, rec["id"])
                        layer_c_links += 1
                        break

        # Also catch reverse pattern like "The Last: Naruto the Movie" / "Boruto: Naruto ..."
        # where a shorter root title appears after ": " followed by "the movie" / "next generations"
        # (already handled by Layer A for popular ones + Layer B regex for unconditional extras).

        # -------------------------------------------------------------------
        # Consolidate Components: Pick 1 Root per Franchise + Roll Up Popularity
        # -------------------------------------------------------------------
        components: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for rec in records.values():
            components[uf.find(rec["id"])].append(rec)

        def root_sort_key(r: dict[str, Any]) -> tuple[Any, ...]:
            min_clean_len = min(
                (len(ct) for ct in r["cleanTitles"]),
                default=999,
            )
            type_rank = (
                0
                if r["type"] == "TV"
                else 1
                if r["type"] == "MOVIE"
                else 2
                if r["type"] == "ONA"
                else 3
            )
            return (
                1 if r["regexSequel"] else 0,
                1 if r["hasEarlierTvPrequel"] else 0,
                1 if r["layerAParentLink"] else 0,
                type_rank,
                0 if r["anilistId"] is not None else 1,
                min_clean_len,
                r["year"] if r["year"] is not None else 9999,
                -r["popularity"],
                r["id"],
            )

        updates: list[tuple[int, bool, int | None, int]] = []
        multi_member_franchises = 0

        for members in components.values():
            if len(members) == 1:
                rec = members[0]
                is_seq = bool(rec["regexSequel"])
                next_root_aid = rec["origRootAnilistId"] if is_seq else None
                if (
                    is_seq != rec["origIsSequel"]
                    or next_root_aid != rec["origRootAnilistId"]
                ):
                    updates.append((rec["id"], is_seq, next_root_aid, rec["popularity"]))
                continue

            multi_member_franchises += 1
            members_sorted = sorted(members, key=root_sort_key)
            chosen_root = members_sorted[0]
            max_pop = max(m["popularity"] for m in members)

            # Determine franchise rootAnilistId (prefer chosen root's anilistId, else any member's)
            franchise_root_aid = chosen_root["anilistId"]
            if franchise_root_aid is None:
                for m in members_sorted[1:]:
                    if m["anilistId"] is not None:
                        franchise_root_aid = m["anilistId"]
                        break

            # If even the best member in the component is an unconditional sequel/extra
            # (e.g., orphan OVA group with no base TV series in DB), keep it marked sequel.
            root_is_sequel = bool(chosen_root["regexSequel"])
            root_next_pop = max(chosen_root["popularity"], max_pop)
            if (
                root_is_sequel != chosen_root["origIsSequel"]
                or chosen_root["origRootAnilistId"] is not None
                or root_next_pop != chosen_root["popularity"]
            ):
                updates.append(
                    (
                        chosen_root["id"],
                        root_is_sequel,
                        None,
                        root_next_pop,
                    )
                )

            for child in members_sorted[1:]:
                child_root_aid = (
                    franchise_root_aid
                    if franchise_root_aid is not None
                    else child["origRootAnilistId"]
                )
                if (
                    not child["origIsSequel"]
                    or child["origRootAnilistId"] != child_root_aid
                ):
                    updates.append(
                        (
                            child["id"],
                            True,
                            child_root_aid,
                            child["popularity"],
                        )
                    )

        # -------------------------------------------------------------------
        # Persist Updates & Purge Stale Sequel AnimeImagePack Rows
        # -------------------------------------------------------------------
        with conn:
            with conn.cursor() as cur:
                if updates:
                    psycopg2.extras.execute_values(
                        cur,
                        """
                        UPDATE "Anime" AS a
                        SET
                            "isSequel" = v."isSequel",
                            "rootAnilistId" = v."rootAnilistId",
                            "popularity" = v."popularity"
                        FROM (VALUES %s) AS v("id", "isSequel", "rootAnilistId", "popularity")
                        WHERE a."id" = v."id";
                        """,
                        updates,
                        template="(%s::int, %s::boolean, %s::int, %s::int)",
                        page_size=2000,
                    )

                cur.execute(
                    """
                    DELETE FROM "AnimeImagePack" p
                    USING "Anime" a
                    WHERE p."animeId" = a."id"
                      AND a."isSequel" = TRUE;
                    """
                )
                purged_packs = cur.rowcount

                cur.execute(
                    """
                    SELECT
                        COUNT(*),
                        COUNT(*) FILTER (WHERE "isSequel" = FALSE),
                        COUNT(*) FILTER (WHERE "isSequel" = TRUE)
                    FROM "Anime";
                    """
                )
                total_rows, total_roots, total_sequels = cur.fetchone()

        elapsed = time.monotonic() - started
        print(
            f"[MarkSequels] Completed 3-layer franchise consolidation in {elapsed:.2f}s:\n"
            f"  Layer A (AniList graph edges): {layer_a_edges}\n"
            f"  Layer B (regex hits):          unconditional={unconditional_hits}, conditional={conditional_hits}\n"
            f"  Layer C (prefix links):        {layer_c_links} (consolidated franchises={multi_member_franchises})\n"
            f"  DB updated rows:               {len(updates)}\n"
            f"  Purged sequel AnimeImagePacks: {purged_packs}\n"
            f"  Summary -> total={total_rows}, roots (isSequel=false)={total_roots}, sequels (isSequel=true)={total_sequels}"
        )
        return len(updates), int(total_sequels)
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="3-layer Whole-Franchise-Only consolidation across PostgreSQL Anime catalog"
    )
    parser.add_argument(
        "--skip-anilist",
        action="store_true",
        help="Skip Layer A AniList GraphQL fetch (run Layer B + C only)",
    )
    parser.add_argument(
        "--anilist-limit",
        type=int,
        default=2500,
        help="Minimum number of AniList-linked anime to fetch relations for (default: 2500)",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.75,
        help="Delay in seconds between AniList batch requests (default: 0.75)",
    )
    args = parser.parse_args()

    load_env_files()
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        print(
            "[MarkSequels] ERROR: DATABASE_URL is not set. Configure backend/.env or export DATABASE_URL.",
            file=sys.stderr,
        )
        sys.exit(1)

    mark_all_sequels_in_db(
        database_url=database_url,
        skip_anilist=args.skip_anilist,
        anilist_limit=max(100, args.anilist_limit),
        delay_seconds=max(0.25, args.delay),
    )


if __name__ == "__main__":
    main()
