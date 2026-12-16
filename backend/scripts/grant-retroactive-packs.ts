/**
 * Safe, Strictly One-Time Retroactive Pack Grant Script
 *
 * Rewards existing players (`retroPacksGranted = false`) with randomly rolled
 * collectible packs based on their historical total wins (`User.gamesWon`),
 * reusing the exact same mutually-exclusive drop rates as `PackDropService`.
 *
 * Designed for low-RAM (1 GB) production environments:
 * - Processes users in keyset cursor-paginated batches of 50 (`id > lastUserId`).
 * - Accumulates per-user hits in a bounded map (<= 10 entries) and commits
 *   everything for a user inside ONE atomic `prisma.$transaction` guarded by
 *   `UPDATE User SET retroPacksGranted = true WHERE id = ? AND retroPacksGranted = false`.
 *
 * Usage:
 *   npm run packs:grant-retro               # Dry-run (default, zero DB writes)
 *   npm run packs:grant-retro -- --dry-run  # Explicit dry-run
 *   npm run packs:grant-retro -- --apply    # Live execution (commits to DB)
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { CardType, PackTier, PrismaClient } from '@prisma/client';
import {
  PACK_DROP_ROLL_RANGE,
  PACK_TIER_ORDER,
  resolvePackTierFromRoll,
  resolvePackTypeFromRoll,
} from '../src/cards/cards.constants';

const BATCH_SIZE = 50;
const TOP_SAMPLE_LIMIT = 10;

interface CliOptions {
  apply: boolean;
  help: boolean;
}

interface PackAccumulationEntry {
  tier: PackTier;
  packType: CardType;
  quantity: number;
}

interface UserRollSummary {
  userId: string;
  username: string;
  gamesWon: number;
  totalPacks: number;
  byTier: Record<PackTier, number>;
}

interface TierTotals {
  anime: number;
  character: number;
  total: number;
}

function loadEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../../.env'),
  ];

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

function parseArgs(argv: string[]): CliOptions {
  let hasApply = false;
  let hasDryRun = false;
  let help = false;

  for (const arg of argv) {
    if (arg === '--apply') {
      hasApply = true;
    } else if (arg === '--dry-run') {
      hasDryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      throw new Error(
        `Unknown argument "${arg}". Supported flags: --dry-run (default), --apply, --help`,
      );
    }
  }

  if (hasApply && hasDryRun) {
    throw new Error('Cannot pass both --dry-run and --apply at the same time.');
  }

  return { apply: hasApply, help };
}

function printUsage(): void {
  console.log(
    [
      'Usage: node dist/scripts/grant-retroactive-packs.js [--dry-run | --apply]',
      '',
      'Options:',
      '  --dry-run   Simulate rolls and print summary stats without writing to the DB (default).',
      '  --apply     Grant rolled packs and mark retroPacksGranted = true atomically per user.',
      '  -h, --help  Show this help message.',
    ].join('\n'),
  );
}

function createEmptyTierCounts(): Record<PackTier, number> {
  return {
    [PackTier.COMMON]: 0,
    [PackTier.SILVER]: 0,
    [PackTier.GOLD]: 0,
    [PackTier.DIAMOND]: 0,
    [PackTier.JADE]: 0,
  };
}

function createEmptyTierTotals(): Record<PackTier, TierTotals> {
  return {
    [PackTier.COMMON]: { anime: 0, character: 0, total: 0 },
    [PackTier.SILVER]: { anime: 0, character: 0, total: 0 },
    [PackTier.GOLD]: { anime: 0, character: 0, total: 0 },
    [PackTier.DIAMOND]: { anime: 0, character: 0, total: 0 },
    [PackTier.JADE]: { anime: 0, character: 0, total: 0 },
  };
}

/**
 * Simulates `wins` independent pack drop rolls using the shared probability
 * helper (`resolvePackTierFromRoll`) and 50/50 `ANIME`/`CHARACTER` roll.
 * Returns a compact map keyed by `${tier}:${packType}` (at most 10 entries).
 */
function rollRetroactivePacksForWins(
  wins: number,
): Map<string, PackAccumulationEntry> {
  const accumulated = new Map<string, PackAccumulationEntry>();
  if (wins <= 0) {
    return accumulated;
  }

  for (let i = 0; i < wins; i += 1) {
    const roll = crypto.randomInt(0, PACK_DROP_ROLL_RANGE);
    const tier = resolvePackTierFromRoll(roll);
    if (!tier) {
      continue;
    }

    const packType = resolvePackTypeFromRoll(crypto.randomInt(0, 2));
    const key = `${tier}:${packType}`;
    const existing = accumulated.get(key);
    if (existing) {
      existing.quantity += 1;
    } else {
      accumulated.set(key, { tier, packType, quantity: 1 });
    }
  }

  return accumulated;
}

