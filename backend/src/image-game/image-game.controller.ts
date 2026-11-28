import {
  Body,
  Controller,
  Get,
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
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ImageGuessDto, StartImageGameDto } from './dto/image-game.dto';
import { ImageGameResponse, ImageGameService } from './image-game.service';

interface AuthenticatedRequest extends Request {
  user: User;
}

@Controller('image-game')
export class ImageGameController {
  constructor(private readonly imageGameService: ImageGameService) {}

  @Post('start')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async startRound(
    @Req() req: AuthenticatedRequest,
    @Body() dto: StartImageGameDto,
  ): Promise<ImageGameResponse> {
    return this.imageGameService.startRound(req.user.id, dto);
  }

  @Post('next')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async revealNext(
    @Req() req: AuthenticatedRequest,
  ): Promise<ImageGameResponse> {
    return this.imageGameService.revealNextImage(req.user.id);
  }

  @Post('guess')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async submitGuess(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ImageGuessDto,
  ): Promise<ImageGameResponse> {
    return this.imageGameService.submitGuess(req.user.id, dto);
  }

  @Post('surrender')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async surrender(
    @Req() req: AuthenticatedRequest,
  ): Promise<ImageGameResponse> {
    return this.imageGameService.surrender(req.user.id);
  }

  @Get('media/:roundToken/:step')
  @SkipThrottle()
  async proxyMedia(
    @Param('roundToken') roundToken: string,
    @Param('step') step: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, contentType } =
      await this.imageGameService.fetchProxiedImage(roundToken, step);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.status(HttpStatus.OK).send(buffer);
  }
}
