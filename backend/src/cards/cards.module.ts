import { Module } from '@nestjs/common';
import { CardsPoolService } from './cards-pool.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { PackDropService } from './pack-drop.service';

@Module({
  controllers: [InventoryController],
  providers: [CardsPoolService, PackDropService, InventoryService],
  exports: [CardsPoolService, PackDropService, InventoryService],
})
export class CardsModule {}
