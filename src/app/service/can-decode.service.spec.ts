import { CanRaw } from '@app/domain/can/can-raw';
import { CanRecord } from '@app/domain/can/can-record';
import type { CanRecordRepository } from '@infrastructure/repository/can-record.repository';
import { CanDecodeService } from './can-decode.service';

const DEVICE_ID = 'esp32-test';

function odometerFrame(at: Date, odometerKm: number): CanRaw {
  const data = Buffer.alloc(8);
  data.writeUIntLE(Math.round(odometerKm * 10), 0, 3);
  return CanRaw.from(at, DEVICE_ID, 0x5b0, 8, data);
}

function engineFrame(at: Date, rpm: number, speedKph: number): CanRaw {
  const data = Buffer.alloc(8);
  data.writeUInt16LE(rpm * 4, 2);
  data.writeUInt8(speedKph, 6);
  return CanRaw.from(at, DEVICE_ID, 0x316, 8, data);
}

function engineStatusFrame(at: Date, accelPedalRaw: number, brakeActRaw: number): CanRaw {
  const data = Buffer.alloc(8);
  data.writeUInt8(brakeActRaw, 4);
  data.writeUInt8(accelPedalRaw, 6);
  return CanRaw.from(at, DEVICE_ID, 0x329, 8, data);
}

function brakePressureFrame(at: Date, pressureBar: number): CanRaw {
  const data = Buffer.alloc(8);
  data.writeBigUInt64LE(BigInt(Math.round(pressureBar * 10)) << 26n);
  return CanRaw.from(at, DEVICE_ID, 0x220, 8, data);
}

function clusterFrame(at: Date, bytes: number[]): CanRaw {
  return CanRaw.from(at, DEVICE_ID, 0x50c, 8, Buffer.from(bytes));
}

function setup(latestRecords: CanRecord[] = []) {
  const repository = {
    findLatestPerDevice: jest.fn().mockResolvedValue(latestRecords),
  } as unknown as CanRecordRepository;
  return new CanDecodeService(repository);
}

