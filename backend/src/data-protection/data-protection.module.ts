import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MinioModule } from '../minio/minio.module';
import { OperationLogsModule } from '../operation-logs/operation-logs.module';
import { PrismaModule } from '../prisma/prisma.module';
import { DataProtectionController } from './data-protection.controller';
import { OpenDlpService } from './opendlp.service';
import { WazuhService } from './wazuh.service';

@Module({ imports: [PrismaModule, AuthModule, MinioModule, OperationLogsModule], controllers: [DataProtectionController], providers: [OpenDlpService, WazuhService] })
export class DataProtectionModule {}
