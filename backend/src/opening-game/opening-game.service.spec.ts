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
    },
  };

  const mockUsersService = {
    findById: jest.fn(),
  };

  const mockAnimeService = {
    resolveRootAnilistIdByAnilistId: jest.fn((id: number) => id),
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
});
