import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CanRaw } from '@app/domain/can/can-raw';
import type { CanRawChunk } from '@app/domain/can/can-raw-chunk';
import { CanRawEntity } from '@infrastructure/database/entities/can-raw.entity';

const CLEANUP_LOCK_NAME = 'can_raw_cleanup';
const LAST_RUN_DATE_KEY = 'can_raw_cleanup.last_run_date';

@Injectable()
export class CanRawRepository {
  constructor(
    @InjectRepository(CanRawEntity)
    private readonly repo: Repository<CanRawEntity>
  ) {}

  async saveAll(frames: CanRaw[]): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .insert()
      .into(CanRawEntity)
      .values(frames.map((frame) => CanRawEntity.fromDomain(frame)))
      .orIgnore()
      .execute();
  }

  async findExpiredChunks(retentionDays: number, limit: number): Promise<CanRawChunk[]> {
    return this.repo.manager.query<CanRawChunk[]>(
      `
        SELECT range_start AS "rangeStart",
               range_end AS "rangeEnd",
               pg_total_relation_size(format('%I.%I', chunk_schema, chunk_name)::regclass)::float8 AS "sizeBytes"
        FROM timescaledb_information.chunks
        WHERE format('%I.%I', hypertable_schema, hypertable_name)::regclass = 'can_raw'::regclass
          AND range_end <= now() - $1::int * INTERVAL '1 day'
        ORDER BY range_start
        LIMIT $2
      `,
      [retentionDays, limit]
    );
  }

  async dropChunk({ rangeStart, rangeEnd }: CanRawChunk): Promise<boolean> {
    return this.repo.manager.transaction(async (manager) => {
      await manager.query(`SET LOCAL lock_timeout = '5s'`);
      const droppedChunks = await manager.query<unknown[]>(
        `SELECT drop_chunks('can_raw', older_than => $1::timestamptz, newer_than => $2::timestamptz)`,
        [rangeEnd, rangeStart]
      );
      return droppedChunks.length > 0;
    });
  }

  async runOncePerDay(work: () => Promise<void>): Promise<boolean> {
    return this.repo.manager.transaction(async (manager) => {
      const [{ acquired }] = await manager.query<[{ acquired: boolean }]>(
        `SELECT pg_try_advisory_xact_lock(hashtext($1), 'can_raw'::regclass::oid::int) AS acquired`,
        [CLEANUP_LOCK_NAME]
      );
      if (!acquired) return false;

      const startedRuns = await manager.query<{ key: string }[]>(
        `
          INSERT INTO "setting" AS last_run ("key", "value")
          VALUES ($1, (now() AT TIME ZONE 'Asia/Seoul')::date::text)
          ON CONFLICT ("key") DO UPDATE
          SET "value" = EXCLUDED."value", "updated_at" = now()
          WHERE last_run."value" < EXCLUDED."value"
          RETURNING "key"
        `,
        [LAST_RUN_DATE_KEY]
      );
      if (startedRuns.length === 0) return false;

      await work();
      return true;
    });
  }
}
