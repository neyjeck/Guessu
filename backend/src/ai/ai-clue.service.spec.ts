import { ConfigService } from '@nestjs/config';
import type { Anime } from '@prisma/client';
import { RedisService } from '../redis/redis.service';
import { AiClueService, normalizeSupportedLanguage } from './ai-clue.service';

describe('AiClueService (clue language integrity & localized fallback)', () => {
  let service: AiClueService;
  let redisStore: Map<string, string>;

  const sampleAnime = {
    id: 42,
    anilistId: 1535,
    titleRomaji: 'Death Note',
    titleEn: 'Death Note',
    titleJa: 'デスノート',
    titleUk: 'Зошит смерті',
    titleRu: 'Тетрадь смерти',
    synonyms: [],
    coverUrl: null,
    type: 'TV',
    year: 2006,
    popularity: 400000,
    isSequel: false,
    rootAnilistId: 1535,
    dossier: {
      seasonYear: 2006,
      studios: ['Madhouse'],
      genres: ['Mystery', 'Psychological', 'Thriller'],
      description:
        'A brilliant high school student discovers a supernatural notebook that kills anyone whose name is written inside.',
      characters: [
        { name: 'Light Yagami', role: 'MAIN', description: 'A genius student who finds the notebook.' },
        { name: 'L Lawliet', role: 'MAIN', description: 'The world greatest detective.' },
        { name: 'Soichiro Yagami', role: 'SUPPORTING', description: 'Chief of the NPA.' },
      ],
      fandomTrivia: ['Ryuk loves apples and drops the notebook into the human world out of boredom.'],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as Anime;

  beforeEach(() => {
    redisStore = new Map<string, string>();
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
    const configService = {
      get: jest.fn(() => ''),
    } as unknown as ConfigService;
    const redisService = {
      getClient: () => redisClient,
    } as unknown as RedisService;

    service = new AiClueService(configService, redisService);
  });

  it('normalizes language codes cleanly (ua/uk-UA -> uk)', () => {
    expect(normalizeSupportedLanguage('uk')).toBe('uk');
    expect(normalizeSupportedLanguage('ua')).toBe('uk');
    expect(normalizeSupportedLanguage('uk-UA')).toBe('uk');
    expect(normalizeSupportedLanguage('ru-RU')).toBe('ru');
    expect(normalizeSupportedLanguage('en-US')).toBe('en');
    expect(normalizeSupportedLanguage(undefined, 'uk')).toBe('uk');
  });

  it('produces 100% Ukrainian fallback clues with zero leaked English sentences when LLMs are unavailable', async () => {
    const result = await service.generateClues(sampleAnime, 'uk');
    expect(result.isFallback).toBe(true);
    const allClues = service.flattenClueSet(result);
    expect(allClues).toHaveLength(6);

    for (const clue of allClues) {
      expect(/[А-Яа-яІіЇїЄєҐґ]/.test(clue)).toBe(true);
      expect(clue).not.toMatch(/\bthe protagonist\b/i);
      expect(clue).not.toMatch(/\bhigh school student\b/i);
      expect(clue).not.toMatch(/\bnotebook\b/i);
    }
  });

  it('evicts polluted English cached clues stored under ai_clues:<id>:uk instead of serving them', async () => {
    redisStore.set(
      'ai_clues:42:uk',
      JSON.stringify({
        hard: [
          'The protagonist discovers a mysterious book in the schoolyard.',
          'Another clue written completely in English.',
        ],
        medium: ['Third clue in English.', 'Fourth clue in English.'],
        easy: ['Fifth clue in English.', 'Sixth clue in English.'],
        isFallback: false,
        provider: 'groq',
      }),
    );

    const result = await service.generateClues(sampleAnime, 'uk');
    // Must have rejected and purged the polluted Redis entry, falling back cleanly to Ukrainian
    expect(redisStore.has('ai_clues:42:uk')).toBe(false);
    expect(result.provider).toBe('fallback');
    for (const clue of service.flattenClueSet(result)) {
      expect(/[А-Яа-яІіЇїЄєҐґ]/.test(clue)).toBe(true);
    }
  });
});
