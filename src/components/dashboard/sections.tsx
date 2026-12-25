import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { useActivities } from "@/hooks/use-activities";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import {
  
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Bell,
  Calculator,
  CalendarRange,
  Check,
  Flag,
  Globe,
  HeartPulse,
  Lock,
  Moon,
  Mountain,
  Ruler,
  Target,
  Timer,
  Trophy,
  Zap,
} from "lucide-react";
import { WeekComparison } from "@/components/dashboard/week-compare";
import { StravaConnect } from "@/components/dashboard/strava-connect";
import { Locked, usePlanTier } from "@/components/dashboard/plan";
import { PlanGenerator } from "@/components/dashboard/plan-generator";


const tooltipStyle = {
  background: "var(--color-popover)",
  border: "1px solid var(--color-border)",
  borderRadius: 12,
  fontSize: 12,
};

/* ------------------------- Modelo y utilidades de datos ------------------------- */

type RawActivity = Record<string, unknown>;

interface Activity {
  id: string;
  title: string;
  date: string;
  distance: string;
  distanceKm: number;
  pace: string;
  hr: number | string | null;
  movingTime: number | string | null;
  elevation: number | string | null;
  effort: string | null;
  raw?: RawActivity | null;
}

const MONTH_LABELS = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

/** Convierte cualquier valor a número seguro (0 si no es válido). */
function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/** Lee un campo de la fila original de Supabase. */
function rawField(activity: Activity, key: string): unknown {
  const raw = activity.raw;
  if (raw && typeof raw === "object") return (raw as RawActivity)[key];
  return undefined;
}

/** Duración en segundos (acepta segundos o "h:mm:ss" / "mm:ss"). */
function toSeconds(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.includes(":")) {
    const parts = value.split(":").map((p) => Number(p));
    if (parts.some((p) => !Number.isFinite(p))) return 0;
    return parts.reduce((acc, p) => acc * 60 + p, 0);
  }
  return toNumber(value);
}

function activityDate(activity: Activity): Date | null {
  const started = rawField(activity, "started_at");
  const candidates: unknown[] = [started, activity.date];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim() !== "") {
      const d = new Date(candidate);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return null;
}

function activityKm(activity: Activity): number {
  const direct = toNumber(activity.distanceKm);
  if (direct > 0) return direct;
  return toNumber(rawField(activity, "distance_m")) / 1000;
}

function activityElevation(activity: Activity): number {
  const direct = toNumber(activity.elevation);
  if (direct > 0) return direct;
  const gain = toNumber(rawField(activity, "elevation_gain_m"));
  if (gain > 0) return gain;
  return toNumber(rawField(activity, "elevation_m"));
}

function activityMovingSeconds(activity: Activity): number {
  const raw = toNumber(rawField(activity, "moving_time_s"));
  if (raw > 0) return raw;
  const elapsed = toNumber(rawField(activity, "elapsed_time_s"));
  if (elapsed > 0) return elapsed;
  return toSeconds(activity.movingTime);
}

function activityPaceSeconds(activity: Activity): number {
  const raw = toNumber(rawField(activity, "avg_pace_s_per_km"));
  if (raw > 0) return raw;
  const km = activityKm(activity);
  const seconds = activityMovingSeconds(activity);
  return km > 0 && seconds > 0 ? seconds / km : 0;
}

function activityHr(activity: Activity): number {
  const direct = toNumber(activity.hr);
  if (direct > 0) return direct;
  return toNumber(rawField(activity, "avg_hr"));
}

function activitySpeedKmh(activity: Activity): number {
  const raw = toNumber(rawField(activity, "avg_speed_ms"));
  if (raw > 0) return raw * 3.6;
  const km = activityKm(activity);
  const seconds = activityMovingSeconds(activity);
  return km > 0 && seconds > 0 ? (km / seconds) * 3600 : 0;
}

function activitySurface(activity: Activity): string {
  const candidates = ["surface", "terrain", "sport_type"];
  for (const key of candidates) {
    const value = rawField(activity, key);
    if (typeof value === "string" && value.trim() !== "") {
      const clean = value.trim();
      return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
    }
  }
  return "Carrera";
}

