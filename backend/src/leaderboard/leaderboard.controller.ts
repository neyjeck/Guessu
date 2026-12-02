import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { User } from '@prisma/client';
import { Request } from 'express';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import {
  LeaderboardEntry,
  LeaderboardResponse,
  LeaderboardScope,
  LeaderboardService,
} from './leaderboard.service';

interface OptionalAuthRequest extends Request {
  user?: User;
}

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  async getLeaderboard(
    @Query('scope') rawScope: string | undefined,
    @Req() req: OptionalAuthRequest,
  ): Promise<LeaderboardResponse> {
    const normalized = (rawScope ?? 'global').trim().toLowerCase();
    if (normalized !== 'global' && normalized !== 'friends') {
      throw new BadRequestException(
        'Invalid leaderboard scope. Expected "global" or "friends".',
      );
    }

    const scope: LeaderboardScope = normalized;
    if (scope === 'friends' && !req.user?.id) {
      throw new UnauthorizedException(
        'Authentication is required to view the friends leaderboard.',
      );
    }

    return this.leaderboardService.getLeaderboard(scope, req.user?.id);
  }

  @Get('rating')
  async getTopByRating(
    @Query('limit') limit?: string,
  ): Promise<LeaderboardEntry[]> {
    const parsedLimit = limit ? Math.min(100, Math.max(1, Number(limit))) : 50;
    return this.leaderboardService.getTopByRating(parsedLimit);
  }

  @Get('streaks')
  async getTopByStreak(
    @Query('limit') limit?: string,
  ): Promise<LeaderboardEntry[]> {
    const parsedLimit = limit ? Math.min(100, Math.max(1, Number(limit))) : 50;
    return this.leaderboardService.getTopByStreak(parsedLimit);
  }
}
