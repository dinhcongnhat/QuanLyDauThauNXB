import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DocumentsModule } from '../documents/documents.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorkflowCasesService } from './services/cases.service';
import { WorkflowConfigService } from './services/config.service';
import { WorkflowOutbox } from './services/outbox.service';
import { WorkflowStore } from './services/store.service';
import { WorkflowAdminController, WorkflowCasesController } from './workflow.controller';
import { WorkflowLegacyModule } from './workflow-legacy.module';

@Module({
  imports: [AuthModule, DocumentsModule, NotificationsModule, WorkflowLegacyModule],
  controllers: [WorkflowAdminController, WorkflowCasesController],
  providers: [WorkflowConfigService, WorkflowCasesService, WorkflowOutbox, WorkflowStore],
  exports: [WorkflowCasesService],
})
export class WorkflowModule {}
