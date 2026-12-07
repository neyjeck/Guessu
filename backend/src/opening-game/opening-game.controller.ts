import {
  Body,
  Controller,
  Get,
  Head,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { User } from '@prisma/client';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OpeningGuessDto, StartOpeningGameDto } from './dto/opening-game.dto';
import {
  ActiveOpeningGameResponse,
  OpeningGameResponse,
  OpeningGameService,
} from './opening-game.service';

interface AuthenticatedRequest extends Request {
  user: User;
}

@Controller('opening-game')
export class OpeningGameController {
  constructor(private readonly openingGameService: OpeningGameService) {}

  @Get('active')
  @UseGuards(JwtAuthGuard)
  async getActiveRound(
    @Req() req: AuthenticatedRequest,
  ): Promise<ActiveOpeningGameResponse> {
    return this.openingGameService.getActiveRound(req.user.id);
  }

  @Post('start')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async startRound(
    @Req() req: AuthenticatedRequest,
    @Body() dto?: StartOpeningGameDto,
  ): Promise<OpeningGameResponse> {
    return this.openingGameService.startRound(req.user.id, dto ?? {});
  }

  @Post('next')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async unlockNext(
    @Req() req: AuthenticatedRequest,
  ): Promise<OpeningGameResponse> {
    return this.openingGameService.unlockNextSegment(req.user.id);
  }

  @Post('guess')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async submitGuess(
    @Req() req: AuthenticatedRequest,
    @Body() dto: OpeningGuessDto,
  ): Promise<OpeningGameResponse> {
    return this.openingGameService.submitGuess(req.user.id, dto);
  }

  @Post('surrender')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async surrender(
    @Req() req: AuthenticatedRequest,
  ): Promise<OpeningGameResponse> {
    return this.openingGameService.surrender(req.user.id);
  }

  @Get('audio/:token')
  @SkipThrottle()
  async proxyAudio(
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.openingGameService.streamProxiedAudio(token, req, res);
  }

  @Head('audio/:token')
  @SkipThrottle()
  async headAudio(
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.openingGameService.streamProxiedAudio(token, req, res);
  }
}
