import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DeliveriesController } from './deliveries.controller';
import { DeliveriesService } from './deliveries.service';
import { DeliveryProcessor } from './delivery.processor';
import { DELIVERY_QUEUE } from './delivery.queue';

@Module({
  imports: [BullModule.registerQueue({ name: DELIVERY_QUEUE })],
  controllers: [DeliveriesController],
  providers: [DeliveriesService, DeliveryProcessor],
})
export class DeliveriesModule {}
