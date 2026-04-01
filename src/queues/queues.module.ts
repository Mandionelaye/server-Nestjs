import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MessageProcessor } from './message.processor';

@Module({
  imports: [
    BullModule.registerQueueAsync({
      name: 'messageQueue',
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        redis: {
          host: configService.get('REDIS_HOST'),
          port: configService.get('REDIS_PORT'),
          password: configService.get('REDIS_PASSWORD'),
        },
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 1000,
          },
          removeOnComplete: true,
          removeOnFail: false,
        },
        limiter: {
          max: 10,
          duration: 1000, // 10 messages per second
        },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [MessageProcessor],
  exports: [BullModule],
})
export class QueuesModule {}