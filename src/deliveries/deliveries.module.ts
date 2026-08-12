import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DeliveryProcessor } from './delivery.processor';
import { DELIVERY_QUEUE } from './delivery.queue';

@Module({
  imports: [BullModule.registerQueue({ name: DELIVERY_QUEUE })],
  providers: [DeliveryProcessor],
})
export class DeliveriesModule {}