/**
 * Maintains a bounded top-N list in O(1) memory, ordered by:
 *   1. `totalPacks` descending
 *   2. `gamesWon` descending
 *   3. `username` ascending
 */
function insertIntoTopUsers(
  topUsers: UserRollSummary[],
  candidate: UserRollSummary,
  limit: number,
): void {
  topUsers.push(candidate);
  topUsers.sort((a, b) => {
    if (b.totalPacks !== a.totalPacks) return b.totalPacks - a.totalPacks;
    if (b.gamesWon !== a.gamesWon) return b.gamesWon - a.gamesWon;
    return a.username.localeCompare(b.username);
  });
  if (topUsers.length > limit) {
    topUsers.length = limit;
  }
}

async function applyGrantForUser(
  prisma: PrismaClient,
  userId: string,
  packEntries: PackAccumulationEntry[],
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // Atomic one-time guard prevents double-grants even under concurrent runs.
    const claimed = await tx.user.updateMany({
      where: {
        id: userId,
        retroPacksGranted: false,
      },
      data: {
        retroPacksGranted: true,
      },
    });

    if (claimed.count === 0) {
      return false;
    }

    for (const entry of packEntries) {
      await tx.userPack.upsert({
        where: {
          userId_tier_packType: {
            userId,
            tier: entry.tier,
            packType: entry.packType,
          },
        },
        create: {
          userId,
          tier: entry.tier,
          packType: entry.packType,
          quantity: entry.quantity,
        },
        update: {
          quantity: { increment: entry.quantity },
        },
      });
    }

    return true;
  });
}

function printSummaryReport(params: {
  apply: boolean;
  eligibleUsersCount: number;
  usersWithWinsCount: number;
  usersWithZeroWinsCount: number;
  usersSkippedConcurrent: number;
  totalWinsSimulated: number;
  totalPacksAwarded: number;
  tierTotals: Record<PackTier, TierTotals>;
  topUsers: UserRollSummary[];
  durationMs: number;
}): void {
  const {
    apply,
    eligibleUsersCount,
    usersWithWinsCount,
    usersWithZeroWinsCount,
    usersSkippedConcurrent,
    totalWinsSimulated,
    totalPacksAwarded,
    tierTotals,
    topUsers,
    durationMs,
  } = params;

  const modeLabel = apply
    ? 'APPLY (LIVE DATABASE WRITES COMMITTED)'
    : 'DRY RUN (SIMULATION ONLY — NO DATABASE WRITES)';

  console.log('');
  console.log('==============================================================');
  console.log(`Retroactive Pack Grant Summary — ${modeLabel}`);
  console.log('==============================================================');
  console.log(`Eligible users processed : ${eligibleUsersCount}`);
  console.log(`  - With wins (> 0)      : ${usersWithWinsCount}`);
  console.log(`  - With zero wins (<=0) : ${usersWithZeroWinsCount}`);
  if (usersSkippedConcurrent > 0) {
    console.log(`  - Skipped (already set): ${usersSkippedConcurrent}`);
  }
  console.log(`Total wins simulated     : ${totalWinsSimulated}`);
  console.log(`Total packs ${apply ? 'granted' : 'rolled '}      : ${totalPacksAwarded}`);
  const dropRatePct =
    totalWinsSimulated > 0
      ? ((totalPacksAwarded / totalWinsSimulated) * 100).toFixed(2)
      : '0.00';
  console.log(`Observed drop rate       : ${dropRatePct}% (expected ~35.40%)`);
  console.log(`Elapsed time             : ${(durationMs / 1000).toFixed(2)}s`);
  console.log('');
  console.log('Packs Breakdown by Tier & Type:');
  console.log(
    `${'TIER'.padEnd(10)} | ${'ANIME'.padStart(8)} | ${'CHARACTER'.padStart(10)} | ${'TOTAL'.padStart(8)}`,
  );
  console.log('-----------+----------+------------+---------');

  let totalAnime = 0;
  let totalCharacter = 0;
  for (const tier of PACK_TIER_ORDER) {
    const row = tierTotals[tier];
    totalAnime += row.anime;
    totalCharacter += row.character;
    console.log(
      `${tier.padEnd(10)} | ${String(row.anime).padStart(8)} | ${String(row.character).padStart(10)} | ${String(row.total).padStart(8)}`,
    );
  }
  console.log('-----------+----------+------------+---------');
  console.log(
    `${'TOTAL'.padEnd(10)} | ${String(totalAnime).padStart(8)} | ${String(totalCharacter).padStart(10)} | ${String(totalPacksAwarded).padStart(8)}`,
  );

  console.log('');
  console.log(`Sample Top ${TOP_SAMPLE_LIMIT} Users:`);
  if (topUsers.length === 0) {
    console.log('  (no eligible users found)');
  } else {
    console.log(
      `${'#'.padStart(2)} | ${'USERNAME'.padEnd(22)} | ${'WINS'.padStart(6)} | ${'PACKS'.padStart(6)} | COM / SIL / GLD / DIA / JAD`,
    );
    console.log(
      '---+------------------------+--------+--------+-----------------------------',
    );
    topUsers.forEach((user, index) => {
      const name =
        user.username.length > 22
          ? `${user.username.slice(0, 21)}…`
          : user.username;
      const tierLine = [
        String(user.byTier[PackTier.COMMON]).padStart(3),
        String(user.byTier[PackTier.SILVER]).padStart(3),
        String(user.byTier[PackTier.GOLD]).padStart(3),
        String(user.byTier[PackTier.DIAMOND]).padStart(3),
        String(user.byTier[PackTier.JADE]).padStart(3),
      ].join(' / ');
      console.log(
        `${String(index + 1).padStart(2)} | ${name.padEnd(22)} | ${String(user.gamesWon).padStart(6)} | ${String(user.totalPacks).padStart(6)} | ${tierLine}`,
      );
    });
  }

  console.log('==============================================================');
  if (!apply) {
    console.log(
      'Dry-run complete. Re-run with `--apply` to commit pack grants to the database.',
    );
  } else {
    console.log(
      'Apply complete. All processed users are now marked retroPacksGranted = true.',
    );
  }
}

