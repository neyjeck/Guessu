import React, { useEffect, useId, useRef, useState } from 'react';
import { Film, Loader2, Search, X } from 'lucide-react';
import { apiClient } from '../api/client';
import { AppLanguage, useLanguage } from '../context/LanguageContext';

export interface AnimeSearchResultItem {
  id: number;
  anilistId: number | null;
  titleEn: string | null;
  titleRomaji: string | null;
  titleJa: string | null;
  titleUk: string | null;
  titleRu: string | null;
  synonyms?: string[];
  coverUrl: string | null;
  type?: string | null;
  year?: number | null;
}

interface AnimeAutocompleteInputProps {
  onSelect?: (anime: AnimeSearchResultItem) => void;
  onClear?: () => void;
  onSubmitSelection?: () => void;
  inputRef?: React.MutableRefObject<HTMLInputElement | null>;
  placeholder?: string;
  disabled?: boolean;
  dropdownDirection?: 'down' | 'up';
  inputId?: string;
}

const MAX_CLIENT_CACHE_ENTRIES = 60;
const SEARCH_DEBOUNCE_MS = 90;
const SEARCH_RESULT_LIMIT = 12;

// Shared in-memory LRU cache (last 60 queries) for 0ms backspacing & repeat typing
const clientSearchCache = new Map<string, AnimeSearchResultItem[]>();

function getCachedSearchResults(
  cacheKey: string,
): AnimeSearchResultItem[] | undefined {
  const hit = clientSearchCache.get(cacheKey);
  if (!hit) return undefined;
  // Refresh LRU recency
  clientSearchCache.delete(cacheKey);
  clientSearchCache.set(cacheKey, hit);
  return hit;
}

function setCachedSearchResults(
  cacheKey: string,
  items: AnimeSearchResultItem[],
): void {
  if (clientSearchCache.has(cacheKey)) {
    clientSearchCache.delete(cacheKey);
  } else if (clientSearchCache.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const oldestKey = clientSearchCache.keys().next().value;
    if (oldestKey !== undefined) {
      clientSearchCache.delete(oldestKey);
    }
  }
  clientSearchCache.set(cacheKey, items);
}

/**
 * Splits `text` around case-insensitive occurrences of `highlight` and wraps
 * matched substrings in `<mark className="autocomplete-highlight">`.
 */
function renderHighlightedText(text: string, highlight: string): React.ReactNode {
  const trimmed = highlight.trim();
  if (!trimmed || trimmed.length < 2) {
    return text;
  }

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);

  if (parts.length === 1) {
    return text;
  }

  const lowerNeedle = trimmed.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerNeedle ? (
      <mark key={idx} className="autocomplete-highlight">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

const SEASON_ONE_SUFFIX_RE =
  /(?:\s*[,:\-–—]\s*|\s+)(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон|\(\s*(?:Season\s*1|1st\s+Season|Сезон\s*1|1(?:-й|-ий)?\s+сезон|TV)\s*\))\s*$/i;

function cleanFranchiseDisplayTitle(title: string): string {
  const trimmed = title.trim();
  const cleaned = trimmed.replace(SEASON_ONE_SUFFIX_RE, '').trim();
  return cleaned || trimmed;
}

/**
 * Selects the primary display title and up to two localized subtitle lines
 * based on the active UI language and which field matched the user's query.
 */
function resolveDisplayTitles(
  item: AnimeSearchResultItem,
  lang: AppLanguage,
  query: string,
): { primary: string; subtitles: string[] } {
  const qLower = query.trim().toLowerCase();

  const preferredByLang: Record<AppLanguage, Array<string | null | undefined>> = {
    uk: [item.titleUk, item.titleEn, item.titleRomaji, item.titleRu, item.titleJa],
    en: [item.titleEn, item.titleRomaji, item.titleUk, item.titleRu, item.titleJa],
    ru: [item.titleRu, item.titleEn, item.titleRomaji, item.titleUk, item.titleJa],
  };

  const orderedCandidates = preferredByLang[lang]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => cleanFranchiseDisplayTitle(v));

  const primary = orderedCandidates[0] ?? item.titleRomaji ?? item.titleEn ?? 'Unknown';

  const allDistinct = Array.from(
    new Set([
      ...orderedCandidates,
      ...(item.synonyms ?? []).filter((s) => s.trim().length > 0),
    ]),
  ).filter((t) => t.toLowerCase() !== primary.toLowerCase());

  // Prioritize subtitles that directly contain the typed query substring
  const matchingSubtitles = allDistinct.filter((t) =>
    t.toLowerCase().includes(qLower),
  );
  const otherSubtitles = allDistinct.filter(
    (t) => !t.toLowerCase().includes(qLower),
  );

  const subtitles = [...matchingSubtitles, ...otherSubtitles].slice(0, 2);
  return { primary, subtitles };
}

