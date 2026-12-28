/**
 * Aerobic efficiency from a Concept2 split and an Apple Health average heart
 * rate. Pure functions over workouts the log loader already parsed — nothing
 * here is a stored constant from a single session.
 *
 *   Watts = 2.80 / (split_seconds / 500)^3
 *   Watts per bpm = Watts / Avg HR
 *   Meters per heartbeat = (Distance / Work Minutes) / Avg HR
 */
import { byLogOrder, inferredSplit, type Workout } from "./workouts.ts";

/** Concept2 pace-to-watts constant. */
export const CONCEPT2_WATTS_FACTOR = 2.8;

/** First N and latest N linked sessions in the early-vs-recent comparison. */
export const COMPARISON_WINDOW = 3;

export type CalorieSource = "apple-health" | "pm5" | "missing";

export function isAppleHealthLinked(w: Pick<Workout, "avgHr">): boolean {
  return w.avgHr != null && Number.isFinite(w.avgHr) && w.avgHr > 0;
}

/**
 * Calories on a linked row were backfilled from Apple Health. Calories on a
 * row with no average heart rate came from the PM5. An empty cell is neither.
 */
export function calorieSource(w: Pick<Workout, "calories" | "avgHr">): CalorieSource {
  if (w.calories == null || !Number.isFinite(w.calories)) return "missing";
  return isAppleHealthLinked(w) ? "apple-health" : "pm5";
}

export type WattsBreakdown = {
  splitSeconds: number;
  /** split_seconds / 500 */
  per500: number;
  /** (split_seconds / 500)^3 */
  cubed: number;
  wattsExact: number;
};

export function wattsBreakdown(splitSeconds: number): WattsBreakdown | null {
  if (!Number.isFinite(splitSeconds) || splitSeconds <= 0) return null;
  const per500 = splitSeconds / 500;
  const cubed = per500 ** 3;
  if (!Number.isFinite(cubed) || cubed === 0) return null;
  const wattsExact = CONCEPT2_WATTS_FACTOR / cubed;
  if (!Number.isFinite(wattsExact)) return null;
  return { splitSeconds, per500, cubed, wattsExact };
}

export type BeatBreakdown = {
  workMinutes: number;
  metersPerMinute: number;
  metersPerBeat: number;
};

export function beatBreakdown(
  distanceM: number,
  workSeconds: number,
  avgHr: number,
): BeatBreakdown | null {
  if (distanceM <= 0 || workSeconds <= 0 || !(avgHr > 0)) return null;
  const workMinutes = workSeconds / 60;
  const metersPerMinute = distanceM / workMinutes;
  return {
    workMinutes,
    metersPerMinute,
    metersPerBeat: metersPerMinute / avgHr,
  };
}

export type EfficiencyPoint = {
  slug: string;
  sessionDate: string;
  description: string;
  splitSeconds: number;
  distanceM: number;
  workSeconds: number;
  workMinutes: number;
  avgHr: number;
  calories: number | null;
  wattsExact: number;
  wattsRounded: number;
  wattsPerBpm: number;
  metersPerMinute: number;
  metersPerBeat: number;
};

/** Null when the row has no Apple Health heart rate, or no usable pace. */
export function efficiencyPoint(w: Workout): EfficiencyPoint | null {
  if (!isAppleHealthLinked(w) || w.avgHr == null) return null;
  if (w.distanceM <= 0 || w.workSeconds <= 0) return null;
  const split = inferredSplit(w);
  const watts = split == null ? null : wattsBreakdown(split);
  const beats = watts ? beatBreakdown(w.distanceM, w.workSeconds, w.avgHr) : null;
  if (!watts || !beats) return null;
  return {
    slug: w.slug,
    sessionDate: w.sessionDate,
    description: w.description,
    splitSeconds: watts.splitSeconds,
    distanceM: w.distanceM,
    workSeconds: w.workSeconds,
    workMinutes: beats.workMinutes,
    avgHr: w.avgHr,
    calories: w.calories,
    wattsExact: watts.wattsExact,
    wattsRounded: Math.round(watts.wattsExact),
    wattsPerBpm: watts.wattsExact / w.avgHr,
    metersPerMinute: beats.metersPerMinute,
    metersPerBeat: beats.metersPerBeat,
  };
}

/** Linked sessions, oldest first. */
export function linkedPoints(workouts: Workout[]): EfficiencyPoint[] {
  const points: EfficiencyPoint[] = [];
  for (const w of [...workouts].sort(byLogOrder)) {
    const point = efficiencyPoint(w);
    if (point) points.push(point);
  }
  return points;
}

export type EfficiencyAverage = {
  count: number;
  wattsPerBpm: number;
  metersPerBeat: number;
  wattsExact: number;
  avgHr: number;
  splitSeconds: number;
};

