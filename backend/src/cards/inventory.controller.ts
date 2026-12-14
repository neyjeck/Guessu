import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { User } from '@prisma/client';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { GetInventoryCardsQueryDto, OpenPackDto } from './dto/inventory.dto';
import {
  InventoryCardsResponse,
  InventoryPacksResponse,
  InventoryService,
  OpenPackResponse,
} from './inventory.service';

interface AuthenticatedRequest extends Request {
  user: User;
}

@Controller('inventory')
@UseGuards(JwtAuthGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('packs')
  async getOwnedPacks(
    @Req() req: AuthenticatedRequest,
  ): Promise<InventoryPacksResponse> {
    return this.inventoryService.getOwnedPacks(req.user.id);
  }

  @Get('cards')
  async getOwnedCards(
    @Req() req: AuthenticatedRequest,
    @Query() query: GetInventoryCardsQueryDto,
  ): Promise<InventoryCardsResponse> {
    return this.inventoryService.getOwnedCards(req.user.id, query);
  }

  @Post('packs/open')
  @HttpCode(HttpStatus.OK)
  async openPack(
    @Req() req: AuthenticatedRequest,
    @Body() dto: OpenPackDto,
  ): Promise<OpenPackResponse> {
    return this.inventoryService.openPack(req.user.id, dto);
  }
}
