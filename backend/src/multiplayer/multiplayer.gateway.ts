import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { ACCESS_TOKEN_COOKIE } from '../auth/auth.constants';
import type { AccessTokenPayload } from '../auth/strategies/jwt.strategy';
import { createCorsOriginChecker } from '../common/cors.util';
import { FriendsService } from '../friends/friends.service';
import { PresenceService } from '../presence/presence.service';
import { UsersService } from '../users/users.service';
import { MultiplayerService, SocketUserInfo } from './multiplayer.service';
import type {
  CreateLobbyPayload,
  UpdateLobbySettingsPayload,
} from './multiplayer.types';

interface AuthedSocket extends Socket {
  data: {
    userId?: string;
    nickname?: string;
    avatarUrl?: string | null;
  };
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

@WebSocketGateway({
  namespace: '/multiplayer',
  transports: ['websocket', 'polling'],
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      createCorsOriginChecker(process.env.CORS_ORIGIN, process.env.NODE_ENV)(
        origin,
        callback,
      );
    },
    credentials: true,
  },
})
export class MultiplayerGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(MultiplayerGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly friendsService: FriendsService,
    private readonly presenceService: PresenceService,
    private readonly multiplayerService: MultiplayerService,
  ) {}

  afterInit(server: Server): void {
    this.presenceService.setServer(server);
    this.multiplayerService.setServer(server);
    this.logger.log('Multiplayer WebSocket Gateway initialized (/multiplayer)');
  }

  private extractJwtFromSocket(socket: Socket): string | null {
    const authToken = socket.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }

    const authHeader = socket.handshake.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }

    const cookies = parseCookieHeader(socket.handshake.headers?.cookie);
    const cookieToken = cookies[ACCESS_TOKEN_COOKIE];
    if (cookieToken && cookieToken.length > 0) {
      return cookieToken;
    }

    return null;
  }

  private getSocketUser(socket: AuthedSocket): SocketUserInfo | null {
    if (!socket.data.userId || !socket.data.nickname) {
      return null;
    }
    return {
      userId: socket.data.userId,
      nickname: socket.data.nickname,
      avatarUrl: socket.data.avatarUrl ?? null,
    };
  }

  private formatError(err: unknown): { ok: false; error: string } {
    if (err instanceof Error && err.message) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: 'UNKNOWN_ERROR' };
  }

  async handleConnection(socket: AuthedSocket): Promise<void> {
    const token = this.extractJwtFromSocket(socket);
    if (!token) {
      socket.emit('auth:error', { error: 'UNAUTHORIZED' });
      socket.disconnect(true);
      return;
    }

    try {
      const secret = this.configService.get<string>(
        'JWT_ACCESS_SECRET',
        'dev-local-access-secret-9f8e7d6c5b4a3210-anime-guesser',
      );
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
        token,
        { secret },
      );

      if (!payload?.sub || payload.type !== 'access') {
        throw new Error('Invalid access token');
      }

      const user = await this.usersService.findById(payload.sub);
      socket.data.userId = user.id;
      socket.data.nickname = user.username;
      socket.data.avatarUrl = user.avatarUrl;

      await socket.join(`user:${user.id}`);

      const cameOnline = this.presenceService.registerSocket(user.id, socket.id);
      if (cameOnline) {
        void this.notifyFriendsPresence(user.id, true);
      }

      // Seamlessly reconnect to any active lobby stored in Redis
      const activeLobby =
        await this.multiplayerService.reconnectUserToActiveLobby({
          userId: user.id,
          nickname: user.username,
          avatarUrl: user.avatarUrl,
        });

      if (activeLobby) {
        await socket.join(`lobby:${activeLobby.code}`);
        socket.emit('lobby:state', activeLobby);
      }
    } catch {
      socket.emit('auth:error', { error: 'UNAUTHORIZED' });
      socket.disconnect(true);
    }
  }

  async handleDisconnect(socket: AuthedSocket): Promise<void> {
    const userId = socket.data.userId;
    if (!userId) return;

    const wentOffline = this.presenceService.unregisterSocket(
      userId,
      socket.id,
    );
    if (wentOffline) {
      void this.notifyFriendsPresence(userId, false);
      await this.multiplayerService.handlePlayerDisconnected(userId);
    }
  }

  private async notifyFriendsPresence(
    userId: string,
    isOnline: boolean,
  ): Promise<void> {
    try {
      const friendIds = await this.friendsService.getAcceptedFriendIds(userId);
      for (const friendId of friendIds) {
        this.presenceService.emitToUser(friendId, 'friend:presence', {
          userId,
          isOnline,
        });
      }
    } catch {
      // Ignore presence broadcast failure
    }
  }

  @SubscribeMessage('lobby:create')
  async handleCreateLobby(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload: CreateLobbyPayload,
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      const lobby = await this.multiplayerService.createLobby(user, payload);
      await socket.join(`lobby:${lobby.code}`);
      socket.emit('lobby:state', lobby);
      return { ok: true, lobby };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:join')
  async handleJoinLobby(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload: { code?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      const lobby = await this.multiplayerService.joinLobby(
        user,
        payload?.code ?? '',
      );
      await socket.join(`lobby:${lobby.code}`);
      socket.emit('lobby:state', lobby);
      return { ok: true, lobby };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:invite-friend')
  async handleInviteFriend(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload: { code?: string; targetUserId?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      if (!payload?.targetUserId) {
        return { ok: false, error: 'TARGET_USER_REQUIRED' };
      }
      const res = await this.multiplayerService.inviteFriend(
        user,
        payload.targetUserId,
        payload.code,
      );
      return { ok: true, ...res };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:update-settings')
  async handleUpdateSettings(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload: UpdateLobbySettingsPayload,
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      const lobby = await this.multiplayerService.updateSettings(
        user.userId,
        payload ?? {},
      );
      return { ok: true, lobby };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:kick')
  async handleKickPlayer(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload: { code?: string; targetUserId?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      if (!payload?.targetUserId) {
        return { ok: false, error: 'TARGET_USER_REQUIRED' };
      }
      const lobby = await this.multiplayerService.kickPlayer(
        user.userId,
        payload.targetUserId,
        payload.code,
      );
      return { ok: true, lobby };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:leave')
  async handleLeaveLobby(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload?: { code?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      await this.multiplayerService.leaveLobby(user.userId, payload?.code);
      return { ok: true };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:start')
  async handleStartGame(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload?: { code?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      await this.multiplayerService.startGame(user.userId, payload?.code);
      return { ok: true };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:guess')
  async handleGuess(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload: { code?: string; animeId?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      const result = await this.multiplayerService.submitGuess(
        user.userId,
        payload?.animeId ?? '',
        payload?.code,
      );

      if (result.correct) {
        socket.emit('lobby:guess-result', {
          correct: true,
          animeId: result.animeId,
          title: result.title,
          winner: result.winner,
          targetAnime: result.targetAnime,
          answer: result.answer,
          droppedPack: result.droppedPack ?? null,
        });
      } else {
        socket.emit('lobby:guess-result', {
          correct: false,
          animeId: result.animeId,
          title: result.title,
        });
      }

      return { ok: true, ...result };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:vote-next-step')
  async handleVoteNextStep(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload?: { code?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      const votes = await this.multiplayerService.voteNextStep(
        user.userId,
        payload?.code,
      );
      return { ok: true, ...votes };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:next-round')
  async handleNextRound(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload?: { code?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      await this.multiplayerService.hostAdvanceRound(
        user.userId,
        payload?.code,
      );
      return { ok: true };
    } catch (err) {
      return this.formatError(err);
    }
  }

  @SubscribeMessage('lobby:play-again')
  async handlePlayAgain(
    @ConnectedSocket() socket: AuthedSocket,
    @MessageBody() payload?: { code?: string },
  ) {
    const user = this.getSocketUser(socket);
    if (!user) return { ok: false, error: 'UNAUTHORIZED' };

    try {
      const lobby = await this.multiplayerService.playAgain(
        user.userId,
        payload?.code,
      );
      return { ok: true, lobby };
    } catch (err) {
      return this.formatError(err);
    }
  }
}
