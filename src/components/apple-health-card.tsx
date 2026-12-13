import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { OmStat, OmStatGrid } from "@omarchy/ui/react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { comparisonSentence, formatRatio, type SessionHealth } from "@/lib/efficiency";
import { formatMetersFull, formatSplit, formatWorkTime } from "@/lib/format";
import { inferredSplit, inferredWatts, type Workout } from "@/lib/workouts";
import { cn } from "@/lib/utils";

export function AppleHealthCard({ workout, health }: { workout: Workout; health: SessionHealth }) {
  const split = inferredSplit(workout);
  const watts = inferredWatts(workout);
  const point = health.point;
  const exampleSearch = point ? { session: point.slug } : {};

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardDescription>Apple Health</CardDescription>
          <CardTitle>Heart rate and aerobic efficiency</CardTitle>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/efficiency" search={exampleSearch}>
            How it’s calculated
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid gap-3 lg:grid-cols-2">
          <SourcePanel kind="pm5">
            <div className="grid grid-cols-2 gap-3">
              <Metric label="Work time" value={formatWorkTime(workout.workSeconds)} />
              <Metric label="Distance" value={formatMetersFull(workout.distanceM)} />
              <Metric label="Pace" value={formatSplit(split)} note="/500m" />
              <Metric
                label="Stroke rate"
                value={workout.strokeRate == null ? "—" : `${workout.strokeRate} spm`}
              />
              <Metric
                label="Watts"
                value={watts == null ? "—" : `${watts} W`}
                note="From the /500m split"
              />
              {health.calorieSource === "pm5" && workout.calories != null && (
                <Metric
                  label="Calories"
                  value={`${workout.calories} kcal`}
                  note="From the PM5, not Apple Health"
                />
              )}
            </div>
            {/split/i.test(workout.notes) && (
              <p className="text-xs text-muted">
                Five-minute splits from the monitor are on the pacing chart.
              </p>
            )}
          </SourcePanel>

          <SourcePanel kind="apple" muted={!health.linked}>
            {health.linked ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Metric
                    label="Avg HR"
                    value={workout.avgHr == null ? "—" : `${workout.avgHr} bpm`}
                    note="Apple Watch"
                  />
                  <Metric
                    label="Active calories"
                    value={
                      health.calorieSource === "apple-health" && workout.calories != null
                        ? `${workout.calories} kcal`
                        : "—"
                    }
                    note={
                      health.calorieSource === "apple-health"
                        ? "Apple Fitness+"
                        : "Not in the Apple Health backfill"
                    }
                  />
                </div>
                <p className="mt-auto text-xs text-muted">
                  Heart rate and active calories come from Apple Health, not the PM5.
                </p>
              </>
            ) : (
              <div className="flex flex-col gap-2 text-sm">
                <p>Apple Health heart rate isn’t linked for this session.</p>
                <p className="text-muted">
                  {health.calorieSource === "pm5" && workout.calories != null
                    ? `${workout.calories} kcal were recorded by the Concept2 PM5. They are not Apple Watch active calories.`
                    : "There is no Apple Watch heart rate or active-calorie reading on this row."}{" "}
                  Watts per bpm and meters per beat need an average heart rate, so those stay blank.
                </p>
                {health.cohort && (
                  <p className="text-muted">
                    {health.cohort.count} other session
                    {health.cohort.count === 1 ? " has" : "s have"} a linked heart rate.
                  </p>
                )}
              </div>
            )}
          </SourcePanel>
        </div>

        {point && health.cohort ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted">
                Merged · aerobic efficiency
              </p>
              <p className="mt-1 text-sm text-muted">
                PM5 watts from the /500m split, divided by the Apple Health average heart rate. The
                average is every linked session, including this one.
              </p>
            </div>
            <OmStatGrid cols={2}>
              <OmStat label="Watts per bpm" value={formatRatio(point.wattsPerBpm)} unit="W/bpm">
                <p className="mt-1 text-xs text-muted">
                  {comparisonSentence(health.pctWattsPerBpm, health.cohort.wattsPerBpm, "W/bpm")}
                </p>
              </OmStat>
              <OmStat label="Per beat" value={formatRatio(point.metersPerBeat)} unit="m">
                <p className="mt-1 text-xs text-muted">
                  {comparisonSentence(
                    health.pctMetersPerBeat,
                    health.cohort.metersPerBeat,
                    "m/beat",
                  )}
                </p>
              </OmStat>
            </OmStatGrid>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function SourcePanel({
  kind,
  muted = false,
  children,
}: {
  kind: "pm5" | "apple";
  muted?: boolean;
  children: ReactNode;
}) {
  const apple = kind === "apple";
  return (
    <section
      className={cn(
        "flex h-full flex-col gap-3 border p-4",
        apple && !muted && "border-primary/50",
        apple && muted && "border-dashed border-border",
        !apple && "border-border",
      )}
    >
      <p className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-muted">
        <span className={cn("size-2", apple ? "bg-primary" : "bg-fg")} aria-hidden />
        {apple ? "Apple Health · Apple Watch" : "Concept2 PM5"}
      </p>
      {children}
    </section>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className="font-medium tabular">{value}</p>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </div>
  );
}
