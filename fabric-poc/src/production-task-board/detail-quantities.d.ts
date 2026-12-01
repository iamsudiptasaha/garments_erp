import type { PartDetails } from './model';
type Visit = PartDetails['visits'][number];
/** @public */
export function visitQuantity(
  visit: Visit | undefined,
  size: string,
  direction: 'incoming' | 'outgoing',
): number | null;
/** @public */
export function reachedStages(visits: Visit[]): Visit[];
