import * as crypto from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Server } from 'socket.io';
import {
  AiClueService,
  GeneratedClueSet,
  normalizeSupportedLanguage,
  SupportedLanguage,
} from '../ai/ai-clue.service';
import { AnimeEnrichmentService } from '../anime/anime-enrichment.service';
import { hasExplicitSequelIndicator } from '../anime/anime-franchise.util';
import { AnimeService } from '../anime/anime.service';
import type { DroppedPack } from '../cards/cards.constants';
import { PackDropService } from '../cards/pack-drop.service';
import { serializeCommentsForClient } from '../comment-game/comment-redaction.util';
import { CommentGameService } from '../comment-game/comment-game.service';
import {
  getCommentStageSpec,
  StoredRoundComment,
} from '../comment-game/dto/comment-game.dto';
import type { GameClueItem, RevealedAnimeAnswer } from '../game/game.service';
import type {
  ImageGameCategory,
  ImagePackItem,
  ImagePoolEntry,
  TieredImagePool,
} from '../image-game/dto/image-game.dto';
import { ImageSourceService, STEP_TIERS } from '../image-game/image-source.service';
import { RatingService } from '../leaderboard/rating.service';
import {
  getOpeningTierForStep,
  OpeningMetadata,
} from '../opening-game/dto/opening-game.dto';
import { OpeningGameService } from '../opening-game/opening-game.service';
import { PresenceService } from '../presence/presence.service';
import { RedisService } from '../redis/redis.service';
import {
  ClientMultiplayerImageItem,
  ClientMultiplayerLobby,
  ClientMultiplayerRoundState,
  CreateLobbyPayload,
  MultiplayerLobby,
  MultiplayerLobbySettings,
  MultiplayerMode,
  MultiplayerOpeningRoundData,
  MultiplayerPlayer,
  MultiplayerPlayerAttemptedPayload,
  MultiplayerRoundState,
  MultiplayerRoundWinner,
  UpdateLobbySettingsPayload,
} from './multiplayer.types';

export interface SocketUserInfo {
  userId: string;
  nickname: string;
  avatarUrl: string | null;
}

export interface ProxiedMultiplayerImage {
  buffer: Buffer;
  contentType: string;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_ROUNDS = new Set([3, 5, 10, 15, 20]);
const ALLOWED_CATEGORIES = new Set<ImageGameCategory>([
  'characters',
  'female',
  'male',
]);

@Injectable()
export class MultiplayerService implements OnModuleDestroy {
  private readonly logger = new Logger(MultiplayerService.name);

  private static readonly LOBBY_TTL_SECONDS = 3 * 60 * 60; // 3 hours
  private static readonly DEFAULT_TEXT_STEP_SEC = 15;
  private static readonly DEFAULT_IMAGE_STEP_SEC = 10;
  private static readonly DEFAULT_OPENING_STEP_SEC = 12;
  private static readonly DEFAULT_COMMENTS_STEP_SEC = 14;
  private static readonly OPENING_PRELOAD_INTERMISSION_MS = 3_000;
  private static readonly ROUND_RESULT_DELAY_MS = 7_000;
  private static readonly DISCONNECT_GRACE_MS = 30_000;
  private static readonly GUESS_COOLDOWN_MS = 1_500;
  private static readonly MAX_IMAGE_CANDIDATE_RETRIES = 12;
  private static readonly ROOM_RECENT_FRANCHISE_LIMIT = 30;
  private static readonly ROOM_RECENT_OPENING_LIMIT = 60;
  private static readonly ROOM_RECENT_COMMENT_LIMIT = 200;
  private static readonly PROXY_TIMEOUT_MS = 8_000;
  private static readonly PROXY_USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  private server: Server | null = null;
  private readonly stepTimers = new Map<string, NodeJS.Timeout>();
  private readonly nextRoundTimers = new Map<string, NodeJS.Timeout>();
  private readonly disconnectTimers = new Map<string, NodeJS.Timeout>();
  private readonly guessCooldowns = new Map<string, number>();
  private readonly lobbyLocks = new Map<string, Promise<void>>();
  private readonly generatingLobbies = new Set<string>();

  constructor(
    private readonly redisService: RedisService,
    private readonly animeService: AnimeService,
    private readonly animeEnrichmentService: AnimeEnrichmentService,
    private readonly aiClueService: AiClueService,
    private readonly imageSourceService: ImageSourceService,
    private readonly presenceService: PresenceService,
    private readonly ratingService: RatingService,
    @Optional() private readonly openingGameService?: OpeningGameService,
    @Optional() private readonly commentGameService?: CommentGameService,
    @Optional() private readonly packDropService?: PackDropService,
  ) {}

  setServer(server: Server): void {
    this.server = server;
  }

  onModuleDestroy(): void {
    for (const timer of this.stepTimers.values()) clearTimeout(timer);
    for (const timer of this.nextRoundTimers.values()) clearTimeout(timer);
    for (const timer of this.disconnectTimers.values()) clearTimeout(timer);
    this.stepTimers.clear();
    this.nextRoundTimers.clear();
    this.disconnectTimers.clear();
  }

  private async withLobbyLock<T>(
    code: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const normalized = code.toUpperCase();
    const prev = this.lobbyLocks.get(normalized) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.lobbyLocks.set(normalized, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.lobbyLocks.get(normalized) === chained) {
        this.lobbyLocks.delete(normalized);
      }
    }
  }

  private lobbyKey(code: string): string {
    return `lobby:${code.toUpperCase()}`;
  }

  private userLobbyKey(userId: string): string {
    return `lobby:user:${userId}`;
  }

  private roomName(code: string): string {
    return `lobby:${code.toUpperCase()}`;
  }