async function main(): Promise<void> {
  loadEnvFiles();

  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }

  const startedAt = Date.now();
  const prisma = new PrismaClient();

  let eligibleUsersCount = 0;
  let usersWithWinsCount = 0;
  let usersWithZeroWinsCount = 0;
  let usersSkippedConcurrent = 0;
  let totalWinsSimulated = 0;
  let totalPacksAwarded = 0;
  const tierTotals = createEmptyTierTotals();
  const topUsers: UserRollSummary[] = [];

  try {
    console.log(
      `[retro-packs] Starting in ${options.apply ? 'APPLY' : 'DRY-RUN'} mode (batch size: ${BATCH_SIZE})...`,
    );

    let lastUserId: string | undefined;
    let batchNumber = 0;

    while (true) {
      const users = await prisma.user.findMany({
        where: {
          retroPacksGranted: false,
          ...(lastUserId ? { id: { gt: lastUserId } } : {}),
        },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        select: {
          id: true,
          username: true,
          gamesWon: true,
        },
      });

      if (users.length === 0) {
        break;
      }

      batchNumber += 1;

      for (const user of users) {
        lastUserId = user.id;
        const wins = Math.max(0, user.gamesWon);

        if (wins <= 0) {
          if (options.apply) {
            const committed = await applyGrantForUser(prisma, user.id, []);
            if (!committed) {
              usersSkippedConcurrent += 1;
              continue;
            }
          }
          eligibleUsersCount += 1;
          usersWithZeroWinsCount += 1;
          insertIntoTopUsers(
            topUsers,
            {
              userId: user.id,
              username: user.username,
              gamesWon: 0,
              totalPacks: 0,
              byTier: createEmptyTierCounts(),
            },
            TOP_SAMPLE_LIMIT,
          );
          continue;
        }

        const rolledMap = rollRetroactivePacksForWins(wins);
        const packEntries = Array.from(rolledMap.values());

        if (options.apply) {
          const committed = await applyGrantForUser(
            prisma,
            user.id,
            packEntries,
          );
          if (!committed) {
            usersSkippedConcurrent += 1;
            continue;
          }
        }

        eligibleUsersCount += 1;
        usersWithWinsCount += 1;
        totalWinsSimulated += wins;

        const userByTier = createEmptyTierCounts();
        let userTotalPacks = 0;

        for (const entry of packEntries) {
          userByTier[entry.tier] += entry.quantity;
          userTotalPacks += entry.quantity;
          totalPacksAwarded += entry.quantity;

          const tierStat = tierTotals[entry.tier];
          tierStat.total += entry.quantity;
          if (entry.packType === CardType.ANIME) {
            tierStat.anime += entry.quantity;
          } else {
            tierStat.character += entry.quantity;
          }
        }

        insertIntoTopUsers(
          topUsers,
          {
            userId: user.id,
            username: user.username,
            gamesWon: wins,
            totalPacks: userTotalPacks,
            byTier: userByTier,
          },
          TOP_SAMPLE_LIMIT,
        );
      }

      console.log(
        `[retro-packs] Processed batch #${batchNumber} (${users.length} users, cumulative eligible: ${eligibleUsersCount})`,
      );

      if (users.length < BATCH_SIZE) {
        break;
      }
    }

    printSummaryReport({
      apply: options.apply,
      eligibleUsersCount,
      usersWithWinsCount,
      usersWithZeroWinsCount,
      usersSkippedConcurrent,
      totalWinsSimulated,
      totalPacksAwarded,
      tierTotals,
      topUsers,
      durationMs: Date.now() - startedAt,
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(
    `[retro-packs] Fatal error: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exitCode = 1;
});
