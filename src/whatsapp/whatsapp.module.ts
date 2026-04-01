import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { WhatsappService } from './whatsapp.service';
import { WhatsappGateway } from './whatsapp.gateway';
import { WhatsappController } from './whatsapp.controller';
import { RedisModule } from '../redis/redis.module';
import { SessionsModule } from '../sessions/sessions.module';
import { BullModule } from '@nestjs/bull';
import { MessageProcessor } from './message.processor';

@Module({
  imports: [
    ConfigModule,
    RedisModule,
    SessionsModule,
    BullModule.registerQueue({
      name: 'messageQueue',
    }),
  ],
  controllers: [WhatsappController],
  providers: [WhatsappService, WhatsappGateway, MessageProcessor],
  exports: [WhatsappService],
})
export class WhatsappModule {}