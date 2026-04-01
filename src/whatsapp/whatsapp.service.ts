import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisSessionStore } from '../redis/redis-session.store';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { 
  makeWASocket, 
  DisconnectReason, 
  useMultiFileAuthState, 
  fetchLatestBaileysVersion,
  Browsers,
  proto,
  WASocket
} from '@whiskeysockets/baileys';
import * as QRCode from 'qrcode-terminal';
import { EventEmitter } from 'events';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';

interface WhatsAppSession {
  userId: string;
  sessionId: string;
  socket: WASocket | null;
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  qrCode: string | null;
  userInfo: any;
  eventEmitter: EventEmitter;
}

@Injectable()
export class WhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsappService.name);
  private sessions: Map<string, WhatsAppSession> = new Map();
  private readonly sessionsDir: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly redisStore: RedisSessionStore,
    @InjectQueue('messageQueue') private readonly messageQueue: Queue,
  ) {
    this.sessionsDir = join(process.cwd(), 'sessions');
    if (!existsSync(this.sessionsDir)) {
      mkdirSync(this.sessionsDir, { recursive: true });
    }
  }

  async onModuleInit() {
    this.logger.log('WhatsApp Service initialized');
  }

  async onModuleDestroy() {
    // Disconnect all sessions gracefully
    for (const [key, session] of this.sessions) {
      if (session.socket) {
        try {
          await session.socket.logout();
          this.logger.log(`Session ${key} disconnected gracefully`);
        } catch (error) {
          this.logger.error(`Error disconnecting session ${key}:`, error);
        }
      }
    }
  }

  async createSession(userId: string, sessionId: string): Promise<WhatsAppSession> {
    const sessionKey = `${userId}:${sessionId}`;
    
    if (this.sessions.has(sessionKey)) {
      return this.sessions.get(sessionKey);
    }

    const eventEmitter = new EventEmitter();
    const session: WhatsAppSession = {
      userId,
      sessionId,
      socket: null,
      status: 'disconnected',
      qrCode: null,
      userInfo: null,
      eventEmitter,
    };

    this.sessions.set(sessionKey, session);
    
    // Initialize connection
    await this.initializeConnection(userId, sessionId);
    
    return session;
  }

  async initializeConnection(userId: string, sessionId: string): Promise<void> {
    const sessionKey = `${userId}:${sessionId}`;
    const session = this.sessions.get(sessionKey);
    
    if (!session) {
      throw new Error('Session not found');
    }

    try {
      session.status = 'connecting';
      
      const { state, saveCreds } = await useMultiFileAuthState(
        join(this.sessionsDir, userId, sessionId)
      );

      const { version } = await fetchLatestBaileysVersion();

      const socket = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        browser: Browsers.ubuntu('Chrome'),
        logger: this.configService.get('NODE_ENV') === 'development' ? undefined : { level: 'silent' },
        markOnlineOnConnect: true,
        generateHighQualityLinkPreview: true,
        syncFullHistory: false,
        defaultQueryTimeoutMs: 60000,
        keepAliveIntervalMs: 30000,
      });

      session.socket = socket;

      // Handle connection updates
      socket.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          session.qrCode = qr;
          await this.redisStore.saveQRCode(userId, sessionId, qr);
          
          // Generate QR for terminal
          QRCode.generate(qr, { small: true });
          
          // Emit QR code via socket
          session.eventEmitter.emit('qr', qr);
          
          this.logger.log(`QR Code generated for session ${sessionKey}`);
        }

        if (connection === 'open') {
          session.status = 'connected';
          session.qrCode = null;
          session.userInfo = socket.user;
          await this.redisStore.updateStatus(userId, sessionId, 'connected');
          
          this.logger.log(`Session ${sessionKey} connected successfully`);
          session.eventEmitter.emit('connected', socket.user);
        }

        if (connection === 'close') {
          const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
          
          session.status = 'disconnected';
          session.socket = null;
          await this.redisStore.updateStatus(userId, sessionId, 'disconnected');

          if (shouldReconnect) {
            this.logger.log(`Session ${sessionKey} reconnecting...`);
            setTimeout(() => this.initializeConnection(userId, sessionId), 5000);
          } else {
            this.logger.log(`Session ${sessionKey} logged out`);
            session.eventEmitter.emit('loggedOut');
          }
        }
      });

      // Save credentials
      socket.ev.on('creds.update', saveCreds);

      // Handle incoming messages
      socket.ev.on('messages.upsert', async (m) => {
        const messages = m.messages;
        if (messages.length === 0) return;

        const message = messages[0];
        if (message.key.fromMe) return;

        // Add message to processing queue
        await this.messageQueue.add('processMessage', {
          userId,
          sessionId,
          message,
        });

        // Emit via socket
        session.eventEmitter.emit('message', message);
      });

      // Handle errors
      socket.ev.on('error', (error) => {
        this.logger.error(`Session ${sessionKey} error:`, error);
        session.eventEmitter.emit('error', error);
      });

    } catch (error) {
      this.logger.error(`Error initializing session ${sessionKey}:`, error);
      session.status = 'error';
      session.eventEmitter.emit('error', error);
      
      // Retry after 10 seconds
      setTimeout(() => this.initializeConnection(userId, sessionId), 10000);
    }
  }

  async getSession(userId: string, sessionId: string): Promise<WhatsAppSession | null> {
    const sessionKey = `${userId}:${sessionId}`;
    return this.sessions.get(sessionKey) || null;
  }

  async sendMessage(
    userId: string, 
    sessionId: string, 
    to: string, 
    message: string
  ): Promise<any> {
    const session = await this.getSession(userId, sessionId);
    
    if (!session || !session.socket) {
      throw new Error('Session not connected');
    }

    if (session.status !== 'connected') {
      throw new Error('WhatsApp not connected');
    }

    // Format phone number
    const formattedPhone = this.formatPhoneNumber(to);
    
    try {
      const result = await session.socket.sendMessage(formattedPhone, {
        text: message,
      });
      
      return {
        success: true,
        messageId: result.key.id,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`Error sending message:`, error);
      throw error;
    }
  }

  async sendMedia(
    userId: string, 
    sessionId: string, 
    to: string, 
    mediaUrl: string, 
    caption?: string
  ): Promise<any> {
    const session = await this.getSession(userId, sessionId);
    
    if (!session || !session.socket) {
      throw new Error('Session not connected');
    }

    const formattedPhone = this.formatPhoneNumber(to);
    
    try {
      const result = await session.socket.sendMessage(formattedPhone, {
        image: { url: mediaUrl },
        caption: caption || '',
      });
      
      return {
        success: true,
        messageId: result.key.id,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`Error sending media:`, error);
      throw error;
    }
  }

  async logoutSession(userId: string, sessionId: string): Promise<void> {
    const session = await this.getSession(userId, sessionId);
    
    if (session && session.socket) {
      try {
        await session.socket.logout();
      } catch (error) {
        this.logger.error(`Error logging out session:`, error);
      }
    }
    
    // Clean up
    const sessionKey = `${userId}:${sessionId}`;
    this.sessions.delete(sessionKey);
    await this.redisStore.deleteSession(userId, sessionId);
  }

  async getStatus(userId: string, sessionId: string): Promise<any> {
    const session = await this.getSession(userId, sessionId);
    const redisStatus = await this.redisStore.getStatus(userId, sessionId);
    
    return {
      status: session?.status || redisStatus || 'disconnected',
      userInfo: session?.userInfo,
      hasQrCode: !!session?.qrCode,
      connectedAt: session?.userInfo?.connectedAt,
    };
  }

  private formatPhoneNumber(phone: string): string {
    // Remove all non-digits
    let cleaned = phone.replace(/\D/g, '');
    
    // Handle local numbers
    if (cleaned.startsWith('0')) {
      cleaned = '62' + cleaned.substring(1);
    }
    
    // Add @s.whatsapp.net suffix
    return `${cleaned}@s.whatsapp.net`;
  }
}