import { requireSocketSession } from '../auth/socket-session';
import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Namespace, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from './notification.service';

@WebSocketGateway({
  cors: { origin: true, credentials: true },
  namespace: '/notifications',
})
@Injectable()
export class NotificationsGateway implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit {
  @WebSocketServer()
  server: Namespace;

  constructor(
    private jwtService: JwtService,
    private prisma: PrismaService,
    private notificationService: NotificationService,
  ) {}

  afterInit() {
    requireSocketSession(this.server, this.jwtService, this.prisma);
    this.notificationService.setServer(this.server);
  }

  async handleConnection(client: Socket) {
    try {
      const userId = client.data.userId;
      await client.join(`user:${userId}`);
      const unreadCount = await this.notificationService.getUnreadCount(userId);
      client.emit('unread-count', unreadCount);
      await this.notificationService.emitApprovalCount(userId);
    } catch (e) {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
  }

}
