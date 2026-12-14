import { BadRequestException } from '@nestjs/common';
import type { Server } from 'socket.io';
import { AiClueService } from '../ai/ai-clue.service';
import { AnimeEnrichmentService } from '../anime/anime-enrichment.service';
import { AnimeService } from '../anime/anime.service';
import { PackDropService } from '../cards/pack-drop.service';
import { ImageSourceService } from '../image-game/image-source.service';
import { RatingService } from '../leaderboard/rating.service';
import { OpeningGameService } from '../opening-game/opening-game.service';
import { PresenceService } from '../presence/presence.service';
import { RedisService } from '../redis/redis.service';
import { MultiplayerService } from './multiplayer.service';
import type { MultiplayerLobby } from './multiplayer.types';

describe('MultiplayerService (unanimous skip votes, verdict payload, clueLang sync)', () => {
  let service: MultiplayerService;
  let redisStore: Map<string, string>;
  let emittedEvents: Array<{ room: string; event: string; payload: unknown }>;
  let animeService: {
    findPublicById: jest.Mock;
    evaluateGuessFast: jest.Mock;
    getRandomAnime: jest.Mock;
    resolveFranchiseRootAnilistId: jest.Mock;
    resolveRootAnilistIdByAnilistId: jest.Mock;
  };
  let openingGameService: {
    pickRandomOpeningWithMeta: jest.Mock;
    registerAudioToken: jest.Mock;
  };
  let aiClueService: { generateClues: jest.Mock };
  let animeEnrichmentService: { ensureEnriched: jest.Mock };

  const sampleAnime = {
    id: 101,
    anilistId: 16498,
    titleEn: 'Attack on Titan',
    titleRomaji: 'Shingeki no Kyojin',
    titleJa: '進撃の巨人',
    titleUk: 'Атака титанів',
    titleRu: 'Атака титанов',
    synonyms: ['AoT'],
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/aot.jpg',
    type: 'TV',
    year: 2013,
    isSequel: false,
    rootAnilistId: 16498,
  };

  const sampleClues = [
    { step: 1, difficulty: 'HARD' as const, text: 'Перша українська підказка про високі стіни.' },
    { step: 2, difficulty: 'HARD' as const, text: 'Друга українська підказка про спорядження.' },
    { step: 3, difficulty: 'MEDIUM' as const, text: 'Третя українська підказка про розвідкорпус.' },
    { step: 4, difficulty: 'MEDIUM' as const, text: 'Четверта українська підказка про підвал.' },
    { step: 5, difficulty: 'EASY' as const, text: 'Пʼята українська підказка про Ерена і Мікасу.' },
    { step: 6, difficulty: 'EASY' as const, text: 'Шоста українська фінальна підказка.' },
  ];

  const createPlayingLobby = (
    playerCount: number,
    overrides: Partial<MultiplayerLobby> = {},
  ): MultiplayerLobby => {
    const players = Array.from({ length: playerCount }, (_, idx) => ({
      userId: `u${idx + 1}`,
      nickname: `Player${idx + 1}`,
      avatarUrl: null,
      score: 0,
      roundsWon: 0,
      connected: true,
    }));

    return {
      code: 'ROOM55',
      hostId: 'u1',
      status: 'PLAYING',
      settings: {
        mode: 'text',
        imageCategory: 'characters',
        roundsCount: 5,
        stepTimeSec: 15,
        maxPlayers: 8,
        language: 'uk',
      },
      players,
      currentRound: 1,
      usedAnimeIds: ['101'],
      roundState: {
        roundToken: 'tok-abc123',
        targetAnimeId: '101',
        targetAnilistId: 16498,
        clueLang: 'uk',
        currentStep: 1,
        totalSteps: 6,
        stepStartedAt: Date.now(),
        stepEndsAt: Date.now() + 15_000,
        nextStepVotes: [],
        solvedUserIds: [],
        winnerUserId: null,
        winner: null,
        targetAnime: null,
        clues: sampleClues,
      },
      createdAt: Date.now(),
      ...overrides,
    };
  };

  beforeEach(() => {
    redisStore = new Map<string, string>();
    emittedEvents = [];

    const redisClient = {
      get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
      set: jest.fn(async (key: string, val: string) => {
        redisStore.set(key, val);
        return 'OK';
      }),
      del: jest.fn(async (key: string) => {
        redisStore.delete(key);
        return 1;
      }),
    };

    const redisService = {
      getClient: () => redisClient,
    } as unknown as RedisService;

    animeService = {
      findPublicById: jest.fn(async () => sampleAnime),
      evaluateGuessFast: jest.fn(async (guessedId: string, targetId: string) => ({
        displayTitle: 'Атака титанів',
        matchesFranchise: guessedId === targetId,
      })),
      getRandomAnime: jest.fn(async () => sampleAnime),
      resolveFranchiseRootAnilistId: jest.fn(() => null),
      resolveRootAnilistIdByAnilistId: jest.fn((id: number) => id),
    };

    openingGameService = {
      pickRandomOpeningWithMeta: jest.fn(),
      registerAudioToken: jest.fn(async () => ({
        token: 'aabbccdd11223344556677889900aabb',
        proxyUrl: '/api/opening-game/audio/aabbccdd11223344556677889900aabb',
      })),
    };

    animeEnrichmentService = {
      ensureEnriched: jest.fn(async () => sampleAnime),
    };

    aiClueService = {
      generateClues: jest.fn(async () => ({
        hard: [sampleClues[0].text, sampleClues[1].text],
        medium: [sampleClues[2].text, sampleClues[3].text],
        easy: [sampleClues[4].text, sampleClues[5].text],
        isFallback: false,
        provider: 'groq',
      })),
    };

    const presenceService = {
      emitToUser: jest.fn(),
      isOnline: jest.fn(() => false),
    } as unknown as PresenceService;

    const imageSourceService = {} as unknown as ImageSourceService;
    const ratingService = {} as unknown as RatingService;

    service = new MultiplayerService(
      redisService,
      animeService as unknown as AnimeService,
      animeEnrichmentService as unknown as AnimeEnrichmentService,
      aiClueService as unknown as AiClueService,
      imageSourceService,
      presenceService,
      ratingService,
      openingGameService as unknown as OpeningGameService,
    );

    const mockServer = {
      to: jest.fn((room: string) => ({
        emit: jest.fn((event: string, payload: unknown) => {
          emittedEvents.push({ room, event, payload });
        }),
      })),
      in: jest.fn(() => ({
        socketsLeave: jest.fn(),
      })),
    } as unknown as Server;

    service.setServer(mockServer);
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  const seedLobby = (lobby: MultiplayerLobby) => {
    redisStore.set(`lobby:${lobby.code}`, JSON.stringify(lobby));
    for (const p of lobby.players) {
      redisStore.set(`lobby:user:${p.userId}`, lobby.code);
    }
  };

  it('requires unanimous votes (5/5) from all connected unguessed players before advancing', async () => {
    const lobby = createPlayingLobby(5);
    seedLobby(lobby);

    // 4 out of 5 vote -> must NOT advance
    for (let i = 1; i <= 4; i++) {
      const res = await service.voteNextStep(`u${i}`, 'ROOM55');
      expect(res.votesCount).toBe(i);
      expect(res.votesRequired).toBe(5);
      expect(res.count).toBe(i);
      expect(res.required).toBe(5);
    }

    // Duplicate vote from u1 must NOT advance or double-count
    const dup = await service.voteNextStep('u1', 'ROOM55');
    expect(dup.votesCount).toBe(4);
    expect(dup.votesRequired).toBe(5);

    const storedBeforeFifth = JSON.parse(redisStore.get('lobby:ROOM55')!) as MultiplayerLobby;
    expect(storedBeforeFifth.roundState?.currentStep).toBe(1);

    // 5th player votes -> reaches 5/5, advances to step 2, resets votes to 0/5
    const fifth = await service.voteNextStep('u5', 'ROOM55');
    expect(fifth.votesCount).toBe(5);
    expect(fifth.votesRequired).toBe(5);

    const storedAfterFifth = JSON.parse(redisStore.get('lobby:ROOM55')!) as MultiplayerLobby;
    expect(storedAfterFifth.roundState?.currentStep).toBe(2);
    expect(storedAfterFifth.roundState?.nextStepVotes).toEqual([]);

    const stepEvent = emittedEvents.find((e) => e.event === 'lobby:step-unlocked');
    expect(stepEvent).toBeDefined();
    expect((stepEvent?.payload as { currentStep: number; votesRequired: number }).currentStep).toBe(2);
    expect((stepEvent?.payload as { votesRequired: number }).votesRequired).toBe(5);
  });

  it('excludes already-solved players from required votes (4/4 when 1 of 5 solved) and blocks solved player from voting', async () => {
    const lobby = createPlayingLobby(5);
    lobby.roundState!.solvedUserIds = ['u1'];
    seedLobby(lobby);

    expect(service.getRequiredNextStepVotes(lobby)).toBe(4);

    await expect(service.voteNextStep('u1', 'ROOM55')).rejects.toThrow(
      BadRequestException,
    );

    await service.voteNextStep('u2', 'ROOM55');
    await service.voteNextStep('u3', 'ROOM55');
    const third = await service.voteNextStep('u4', 'ROOM55');
    expect(third.votesCount).toBe(3);
    expect(third.votesRequired).toBe(4);

    // 4th unguessed player votes -> advances immediately
    await service.voteNextStep('u5', 'ROOM55');
    const updated = JSON.parse(redisStore.get('lobby:ROOM55')!) as MultiplayerLobby;
    expect(updated.roundState?.currentStep).toBe(2);
  });

  it('dynamically recalculates threshold on disconnect and auto-advances immediately when remaining votes meet threshold', async () => {
    const lobby = createPlayingLobby(5);
    seedLobby(lobby);

    await service.voteNextStep('u1', 'ROOM55');
    await service.voteNextStep('u2', 'ROOM55');
    await service.voteNextStep('u3', 'ROOM55');
    await service.voteNextStep('u4', 'ROOM55');

    // u5 (who has not voted) disconnects -> threshold drops 5 -> 4, 4/4 triggers immediate advance!
    await service.handlePlayerDisconnected('u5');

    const updated = JSON.parse(redisStore.get('lobby:ROOM55')!) as MultiplayerLobby;
    expect(updated.roundState?.currentStep).toBe(2);
    expect(updated.roundState?.nextStepVotes).toEqual([]);
  });

  it('prunes disconnected voter so disconnecting a voter does NOT falsely auto-advance', async () => {
    const lobby = createPlayingLobby(5);
    seedLobby(lobby);

    await service.voteNextStep('u1', 'ROOM55');
    await service.voteNextStep('u2', 'ROOM55');
    await service.voteNextStep('u3', 'ROOM55');
    await service.voteNextStep('u4', 'ROOM55');

    // u4 (who DID vote) disconnects -> valid votes become 3/4, must NOT advance
    await service.handlePlayerDisconnected('u4');

    const updated = JSON.parse(redisStore.get('lobby:ROOM55')!) as MultiplayerLobby;
    expect(updated.roundState?.currentStep).toBe(1);
    expect(updated.roundState?.nextStepVotes).toEqual(['u1', 'u2', 'u3']);

    const lastVoteEvent = [...emittedEvents]
      .reverse()
      .find((e) => e.event === 'lobby:next-step-votes');
    expect(lastVoteEvent?.payload).toMatchObject({
      votesCount: 3,
      votesRequired: 4,
    });
  });

  it.each([1, 4, 6])(
    'attaches full targetAnime/answer on clue step %i in submitGuess, lobby:round-ended, and reconnect lobby:state',
    async (step) => {
      const lobby = createPlayingLobby(3);
      lobby.roundState!.currentStep = step;
      seedLobby(lobby);

      const result = await service.submitGuess('u2', '101', 'ROOM55');
      expect(result.correct).toBe(true);
      if (result.correct) {
        expect(result.targetAnime).toMatchObject({
          id: '101',
          titleRomaji: 'Shingeki no Kyojin',
          titleEn: 'Attack on Titan',
          titleUk: 'Атака титанів',
          titleRu: 'Атака титанов',
          coverUrl: sampleAnime.coverUrl,
        });
        expect(result.answer).toEqual(result.targetAnime);
      }

      const roundEnded = emittedEvents.find((e) => e.event === 'lobby:round-ended');
      expect(roundEnded).toBeDefined();
      expect((roundEnded?.payload as { targetAnime: { titleUk: string; coverUrl: string } }).targetAnime).toMatchObject({
        titleUk: 'Атака титанів',
        coverUrl: sampleAnime.coverUrl,
      });

      const reconnected = await service.reconnectUserToActiveLobby({
        userId: 'u3',
        nickname: 'Player3',
        avatarUrl: null,
      });
      expect(reconnected?.roundState?.clueLang).toBe('uk');
      expect(reconnected?.roundState?.clues).toEqual(sampleClues);
      expect(reconnected?.roundState?.targetAnime).toMatchObject({
        id: '101',
        titleUk: 'Атака титанів',
        coverUrl: sampleAnime.coverUrl,
      });
    },
  );

  it('hides openingMeta while PLAYING, scores opening mode with tier base + speed bonus, and reveals openingMeta on round end', async () => {
    const lobby = createPlayingLobby(2);
    lobby.settings.mode = 'opening';
    lobby.settings.stepTimeSec = 12;
    lobby.roundState = {
      roundToken: 'openingtok123456',
      targetAnimeId: '101',
      targetAnilistId: 16498,
      targetRootAnilistId: 16498,
      clueLang: 'uk',
      currentStep: 2,
      totalSteps: 4,
      stepStartedAt: Date.now() - 2_000,
      stepEndsAt: Date.now() + 10_000,
      nextStepVotes: [],
      solvedUserIds: [],
      winnerUserId: null,
      winner: null,
      opening: {
        audioToken: 'deadbeef1234567890abcdef12345678',
        audioUrl: '/api/opening-game/audio/deadbeef1234567890abcdef12345678',
        slug: 'OP1',
        songTitle: 'Guren no Yumiya',
        artistName: 'Linked Horizon',
        sourceAnilistId: 16498,
      },
    };
    seedLobby(lobby);

    // While PLAYING, openingMeta is strictly null and unlockedEndSec = 5 (Step 2: 2-5s)
    const playingView = await service.sanitizeLobbyForClient(lobby);
    expect(playingView.roundState?.openingAudioUrl).toBe(
      '/api/opening-game/audio/deadbeef1234567890abcdef12345678',
    );
    expect(playingView.roundState?.unlockedEndSec).toBe(5);
    expect(playingView.roundState?.openingMeta).toBeNull();

    // Correct guess awards Step 2 base (750) + speed bonus (> 0, <= 250)
    const res = await service.submitGuess('u1', '101', 'ROOM55');
    expect(res.correct).toBe(true);
    if (res.correct) {
      expect(res.winner.pointsAwarded).toBeGreaterThanOrEqual(750);
      expect(res.winner.pointsAwarded).toBeLessThanOrEqual(1000);
    }

    const roundEnded = emittedEvents.find((e) => e.event === 'lobby:round-ended');
    expect(roundEnded?.payload).toMatchObject({
      openingMeta: {
        slug: 'OP1',
        songTitle: 'Guren no Yumiya',
        artistName: 'Linked Horizon',
      },
    });
  });

  it('retains up to 30 recentFranchiseIds across playAgain rematches while clearing per-match usedFranchiseIds', async () => {
    const lobby = createPlayingLobby(2, {
      status: 'FINISHED',
      usedFranchiseIds: [1001, 1002, 1003],
      recentFranchiseIds: Array.from({ length: 35 }, (_, i) => 2000 + i),
      usedOpeningIds: ['op-1', 'op-2'],
    });
    seedLobby(lobby);

    await service.playAgain('u1', 'ROOM55');

    const stored = JSON.parse(redisStore.get('lobby:ROOM55')!) as MultiplayerLobby;
    expect(stored.status).toBe('WAITING');
    expect(stored.usedFranchiseIds).toEqual([]);
    // Last 30 franchises retained across rematches in the same room
    expect(stored.recentFranchiseIds?.length).toBe(30);
    expect(stored.recentFranchiseIds?.[0]).toBe(2005);
    expect(stored.recentFranchiseIds?.[29]).toBe(2034);
    expect(stored.usedOpeningIds).toEqual(['op-1', 'op-2']);
  });

  it('keeps comments redacted on Stages 1..4, un-redacts on Stage 5/round end, and scores comments mode', async () => {
    const lobby = createPlayingLobby(2);
    lobby.settings.mode = 'comments';
    lobby.settings.stepTimeSec = 14;
    lobby.roundState = {
      roundToken: 'commenttok123456',
      targetAnimeId: '101',
      targetAnilistId: 16498,
      targetRootAnilistId: 16498,
      clueLang: 'uk',
      currentStep: 2,
      totalSteps: 5,
      stepStartedAt: Date.now() - 2_000,
      stepEndsAt: Date.now() + 12_000,
      nextStepVotes: [],
      solvedUserIds: [],
      winnerUserId: null,
      winner: null,
      comments: [1, 2, 3, 4].map((stage) => ({
        id: `cm-${stage}`,
        stage: stage as 1 | 2 | 3 | 4,
        authorNickname: `nick_${stage}`,
        authorAvatarUrl: null,
        rawText: 'Эрен Йегер тут просто легенда!',
        redactedSpans: [{ start: 0, end: 10 }],
        sourceUrl: null,
      })),
    };
    seedLobby(lobby);

    // Stage 2: only 2 comments visible, leaked name NEVER in wire payload
    const stage2View = await service.sanitizeLobbyForClient(lobby);
    expect(stage2View.roundState?.comments).toHaveLength(2);
    expect(stage2View.roundState?.isUnredacted).toBe(false);
    expect(JSON.stringify(stage2View.roundState?.comments)).not.toContain(
      'Эрен',
    );

    // Stage 5: all 4 comments visible AND un-redacted
    lobby.roundState.currentStep = 5;
    seedLobby(lobby);
    const stage5View = await service.sanitizeLobbyForClient(lobby);
    expect(stage5View.roundState?.comments).toHaveLength(4);
    expect(stage5View.roundState?.isUnredacted).toBe(true);
    expect(JSON.stringify(stage5View.roundState?.comments)).toContain(
      'Эрен Йегер',
    );

    // Correct guess on Stage 5 awards Stage 5 base (150) + speed bonus and broadcasts unredacted comments
    const res = await service.submitGuess('u1', '101', 'ROOM55');
    expect(res.correct).toBe(true);
    if (res.correct) {
      expect(res.winner.pointsAwarded).toBeGreaterThanOrEqual(150);
      expect(res.winner.pointsAwarded).toBeLessThanOrEqual(400);
    }

    const roundEnded = emittedEvents.find((e) => e.event === 'lobby:round-ended');
    expect(roundEnded?.payload).toMatchObject({
      isUnredacted: true,
    });
  });

  it('awards droppedPack on multiplayer win and attaches it to submitGuess and winner payloads', async () => {
    const mockPackDropService = {
      rollAndAward: jest.fn().mockResolvedValue({
        tier: 'GOLD',
        packType: 'CHARACTER',
      }),
    } as unknown as PackDropService;

    const serviceWithPacks = new MultiplayerService(
      {
        getClient: () => ({
          get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
          set: jest.fn(async (key: string, val: string) => {
            redisStore.set(key, val);
            return 'OK';
          }),
          del: jest.fn(async (key: string) => {
            redisStore.delete(key);
            return 1;
          }),
        }),
      } as unknown as RedisService,
      animeService as unknown as AnimeService,
      animeEnrichmentService as unknown as AnimeEnrichmentService,
      aiClueService as unknown as AiClueService,
      {} as unknown as ImageSourceService,
      { emitToUser: jest.fn(), isOnline: jest.fn(() => false) } as unknown as PresenceService,
      {} as unknown as RatingService,
      openingGameService as unknown as OpeningGameService,
      undefined,
      mockPackDropService,
    );

    const localEvents: Array<{ event: string; payload: unknown }> = [];
    serviceWithPacks.setServer({
      to: jest.fn(() => ({
        emit: jest.fn((event: string, payload: unknown) => {
          localEvents.push({ event, payload });
        }),
      })),
      in: jest.fn(() => ({ socketsLeave: jest.fn() })),
    } as unknown as Server);

    try {
      const lobby = createPlayingLobby(2);
      seedLobby(lobby);

      const res = await serviceWithPacks.submitGuess('u1', '101', 'ROOM55');
      expect(res.correct).toBe(true);
      if (res.correct) {
        expect(res.droppedPack).toEqual({
          tier: 'GOLD',
          packType: 'CHARACTER',
        });
        expect(res.winner.droppedPack).toEqual({
          tier: 'GOLD',
          packType: 'CHARACTER',
        });
      }

      expect(mockPackDropService.rollAndAward).toHaveBeenCalledWith(
        'u1',
        'mp:ROOM55:tok-abc123',
      );
      const ended = localEvents.find((e) => e.event === 'lobby:round-ended');
      expect(ended?.payload).toMatchObject({
        winner: {
          userId: 'u1',
          droppedPack: { tier: 'GOLD', packType: 'CHARACTER' },
        },
      });
    } finally {
      serviceWithPacks.onModuleDestroy();
    }
  });
});
