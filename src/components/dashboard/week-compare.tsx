import { useMemo } from "react";
import { motion } from "motion/react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAthleteData, type AthleteRun } from "@/hooks/use-athlete";

const tooltipStyle = {
  background: "var(--color-popover)",
  border: "1px solid var(--color-border)",
  borderRadius: 12,
  fontSize: 12,
};

const WEEK = 7 * 86_400_000;

function mondayOf(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

interface WeekStats {
  km: number;
  sessions: number;
  hours: number;
  elevation: number;
  paceMinKm: number | null;
  hr: number | null;
  load: number;
}

function stats(runs: AthleteRun[]): WeekStats {
  const km = runs.reduce((s, r) => s + r.distanceM / 1000, 0);
  const sec = runs.reduce((s, r) => s + r.movingTimeS, 0);
  const hrRuns = runs.filter((r) => r.avgHr && r.movingTimeS > 0);
  const hrTime = hrRuns.reduce((s, r) => s + r.movingTimeS, 0);
  return {
    km,
    sessions: runs.length,
    hours: sec / 3600,
    elevation: runs.reduce((s, r) => s + r.elevationM, 0),
    paceMinKm: km > 0 ? sec / km / 60 : null,
    hr: hrTime > 0 ? hrRuns.reduce((s, r) => s + (r.avgHr as number) * r.movingTimeS, 0) / hrTime : null,
    load: Math.round(runs.reduce((s, r) => s + (r.sufferScore && r.sufferScore > 0 ? r.sufferScore : r.movingTimeS / 60), 0)),
  };
}

function fmtPace(v: number): string {
  const m = Math.floor(v);
  const s = Math.round((v - m) * 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, "0")}`;
}
function fmtNum(v: number): string {
  return v % 1 === 0 ? String(v) : v.toFixed(1).replace(".", ",");
}
const dayFmt = (d: Date) => d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });

/** Comparativa semana actual vs semana anterior, calculada con tus actividades reales. */
export function WeekComparison({ className }: { className?: string }) {
  const { runs, loading } = useAthleteData();

  const model = useMemo(() => {
    const start = mondayOf(new Date()).getTime();
    const inWeek = (i: number) =>
      runs.filter((r) => {
        const t = new Date(r.date).getTime();
        return t >= start - i * WEEK && t < start - i * WEEK + WEEK;
      });
    const cur = stats(inWeek(0));
    const prev = stats(inWeek(1));
    const chart = Array.from({ length: 8 }, (_, k) => {
      const i = 7 - k;
      return {
        semana: i === 0 ? "Actual" : `S-${i}`,
        km: Number(stats(inWeek(i)).km.toFixed(1)),
        prev: Number(stats(inWeek(i + 1)).km.toFixed(1)),
      };
    });
    return { cur, prev, chart, start: new Date(start) };
  }, [runs]);

  const { cur, prev } = model;
  const metrics: { key: string; now: number | null; prev: number | null; unit: string; better: "up" | "down"; pace?: boolean }[] = [
    { key: "Distancia", now: cur.km, prev: prev.km, unit: "km", better: "up" },
    { key: "Sesiones", now: cur.sessions, prev: prev.sessions, unit: "", better: "up" },
    { key: "Tiempo", now: cur.hours, prev: prev.hours, unit: "h", better: "up" },
    { key: "Desnivel", now: cur.elevation, prev: prev.elevation, unit: "m", better: "up" },
    { key: "Ritmo medio", now: cur.paceMinKm, prev: prev.paceMinKm, unit: "min/km", better: "down", pace: true },
    { key: "FC media", now: cur.hr, prev: prev.hr, unit: "bpm", better: "down" },
    { key: "Carga", now: cur.load, prev: prev.load, unit: "", better: "up" },
  ];

  const hasAny = runs.length > 0;
  const prevStart = new Date(model.start.getTime() - WEEK);
  const prevEnd = new Date(model.start.getTime() - 86_400_000);
  const curEnd = new Date(model.start.getTime() + 6 * 86_400_000);

  const kmDiff = cur.km - prev.km;
  const summary = !hasAny
    ? null
    : prev.sessions === 0 && cur.sessions === 0
      ? "Sin actividades registradas en estas dos semanas."
      : `Llevas ${fmtNum(Math.abs(Number(kmDiff.toFixed(1))))} km ${kmDiff >= 0 ? "más" : "menos"} que la semana pasada en ${cur.sessions} ${cur.sessions === 1 ? "sesión" : "sesiones"} (la semana pasada: ${prev.sessions}). La semana actual aún no ha terminado.`;

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className={`surface-panel p-5 ${className ?? ""}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">Esta semana vs semana pasada</h2>
        <span className="text-xs text-muted-foreground">
          {dayFmt(model.start)} – {dayFmt(curEnd)} · vs {dayFmt(prevStart)} – {dayFmt(prevEnd)}
        </span>
      </header>

      {loading ? (
        <p className="mt-4 text-xs text-muted-foreground">Cargando…</p>
      ) : !hasAny ? (
        <p className="mt-4 rounded-2xl border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
          Todavía no hay actividades. Conecta Strava en Perfil para ver tu comparativa.
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((m) => {
              const has = m.now != null && m.prev != null;
              const diff = has ? (m.now as number) - (m.prev as number) : 0;
              const pct = has && (m.prev as number) !== 0 ? (diff / (m.prev as number)) * 100 : 0;
              const positive = m.better === "up" ? diff > 0 : diff < 0;
              const flat = !has || Math.abs(pct) < 0.5;
              const Icon = flat ? ArrowRight : diff > 0 ? ArrowUpRight : ArrowDownRight;
              const show = (v: number | null) => (v == null ? "—" : m.pace ? fmtPace(v) : fmtNum(Number(v.toFixed(1))));
              return (
                <div key={m.key} className="rounded-2xl border border-border p-4">
                  <p className="text-xs text-muted-foreground">{m.key}</p>
                  <p className="mt-1.5 font-display text-xl font-semibold">
                    {show(m.now)}
                    {m.unit && m.now != null && <span className="ml-1 text-xs font-normal text-muted-foreground">{m.unit}</span>}
                  </p>
                  <p className={`mt-1 flex items-center gap-1 text-[11px] ${flat ? "text-muted-foreground" : positive ? "text-primary" : "text-destructive"}`}>
                    <Icon className="size-3" />
                    {!has ? "sin datos para comparar" : flat ? "sin cambios" : `${pct > 0 ? "+" : ""}${pct.toFixed(1)} %`}
                    <span className="text-muted-foreground">· antes {show(m.prev)}</span>
                  </p>
                </div>
              );
            })}
          </div>

          <div className="mt-5 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={model.chart} barGap={2}>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="semana" stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={34} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--color-secondary)" }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar name="Semana anterior (km)" dataKey="prev" radius={[6, 6, 0, 0]} fill="var(--color-secondary)" barSize={14} />
                <Bar name="Semana (km)" dataKey="km" radius={[6, 6, 0, 0]} fill="var(--color-primary)" barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {summary && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{summary}</p>}
        </>
      )}
    </motion.section>
  );
}
