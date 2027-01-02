import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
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
      const executed = await this.canRawRepository.runOncePerDay(() => this.dropExpiredChunks());
      if (!executed) this.logger.log('can_raw cleanup skipped: already running or done today');
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.logger.error(`can_raw cleanup failed: ${failure.message}`, failure.stack);
    }
  }

  private async dropExpiredChunks(): Promise<void> {
    const startedAt = Date.now();
    const expiredChunks = await this.canRawRepository.findExpiredChunks(RETENTION_DAYS, MAX_CHUNKS_PER_RUN);
    const droppedDates: string[] = [];
    const failedDates: string[] = [];
    let freedBytes = 0;

    for (const chunk of expiredChunks) {
      const chunkDate = chunk.rangeStart.toISOString().slice(0, 10);
      try {
        const dropped = await this.canRawRepository.dropChunk(chunk);
        if (!dropped) continue;

        droppedDates.push(chunkDate);
        freedBytes += chunk.sizeBytes;
      } catch (error) {
        failedDates.push(chunkDate);
        const failure = error instanceof Error ? error : new Error(String(error));
        this.logger.error(`failed to drop can_raw chunk ${chunkDate}: ${failure.message}`, failure.stack);
      }
    }

    const alreadyGoneCount = expiredChunks.length - droppedDates.length - failedDates.length;
    const summary =
      `can_raw cleanup finished: targets=${expiredChunks.length}, dropped=${droppedDates.length}, ` +
      `alreadyGone=${alreadyGoneCount}, failed=${failedDates.length}, freed=${(freedBytes / BYTES_PER_MB).toFixed(1)}MB, ` +
      `elapsed=${Date.now() - startedAt}ms, droppedDates=[${droppedDates.join(', ')}]`;

    if (failedDates.length > 0) {
      this.logger.warn(`${summary}, failedDates=[${failedDates.join(', ')}]`);
      return;
    }

    this.logger.log(summary);
  }
}
