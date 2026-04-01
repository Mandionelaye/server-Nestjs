import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Inject } from '@nestjs/common';
import Redis from 'ioredis';
import { WhatsappService } from './whatsapp.service';
import { JwtService } from '@nestjs/jwt';

interface AuthenticatedSocket extends Socket {
  userId: string;
  sessionId: string;
}

@WebSocketGateway({
  namespace: 'whatsapp',
  cors: {
    origin: '*',
    credentials: true,
  },
  transports: ['websocket', 'polling'],
})
export class WhatsappGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private clients: Map<string, Socket> = new Map();

  constructor(
    @Inject('REDIS_CLIENT') private readonly redisClient: Redis,
    private readonly whatsappService: WhatsappService,
    private readonly jwtService: JwtService,
  ) {}

  afterInit(server: Server) {
    // Setup Redis adapter for scaling
    const pubClient = this.redisClient.duplicate();
    const subClient = this.redisClient.duplicate();
    server.adapter(createAdapter(pubClient, subClient));

    this.log('WebSocket Gateway initialized with Redis adapter');
  }

  async handleConnection(client: AuthenticatedSocket) {
    try {
      // Extract token from handshake
      const token = client.handshake.auth.token;
      
      if (!token) {
        client.disconnect();
        return;
      }

      // Verify token
      const payload = this.jwtService.verify(token);
      client.userId = payload.sub;
      client.sessionId = payload.sessionId;

      const clientKey = `${client.userId}:${client.sessionId}`;
      this.clients.set(clientKey, client);

      // Get session and listen for events
      const session = await this.whatsappService.getSession(client.userId, client.sessionId);
      
      if (session) {
        // Listen for session events
        session.eventEmitter.on('qr', (qrCode) => {
          client.emit('qrCode', { qrCode });
        });

        session.eventEmitter.on('connected', (userInfo) => {
          client.emit('connected', { userInfo });
        });

        session.eventEmitter.on('message', (message) => {
          client.emit('message', { message });
        });

        session.eventEmitter.on('error', (error) => {
          client.emit('error', { error: error.message });
        });
      }

      this.log(`Client connected: ${clientKey}`);
    } catch (error) {
      this.log(`Connection error: ${error.message}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    if (client.userId && client.sessionId) {
      const clientKey = `${client.userId}:${client.sessionId}`;
      this.clients.delete(clientKey);
      this.log(`Client disconnected: ${clientKey}`);
    }
  }

  @SubscribeMessage('getStatus')
  async handleGetStatus(
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    try {
      const status = await this.whatsappService.getStatus(
        client.userId,
        client.sessionId,
      );
      
      client.emit('statusUpdate', status);
    } catch (error) {
      client.emit('error', { error: error.message });
    }
  }

  @SubscribeMessage('sendMessage')
  async handleSendMessage(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { to: string; message: string },
  ) {
    try {
      const result = await this.whatsappService.sendMessage(
        client.userId,
        client.sessionId,
        data.to,
        data.message,
      );
      
      client.emit('messageSent', result);
    } catch (error) {
      client.emit('error', { error: error.message });
    }
  }

  @SubscribeMessage('logout')
  async handleLogout(
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    try {
      await this.whatsappService.logoutSession(
        client.userId,
        client.sessionId,
      );
      
      client.emit('loggedOut');
      client.disconnect();
    } catch (error) {
      client.emit('error', { error: error.message });
    }
  }

  // Helper method to emit to specific user
  emitToUser(userId: string, sessionId: string, event: string, data: any) {
    const clientKey = `${userId}:${sessionId}`;
    const client = this.clients.get(clientKey);
    
    if (client) {
      client.emit(event, data);
    }
  }

  private log(message: string) {
    console.log(`[WhatsApp Gateway] ${message}`);
  }
}