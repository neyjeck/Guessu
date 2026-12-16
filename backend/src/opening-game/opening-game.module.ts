import { Module } from '@nestjs/common';
import { AnimeModule } from '../anime/anime.module';
import { CardsModule } from '../cards/cards.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { UsersModule } from '../users/users.module';
import { OpeningGameController } from './opening-game.controller';
import { OpeningGameService } from './opening-game.service';

@Module({
  imports: [UsersModule, AnimeModule, LeaderboardModule, CardsModule],
  controllers: [OpeningGameController],
  providers: [OpeningGameService],
  exports: [OpeningGameService],
})
export class OpeningGameModule {}
