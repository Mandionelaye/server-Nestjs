import { Injectable } from '@nestjs/common';
import { RedisService } from './redis.service';
import { BaileysSession } from '../whatsapp/interfaces/session.interface';

@Injectable()
export class RedisSessionStore {
  private readonly PREFIX = 'whatsapp:session:';
  private readonly QR_PREFIX = 'whatsapp:qr:';
  private readonly STATUS_PREFIX = 'whatsapp:status:';

  constructor(private readonly redisService: RedisService) {}

  async saveSession(userId: string, sessionId: string, data: BaileysSession): Promise<void> {
    const key = `${this.PREFIX}${userId}:${sessionId}`;
    await this.redisService.set(key, JSON.stringify(data), 86400); // 24h
  }

  async getSession(userId: string, sessionId: string): Promise<BaileysSession | null> {
    const key = `${this.PREFIX}${userId}:${sessionId}`;
    const data = await this.redisService.get(key);
    return data ? JSON.parse(data) : null;
  }

  async deleteSession(userId: string, sessionId: string): Promise<void> {
    const key = `${this.PREFIX}${userId}:${sessionId}`;
    await this.redisService.del(key);
  }

  async saveQRCode(userId: string, sessionId: string, qrCode: string): Promise<void> {
    const key = `${this.QR_PREFIX}${userId}:${sessionId}`;
    await this.redisService.set(key, qrCode, 120); // 2 minutes
  }

  async getQRCode(userId: string, sessionId: string): Promise<string | null> {
    const key = `${this.QR_PREFIX}${userId}:${sessionId}`;
    return await this.redisService.get(key);
  }

  async updateStatus(userId: string, sessionId: string, status: string): Promise<void> {
    const key = `${this.STATUS_PREFIX}${userId}:${sessionId}`;
    await this.redisService.set(key, status, 300); // 5 minutes
  }

  async getStatus(userId: string, sessionId: string): Promise<string | null> {
    const key = `${this.STATUS_PREFIX}${userId}:${sessionId}`;
    return await this.redisService.get(key);
  }

  async getAllUserSessions(userId: string): Promise<string[]> {
    const pattern = `${this.PREFIX}${userId}:*`;
    return await this.redisService.keys(pattern);
  }
}