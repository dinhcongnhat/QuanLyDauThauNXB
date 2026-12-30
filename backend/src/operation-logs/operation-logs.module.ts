import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { LeakGuard } from './leak-guard';
import { OperationLogsController } from './operation-logs.controller';
import { OperationLogsService } from './operation-logs.service';

@Module({ imports: [PrismaModule, AuthModule], controllers: [OperationLogsController], providers: [OperationLogsService, LeakGuard, { provide: APP_INTERCEPTOR, useExisting: LeakGuard }], exports: [LeakGuard] })
export class OperationLogsModule implements NestModule {
  constructor(private readonly logs: OperationLogsService) {}
  configure(consumer: MiddlewareConsumer) { consumer.apply(this.logs.middleware()).forRoutes('{*path}'); }
}
