import { Logger } from '@nestjs/common';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import type { CanRawChunk } from '@app/domain/can/can-raw-chunk';
import { CanRawRepository } from '@infrastructure/repository/can-raw.repository';
import { CanRawCleanupService } from './can-raw-cleanup.service';

const EXPIRED_DATES = ['2026-09-01', '2026-09-02', '2026-09-03'];

function toChunk(date: string): CanRawChunk {
  const rangeStart = new Date(`${date}T00:00:00.000Z`);
  return { rangeStart, rangeEnd: new Date(rangeStart.getTime() + 24 * 60 * 60 * 1000), sizeBytes: 1024 * 1024 };
}

function setup({ alreadyRunToday = false } = {}) {
  const storedDates = new Set(EXPIRED_DATES);
  const repository = {
    findExpiredChunks: jest.fn((_retentionDays: number, limit: number) =>
      Promise.resolve([...storedDates].slice(0, limit).map(toChunk))
    ),
    dropChunk: jest.fn(({ rangeStart }: CanRawChunk) => {
      return Promise.resolve(storedDates.delete(rangeStart.toISOString().slice(0, 10)));
    }),
    runOncePerDay: jest.fn(async (work: () => Promise<void>) => {
      if (alreadyRunToday) return false;
      await work();
      return true;
    }),
  };
  const service = new CanRawCleanupService(repository as unknown as CanRawRepository);
  return { service, repository, storedDates };
}

describe('CanRawCleanupService', () => {
  let logInfo: jest.SpyInstance;
  let logError: jest.SpyInstance;
  let logWarn: jest.SpyInstance;

  beforeEach(() => {
    logInfo = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    logWarn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('보존기간 90일이 지난 청크를 한 번에 30개까지 찾아 모두 지운다', async () => {
    const { service, repository, storedDates } = setup();

    await service.cleanUp();

    expect(repository.findExpiredChunks).toHaveBeenCalledWith(90, 30);
    expect([...storedDates]).toEqual([]);
    expect(logWarn).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it('청크 하나가 실패해도 나머지는 지우고 실패한 날짜를 오류로 남긴다', async () => {
    const { service, repository, storedDates } = setup();
    const failure = new Error('잠금 시간 초과');
    repository.dropChunk.mockImplementationOnce(() => Promise.reject(failure));

    await service.cleanUp();

    expect([...storedDates]).toEqual(['2026-09-01']);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('2026-09-01'), failure.stack);
    expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('2026-09-01'));
  });

  it('결과 로그에는 실제로 지운 날짜만 삭제한 날짜로 남긴다', async () => {
    const { service, repository } = setup();
    repository.dropChunk.mockImplementationOnce(() => Promise.resolve(false));

    await service.cleanUp();

    expect(logInfo).toHaveBeenLastCalledWith(expect.stringContaining('targets=3, dropped=2, alreadyGone=1, failed=0'));
    expect(logInfo).toHaveBeenLastCalledWith(expect.stringContaining('droppedDates=[2026-09-02, 2026-09-03]'));
    expect(logInfo).toHaveBeenLastCalledWith(expect.stringContaining('freed=2.0MB'));
  });

  it('오늘 이미 실행됐거나 실행 중이면 아무것도 지우지 않는다', async () => {
    const { service, storedDates } = setup({ alreadyRunToday: true });

    await service.cleanUp();

    expect([...storedDates]).toEqual(EXPIRED_DATES);
    expect(logError).not.toHaveBeenCalled();
  });

  it('대상 조회가 실패하면 오류를 남기고 예외를 던지지 않는다', async () => {
    const { service, repository, storedDates } = setup();
    const failure = new Error('DB 연결 실패');
    repository.findExpiredChunks.mockRejectedValue(failure);

    await expect(service.cleanUp()).resolves.toBeUndefined();

    expect([...storedDates]).toEqual(EXPIRED_DATES);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(expect.any(String), failure.stack);
  });

  it('매일 한국 시각 새벽 3시에 실행되도록 등록된다', async () => {
    const { repository } = setup();
    const module = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [CanRawCleanupService, { provide: CanRawRepository, useValue: repository }],
    }).compile();
    await module.init();

    const [firstRun, secondRun] = module.get(SchedulerRegistry).getCronJob('can-raw-cleanup').nextDates(2);
    await module.close();

    expect(firstRun.toUTC().toFormat('HH:mm:ss')).toBe('18:00:00');
    expect(secondRun.diff(firstRun).as('hours')).toBe(24);
  });
});
