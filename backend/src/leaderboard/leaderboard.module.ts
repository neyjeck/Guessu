import { Module } from '@nestjs/common';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { RatingService } from './rating.service';

@Module({
  controllers: [LeaderboardController],
  providers: [RatingService, LeaderboardService],
  exports: [RatingService, LeaderboardService],
})
export class LeaderboardModule {}
