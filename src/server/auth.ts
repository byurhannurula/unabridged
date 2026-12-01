import { timingSafeEqual } from 'node:crypto';
import { config } from './config.ts';

/** True when no API key is configured, or the given key matches it. */
export function keyMatches(given: string | null | undefined): boolean {
  if (!config.apiKey) return true;
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(config.apiKey);
  return a.length === b.length && timingSafeEqual(a, b);
}
