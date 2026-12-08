import {
  buildCommentSegments,
  serializeCommentsForClient,
} from './comment-redaction.util';
import { CommentGameService } from './comment-game.service';
import type { StoredRoundComment } from './dto/comment-game.dto';

function makeMockComments(
  rootId: number,
  perStage: number,
): Array<{
  id: string;
  animeId: number;
  rootAnilistId: number;
  stage: number;
  authorNickname: string;
  authorAvatarUrl: string | null;
  rawText: string;
  redactedSpans: Array<{ start: number; end: number }>;
  sourceUrl: string | null;
  anime: { popularity: number; tags: string[] };
}> {
  const rows: Array<{
    id: string;
    animeId: number;
    rootAnilistId: number;
    stage: number;
    authorNickname: string;
    authorAvatarUrl: string | null;
    rawText: string;
    redactedSpans: Array<{ start: number; end: number }>;
    sourceUrl: string | null;
    anime: { popularity: number; tags: string[] };
  }> = [];

  for (const stage of [1, 2, 3, 4]) {
    for (let i = 0; i < perStage; i += 1) {
      rows.push({
        id: `c-${rootId}-s${stage}-${i}`,
        animeId: rootId * 10,
        rootAnilistId: rootId,
        stage,
        authorNickname: `user_${stage}_${i}`,
        authorAvatarUrl: null,
        rawText: `Это коммент про Наруто и Саске стадия ${stage} номер ${i}`,
        redactedSpans: [
          { start: 16, end: 22 },
          { start: 25, end: 30 },
        ],
        sourceUrl: 'https://shikimori.one/comments/1',
        anime: { popularity: 50000 - rootId, tags: ['action'] },
      });
    }
  }
  return rows;
}

describe('CommentRedactionUtil & CommentGameService', () => {
  it('strips redacted text completely on Stages 1..4 and reveals inline on Stage 5 or round end', () => {
    const sample: StoredRoundComment[] = [1, 2, 3, 4].map((stage) => ({
      id: `id-${stage}`,
      stage: stage as 1 | 2 | 3 | 4,
      authorNickname: `author_${stage}`,
      authorAvatarUrl: null,
      rawText: 'Эрен Йегер тут просто бесит!',
      redactedSpans: [{ start: 0, end: 10 }],
      sourceUrl: null,
    }));

    // Stage 2: only comments 1 & 2 visible, redacted word NEVER crosses the wire
    const stage2 = serializeCommentsForClient(sample, 2, false);
    expect(stage2).toHaveLength(2);
    expect(stage2[0].isUnredacted).toBe(false);
    const wireStage2 = JSON.stringify(stage2);
    expect(wireStage2).not.toContain('Эрен');
    expect(wireStage2).not.toContain('Йегер');
    expect(stage2[0].segments[0]).toEqual({ type: 'redacted', length: 10 });

    // Stage 5: all 4 comments visible AND unredacted inline
    const stage5 = serializeCommentsForClient(sample, 5, false);
    expect(stage5).toHaveLength(4);
    expect(stage5.every((c) => c.isUnredacted)).toBe(true);
    expect(stage5[0].segments[0]).toEqual({
      type: 'revealed',
      text: 'Эрен Йегер',
      length: 10,
    });
  });

  it('merges overlapping spans cleanly without altering rawText', () => {
    const text = 'Привет Наруто Узумаки, как дела?';
    const segs = buildCommentSegments(
      text,
      [
        { start: 7, end: 15 },
        { start: 12, end: 21 },
      ],
      true,
    );
    const reconstructed = segs.map((s) => s.text ?? '').join('');
    expect(reconstructed).toBe(text);
    expect(segs.filter((s) => s.type === 'revealed')).toHaveLength(1);
  });

  it('selects unseen comments per stage first and falls back to least-recently-seen', async () => {
    const rows = [...makeMockComments(100, 2), ...makeMockComments(200, 1)];
    const prismaMock = {
      animeComment: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
    };
    const animeMock = {
      resolveRootAnilistIdByAnilistId: jest.fn((id: number) => id),
      getPopularityPoolLimit: jest.fn(() => null),
    };
    const service = new CommentGameService(
      prismaMock as never,
      {} as never,
      {} as never,
      animeMock as never,
      {} as never,
    );

    // Exclude franchise 200 so franchise 100 (2 comments per stage) is chosen
    const first = await service.pickRandomCommentPackWithMeta({
      excludeRootAnilistIds: [200],
      seenCommentIds: [
        'c-100-s1-0',
        'c-100-s2-0',
        'c-100-s3-0',
        'c-100-s4-0',
      ],
    });
    expect(first.pack.rootAnilistId).toBe(100);
    expect(first.pack.comments.map((c) => c.id)).toEqual([
      'c-100-s1-1',
      'c-100-s2-1',
      'c-100-s3-1',
      'c-100-s4-1',
    ]);

    // When all comments are seen, rotate to the least-recently-seen ones (index 0..3)
    const lru = await service.pickRandomCommentPackWithMeta({
      excludeRootAnilistIds: [200],
      seenCommentIds: [
        'c-100-s1-0',
        'c-100-s2-0',
        'c-100-s3-0',
        'c-100-s4-0',
        'c-100-s1-1',
        'c-100-s2-1',
        'c-100-s3-1',
        'c-100-s4-1',
      ],
    });
    expect(lru.pack.comments.map((c) => c.id)).toEqual([
      'c-100-s1-0',
      'c-100-s2-0',
      'c-100-s3-0',
      'c-100-s4-0',
    ]);
  });

  it('preserves strict uniform franchise selection regardless of comment count per franchise', async () => {
    // Franchise 1 has 16 comments (4 per stage), Franchise 2 has 4 comments (1 per stage)
    const rows = [...makeMockComments(1, 4), ...makeMockComments(2, 1)];
    const prismaMock = {
      animeComment: {
        findMany: jest.fn().mockResolvedValue(rows),
      },
    };
    const animeMock = {
      resolveRootAnilistIdByAnilistId: jest.fn((id: number) => id),
      getPopularityPoolLimit: jest.fn(() => null),
    };
    const service = new CommentGameService(
      prismaMock as never,
      {} as never,
      {} as never,
      animeMock as never,
      {} as never,
    );

    let count1 = 0;
    let count2 = 0;
    const trials = 400;
    for (let i = 0; i < trials; i += 1) {
      const res = await service.pickRandomCommentPackWithMeta({});
      if (res.pack.rootAnilistId === 1) count1 += 1;
      else if (res.pack.rootAnilistId === 2) count2 += 1;
    }

    // With 50/50 uniform selection, both should comfortably be within 35%-65%
    // (if biased 16:4 = 80/20, franchise 2 would only get ~80 hits)
    expect(count1).toBeGreaterThan(140);
    expect(count2).toBeGreaterThan(140);
  });
});
