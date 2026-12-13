export interface FuelEconomySample {
  time: Date;
  odometerKm: number;
  avgKmPerL: number;
}

export interface FuelEconomyPeriod {
  startsAt: Date;
  endsAt: Date;
}

export interface FuelEconomyInput {
  distanceKm: number;
  fuelUsedL: number;
}

interface FuelEconomyIncrement extends FuelEconomyInput {
  time: Date;
}

const RESET_AVG_RATIO = 0.5;

export class FuelEconomy {
  readonly #distanceKm: number;
  readonly #fuelUsedL: number;

  private constructor(input: FuelEconomyInput) {
    this.#distanceKm = input.distanceKm;
    this.#fuelUsedL = input.fuelUsedL;
  }

  get distanceKm(): number {
    return roundTo(this.#distanceKm, 1);
  }

  get fuelUsedL(): number | null {
    return this.#fuelUsedL > 0 ? roundTo(this.#fuelUsedL, 2) : null;
  }

  get kmPerL(): number | null {
    if (this.#distanceKm <= 0 || this.#fuelUsedL <= 0) return null;
    return roundTo(this.#distanceKm / this.#fuelUsedL, 1);
  }

  static from(input: FuelEconomyInput): FuelEconomy {
    return new FuelEconomy(input);
  }

  static empty(): FuelEconomy {
    return new FuelEconomy({ distanceKm: 0, fuelUsedL: 0 });
  }
}

export function measureFuelEconomyByPeriod(samples: FuelEconomySample[], periods: FuelEconomyPeriod[]): FuelEconomy[] {
  const [, ...epochsAfterObservedReset] = splitAtResets(samples.filter(isMeasurable));
  const increments = epochsAfterObservedReset.flatMap(toIncrements);
  return periods.map((period) => sumIncrementsWithin(period, increments));
}

function isMeasurable(sample: FuelEconomySample): boolean {
  return sample.odometerKm > 0 && sample.avgKmPerL > 0;
}

function splitAtResets(samples: FuelEconomySample[]): FuelEconomySample[][] {
  const epochs: FuelEconomySample[][] = [];
  samples.forEach((sample, index) => {
    const previous = samples[index - 1];
    if (!previous || sample.avgKmPerL < previous.avgKmPerL * RESET_AVG_RATIO) epochs.push([]);
    epochs[epochs.length - 1].push(sample);
  });
  return epochs;
}

function toIncrements(epoch: FuelEconomySample[]): FuelEconomyIncrement[] {
  const resetOdometerKm = epoch[0].odometerKm;
  const fuelUsedSinceReset = ({ odometerKm, avgKmPerL }: FuelEconomySample) =>
    (odometerKm - resetOdometerKm) / avgKmPerL;

  return epoch.slice(1).map((sample, index) => {
    const previous = epoch[index];
    return {
      time: sample.time,
      distanceKm: sample.odometerKm - previous.odometerKm,
      fuelUsedL: fuelUsedSinceReset(sample) - fuelUsedSinceReset(previous),
    };
  });
}

function sumIncrementsWithin({ startsAt, endsAt }: FuelEconomyPeriod, increments: FuelEconomyIncrement[]): FuelEconomy {
  const within = increments.filter(({ time }) => time >= startsAt && time < endsAt);
  return FuelEconomy.from({
    distanceKm: within.reduce((total, { distanceKm }) => total + distanceKm, 0),
    fuelUsedL: within.reduce((total, { fuelUsedL }) => total + fuelUsedL, 0),
  });
}

function roundTo(value: number, fractionDigits: number): number {
  const scale = 10 ** fractionDigits;
  return Math.round(value * scale) / scale;
}
