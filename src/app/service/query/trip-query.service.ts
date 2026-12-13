import { Injectable } from '@nestjs/common';
import {
  CanRecordRepository,
  type DriverInputRow,
  type DrivingBucketRow,
  SESSION_GAP_SECONDS,
} from '@infrastructure/repository/can-record.repository';
import type { TripQueries } from '@app/trpc/routers/trips.router';
import type {
  DailyTrips,
  DailyTripsInput,
  DriveReplay,
  DriveReplayInput,
  FuelEconomyInput,
  FuelEconomySummary,
  LastTrip,
  WeeklyTrips,
  WeeklyTripsInput,
} from '@app/trpc/schemas/trips.schema';
import { KstDate } from '@app/domain/time/kst-date';
import { DrivingStats } from '@app/domain/trip/driving-stats';
import { type FuelEconomy, type FuelEconomySample, measureFuelEconomyByPeriod } from '@app/domain/trip/fuel-economy';

const FUEL_ECONOMY_LOOKBACK_DAYS = 3;

@Injectable()
export class TripQueryService implements TripQueries {
  constructor(private readonly canRecordRepository: CanRecordRepository) {}

  async getDaily({ from, to }: DailyTripsInput): Promise<DailyTrips> {
    const firstDay = KstDate.from(from);
    const lastDay = KstDate.from(to);
    const [rows, fuelSamples] = await Promise.all([
      this.canRecordRepository.aggregateDriving(firstDay.startsAt, lastDay.addDays(1).startsAt, 'day'),
      this.canRecordRepository.findFuelEconomySamples(
        firstDay.addDays(-FUEL_ECONOMY_LOOKBACK_DAYS).startsAt,
        lastDay.addDays(1).startsAt
      ),
    ]);
    const days = attachFuelEconomy(attachDrivingStats(firstDay.datesThrough(lastDay), rows), fuelSamples);

    return days.map(({ period, stats, fuelEconomy }) => ({
      date: period.value,
      distanceKm: stats.distanceKm,
      avgSpeedKph: stats.avgSpeedKph,
      maxSpeedKph: stats.maxSpeedKph,
      drivingMinutes: stats.drivingMinutes,
      fuelEconomyKmPerL: fuelEconomy.kmPerL,
      fuelUsedL: fuelEconomy.fuelUsedL,
    }));
  }

  async getFuelEconomy({ from, to }: FuelEconomyInput): Promise<FuelEconomySummary> {
    const firstDay = KstDate.from(from);
    const lastDay = KstDate.from(to);
    const samples = await this.canRecordRepository.findFuelEconomySamples(
      firstDay.addDays(-FUEL_ECONOMY_LOOKBACK_DAYS).startsAt,
      lastDay.addDays(1).startsAt
    );
    const [fuelEconomy] = measureFuelEconomyByPeriod(samples, [
      { startsAt: firstDay.startsAt, endsAt: lastDay.addDays(1).startsAt },
    ]);

    return {
      from,
      to,
      distanceKm: fuelEconomy.distanceKm,
      fuelUsedL: fuelEconomy.fuelUsedL,
      fuelEconomyKmPerL: fuelEconomy.kmPerL,
    };
  }

  async getWeekly({ weeks }: WeeklyTripsInput): Promise<WeeklyTrips> {
    const thisWeek = KstDate.today(new Date()).weekStart;
    const firstWeek = thisWeek.addDays(-7 * (weeks - 1));
    const rows = await this.canRecordRepository.aggregateDriving(
      firstWeek.startsAt,
      thisWeek.addDays(7).startsAt,
      'week'
    );
    const weekStarts = Array.from({ length: weeks }, (_, i) => firstWeek.addDays(7 * i));

    return attachDrivingStats(weekStarts, rows).map(({ period, stats }) => ({
      weekStart: period.value,
      distanceKm: stats.distanceKm,
      avgSpeedKph: stats.avgSpeedKph,
      drivingMinutes: stats.drivingMinutes,
    }));
  }

  async getLast(): Promise<LastTrip | null> {
    const session = await this.canRecordRepository.findLastSession();
    if (!session) return null;

    const stats = DrivingStats.from(session);
    return {
      startedAt: session.startedAt.toISOString(),
      endedAt: session.endedAt.toISOString(),
      distanceKm: stats.distanceKm,
      maxSpeedKph: stats.maxSpeedKph,
      avgSpeedKph: stats.avgSpeedKph,
      durationMinutes: stats.drivingMinutes,
    };
  }

  async getReplay({ date }: DriveReplayInput): Promise<DriveReplay> {
    const day = date ? KstDate.from(date) : KstDate.today(new Date());
    const rows = await this.canRecordRepository.findDriverInputs(day.startsAt, day.addDays(1).startsAt);
    return splitIntoReplaySessions(rows);
  }
}

function attachDrivingStats(periods: KstDate[], rows: DrivingBucketRow[]): { period: KstDate; stats: DrivingStats }[] {
  const rowByBucket = new Map(rows.map((row) => [row.bucket, row]));
  return periods.map((period) => {
    const row = rowByBucket.get(period.value);
    return { period, stats: row ? DrivingStats.from(row) : DrivingStats.empty() };
  });
}

function attachFuelEconomy<T extends { period: KstDate }>(
  items: T[],
  samples: FuelEconomySample[]
): (T & { fuelEconomy: FuelEconomy })[] {
  const dayPeriods = items.map(({ period }) => ({ startsAt: period.startsAt, endsAt: period.addDays(1).startsAt }));
  const fuelEconomies = measureFuelEconomyByPeriod(samples, dayPeriods);
  return items.map((item, index) => ({ ...item, fuelEconomy: fuelEconomies[index] }));
}

function splitIntoReplaySessions(rows: DriverInputRow[]): DriveReplay {
  const sessions: DriveReplay = [];
  let previousTime: number | null = null;

  for (const row of rows) {
    const time = row.time.getTime();
    if (previousTime === null || time - previousTime > SESSION_GAP_SECONDS * 1000) {
      sessions.push({ startedAt: row.time.toISOString(), endedAt: row.time.toISOString(), points: [] });
    }

    const session = sessions[sessions.length - 1];
    session.endedAt = row.time.toISOString();
    session.points.push({
      t: time,
      speedKph: roundToTenth(row.speedKph),
      accelPct: roundToTenth(row.accelPct),
      brakeBar: roundToTenth(row.brakeBar),
      steeringDeg: roundToTenth(row.steeringDeg),
    });
    previousTime = time;
  }

  return sessions;
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}
