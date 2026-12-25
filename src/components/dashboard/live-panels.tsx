import { useMemo } from "react";
import { motion } from "motion/react";
import { Bot, Flag, Sparkles } from "lucide-react";
import { EmptyState, Panel } from "@/components/dashboard/panels";
import { Locked, usePlanTier } from "@/components/dashboard/plan";
import { useAthleteData } from "@/hooks/use-athlete";
import { useGoals, useRaces } from "@/hooks/use-races-goals";
import { assessGoal, fmtTime, predictAll } from "@/lib/predictions";
import { buildInsights } from "@/lib/insights";

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function goTo(section: string) {
  window.dispatchEvent(new CustomEvent("pace:goto", { detail: section }));
}

export function PredictionPanel() {
  const a = useAthleteData();
  const { isPro } = usePlanTier();
  const preds = useMemo(() => predictAll(a.efforts, { weeklyKm4w: a.weeklyKm4w }), [a.efforts, a.weeklyKm4w]);

  return (
    <Panel title="Predicción de marca" subtitle="Riegel · datos reales">
      <Locked locked={!isPro} teaser="Marcas estimadas de 1 500 m a maratón a partir de tus mejores esfuerzos de Strava.">
        {a.loading ? (
          <EmptyState>Cargando…</EmptyState>
        ) : preds.length === 0 ? (
          <EmptyState>Aún no hay datos suficientes: hace falta una sesión de 3 km o más en los últimos 120 días.</EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {preds.map((p) => (
              <li key={p.key} className="flex items-center justify-between py-2.5">
                <span className="text-sm text-muted-foreground">{p.label}</span>
                <span className="font-display text-lg font-semibold">{fmtTime(p.timeS)}</span>
                <span className="text-xs text-primary">{p.reliability}</span>
              </li>
            ))}
          </ul>
        )}
      </Locked>
    </Panel>
  );
}

export function NextRacePanel() {
  const { races, loading } = useRaces();
  const a = useAthleteData();
  const { isPro } = usePlanTier();
  const next = races.filter((r) => r.status === "planned" && r.race_date >= todayStr())[0];

  const days = next
    ? Math.round((new Date(`${next.race_date}T00:00:00`).getTime() - new Date(`${todayStr()}T00:00:00`).getTime()) / 86_400_000)
    : 0;
  const assess =
    next && next.goal_time_s && isPro
      ? assessGoal(next.goal_time_s, Number(next.distance_m), a.efforts, { weeklyKm4w: a.weeklyKm4w })
      : null;

  return (
    <Panel title="Próxima carrera">
      {loading ? (
        <EmptyState>Cargando…</EmptyState>
      ) : !next ? (
        <div>
          <EmptyState>No tienes ninguna carrera próxima.</EmptyState>
          <button onClick={() => goTo("races")} className="mt-3 w-full rounded-full bg-secondary px-4 py-2 text-xs hover:bg-surface-2">Añadir una carrera</button>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Flag className="size-4" /></span>
          <div className="min-w-0">
            <p className="truncate font-display text-lg font-semibold">{next.name}</p>
            <p className="text-xs text-muted-foreground">
              {new Date(`${next.race_date}T00:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })} ·{" "}
              {days === 0 ? "es hoy" : `faltan ${days} días`}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {next.distance_label ?? `${(Number(next.distance_m) / 1000).toFixed(1)} km`}
              {next.location ? ` · ${next.location}` : ""}
            </p>
            {next.goal_time_s && (
              <span className="mt-3 inline-block rounded-full bg-primary/15 px-2.5 py-1 text-[11px] text-primary">Objetivo {fmtTime(next.goal_time_s)}</span>
            )}
            {assess && assess.status !== "sin datos" && <p className="mt-2 text-[11px] text-muted-foreground">{assess.text}</p>}
          </div>
        </div>
      )}
    </Panel>
  );
}

export function GoalsPanel() {
  const { goals, loading } = useGoals();
  const a = useAthleteData();
  const { isPro } = usePlanTier();
  const active = goals.filter((g) => g.status === "active");

  const kmWeek = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return a.runs.filter((r) => new Date(r.date).getTime() >= d.getTime()).reduce((s, r) => s + r.distanceM / 1000, 0);
  }, [a.runs]);
  const kmMonth = useMemo(() => {
    const n = new Date();
    const ms = new Date(n.getFullYear(), n.getMonth(), 1).getTime();
    return a.runs.filter((r) => new Date(r.date).getTime() >= ms).reduce((s, r) => s + r.distanceM / 1000, 0);
  }, [a.runs]);

  function pct(g: (typeof goals)[number]): number | null {
    const t = Number(g.target_value ?? 0);
    if (g.goal_type === "weekly_km") return t > 0 ? Math.min(100, Math.round((kmWeek / t) * 100)) : 0;
    if (g.goal_type === "monthly_km") return t > 0 ? Math.min(100, Math.round((kmMonth / t) * 100)) : 0;
    if (g.goal_type === "race_time" && g.target_time_s && g.distance_m) {
      if (!isPro) return null;
      return assessGoal(g.target_time_s, Number(g.distance_m), a.efforts, { weeklyKm4w: a.weeklyKm4w }).progressPct;
    }
    return t > 0 ? Math.min(100, Math.round((Number(g.current_value ?? 0) / t) * 100)) : 0;
  }

  return (
    <Panel title="Objetivos" subtitle={active.length ? `${active.length} activos` : undefined}>
      {loading ? (
        <EmptyState>Cargando…</EmptyState>
      ) : active.length === 0 ? (
        <div>
          <EmptyState>Todavía no has creado objetivos.</EmptyState>
          <button onClick={() => goTo("goals")} className="mt-3 w-full rounded-full bg-secondary px-4 py-2 text-xs hover:bg-surface-2">Crear un objetivo</button>
        </div>
      ) : (
        <ul className="space-y-4">
          {active.slice(0, 5).map((g, i) => {
            const p = pct(g);
            return (
              <li key={g.id}>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate">{g.label}</span>
                  <span className="shrink-0 text-muted-foreground">{p === null ? "Pro" : `${p}%`}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <motion.div initial={{ width: 0 }} animate={{ width: `${p ?? 0}%` }} transition={{ duration: 0.9, delay: i * 0.08 }} className="h-full rounded-full bg-primary" />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export function CoachPanel() {
  const a = useAthleteData();
  const insights = useMemo(() => buildInsights(a.runs), [a.runs]);

  return (
    <Panel title="Análisis de tu entrenamiento" subtitle={insights.length > 0 ? `${insights.length} observaciones` : ""}>
      {a.loading ? (
        <EmptyState>Cargando…</EmptyState>
      ) : insights.length === 0 ? (
        <EmptyState>Aún no hay actividades suficientes para analizar. Sincroniza Strava en Perfil.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {insights.map((c) => (
            <li key={c.title} className="rounded-2xl border border-border bg-background/50 p-4">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Sparkles className={`size-3.5 ${c.tone === "cuidado" ? "text-destructive" : "text-primary"}`} />
                {c.title}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <button
        onClick={() => window.dispatchEvent(new CustomEvent("pace:open-coach"))}
        className="mt-4 inline-flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-xs text-foreground transition-colors hover:bg-surface-2"
      >
        <Bot className="size-3.5 text-primary" /> Preguntar al coach
      </button>
    </Panel>
  );
}
