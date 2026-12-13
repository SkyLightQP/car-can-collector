import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CanRecord } from '@app/domain/can/can-record';
import { type FuelEconomySample, RESET_AVG_RATIO } from '@app/domain/trip/fuel-economy';
import { CanRecordEntity } from '@infrastructure/database/entities/can-record.entity';

export interface DailyVoltageRow {
  date: string;
  voltageV: number;
}

export type DrivingBucketUnit = 'day' | 'week';

export interface DrivingBucketRow {
  bucket: string;
  distanceKm: number;
  maxSpeedKph: number;
  avgSpeedKph: number;
  drivingSeconds: number;
}

export interface DrivingSessionRow {
  startedAt: Date;
  endedAt: Date;
  distanceKm: number;
  maxSpeedKph: number;
  avgSpeedKph: number;
  drivingSeconds: number;
}

export interface DriverInputRow {
  time: Date;
  speedKph: number;
  accelPct: number;
  brakeBar: number;
  steeringDeg: number;
}

export const SESSION_GAP_SECONDS = 300;
const LAST_SESSION_LOOKBACK = '24 hours';

@Injectable()
export class CanRecordRepository {
  constructor(
    @InjectRepository(CanRecordEntity)
    private readonly repo: Repository<CanRecordEntity>
  ) {}

  async saveAll(records: CanRecord[]): Promise<void> {
    if (records.length === 0) return;
    await this.repo
      .createQueryBuilder()
      .insert()
      .into(CanRecordEntity)
      .values(records.map((r) => CanRecordEntity.fromDomain(r)))
      .orIgnore()
      .execute();
  }

  async findLatestPerDevice(): Promise<CanRecord[]> {
    const entities = await this.repo
      .createQueryBuilder('r')
      .distinctOn(['r.deviceId'])
      .orderBy('r.deviceId', 'ASC')
      .addOrderBy('r.timestamp', 'DESC')
      .getMany();

    return entities.map((e) => e.toDomain());
  }

  async findLatest(): Promise<CanRecord | null> {
    const entity = await this.repo.createQueryBuilder('r').orderBy('r.timestamp', 'DESC').limit(1).getOne();
    return entity?.toDomain() ?? null;
  }

  async findDailyRunningVoltage(from: Date, to: Date): Promise<DailyVoltageRow[]> {
    return this.repo.query<DailyVoltageRow[]>(
      `
      SELECT to_char((time AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS "date",
             AVG(battery_voltage_v)::float8                               AS "voltageV"
      FROM can_record
      WHERE time >= $1::timestamptz
        AND time < $2::timestamptz
        AND engine_rpm > 0
        AND battery_voltage_v > 0
      GROUP BY 1
      ORDER BY 1
      `,
      [from, to]
    );
  }

  async aggregateDriving(from: Date, to: Date, unit: DrivingBucketUnit): Promise<DrivingBucketRow[]> {
    return this.repo.query<DrivingBucketRow[]>(
      `
      WITH driving AS (
        SELECT time,
               EXTRACT(EPOCH FROM time - LAG(time) OVER (ORDER BY time))::float8 AS gap_s
        FROM can_record
        WHERE engine_rpm > 0
          AND time >= $1::timestamptz - INTERVAL '${SESSION_GAP_SECONDS} seconds'
          AND time < $2::timestamptz
      ),
      drive_time AS (
        SELECT date_trunc($3::text, time AT TIME ZONE 'Asia/Seoul') AS bucket,
               SUM(gap_s) FILTER (WHERE gap_s <= ${SESSION_GAP_SECONDS}) AS driving_s
        FROM driving
        WHERE time >= $1::timestamptz
        GROUP BY 1
      ),
      stats AS (
        SELECT date_trunc($3::text, time AT TIME ZONE 'Asia/Seoul') AS bucket,
               MAX(odometer_km) FILTER (WHERE odometer_km > 0)
                 - MIN(odometer_km) FILTER (WHERE odometer_km > 0)   AS distance_km,
               MAX(vehicle_speed_kph)                                AS max_speed_kph,
               AVG(vehicle_speed_kph) FILTER (WHERE vehicle_speed_kph > 0) AS avg_speed_kph
        FROM can_record
        WHERE time >= $1::timestamptz
          AND time < $2::timestamptz
        GROUP BY 1
      )
      SELECT to_char(s.bucket, 'YYYY-MM-DD')        AS "bucket",
             COALESCE(s.distance_km, 0)::float8    AS "distanceKm",
             COALESCE(s.max_speed_kph, 0)::float8  AS "maxSpeedKph",
             COALESCE(s.avg_speed_kph, 0)::float8  AS "avgSpeedKph",
             COALESCE(d.driving_s, 0)::float8      AS "drivingSeconds"
      FROM stats s
      LEFT JOIN drive_time d ON d.bucket = s.bucket
      ORDER BY s.bucket
      `,
      [from, to, unit]
    );
  }

