import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { User } from '@prisma/client';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { UpdateShowcaseDto } from './dto/update-showcase.dto';
import { ProfileShowcaseCardItem } from './entities/user-response.entity';
import { UsersService } from './users.service';

interface AuthenticatedRequest extends Request {
  user: User;
}

@Controller('profile')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(private readonly usersService: UsersService) {}

  @Get('showcase')
  async getMyShowcase(
    @Req() req: AuthenticatedRequest,
  ): Promise<{ showcaseCards: ProfileShowcaseCardItem[] }> {
    const showcaseCards = await this.usersService.getProfileShowcaseCards(
      req.user.id,
    );
    return { showcaseCards };
  }

  @Put('showcase')
  async updateMyShowcase(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateShowcaseDto,
  ): Promise<{ showcaseCards: ProfileShowcaseCardItem[] }> {
    const showcaseCards = await this.usersService.updateProfileShowcase(
      req.user.id,
      dto,
    );
    return { showcaseCards };
  }
}
