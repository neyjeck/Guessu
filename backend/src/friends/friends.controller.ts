import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { User } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateFriendRequestDto } from './dto/create-friend-request.dto';
import {
  FriendSearchResultItem,
  FriendsOverviewResponse,
  FriendsService,
} from './friends.service';

interface AuthenticatedRequest extends Request {
  user: User;
}

@Controller('friends')
@UseGuards(JwtAuthGuard)
export class FriendsController {
  constructor(private readonly friendsService: FriendsService) {}

  @Get()
  async getFriends(
    @Req() req: AuthenticatedRequest,
  ): Promise<FriendsOverviewResponse> {
    return this.friendsService.getFriendsOverview(req.user.id);
  }

  @Get('search')
  async searchUsers(
    @Req() req: AuthenticatedRequest,
    @Query('q') query = '',
  ): Promise<FriendSearchResultItem[]> {
    return this.friendsService.searchUsers(req.user.id, query);
  }

  @Post('request')
  @HttpCode(HttpStatus.OK)
  async sendRequest(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateFriendRequestDto,
  ) {
    return this.friendsService.sendFriendRequest(req.user.id, dto.targetUserId);
  }

  @Post('requests/:id/accept')
  @HttpCode(HttpStatus.OK)
  async acceptRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id') requestId: string,
  ) {
    return this.friendsService.acceptFriendRequest(req.user.id, requestId);
  }

  @Post('requests/:id/decline')
  @HttpCode(HttpStatus.OK)
  async declineRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id') requestId: string,
  ) {
    return this.friendsService.declineOrCancelRequest(req.user.id, requestId);
  }

  @Delete(':friendUserId')
  @HttpCode(HttpStatus.OK)
  async removeFriend(
    @Req() req: AuthenticatedRequest,
    @Param('friendUserId') friendUserId: string,
  ) {
    return this.friendsService.removeFriend(req.user.id, friendUserId);
  }
}
