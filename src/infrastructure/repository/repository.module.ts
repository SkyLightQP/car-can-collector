import { Module } from '@nestjs/common';
import { CanRawRepository } from '@infrastructure/repository/can-raw.repository';
import { CanRecordRepository } from '@infrastructure/repository/can-record.repository';
import { MaintenanceRecordRepository } from '@infrastructure/repository/maintenance-record.repository';
import { MaintenanceScheduleRepository } from '@infrastructure/repository/maintenance-schedule.repository';
import { ApiKeyRepository } from '@infrastructure/repository/api-key.repository';
import { OAuthConnectionRepository } from '@infrastructure/repository/oauth-connection.repository';
import { LoginAttemptRepository } from '@infrastructure/repository/login-attempt.repository';
import { SettingRepository } from '@infrastructure/repository/setting.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiKeyEntity } from '@infrastructure/database/entities/api-key.entity';
import { CanRawEntity } from '@infrastructure/database/entities/can-raw.entity';
import { CanRecordEntity } from '@infrastructure/database/entities/can-record.entity';
import { MaintenanceRecordEntity } from '@infrastructure/database/entities/maintenance-record.entity';
import { MaintenanceScheduleEntity } from '@infrastructure/database/entities/maintenance-schedule.entity';
import { SettingEntity } from '@infrastructure/database/entities/setting.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CanRawEntity,
      CanRecordEntity,
      MaintenanceRecordEntity,
      MaintenanceScheduleEntity,
      ApiKeyEntity,
      SettingEntity,
    ]),
  ],
  providers: [
    CanRawRepository,
    CanRecordRepository,
    MaintenanceRecordRepository,
    MaintenanceScheduleRepository,
    ApiKeyRepository,
    OAuthConnectionRepository,
    LoginAttemptRepository,
    SettingRepository,
  ],
  exports: [
    CanRawRepository,
    CanRecordRepository,
    MaintenanceRecordRepository,
    MaintenanceScheduleRepository,
    ApiKeyRepository,
    OAuthConnectionRepository,
    LoginAttemptRepository,
    SettingRepository,
  ],
})
export class RepositoryModule {}
