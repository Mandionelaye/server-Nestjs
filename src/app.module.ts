import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { MessageModule } from './message/message.module';
import { RedisModule } from './redis/redis.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { QueuesModule } from './queues/queues.module';

@Module({
  imports: [MessageModule, RedisModule, WhatsappModule, AuthModule, UsersModule, QueuesModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
