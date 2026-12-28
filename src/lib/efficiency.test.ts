import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { headerIndex, parseCsv, pick } from "./csv.ts";
import { parseWorkTime, splitFromWork, wattsFromSplit } from "./format.ts";
import {
  CONCEPT2_WATTS_FACTOR,
  calorieSource,
  efficiencyPoint,
  linkedPoints,
  progression,
  sessionAgainstCohort,
  wattsBreakdown,
} from "./efficiency.ts";
import { toNumber, withSlugs, type Workout } from "./workouts.ts";

/**
 * Builds workouts the way `parseSheetRows` does (pace kept as split seconds,
 * work time rounded to the nearest second) so these tests run on the real
 * log without importing the Vite `?raw` CSV module.
 */
function workoutsFromLog(csv: string): Workout[] {
  const table = parseCsv(csv);
  const idx = headerIndex(table[0]);
  const rows = table.slice(1).map((row, i) => {
    const sessionDate = pick(idx, row, ["date"]);
    const distanceM = Math.round(toNumber(pick(idx, row, ["distance m", "distance"])) ?? 0);
    const workRaw = parseWorkTime(pick(idx, row, ["work time", "time"])) ?? 0;
    const pace = parseWorkTime(pick(idx, row, ["pace", "split"]));
    const splitSeconds = pace ?? splitFromWork(distanceM, workRaw);
    return {
      id: i + 1,
      slug: sessionDate,
      sourceKey: `test:${i}`,
      sessionDate,
      description: pick(idx, row, ["description"]) || "Just Row",
      workSeconds: Math.round(workRaw),
      distanceM,
      strokeRate: toNumber(pick(idx, row, ["stroke rate"])),
      splitSeconds,
      watts: toNumber(pick(idx, row, ["watts"])),
      calories: toNumber(pick(idx, row, ["calories"])),
      avgHr: toNumber(pick(idx, row, ["avg hr"])),
      notes: pick(idx, row, ["notes"]),
      source: "sheet",
    };
  });
  return withSlugs(rows);
}

const log = workoutsFromLog(
  readFileSync(new URL("../../data/split-log.csv", import.meta.url), "utf8"),
);
const byDate = (date: string) => log.find((w) => w.sessionDate === date)!;

describe("efficiencyPoint", () => {
  it("derives 2026-11-30 watts, W/bpm, and m/beat from the Concept2 formula and Apple Health HR", () => {
    const workout = byDate("2026-11-30");
    const point = efficiencyPoint(workout);
    assert.ok(point);
    // 2:35.4 and 26:29.3 from the CSV. The loader rounds work time to 1589s.
    const split = 2 * 60 + 35.4;
    const watts = CONCEPT2_WATTS_FACTOR / (split / 500) ** 3;
    const metersPerBeat = 5112 / (1589 / 60) / 134;
    assert.equal(point.splitSeconds, split);
    assert.equal(point.workSeconds, 1589);
    assert.equal(point.distanceM, 5112);
    assert.equal(point.avgHr, 134);
    assert.equal(point.calories, 211);
    assert.equal(point.wattsExact, watts);
    assert.equal(point.wattsRounded, Math.round(watts));
    assert.equal(point.wattsRounded, wattsFromSplit(split));
    assert.equal(point.wattsPerBpm, watts / 134);
    assert.equal(point.metersPerBeat, metersPerBeat);
    assert.equal(calorieSource(workout), "apple-health");
  });

  it("uses the split formula even when the row stores a different watt value", () => {
    const tweaked = { ...byDate("2026-11-30"), watts: 9999 };
    const point = efficiencyPoint(tweaked);
    const split = 155.4;
    assert.equal(point?.wattsExact, CONCEPT2_WATTS_FACTOR / (split / 500) ** 3);
    assert.notEqual(Math.round(point!.wattsExact), 9999);
  });

  it("does not invent aerobic efficiency when Apple Health HR is missing", () => {
    const early = byDate("2026-05-05");
    assert.equal(early.avgHr, null);
    assert.equal(efficiencyPoint(early), null);
    assert.equal(calorieSource(early), "pm5");
    assert.ok((early.calories ?? 0) > 0);
  });

  it("shows the same intermediates the page plugs into the watts formula", () => {
    const steps = wattsBreakdown(155.4);
    assert.ok(steps);
    assert.equal(steps.per500, 155.4 / 500);
    assert.equal(steps.cubed, (155.4 / 500) ** 3);
    assert.equal(steps.wattsExact, CONCEPT2_WATTS_FACTOR / steps.cubed);
  });
});

