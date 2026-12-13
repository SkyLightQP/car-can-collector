import { type FuelEconomy, type FuelEconomySample, measureFuelEconomyByPeriod } from './fuel-economy';

const kstMidnight = (date: string) => new Date(`${date}T00:00:00+09:00`);
const DEC_1 = { startsAt: kstMidnight('2026-12-01'), endsAt: kstMidnight('2026-12-02') };
const DEC_2 = { startsAt: kstMidnight('2026-12-02'), endsAt: kstMidnight('2026-12-03') };
const DEC_3 = { startsAt: kstMidnight('2026-12-03'), endsAt: kstMidnight('2026-12-04') };

const sample = (iso: string, odometerKm: number, avgKmPerL: number): FuelEconomySample => ({
  time: new Date(iso),
  odometerKm,
  avgKmPerL,
});

const samples = [
  sample('2026-12-01T09:00:00+09:00', 1000, 15.0),
  sample('2026-12-01T10:00:00+09:00', 1050, 15.2),
  sample('2026-12-02T08:00:00+09:00', 1050, 3.0),
  sample('2026-12-02T09:00:00+09:00', 1110, 15.0),
  sample('2026-12-02T23:50:00+09:00', 1130, 16.0),
  sample('2026-12-03T00:10:00+09:00', 1150, 16.5),
];

const valuesOf = ({ distanceKm, fuelUsedL, kmPerL }: FuelEconomy) => ({ distanceKm, fuelUsedL, kmPerL });

describe('measureFuelEconomyByPeriod', () => {
  it('리셋 시점을 모르는 첫 구간만 있는 날은 연비가 null 이다', () => {
    const [dec1] = measureFuelEconomyByPeriod(samples, [DEC_1]);

    expect(valuesOf(dec1)).toEqual({ distanceKm: 0, fuelUsedL: null, kmPerL: null });
  });

  it('리셋 이후 거리와 역산한 연료로 일 연비를 구한다', () => {
    const [dec2] = measureFuelEconomyByPeriod(samples, [DEC_2]);

    expect(valuesOf(dec2)).toEqual({ distanceKm: 80, fuelUsedL: 5, kmPerL: 16 });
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

  it('표본이 없으면 모든 period 가 empty 다', () => {
    const economies = measureFuelEconomyByPeriod([], [DEC_1, DEC_2]);

    expect(economies.map(valuesOf)).toEqual([
      { distanceKm: 0, fuelUsedL: null, kmPerL: null },
      { distanceKm: 0, fuelUsedL: null, kmPerL: null },
    ]);
  });
});
