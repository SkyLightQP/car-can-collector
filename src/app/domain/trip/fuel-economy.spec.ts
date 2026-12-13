import { type FuelEconomy, type FuelEconomySample, measureFuelEconomyByPeriod } from './fuel-economy';

const kstMidnight = (date: string) => new Date(`${date}T00:00:00+09:00`);
const DEC_1 = { startsAt: kstMidnight('2026-12-01'), endsAt: kstMidnight('2026-12-02') };
const DEC_2 = { startsAt: kstMidnight('2026-12-02'), endsAt: kstMidnight('2026-12-03') };
const DEC_3 = { startsAt: kstMidnight('2026-12-03'), endsAt: kstMidnight('2026-12-04') };

const sample = (iso: string, odometerKm: number, avgKmPerL: number, deviceId = 'car-a'): FuelEconomySample => ({
  deviceId,
  time: new Date(iso),
  odometerKm,
  avgKmPerL,
});

const samples = [
  sample('2026-12-01T09:00:00+09:00', 1000, 15.0),
  sample('2026-12-01T10:00:00+09:00', 1050, 15.2),
  sample('2026-12-02T22:00:00+09:00', 1050, 3.0),
  sample('2026-12-02T23:00:00+09:00', 1110, 15.0),
  sample('2026-12-02T23:50:00+09:00', 1130, 16.0),
  sample('2026-12-03T00:10:00+09:00', 1150, 16.5),
];

const valuesOf = ({ distanceKm, fuelUsedL, kmPerL }: FuelEconomy) => ({ distanceKm, fuelUsedL, kmPerL });

const byTime = (left: FuelEconomySample, right: FuelEconomySample) => left.time.getTime() - right.time.getTime();

describe('measureFuelEconomyByPeriod', () => {
  it('리셋 시점을 모르는 첫 구간만 있는 날은 연비가 없다', () => {
    const [dec1] = measureFuelEconomyByPeriod(samples, [DEC_1]);

    expect(valuesOf(dec1)).toEqual({ distanceKm: 0, fuelUsedL: undefined, kmPerL: undefined });
  });

  it('리셋 이후 거리와 역산한 연료로 일 연비를 구한다', () => {
    const [dec2] = measureFuelEconomyByPeriod(samples, [DEC_2]);

    expect(valuesOf(dec2)).toEqual({ distanceKm: 80, fuelUsedL: 5, kmPerL: 16 });
  });

  it('직전 표본이 몇 달 전이어도 리셋 직후 값으로 시작한 날은 연비를 구한다', () => {
    const afterLongBreak = [
      sample('2026-10-01T09:00:00+09:00', 900, 14.0),
      sample('2026-12-02T22:00:00+09:00', 1050, 3.0),
      sample('2026-12-02T23:00:00+09:00', 1110, 15.0),
    ];

    const [dec2] = measureFuelEconomyByPeriod(afterLongBreak, [DEC_2]);

    expect(valuesOf(dec2)).toEqual({ distanceKm: 60, fuelUsedL: 4, kmPerL: 15 });
  });

  it('4시간 넘게 수집이 끊긴 사이 ODO 가 늘면 다음 리셋 전까지 연비를 구하지 않는다', () => {
    const withUnobservedDriving = [
      ...samples,
      sample('2026-12-03T09:00:00+09:00', 1250, 12.0),
      sample('2026-12-03T10:00:00+09:00', 1300, 13.0),
    ];

    const [dec3] = measureFuelEconomyByPeriod(withUnobservedDriving, [DEC_3]);

    expect(valuesOf(dec3)).toEqual({ distanceKm: 20, fuelUsedL: 1.06, kmPerL: 18.9 });
  });

  it('4시간 미만의 수집 공백은 같은 리셋 구간으로 이어 계산한다', () => {
    const withUploadLoss = [...samples, sample('2026-12-03T02:00:00+09:00', 1200, 16.4)];

    const [dec3] = measureFuelEconomyByPeriod(withUploadLoss, [DEC_3]);

    expect(valuesOf(dec3)).toEqual({ distanceKm: 70, fuelUsedL: 4.15, kmPerL: 16.9 });
  });

  it('기기마다 리셋 구간을 따로 계산한 뒤 합산한다', () => {
    const otherCar = [
      sample('2026-12-02T07:00:00+09:00', 50000, 14.0, 'car-b'),
      sample('2026-12-02T08:30:00+09:00', 50000, 2.0, 'car-b'),
      sample('2026-12-02T10:00:00+09:00', 50040, 16.0, 'car-b'),
    ];

    const [dec2] = measureFuelEconomyByPeriod([...samples, ...otherCar].sort(byTime), [DEC_2]);

    expect(valuesOf(dec2)).toEqual({ distanceKm: 120, fuelUsedL: 7.5, kmPerL: 16 });
  });

  it('자정을 걸친 주행은 증가분을 각 날짜에 나눈다', () => {
    const [dec2, dec3] = measureFuelEconomyByPeriod(samples, [DEC_2, DEC_3]);

    expect(valuesOf(dec2)).toEqual({ distanceKm: 80, fuelUsedL: 5, kmPerL: 16 });
    expect(valuesOf(dec3)).toEqual({ distanceKm: 20, fuelUsedL: 1.06, kmPerL: 18.9 });
  });

  it('ODO 가 0 인 표본은 건너뛴다', () => {
    const withUnknownOdometer = [...samples.slice(0, 5), sample('2026-12-02T23:55:00+09:00', 0, 16.0), samples[5]];

    const [dec2, dec3] = measureFuelEconomyByPeriod(withUnknownOdometer, [DEC_2, DEC_3]);

    expect(valuesOf(dec2)).toEqual({ distanceKm: 80, fuelUsedL: 5, kmPerL: 16 });
    expect(valuesOf(dec3)).toEqual({ distanceKm: 20, fuelUsedL: 1.06, kmPerL: 18.9 });
  });

  it('여러 날을 한 period 로 주면 합산 거리를 합산 연료로 나눈다', () => {
    const [total] = measureFuelEconomyByPeriod(samples, [{ startsAt: DEC_1.startsAt, endsAt: DEC_3.endsAt }]);

    expect(valuesOf(total)).toEqual({ distanceKm: 100, fuelUsedL: 6.06, kmPerL: 16.5 });
  });

  it('표본이 없으면 모든 period 의 연비가 없다', () => {
    const economies = measureFuelEconomyByPeriod([], [DEC_1, DEC_2]);

    expect(economies.map(valuesOf)).toEqual([
      { distanceKm: 0, fuelUsedL: undefined, kmPerL: undefined },
      { distanceKm: 0, fuelUsedL: undefined, kmPerL: undefined },
    ]);
  });
});