describe("linked sessions from the log", () => {
  it("links only rows that carry an average heart rate, oldest first", () => {
    const points = linkedPoints(log);
    assert.ok(points.length >= 6);
    assert.deepEqual(
      points.map((p) => p.sessionDate),
      [...points.map((p) => p.sessionDate)].sort(),
    );
    assert.equal(points[0].sessionDate, "2026-09-15");
    assert.ok(points.every((p) => p.avgHr > 0));
    assert.ok(!points.some((p) => p.sessionDate <= "2026-09-09"));
    for (const workout of log) {
      const linked = workout.avgHr != null && workout.avgHr > 0;
      assert.equal(linkedPoints([workout]).length, linked ? 1 : 0);
      if (workout.calories == null) {
        assert.equal(calorieSource(workout), "missing");
      } else {
        assert.equal(calorieSource(workout), linked ? "apple-health" : "pm5");
      }
    }
  });

  it("compares the first three linked sessions with the latest three", () => {
    const points = linkedPoints(log);
    const report = progression(points);
    assert.ok(report);
    assert.deepEqual(
      report.early.points.map((p) => p.sessionDate),
      points.slice(0, 3).map((p) => p.sessionDate),
    );
    assert.deepEqual(
      report.recent.points.map((p) => p.sessionDate),
      points.slice(-3).map((p) => p.sessionDate),
    );
    const mean = (xs: number[]) => xs.reduce((s, n) => s + n, 0) / xs.length;
    const early = mean(report.early.points.map((p) => p.wattsPerBpm));
    const recent = mean(report.recent.points.map((p) => p.wattsPerBpm));
    assert.equal(report.early.average.wattsPerBpm, early);
    assert.equal(report.recent.average.wattsPerBpm, recent);
    assert.equal(report.change.wattsPerBpmPct, ((recent - early) / early) * 100);
    const earlyBeat = mean(report.early.points.map((p) => p.metersPerBeat));
    const recentBeat = mean(report.recent.points.map((p) => p.metersPerBeat));
    assert.equal(report.change.metersPerBeatPct, ((recentBeat - earlyBeat) / earlyBeat) * 100);
    if (points.length >= 6) {
      const overlap = report.early.points.filter((p) =>
        report.recent.points.some((r) => r.slug === p.slug),
      );
      assert.equal(overlap.length, 0);
    }
  });

  it("scores a session against the mean of every linked session", () => {
    const early = sessionAgainstCohort(byDate("2026-05-05"), log);
    assert.equal(early.linked, false);
    assert.equal(early.point, null);
    assert.equal(early.calorieSource, "pm5");
    assert.equal(early.cohort?.count, linkedPoints(log).length);
    assert.equal(early.deltaWattsPerBpm, null);

    const latest = sessionAgainstCohort(byDate("2026-11-30"), log);
    assert.equal(latest.linked, true);
    assert.equal(latest.calorieSource, "apple-health");
    const mean =
      linkedPoints(log).reduce((s, p) => s + p.wattsPerBpm, 0) / linkedPoints(log).length;
    assert.equal(latest.deltaWattsPerBpm, latest.point!.wattsPerBpm - mean);
    assert.equal(latest.pctWattsPerBpm, ((latest.point!.wattsPerBpm - mean) / mean) * 100);
  });
});
