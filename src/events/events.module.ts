import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DELIVERY_QUEUE } from '../deliveries/delivery.queue';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

@Module({
  imports: [BullModule.registerQueue({ name: DELIVERY_QUEUE })],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
