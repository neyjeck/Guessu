import { Controller, Get, HttpStatus, Param, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Response } from 'express';
import { MultiplayerService } from './multiplayer.service';

@Controller('multiplayer')
export class MultiplayerController {
  constructor(private readonly multiplayerService: MultiplayerService) {}

  @Get('media/:code/:roundToken/:step')
  @SkipThrottle()
  async proxyMedia(
    @Param('code') code: string,
    @Param('roundToken') roundToken: string,
    @Param('step') step: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, contentType } =
      await this.multiplayerService.fetchProxiedImage(code, roundToken, step);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.status(HttpStatus.OK).send(buffer);
  }
}
