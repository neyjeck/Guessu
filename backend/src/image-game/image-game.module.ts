import { Module } from '@nestjs/common';
import { AnimeModule } from '../anime/anime.module';
import { CardsModule } from '../cards/cards.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { UsersModule } from '../users/users.module';
import { ImageGameController } from './image-game.controller';
import { ImageGameService } from './image-game.service';
import { ImageSourceService } from './image-source.service';

@Module({
  imports: [UsersModule, AnimeModule, LeaderboardModule, CardsModule],
  controllers: [ImageGameController],
  providers: [ImageSourceService, ImageGameService],
  exports: [ImageGameService, ImageSourceService],
})
export class ImageGameModule {}
