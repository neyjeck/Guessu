import { Logger } from '@nestjs/common';

export interface UpstreamImageResult {
  buffer: Buffer;
  contentType: string;
  resolvedUrl: string;
  strategy:
    | 'direct-no-referer'
    | 'direct-fandom-referer'
    | 'stripped-revision-no-referer'
    | 'wsrv-proxy';
}

export class UpstreamImageFetchError extends Error {
  constructor(
    message: string,
    public readonly isTransientNetworkError: boolean,
    public readonly lastStatus: number,
  ) {
    super(message);
    this.name = 'UpstreamImageFetchError';
  }
}

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UPSTREAM_IMAGE_TIMEOUT_MS = 8_000;

/**
 * Normalizes protocol-relative URLs (`//static.wikia.nocookie.net/...` -> `https://...`)
 * and trims whitespace. Returns `null` if not a valid HTTP(S) URL.
 */
export function normalizeImageUrl(rawUrl: string): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  const withProtocol = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Returns a clean Fandom base revision URL by removing `/scale-to-width-down/...`
 * (or any extra path segments / query parameters) after `/revision/latest`.
 */
export function stripFandomRevisionUrl(normalizedUrl: string): string | null {
  try {
    const parsed = new URL(normalizedUrl);
    if (!/(?:^|\.)wikia\.nocookie\.net$/i.test(parsed.hostname)) {
      return null;
    }

    const marker = '/revision/latest';
    const lowerPath = parsed.pathname.toLowerCase();
    const idx = lowerPath.indexOf(marker);
    if (idx !== -1) {
      const clean = `${parsed.origin}${parsed.pathname.slice(0, idx + marker.length)}`;
      return clean !== normalizedUrl ? clean : null;
    }

    if (parsed.search) {
      parsed.search = '';
      const clean = parsed.toString();
      return clean !== normalizedUrl ? clean : null;
    }

    return null;
  } catch {
    return null;
  }
}

function isWikiaCdnUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return /(?:^|\.)wikia\.nocookie\.net$/i.test(hostname);
  } catch {
    return false;
  }
}

function extractHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'unknown-host';
  }
}

interface SingleAttemptSuccess {
  ok: true;
  result: UpstreamImageResult;
}

interface SingleAttemptFailure {
  ok: false;
  status: number;
  host: string;
  strategy: UpstreamImageResult['strategy'];
  reason: string;
  isTransientNetworkError: boolean;
}

async function attemptImageFetch(
  url: string,
  strategy: UpstreamImageResult['strategy'],
  referer?: string,
): Promise<SingleAttemptSuccess | SingleAttemptFailure> {
  const host = extractHost(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_IMAGE_TIMEOUT_MS);

  const headers: Record<string, string> = {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  };
  if (referer) {
    headers.Referer = referer;
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        host,
        strategy,
        reason: `HTTP ${res.status}`,
        isTransientNetworkError: res.status === 429 || res.status >= 500,
      };
    }

    const rawContentType = (res.headers.get('content-type') ?? '').trim();
    const contentType = rawContentType.split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      return {
        ok: false,
        status: res.status,
        host,
        strategy,
        reason: `Invalid content-type "${rawContentType || 'none'}"`,
        isTransientNetworkError: false,
      };
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0) {
      return {
        ok: false,
        status: res.status,
        host,
        strategy,
        reason: 'Empty image payload',
        isTransientNetworkError: false,
      };
    }

    return {
      ok: true,
      result: {
        buffer,
        contentType,
        resolvedUrl: url,
        strategy,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 0,
      host,
      strategy,
      reason: msg,
      isTransientNetworkError: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resilient upstream image fetcher used by both `/api/image-game/media/:roundToken/:step`
 * and candidate pre-validation before persisting `AnimeImagePack` pools.
 *
 * Strategies:
 * - Strategy A: Direct fetch with browser headers and NO `Referer` header.
 * - Strategy B (on 403): Retry with `Referer: https://www.fandom.com/`.
 * - Strategy C (on `wikia.nocookie.net` 403/404): Retry with stripped `/revision/latest`
 *   URL (no `Referer`), then last-resort fetch via `https://wsrv.nl/?url=...&output=webp`
 *   server-side so upstream URLs are never leaked to the browser.
 */
export async function fetchUpstreamImage(
  rawUrl: string,
  logger?: Logger,
): Promise<UpstreamImageResult> {
  const normalizedUrl = normalizeImageUrl(rawUrl);
  if (!normalizedUrl) {
    const msg = `Invalid upstream image URL: "${rawUrl}"`;
    logger?.warn(msg);
    throw new UpstreamImageFetchError(msg, false, 0);
  }

  const failures: SingleAttemptFailure[] = [];

  // Strategy A: Direct fetch with browser headers and NO Referer
  const attemptA = await attemptImageFetch(normalizedUrl, 'direct-no-referer');
  if (attemptA.ok) {
    return attemptA.result;
  }
  failures.push(attemptA);

  // Strategy B: If Strategy A returned 403, retry with Fandom Referer
  let lastStatus = attemptA.status;
  if (attemptA.status === 403) {
    const attemptB = await attemptImageFetch(
      normalizedUrl,
      'direct-fandom-referer',
      'https://www.fandom.com/',
    );
    if (attemptB.ok) {
      return attemptB.result;
    }
    failures.push(attemptB);
    lastStatus = attemptB.status;
  }

  // Strategy C: For wikia.nocookie.net when blocked (403) or scaled path fails (404),
  // retry with stripped `/revision/latest` URL (no Referer) and finally wsrv.nl
  if (isWikiaCdnUrl(normalizedUrl) && (lastStatus === 403 || lastStatus === 404)) {
    const strippedUrl = stripFandomRevisionUrl(normalizedUrl);
    if (strippedUrl) {
      const attemptC1 = await attemptImageFetch(
        strippedUrl,
        'stripped-revision-no-referer',
      );
      if (attemptC1.ok) {
        return attemptC1.result;
      }
      failures.push(attemptC1);
      lastStatus = attemptC1.status;
    }

    const cleanUrl = strippedUrl ?? normalizedUrl;
    const wsrvUrl = `https://wsrv.nl/?url=${encodeURIComponent(cleanUrl)}&output=webp`;
    const attemptC2 = await attemptImageFetch(wsrvUrl, 'wsrv-proxy');
    if (attemptC2.ok) {
      return attemptC2.result;
    }
    failures.push(attemptC2);
    lastStatus = attemptC2.status;
  }

  const summary = failures
    .map(
      (f) =>
        `[strategy=${f.strategy} host=${f.host} status=${f.status || 'ERR'} reason=${f.reason}]`,
    )
    .join(' -> ');
  const errorMessage = `Upstream image fetch failed for host=${extractHost(normalizedUrl)}: ${summary}`;
  logger?.warn(errorMessage);

  const allTransient =
    failures.length > 0 && failures.every((f) => f.isTransientNetworkError);
  throw new UpstreamImageFetchError(errorMessage, allTransient, lastStatus);
}
