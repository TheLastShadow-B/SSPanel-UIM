import { roundTo } from '../round/round.ts';

/** How the rate of a node changes in the course of a day. The times are hours of the day, from 0 to 24. */
export interface DynamicRate {
  /** The way from one to the other: a straight line, or a curve that is steep in the middle. */
  readonly curve: 'linear' | 'logistic';
  readonly highest: number;
  readonly highestAt: number;
  readonly lowest: number;
  readonly lowestAt: number;
}

const highestRate = 999;
const hours = 24;

const isRate = (value: number): boolean => value >= 0 && value <= highestRate;
const isHour = (value: number): boolean => value >= 0 && value <= hours;

function onLine({ highest, highestAt, lowest }: DynamicRate, lowestAt: number, hour: number): number {
  const slope = (highest - lowest) / (highestAt - lowestAt);
  return slope * hour + (highest - slope * highestAt);
}

function onCurve({ highest, highestAt, lowest }: DynamicRate, lowestAt: number, hour: number): number {
  const steepness = hour < highestAt ? -0.7 : 1.3;
  return (highest - lowest) / (1 + Math.E ** (steepness * (hour - (highestAt + lowestAt) / 2))) + lowest;
}

/** Whether these settings make sense. Only then is traffic billed by them. */
export const isUsableRate = ({ highest, highestAt, lowest, lowestAt }: DynamicRate): boolean =>
  isRate(highest) && isRate(lowest) && isHour(highestAt) && isHour(lowestAt) && lowestAt <= highestAt;

/**
 * The rate in this hour of the day, from 0 to 23, with two digits. It rises from the lowest to the highest and falls
 * back during the rest of the day. Settings that make no sense count as no rate at all, which is 1.
 */
export function rateAt(rate: DynamicRate, hour: number): number {
  const { highest, highestAt, lowest, lowestAt } = rate;
  if (!isUsableRate(rate)) return 1;
  if (hour === highestAt || highestAt === lowestAt || highest === lowest) return highest;
  if (hour === lowestAt) return lowest;
  // before the lowest, the day still belongs to the one that began yesterday
  const at = hour < lowestAt ? hour + hours : hour;
  const turn = at > highestAt ? lowestAt + hours : lowestAt;
  return roundTo(rate.curve === 'linear' ? onLine(rate, turn, at) : onCurve(rate, turn, at), 2);
}
