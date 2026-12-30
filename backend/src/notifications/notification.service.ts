import { isBrowserPushEndpoint } from './browser-push-endpoint';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { WorkflowAccess } from '../workflow-engine/services/access.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationType } from '@prisma/client';
import { Namespace } from 'socket.io';
import webpush from 'web-push';

@Injectable()
export class NotificationService {
  private server: Namespace;

  setServer(server: Namespace) {
    this.server = server;
  }

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly workflowAccess?: WorkflowAccess,
  ) {}

  private async authorizedRecipients(userId: string) {
    const server = this.server;
    if (!server) return undefined;
    const sockets = await server.in(`user:${userId}`).fetchSockets();
    if (!sockets.length) return undefined;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { sessionVersion: true },
    });
    if (!user) return undefined;
    const recipients = sockets.filter(({ data }) =>
      data.sessionVersion === user.sessionVersion && data.sessionExpiresAt > Date.now(),
    ).map(({ id }) => id);
    return recipients.length ? server.to(recipients) : undefined;
  }

  async create(
    userId: string,
    data: {
      type: NotificationType;
      title: string;
      message: string;
      link?: string;
      metadata?: any;
    },
  ) {
    const notification = await this.prisma.notification.create({
      data: {
        userId,
        type: data.type,
        title: data.title,
        message: data.message,
        link: data.link || null,
        metadata: data.metadata || null,
      },
    });

    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });

    const recipients = await this.authorizedRecipients(userId);
    recipients?.emit('notification', notification);
    recipients?.emit('unread-count', unreadCount);

    await this.sendPush(userId, {
      title: data.title,
      body: data.message,
      url: data.link || '/',
    });

    return notification;
  }

  async createForUsers(
    userIds: string[],
    data: {
      type: NotificationType;
      title: string;
      message: string;
      link?: string;
      metadata?: any;
    },
  ) {
    const notifications = await Promise.all(
      userIds.map((userId) =>
        this.prisma.notification.create({
          data: {
            userId,
            type: data.type,
            title: data.title,
            message: data.message,
            link: data.link || null,
            metadata: data.metadata || null,
          },
        }),
      ),
    );

    await Promise.all(
      userIds.map(async (userId) => {
        const unreadCount = await this.prisma.notification.count({
          where: { userId, isRead: false },
        });
        const recipients = await this.authorizedRecipients(userId);
        recipients?.emit('notification', notifications.find((item) => item.userId === userId));
        recipients?.emit('unread-count', unreadCount);
      }),
    );

    await Promise.all(
      userIds.map((userId) =>
        this.sendPush(userId, {
          title: data.title,
          body: data.message,
          url: data.link || '/',
        }),
      ),
    );

    return notifications;
  }

  async getByUser(userId: string, page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;
    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where: { userId } }),
    ]);

    return {
      notifications,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  async markRead(id: string, userId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy thông báo');
    }
    const notification = existing.isRead
      ? existing
      : await this.prisma.notification.update({
          where: { id },
          data: { isRead: true },
        });

    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    (await this.authorizedRecipients(userId))?.emit('unread-count', unreadCount);

    return notification;
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });

    (await this.authorizedRecipients(userId))?.emit('unread-count', 0);

    return { success: true };
  }

  async getUnreadCount(userId: string) {
    return this.prisma.notification.count({
      where: { userId, isRead: false },
    });
  }

  async emitApprovalCount(userId: string) {
    const dossiers = await this.prisma.approvalRequest.count({
      where: { approverId: userId, status: 'PENDING' },
    });
    const count = dossiers + ((await this.workflowAccess?.pendingTasks(userId))?.length ?? 0);
    (await this.authorizedRecipients(userId))?.emit('approval:count', count);
    return count;
  }

  private   async sendPush(
    userId: string,
    payload: { title: string; body: string; url: string },
  ) {
    const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
    const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;

    if (!vapidPublicKey || !vapidPrivateKey || !webpush) {
      return;
    }

    try {
      webpush.setVapidDetails(
        process.env.VAPID_SUBJECT || 'mailto:admin@qlda.vn',
        vapidPublicKey,
        vapidPrivateKey,
      );
    } catch (e) {
      return;
    }

    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId },
    });

    const pushPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/icon-72x72.png',
      data: { url: payload.url },
    });

    await Promise.allSettled(
      subscriptions.filter((sub) => isBrowserPushEndpoint(sub.endpoint)).map((sub) =>
        webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          pushPayload,
          { timeout: 5000 },
        ),
      ),
    );
  }
}