function normalize(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()
    : "";
}

function formatHours(seconds: number): string {
  return (seconds / 3600).toFixed(1);
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

function formatPace(secondsPerKm: number): string {
  if (secondsPerKm <= 0) return "—";
  const m = Math.floor(secondsPerKm / 60);
  const s = Math.round(secondsPerKm % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatShortDate(date: Date | null, fallback: string): string {
  if (!date) return fallback;
  return date.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

/** Normaliza la lista devuelta por el hook a un tipo estable. */
function useActivityList(): Activity[] {
  const { activities } = useActivities();
  return useMemo(() => (activities ?? []) as unknown as Activity[], [activities]);
}

interface Totals {
  sessions: number;
  km: number;
  elevation: number;
  seconds: number;
}

function computeTotals(list: Activity[]): Totals {
  return list.reduce<Totals>(
    (acc, a) => {
      acc.sessions += 1;
      acc.km += activityKm(a);
      acc.elevation += activityElevation(a);
      acc.seconds += activityMovingSeconds(a);
      return acc;
    },
    { sessions: 0, km: 0, elevation: 0, seconds: 0 },
  );
}

export function Panel({
  title,
  subtitle,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className={`surface-panel p-5 ${className ?? ""}`}
    >
      <header className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium">{title}</h2>
        {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
      </header>
      <div className="mt-4">{children}</div>
    </motion.section>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="surface-panel p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-2 flex items-end gap-1">
        <span className="font-display text-2xl font-semibold">{value}</span>
        {unit && <span className="pb-0.5 text-xs text-muted-foreground">{unit}</span>}
      </div>
    </div>
  );
}

/** Panel con contenido exclusivo de PRO/ELITE: se difumina en el plan Free. */
export function PremiumPanel({
  title,
  subtitle,
  teaser,
  children,
  className,
  label = "PRO",
}: {
  title: string;
  subtitle?: string;
  teaser: string;
  children: React.ReactNode;
  className?: string;
  label?: "PRO" | "ELITE";
}) {
  const { tier } = usePlanTier();
  const locked = label === "ELITE" ? tier !== "elite" : tier === "free";

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className={`surface-panel p-5 ${className ?? ""}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          {title}
        </h2>
        {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
      </header>
      <div className="mt-4">
        <Locked locked={locked} label={label} teaser={teaser}>
          {children}
        </Locked>
      </div>
    </motion.section>
  );
}


/* ------------------------------ Entrenamientos ----------------------------- */

export function TrainingsSection() {
  const activities = useActivityList();

  const [filter, setFilter] = useState<
    "Todos" | "Suave" | "Moderado" | "Duro"
  >("Todos");

  const now = useMemo(() => new Date(), []);

  /** Actividades del mes en curso. */
  const monthActivities = useMemo(
    () =>
      activities.filter((a) => {
        const d = activityDate(a);
        return !!d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }),
    [activities, now],
  );

  const monthTotals = useMemo(() => computeTotals(monthActivities), [monthActivities]);

  /** Volumen agrupado por mes (últimos 6 meses naturales). */
  const monthlyVolume = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const a of activities) {
      const d = activityDate(a);
      if (!d) continue;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      buckets.set(key, (buckets.get(key) ?? 0) + activityKm(a));
    }
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      return {
        mes: MONTH_LABELS[d.getMonth()] ?? "",
        km: Number((buckets.get(key) ?? 0).toFixed(1)),
      };
    });
  }, [activities, now]);

  /** Reparto por superficie de los últimos 90 días (datos reales). */
  const surfaceSplit = useMemo(() => {
    const since = now.getTime() - 90 * 86_400_000;
    const buckets = new Map<string, number>();
    for (const a of activities) {
      const d = activityDate(a);
      if (!d || d.getTime() < since) continue;
      const key = activitySurface(a);
      buckets.set(key, (buckets.get(key) ?? 0) + activityKm(a));
    }
    if (buckets.size === 0) return [{ tipo: "Carrera", km: 0 }];
    return Array.from(buckets, ([tipo, km]) => ({ tipo, km: Number(km.toFixed(1)) })).sort(
      (a, b) => b.km - a.km,
    );
  }, [activities, now]);

  /** Historial filtrado por esfuerzo real. */
  const history = useMemo(
    () =>
      activities
        .filter((a) => filter === "Todos" || normalize(a.effort) === normalize(filter))
        .map((a) => ({
          id: a.id,
          title: a.title,
          date: a.date,
          distance: a.distance || `${activityKm(a).toFixed(2)} km`,
          pace: a.pace || `${formatPace(activityPaceSeconds(a))} /km`,
          hr: activityHr(a),
        })),
    [activities, filter],
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sesiones del mes" value={String(monthTotals.sessions)} />

<Stat 
  label="Volumen del mes" 
  value={monthTotals.km.toFixed(1)} 
  unit="km" 
/>

<Stat 
  label="Desnivel acumulado" 
  value={Math.round(monthTotals.elevation).toLocaleString("es-ES")} 
  unit="m"
/>

<Stat 
  label="Tiempo en movimiento" 
  value={formatHours(monthTotals.seconds)} 
  unit="h"
/>
      </div>

      <WeekComparison />

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Volumen mensual" subtitle="6 meses" className="xl:col-span-2">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyVolume}>
                <defs>
                  <linearGradient id="volGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="mes" stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={34} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="km" stroke="var(--color-primary)" strokeWidth={2} fill="url(#volGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Superficie" subtitle="últimos 90 días">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={surfaceSplit} layout="vertical">
                <XAxis type="number" hide />
                <YAxis dataKey="tipo" type="category" stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={60} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--color-secondary)" }} />
                <Bar dataKey="km" radius={[0, 8, 8, 0]} fill="var(--color-primary)" barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <Panel title="Historial de sesiones" subtitle={`${history.length} resultados`}>
        <div className="mb-4 flex flex-wrap gap-2">
          {(["Todos", "Suave", "Moderado", "Duro"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                filter === f
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="divide-y divide-border">
          {history.map((w) => (
            <div key={w.id} className="grid grid-cols-2 gap-2 py-3 text-sm md:grid-cols-5">
              <div className="col-span-2 md:col-span-2">
                <p className="font-medium">{w.title}</p>
                <p className="text-xs text-muted-foreground">{w.date}</p>
              </div>
              <span className="text-muted-foreground">{w.distance}</span>
              <span className="text-muted-foreground">{w.pace}</span>
              <span className="text-muted-foreground">{w.hr} bpm</span>
            </div>
          ))}
        </div>
      </Panel>

    </div>

  );
}

/* ---------------------------------- Planes --------------------------------- */

interface PlanRow {
  id: string;
  name: string;
  weeks: number;
  goal_race: string | null;
  starts_on: string | null;
  level: string | null;
}

interface PlanSessionRow {
  id: string;
  title: string;
  description: string | null;
  week_number: number;
  scheduled_on: string | null;
  completed: boolean;
  target_distance_m: number | null;
}

export function PlansSection() {
  const { user } = useAuth();
  const [plan, setPlan] = useState<PlanRow | null>(null);
  const [sessions, setSessions] = useState<PlanSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) {
      setPlan(null);
      setSessions([]);
      setLoading(false);
      return;
    }
    let alive = true;
    void (async () => {
      const { data: planRow } = await supabase
        .from("training_plans")
        .select("id,name,weeks,goal_race,starts_on,level")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!alive) return;
      setPlan((planRow as PlanRow | null) ?? null);
      if (planRow) {
        const { data: rows } = await supabase
          .from("plan_sessions")
          .select("id,title,description,week_number,scheduled_on,completed,target_distance_m")
          .eq("plan_id", planRow.id)
          .order("week_number", { ascending: true });
        if (!alive) return;
        setSessions((rows as PlanSessionRow[] | null) ?? []);
      } else {
        setSessions([]);
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [user, reloadKey]);

  /** Kilómetros planificados por semana, sumando los objetivos reales de cada sesión. */
  const planWeeks = useMemo(() => {
    if (!plan) return [] as { semana: string; km: number; hechas: number }[];
    const map = new Map<number, { km: number; hechas: number }>();
    for (const s of sessions) {
      const cur = map.get(s.week_number) ?? { km: 0, hechas: 0 };
      cur.km += (s.target_distance_m ?? 0) / 1000;
      if (s.completed) cur.hechas += 1;
      map.set(s.week_number, cur);
    }
    return Array.from(map.entries())
      .sort((x, y) => x[0] - y[0])
      .map(([week, v]) => ({
        semana: `S${week}`,
        km: Number(v.km.toFixed(1)),
        hechas: v.hechas,
      }));
  }, [plan, sessions]);

  /** Semana en curso según la fecha de inicio real del plan. */
  const currentWeek = useMemo(() => {
    if (!plan?.starts_on) return null;
    const start = new Date(`${plan.starts_on}T00:00:00`).getTime();
    if (Number.isNaN(start)) return null;
    const diff = Math.floor((Date.now() - start) / (7 * 86_400_000)) + 1;
    if (diff < 1) return null;
    return Math.min(diff, plan.weeks);
  }, [plan]);

  const shownWeek = currentWeek ?? 1;
  const weekSessions = useMemo(
    () => sessions.filter((s) => s.week_number === shownWeek),
    [sessions, shownWeek],
  );

  async function toggleDone(id: string, value: boolean) {
    setSessions((list) => list.map((x) => (x.id === id ? { ...x, completed: value } : x)));
    const { error } = await supabase.from("plan_sessions").update({ completed: value }).eq("id", id);
    if (error) setReloadKey((k) => k + 1);
  }

  const completed = sessions.filter((s) => s.completed).length;

  if (loading) {
    return (
      <div className="surface-panel p-5 text-xs text-muted-foreground">Cargando tu plan…</div>
    );
  }

  if (!plan) {
    return (
      <div className="space-y-3">
        <div className="surface-panel p-8 text-center">
          <CalendarRange className="mx-auto size-5 text-primary" />
          <p className="mt-3 text-sm font-medium">Todavía no tienes un plan activo</p>
          <p className="mt-1 text-xs text-muted-foreground">Genera uno con la IA a partir de tus datos reales.</p>
        </div>
        <PlanGenerator onCreated={() => setReloadKey((k) => k + 1)} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 xl:grid-cols-3">
        <Panel
          title={plan.name}
          subtitle={
            currentWeek ? `Semana ${currentWeek} de ${plan.weeks}` : `${plan.weeks} semanas`
          }
          className="xl:col-span-2"
        >
          {planWeeks.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
              El plan aún no tiene sesiones con distancia objetivo.
            </p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={planWeeks}>
                  <CartesianGrid stroke="var(--color-border)" vertical={false} />
                  <XAxis dataKey="semana" stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={34} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--color-secondary)" }} />
                  <Bar dataKey="km" radius={[8, 8, 0, 0]} barSize={26}>
                    {planWeeks.map((w) => (
                      <Cell
                        key={w.semana}
                        fill={w.hechas > 0 ? "var(--color-primary)" : "var(--color-secondary)"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Detalles del plan">
          <ul className="divide-y divide-border text-sm">
            <li className="flex justify-between py-3">
              <span className="text-muted-foreground">Objetivo</span>
              <span className="font-medium">{plan.goal_race ?? "—"}</span>
            </li>
            <li className="flex justify-between py-3">
              <span className="text-muted-foreground">Nivel</span>
              <span className="font-medium">{plan.level ?? "—"}</span>
            </li>
            <li className="flex justify-between py-3">
              <span className="text-muted-foreground">Inicio</span>
              <span className="font-medium">
                {plan.starts_on ? formatRaceDate(plan.starts_on) : "—"}
              </span>
            </li>
            <li className="flex justify-between py-3">
              <span className="text-muted-foreground">Sesiones completadas</span>
              <span className="font-medium">
                {completed} / {sessions.length}
              </span>
            </li>
          </ul>
        </Panel>
      </div>

      <Panel
        title={currentWeek ? "Semana actual" : "Primera semana"}
        subtitle={currentWeek ? `Semana ${currentWeek}` : plan.starts_on ? `empieza el ${formatRaceDate(plan.starts_on)}` : "sin fecha de inicio"}
      >
        {weekSessions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            No hay sesiones planificadas para esta semana.
          </p>
        ) : (
          <div className="grid gap-2 md:grid-cols-3">
            {weekSessions.map((s) => (
              <div key={s.id} className="rounded-2xl border border-border p-3">
                <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                  {s.scheduled_on ? formatRaceDate(s.scheduled_on) : `Semana ${s.week_number}`}
                </p>
                <p className="mt-2 text-sm font-medium">{s.title}</p>
                {s.description && (
                  <p className="mt-1 text-xs text-muted-foreground">{s.description}</p>
                )}
                <label className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <input type="checkbox" checked={s.completed} onChange={(e) => void toggleDone(s.id, e.target.checked)} />
                  Hecha
                </label>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <PlanGenerator onCreated={() => setReloadKey((k) => k + 1)} />
    </div>
  );
}

function formatRaceDate(date: string) {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "Sin fecha";
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

/* ------------------------------- Calculadoras ------------------------------ */

function paceFromTime(totalSeconds: number, km: number) {
  const perKm = totalSeconds / km;
  const m = Math.floor(perKm / 60);
  const s = Math.round(perKm % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface HrZone {
  z: string;
  lo: number;
  hi: number;
}

export function CalculatorsSection() {
  const [dist, setDist] = useState("");
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");
  const [hrMax, setHrMax] = useState("");

  const num = (v: string) => (v.trim() === "" ? 0 : Number(v));
  const distN = num(dist);
  const hrMaxN = num(hrMax) || 190;

  const total = num(hours) * 3600 + num(minutes) * 60 + num(seconds);
  const pace = total > 0 && distN > 0 ? paceFromTime(total, distN) : "—";
  const speed = total > 0 && distN > 0 ? ((distN / total) * 3600).toFixed(2) : "—";


  // Zonas calculadas como porcentaje de la FC máxima introducida (método %FCmáx).
  const zones: HrZone[] =
    num(hrMax) > 0
      ? [
          { z: "Z1 · Recuperación", lo: 0.5, hi: 0.6 },
          { z: "Z2 · Aeróbico", lo: 0.6, hi: 0.7 },
          { z: "Z3 · Tempo", lo: 0.7, hi: 0.8 },
          { z: "Z4 · Umbral", lo: 0.8, hi: 0.9 },
          { z: "Z5 · VO2 máx", lo: 0.9, hi: 1 },
        ]
      : [];


  const inputCls =
    "w-full rounded-xl border border-border bg-background/60 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary";

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Calculadora de ritmo" subtitle="distancia y tiempo">
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-xs text-muted-foreground sm:col-span-4">
            Distancia (km)
            <input type="number" inputMode="decimal" placeholder="0" value={dist} min={0.1} step={0.1} onChange={(e) => setDist(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="text-xs text-muted-foreground">
            Horas
            <input type="number" inputMode="numeric" placeholder="0" value={hours} min={0} onChange={(e) => setHours(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="text-xs text-muted-foreground">
            Minutos
            <input type="number" inputMode="numeric" placeholder="0" value={minutes} min={0} onChange={(e) => setMinutes(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="text-xs text-muted-foreground">
            Segundos
            <input type="number" inputMode="numeric" placeholder="0" value={seconds} min={0} onChange={(e) => setSeconds(e.target.value)} className={`mt-1 ${inputCls}`} />

          </label>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border p-4">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Timer className="size-3.5 text-primary" /> Ritmo medio
            </p>
            <p className="mt-2 font-display text-2xl font-semibold">{pace} /km</p>
          </div>
          <div className="rounded-2xl border border-border p-4">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Zap className="size-3.5 text-primary" /> Velocidad
            </p>
            <p className="mt-2 font-display text-2xl font-semibold">{speed} km/h</p>
          </div>
        </div>
      </Panel>

      <Panel title="Zonas de frecuencia cardíaca" subtitle="según FC máx">
        <label className="text-xs text-muted-foreground">
          FC máxima (bpm)
          <input type="number" inputMode="numeric" placeholder="190" value={hrMax} min={120} max={230} onChange={(e) => setHrMax(e.target.value)} className={`mt-1 ${inputCls}`} />
        </label>
        {zones.length === 0 && (
          <p className="mt-4 rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            Introduce tu FC máxima para calcular tus zonas.
          </p>
        )}
        <div className="mt-4 space-y-2">
          {zones.map((z) => (
            <div key={z.z} className="flex items-center justify-between rounded-xl border border-border px-4 py-2.5 text-sm">
              <span>{z.z}</span>
              <span className="text-muted-foreground">
                {Math.round(hrMaxN * z.lo)}–{Math.round(hrMaxN * z.hi)} bpm
              </span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Equivalencias de distancia" subtitle="conversión rápida" className="xl:col-span-2">
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            { label: "800 m", km: 0.8 },
            { label: "1 500 m", km: 1.5 },
            { label: "3 000 m", km: 3 },
            { label: "5 K", km: 5 },
            { label: "10 K", km: 10 },
            { label: "Media", km: 21.0975 },
            { label: "Maratón", km: 42.195 },

          ].map((d) => (
            <div key={d.label} className="rounded-2xl border border-border p-4">
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Ruler className="size-3.5 text-primary" /> {d.label}
              </p>
              <p className="mt-2 font-display text-lg font-semibold">
                {total > 0 && distN > 0 ? paceFromTime((total / distN) * d.km, 1) : "—"} /km
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {(d.km * 0.621371).toFixed(2)} millas
              </p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

/* -------------------------------- Estadísticas ------------------------------ */

export function StatsSection() {
  const activities = useActivityList();
  const currentYear = useMemo(() => new Date().getFullYear(), []);

  /** Actividades del año en curso. */
  const yearActivities = useMemo(
    () =>
      activities.filter((a) => {
        const d = activityDate(a);
        return !!d && d.getFullYear() === currentYear;
      }),
    [activities, currentYear],
  );

  const yearTotals = useMemo(() => computeTotals(yearActivities), [yearActivities]);

  /** Volumen y desnivel agrupados por mes del año en curso. */
  const yearly = useMemo(() => {
    const months = MONTH_LABELS.map((mes) => ({ mes, km: 0, elev: 0 }));
    for (const a of yearActivities) {
      const d = activityDate(a);
      if (!d) continue;
      const bucket = months[d.getMonth()];
      if (!bucket) continue;
      bucket.km += activityKm(a);
      bucket.elev += activityElevation(a);
    }
    return months.map((m) => ({
      mes: m.mes,
      km: Number(m.km.toFixed(1)),
      elev: Math.round(m.elev),
    }));
  }, [yearActivities]);

  /** Momentos destacados calculados con datos reales. */
  const highlights = useMemo(() => {
    const items: { icon: typeof Mountain; title: string; value: string }[] = [];
    if (activities.length === 0) return items;

    const withElevation = activities.filter((a) => activityElevation(a) > 0);
    if (withElevation.length > 0) {
      const best = withElevation.reduce((acc, a) =>
        activityElevation(a) > activityElevation(acc) ? a : acc,
      );
      items.push({
        icon: Mountain,
        title: "Mayor desnivel",
        value: `${Math.round(activityElevation(best)).toLocaleString("es-ES")} m · ${best.title}`,
      });
    }

    const withDistance = activities.filter((a) => activityKm(a) > 0);
    if (withDistance.length > 0) {
      const best = withDistance.reduce((acc, a) => (activityKm(a) > activityKm(acc) ? a : acc));
      items.push({
        icon: Ruler,
        title: "Mayor distancia",
        value: `${activityKm(best).toFixed(2)} km · ${best.title}`,
      });
    }

    const withPace = activities.filter((a) => activityPaceSeconds(a) > 0);
    if (withPace.length > 0) {
      const best = withPace.reduce((acc, a) =>
        activityPaceSeconds(a) < activityPaceSeconds(acc) ? a : acc,
      );
      items.push({
        icon: Timer,
        title: "Sesión más rápida",
        value: `${formatPace(activityPaceSeconds(best))} /km · ${best.title}`,
      });
    }

    const withHr = activities.filter((a) => activityHr(a) > 0);
    if (withHr.length > 0) {
      const best = withHr.reduce((acc, a) => (activityHr(a) > activityHr(acc) ? a : acc));
      items.push({
        icon: HeartPulse,
        title: "Mayor FC media",
        value: `${Math.round(activityHr(best))} bpm · ${best.title}`,
      });
    }

    return items;
  }, [activities]);

  /** Resumen anual: todo se deriva de las sesiones reales del año. */
  const yearSummary = useMemo(() => {
    const sessions = yearActivities.length;
    const km = yearTotals.km;
    const weeksElapsed = Math.max(
      1,
      Math.ceil(
        (Date.now() - new Date(currentYear, 0, 1).getTime()) / (7 * 86400000),
      ),
    );
    const hrRows = yearActivities.filter((a) => activityHr(a) > 0);
    const paceRows = yearActivities.filter((a) => activityPaceSeconds(a) > 0);
    const longest = yearActivities.reduce((acc, a) => Math.max(acc, activityKm(a)), 0);

    return [
      { label: "Media semanal", value: `${(km / weeksElapsed).toFixed(1)} km` },
      {
        label: "Distancia media por sesión",
        value: sessions > 0 ? `${(km / sessions).toFixed(2)} km` : "0 km",
      },
      { label: "Sesión más larga", value: `${longest.toFixed(2)} km` },
      {
        label: "Ritmo medio",
        value:
          paceRows.length > 0
            ? `${formatPace(
                paceRows.reduce((acc, a) => acc + activityPaceSeconds(a), 0) / paceRows.length,
              )} /km`
            : "—",
      },
      {
        label: "FC media",
        value:
          hrRows.length > 0
            ? `${Math.round(hrRows.reduce((acc, a) => acc + activityHr(a), 0) / hrRows.length)} bpm`
            : "—",
      },
    ];
  }, [yearActivities, yearTotals, currentYear]);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={`Total ${currentYear}`} value={yearTotals.km.toFixed(1)} unit="km" />
<Stat label="Desnivel total" value={Math.round(yearTotals.elevation).toLocaleString("es-ES")} unit="m" />
<Stat label="Sesiones" value={String(yearTotals.sessions)} />
<Stat label="Horas corriendo" value={formatHours(yearTotals.seconds)} unit="h" />
      </div>

      <WeekComparison />

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Volumen y desnivel" subtitle="año en curso" className="xl:col-span-2">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={yearly}>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="mes" stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis yAxisId="km" stroke="var(--color-muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={34} />
                <YAxis yAxisId="elev" orientation="right" hide />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--color-secondary)" }} />
                <Bar yAxisId="km" dataKey="km" radius={[8, 8, 0, 0]} fill="var(--color-primary)" barSize={22} />
                <Line yAxisId="elev" type="monotone" dataKey="elev" stroke="var(--color-chart-2, var(--color-muted-foreground))" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Resumen del año" subtitle="calculado con tus sesiones">
          {yearActivities.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
              Sin sesiones registradas este año.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {yearSummary.map((r) => (
                <li key={r.label} className="flex items-center justify-between py-3 text-sm">
                  <span className="text-muted-foreground">{r.label}</span>
                  <span className="font-display font-semibold">{r.value}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Momentos destacados" subtitle={`temporada ${currentYear}`}>
        {highlights.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            Todavía no hay sesiones suficientes para destacar nada.
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-3">
          {highlights.map((h) => (
            <div key={h.title} className="rounded-2xl border border-border p-4">
              <h.icon className="size-4 text-primary" />
              <p className="mt-3 text-sm font-medium">{h.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{h.value}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>

  );
}


