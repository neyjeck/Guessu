import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AnimeSearchResult,
  AnimeService,
  CharacterSearchResult,
} from './anime.service';
import { SearchAnimeDto } from './dto/search-anime.dto';

@Controller('anime')
export class AnimeController {
  constructor(private readonly animeService: AnimeService) {}

  @Get('search')
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  async search(@Query() dto: SearchAnimeDto): Promise<AnimeSearchResult[]> {
    return this.animeService.searchMultilingual(dto);
  }

  @Get('characters/search')
  async searchCharacters(
    @Query('q') q?: string,
  ): Promise<CharacterSearchResult[]> {
    return this.animeService.searchCharacters(q ?? '');
  }

  @Get(':id')
  async getById(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<AnimeSearchResult> {
    return this.animeService.findPublicById(id);
  }
}
