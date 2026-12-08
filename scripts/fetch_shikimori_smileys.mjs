#!/usr/bin/env node
/**
 * Repeatable asset sync script for official Shikimori smileys.
 *
 * Fetches `/api/constants/smileys` from shikimori.io (fallback: shikimori.one)
 * with `User-Agent: Guessu/1.0`, downloads every smiley image into
 * `frontend/public/smileys/`, validates that each file is a real image (not an
 * HTML error page), and regenerates `frontend/src/data/shikimoriSmileys.ts`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_SMILEYS_DIR = path.join(ROOT_DIR, 'frontend', 'public', 'smileys');
const OUTPUT_TS_FILE = path.join(
  ROOT_DIR,
  'frontend',
  'src',
  'data',
  'shikimoriSmileys.ts',
);

const BASE_HOSTS = ['https://shikimori.io', 'https://shikimori.one'];
const USER_AGENT = 'Guessu/1.0';
const CONCURRENCY = 5;

function isValidImageBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return false;
  // GIF87a / GIF89a
  const head6 = buf.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return true;
  // PNG
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return true;
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // WebP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  // SVG
  const textHead = buf.subarray(0, 256).toString('utf8').trimStart();
  if (textHead.startsWith('<svg') || textHead.startsWith('<?xml')) {
    return !textHead.toLowerCase().includes('<html');
  }
  return false;
}

async function fetchWithFallback(relativePath, { asJson = false } = {}) {
  let lastError = null;
  for (const host of BASE_HOSTS) {
    const url = relativePath.startsWith('http')
      ? relativePath
      : `${host}${relativePath.startsWith('/') ? '' : '/'}${relativePath}`;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: asJson ? 'application/json' : 'image/*,*/*;q=0.8',
          },
          redirect: 'follow',
        });
        if (res.status === 429) {
          const retryAfter =
            Number(res.headers.get('retry-after')) || attempt * 1.5;
          await new Promise((r) => setTimeout(r, retryAfter * 1000));
          continue;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} for ${url}`);
        }
        if (asJson) {
          const data = await res.json();
          return { data, host };
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (!isValidImageBuffer(buf)) {
          throw new Error(
            `Non-image response (${buf.length} bytes) for ${url}`,
          );
        }
        return { data: buf, host };
      } catch (err) {
        lastError = err;
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, attempt * 400));
        }
      }
    }
  }
  throw lastError ?? new Error(`Failed to fetch ${relativePath}`);
}

/**
 * Produces a deterministic, filesystem-safe, collision-free filename
 * from a Shikimori smiley remote path (which may contain `:`, `(`, `)`, `!`, `+`, spaces).
 */
function buildSafeFilename(rawPath, usedFilenames) {
  const withoutQuery = rawPath.split('?')[0].split('#')[0];
  let decodedBase = path.basename(withoutQuery);
  try {
    decodedBase = decodeURIComponent(decodedBase);
  } catch {
    // Keep raw basename if malformed percent-encoding
  }

  const ext = path.extname(decodedBase).toLowerCase() || '.gif';
  const stem = decodedBase.slice(0, decodedBase.length - ext.length);

  // Strip wrapping colons for standard :name: smileys (e.g. ":shock2:" -> "shock2")
  const unwrapped =
    stem.startsWith(':') && stem.endsWith(':') && stem.length > 2
      ? stem.slice(1, -1)
      : stem;

  let slug = unwrapped
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, (ch) => {
      const map = {
        ':': 'colon',
        '(': 'lparen',
        ')': 'rparen',
        '!': 'excl',
        '+': 'plus',
        '-': 'dash',
        ';': 'semi',
        '/': 'slash',
        '=': 'eq',
      };
      return map[ch] ? `_${map[ch]}_` : `_x${ch.charCodeAt(0).toString(16)}_`;
    })
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!slug) {
    slug = 'smiley';
  }

  let candidate = `${slug}${ext}`;
  const lowerCandidate = candidate.toLowerCase();
  if (
    usedFilenames.has(lowerCandidate) &&
    usedFilenames.get(lowerCandidate) !== rawPath
  ) {
    const hash = crypto
      .createHash('sha1')
      .update(rawPath)
      .digest('hex')
      .slice(0, 6);
    candidate = `${slug}_${hash}${ext}`;
  }
  usedFilenames.set(candidate.toLowerCase(), rawPath);
  return candidate;
}

async function runPool(items, concurrency, worker) {
  const queue = [...items];
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (queue.length > 0) {
        const item = queue.shift();
        if (item !== undefined) {
          await worker(item);
        }
      }
    },
  );
  await Promise.all(workers);
}

async function main() {
  console.log('Fetching Shikimori smiley definitions...');
  const { data: rawList, host } = await fetchWithFallback(
    '/api/constants/smileys',
    { asJson: true },
  );

  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new Error('Unexpected response from Shikimori smileys endpoint.');
  }

  console.log(`Loaded ${rawList.length} smiley entries from ${host}.`);

  // Clean existing smileys dir to avoid stale files on re-sync
  await fs.rm(PUBLIC_SMILEYS_DIR, { recursive: true, force: true });
  await fs.mkdir(PUBLIC_SMILEYS_DIR, { recursive: true });
  await fs.mkdir(path.dirname(OUTPUT_TS_FILE), { recursive: true });

  const pathToFilename = new Map(); // remotePath -> local filename
  const usedFilenames = new Map(); // lowercase filename -> remotePath
  const entries = []; // { bbcode, filename }

  for (const item of rawList) {
    if (
      !item ||
      typeof item.bbcode !== 'string' ||
      typeof item.path !== 'string'
    ) {
      continue;
    }
    const bbcode = item.bbcode.trim();
    if (!bbcode) continue;

    let filename = pathToFilename.get(item.path);
    if (!filename) {
      filename = buildSafeFilename(item.path, usedFilenames);
      pathToFilename.set(item.path, filename);
    }
    entries.push({ bbcode, filename });
  }

  const downloadTasks = [...pathToFilename.entries()]; // [remotePath, filename]
  console.log(
    `Downloading ${downloadTasks.length} unique smiley image files...`,
  );
  let downloaded = 0;
  let failed = 0;
  const succeededFiles = new Set();

  await runPool(downloadTasks, CONCURRENCY, async ([remotePath, filename]) => {
    try {
      const { data: buf } = await fetchWithFallback(remotePath, {
        asJson: false,
      });
      const targetPath = path.join(PUBLIC_SMILEYS_DIR, filename);
      await fs.writeFile(targetPath, buf);
      succeededFiles.add(filename);
      downloaded += 1;
    } catch (err) {
      failed += 1;
      console.error(`Failed to download ${remotePath}: ${err.message}`);
    }
  });

  console.log(
    `Downloaded ${downloaded}/${downloadTasks.length} verified image assets (${failed} failed).`,
  );

  const mapEntries = entries
    .filter((e) => succeededFiles.has(e.filename))
    .sort((a, b) => a.bbcode.localeCompare(b.bbcode));

  const lines = [
    '// Auto-generated by scripts/fetch_shikimori_smileys.mjs',
    `// Source: ${host}/api/constants/smileys (${mapEntries.length} smileys)`,
    '',
    'export const SHIKIMORI_SMILEYS: Readonly<Record<string, string>> = {',
    ...mapEntries.map(
      ({ bbcode, filename }) =>
        `  ${JSON.stringify(bbcode)}: ${JSON.stringify(`/smileys/${filename}`)},`,
    ),
    '};',
    '',
    'export type ShikimoriSmileyCode = keyof typeof SHIKIMORI_SMILEYS;',
    '',
  ];

  await fs.writeFile(OUTPUT_TS_FILE, lines.join('\n'), 'utf8');
  console.log(
    `Generated ${path.relative(ROOT_DIR, OUTPUT_TS_FILE)} with ${mapEntries.length} mappings.`,
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
