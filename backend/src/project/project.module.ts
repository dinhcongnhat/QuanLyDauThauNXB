import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { ProjectRecordsService } from './project-records.service';
import { ProjectService } from './project.service';
import { ProjectController } from './project.controller';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [ProjectController],
  providers: [ProjectService, ProjectRecordsService],
  exports: [ProjectService],
})
export class ProjectModule {}
