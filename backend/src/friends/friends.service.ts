import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FriendshipStatus } from '@prisma/client';
import { PresenceService } from '../presence/presence.service';
import { PrismaService } from '../prisma/prisma.service';

export type RelationStatus =
  | 'NONE'
  | 'PENDING_OUTGOING'
  | 'PENDING_INCOMING'
  | 'ACCEPTED';

export interface FriendUserSummary {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  isOnline: boolean;
}

export interface FriendListItem extends FriendUserSummary {
  friendshipId: string;
  since: Date;
}

export interface FriendRequestListItem {
  id: string;
  createdAt: Date;
  user: FriendUserSummary;
}

export interface FriendsOverviewResponse {
  friends: FriendListItem[];
  incomingRequests: FriendRequestListItem[];
  outgoingRequests: FriendRequestListItem[];
}

export interface FriendSearchResultItem extends FriendUserSummary {
  friendshipStatus: RelationStatus;
  requestId: string | null;
}

@Injectable()
export class FriendsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly presenceService: PresenceService,
  ) {}

  private toUserSummary(user: {
    id: string;
    username: string;
    avatarUrl: string | null;
  }): FriendUserSummary {
    return {
      id: user.id,
      nickname: user.username,
      avatarUrl: user.avatarUrl,
      isOnline: this.presenceService.isOnline(user.id),
    };
  }

  async getFriendsOverview(userId: string): Promise<FriendsOverviewResponse> {
    const records = await this.prisma.friendship.findMany({
      where: {
        OR: [{ requesterId: userId }, { addresseeId: userId }],
      },
      include: {
        requester: {
          select: { id: true, username: true, avatarUrl: true },
        },
        addressee: {
          select: { id: true, username: true, avatarUrl: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const friends: FriendListItem[] = [];
    const incomingRequests: FriendRequestListItem[] = [];
    const outgoingRequests: FriendRequestListItem[] = [];

    for (const record of records) {
      if (record.status === FriendshipStatus.ACCEPTED) {
        const other =
          record.requesterId === userId ? record.addressee : record.requester;
        friends.push({
          ...this.toUserSummary(other),
          friendshipId: record.id,
          since: record.updatedAt,
        });
      } else if (record.addresseeId === userId) {
        incomingRequests.push({
          id: record.id,
          createdAt: record.createdAt,
          user: this.toUserSummary(record.requester),
        });
      } else {
        outgoingRequests.push({
          id: record.id,
          createdAt: record.createdAt,
          user: this.toUserSummary(record.addressee),
        });
      }
    }

    friends.sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return a.nickname.localeCompare(b.nickname);
    });

    return {
      friends,
      incomingRequests,
      outgoingRequests,
    };
  }

  async searchUsers(
    currentUserId: string,
    rawQuery: string,
  ): Promise<FriendSearchResultItem[]> {
    const query = (rawQuery ?? '').trim();
    if (query.length < 2) {
      return [];
    }

    const users = await this.prisma.user.findMany({
      where: {
        id: { not: currentUserId },
        username: {
          contains: query,
          mode: 'insensitive',
        },
      },
      select: {
        id: true,
        username: true,
        avatarUrl: true,
      },
      take: 15,
      orderBy: { username: 'asc' },
    });

    if (users.length === 0) {
      return [];
    }

    const userIds = users.map((u) => u.id);
    const relations = await this.prisma.friendship.findMany({
      where: {
        OR: [
          { requesterId: currentUserId, addresseeId: { in: userIds } },
          { addresseeId: currentUserId, requesterId: { in: userIds } },
        ],
      },
    });

    const relationByOtherId = new Map<
      string,
      { status: RelationStatus; requestId: string | null }
    >();

    for (const rel of relations) {
      const otherId =
        rel.requesterId === currentUserId ? rel.addresseeId : rel.requesterId;
      if (rel.status === FriendshipStatus.ACCEPTED) {
        relationByOtherId.set(otherId, {
          status: 'ACCEPTED',
          requestId: rel.id,
        });
      } else if (rel.requesterId === currentUserId) {
        relationByOtherId.set(otherId, {
          status: 'PENDING_OUTGOING',
          requestId: rel.id,
        });
      } else {
        relationByOtherId.set(otherId, {
          status: 'PENDING_INCOMING',
          requestId: rel.id,
        });
      }
    }

    return users.map((user) => {
      const rel = relationByOtherId.get(user.id);
      return {
        ...this.toUserSummary(user),
        friendshipStatus: rel?.status ?? 'NONE',
        requestId: rel?.requestId ?? null,
      };
    });
  }

  async sendFriendRequest(
    requesterId: string,
    targetUserId: string,
  ): Promise<{
    status: 'ACCEPTED' | 'PENDING_OUTGOING';
    requestId: string;
    autoAccepted?: boolean;
  }> {
    const trimmedTarget = (targetUserId ?? '').trim();
    if (!trimmedTarget) {
      throw new BadRequestException('Target user ID is required.');
    }
    if (trimmedTarget === requesterId) {
      throw new BadRequestException('You cannot add yourself as a friend.');
    }

    const [requester, target] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: requesterId },
        select: { id: true, username: true, avatarUrl: true },
      }),
      this.prisma.user.findUnique({
        where: { id: trimmedTarget },
        select: { id: true, username: true, avatarUrl: true },
      }),
    ]);

    if (!requester || !target) {
      throw new NotFoundException('User not found.');
    }

    const existing = await this.prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId, addresseeId: trimmedTarget },
          { requesterId: trimmedTarget, addresseeId: requesterId },
        ],
      },
    });

    if (existing) {
      if (existing.status === FriendshipStatus.ACCEPTED) {
        throw new ConflictException('You are already friends with this user.');
      }

      if (existing.requesterId === requesterId) {
        throw new ConflictException('Friend request has already been sent.');
      }

      // Incoming pending request from targetUserId already exists -> automatically accept it
      const accepted = await this.prisma.friendship.update({
        where: { id: existing.id },
        data: { status: FriendshipStatus.ACCEPTED },
      });

      this.presenceService.emitToUser(trimmedTarget, 'friend:request-accepted', {
        friendshipId: accepted.id,
        user: this.toUserSummary(requester),
      });

      return {
        status: 'ACCEPTED',
        requestId: accepted.id,
        autoAccepted: true,
      };
    }

    const created = await this.prisma.friendship.create({
      data: {
        requesterId,
        addresseeId: trimmedTarget,
        status: FriendshipStatus.PENDING,
      },
    });

    this.presenceService.emitToUser(trimmedTarget, 'friend:request-received', {
      id: created.id,
      createdAt: created.createdAt,
      user: this.toUserSummary(requester),
    });

    return {
      status: 'PENDING_OUTGOING',
      requestId: created.id,
    };
  }

  async acceptFriendRequest(
    currentUserId: string,
    requestId: string,
  ): Promise<{ status: 'ACCEPTED'; friendshipId: string }> {
    const request = await this.prisma.friendship.findUnique({
      where: { id: requestId },
      include: {
        addressee: {
          select: { id: true, username: true, avatarUrl: true },
        },
      },
    });

    if (!request) {
      throw new NotFoundException('Friend request not found.');
    }

    if (request.addresseeId !== currentUserId) {
      throw new ForbiddenException(
        'You are not authorized to accept this friend request.',
      );
    }

    if (request.status === FriendshipStatus.ACCEPTED) {
      return { status: 'ACCEPTED', friendshipId: request.id };
    }

    const updated = await this.prisma.friendship.update({
      where: { id: request.id },
      data: { status: FriendshipStatus.ACCEPTED },
    });

    this.presenceService.emitToUser(
      request.requesterId,
      'friend:request-accepted',
      {
        friendshipId: updated.id,
        user: this.toUserSummary(request.addressee),
      },
    );

    return {
      status: 'ACCEPTED',
      friendshipId: updated.id,
    };
  }

  async declineOrCancelRequest(
    currentUserId: string,
    requestId: string,
  ): Promise<{ message: string }> {
    const request = await this.prisma.friendship.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Friend request not found.');
    }

    if (
      request.addresseeId !== currentUserId &&
      request.requesterId !== currentUserId
    ) {
      throw new ForbiddenException(
        'You are not authorized to modify this friend request.',
      );
    }

    if (request.status !== FriendshipStatus.PENDING) {
      throw new BadRequestException('Only pending requests can be declined.');
    }

    await this.prisma.friendship.delete({ where: { id: request.id } });

    const otherUserId =
      request.requesterId === currentUserId
        ? request.addresseeId
        : request.requesterId;

    this.presenceService.emitToUser(otherUserId, 'friend:updated', {
      reason: 'request-removed',
      requestId: request.id,
    });

    return { message: 'Friend request removed.' };
  }

  async removeFriend(
    currentUserId: string,
    friendUserId: string,
  ): Promise<{ message: string }> {
    const existing = await this.prisma.friendship.findFirst({
      where: {
        status: FriendshipStatus.ACCEPTED,
        OR: [
          { requesterId: currentUserId, addresseeId: friendUserId },
          { requesterId: friendUserId, addresseeId: currentUserId },
        ],
      },
    });

    if (!existing) {
      throw new NotFoundException('Friendship not found.');
    }

    await this.prisma.friendship.delete({ where: { id: existing.id } });

    this.presenceService.emitToUser(friendUserId, 'friend:updated', {
      reason: 'friend-removed',
      userId: currentUserId,
    });

    return { message: 'Friend removed.' };
  }

  async getAcceptedFriendIds(userId: string): Promise<string[]> {
    const friendships = await this.prisma.friendship.findMany({
      where: {
        status: FriendshipStatus.ACCEPTED,
        OR: [{ requesterId: userId }, { addresseeId: userId }],
      },
      select: { requesterId: true, addresseeId: true },
    });

    return friendships.map((f) =>
      f.requesterId === userId ? f.addresseeId : f.requesterId,
    );
  }
}
