import { timingSafeEqual } from "node:crypto";

type SchedulerAuth = {
  official: boolean;
  officialSecret?: string;
  legacySecret?: string;
  production: boolean;
};

export function authorizeIfoodScheduler(header: string | null, config: SchedulerAuth): boolean {
  const legacy = config.legacySecret?.trim();
  const secret = config.official ? config.officialSecret?.trim() : legacy;

  // In official mode, a legacy worker must never authenticate with CRON_SECRET.
  if (config.official && (!secret || secret === legacy)) return false;
  if (!secret) return !config.official && !config.production;

  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header ?? "");
  return expected.length === received.length && timingSafeEqual(expected, received);
}