  async findLastSession(): Promise<DrivingSessionRow | null> {
    const rows = await this.repo.query<DrivingSessionRow[]>(
      `
      WITH last AS (
        SELECT MAX(time) AS t FROM can_record WHERE engine_rpm > 0
      ),
      driving AS (
        SELECT r.time, r.odometer_km, r.vehicle_speed_kph,
               EXTRACT(EPOCH FROM r.time - LAG(r.time) OVER (ORDER BY r.time))::float8 AS gap_s
        FROM can_record r, last
        WHERE r.engine_rpm > 0
          AND r.time >= last.t - INTERVAL '${LAST_SESSION_LOOKBACK}'
          AND r.time <= last.t
      ),
      marked AS (
        SELECT *,
               SUM(CASE WHEN gap_s IS NULL OR gap_s > ${SESSION_GAP_SECONDS} THEN 1 ELSE 0 END)
                 OVER (ORDER BY time) AS session_no
        FROM driving
      ),
      last_session AS (
        SELECT * FROM marked WHERE session_no = (SELECT MAX(session_no) FROM marked)
      )
      SELECT MIN(time)                                                                      AS "startedAt",
             MAX(time)                                                                      AS "endedAt",
             COALESCE(MAX(odometer_km) FILTER (WHERE odometer_km > 0)
                        - MIN(odometer_km) FILTER (WHERE odometer_km > 0), 0)::float8       AS "distanceKm",
             COALESCE(MAX(vehicle_speed_kph), 0)::float8                                    AS "maxSpeedKph",
             COALESCE(AVG(vehicle_speed_kph) FILTER (WHERE vehicle_speed_kph > 0), 0)::float8 AS "avgSpeedKph",
             COALESCE(SUM(gap_s) FILTER (WHERE gap_s <= ${SESSION_GAP_SECONDS}), 0)::float8 AS "drivingSeconds"
      FROM last_session
      HAVING COUNT(*) > 0
      `
    );
    return rows[0] ?? null;
  }

  async findDriverInputs(from: Date, to: Date): Promise<DriverInputRow[]> {
    return this.repo.query<DriverInputRow[]>(
      `
      SELECT time,
             vehicle_speed_kph::float8  AS "speedKph",
             accel_pedal_pct::float8    AS "accelPct",
             brake_pressure_bar::float8 AS "brakeBar",
             steering_angle_deg::float8 AS "steeringDeg"
      FROM can_record
      WHERE engine_rpm > 0
        AND time >= $1
        AND time < $2
      ORDER BY time
      `,
      [from, to]
    );
  }

  async findFuelEconomySamples(from: Date, to: Date): Promise<FuelEconomySample[]> {
    return this.repo.query<FuelEconomySample[]>(
      `
      WITH devices AS (
        SELECT DISTINCT device_id
        FROM can_record
        WHERE time >= $1::timestamptz
          AND time < $2::timestamptz
      ),
      windows AS (
        SELECT devices.device_id,
               COALESCE(last_reset.previous_time, last_sample.time, $1::timestamptz) AS starts_at
        FROM devices
        LEFT JOIN LATERAL (
          SELECT previous_time
          FROM (
            SELECT time,
                   avg_fuel_economy_kmpl,
                   LEAD(time) OVER newest_first                  AS previous_time,
                   LEAD(avg_fuel_economy_kmpl) OVER newest_first AS previous_avg_fuel_economy_kmpl
            FROM can_record
            WHERE device_id = devices.device_id
              AND time < $1::timestamptz
              AND avg_fuel_economy_kmpl IS NOT NULL
              AND odometer_km > 0
            WINDOW newest_first AS (ORDER BY time DESC)
          ) backward
          WHERE avg_fuel_economy_kmpl < previous_avg_fuel_economy_kmpl * $3
          LIMIT 1
        ) last_reset ON true
        LEFT JOIN LATERAL (
          SELECT time
          FROM can_record
          WHERE device_id = devices.device_id
            AND time < $1::timestamptz
            AND avg_fuel_economy_kmpl IS NOT NULL
            AND odometer_km > 0
          ORDER BY time DESC
          LIMIT 1
        ) last_sample ON true
      ),
      measured AS (
        SELECT can_record.device_id,
               can_record.time,
               can_record.odometer_km,
               can_record.avg_fuel_economy_kmpl,
               LAG(can_record.odometer_km) OVER by_device           AS previous_odometer_km,
               LAG(can_record.avg_fuel_economy_kmpl) OVER by_device AS previous_avg_fuel_economy_kmpl
        FROM can_record
        JOIN windows ON windows.device_id = can_record.device_id
        WHERE can_record.time >= windows.starts_at
          AND can_record.time < $2::timestamptz
          AND can_record.avg_fuel_economy_kmpl IS NOT NULL
          AND can_record.odometer_km > 0
        WINDOW by_device AS (PARTITION BY can_record.device_id ORDER BY can_record.time)
      )
      SELECT device_id                     AS "deviceId",
             time,
             odometer_km::float8           AS "odometerKm",
             avg_fuel_economy_kmpl::float8 AS "avgKmPerL"
      FROM measured
      WHERE odometer_km IS DISTINCT FROM previous_odometer_km
         OR avg_fuel_economy_kmpl IS DISTINCT FROM previous_avg_fuel_economy_kmpl
      ORDER BY device_id, time
      `,
      [from, to, RESET_AVG_RATIO]
    );
  }
}