export function AnimeAutocompleteInput({
  onSelect,
  onClear,
  onSubmitSelection,
  inputRef: externalInputRef,
  placeholder,
  disabled = false,
  dropdownDirection = 'down',
  inputId,
}: AnimeAutocompleteInputProps) {
  const { lang, t } = useLanguage();
  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const resolvedInputId = inputId ?? `${generatedId}-input`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const skipNextSearchRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const assignInputRef = (node: HTMLInputElement | null) => {
    internalInputRef.current = node;
    if (externalInputRef) {
      externalInputRef.current = node;
    }
  };

  const [query, setQuery] = useState('');
  const [selectedAnime, setSelectedAnime] =
    useState<AnimeSearchResultItem | null>(null);
  const [selectedTitle, setSelectedTitle] = useState('');
  const [results, setResults] = useState<AnimeSearchResultItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const cancelPendingSearch = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  // Close dropdown when clicking or tapping outside
  useEffect(() => {
    const handlePointerDownOutside = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () =>
      document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, []);

  // Instant LRU cache hit (0ms) or 90ms debounced search with AbortController
  useEffect(() => {
    cancelPendingSearch();

    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (selectedAnime && trimmed === selectedTitle) {
      return;
    }

    if (trimmed.length < 2) {
      setResults([]);
      setIsLoading(false);
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = getCachedSearchResults(cacheKey);
    if (cached) {
      setResults(cached);
      setIsLoading(false);
      setIsOpen(true);
      setActiveIndex(cached.length > 0 ? 0 : -1);
      return;
    }

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    debounceTimerRef.current = window.setTimeout(async () => {
      debounceTimerRef.current = null;
      setIsLoading(true);
      try {
        const response = await apiClient.get<AnimeSearchResultItem[]>(
          '/anime/search',
          {
            params: { q: trimmed, limit: SEARCH_RESULT_LIMIT },
            signal: abortController.signal,
          },
        );
        if (abortController.signal.aborted) {
          return;
        }
        setCachedSearchResults(cacheKey, response.data);
        setResults(response.data);
        setIsOpen(true);
        setActiveIndex(response.data.length > 0 ? 0 : -1);
      } catch {
        if (!abortController.signal.aborted) {
          setResults([]);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelPendingSearch();
    };
  }, [query, selectedAnime, selectedTitle]);

  // Keep keyboard-highlighted option scrolled into view
  useEffect(() => {
    if (!isOpen || activeIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.children[activeIndex] as
      | HTMLElement
      | undefined;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const handleSelect = (item: AnimeSearchResultItem) => {
    cancelPendingSearch();
    const { primary } = resolveDisplayTitles(item, lang, query);
    skipNextSearchRef.current = true;
    setSelectedAnime(item);
    setSelectedTitle(primary.trim());
    setQuery(primary);
    setResults([]);
    setIsLoading(false);
    setIsOpen(false);
    setActiveIndex(-1);
    onSelect?.(item);
    // Keep input focused so pressing Enter immediately submits purely via keyboard
    internalInputRef.current?.focus({ preventScroll: true });
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    skipNextSearchRef.current = false;
    if (selectedAnime !== null) {
      setSelectedAnime(null);
      setSelectedTitle('');
      onClear?.();
    }
    setQuery(event.target.value);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      !isOpen &&
      !selectedAnime &&
      results.length > 0 &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      setIsOpen(true);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) return;
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (event.key === 'Enter') {
      if (isOpen && results.length > 0) {
        event.preventDefault();
        const target = results[activeIndex >= 0 ? activeIndex : 0];
        if (target) {
          handleSelect(target);
        }
      } else if (selectedAnime && onSubmitSelection) {
        event.preventDefault();
        onSubmitSelection();
      }
    } else if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
    }
  };

  const clearInput = () => {
    cancelPendingSearch();
    skipNextSearchRef.current = false;
    setSelectedAnime(null);
    setSelectedTitle('');
    setQuery('');
    setResults([]);
    setIsLoading(false);
    setIsOpen(false);
    setActiveIndex(-1);
    onClear?.();
    internalInputRef.current?.focus();
  };

  return (
    <div
      className={`autocomplete-container ${dropdownDirection === 'up' ? 'direction-up' : 'direction-down'}`}
      ref={containerRef}
    >
      <div className="search-box">
        {isLoading ? (
          <Loader2 size={16} strokeWidth={1.75} className="spin-icon" />
        ) : (
          <Search size={16} strokeWidth={1.75} />
        )}
        <input
          ref={assignInputRef}
          id={resolvedInputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && activeIndex >= 0
              ? `${listboxId}-option-${activeIndex}`
              : undefined
          }
          disabled={disabled}
          value={query}
          onChange={handleInputChange}
          onFocus={() => {
            if (!selectedAnime && query.trim().length >= 2 && results.length > 0) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder ?? t.searchPlaceholder}
          autoComplete="off"
        />
        {query.length > 0 && (
          <button
            type="button"
            className="autocomplete-clear-btn"
            onClick={clearInput}
            aria-label={t.imgSearchClearAria}
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        )}
      </div>

      {isOpen && query.trim().length >= 2 && (
        <div
          className={`autocomplete-dropdown ${dropdownDirection === 'up' ? 'dropdown-up' : 'dropdown-down'}`}
        >
          {results.length > 0 ? (
            <>
              <ul
                ref={listRef}
                id={listboxId}
                role="listbox"
                className="autocomplete-list"
              >
                {results.map((item, idx) => {
                  const { primary, subtitles } = resolveDisplayTitles(
                    item,
                    lang,
                    query,
                  );
                  const isActive = idx === activeIndex;

                  return (
                    <li
                      key={item.id}
                      id={`${listboxId}-option-${idx}`}
                      role="option"
                      aria-selected={isActive}
                      className={`autocomplete-option ${isActive ? 'active' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        // Prevent input blur so first click/tap always registers cleanly
                        e.preventDefault();
                      }}
                      onClick={() => handleSelect(item)}
                    >
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt={primary}
                          referrerPolicy="no-referrer"
                          className="autocomplete-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span
                          className="autocomplete-cover autocomplete-cover-fallback"
                          aria-hidden="true"
                        >
                          <Film size={14} strokeWidth={1.75} />
                        </span>
                      )}
                      <div className="autocomplete-titles">
                        <div className="autocomplete-primary-title">
                          {renderHighlightedText(primary, query)}
                        </div>
                        {subtitles.length > 0 && (
                          <div className="autocomplete-subtitles">
                            {subtitles.map((sub, subIdx) => (
                              <span key={subIdx} className="autocomplete-subtitle-chip">
                                {renderHighlightedText(sub, query)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="autocomplete-footer">{t.keyboardHint}</div>
            </>
          ) : (
            !isLoading && (
              <div className="autocomplete-empty">{t.noResults}</div>
            )
          )}
        </div>
      )}
    </div>
  );
}