  private async getLobby(code: string): Promise<MultiplayerLobby | null> {
    const raw = await this.redisService
      .getClient()
      .get(this.lobbyKey(code.trim().toUpperCase()));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MultiplayerLobby;
    } catch {
      return null;
    }
  }

  private async saveLobby(lobby: MultiplayerLobby): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.lobbyKey(lobby.code),
        JSON.stringify(lobby),
        'EX',
        MultiplayerService.LOBBY_TTL_SECONDS,
      );
  }

  private async deleteLobby(code: string): Promise<void> {
    this.clearStepTimer(code);
    this.clearNextRoundTimer(code);
    await this.redisService.getClient().del(this.lobbyKey(code));
  }

  async getUserLobbyCode(userId: string): Promise<string | null> {
    return this.redisService.getClient().get(this.userLobbyKey(userId));
  }

  private async setUserLobbyCode(userId: string, code: string): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.userLobbyKey(userId),
        code.toUpperCase(),
        'EX',
        MultiplayerService.LOBBY_TTL_SECONDS,
      );
  }

  private async clearUserLobbyCode(userId: string): Promise<void> {
    await this.redisService.getClient().del(this.userLobbyKey(userId));
  }

  private async generateUniqueCode(): Promise<string> {
    for (let attempt = 0; attempt < 25; attempt++) {
      const bytes = crypto.randomBytes(6);
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      }
      const existing = await this.getLobby(code);
      if (!existing) {
        return code;
      }
    }
    throw new ServiceUnavailableException('Could not generate unique lobby code');
  }

  private sanitizeSettings(
    input: Partial<MultiplayerLobbySettings>,
    fallback?: MultiplayerLobbySettings,
  ): MultiplayerLobbySettings {
    const normalizedModeInput =
      typeof input.mode === 'string'
        ? input.mode.trim().toLowerCase()
        : undefined;
    const mode: MultiplayerMode =
      normalizedModeInput === 'image' ||
      normalizedModeInput === 'text' ||
      normalizedModeInput === 'opening' ||
      normalizedModeInput === 'comments'
        ? normalizedModeInput
        : (fallback?.mode ?? 'text');

    const modeChanged =
      fallback && normalizedModeInput && mode !== fallback.mode;

    const imageCategory: ImageGameCategory =
      input.imageCategory && ALLOWED_CATEGORIES.has(input.imageCategory)
        ? input.imageCategory
        : (fallback?.imageCategory ?? 'characters');

    const roundsCount =
      typeof input.roundsCount === 'number' && ALLOWED_ROUNDS.has(input.roundsCount)
        ? input.roundsCount
        : (fallback?.roundsCount ?? 5);

    const maxPlayersRaw =
      typeof input.maxPlayers === 'number'
        ? Math.floor(input.maxPlayers)
        : (fallback?.maxPlayers ?? 8);
    const maxPlayers = Math.min(10, Math.max(2, maxPlayersRaw));

    const language: SupportedLanguage =
      input.language !== undefined
        ? normalizeSupportedLanguage(input.language, fallback?.language ?? 'uk')
        : (fallback?.language ?? 'uk');

    const defaultStepForMode =
      mode === 'image'
        ? MultiplayerService.DEFAULT_IMAGE_STEP_SEC
        : mode === 'opening'
          ? MultiplayerService.DEFAULT_OPENING_STEP_SEC
          : mode === 'comments'
            ? MultiplayerService.DEFAULT_COMMENTS_STEP_SEC
            : MultiplayerService.DEFAULT_TEXT_STEP_SEC;

    let stepTimeSec: number;
    if (typeof input.stepTimeSec === 'number' && Number.isFinite(input.stepTimeSec)) {
      stepTimeSec = Math.min(60, Math.max(5, Math.floor(input.stepTimeSec)));
    } else if (modeChanged || !fallback) {
      stepTimeSec = defaultStepForMode;
    } else {
      stepTimeSec = fallback.stepTimeSec;
    }

    return {
      mode,
      imageCategory,
      roundsCount,
      stepTimeSec,
      maxPlayers,
      language,
    };
  }

  private getSolvedUserIds(rs: MultiplayerRoundState | null): Set<string> {
    const solved = new Set<string>(rs?.solvedUserIds ?? []);
    if (rs?.winnerUserId) {
      solved.add(rs.winnerUserId);
    }
    return solved;
  }

  private getActiveUnguessedPlayerIds(lobby: MultiplayerLobby): string[] {
    const solvedIds = this.getSolvedUserIds(lobby.roundState);
    const connectedUnguessed = lobby.players
      .filter((p) => p.connected && !solvedIds.has(p.userId))
      .map((p) => p.userId);
    if (connectedUnguessed.length > 0) {
      return connectedUnguessed;
    }
    return lobby.players
      .filter((p) => !solvedIds.has(p.userId))
      .map((p) => p.userId);
  }

  getRequiredNextStepVotes(lobby: MultiplayerLobby): number {
    return Math.max(1, this.getActiveUnguessedPlayerIds(lobby).length);
  }

  private pruneNextStepVotes(lobby: MultiplayerLobby): {
    voterIds: string[];
    votesCount: number;
    votesRequired: number;
    connectedEligibleCount: number;
  } {
    const rs = lobby.roundState;
    if (!rs) {
      return {
        voterIds: [],
        votesCount: 0,
        votesRequired: this.getRequiredNextStepVotes(lobby),
        connectedEligibleCount: 0,
      };
    }

    const solvedIds = this.getSolvedUserIds(rs);
    const connectedEligible = lobby.players
      .filter((p) => p.connected && !solvedIds.has(p.userId))
      .map((p) => p.userId);
    const eligibleSet = new Set(
      connectedEligible.length > 0
        ? connectedEligible
        : this.getActiveUnguessedPlayerIds(lobby),
    );

    const uniqueValidVotes: string[] = [];
    for (const id of rs.nextStepVotes) {
      if (eligibleSet.has(id) && !uniqueValidVotes.includes(id)) {
        uniqueValidVotes.push(id);
      }
    }
    rs.nextStepVotes = uniqueValidVotes;

    const votesRequired = Math.max(1, eligibleSet.size);
    return {
      voterIds: [...uniqueValidVotes],
      votesCount: uniqueValidVotes.length,
      votesRequired,
      connectedEligibleCount: connectedEligible.length,
    };
  }

  private async reconcileNextStepVotesLocked(
    lobby: MultiplayerLobby,
  ): Promise<{
    advanced: boolean;
    count: number;
    required: number;
    votesCount: number;
    votesRequired: number;
    voterIds: string[];
  }> {
    const { voterIds, votesCount, votesRequired, connectedEligibleCount } =
      this.pruneNextStepVotes(lobby);
    const votePayload = {
      count: votesCount,
      required: votesRequired,
      votesCount,
      votesRequired,
      voterIds,
    };

    await this.saveLobby(lobby);

    if (
      lobby.status === 'PLAYING' &&
      lobby.roundState &&
      connectedEligibleCount > 0 &&
      votesCount >= votesRequired
    ) {
      this.server
        ?.to(this.roomName(lobby.code))
        .emit('lobby:next-step-votes', votePayload);
      this.clearStepTimer(lobby.code);
      await this.advanceStepOrEndRoundLocked(lobby);
      return { advanced: true, ...votePayload };
    }

    await this.broadcastLobbyState(lobby);
    if (lobby.status === 'PLAYING' && lobby.roundState) {
      this.server
        ?.to(this.roomName(lobby.code))
        .emit('lobby:next-step-votes', votePayload);
    }
    return { advanced: false, ...votePayload };
  }

  private buildSortedLeaderboard(
    players: MultiplayerPlayer[],
  ): MultiplayerPlayer[] {
    return [...players].sort(
      (a, b) =>
        b.score - a.score ||
        b.roundsWon - a.roundsWon ||
        a.nickname.localeCompare(b.nickname),
    );
  }

  async sanitizeLobbyForClient(
    lobby: MultiplayerLobby,
    preloadedAnswer?: RevealedAnimeAnswer | null,
  ): Promise<ClientMultiplayerLobby> {
    let clientRound: ClientMultiplayerRoundState | null = null;

    if (lobby.roundState) {
      const rs = lobby.roundState;
      const revealAll = lobby.status !== 'PLAYING';
      let targetAnime: RevealedAnimeAnswer | null = null;

      if (revealAll) {
        targetAnime =
          preloadedAnswer ??
          rs.targetAnime ??
          (await this.buildRevealedAnswer(rs.targetAnimeId));
      }

      let clues: GameClueItem[] | undefined;
      if (Array.isArray(rs.clues)) {
        clues = revealAll ? rs.clues : rs.clues.slice(0, rs.currentStep);
      }

      let images: ClientMultiplayerImageItem[] | undefined;
      let imageLabels:
        | Array<{ step: number; tier: ImagePackItem['tier']; label: string }>
        | undefined;
      if (Array.isArray(rs.images)) {
        const visible = revealAll
          ? rs.images
          : rs.images.filter((item) => item.step <= rs.currentStep);
        images = visible.map((item) => ({
          step: item.step,
          tier: item.tier,
          url: `/api/multiplayer/media/${lobby.code}/${rs.roundToken}/${item.step}`,
          ...(revealAll ? { label: item.label } : {}),
        }));
        if (revealAll) {
          imageLabels = rs.images.map((item) => ({
            step: item.step,
            tier: item.tier,
            label: item.label,
          }));
        }
      }

      const voteSnapshot = this.pruneNextStepVotes(lobby);
      const authoritativeClueLang = normalizeSupportedLanguage(
        rs.clueLang ?? lobby.settings.language,
        'uk',
      );

      const openingAudioUrl = rs.opening?.audioUrl;
      const unlockedEndSec = rs.opening
        ? getOpeningTierForStep(rs.currentStep).endSec
        : undefined;
      const openingMeta: OpeningMetadata | null | undefined = rs.opening
        ? revealAll
          ? {
              slug: rs.opening.slug,
              songTitle: rs.opening.songTitle,
              artistName: rs.opening.artistName,
              sourceAnilistId: rs.opening.sourceAnilistId,
            }
          : null
        : undefined;

      const comments = Array.isArray(rs.comments)
        ? serializeCommentsForClient(rs.comments, rs.currentStep, revealAll)
        : undefined;
      const isUnredacted = Array.isArray(rs.comments)
        ? revealAll || rs.currentStep >= 5
        : undefined;

      clientRound = {
        roundToken: rs.roundToken,
        clueLang: authoritativeClueLang,
        currentStep: rs.currentStep,
        totalSteps: rs.totalSteps,
        stepStartedAt: rs.stepStartedAt,
        stepEndsAt: rs.stepEndsAt,
        nextStepVotes: voteSnapshot.voterIds,
        nextStepVotesRequired: voteSnapshot.votesRequired,
        votesCount: voteSnapshot.votesCount,
        votesRequired: voteSnapshot.votesRequired,
        winnerUserId: rs.winnerUserId,
        winner: rs.winner,
        ...(clues ? { clues } : {}),
        ...(images ? { images } : {}),
        ...(imageLabels ? { imageLabels } : {}),
        ...(openingAudioUrl ? { openingAudioUrl } : {}),
        ...(unlockedEndSec !== undefined ? { unlockedEndSec } : {}),
        ...(openingMeta !== undefined ? { openingMeta } : {}),
        ...(comments ? { comments } : {}),
        ...(isUnredacted !== undefined ? { isUnredacted } : {}),
        ...(revealAll
          ? { targetAnime, answer: targetAnime }
          : { targetAnime: null, answer: null }),
        ...(rs.roundEndsAt ? { roundEndsAt: rs.roundEndsAt } : {}),
      };
    }

    return {
      code: lobby.code,
      hostId: lobby.hostId,
      status: lobby.status,
      settings: lobby.settings,
      players: lobby.players,
      currentRound: lobby.currentRound,
      roundState: clientRound,
    };
  }

  private async broadcastLobbyState(
    lobby: MultiplayerLobby,
    preloadedAnswer?: RevealedAnimeAnswer | null,
  ): Promise<ClientMultiplayerLobby> {
    const clientLobby = await this.sanitizeLobbyForClient(lobby, preloadedAnswer);
    this.server?.to(this.roomName(lobby.code)).emit('lobby:state', clientLobby);
    return clientLobby;
  }

  async createLobby(
    user: SocketUserInfo,
    payload: CreateLobbyPayload = {},
  ): Promise<ClientMultiplayerLobby> {
    // Leave any existing lobby first
    const existingCode = await this.getUserLobbyCode(user.userId);
    if (existingCode) {
      await this.leaveLobby(user.userId, existingCode);
    }

    const code = await this.generateUniqueCode();
    const settings = this.sanitizeSettings(payload);

    const lobby: MultiplayerLobby = {
      code,
      hostId: user.userId,
      status: 'WAITING',
      settings,
      players: [
        {
          userId: user.userId,
          nickname: user.nickname,
          avatarUrl: user.avatarUrl,
          score: 0,
          roundsWon: 0,
          connected: true,
        },
      ],
      currentRound: 0,
      usedAnimeIds: [],
      usedFranchiseIds: [],
      recentFranchiseIds: [],
      usedOpeningIds: [],
      roundState: null,
      createdAt: Date.now(),
    };

    await Promise.all([
      this.saveLobby(lobby),
      this.setUserLobbyCode(user.userId, code),
    ]);
    return this.sanitizeLobbyForClient(lobby);
  }

  async joinLobby(
    user: SocketUserInfo,
    rawCode: string,
  ): Promise<ClientMultiplayerLobby> {
    const code = (rawCode ?? '').trim().toUpperCase();
    if (!code || code.length !== 6) {
      throw new BadRequestException('INVALID_LOBBY_CODE');
    }

    // Leave any different lobby first
    const previousCode = await this.getUserLobbyCode(user.userId);
    if (previousCode && previousCode !== code) {
      await this.leaveLobby(user.userId, previousCode);
    }

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }

      const existingPlayer = lobby.players.find((p) => p.userId === user.userId);
      if (existingPlayer) {
        this.clearDisconnectTimer(user.userId);
        existingPlayer.connected = true;
        existingPlayer.nickname = user.nickname;
        existingPlayer.avatarUrl = user.avatarUrl;
        await Promise.all([
          this.saveLobby(lobby),
          this.setUserLobbyCode(user.userId, code),
        ]);
        const clientLobby = await this.broadcastLobbyState(lobby);
        if (lobby.status === 'PLAYING' && clientLobby.roundState) {
          this.server?.to(this.roomName(code)).emit('lobby:next-step-votes', {
            count: clientLobby.roundState.votesCount,
            required: clientLobby.roundState.votesRequired,
            votesCount: clientLobby.roundState.votesCount,
            votesRequired: clientLobby.roundState.votesRequired,
            voterIds: clientLobby.roundState.nextStepVotes,
          });
        }
        return clientLobby;
      }

      if (lobby.status !== 'WAITING') {
        throw new BadRequestException('GAME_ALREADY_STARTED');
      }

      if (lobby.players.length >= lobby.settings.maxPlayers) {
        throw new BadRequestException('LOBBY_FULL');
      }

      lobby.players.push({
        userId: user.userId,
        nickname: user.nickname,
        avatarUrl: user.avatarUrl,
        score: 0,
        roundsWon: 0,
        connected: true,
      });

      await Promise.all([
        this.saveLobby(lobby),
        this.setUserLobbyCode(user.userId, code),
      ]);
      return this.broadcastLobbyState(lobby);
    });
  }

  async reconnectUserToActiveLobby(
    user: SocketUserInfo,
  ): Promise<ClientMultiplayerLobby | null> {
    const code = await this.getUserLobbyCode(user.userId);
    if (!code) return null;

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        await this.clearUserLobbyCode(user.userId);
        return null;
      }

      const player = lobby.players.find((p) => p.userId === user.userId);
      if (!player) {
        await this.clearUserLobbyCode(user.userId);
        return null;
      }

      this.clearDisconnectTimer(user.userId);
      player.connected = true;
      player.nickname = user.nickname;
      player.avatarUrl = user.avatarUrl;
      await this.saveLobby(lobby);
      const clientLobby = await this.broadcastLobbyState(lobby);
      if (lobby.status === 'PLAYING' && clientLobby.roundState) {
        this.server?.to(this.roomName(code)).emit('lobby:next-step-votes', {
          count: clientLobby.roundState.votesCount,
          required: clientLobby.roundState.votesRequired,
          votesCount: clientLobby.roundState.votesCount,
          votesRequired: clientLobby.roundState.votesRequired,
          voterIds: clientLobby.roundState.nextStepVotes,
        });
      }
      return clientLobby;
    });
  }

  async updateSettings(
    userId: string,
    payload: UpdateLobbySettingsPayload,
  ): Promise<ClientMultiplayerLobby> {
    const code = (
      payload.code || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.hostId !== userId) {
        throw new ForbiddenException('ONLY_HOST_CAN_UPDATE_SETTINGS');
      }
      if (lobby.status !== 'WAITING') {
        throw new BadRequestException('CANNOT_UPDATE_SETTINGS_IN_GAME');
      }

      const nextSettings = this.sanitizeSettings(payload, lobby.settings);
      if (nextSettings.maxPlayers < lobby.players.length) {
        nextSettings.maxPlayers = Math.min(10, lobby.players.length);
      }

      lobby.settings = nextSettings;
      await this.saveLobby(lobby);
      return this.broadcastLobbyState(lobby);
    });
  }

  async inviteFriend(
    sender: SocketUserInfo,
    targetUserId: string,
    explicitCode?: string,
  ): Promise<{ sent: boolean; code: string }> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(sender.userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    const lobby = await this.getLobby(code);
    if (!lobby) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    if (!lobby.players.some((p) => p.userId === sender.userId)) {
      throw new ForbiddenException('NOT_IN_LOBBY');
    }

    this.presenceService.emitToUser(targetUserId, 'lobby:invite-received', {
      code: lobby.code,
      from: {
        id: sender.userId,
        nickname: sender.nickname,
        avatarUrl: sender.avatarUrl,
      },
      mode: lobby.settings.mode,
      imageCategory: lobby.settings.imageCategory,
      roundsCount: lobby.settings.roundsCount,
      playerCount: lobby.players.length,
      maxPlayers: lobby.settings.maxPlayers,
    });

    return { sent: true, code: lobby.code };
  }

  async kickPlayer(
    hostUserId: string,
    targetUserId: string,
    explicitCode?: string,
  ): Promise<ClientMultiplayerLobby> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(hostUserId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.hostId !== hostUserId) {
        throw new ForbiddenException('ONLY_HOST_CAN_KICK');
      }
      if (targetUserId === hostUserId) {
        throw new BadRequestException('CANNOT_KICK_SELF');
      }

      const beforeLen = lobby.players.length;
      lobby.players = lobby.players.filter((p) => p.userId !== targetUserId);
      if (lobby.players.length === beforeLen) {
        throw new NotFoundException('PLAYER_NOT_IN_LOBBY');
      }

      if (lobby.roundState) {
        lobby.roundState.nextStepVotes = lobby.roundState.nextStepVotes.filter(
          (id) => id !== targetUserId,
        );
      }

      this.clearDisconnectTimer(targetUserId);
      await this.clearUserLobbyCode(targetUserId);

      // Remove kicked user from room and notify them
      this.presenceService.emitToUser(targetUserId, 'lobby:kicked', {
        code: lobby.code,
      });
      if (this.server) {
        this.server.in(`user:${targetUserId}`).socketsLeave(this.roomName(code));
      }

      if (lobby.status === 'PLAYING' && lobby.roundState) {
        await this.reconcileNextStepVotesLocked(lobby);
        return this.sanitizeLobbyForClient(lobby);
      }

      await this.saveLobby(lobby);
      return this.broadcastLobbyState(lobby);
    });
  }

  async leaveLobby(userId: string, explicitCode?: string): Promise<void> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      return;
    }

    await this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      await this.clearUserLobbyCode(userId);
      this.clearDisconnectTimer(userId);

      if (this.server) {
        this.server.in(`user:${userId}`).socketsLeave(this.roomName(code));
      }

      if (!lobby) {
        return;
      }

      lobby.players = lobby.players.filter((p) => p.userId !== userId);

      if (lobby.roundState) {
        lobby.roundState.nextStepVotes = lobby.roundState.nextStepVotes.filter(
          (id) => id !== userId,
        );
      }

      if (lobby.players.length === 0) {
        await this.deleteLobby(code);
        return;
      }

      if (lobby.hostId === userId) {
        const nextHost =
          lobby.players.find((p) => p.connected) ?? lobby.players[0];
        lobby.hostId = nextHost.userId;
      }

      if (lobby.status === 'PLAYING' && lobby.roundState) {
        await this.reconcileNextStepVotesLocked(lobby);
        return;
      }

      await this.saveLobby(lobby);
      await this.broadcastLobbyState(lobby);
    });
  }

  async handlePlayerDisconnected(userId: string): Promise<void> {
    const code = await this.getUserLobbyCode(userId);
    if (!code) return;

    await this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        await this.clearUserLobbyCode(userId);
        return;
      }

      const player = lobby.players.find((p) => p.userId === userId);
      if (!player) {
        await this.clearUserLobbyCode(userId);
        return;
      }

      player.connected = false;
      if (lobby.roundState) {
        lobby.roundState.nextStepVotes = lobby.roundState.nextStepVotes.filter(
          (id) => id !== userId,
        );
      }

      if (lobby.status === 'PLAYING' && lobby.roundState) {
        await this.reconcileNextStepVotesLocked(lobby);
      } else {
        await this.saveLobby(lobby);
        await this.broadcastLobbyState(lobby);
      }
    });

    this.clearDisconnectTimer(userId);
    const timer = setTimeout(() => {
      this.disconnectTimers.delete(userId);
      if (!this.presenceService.isOnline(userId)) {
        void this.leaveLobby(userId, code).catch((err) => {
          this.logger.warn(
            `Grace timeout cleanup failed for user=${userId} lobby=${code}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
      }
    }, MultiplayerService.DISCONNECT_GRACE_MS);

    this.disconnectTimers.set(userId, timer);
  }

  async startGame(userId: string, explicitCode?: string): Promise<void> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    await this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.hostId !== userId) {
        throw new ForbiddenException('ONLY_HOST_CAN_START');
      }
      if (lobby.status !== 'WAITING') {
        throw new BadRequestException('GAME_ALREADY_STARTED');
      }

      lobby.currentRound = 0;
      lobby.usedAnimeIds = [];
      // Reset current-match franchise exclusions while retaining cross-rematch room history (last 30)
      lobby.usedFranchiseIds = [];
      lobby.recentFranchiseIds = (lobby.recentFranchiseIds ?? []).slice(
        -MultiplayerService.ROOM_RECENT_FRANCHISE_LIMIT,
      );
      lobby.usedOpeningIds = (lobby.usedOpeningIds ?? []).slice(
        -MultiplayerService.ROOM_RECENT_OPENING_LIMIT,
      );
      lobby.usedCommentIds = (lobby.usedCommentIds ?? []).slice(
        -MultiplayerService.ROOM_RECENT_COMMENT_LIMIT,
      );
      lobby.roundState = null;
      lobby.players = lobby.players.map((p) => ({
        userId: p.userId,
        nickname: p.nickname,
        avatarUrl: p.avatarUrl,
        score: 0,
        roundsWon: 0,
        connected: p.connected,
      }));
      await this.saveLobby(lobby);
    });

    await this.startNextRoundInternal(code);
  }

  async hostAdvanceRound(userId: string, explicitCode?: string): Promise<void> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    const shouldAdvance = await this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.hostId !== userId) {
        throw new ForbiddenException('ONLY_HOST_CAN_ADVANCE');
      }
      if (lobby.status !== 'ROUND_RESULT') {
        return false;
      }
      this.clearNextRoundTimer(code);
      return true;
    });

    if (shouldAdvance) {
      await this.startNextRoundInternal(code);
    }
  }

  async playAgain(
    userId: string,
    explicitCode?: string,
  ): Promise<ClientMultiplayerLobby> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.hostId !== userId) {
        throw new ForbiddenException('ONLY_HOST_CAN_RESET');
      }

      this.clearStepTimer(code);
      this.clearNextRoundTimer(code);

      lobby.status = 'WAITING';
      lobby.currentRound = 0;
      lobby.usedAnimeIds = [];
      // Keep last 30 used franchises across rematches in the same room; clear per-match set
      lobby.usedFranchiseIds = [];
      lobby.recentFranchiseIds = (lobby.recentFranchiseIds ?? []).slice(
        -MultiplayerService.ROOM_RECENT_FRANCHISE_LIMIT,
      );
      lobby.usedOpeningIds = (lobby.usedOpeningIds ?? []).slice(
        -MultiplayerService.ROOM_RECENT_OPENING_LIMIT,
      );
      lobby.usedCommentIds = (lobby.usedCommentIds ?? []).slice(
        -MultiplayerService.ROOM_RECENT_COMMENT_LIMIT,
      );
      lobby.roundState = null;
      lobby.players = lobby.players.map((p) => ({
        userId: p.userId,
        nickname: p.nickname,
        avatarUrl: p.avatarUrl,
        score: 0,
        roundsWon: 0,
        connected: p.connected,
      }));

      await this.saveLobby(lobby);
      return this.broadcastLobbyState(lobby);
    });
  }

  async submitGuess(
    userId: string,
    animeId: string,
    explicitCode?: string,
  ): Promise<
    | {
        correct: true;
        animeId: string;
        title: string;
        winner: MultiplayerRoundWinner;
        targetAnime: RevealedAnimeAnswer;
        answer: RevealedAnimeAnswer;
        droppedPack?: DroppedPack | null;
      }
    | { correct: false; animeId: string; title: string; cooldownMs?: number }
  > {
    const code = (
      explicitCode || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    const trimmedAnimeId = String(animeId ?? '').trim();
    if (!trimmedAnimeId) {
      throw new BadRequestException('ANIME_ID_REQUIRED');
    }

    const cooldownKey = `${code}:${userId}`;
    const now = Date.now();
    const lastAttempt = this.guessCooldowns.get(cooldownKey) ?? 0;
    const elapsed = now - lastAttempt;
    if (elapsed < MultiplayerService.GUESS_COOLDOWN_MS) {
      throw new BadRequestException('GUESS_COOLDOWN');
    }
    this.guessCooldowns.set(cooldownKey, now);

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.status !== 'PLAYING' || !lobby.roundState) {
        throw new BadRequestException('ROUND_NOT_ACTIVE');
      }

      const player = lobby.players.find((p) => p.userId === userId);
      if (!player) {
        throw new ForbiddenException('NOT_IN_LOBBY');
      }

      const authoritativeLang = normalizeSupportedLanguage(
        lobby.roundState.clueLang ?? lobby.settings.language,
        'uk',
      );
      const { displayTitle, matchesFranchise } = await this.evaluateGuess(
        trimmedAnimeId,
        lobby.roundState.targetAnimeId,
        authoritativeLang,
        lobby.roundState.targetRootAnilistId ?? null,
      );

      if (!matchesFranchise) {
        const attemptPayload: MultiplayerPlayerAttemptedPayload = {
          userId: player.userId,
          nickname: player.nickname,
          guessedTitle: displayTitle,
          timestamp: Date.now(),
        };
        this.server
          ?.to(this.roomName(code))
          .emit('lobby:player-attempted', attemptPayload);

        return {
          correct: false,
          animeId: trimmedAnimeId,
          title: displayTitle,
        };
      }

      // First correct guess wins the round immediately!
      this.clearStepTimer(code);

      const rs = lobby.roundState;
      let pointsAwarded: number;
      if (lobby.settings.mode === 'opening' || rs.opening) {
        const tier = getOpeningTierForStep(rs.currentStep);
        const stepDurationMs = Math.max(1000, rs.stepEndsAt - rs.stepStartedAt);
        const remainingMs = Math.max(0, rs.stepEndsAt - Date.now());
        const speedBonus = Math.round((remainingMs / stepDurationMs) * 250);
        pointsAwarded = tier.mpBasePoints + speedBonus;
      } else if (lobby.settings.mode === 'comments' || rs.comments) {
        const stageSpec = getCommentStageSpec(rs.currentStep);
        const stepDurationMs = Math.max(1000, rs.stepEndsAt - rs.stepStartedAt);
        const remainingMs = Math.max(0, rs.stepEndsAt - Date.now());
        const speedBonus = Math.round((remainingMs / stepDurationMs) * 250);
        pointsAwarded = stageSpec.mpBasePoints + speedBonus;
      } else {
        pointsAwarded = Math.max(
          10,
          (rs.totalSteps - rs.currentStep + 1) * 10,
        );
      }
      player.roundsWon += 1;
      player.score += pointsAwarded;

      const roundKey = `mp:${lobby.code}:${rs.roundToken}`;
      const droppedPack = this.packDropService
        ? await this.packDropService.rollAndAward(player.userId, roundKey)
        : null;

      const winner: MultiplayerRoundWinner = {
        userId: player.userId,
        nickname: player.nickname,
        avatarUrl: player.avatarUrl,
        guessedAtStep: rs.currentStep,
        pointsAwarded,
        droppedPack,
      };

      const solvedSet = new Set(rs.solvedUserIds ?? []);
      solvedSet.add(player.userId);
      rs.solvedUserIds = Array.from(solvedSet);

      const targetAnime = await this.finalizeRoundLocked(lobby, winner);
      return {
        correct: true,
        animeId: trimmedAnimeId,
        title: displayTitle,
        winner,
        targetAnime,
        answer: targetAnime,
        droppedPack,
      };
    });
  }

  async voteNextStep(
    userId: string,
    explicitCode?: string,
  ): Promise<{
    count: number;
    required: number;
    votesCount: number;
    votesRequired: number;
    voterIds: string[];
  }> {
    const code = (
      explicitCode || (await this.getUserLobbyCode(userId)) || ''
    )
      .trim()
      .toUpperCase();
    if (!code) {
      throw new NotFoundException('LOBBY_NOT_FOUND');
    }

    return this.withLobbyLock(code, async () => {
      const lobby = await this.getLobby(code);
      if (!lobby) {
        throw new NotFoundException('LOBBY_NOT_FOUND');
      }
      if (lobby.status !== 'PLAYING' || !lobby.roundState) {
        throw new BadRequestException('ROUND_NOT_ACTIVE');
      }

      const player = lobby.players.find((p) => p.userId === userId);
      if (!player) {
        throw new ForbiddenException('NOT_IN_LOBBY');
      }
      if (!player.connected) {
        throw new BadRequestException('PLAYER_DISCONNECTED');
      }

      const rs = lobby.roundState;
      if (this.getSolvedUserIds(rs).has(userId)) {
        throw new BadRequestException('ALREADY_SOLVED_ROUND');
      }

      if (!rs.nextStepVotes.includes(userId)) {
        rs.nextStepVotes.push(userId);
      }

      const result = await this.reconcileNextStepVotesLocked(lobby);
      return {
        count: result.count,
        required: result.required,
        votesCount: result.votesCount,
        votesRequired: result.votesRequired,
        voterIds: result.voterIds,
      };
    });
  }

  private async startNextRoundInternal(code: string): Promise<void> {
    const normalizedCode = code.trim().toUpperCase();

    // Step 1: Read lobby settings & decide if game is finished (guarded against concurrent starts)
    const prep = await this.withLobbyLock(normalizedCode, async () => {
      if (this.generatingLobbies.has(normalizedCode)) {
        return null;
      }

      const lobby = await this.getLobby(normalizedCode);
      if (!lobby || lobby.players.length === 0) {
        return null;
      }
      if (lobby.status === 'PLAYING' || lobby.status === 'FINISHED') {
        return null;
      }

      if (lobby.currentRound >= lobby.settings.roundsCount) {
        this.clearStepTimer(normalizedCode);
        this.clearNextRoundTimer(normalizedCode);
        lobby.status = 'FINISHED';
        lobby.roundState = null;

        const sortedPlayers = this.buildSortedLeaderboard(lobby.players);
        const ratingAdjusted = sortedPlayers.length >= 2;

        if (ratingAdjusted) {
          try {
            const ratingResults =
              await this.ratingService.applyMultiplayerMatchResults(
                sortedPlayers,
              );
            lobby.players = lobby.players.map((p) => {
              const res = ratingResults.get(p.userId);
              return res
                ? {
                    ...p,
                    ratingDelta: res.ratingDelta,
                    newRating: res.newRating,
                  }
                : { ...p, ratingDelta: 0 };
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(
              `Failed to apply multiplayer rating updates for lobby=${normalizedCode}: ${msg}`,
            );
          }
        } else {
          lobby.players = lobby.players.map((p) => ({
            ...p,
            ratingDelta: 0,
          }));
        }

        await this.saveLobby(lobby);

        const leaderboard = this.buildSortedLeaderboard(lobby.players);
        this.server
          ?.to(this.roomName(normalizedCode))
          .emit('lobby:game-finished', {
            code: lobby.code,
            leaderboard,
            roundsCount: lobby.settings.roundsCount,
            ratingAdjusted,
          });
        await this.broadcastLobbyState(lobby);
        return null;
      }

      this.generatingLobbies.add(normalizedCode);
      const nextRoundNumber = lobby.currentRound + 1;
      const clueLang = normalizeSupportedLanguage(lobby.settings.language, 'uk');
      this.server?.to(this.roomName(normalizedCode)).emit('lobby:round-loading', {
        code: lobby.code,
        nextRound: nextRoundNumber,
        roundsCount: lobby.settings.roundsCount,
        mode: lobby.settings.mode,
        clueLang,
      });

      return {
        settings: { ...lobby.settings, language: clueLang },
        usedAnimeIds: [...lobby.usedAnimeIds],
        usedFranchiseIds: [...(lobby.usedFranchiseIds ?? [])],
        recentFranchiseIds: [...(lobby.recentFranchiseIds ?? [])],
        usedOpeningIds: [...(lobby.usedOpeningIds ?? [])],
        usedCommentIds: [...(lobby.usedCommentIds ?? [])],
        nextRoundNumber,
        clueLang,
      };
    });

    if (!prep) {
      return;
    }

    try {
      // Step 2: Generate round content OUTSIDE the lobby lock (can take a few seconds for AI/AniList)
      let generatedRound:
        | {
            mode: 'text';
            targetAnimeId: string;
            targetAnilistId: number | null;
            targetRootAnilistId?: number | null;
            clues: GameClueItem[];
            clueLang: SupportedLanguage;
          }
        | {
            mode: 'image';
            targetAnimeId: string;
            targetAnilistId: number | null;
            targetRootAnilistId?: number | null;
            images: ImagePackItem[];
            imageCategory: ImageGameCategory;
            clueLang: SupportedLanguage;
          }
        | {
            mode: 'opening';
            targetAnimeId: string;
            targetAnilistId: number | null;
            targetRootAnilistId: number;
            didResetExclusionWindow: boolean;
            opening: MultiplayerOpeningRoundData;
            clueLang: SupportedLanguage;
          }
        | {
            mode: 'comments';
            targetAnimeId: string;
            targetAnilistId: number | null;
            targetRootAnilistId: number;
            didResetExclusionWindow: boolean;
            comments: StoredRoundComment[];
            clueLang: SupportedLanguage;
          };

      try {
        if (prep.settings.mode === 'opening') {
          const opRound = await this.generateOpeningRound(
            prep.usedAnimeIds,
            prep.usedFranchiseIds,
            prep.recentFranchiseIds,
            prep.usedOpeningIds,
          );
          generatedRound = {
            mode: 'opening',
            targetAnimeId: opRound.targetAnimeId,
            targetAnilistId: opRound.targetAnilistId,
            targetRootAnilistId: opRound.targetRootAnilistId,
            didResetExclusionWindow: opRound.didResetExclusionWindow,
            opening: opRound.opening,
            clueLang: prep.clueLang,
          };

          // Emit obfuscated proxy audio URL immediately so all clients buffer
          // the opening BEFORE the round countdown timer starts (3s intermission)
          const preloadPayload = {
            code: normalizedCode,
            nextRound: prep.nextRoundNumber,
            roundsCount: prep.settings.roundsCount,
            mode: 'opening' as const,
            clueLang: prep.clueLang,
            preloadAudioUrl: opRound.opening.audioUrl,
            preloadMs: MultiplayerService.OPENING_PRELOAD_INTERMISSION_MS,
          };
          this.server
            ?.to(this.roomName(normalizedCode))
            .emit('lobby:round-loading', preloadPayload);
          this.server
            ?.to(this.roomName(normalizedCode))
            .emit('lobby:audio-preload', preloadPayload);

          await new Promise<void>((resolve) =>
            setTimeout(
              resolve,
              MultiplayerService.OPENING_PRELOAD_INTERMISSION_MS,
            ),
          );
        } else if (prep.settings.mode === 'comments') {
          const commentRound = await this.generateCommentsRound(
            prep.usedAnimeIds,
            prep.usedFranchiseIds,
            prep.recentFranchiseIds,
            prep.usedCommentIds,
          );
          generatedRound = {
            mode: 'comments',
            targetAnimeId: commentRound.targetAnimeId,
            targetAnilistId: commentRound.targetAnilistId,
            targetRootAnilistId: commentRound.targetRootAnilistId,
            didResetExclusionWindow: commentRound.didResetExclusionWindow,
            comments: commentRound.comments,
            clueLang: prep.clueLang,
          };
        } else if (prep.settings.mode === 'image') {
          const imgRound = await this.generateImageRound(
            prep.settings.imageCategory,
            prep.usedAnimeIds,
          );
          generatedRound = {
            mode: 'image',
            targetAnimeId: imgRound.targetAnimeId,
            targetAnilistId: imgRound.targetAnilistId,
            images: imgRound.images,
            imageCategory: prep.settings.imageCategory,
            clueLang: prep.clueLang,
          };
        } else {
          const textRound = await this.generateTextRound(
            prep.clueLang,
            prep.usedAnimeIds,
          );
          generatedRound = {
            mode: 'text',
            targetAnimeId: textRound.targetAnimeId,
            targetAnilistId: textRound.targetAnilistId,
            clues: textRound.clues,
            clueLang: prep.clueLang,
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `Failed to prepare round for lobby=${normalizedCode}: ${msg}`,
        );
        this.server?.to(this.roomName(normalizedCode)).emit('lobby:error', {
          code: 'ROUND_GENERATION_FAILED',
          message: 'Failed to prepare the next round. Please try again.',
        });
        await this.withLobbyLock(normalizedCode, async () => {
          const lobby = await this.getLobby(normalizedCode);
          if (lobby && lobby.currentRound === 0) {
            lobby.status = 'WAITING';
            await this.saveLobby(lobby);
            await this.broadcastLobbyState(lobby);
          }
        });
        return;
      }

      // Step 3: Commit round state inside lock and start step 1 timer
      await this.withLobbyLock(normalizedCode, async () => {
        const lobby = await this.getLobby(normalizedCode);
        if (
          !lobby ||
          lobby.players.length === 0 ||
          lobby.status === 'FINISHED' ||
          lobby.currentRound !== prep.nextRoundNumber - 1
        ) {
          return;
        }

        const now = Date.now();
        const roundToken = crypto.randomBytes(16).toString('hex');
        const totalSteps =
          generatedRound.mode === 'text'
            ? 6
            : generatedRound.mode === 'comments'
              ? 5
              : 4;
        const stepEndsAt = now + lobby.settings.stepTimeSec * 1000;

        const roundState: MultiplayerRoundState = {
          roundToken,
          targetAnimeId: generatedRound.targetAnimeId,
          targetAnilistId: generatedRound.targetAnilistId,
          ...(generatedRound.targetRootAnilistId != null
            ? { targetRootAnilistId: generatedRound.targetRootAnilistId }
            : {}),
          clueLang: generatedRound.clueLang,
          currentStep: 1,
          totalSteps,
          stepStartedAt: now,
          stepEndsAt,
          nextStepVotes: [],
          solvedUserIds: [],
          winnerUserId: null,
          winner: null,
          targetAnime: null,
          ...(generatedRound.mode === 'text'
            ? { clues: generatedRound.clues }
            : generatedRound.mode === 'opening'
              ? { opening: generatedRound.opening }
              : generatedRound.mode === 'comments'
                ? { comments: generatedRound.comments }
                : {
                    images: generatedRound.images,
                    imageCategory: generatedRound.imageCategory,
                  }),
        };

        lobby.currentRound = prep.nextRoundNumber;
        lobby.status = 'PLAYING';
        lobby.usedAnimeIds = [
          ...lobby.usedAnimeIds.filter(
            (id) => id !== generatedRound.targetAnimeId,
          ),
          generatedRound.targetAnimeId,
        ].slice(-50);

        const chosenRootId =
          generatedRound.targetRootAnilistId ??
          (generatedRound.targetAnilistId != null
            ? (this.animeService.resolveRootAnilistIdByAnilistId?.(
                generatedRound.targetAnilistId,
              ) ?? generatedRound.targetAnilistId)
            : null);

        if (chosenRootId != null && Number.isInteger(chosenRootId) && chosenRootId > 0) {
          const prevMatchFranchises = lobby.usedFranchiseIds ?? [];
          lobby.usedFranchiseIds = [
            ...prevMatchFranchises.filter((id) => id !== chosenRootId),
            chosenRootId,
          ];

          const shouldResetRecent =
            (generatedRound.mode === 'opening' ||
              generatedRound.mode === 'comments') &&
            generatedRound.didResetExclusionWindow;
          const baseRecent = shouldResetRecent
            ? lobby.usedFranchiseIds
            : (lobby.recentFranchiseIds ?? []);
          lobby.recentFranchiseIds = [
            ...baseRecent.filter((id) => id !== chosenRootId),
            chosenRootId,
          ].slice(-MultiplayerService.ROOM_RECENT_FRANCHISE_LIMIT);
        }

        if (
          generatedRound.mode === 'opening' &&
          generatedRound.opening.openingId
        ) {
          const prevOpenings = lobby.usedOpeningIds ?? [];
          lobby.usedOpeningIds = [
            ...prevOpenings.filter(
              (id) => id !== generatedRound.opening.openingId,
            ),
            generatedRound.opening.openingId,
          ].slice(-MultiplayerService.ROOM_RECENT_OPENING_LIMIT);
        }

        if (generatedRound.mode === 'comments') {
          const prevCommentIds = lobby.usedCommentIds ?? [];
          const pickedIds = generatedRound.comments.map((c) => c.id);
          const pickedSet = new Set(pickedIds);
          lobby.usedCommentIds = [
            ...prevCommentIds.filter((id) => !pickedSet.has(id)),
            ...pickedIds,
          ].slice(-MultiplayerService.ROOM_RECENT_COMMENT_LIMIT);
        }

        lobby.roundState = roundState;

        await this.saveLobby(lobby);
        const clientLobby = await this.broadcastLobbyState(lobby);

        this.server
          ?.to(this.roomName(normalizedCode))
          .emit('lobby:round-started', {
            code: lobby.code,
            currentRound: lobby.currentRound,
            roundsCount: lobby.settings.roundsCount,
            clueLang: generatedRound.clueLang,
            roundState: clientLobby.roundState,
          });

        this.scheduleStepTimer(
          normalizedCode,
          roundToken,
          1,
          lobby.settings.stepTimeSec * 1000,
        );
      });
    } finally {
      this.generatingLobbies.delete(normalizedCode);
    }
  }

  private scheduleStepTimer(
    code: string,
    roundToken: string,
    expectedStep: number,
    delayMs: number,
  ): void {
    this.clearStepTimer(code);
    const timer = setTimeout(() => {
      this.stepTimers.delete(code.toUpperCase());
      void this.handleStepTimeout(code, roundToken, expectedStep);
    }, delayMs);
    this.stepTimers.set(code.toUpperCase(), timer);
  }

  private clearStepTimer(code: string): void {
    const key = code.toUpperCase();
    const existing = this.stepTimers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.stepTimers.delete(key);
    }
  }

  private scheduleNextRoundTimer(code: string, delayMs: number): void {
    this.clearNextRoundTimer(code);
    const timer = setTimeout(() => {
      this.nextRoundTimers.delete(code.toUpperCase());
      void this.startNextRoundInternal(code);
    }, delayMs);
    this.nextRoundTimers.set(code.toUpperCase(), timer);
  }

  private clearNextRoundTimer(code: string): void {
    const key = code.toUpperCase();
    const existing = this.nextRoundTimers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.nextRoundTimers.delete(key);
    }
  }

  private clearDisconnectTimer(userId: string): void {
    const existing = this.disconnectTimers.get(userId);
    if (existing) {
      clearTimeout(existing);
      this.disconnectTimers.delete(userId);
    }
  }

  private async handleStepTimeout(
    code: string,
    roundToken: string,
    expectedStep: number,
  ): Promise<void> {
    try {
      await this.withLobbyLock(code, async () => {
        const lobby = await this.getLobby(code);
        if (
          !lobby ||
          lobby.status !== 'PLAYING' ||
          !lobby.roundState ||
          lobby.roundState.roundToken !== roundToken ||
          lobby.roundState.currentStep !== expectedStep
        ) {
          return;
        }

        await this.advanceStepOrEndRoundLocked(lobby);
      });
    } catch (err) {
      this.logger.warn(
        `Step timeout handler failed for lobby=${code}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async advanceStepOrEndRoundLocked(
    lobby: MultiplayerLobby,
  ): Promise<void> {
    const rs = lobby.roundState;
    if (!rs) return;

    if (rs.currentStep < rs.totalSteps) {
      rs.currentStep += 1;
      rs.nextStepVotes = [];
      rs.stepStartedAt = Date.now();
      rs.stepEndsAt = rs.stepStartedAt + lobby.settings.stepTimeSec * 1000;

      await this.saveLobby(lobby);

      const requiredVotes = this.getRequiredNextStepVotes(lobby);
      const clueLang = normalizeSupportedLanguage(
        rs.clueLang ?? lobby.settings.language,
        'uk',
      );
      const unlockedClues = rs.clues ? rs.clues.slice(0, rs.currentStep) : undefined;
      const unlockedImages = rs.images
        ? rs.images
            .filter((img) => img.step <= rs.currentStep)
            .map((img) => ({
              step: img.step,
              tier: img.tier,
              url: `/api/multiplayer/media/${lobby.code}/${rs.roundToken}/${img.step}`,
            }))
        : undefined;

      const unlockedComments = rs.comments
        ? serializeCommentsForClient(rs.comments, rs.currentStep, false)
        : undefined;

      this.server?.to(this.roomName(lobby.code)).emit('lobby:step-unlocked', {
        code: lobby.code,
        roundToken: rs.roundToken,
        clueLang,
        currentStep: rs.currentStep,
        totalSteps: rs.totalSteps,
        stepStartedAt: rs.stepStartedAt,
        stepEndsAt: rs.stepEndsAt,
        requiredVotes,
        votesCount: 0,
        votesRequired: requiredVotes,
        ...(rs.opening
          ? {
              openingAudioUrl: rs.opening.audioUrl,
              unlockedEndSec: getOpeningTierForStep(rs.currentStep).endSec,
            }
          : {}),
        ...(unlockedComments
          ? {
              comments: unlockedComments,
              isUnredacted: rs.currentStep >= 5,
            }
          : {}),
        ...(unlockedClues
          ? {
              clue: unlockedClues[unlockedClues.length - 1],
              clues: unlockedClues,
            }
          : {}),
        ...(unlockedImages
          ? {
              image: unlockedImages[unlockedImages.length - 1],
              images: unlockedImages,
            }
          : {}),
      });

      this.server?.to(this.roomName(lobby.code)).emit('lobby:next-step-votes', {
        count: 0,
        required: requiredVotes,
        votesCount: 0,
        votesRequired: requiredVotes,
        voterIds: [],
      });

      await this.broadcastLobbyState(lobby);

      this.scheduleStepTimer(
        lobby.code,
        rs.roundToken,
        rs.currentStep,
        lobby.settings.stepTimeSec * 1000,
      );
      return;
    }

    // Final step expired or skipped via vote -> nobody guessed in time
    await this.finalizeRoundLocked(lobby, null);
  }

  private async finalizeRoundLocked(
    lobby: MultiplayerLobby,
    winner: MultiplayerRoundWinner | null,
  ): Promise<RevealedAnimeAnswer> {
    const rs = lobby.roundState;
    if (!rs) {
      throw new BadRequestException('ROUND_NOT_ACTIVE');
    }

    this.clearStepTimer(lobby.code);

    const roundEndsAt = Date.now() + MultiplayerService.ROUND_RESULT_DELAY_MS;
    const targetAnime =
      rs.targetAnime ?? (await this.buildRevealedAnswer(rs.targetAnimeId));
    const clueLang = normalizeSupportedLanguage(
      rs.clueLang ?? lobby.settings.language,
      'uk',
    );

    lobby.status = 'ROUND_RESULT';
    rs.winnerUserId = winner ? winner.userId : null;
    rs.winner = winner;
    rs.targetAnime = targetAnime;
    rs.nextStepVotes = [];
    rs.roundEndsAt = roundEndsAt;

    await this.saveLobby(lobby);
    const leaderboard = this.buildSortedLeaderboard(lobby.players);

    const imageLabels = rs.images
      ? rs.images.map((item) => ({
          step: item.step,
          tier: item.tier,
          label: item.label,
        }))
      : undefined;

    const images = rs.images
      ? rs.images.map((item) => ({
          step: item.step,
          tier: item.tier,
          url: `/api/multiplayer/media/${lobby.code}/${rs.roundToken}/${item.step}`,
          label: item.label,
        }))
      : undefined;

    const openingMeta: OpeningMetadata | undefined = rs.opening
      ? {
          slug: rs.opening.slug,
          songTitle: rs.opening.songTitle,
          artistName: rs.opening.artistName,
          sourceAnilistId: rs.opening.sourceAnilistId,
        }
      : undefined;

    const revealedComments = rs.comments
      ? serializeCommentsForClient(rs.comments, rs.currentStep, true)
      : undefined;

    this.server?.to(this.roomName(lobby.code)).emit('lobby:round-ended', {
      code: lobby.code,
      roundToken: rs.roundToken,
      clueLang,
      currentRound: lobby.currentRound,
      roundsCount: lobby.settings.roundsCount,
      winner,
      targetAnime,
      answer: targetAnime,
      ...(imageLabels ? { imageLabels } : {}),
      ...(images ? { images } : {}),
      ...(rs.opening ? { openingAudioUrl: rs.opening.audioUrl } : {}),
      ...(openingMeta ? { openingMeta } : {}),
      ...(revealedComments
        ? { comments: revealedComments, isUnredacted: true }
        : {}),
      ...(rs.clues ? { clues: rs.clues } : {}),
      leaderboard,
      roundEndsAt,
      isFinalRound: lobby.currentRound >= lobby.settings.roundsCount,
    });

    await this.broadcastLobbyState(lobby, targetAnime);
    this.scheduleNextRoundTimer(
      lobby.code,
      MultiplayerService.ROUND_RESULT_DELAY_MS,
    );
    return targetAnime;
  }

  /**
   * Anti-spoiler server-side media proxy for multiplayer image rounds.
   */
  async fetchProxiedImage(
    rawCode: string,
    rawToken: string,
    rawStep: string,
  ): Promise<ProxiedMultiplayerImage> {
    const code = (rawCode ?? '').trim().toUpperCase();
    const token = (rawToken ?? '').trim();
    if (!code || !/^[a-f0-9]{16,64}$/i.test(token)) {
      throw new NotFoundException('Invalid lobby or round token');
    }

    const step = Number.parseInt(rawStep, 10);
    if (!Number.isInteger(step) || step < 1 || step > 4) {
      throw new BadRequestException('Step must be an integer between 1 and 4');
    }

    const lobby = await this.getLobby(code);
    if (!lobby || !lobby.roundState || lobby.roundState.roundToken !== token) {
      throw new NotFoundException('Multiplayer round not found or expired');
    }

    if (lobby.status === 'PLAYING' && step > lobby.roundState.currentStep) {
      throw new ForbiddenException('This image step has not been unlocked yet');
    }

    const item = lobby.roundState.images?.find((i) => i.step === step);
    if (!item?.url) {
      throw new NotFoundException(`Image for step ${step} not found`);
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      MultiplayerService.PROXY_TIMEOUT_MS,
    );

    try {
      const upstream = await fetch(item.url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': MultiplayerService.PROXY_USER_AGENT,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
      });

      if (!upstream.ok) {
        if (upstream.status === 404 || upstream.status === 410) {
          await this.imageSourceService.invalidateCachedPool(
            Number.parseInt(lobby.roundState.targetAnimeId, 10),
            lobby.roundState.imageCategory ?? lobby.settings.imageCategory,
          );
        }
        throw new ServiceUnavailableException(
          'Failed to fetch image from upstream media source',
        );
      }

      const rawType = (upstream.headers.get('content-type') ?? '').trim();
      const contentType = rawType.split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) {
        throw new ServiceUnavailableException(
          'Upstream media source returned non-image content',
        );
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length === 0) {
        throw new ServiceUnavailableException(
          'Upstream media source returned an empty image',
        );
      }

      return { buffer, contentType };
    } catch (err) {
      if (
        err instanceof ServiceUnavailableException ||
        err instanceof NotFoundException ||
        err instanceof ForbiddenException
      ) {
        throw err;
      }
      throw new ServiceUnavailableException(
        'Failed to fetch image from upstream media source',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async generateTextRound(
    lang: SupportedLanguage,
    usedAnimeIds: string[],
  ): Promise<{
    targetAnimeId: string;
    targetAnilistId: number | null;
    clues: GameClueItem[];
  }> {
    // Use popular tier (streak = 4 -> top 400 well-known root franchises) for party play
    const triedIds = new Set<string>(usedAnimeIds);
    let candidate = await this.animeService.getRandomAnime(
      Array.from(triedIds),
      4,
    );
    for (let attempt = 0; attempt < 10; attempt++) {
      if (!candidate.isSequel && !hasExplicitSequelIndicator(candidate)) {
        break;
      }
      triedIds.add(String(candidate.id));
      candidate = await this.animeService.getRandomAnime(
        Array.from(triedIds),
        4,
      );
    }

    const enriched = await this.animeEnrichmentService.ensureEnriched(
      String(candidate.id),
    );
    const generated = await this.aiClueService.generateClues(enriched, lang);

    return {
      targetAnimeId: String(enriched.id),
      targetAnilistId: enriched.anilistId ?? null,
      clues: this.formatClueItems(generated),
    };
  }

  private async generateImageRound(
    category: ImageGameCategory,
    usedAnimeIds: string[],
  ): Promise<{
    targetAnimeId: string;
    targetAnilistId: number | null;
    images: ImagePackItem[];
  }> {
    const triedIds = new Set<string>(usedAnimeIds);

    for (
      let attempt = 1;
      attempt <= MultiplayerService.MAX_IMAGE_CANDIDATE_RETRIES;
      attempt++
    ) {
      const candidate = await this.animeService.getRandomAnime(
        Array.from(triedIds),
        4,
      );
      triedIds.add(String(candidate.id));
      if (candidate.isSequel || hasExplicitSequelIndicator(candidate)) {
        continue;
      }

      const pool = await this.imageSourceService.getOrCreateImagePool(
        candidate,
        category,
      );
      const sampled = pool ? this.sampleFourItemsFromPool(pool) : null;
      if (sampled && sampled.length === 4) {
        return {
          targetAnimeId: String(candidate.id),
          targetAnilistId: candidate.anilistId ?? null,
          images: sampled,
        };
      }
    }

    throw new ServiceUnavailableException(
      `Could not find an anime with 4 valid "${category}" images.`,
    );
  }

  private sampleFourItemsFromPool(pool: TieredImagePool): ImagePackItem[] | null {
    const usedUrls = new Set<string>();
    const usedLabels = new Set<string>();
    const sampled: ImagePackItem[] = [];

    const pickUnusedRandom = (
      entries: ImagePoolEntry[],
    ): ImagePoolEntry | null => {
      const available = entries.filter(
        (entry) =>
          !usedUrls.has(entry.url) &&
          !usedLabels.has(entry.label.toLowerCase()),
      );
      if (available.length === 0) return null;
      return available[Math.floor(Math.random() * available.length)];
    };

    for (let tierIdx = 0; tierIdx < STEP_TIERS.length; tierIdx++) {
      const targetTier = STEP_TIERS[tierIdx];
      let picked = pickUnusedRandom(pool.buckets[targetTier] ?? []);

      if (!picked) {
        for (let dist = 1; dist < STEP_TIERS.length; dist++) {
          const lowerIdx = tierIdx - dist;
          if (lowerIdx >= 0) {
            picked = pickUnusedRandom(pool.buckets[STEP_TIERS[lowerIdx]] ?? []);
            if (picked) break;
          }
          const upperIdx = tierIdx + dist;
          if (upperIdx < STEP_TIERS.length) {
            picked = pickUnusedRandom(pool.buckets[STEP_TIERS[upperIdx]] ?? []);
            if (picked) break;
          }
        }
      }

      if (!picked) return null;

      usedUrls.add(picked.url);
      usedLabels.add(picked.label.toLowerCase());
      sampled.push({
        step: (tierIdx + 1) as 1 | 2 | 3 | 4,
        tier: targetTier,
        url: picked.url,
        label: picked.label,
      });
    }

    return sampled.length === 4 ? sampled : null;
  }

  private formatClueItems(generated: GeneratedClueSet): GameClueItem[] {
    return [
      { step: 1, difficulty: 'HARD', text: generated.hard[0] },
      { step: 2, difficulty: 'HARD', text: generated.hard[1] },
      { step: 3, difficulty: 'MEDIUM', text: generated.medium[0] },
      { step: 4, difficulty: 'MEDIUM', text: generated.medium[1] },
      { step: 5, difficulty: 'EASY', text: generated.easy[0] },
      { step: 6, difficulty: 'EASY', text: generated.easy[1] },
    ];
  }

  private async generateOpeningRound(
    usedAnimeIds: string[],
    usedFranchiseIds: number[] = [],
    recentFranchiseIds: number[] = [],
    usedOpeningIds: string[] = [],
  ): Promise<{
    targetAnimeId: string;
    targetAnilistId: number | null;
    targetRootAnilistId: number;
    didResetExclusionWindow: boolean;
    opening: MultiplayerOpeningRoundData;
  }> {
    if (!this.openingGameService) {
      throw new ServiceUnavailableException(
        'Opening mode service is not configured.',
      );
    }

    const numericUsedIds = usedAnimeIds
      .map((id) => Number.parseInt(id, 10))
      .filter((id) => Number.isInteger(id) && id > 0);
    const derivedRoots = numericUsedIds
      .map((id) => this.animeService.resolveFranchiseRootAnilistId?.(id) ?? null)
      .filter((id): id is number => id != null);

    // Hard exclusions: current-match franchises NEVER repeat within the same match.
    const hardExcludeRoots = Array.from(
      new Set([...usedFranchiseIds, ...derivedRoots]),
    );
    // Soft exclusions: retain last 30 franchises across rematches in the same room.
    const softExcludeRoots = Array.from(
      new Set([...recentFranchiseIds, ...hardExcludeRoots]),
    );

    // Use popular tier (streak = 4 -> top 400 franchises) with 2-step uniform selection
    const { opening: selected, didResetExclusionWindow } =
      await this.openingGameService.pickRandomOpeningWithMeta({
        excludeRootAnilistIds: softExcludeRoots,
        hardExcludeRootAnilistIds: hardExcludeRoots,
        excludeAnimeIds: numericUsedIds,
        excludeOpeningIds: usedOpeningIds,
        currentStreak: 4,
        resetKeepRecentCount: 5,
      });

    const { token, proxyUrl } =
      await this.openingGameService.registerAudioToken(
        selected.audioUrl,
        selected.videoUrl,
        MultiplayerService.LOBBY_TTL_SECONDS,
      );

    return {
      targetAnimeId: String(selected.animeId),
      targetAnilistId: selected.rootAnilistId,
      targetRootAnilistId: selected.rootAnilistId,
      didResetExclusionWindow,
      opening: {
        openingId: selected.id,
        audioToken: token,
        audioUrl: proxyUrl,
        slug: selected.slug,
        songTitle: selected.songTitle,
        artistName: selected.artistName,
        sourceAnilistId: selected.sourceAnilistId,
      },
    };
  }

  private async generateCommentsRound(
    usedAnimeIds: string[],
    usedFranchiseIds: number[] = [],
    recentFranchiseIds: number[] = [],
    usedCommentIds: string[] = [],
  ): Promise<{
    targetAnimeId: string;
    targetAnilistId: number | null;
    targetRootAnilistId: number;
    didResetExclusionWindow: boolean;
    comments: StoredRoundComment[];
  }> {
    if (!this.commentGameService) {
      throw new ServiceUnavailableException(
        'Comment guessing mode service is not configured.',
      );
    }

    const numericUsedIds = usedAnimeIds
      .map((id) => Number.parseInt(id, 10))
      .filter((id) => Number.isInteger(id) && id > 0);
    const derivedRoots = numericUsedIds
      .map((id) => this.animeService.resolveFranchiseRootAnilistId?.(id) ?? null)
      .filter((id): id is number => id != null);

    // Hard exclusions: current-match franchises NEVER repeat within the same match.
    const hardExcludeRoots = Array.from(
      new Set([...usedFranchiseIds, ...derivedRoots]),
    );
    // Soft exclusions: retain last 30 franchises across rematches in the same room.
    const softExcludeRoots = Array.from(
      new Set([...recentFranchiseIds, ...hardExcludeRoots]),
    );

    const { pack, didResetExclusionWindow } =
      await this.commentGameService.pickRandomCommentPackWithMeta({
        excludeRootAnilistIds: softExcludeRoots,
        hardExcludeRootAnilistIds: hardExcludeRoots,
        excludeAnimeIds: numericUsedIds,
        seenCommentIds: usedCommentIds,
        currentStreak: 4,
        resetKeepRecentCount: 5,
      });

    return {
      targetAnimeId: String(pack.animeId),
      targetAnilistId: pack.rootAnilistId,
      targetRootAnilistId: pack.rootAnilistId,
      didResetExclusionWindow,
      comments: pack.comments,
    };
  }

  private async evaluateGuess(
    guessedAnimeId: string,
    targetAnimeId: string,
    lang: SupportedLanguage,
    targetRootAnilistId?: number | null,
  ): Promise<{ displayTitle: string; matchesFranchise: boolean }> {
    return this.animeService.evaluateGuessFast(
      guessedAnimeId,
      targetAnimeId,
      lang,
      targetRootAnilistId,
    );
  }

  private async buildRevealedAnswer(
    targetAnimeId: string,
  ): Promise<RevealedAnimeAnswer> {
    const numericId = Number.parseInt(targetAnimeId, 10);
    const anime = await this.animeService.findPublicById(numericId);
    return {
      id: String(anime.id),
      anilistId: anime.anilistId,
      titleEn: anime.titleEn,
      titleRomaji: anime.titleRomaji,
      titleJa: anime.titleJa,
      titleUk: anime.titleUk,
      titleRu: anime.titleRu,
      synonyms: anime.synonyms ?? [],
      coverUrl: anime.coverUrl,
      year: anime.year ?? null,
    };
  }
}
