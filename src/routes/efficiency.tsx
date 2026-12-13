import { useMemo, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { EfficiencyCharts } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  averageEfficiency,
  beatBreakdown,
  COMPARISON_WINDOW,
  comparisonSentence,
  calorieSource,
  CONCEPT2_WATTS_FACTOR,
  formatExact,
  formatRatio,
  formatSignedPct,
  isAppleHealthLinked,
  linkedPoints,
  progression,
  wattsBreakdown,
  type EfficiencyPoint,
  type Progression,
} from "@/lib/efficiency";
import { formatDate, formatMetersFull, formatSplit, formatWorkTime } from "@/lib/format";
import { getDashboard } from "@/lib/workouts.functions";
import { cn } from "@/lib/utils";

type EfficiencySearch = { session?: string };

function readEfficiencySearch(search: Record<string, unknown>): EfficiencySearch {
  const session = search.session;
  if (typeof session === "string" && /^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(session)) {
    return { session };
  }
  return {};
}

export const Route = createFileRoute("/efficiency")({
  validateSearch: readEfficiencySearch,
  loader: () => getDashboard(),
  head: () => ({
    meta: [
      { title: "Aerobic efficiency — Split Log" },
      {
        name: "description",
        content:
          "How Concept2 pace and Apple Health heart rate become watts per bpm and meters per beat.",
      },
    ],
  }),
  component: EfficiencyPage,
});

