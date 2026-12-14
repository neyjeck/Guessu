import { Module } from '@nestjs/common';
import { AnimeModule } from '../anime/anime.module';
import { CardsModule } from '../cards/cards.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { UsersModule } from '../users/users.module';
import { CommentGameController } from './comment-game.controller';
import { CommentGameService } from './comment-game.service';

@Module({
  imports: [UsersModule, AnimeModule, LeaderboardModule, CardsModule],
  controllers: [CommentGameController],
  providers: [CommentGameService],
  exports: [CommentGameService],
})
export class CommentGameModule {}
