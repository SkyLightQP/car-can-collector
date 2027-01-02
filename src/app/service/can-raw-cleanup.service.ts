import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { CanRawChunk } from '@app/domain/can/can-raw-chunk';
import { CanRawRepository } from '@infrastructure/repository/can-raw.repository';

const RETENTION_DAYS = 90;
const MAX_CHUNKS_PER_RUN = 30;
const BYTES_PER_MB = 1024 * 1024;

@Injectable()
export class CanRawCleanupService {
  private readonly logger = new Logger(CanRawCleanupService.name);

  constructor(private readonly canRawRepository: CanRawRepository) {}

  @Cron('0 3 * * *', { name: 'can-raw-cleanup', timeZone: 'Asia/Seoul' })
  async cleanUp(): Promise<void> {
    this.logger.log(`can_raw cleanup started: retention=${RETENTION_DAYS}days, limit=${MAX_CHUNKS_PER_RUN}chunks`);

    try {
      const acquired = await this.canRawRepository.runExclusively(() => this.dropExpiredChunks());
      if (!acquired) this.logger.log('can_raw cleanup skipped: another instance is running it');
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.logger.error(`can_raw cleanup failed: ${failure.message}`, failure.stack);
    }
  }

  private async dropExpiredChunks(): Promise<void> {
    const startedAt = Date.now();
    const expiredChunks = await this.canRawRepository.findExpiredChunks(RETENTION_DAYS, MAX_CHUNKS_PER_RUN);
    const droppedChunks: CanRawChunk[] = [];
    const failedChunks: CanRawChunk[] = [];

    for (const chunk of expiredChunks) {
      try {
        await this.canRawRepository.dropChunk(chunk);
        droppedChunks.push(chunk);
      } catch (error) {
        failedChunks.push(chunk);
        const failure = error instanceof Error ? error : new Error(String(error));
        const chunkRange = `${chunk.rangeStart.toISOString()} ~ ${chunk.rangeEnd.toISOString()}`;
        this.logger.error(`failed to drop can_raw chunk ${chunkRange}: ${failure.message}`, failure.stack);
      }
    }

    const freedMb = droppedChunks.reduce((total, { sizeBytes }) => total + sizeBytes, 0) / BYTES_PER_MB;
    const droppedRange = droppedChunks.length
      ? `${droppedChunks[0].rangeStart.toISOString()} ~ ${droppedChunks[droppedChunks.length - 1].rangeEnd.toISOString()}`
      : 'none';
    const summary =
      `can_raw cleanup finished: targets=${expiredChunks.length}, dropped=${droppedChunks.length}, ` +
      `failed=${failedChunks.length}, freed=${freedMb.toFixed(1)}MB, range=${droppedRange}, ` +
      `elapsed=${Date.now() - startedAt}ms`;

    if (failedChunks.length === 0) {
      this.logger.log(summary);
      return;
    }

    const failedDates = failedChunks.map(({ rangeStart }) => rangeStart.toISOString().slice(0, 10)).join(', ');
    this.logger.warn(`${summary}, failedDates=[${failedDates}]`);
  }
}
