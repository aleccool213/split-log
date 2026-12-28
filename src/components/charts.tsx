import { useMemo } from "react";
import { OmTimeSeriesChart, type ChartSeries } from "@omarchy/ui/react";
import { formatRatio, type EfficiencyPoint } from "@/lib/efficiency";
import { formatDate, formatMetersFull, formatSplit } from "@/lib/format";
import type { WeeklyPoint, Workout } from "@/lib/workouts";
import { inferredSplit } from "@/lib/workouts";

// The drawing, axes, crosshair and table view come from OmTimeSeriesChart;
// these only turn workouts into series and say how a point should read.

function weekLabel(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}`;
}

function byDate(workouts: Workout[]): Workout[] {
  return [...workouts].sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
}

export function WeeklyVolumeChart({ weekly }: { weekly: WeeklyPoint[] }) {
  const series = useMemo<ChartSeries[]>(
    () => [
      {
        key: "volume",
        label: "Volume",
        points: weekly.map((w) => ({
          label: weekLabel(w.weekStart),
          value: w.meters,
          tip: `${formatMetersFull(w.meters)} · ${w.sessions} session${w.sessions === 1 ? "" : "s"}`,
        })),
      },
    ],
    [weekly],
  );
  return (
    <OmTimeSeriesChart
      title="Weekly volume"
      unit="meters, Monday weeks"
      kind="bar"
      format="k"
      series={series}
    />
  );
}

export function SplitTrendChart({ workouts }: { workouts: Workout[] }) {
  const series = useMemo<ChartSeries[]>(() => {
    const points = byDate(workouts)
      .filter((w) => w.distanceM >= 2000)
      .map((w) => ({ w, split: inferredSplit(w) }))
      .filter((d): d is { w: Workout; split: number } => d.split != null)
      .map(({ w, split }) => ({
        label: w.sessionDate.slice(5),
        value: Math.round(split * 10) / 10,
        tip: `${formatSplit(split)} /500m · ${w.description}`,
      }));
    return [{ key: "split", label: "Split", points }];
  }, [workouts]);
  return (
    <OmTimeSeriesChart
      title="Split trend"
      unit="/500m, pieces 2k and up"
      note="Lower is faster, so the axis runs fast at the top."
      kind="line"
      format="clock"
      reverseY
      markers
      series={series}
    />
  );
}

export function DistanceChart({ workouts }: { workouts: Workout[] }) {
  const series = useMemo<ChartSeries[]>(
    () => [
      {
        key: "distance",
        label: "Distance",
        points: byDate(workouts).map((w) => ({
          label: w.sessionDate.slice(5),
          value: w.distanceM,
          tip: `${formatMetersFull(w.distanceM)} · ${formatDate(w.sessionDate)}`,
        })),
      },
    ],
    [workouts],
  );
  return (
    <OmTimeSeriesChart
      title="Distance per session"
      unit="meters, every logged row"
      kind="area"
      format="k"
      // This chart spans the full board, so a wider viewBox keeps its axis
      // text the same size as the half-width charts beside it.
      width={1040}
      height={240}
      series={series}
    />
  );
}

function dateTick(iso: string): string {
  return iso.slice(5);
}

/** Linked sessions only. Values are the live efficiency points, not a stored series. */
export function EfficiencyCharts({ points }: { points: EfficiencyPoint[] }) {
  const efficiency = useMemo<ChartSeries[]>(
    () => [
      {
        key: "wPerBpm",
        label: "W/bpm",
        points: points.map((p) => ({
          label: dateTick(p.sessionDate),
          value: p.wattsPerBpm,
          tip: `${formatRatio(p.wattsPerBpm)} W/bpm · ${formatDate(p.sessionDate)} · ${p.avgHr} bpm`,
        })),
      },
    ],
    [points],
  );
  const pace = useMemo<ChartSeries[]>(
    () => [
      {
        key: "pace",
        label: "Pace",
        points: points.map((p) => ({
          label: dateTick(p.sessionDate),
          value: Math.round(p.splitSeconds * 10) / 10,
          tip: `${formatSplit(p.splitSeconds)} /500m · ${p.wattsRounded} W`,
        })),
      },
    ],
    [points],
  );
  const watts = useMemo<ChartSeries[]>(
    () => [
      {
        key: "watts",
        label: "Watts",
        points: points.map((p) => ({
          label: dateTick(p.sessionDate),
          value: p.wattsExact,
          tip: `${formatRatio(p.wattsExact, 2)} W · ${formatSplit(p.splitSeconds)} /500m`,
        })),
      },
    ],
    [points],
  );
  const heart = useMemo<ChartSeries[]>(
    () => [
      {
        key: "hr",
        label: "Avg HR",
        points: points.map((p) => ({
          label: dateTick(p.sessionDate),
          value: p.avgHr,
          tip: `${p.avgHr} bpm · ${formatDate(p.sessionDate)}`,
        })),
      },
    ],
    [points],
  );

  return (
    <div className="flex flex-col gap-4">
      <OmTimeSeriesChart
        title="Aerobic efficiency"
        unit="watts per bpm, linked sessions"
        kind="line"
        format="fixed2"
        markers
        series={efficiency}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <OmTimeSeriesChart
          title="Pace"
          unit="/500m"
          note="Lower is faster, so the axis runs fast at the top."
          kind="line"
          format="clock"
          reverseY
          markers
          series={pace}
        />
        <OmTimeSeriesChart
          title="Watts"
          unit="from the /500m split"
          kind="line"
          format="fixed1"
          markers
          series={watts}
        />
      </div>
      <OmTimeSeriesChart
        title="Average heart rate"
        unit="bpm, Apple Health"
        kind="line"
        format="int"
        markers
        series={heart}
      />
    </div>
  );
}
