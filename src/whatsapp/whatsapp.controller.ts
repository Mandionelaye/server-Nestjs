import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  Res,
  HttpStatus,
} from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Request, Response } from 'express';
import * as QRCode from 'qrcode';

@Controller('whatsapp')
@UseGuards(JwtAuthGuard)
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Post('sessions')
  async createSession(@Req() req: Request) {
    const userId = req.user.id;
    const sessionId = `session_${Date.now()}`;
    
    await this.whatsappService.createSession(userId, sessionId);
    
    return {
      success: true,
      message: 'Session created successfully',
      sessionId,
    };
  }

  @Get('sessions/:sessionId/status')
  async getSessionStatus(
    @Req() req: Request,
    @Param('sessionId') sessionId: string,
  ) {
    const userId = req.user.id;
    
    const status = await this.whatsappService.getStatus(userId, sessionId);
    
    return {
      success: true,
      data: status,
    };
  }

  @Get('sessions/:sessionId/qr')
  async getQRCode(
    @Req() req: Request,
    @Param('sessionId') sessionId: string,
    @Res() res: Response,
  ) {
    const userId = req.user.id;
    
    const session = await this.whatsappService.getSession(userId, sessionId);
    
    if (!session || !session.qrCode) {
      return res.status(HttpStatus.NOT_FOUND).json({
        success: false,
        message: 'QR code not available',
      });
    }
    
    try {
      // Generate QR code image
      const qrImage = await QRCode.toBuffer(session.qrCode);
      
      res.setHeader('Content-Type', 'image/png');
      res.send(qrImage);
    } catch (error) {
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: 'Failed to generate QR code',
      });
    }
  }

  @Post('sessions/:sessionId/messages')
  async sendMessage(
    @Req() req: Request,
    @Param('sessionId') sessionId: string,
    @Body() body: { to: string; message: string },
  ) {
    const userId = req.user.id;
    
    const result = await this.whatsappService.sendMessage(
      userId,
      sessionId,
      body.to,
      body.message,
    );
    
    return {
      success: true,
      data: result,
    };
  }

  @Post('sessions/:sessionId/media')
  async sendMedia(
    @Req() req: Request,
    @Param('sessionId') sessionId: string,
    @Body() body: { to: string; mediaUrl: string; caption?: string },
  ) {
    const userId = req.user.id;
    
    const result = await this.whatsappService.sendMedia(
      userId,
      sessionId,
      body.to,
      body.mediaUrl,
      body.caption,
    );
    
    return {
      success: true,
      data: result,
    };
  }

  @Delete('sessions/:sessionId')
  async logoutSession(
    @Req() req: Request,
    @Param('sessionId') sessionId: string,
  ) {
    const userId = req.user.id;
    
    await this.whatsappService.logoutSession(userId, sessionId);
    
    return {
      success: true,
      message: 'Session logged out successfully',
    };
  }

  @Get('sessions')
  async getUserSessions(@Req() req: Request) {
    const userId = req.user.id;
    
    // This would need to be implemented to get all user sessions
    // For now, returning a stub response
    
    return {
      success: true,
      data: [],
    };
  }
}