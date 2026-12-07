import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AnimeModule } from '../anime/anime.module';
import { AuthModule } from '../auth/auth.module';
import { FriendsModule } from '../friends/friends.module';
import { ImageGameModule } from '../image-game/image-game.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { OpeningGameModule } from '../opening-game/opening-game.module';
import { UsersModule } from '../users/users.module';
import { MultiplayerController } from './multiplayer.controller';
import { MultiplayerGateway } from './multiplayer.gateway';
import { MultiplayerService } from './multiplayer.service';

@Module({
  imports: [
    AuthModule,
    UsersModule,
    FriendsModule,
    AnimeModule,
    AiModule,
    ImageGameModule,
    OpeningGameModule,
    LeaderboardModule,
  ],
  controllers: [MultiplayerController],
  providers: [MultiplayerService, MultiplayerGateway],
  exports: [MultiplayerService],
})
export class MultiplayerModule {}
