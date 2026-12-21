import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { SettingEntry } from '@app/domain/settings/vehicle-settings';
import { SettingEntity } from '@infrastructure/database/entities/setting.entity';

@Injectable()
export class SettingsRepository {
  constructor(
    @InjectRepository(SettingEntity)
    private readonly repo: Repository<SettingEntity>
  ) {}

  async findByKeys(keys: string[]): Promise<SettingEntry[]> {
    const entities = await this.repo.findBy({ key: In(keys) });
    return entities.map((e) => e.toDomain());
  }

  async upsertAll(entries: SettingEntry[]): Promise<void> {
    await this.repo.query(
      `
        INSERT INTO "settings" ("key", "value")
        SELECT * FROM unnest($1::text[], $2::text[])
        ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = now()
      `,
      [entries.map(({ key }) => key), entries.map(({ value }) => value)]
    );
  }
}
