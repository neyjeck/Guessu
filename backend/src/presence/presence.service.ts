import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';

@Injectable()
export class PresenceService {
  private readonly userSockets = new Map<string, Set<string>>();
  private server: Server | null = null;

  setServer(server: Server): void {
    this.server = server;
  }

  getServer(): Server | null {
    return this.server;
  }

  /**
   * Registers a connected socket for a user.
   * Returns `true` if the user transitioned from offline to online.
   */
  registerSocket(userId: string, socketId: string): boolean {
    let sockets = this.userSockets.get(userId);
    const wasOffline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set<string>();
      this.userSockets.set(userId, sockets);
    }
    sockets.add(socketId);
    return wasOffline;
  }

  /**
   * Unregisters a disconnected socket for a user.
   * Returns `true` if the user has no remaining active sockets (went offline).
   */
  unregisterSocket(userId: string, socketId: string): boolean {
    const sockets = this.userSockets.get(userId);
    if (!sockets) {
      return false;
    }
    sockets.delete(socketId);
    if (sockets.size === 0) {
      this.userSockets.delete(userId);
      return true;
    }
    return false;
  }

  isOnline(userId: string): boolean {
    const sockets = this.userSockets.get(userId);
    return Boolean(sockets && sockets.size > 0);
  }

  getOnlineUserIds(): string[] {
    return Array.from(this.userSockets.keys());
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    if (!this.server) {
      return;
    }
    this.server.to(`user:${userId}`).emit(event, payload);
  }
}
