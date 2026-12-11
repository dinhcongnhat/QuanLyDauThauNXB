import { requireSocketSession } from '../auth/socket-session';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { Namespace, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service';
import { ChatService, SendChatMessageInput } from './chat.service';

@WebSocketGateway({
  cors: { origin: true, credentials: true },
  namespace: '/chat',
})
@Injectable()
export class ChatGateway
  implements OnGatewayInit, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Namespace;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly chatService: ChatService,
  ) {}

  afterInit() {
    requireSocketSession(this.server, this.jwtService, this.prisma);
    this.chatService.setServer(this.server);
  }

  async handleDisconnect(client: Socket) {
    for (const projectId of (client.data.chatProjects as Set<string> | undefined) || []) {
      try {
        const recipients = await this.chatService.getAuthorizedRoomSockets(projectId, client.id);
        recipients?.emit('typing:stop', {
          projectId,
          userId: client.data.userId,
          name: client.data.userName,
        });
      } catch {
        // The disconnected client cannot retry presence updates.
      }
    }
  }

  @SubscribeMessage('chat:join')
  async join(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    try {
      await this.chatService.assertProjectMember(data.projectId, client.data.userId);
      const room = this.chatService.room(data.projectId, data.module);
      await client.join(room);
      const rooms: Set<string> =
        client.data.chatProjects || new Set<string>();
      rooms.add(data.projectId);
      client.data.chatProjects = rooms;
      return { ok: true };
    } catch (error: any) {
      return {
        ok: false,
        message: error?.message || 'Không thể tham gia phòng chat',
      };
    }
  }

  @SubscribeMessage('chat:join-many')
  async joinMany(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectIds?: string[] },
  ) {
    const projectIds = [
      ...new Set(
        (Array.isArray(data?.projectIds) ? data.projectIds : [])
          .filter((projectId): projectId is string =>
            typeof projectId === 'string' && Boolean(projectId.trim()),
          ),
      ),
    ];
    if (projectIds.length > 200) {
      return { ok: false, message: 'Danh sách hội thoại quá lớn' };
    }
    const memberships = await this.prisma.projectMember.findMany({
      where: {
        userId: client.data.userId,
        projectId: { in: projectIds },
      },
      select: { projectId: true },
    });
    if (memberships.length !== projectIds.length) {
      return {
        ok: false,
        message: 'Có dự án không thuộc danh sách hội thoại của bạn',
      };
    }
    const rooms = memberships.map((membership) =>
      this.chatService.room(membership.projectId),
    );
    await Promise.all(rooms.map((room) => client.join(room)));
    const currentRooms: Set<string> =
      client.data.chatProjects || new Set<string>();
    memberships.forEach(({ projectId }) => currentRooms.add(projectId));
    client.data.chatProjects = currentRooms;
    return { ok: true, joined: rooms.length };
  }

  @SubscribeMessage('join-project')
  joinLegacy(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    return this.join(client, data);
  }

  @SubscribeMessage('chat:leave')
  async leave(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    const room = this.chatService.room(data.projectId, data.module);
    await client.leave(room);
    client.data.chatProjects?.delete(data.projectId);
    return { ok: true };
  }

  @SubscribeMessage('leave-project')
  leaveLegacy(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    return this.leave(client, data);
  }

  @SubscribeMessage('message:send')
  async send(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: SendChatMessageInput & { projectId: string },
  ) {
    try {
      return await this.chatService.sendMessage(
        data.projectId,
        client.data.userId,
        data,
      );
    } catch (error: any) {
      throw new WsException(error?.message || 'Không thể gửi tin nhắn');
    }
  }

  @SubscribeMessage('send-message')
  sendLegacy(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: SendChatMessageInput & { projectId: string },
  ) {
    return this.send(client, data);
  }

  @SubscribeMessage('reaction:toggle')
  async toggleReaction(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: { projectId: string; messageId: string; emoji: string },
  ) {
    try {
      return await this.chatService.toggleReaction(
        data.projectId,
        data.messageId,
        client.data.userId,
        data.emoji,
      );
    } catch (error: any) {
      throw new WsException(error?.message || 'Không thể thả reaction');
    }
  }

  @SubscribeMessage('typing:start')
  async typingStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    await this.emitTyping(client, data, 'typing:start');
  }

  @SubscribeMessage('typing:stop')
  async typingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    await this.emitTyping(client, data, 'typing:stop');
  }

  @SubscribeMessage('typing')
  typingLegacy(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string; module?: string },
  ) {
    return this.typingStart(client, data);
  }

  private async emitTyping(
    client: Socket,
    data: { projectId: string; module?: string },
    event: 'typing:start' | 'typing:stop',
  ) {
    try {
      await this.chatService.assertProjectMember(data.projectId, client.data.userId);
      const room = this.chatService.room(data.projectId, data.module);
      if (!client.rooms.has(room)) {
        throw new WsException('Bạn chưa tham gia phòng chat');
      }
      const recipients = await this.chatService.getAuthorizedRoomSockets(data.projectId, client.id);
      recipients?.emit(event, {
        projectId: data.projectId,
        userId: client.data.userId,
        name: client.data.userName,
      });
    } catch (error: any) {
      throw new WsException(error?.message || 'Không thể gửi trạng thái soạn tin');
    }
  }

}