function EfficiencyPage() {
  const { workouts } = Route.useLoaderData();
  const { session } = Route.useSearch();
  const navigate = Route.useNavigate();
  const points = useMemo(() => linkedPoints(workouts), [workouts]);
  const report = useMemo(() => progression(points), [points]);
  const cohort = useMemo(() => averageEfficiency(points), [points]);
  const unlinked = workouts.filter((w) => !isAppleHealthLinked(w)).length;
  const pm5Calories = workouts.filter((w) => calorieSource(w) === "pm5").length;
  const selected = points.find((p) => p.slug === session) ?? points[points.length - 1] ?? null;

  return (
    <AppShell>
      <div className="stagger-in flex flex-col gap-6">
        <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
              Apple Health × Concept2
            </p>
            <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight sm:text-5xl">
              Aerobic efficiency
            </h1>
            <p className="mt-2 max-w-2xl text-muted">
              Watts per heartbeat, computed live from the log. Concept2 supplies the pace, distance,
              and work time. Apple Health supplies the average heart rate. Nothing on this page is a
              pasted result.
            </p>
          </div>
          {points.length > 0 && selected && (
            <div className="flex w-full flex-col gap-1 sm:max-w-xs">
              <label
                htmlFor="efficiency-session"
                className="text-xs font-medium uppercase tracking-[0.16em] text-muted"
              >
                Worked example
              </label>
              <select
                id="efficiency-session"
                value={selected.slug}
                onChange={(event) => {
                  void navigate({ search: { session: event.target.value }, replace: true });
                }}
                className="h-10 w-full rounded-none border border-border bg-bg-elevated px-3 text-sm text-fg focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
              >
                {points.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {formatDate(p.sessionDate)} · {formatSplit(p.splitSeconds)} · {p.avgHr} bpm
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        <p className="text-sm text-muted">
          {workouts.length} logged row{workouts.length === 1 ? "" : "s"}. {points.length}{" "}
          {points.length === 1 ? "has" : "have"} an Apple Health average heart rate and{" "}
          {points.length === 1 ? "is" : "are"} in the averages below.
          {unlinked > 0
            ? ` ${unlinked} ${unlinked === 1 ? "row has" : "rows have"} no heart rate, so ${unlinked === 1 ? "it stays" : "they stay"} out of the ratios.`
            : ""}
          {pm5Calories > 0
            ? ` ${pm5Calories} ${pm5Calories === 1 ? "row’s calories come" : "rows’ calories come"} from the PM5, not the watch.`
            : ""}
        </p>

        {selected ? (
          <>
            <SourceMerge point={selected} />
            <FormulaCard point={selected} />
            {report && cohort && <ProgressCard report={report} />}
            <EfficiencyCharts points={points} />
            <BreakdownTable points={points} selectedSlug={selected.slug} />
            {cohort && (
              <p className="text-sm text-muted">
                Across all {cohort.count} linked sessions the mean is{" "}
                {formatRatio(cohort.wattsPerBpm)} W/bpm and {formatRatio(cohort.metersPerBeat)}{" "}
                m/beat.{" "}
                {comparisonSentence(
                  ((selected.wattsPerBpm - cohort.wattsPerBpm) / cohort.wattsPerBpm) * 100,
                  cohort.wattsPerBpm,
                  "W/bpm",
                )}
              </p>
            )}
          </>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>No linked heart rate yet</CardTitle>
              <CardDescription>
                Aerobic efficiency needs an Apple Health average heart rate on the row.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-3 text-sm text-muted">
              <p>
                Watts = {CONCEPT2_WATTS_FACTOR.toFixed(2)} / (split_seconds / 500)³, then that watts
                figure divided by average heart rate. Sessions without a heart rate stay on the PM5
                side of the log.
              </p>
              <Button asChild variant="outline" size="sm">
                <Link to="/history">Open the logbook</Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}

function SourceMerge({ point }: { point: EfficiencyPoint }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>Where the numbers come from</CardDescription>
        <CardTitle>Two monitors, one ratio</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr]">
          <FlowBox kicker="Concept2 PM5" mark="pm5" title="Work">
            <FlowLine label="Pace" value={`${formatSplit(point.splitSeconds)} /500m`} />
            <FlowLine label="Distance" value={formatMetersFull(point.distanceM)} />
            <FlowLine label="Work time" value={formatWorkTime(point.workSeconds)} />
          </FlowBox>
          <p className="self-center text-center text-sm text-muted" aria-hidden>
            +
          </p>
          <FlowBox kicker="Apple Health · Apple Watch" mark="apple" title="Heart rate">
            <FlowLine label="Avg HR" value={`${point.avgHr} bpm`} />
            <FlowLine
              label="Active calories"
              value={point.calories == null ? "—" : `${point.calories} kcal`}
            />
            <p className="text-xs text-muted">
              Active calories are stored with the session. They are not a term in either ratio.
            </p>
          </FlowBox>
        </div>
        <p className="text-center text-sm text-muted" aria-hidden>
          ↓
        </p>
        <FlowBox kicker="Derived on this page" mark="merged" title="Aerobic efficiency">
          <FlowLine label="Watts per bpm" value={`${formatRatio(point.wattsPerBpm)} W/bpm`} />
          <FlowLine label="Meters per beat" value={`${formatRatio(point.metersPerBeat)} m`} />
          <p className="text-xs text-muted">
            Watts = {CONCEPT2_WATTS_FACTOR.toFixed(2)} / (split / 500)³, then ÷ avg HR. Meters per
            beat = (distance / work minutes) / avg HR.
          </p>
        </FlowBox>
      </CardContent>
    </Card>
  );
}

function FormulaCard({ point }: { point: EfficiencyPoint }) {
  const watts = wattsBreakdown(point.splitSeconds);
  const beats = beatBreakdown(point.distanceM, point.workSeconds, point.avgHr);
  if (!watts || !beats) return null;
  const factor = CONCEPT2_WATTS_FACTOR.toFixed(2);

  return (
    <Card>
      <CardHeader>
        <CardDescription>
          {formatDate(point.sessionDate)} · {point.description}
        </CardDescription>
        <CardTitle>Formula, with this session plugged in</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ul className="flex flex-col gap-1 text-sm">
          <li>Watts = {factor} / (split_seconds / 500)³</li>
          <li>Aerobic efficiency (W/bpm) = Watts / Avg HR</li>
          <li>Meters per heartbeat = (Distance / Work Minutes) / Avg HR</li>
        </ul>
        <p className="text-sm text-muted">
          Work time is the loader’s rounded seconds — {formatWorkTime(point.workSeconds)} — the same
          value the rest of the board uses. The ratios keep unrounded watts; the session page shows{" "}
          {point.wattsRounded} W.
        </p>
        <ol className="flex flex-col gap-4">
          <Step title="Concept2 watts from the /500m split">
            <Calc>
              {`Watts = ${factor} / (${formatExact(watts.splitSeconds)} / 500)³
= ${factor} / (${formatExact(watts.per500)})³
= ${factor} / ${formatExact(watts.cubed)}
= ${formatExact(watts.wattsExact)} W`}
            </Calc>
          </Step>
          <Step title="Aerobic efficiency, watts per bpm">
            <Calc>
              {`Watts / Avg HR = ${formatExact(watts.wattsExact)} / ${point.avgHr}
= ${formatExact(point.wattsPerBpm)} W/bpm`}
            </Calc>
          </Step>
          <Step title="Meters per heartbeat">
            <Calc>
              {`Work minutes = ${point.workSeconds} / 60 = ${formatExact(beats.workMinutes)}
Meters per minute = ${point.distanceM} / ${formatExact(beats.workMinutes)} = ${formatExact(beats.metersPerMinute)}
Meters per beat = ${formatExact(beats.metersPerMinute)} / ${point.avgHr} = ${formatExact(beats.metersPerBeat)}`}
            </Calc>
          </Step>
        </ol>
      </CardContent>
    </Card>
  );
}

function ProgressCard({ report }: { report: Progression }) {
  const earlyDates = windowLabel(report.early.points);
  const recentDates = windowLabel(report.recent.points);
  const overlap = report.early.points.some((p) =>
    report.recent.points.some((r) => r.slug === p.slug),
  );
  const rows = [
    {
      label: "Watts per bpm",
      early: formatRatio(report.early.average.wattsPerBpm),
      recent: formatRatio(report.recent.average.wattsPerBpm),
      change: formatSignedPct(report.change.wattsPerBpmPct),
    },
    {
      label: "Meters per beat",
      early: formatRatio(report.early.average.metersPerBeat),
      recent: formatRatio(report.recent.average.metersPerBeat),
      change: formatSignedPct(report.change.metersPerBeatPct),
    },
    {
      label: "Watts",
      early: formatRatio(report.early.average.wattsExact, 1),
      recent: formatRatio(report.recent.average.wattsExact, 1),
      change: formatSignedPct(report.change.wattsExactPct),
    },
    {
      label: "Pace",
      early: formatSplit(report.early.average.splitSeconds),
      recent: formatSplit(report.recent.average.splitSeconds),
      change: paceChange(report.change.splitSecondsPct),
    },
    {
      label: "Avg HR",
      early: `${formatRatio(report.early.average.avgHr, 1)} bpm`,
      recent: `${formatRatio(report.recent.average.avgHr, 1)} bpm`,
      change: formatSignedPct(report.change.avgHrPct),
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardDescription>Early vs recent</CardDescription>
        <CardTitle>
          First {report.early.points.length} linked sessions vs latest {report.recent.points.length}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {earlyDates} against {recentDates}. Each average is the arithmetic mean. Percent change is
          (latest − first) / first. A negative pace change is faster.
        </p>
        {overlap && (
          <p className="text-sm text-muted">
            These windows overlap because fewer than {COMPARISON_WINDOW * 2} sessions are linked.
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <caption className="sr-only">
              Average of the first linked sessions compared with the latest linked sessions
            </caption>
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-[0.14em] text-muted">
                <th className="py-2 pr-3 font-medium">Metric</th>
                <th className="py-2 pr-3 text-right font-medium">
                  First {report.early.points.length}
                </th>
                <th className="py-2 pr-3 text-right font-medium">
                  Latest {report.recent.points.length}
                </th>
                <th className="py-2 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-border">
                  <th className="py-2 pr-3 text-left font-medium">{row.label}</th>
                  <td className="py-2 pr-3 text-right tabular text-muted">{row.early}</td>
                  <td className="py-2 pr-3 text-right tabular">{row.recent}</td>
                  <td className="py-2 text-right tabular">{row.change}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="flex flex-col gap-1 text-sm text-muted">
          <li>
            First {report.early.points.length}: {sessionLinks(report.early.points)}
          </li>
          <li>
            Latest {report.recent.points.length}: {sessionLinks(report.recent.points)}
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}

function BreakdownTable({
  points,
  selectedSlug,
}: {
  points: EfficiencyPoint[];
  selectedSlug: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Every linked session</CardTitle>
        <CardDescription>
          Inputs from the log and the outputs of the two formulas. The highlighted row is the worked
          example.
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <caption className="sr-only">
            Linked sessions with pace, distance, work time, heart rate, calories, watts, watts per
            bpm, and meters per beat
          </caption>
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-[0.14em] text-muted">
              <th className="py-2 pr-3 font-medium">Date</th>
              <th className="py-2 pr-3 text-right font-medium">Pace</th>
              <th className="py-2 pr-3 text-right font-medium">Meters</th>
              <th className="py-2 pr-3 text-right font-medium">Work</th>
              <th className="py-2 pr-3 text-right font-medium">Minutes</th>
              <th className="py-2 pr-3 text-right font-medium">Avg HR</th>
              <th className="py-2 pr-3 text-right font-medium">kcal</th>
              <th className="py-2 pr-3 text-right font-medium">Watts</th>
              <th className="py-2 pr-3 text-right font-medium">W/bpm</th>
              <th className="py-2 text-right font-medium">m/beat</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => {
              const selected = p.slug === selectedSlug;
              return (
                <tr
                  key={p.slug}
                  className={cn("border-b border-border", selected && "bg-surface")}
                  aria-current={selected ? "true" : undefined}
                >
                  <td className="py-2 pr-3">
                    <Link
                      to="/session/$slug"
                      params={{ slug: p.slug }}
                      className="underline-offset-4 hover:underline"
                    >
                      {formatDate(p.sessionDate)}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 text-right tabular">{formatSplit(p.splitSeconds)}</td>
                  <td className="py-2 pr-3 text-right tabular">
                    {p.distanceM.toLocaleString("en-CA")}
                  </td>
                  <td className="py-2 pr-3 text-right tabular">{formatWorkTime(p.workSeconds)}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatRatio(p.workMinutes, 2)}</td>
                  <td className="py-2 pr-3 text-right tabular">{p.avgHr}</td>
                  <td className="py-2 pr-3 text-right tabular">{p.calories ?? "—"}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatRatio(p.wattsExact, 2)}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatRatio(p.wattsPerBpm)}</td>
                  <td className="py-2 text-right tabular">{formatRatio(p.metersPerBeat)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function FlowBox({
  kicker,
  title,
  mark,
  children,
}: {
  kicker: string;
  title: string;
  mark: "pm5" | "apple" | "merged";
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-2 border p-4",
        mark === "apple" && "border-primary/50",
        mark === "merged" && "border-fg",
        mark === "pm5" && "border-border",
      )}
    >
      <p className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-muted">
        <span className={cn("size-2", mark === "apple" ? "bg-primary" : "bg-fg")} aria-hidden />
        {kicker}
      </p>
      <p className="font-display text-lg font-semibold">{title}</p>
      {children}
    </section>
  );
}

function FlowLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted">{label}</span>
      <span className="tabular font-medium">{value}</span>
    </p>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-2">
      <p className="text-sm font-medium">{title}</p>
      {children}
    </li>
  );
}

function Calc({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto border border-border bg-surface p-3 text-sm leading-relaxed">
      {children}
    </pre>
  );
}

function windowLabel(points: EfficiencyPoint[]): string {
  if (points.length === 0) return "—";
  const first = formatDate(points[0].sessionDate);
  const last = formatDate(points[points.length - 1].sessionDate);
  return first === last ? first : `${first} – ${last}`;
}

function sessionLinks(points: EfficiencyPoint[]) {
  return points.map((p, i) => (
    <span key={p.slug}>
      {i > 0 ? ", " : null}
      <Link
        to="/session/$slug"
        params={{ slug: p.slug }}
        className="underline-offset-4 hover:underline"
      >
        {formatDate(p.sessionDate)}
      </Link>
    </span>
  ));
}

function paceChange(pct: number): string {
  const signed = formatSignedPct(pct);
  if (Math.abs(pct) < 0.05) return signed;
  return `${signed} (${pct < 0 ? "faster" : "slower"})`;
}
