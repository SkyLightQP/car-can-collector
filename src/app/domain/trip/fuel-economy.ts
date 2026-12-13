import { roundTo } from '@app/domain/number/round-to';

export interface FuelEconomySample {
  deviceId: string;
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

interface Epoch {
  anchored: boolean;
  samples: FuelEconomySample[];
}

export const RESET_AVG_RATIO = 0.5;

const UNOBSERVED_DRIVING_GAP_MS = 4 * 60 * 60 * 1000;
const UNOBSERVED_DRIVING_MIN_KM = 1;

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

  get fuelUsedL(): number | undefined {
    return this.#fuelUsedL > 0 ? roundTo(this.#fuelUsedL, 2) : undefined;
  }

  get kmPerL(): number | undefined {
    if (this.#distanceKm <= 0 || this.#fuelUsedL <= 0) return undefined;
    return roundTo(this.#distanceKm / this.#fuelUsedL, 1);
  }

  static from(input: FuelEconomyInput): FuelEconomy {
    return new FuelEconomy(input);
  }
}

export function measureFuelEconomyByPeriod(samples: FuelEconomySample[], periods: FuelEconomyPeriod[]): FuelEconomy[] {
  const increments = splitByDevice(samples.filter(isMeasurable)).flatMap(measureIncrementsOfDevice);
  return periods.map((period) => sumIncrementsWithin(period, increments));
}

function isMeasurable(sample: FuelEconomySample): boolean {
  return sample.odometerKm > 0 && sample.avgKmPerL > 0;
}

function splitByDevice(samples: FuelEconomySample[]): FuelEconomySample[][] {
  const deviceIds = [...new Set(samples.map(({ deviceId }) => deviceId))];
  return deviceIds.map((deviceId) => samples.filter((sample) => sample.deviceId === deviceId));
}

function measureIncrementsOfDevice(samples: FuelEconomySample[]): FuelEconomyIncrement[] {
  return splitIntoEpochs(samples)
    .filter(({ anchored }) => anchored)
    .flatMap(({ samples: epochSamples }) => toIncrements(epochSamples));
}

function splitIntoEpochs(samples: FuelEconomySample[]): Epoch[] {
  const epochs: Epoch[] = [];
  samples.forEach((sample, index) => {
    const previous = samples[index - 1];
    if (!previous) epochs.push({ anchored: false, samples: [] });
    else if (isClusterReset(previous, sample)) epochs.push({ anchored: true, samples: [] });
    else if (hasUnobservedDriving(previous, sample)) epochs.push({ anchored: false, samples: [] });
    epochs[epochs.length - 1].samples.push(sample);
  });
  return epochs;
}

function isClusterReset(previous: FuelEconomySample, sample: FuelEconomySample): boolean {
  return sample.avgKmPerL < previous.avgKmPerL * RESET_AVG_RATIO;
}

function hasUnobservedDriving(previous: FuelEconomySample, sample: FuelEconomySample): boolean {
  const gapMs = sample.time.getTime() - previous.time.getTime();
  return gapMs >= UNOBSERVED_DRIVING_GAP_MS && sample.odometerKm - previous.odometerKm > UNOBSERVED_DRIVING_MIN_KM;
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
