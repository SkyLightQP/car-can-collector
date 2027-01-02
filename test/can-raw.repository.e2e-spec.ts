import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { CanRaw } from '@app/domain/can/can-raw';
import type { CanRawChunk } from '@app/domain/can/can-raw-chunk';
import envDataSource from '@infrastructure/database/data-source';
import { CanRawEntity } from '@infrastructure/database/entities/can-raw.entity';
import { CreateCanRawHypertable1746382500000 } from '@infrastructure/database/migrations/1746382500000-CreateCanRawHypertable';
import { CanRawRepository } from '@infrastructure/repository/can-raw.repository';

const RETENTION_DAYS = 90;
const LOCK_NOT_AVAILABLE = '55P03';
const TEST_SCHEMA = `can_raw_test_${randomUUID().replaceAll('-', '')}`;

const connectionOptions = envDataSource.options as PostgresConnectionOptions;

function utcHourDaysAgo(hour: number, days: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days, hour));
}

const midnightDaysAgo = (days: number) => utcHourDaysAgo(0, days);
const noonDaysAgo = (days: number) => utcHourDaysAgo(12, days);

describe('CanRawRepository', () => {
  const adminDataSource = new DataSource({ ...connectionOptions, migrations: [] });
  const dataSource = new DataSource({
    ...connectionOptions,
    schema: TEST_SCHEMA,
    extra: { options: `-c search_path=${TEST_SCHEMA},public` },
    entities: [CanRawEntity],
    migrations: [CreateCanRawHypertable1746382500000],
  });
  const repository = new CanRawRepository(dataSource.getRepository(CanRawEntity));

  async function assertCanRawIsTestTable(): Promise<void> {
    const [{ schema }] = await dataSource.query<[{ schema: string }]>(
      `SELECT relnamespace::regnamespace::text AS schema FROM pg_class WHERE oid = 'can_raw'::regclass`
    );
    if (schema !== TEST_SCHEMA) throw new Error(`can_raw 가 테스트 스키마가 아니라 ${schema} 에 있습니다`);
  }

  async function saveFrameOnDaysAgo(...days: number[]): Promise<void> {
    await repository.saveAll(
      days.map((day) => CanRaw.from(noonDaysAgo(day), 'test-device', 0x316, 8, Buffer.alloc(8)))
    );
  }

  async function readStoredTimes(): Promise<Date[]> {
    const rows = await dataSource.query<{ time: Date }[]>(`SELECT "time" FROM "can_raw" ORDER BY "time"`);
    return rows.map(({ time }) => time);
  }

  async function findExpiredStarts(limit: number): Promise<Date[]> {
    const chunks = await repository.findExpiredChunks(RETENTION_DAYS, limit);
    return chunks.map(({ rangeStart }) => rangeStart);
  }

  async function whileChunkIsLocked({ rangeStart, rangeEnd }: CanRawChunk, work: () => Promise<void>): Promise<void> {
    const blocker = dataSource.createQueryRunner();
    try {
      await blocker.startTransaction();
      const [{ chunk }] = (await blocker.query(
        `SELECT show_chunks('can_raw', older_than => $1::timestamptz, newer_than => $2::timestamptz)::text AS chunk`,
        [rangeEnd, rangeStart]
      )) as [{ chunk: string }];
      await blocker.query(`LOCK TABLE ${chunk} IN ACCESS SHARE MODE`);
      await work();
    } finally {
      if (blocker.isTransactionActive) await blocker.rollbackTransaction();
      await blocker.release();
    }
  }

  beforeAll(async () => {
    await adminDataSource.initialize();
    await adminDataSource.query(`CREATE SCHEMA "${TEST_SCHEMA}"`);
    await dataSource.initialize();
    await dataSource.runMigrations();
    await assertCanRawIsTestTable();
  });

  afterAll(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
    if (!adminDataSource.isInitialized) return;
    await adminDataSource.query(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
    await adminDataSource.destroy();
  });

  beforeEach(async () => {
    await dataSource.query(`TRUNCATE "${TEST_SCHEMA}"."can_raw"`);
  });

  it('보존기간이 모두 지난 청크만 찾고 기준 시각이 걸친 청크는 제외한다', async () => {
    await saveFrameOnDaysAgo(0, RETENTION_DAYS, RETENTION_DAYS + 1);

    const chunks = await repository.findExpiredChunks(RETENTION_DAYS, 30);

    expect(chunks).toEqual([
      {
        rangeStart: midnightDaysAgo(RETENTION_DAYS + 1),
        rangeEnd: midnightDaysAgo(RETENTION_DAYS),
        sizeBytes: expect.any(Number) as number,
      },
    ]);
    expect(chunks[0].sizeBytes).toBeGreaterThan(0);
  });

  it('한도만큼 오래된 청크부터 찾는다', async () => {
    await saveFrameOnDaysAgo(92, 95, 91, 94);

    expect(await findExpiredStarts(2)).toEqual([midnightDaysAgo(95), midnightDaysAgo(94)]);
  });

  it('청크를 지우면 그날 데이터만 사라지고 앞뒤 날짜는 남는다', async () => {
    await saveFrameOnDaysAgo(94, 93, 92);

    await repository.dropChunk({ rangeStart: midnightDaysAgo(93), rangeEnd: midnightDaysAgo(92), sizeBytes: 0 });

    expect(await readStoredTimes()).toEqual([noonDaysAgo(94), noonDaysAgo(92)]);
  });

  it('잠긴 청크는 시간 초과로 실패하고 다른 청크는 지워지며 잠금이 풀리면 다시 지울 수 있다', async () => {
    await saveFrameOnDaysAgo(94, 93);
    const [lockedChunk, freeChunk] = await repository.findExpiredChunks(RETENTION_DAYS, 2);

    await whileChunkIsLocked(lockedChunk, async () => {
      await expect(repository.dropChunk(lockedChunk)).rejects.toMatchObject({ code: LOCK_NOT_AVAILABLE });
      await repository.dropChunk(freeChunk);
      expect(await readStoredTimes()).toEqual([noonDaysAgo(94)]);
    });

    await repository.dropChunk(lockedChunk);
    expect(await readStoredTimes()).toEqual([]);
  }, 20_000);

  it('실행 중에 다른 곳에서 호출하면 작업하지 않고 끝난 뒤에는 다시 실행할 수 있다', async () => {
    const overlappingWork = jest.fn(() => Promise.resolve());
    const laterWork = jest.fn(() => Promise.resolve());

    const acquired = await repository.runExclusively(async () => {
      await expect(repository.runExclusively(overlappingWork)).resolves.toBe(false);
    });

    expect(acquired).toBe(true);
    expect(overlappingWork).not.toHaveBeenCalled();
    await expect(repository.runExclusively(laterWork)).resolves.toBe(true);
    expect(laterWork).toHaveBeenCalledTimes(1);
  });

  it('작업이 실패하면 오류를 그대로 던지고 잠금은 풀린다', async () => {
    const failure = new Error('작업 실패');

    await expect(repository.runExclusively(() => Promise.reject(failure))).rejects.toBe(failure);

    await expect(repository.runExclusively(() => Promise.resolve())).resolves.toBe(true);
  });
});
