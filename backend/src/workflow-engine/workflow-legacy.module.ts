import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WorkflowAccess } from './services/access.service';
import { WorkflowLegacyBridge } from './services/legacy.service';

/** Cầu nối dùng chung: phân hệ cũ hỏi trước khi mở quy trình trùng, dựng lại tệp đã chốt hoặc đếm việc. */
@Global()
@Module({ imports: [AuthModule], providers: [WorkflowAccess, WorkflowLegacyBridge], exports: [WorkflowAccess, WorkflowLegacyBridge] })
export class WorkflowLegacyModule {}
