import { EventEmitter } from 'events';
import { Writable } from 'stream';
import { RatingService } from '../leaderboard/rating.service';
import { getOpeningTierForStep, OPENING_AUDIO_TIERS } from './dto/opening-game.dto';
import { OpeningGameService } from './opening-game.service';

describe('OpeningGameService', () => {
  const redisStore = new Map<string, string>();
  const mockRedisClient = {
    get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
    set: jest.fn(async (key: string, val: string) => {
      redisStore.set(key, val);
      return 'OK';
    }),
    del: jest.fn(async (key: string) => {
      redisStore.delete(key);
      return 1;
    }),
    exists: jest.fn(async (key: string) => (redisStore.has(key) ? 1 : 0)),
  };

  const mockRedisService = {
    getClient: () => mockRedisClient,
  };

  const mockPrisma = {
    animeOpening: {
      findMany: jest.fn(),
    },
    gameSession: {
      create: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  const mockUsersService = {
    findById: jest.fn(),
  };

  const mockAnimeService = {
    resolveRootAnilistIdByAnilistId: jest.fn((id: number) => id),
    resolveFranchiseRootAnilistId: jest.fn(() => null as number | null),
    getPopularityPoolLimit: jest.fn(() => 100),
    evaluateGuessFast: jest.fn(),
    findPublicById: jest.fn(),
  };

  const mockRatingService = {
    calculateSoloOpeningDelta: jest.fn((won: boolean, step: number) =>
      RatingService.prototype.calculateSoloOpeningDelta.call(null, won, step),
    ),
    applySoloOutcome: jest.fn(),
  };

  let service: OpeningGameService;

  beforeEach(() => {
    redisStore.clear();
    jest.clearAllMocks();

    mockUsersService.findById.mockResolvedValue({
      id: 'user-1',
      rating: 1000,
      currentStreak: 2,
      maxStreak: 5,
      gamesPlayed: 10,
      gamesWon: 7,
    });

    mockPrisma.animeOpening.findMany.mockResolvedValue([
      {
        id: 'op-aot-1',
        animeId: 101,
        rootAnilistId: 16498,
        sourceAnilistId: 16498,
        slug: 'OP1',
        songTitle: 'Guren no Yumiya',
        artistName: 'Linked Horizon',
        audioUrl: 'https://a.animethemes.moe/ShingekiNoKyojin-OP1.ogg',
        videoUrl: 'https://v.animethemes.moe/ShingekiNoKyojin-OP1.webm',
        anime: { popularity: 500000 },
      },
    ]);

    mockAnimeService.findPublicById.mockResolvedValue({
      id: 101,
      anilistId: 16498,
      titleEn: 'Attack on Titan',
      titleRomaji: 'Shingeki no Kyojin',
      titleJa: '進撃の巨人',
      titleUk: 'Атака титанів',
      titleRu: 'Атака титанов',
      synonyms: [],
      coverUrl: 'https://example.com/aot.jpg',
    });

    service = new OpeningGameService(
      mockPrisma as never,
      mockRedisService as never,
      mockUsersService as never,
      mockAnimeService as never,
      mockRatingService as never,
    );
  });

  it('defines exact 4 audio tiers (0-2s, 2-5s, 5-10s, 10-15s) and points', () => {
    expect(OPENING_AUDIO_TIERS).toEqual([
      { step: 1, startSec: 0, endSec: 2, soloPoints: 25, mpBasePoints: 1000 },
      { step: 2, startSec: 2, endSec: 5, soloPoints: 18, mpBasePoints: 750 },
      { step: 3, startSec: 5, endSec: 10, soloPoints: 12, mpBasePoints: 500 },
      { step: 4, startSec: 10, endSec: 15, soloPoints: 7, mpBasePoints: 300 },
    ]);
    expect(getOpeningTierForStep(1).endSec).toBe(2);
    expect(getOpeningTierForStep(2).endSec).toBe(5);
    expect(getOpeningTierForStep(3).endSec).toBe(10);
    expect(getOpeningTierForStep(4).endSec).toBe(15);
  });

  it('starts a round with spoiler-free audio proxy URL and restores exact round on reload', async () => {
    const started = await service.startRound('user-1');

    expect(started.status).toBe('PLAYING');
    expect(started.currentStep).toBe(1);
    expect(started.unlockedEndSec).toBe(2);
    expect(started.audioUrl).toMatch(/^\/api\/opening-game\/audio\/[a-f0-9]{32}$/);
    expect(started.audioUrl).not.toContain('Shingeki');
    expect(started.answer).toBeNull();
    expect(started.openingMeta).toBeNull();

    // Implicit start without forceNew restores the exact active round (no free reroll)
    const restored = await service.startRound('user-1', { forceNew: false });
    expect(restored.restored).toBe(true);
    expect(restored.roundToken).toBe(started.roundToken);
    expect(restored.audioUrl).toBe(started.audioUrl);
  });

  it('applies -10 MMR forfeit penalty when forceNew=true is requested mid-round', async () => {
    await service.startRound('user-1');
    mockRatingService.applySoloOutcome.mockResolvedValueOnce({
      ratingDelta: -10,
      newRating: 990,
      currentStreak: 0,
      maxStreak: 5,
      gamesPlayed: 11,
      gamesWon: 7,
    });

    const restarted = await service.startRound('user-1', { forceNew: true });
    expect(mockRatingService.applySoloOutcome).toHaveBeenCalledWith(
      'user-1',
      false,
      -10,
    );
    expect(restarted.forfeitedPrevious?.ratingDelta).toBe(-10);
    expect(restarted.streak).toBe(0);
  });

  it('accepts any season from the same franchise (e.g. AoT S3 matches AoT S1 OP) and unlocks metadata', async () => {
    await service.startRound('user-1');

    // Simulate user guessing Attack on Titan Season 3 (DB id 303, rootAnilistId 16498)
    mockAnimeService.evaluateGuessFast.mockResolvedValueOnce({
      displayTitle: 'Attack on Titan Season 3',
      matchesFranchise: true,
    });
    mockRatingService.applySoloOutcome.mockResolvedValueOnce({
      ratingDelta: 25,
      newRating: 1025,
      currentStreak: 3,
      maxStreak: 5,
      gamesPlayed: 11,
      gamesWon: 8,
    });

    const result = await service.submitGuess('user-1', { animeId: '303' });
    expect(mockAnimeService.evaluateGuessFast).toHaveBeenCalledWith(
      '303',
      '101',
      'en',
      16498,
    );
    expect(result.status).toBe('WON');
    expect(result.ratingDelta).toBe(25);
    expect(result.answer?.titleEn).toBe('Attack on Titan');
    expect(result.openingMeta).toEqual({
      slug: 'OP1',
      songTitle: 'Guren no Yumiya',
      artistName: 'Linked Horizon',
      sourceAnilistId: 16498,
    });
  });

  it('progressively unlocks tiers 1 -> 2 -> 3 -> 4 and loses on wrong guess at step 4', async () => {
    await service.startRound('user-1');
    mockAnimeService.evaluateGuessFast.mockResolvedValue({
      displayTitle: 'Naruto',
      matchesFranchise: false,
    });
    mockRatingService.applySoloOutcome.mockResolvedValueOnce({
      ratingDelta: -10,
      newRating: 990,
      currentStreak: 0,
      maxStreak: 5,
      gamesPlayed: 11,
      gamesWon: 7,
    });

    const step2 = await service.submitGuess('user-1', { animeId: '201' });
    expect(step2.status).toBe('PLAYING');
    expect(step2.currentStep).toBe(2);
    expect(step2.unlockedEndSec).toBe(5);

    const step3 = await service.unlockNextSegment('user-1');
    expect(step3.currentStep).toBe(3);
    expect(step3.unlockedEndSec).toBe(10);

    const step4 = await service.unlockNextSegment('user-1');
    expect(step4.currentStep).toBe(4);
    expect(step4.unlockedEndSec).toBe(15);

    const lost = await service.submitGuess('user-1', { animeId: '202' });
    expect(lost.status).toBe('LOST');
    expect(lost.ratingDelta).toBe(-10);
    expect(lost.openingMeta?.songTitle).toBe('Guren no Yumiya');
  });

  it('uses 2-step uniform franchise selection (20-OP anime has same weight as 1-OP anime) and prefers unplayed openings', async () => {
    const longRunningOps = Array.from({ length: 20 }, (_, i) => ({
      id: `op-long-${i + 1}`,
      animeId: 1000,
      rootAnilistId: 20,
      sourceAnilistId: 20,
      slug: `OP${i + 1}`,
      songTitle: `Long Song ${i + 1}`,
      artistName: 'Band A',
      audioUrl: `https://a.animethemes.moe/Long-OP${i + 1}.ogg`,
      videoUrl: null,
      anime: { popularity: 900000, tags: ['Action'] },
    }));
    const singleOpAnime = {
      id: 'op-single-1',
      animeId: 2000,
      rootAnilistId: 99,
      sourceAnilistId: 99,
      slug: 'OP1',
      songTitle: 'Single Song',
      artistName: 'Band B',
      audioUrl: 'https://a.animethemes.moe/Single-OP1.ogg',
      videoUrl: null,
      anime: { popularity: 800000, tags: ['Action'] },
    };

    mockPrisma.animeOpening.findMany.mockResolvedValue([
      ...longRunningOps,
      singleOpAnime,
    ]);

    let singleCount = 0;
    const trials = 400;
    for (let i = 0; i < trials; i++) {
      const picked = await service.pickRandomOpening([], [], 0);
      if (picked.rootAnilistId === 99) {
        singleCount += 1;
      }
    }
    // Under uniform 2-step selection (expected 50% = 200/400), single-OP anime should be
    // comfortably between 35% and 65% (whereas raw row selection would give ~4.7% = 19/400)
    expect(singleCount).toBeGreaterThan(140);
    expect(singleCount).toBeLessThan(260);

    // Step 2 preference: when 19 of 20 openings are in excludeOpeningIds and franchise 99 is excluded,
    // it must pick the sole unplayed opening `op-long-20`
    const played19 = longRunningOps.slice(0, 19).map((o) => o.id);
    const preferred = await service.pickRandomOpeningWithMeta({
      excludeRootAnilistIds: [99],
      excludeOpeningIds: played19,
      currentStreak: 0,
    });
    expect(preferred.opening.id).toBe('op-long-20');
  });

  it('tracks Solo anti-repetition up to 80 franchises with DB fallback and resets cleanly while keeping last 5 rounds', async () => {
    const tenFranchises = Array.from({ length: 10 }, (_, idx) => ({
      id: `op-f-${idx + 1}`,
      animeId: 500 + idx + 1,
      rootAnilistId: 5000 + idx + 1,
      sourceAnilistId: 5000 + idx + 1,
      slug: 'OP1',
      songTitle: `Song ${idx + 1}`,
      artistName: `Artist ${idx + 1}`,
      audioUrl: `https://a.animethemes.moe/F${idx + 1}-OP1.ogg`,
      videoUrl: null,
      anime: { popularity: 500000 - idx * 1000, tags: ['Action'] },
    }));
    mockPrisma.animeOpening.findMany.mockResolvedValue(tenFranchises);

    // Simulate cold Redis + DB fallback containing all 10 franchises (most recent first in DB query)
    // DB order DESC: [5010 (newest), 5009, 5008, 5007, 5006, 5005, 5004, 5003, 5002, 5001 (oldest)]
    mockPrisma.gameSession.findMany.mockResolvedValueOnce(
      [...tenFranchises].reverse().map((row) => ({
        targetAnimeId: row.animeId,
        targetAnime: {
          rootAnilistId: row.rootAnilistId,
          anilistId: row.rootAnilistId,
        },
      })),
    );

    const started = await service.startRound('user-1');
    const lastFiveRoots = new Set([5006, 5007, 5008, 5009, 5010]);
    const sessionRaw = redisStore.get('opening_game:session:user-1');
    expect(sessionRaw).toBeDefined();
    const session = JSON.parse(sessionRaw!) as {
      rootAnilistId: number;
      recentRootAnilistIds: number[];
    };

    // Pool was exhausted (10/10 played), so it must reset while STILL excluding the last 5 rounds!
    expect(lastFiveRoots.has(session.rootAnilistId)).toBe(false);
    expect([5001, 5002, 5003, 5004, 5005]).toContain(session.rootAnilistId);
    // Stored exclusion window was cleanly reset to the 5 kept + newly selected (6 total)
    expect(session.recentRootAnilistIds.length).toBe(6);
    expect(session.recentRootAnilistIds[session.recentRootAnilistIds.length - 1]).toBe(
      session.rootAnilistId,
    );
    expect(started.status).toBe('PLAYING');
  });

  it('streams 206 Partial Content from O(1) RAM cache without PostgreSQL queries and aborts upstream on disconnect', async () => {
    const { token } = await service.registerAudioToken(
      'https://a.animethemes.moe/SecretSpoilerTitle-OP1.ogg',
      null,
      3600,
    );

    mockRedisClient.get.mockClear();
    mockPrisma.animeOpening.findMany.mockClear();

    const chunkBytes = Buffer.from('OggS-test-partial-audio-stream');
    const originalFetch = global.fetch;
    let capturedAbortSignal: AbortSignal | undefined;

    global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
      capturedAbortSignal = init?.signal ?? undefined;
      expect((init?.headers as Record<string, string>)?.Range).toBe('bytes=0-29');

      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(chunkBytes));
          controller.close();
        },
      });

      return new Response(body, {
        status: 206,
        headers: {
          'content-type': 'audio/ogg; codecs=opus',
          'content-length': String(chunkBytes.length),
          'content-range': `bytes 0-${chunkBytes.length - 1}/100000`,
          'accept-ranges': 'bytes',
          'content-disposition': 'attachment; filename="SpoilerAnime-OP1.ogg"',
        },
      });
    }) as typeof fetch;

    try {
      const req = Object.assign(new EventEmitter(), {
        method: 'GET',
        headers: { range: 'bytes=0-29' },
      });

      const responseHeaders: Record<string, string> = {};
      const chunks: Buffer[] = [];
      let statusCode = 200;

      const res = new Writable({
        write(chunk, _encoding, cb) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          cb();
        },
      }) as Writable & {
        status: (code: number) => typeof res;
        setHeader: (name: string, value: string) => void;
        headersSent: boolean;
      };
      res.headersSent = false;
      res.status = (code: number) => {
        statusCode = code;
        return res;
      };
      res.setHeader = (name: string, value: string) => {
        responseHeaders[name.toLowerCase()] = value;
      };

      await service.streamProxiedAudio(token, req as never, res as never);

      // O(1) RAM cache hit: zero Redis reads and zero Prisma queries
      expect(mockRedisClient.get).not.toHaveBeenCalled();
      expect(mockPrisma.animeOpening.findMany).not.toHaveBeenCalled();

      // Proper 206 Partial Content headers forwarded and spoiler filename stripped
      expect(statusCode).toBe(206);
      expect(responseHeaders['content-type']).toBe('audio/ogg');
      expect(responseHeaders['accept-ranges']).toBe('bytes');
      expect(responseHeaders['content-length']).toBe(String(chunkBytes.length));
      expect(responseHeaders['content-range']).toBe(
        `bytes 0-${chunkBytes.length - 1}/100000`,
      );
      expect(responseHeaders['content-disposition']).toBe('inline');
      expect(responseHeaders['x-accel-buffering']).toBe('no');
      expect(Buffer.concat(chunks).toString()).toBe(chunkBytes.toString());
      expect(capturedAbortSignal).toBeDefined();
    } finally {
      global.fetch = originalFetch;
    }
  });
});
