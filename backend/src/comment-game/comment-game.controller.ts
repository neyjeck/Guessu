import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { User } from '@prisma/client';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  ActiveCommentGameResponse,
  CommentGameResponse,
  CommentGameService,
} from './comment-game.service';
import { CommentGuessDto, StartCommentGameDto } from './dto/comment-game.dto';

interface AuthenticatedRequest extends Request {
  user: User;
}

@Controller('comment-game')
export class CommentGameController {
  constructor(private readonly commentGameService: CommentGameService) {}

  @Get('active')
  @UseGuards(JwtAuthGuard)
  async getActiveRound(
    @Req() req: AuthenticatedRequest,
  ): Promise<ActiveCommentGameResponse> {
    return this.commentGameService.getActiveRound(req.user.id);
  }

  @Post('start')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async startRound(
    @Req() req: AuthenticatedRequest,
    @Body() dto?: StartCommentGameDto,
  ): Promise<CommentGameResponse> {
    return this.commentGameService.startRound(req.user.id, dto ?? {});
  }

  @Post('next')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async unlockNext(
    @Req() req: AuthenticatedRequest,
  ): Promise<CommentGameResponse> {
    return this.commentGameService.unlockNextStage(req.user.id);
  }

  @Post('guess')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async submitGuess(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CommentGuessDto,
  ): Promise<CommentGameResponse> {
    return this.commentGameService.submitGuess(req.user.id, dto);
  }

  @Post('surrender')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async surrender(
    @Req() req: AuthenticatedRequest,
  ): Promise<CommentGameResponse> {
    return this.commentGameService.surrender(req.user.id);
  }
}