function mean(values: number[]): number {
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

export function averageEfficiency(points: EfficiencyPoint[]): EfficiencyAverage | null {
  if (points.length === 0) return null;
  return {
    count: points.length,
    wattsPerBpm: mean(points.map((p) => p.wattsPerBpm)),
    metersPerBeat: mean(points.map((p) => p.metersPerBeat)),
    wattsExact: mean(points.map((p) => p.wattsExact)),
    avgHr: mean(points.map((p) => p.avgHr)),
    splitSeconds: mean(points.map((p) => p.splitSeconds)),
  };
}

export type WindowSummary = {
  points: EfficiencyPoint[];
  average: EfficiencyAverage;
};

export type ProgressionChange = {
  wattsPerBpmPct: number;
  metersPerBeatPct: number;
  wattsExactPct: number;
  avgHrPct: number;
  splitSecondsPct: number;
};

export type Progression = {
  early: WindowSummary;
  recent: WindowSummary;
  change: ProgressionChange;
};

function percentChange(from: number, to: number): number {
  return ((to - from) / from) * 100;
}

/**
 * First `COMPARISON_WINDOW` linked sessions against the latest window.
 * Windows overlap only when fewer than twice that many sessions are linked.
 */
export function progression(points: EfficiencyPoint[]): Progression | null {
  if (points.length === 0) return null;
  const size = Math.min(COMPARISON_WINDOW, points.length);
  const earlyPoints = points.slice(0, size);
  const recentPoints = points.slice(-size);
  const earlyAverage = averageEfficiency(earlyPoints);
  const recentAverage = averageEfficiency(recentPoints);
  if (!earlyAverage || !recentAverage) return null;
  return {
    early: { points: earlyPoints, average: earlyAverage },
    recent: { points: recentPoints, average: recentAverage },
    change: {
      wattsPerBpmPct: percentChange(earlyAverage.wattsPerBpm, recentAverage.wattsPerBpm),
      metersPerBeatPct: percentChange(earlyAverage.metersPerBeat, recentAverage.metersPerBeat),
      wattsExactPct: percentChange(earlyAverage.wattsExact, recentAverage.wattsExact),
      avgHrPct: percentChange(earlyAverage.avgHr, recentAverage.avgHr),
      splitSecondsPct: percentChange(earlyAverage.splitSeconds, recentAverage.splitSeconds),
    },
  };
}

export type SessionHealth = {
  /** True when this row has an Apple Health average heart rate. */
  linked: boolean;
  calorieSource: CalorieSource;
  point: EfficiencyPoint | null;
  /** Mean of every linked session in the log, including this one when it is linked. */
  cohort: EfficiencyAverage | null;
  deltaWattsPerBpm: number | null;
  deltaMetersPerBeat: number | null;
  pctWattsPerBpm: number | null;
  pctMetersPerBeat: number | null;
};

/** Enough significant digits to show a plugged-in step without binary noise. */
export function formatExact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const text = n.toPrecision(12);
  if (/e/i.test(text)) return n.toFixed(10).replace(/\.?0+$/, "");
  return text.replace(/\.?0+$/, "");
}

export function formatRatio(n: number, digits = 3): string {
  return n.toFixed(digits);
}

export function formatSignedPct(n: number, digits = 1): string {
  const rounded = Number(n.toFixed(digits));
  if (rounded === 0) return `${(0).toFixed(digits)}%`;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(digits)}%`;
}

/** How one session sits against the mean of every linked session. */
export function comparisonSentence(
  pct: number | null,
  average: number | null,
  unit: string,
): string {
  if (pct == null || average == null || !Number.isFinite(average)) {
    return "No linked-session average yet.";
  }
  const avg = `${formatRatio(average)} ${unit}`;
  if (Math.abs(pct) < 0.05) return `Level with Alec’s linked average of ${avg}.`;
  const direction = pct > 0 ? "above" : "below";
  return `${Math.abs(pct).toFixed(1)}% ${direction} Alec’s linked average of ${avg}.`;
}

export function sessionAgainstCohort(workout: Workout, all: Workout[]): SessionHealth {
  const cohort = averageEfficiency(linkedPoints(all));
  const point = efficiencyPoint(workout);
  const deltaWattsPerBpm = point && cohort ? point.wattsPerBpm - cohort.wattsPerBpm : null;
  const deltaMetersPerBeat = point && cohort ? point.metersPerBeat - cohort.metersPerBeat : null;
  return {
    linked: isAppleHealthLinked(workout),
    calorieSource: calorieSource(workout),
    point,
    cohort,
    deltaWattsPerBpm,
    deltaMetersPerBeat,
    pctWattsPerBpm:
      deltaWattsPerBpm != null && cohort && cohort.wattsPerBpm !== 0
        ? (deltaWattsPerBpm / cohort.wattsPerBpm) * 100
        : null,
    pctMetersPerBeat:
      deltaMetersPerBeat != null && cohort && cohort.metersPerBeat !== 0
        ? (deltaMetersPerBeat / cohort.metersPerBeat) * 100
        : null,
  };
}
