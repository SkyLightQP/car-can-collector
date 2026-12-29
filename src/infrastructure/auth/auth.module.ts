import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { LoginAttemptRepository } from '@infrastructure/repository/login-attempt.repository';
import { RepositoryModule } from '@infrastructure/repository/repository.module';
import { type BetterAuthInstance, createBetterAuth, readBetterAuthSettings } from './better-auth';
import { BetterAuthSessionReader } from './better-auth-session-reader';
import { sharedPgPool } from './shared-pg-pool';

export const BETTER_AUTH = Symbol('BETTER_AUTH');
export const AUTH_SESSION_READER = Symbol('AUTH_SESSION_READER');

@Module({
  imports: [ConfigModule, RepositoryModule],
  providers: [
    {
      provide: BETTER_AUTH,
      inject: [DataSource, ConfigService, LoginAttemptRepository],
      useFactory: (dataSource: DataSource, config: ConfigService, loginAttempts: LoginAttemptRepository) =>
        createBetterAuth(sharedPgPool(dataSource), readBetterAuthSettings(config), loginAttempts),
    },
    {
      provide: AUTH_SESSION_READER,
      inject: [BETTER_AUTH],
      useFactory: (auth: BetterAuthInstance) => new BetterAuthSessionReader(auth),
    },
  ],
  exports: [BETTER_AUTH, AUTH_SESSION_READER],
})
export class AuthModule {}