describe('CanDecodeService', () => {
  it('EMS12(0x329)에서 엑셀 밟은 양(%)을 디코딩한다', () => {
    const service = setup();

    const [record] = service.decode([engineStatusFrame(new Date('2026-10-01T00:00:00Z'), 41, 1)]);

    expect(record.accelPedalPct).toBeCloseTo(16.0146);
  });

  it('EMS12(0x329) BRAKE_ACT 가 2 이면 브레이크를 밟은 상태다', () => {
    const service = setup();

    const [record] = service.decode([engineStatusFrame(new Date('2026-10-01T00:00:00Z'), 0, 2)]);

    expect(record.brakeActive).toBe(true);
  });

  it('EMS12(0x329) BRAKE_ACT 가 1 이면 브레이크를 밟지 않은 상태다', () => {
    const service = setup();

    const [record] = service.decode([engineStatusFrame(new Date('2026-10-01T00:00:00Z'), 0, 1)]);

    expect(record.brakeActive).toBe(false);
  });

  it('ESP12(0x220)에서 브레이크 압력(bar)을 디코딩한다', () => {
    const service = setup();

    const [record] = service.decode([brakePressureFrame(new Date('2026-10-01T00:00:00Z'), 43.7)]);

    expect(record.brakePressureBar).toBeCloseTo(43.7);
  });

  it('엑셀·브레이크 프레임이 없으면 0, false 로 둔다', () => {
    const service = setup();

    const [record] = service.decode([engineFrame(new Date('2026-10-01T00:00:00Z'), 800, 0)]);

    expect(record.accelPedalPct).toBe(0);
    expect(record.brakePressureBar).toBe(0);
    expect(record.brakeActive).toBe(false);
  });

  it('CLU13(0x50C)에서 평균연비(km/L)를 디코딩한다', () => {
    const service = setup();

    const [record] = service.decode([
      clusterFrame(new Date('2026-10-01T00:00:00Z'), [0xc0, 0x1d, 0x00, 0x83, 0x06, 0x00, 0x00, 0x78]),
    ]);

    expect(record.avgFuelEconomyKmPerL).toBeCloseTo(11.9);
  });

  it('평균연비 raw 가 1023(미계산)이면 null 이다', () => {
    const service = setup();

    const [record] = service.decode([
      clusterFrame(new Date('2026-10-01T00:00:00Z'), [0xc0, 0xff, 0x00, 0x83, 0x06, 0x00, 0x00, 0x78]),
    ]);

    expect(record.avgFuelEconomyKmPerL).toBeNull();
  });

  it('평균연비 raw 가 0 이면 null 이다', () => {
    const service = setup();

    const [record] = service.decode([
      clusterFrame(new Date('2026-10-01T00:00:00Z'), [0x00, 0x00, 0x00, 0x83, 0x06, 0x00, 0x00, 0x78]),
    ]);

    expect(record.avgFuelEconomyKmPerL).toBeNull();
  });

  it('유효값 뒤에 무효값이 오면 null 로 덮는다', () => {
    const service = setup();

    const [record] = service.decode([
      clusterFrame(new Date('2026-10-01T00:00:00Z'), [0xc0, 0x1d, 0x00, 0x83, 0x06, 0x00, 0x00, 0x78]),
      clusterFrame(new Date('2026-10-01T00:00:01Z'), [0xc0, 0xff, 0x00, 0x83, 0x06, 0x00, 0x00, 0x78]),
    ]);

    expect(record.avgFuelEconomyKmPerL).toBeNull();
  });

  it('CLU13 프레임이 없으면 평균연비는 null 이다', () => {
    const service = setup();

    const [record] = service.decode([engineFrame(new Date('2026-10-01T00:00:00Z'), 800, 0)]);

    expect(record.avgFuelEconomyKmPerL).toBeNull();
  });

  it('직전 배치와 가까우면 느린 신호(odometer)를 이어서 쓴다', () => {
    const service = setup();
    service.decode([odometerFrame(new Date('2026-10-01T00:00:00Z'), 97001.9)]);

    const [record] = service.decode([engineFrame(new Date('2026-10-01T00:00:02Z'), 800, 30)]);

    expect(record.odometerKm).toBeCloseTo(97001.9);
  });

  it('직전 배치와 5분 넘게 떨어지면 이전 상태를 버리고 odometer 를 미상(0)으로 둔다', () => {
    const service = setup();
    service.decode([odometerFrame(new Date('2026-05-09T13:26:00Z'), 85052.1)]);

    const [record] = service.decode([engineFrame(new Date('2026-09-30T23:40:00Z'), 800, 0)]);

    expect(record.odometerKm).toBe(0);
    expect(record.engineRpm).toBe(800);
  });

  it('오래된 레코드에서 복원한 상태도 첫 배치에서 버린다', async () => {
    const stale = CanRecord.from({
      timestamp: new Date('2026-05-09T13:26:15Z'),
      deviceId: DEVICE_ID,
      odometerKm: 85052.1,
      vehicleSpeedKph: 0,
      clusterSpeedKph: 0,
      engineRpm: 720,
      engineOn: true,
      tpmsFlPsi: 35,
      tpmsFrPsi: 35,
      tpmsRlPsi: 35,
      tpmsRrPsi: 35,
      tpmsWarnLamp: false,
      tpmsStatus: 'Normal',
      ambientTempC: 20,
      driveMode: 'Normal',
      coolantTempC: 90,
      steeringAngleDeg: 0,
      accelPedalPct: 0,
      brakePressureBar: 0,
      brakeActive: false,
      batteryVoltageV: 14,
      avgFuelEconomyKmPerL: 15.2,
    });
    const service = setup([stale]);
    await service.onModuleInit();

    const [record] = service.decode([engineFrame(new Date('2026-09-30T23:40:00Z'), 800, 0)]);

    expect(record.odometerKm).toBe(0);
    expect(record.driveMode).toBe('Unknown');
  });

  it('최근 레코드에서 복원한 상태는 이어서 쓴다', async () => {
    const recent = CanRecord.from({
      timestamp: new Date('2026-10-01T00:00:00Z'),
      deviceId: DEVICE_ID,
      odometerKm: 97001.9,
      vehicleSpeedKph: 0,
      clusterSpeedKph: 0,
      engineRpm: 720,
      engineOn: true,
      tpmsFlPsi: 35,
      tpmsFrPsi: 35,
      tpmsRlPsi: 35,
      tpmsRrPsi: 35,
      tpmsWarnLamp: false,
      tpmsStatus: 'Normal',
      ambientTempC: 20,
      driveMode: 'Normal',
      coolantTempC: 90,
      steeringAngleDeg: 0,
      accelPedalPct: 0,
      brakePressureBar: 0,
      brakeActive: false,
      batteryVoltageV: 14,
      avgFuelEconomyKmPerL: 15.2,
    });
    const service = setup([recent]);
    await service.onModuleInit();

    const [record] = service.decode([engineFrame(new Date('2026-10-01T00:01:00Z'), 800, 0)]);

    expect(record.odometerKm).toBeCloseTo(97001.9);
    expect(record.avgFuelEconomyKmPerL).toBeCloseTo(15.2);
  });
});
