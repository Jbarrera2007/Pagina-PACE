import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePlanTier } from "@/components/dashboard/plan";
import { FREE_HISTORY_DAYS } from "@/lib/plans";
import type { Effort } from "@/lib/predictions";
import type { PieActivity, SessionKind } from "@/lib/pie/activities";

export interface AthleteRun {
  id: string;
  name: string;
  date: string;
  distanceM: number;
  movingTimeS: number;
  paceS: number;
  avgHr: number | null;
  maxHr: number | null;
  cadence: number | null;
  elevationM: number;
  sufferScore: number | null;
  source: string;
  raw: Record<string, unknown>;
}

export interface BestEffortRow {
  name: string;
  distance_m: number;
  elapsed_time_s: number;
  started_at: string;
}

export interface AthleteData {
  loading: boolean;
  runs: AthleteRun[];
  bestEfforts: BestEffortRow[];
  maxHr: number | null;
  /** km medios por semana en las últimas 4 semanas */
  weeklyKm4w: number;
  /** Esfuerzos de referencia para predicciones */
  efforts: Effort[];
  pieActivities: PieActivity[];
  historyLimited: boolean;
}

const EMPTY: AthleteData = {
  loading: true,
  runs: [],
  bestEfforts: [],
  maxHr: null,
  weeklyKm4w: 0,
  efforts: [],
  pieActivities: [],
  historyLimited: false,
};

function kindOf(name: string, raw: Record<string, unknown>): SessionKind {
  const n = name.toLowerCase();
  const wt = raw["workout_type"];
  if (wt === 1) return "competicion";
  if (wt === 2) return "larga";
  if (wt === 3) return "series";
  if (/(serie|interval|1000|400|800|200|fartlek|pista)/.test(n)) return "series";
  if (/(tempo|umbral|threshold|ritmo)/.test(n)) return "umbral";
  if (/(larga|long)/.test(n)) return "larga";
  if (/(carrera|race|cross|competi|trofeo)/.test(n)) return "competicion";
  return "rodaje";
}

/** Carga las actividades reales del usuario (todas las de carrera) y sus mejores esfuerzos. */
export function useAthleteData(): AthleteData {
  const { user } = useAuth();
  const { tier, loading: tierLoading } = usePlanTier();
  const [state, setState] = useState<AthleteData>(EMPTY);

  useEffect(() => {
    if (!user) {
      setState({ ...EMPTY, loading: false });
      return;
    }
    if (tierLoading) return;
    let alive = true;
    void (async () => {
      const limited = tier === "free";
      const since = limited ? new Date(Date.now() - FREE_HISTORY_DAYS * 86_400_000).toISOString() : null;

      let q = supabase
        .from("activities")
        .select(
          "id,name,started_at,distance_m,moving_time_s,avg_pace_s_per_km,avg_hr,max_hr,avg_cadence,elevation_gain_m,suffer_score,source,raw",
        )
        .eq("user_id", user.id)
        .gt("distance_m", 0)
        .order("started_at", { ascending: true });
      if (since) q = q.gte("started_at", since);

      const [acts, eff, prof] = await Promise.all([
        q,
        supabase
          .from("best_efforts")
          .select("name,distance_m,elapsed_time_s,started_at")
          .eq("user_id", user.id),
        supabase.from("profiles").select("max_hr").eq("id", user.id).maybeSingle(),
      ]);
      if (!alive) return;

      const runs: AthleteRun[] = (acts.data ?? []).map((a) => {
        const dist = Number(a.distance_m ?? 0);
        const t = Number(a.moving_time_s ?? 0);
        const raw =
          a.raw && typeof a.raw === "object" && !Array.isArray(a.raw) ? (a.raw as Record<string, unknown>) : {};
        return {
          id: a.id,
          name: a.name ?? "Entrenamiento",
          date: a.started_at,
          distanceM: dist,
          movingTimeS: t,
          paceS: a.avg_pace_s_per_km ? Number(a.avg_pace_s_per_km) : dist > 0 ? t / (dist / 1000) : 0,
          avgHr: a.avg_hr ?? null,
          maxHr: a.max_hr ?? null,
          cadence: a.avg_cadence ? Number(a.avg_cadence) : null,
          elevationM: Number(a.elevation_gain_m ?? 0),
          sufferScore: a.suffer_score ?? null,
          source: a.source,
          raw,
        };
      });

      // Mejores esfuerzos oficiales (solo ≥ 1 km) + sesiones completas ≥ 3 km
      const bestEfforts = (limited
        ? (eff.data ?? []).filter((e) => !since || e.started_at >= since)
        : (eff.data ?? [])) as BestEffortRow[];
      const efforts: Effort[] = [
        ...bestEfforts
          .filter((e) => e.distance_m >= 1000)
          .map((e) => ({
            distanceM: Number(e.distance_m),
            timeS: Number(e.elapsed_time_s),
            date: e.started_at,
            kind: "best" as const,
          })),
        ...runs
          .filter((r) => r.distanceM >= 3000 && r.movingTimeS > 0)
          .map((r) => ({ distanceM: r.distanceM, timeS: r.movingTimeS, date: r.date, kind: "session" as const })),
      ];

      const now = Date.now();
      const km4w = runs.filter((r) => now - new Date(r.date).getTime() <= 28 * 86_400_000).reduce(
        (s, r) => s + r.distanceM / 1000,
        0,
      );

      const pieActivities: PieActivity[] = runs
        .filter((r) => r.distanceM >= 500 && r.movingTimeS > 0)
        .map((r) => {
          const gear = r.raw["gear_id"];
          const hourStr = new Intl.DateTimeFormat("es-ES", {
            hour: "2-digit",
            hour12: false,
            timeZone: "Europe/Madrid",
          }).format(new Date(r.date));
          const a: PieActivity = {
            id: r.id,
            date: r.date,
            distanceKm: r.distanceM / 1000,
            movingTimeS: r.movingTimeS,
            paceS: Math.round(r.paceS),
            elevationM: Math.round(r.elevationM),
            kind: kindOf(r.name, r.raw),
            shoe: typeof gear === "string" && gear ? gear : "sin-zapatillas",
            hour: Number(hourStr) || 0,
          };
          if (r.avgHr) a.avgHr = r.avgHr;
          if (r.maxHr) a.maxHr = r.maxHr;
          if (r.cadence) a.cadence = r.cadence > 120 ? r.cadence : r.cadence * 2;
          return a;
        });

      setState({
        loading: false,
        runs,
        bestEfforts,
        maxHr: prof.data?.max_hr ?? null,
        weeklyKm4w: km4w / 4,
        efforts,
        pieActivities,
        historyLimited: limited,
      });
    })();
    return () => {
      alive = false;
    };
  }, [user, tier, tierLoading]);

  return useMemo(() => state, [state]);
}
