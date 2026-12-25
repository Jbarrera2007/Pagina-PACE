/**
 * Predicciones de marca a partir de datos REALES del corredor.
 * Modelo: Riegel  T2 = T1 · (D2 / D1)^1.06
 * Nunca se devuelve una predicción si no hay un esfuerzo de referencia válido.
 */

export interface Effort {
  distanceM: number;
  timeS: number;
  /** ISO */
  date: string;
  /** "best" = mejor esfuerzo oficial de Strava; "session" = media de una sesión completa */
  kind: "best" | "session";
}

export type Reliability = "alta" | "media" | "baja";

export interface Target {
  key: string;
  label: string;
  distanceM: number;
}

/** 800 m se excluye a propósito: Riegel no es fiable en pruebas anaeróbicas. */
export const TARGETS: Target[] = [
  { key: "1500", label: "1 500 m", distanceM: 1500 },
  { key: "3000", label: "3 000 m", distanceM: 3000 },
  { key: "5K", label: "5 K", distanceM: 5000 },
  { key: "10K", label: "10 K", distanceM: 10000 },
  { key: "21K", label: "Media maratón", distanceM: 21097.5 },
  { key: "42K", label: "Maratón", distanceM: 42195 },
];

export const RIEGEL_EXP = 1.06;
const DAY = 86_400_000;

export function riegel(t1: number, d1: number, d2: number): number {
  return t1 * Math.pow(d2 / d1, RIEGEL_EXP);
}

export interface Prediction {
  key: string;
  label: string;
  distanceM: number;
  timeS: number;
  reliability: Reliability;
  basedOn: string;
  basedOnDate: string;
  warning?: string;
}

export interface PredictionContext {
  now?: Date;
  /** Kilómetros semanales medios de las últimas 4 semanas (para avisar en distancias largas). */
  weeklyKm4w?: number;
  /** Ventana máxima de antigüedad de los esfuerzos (días). */
  maxAgeDays?: number;
}

function fmtDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 2)} km` : `${Math.round(m)} m`;
}

export function predict(
  target: Target,
  efforts: Effort[],
  ctx: PredictionContext = {},
): Prediction | null {
  const now = (ctx.now ?? new Date()).getTime();
  const maxAge = (ctx.maxAgeDays ?? 120) * DAY;

  let best: { t: number; e: Effort; ageDays: number; ratio: number } | null = null;
  for (const e of efforts) {
    if (!(e.timeS > 0) || !(e.distanceM >= 1000)) continue;
    const age = now - new Date(e.date).getTime();
    if (!Number.isFinite(age) || age < 0 || age > maxAge) continue;
    const ratio = target.distanceM / e.distanceM;
    if (ratio < 0.4 || ratio > 5) continue; // extrapolar demasiado no es fiable
    // Las sesiones completas incluyen calentamientos y pausas: se penalizan un 2 %.
    const t = riegel(e.timeS, e.distanceM, target.distanceM) * (e.kind === "session" ? 1.02 : 1);
    if (!best || t < best.t) best = { t, e, ageDays: age / DAY, ratio };
  }
  if (!best) return null;

  let reliability: Reliability =
    best.e.kind === "best" && best.ageDays <= 60 && best.ratio >= 0.5 && best.ratio <= 2
      ? "alta"
      : best.ratio <= 4 && best.ageDays <= 90
        ? "media"
        : "baja";

  let warning: string | undefined;
  const wk = ctx.weeklyKm4w;
  if (wk != null) {
    if (target.distanceM >= 42000 && wk < 40) {
      warning = `Con ${Math.round(wk)} km/semana el maratón se queda corto de volumen: la marca real será más lenta.`;
      reliability = "baja";
    } else if (target.distanceM >= 21000 && wk < 25) {
      warning = `Con ${Math.round(wk)} km/semana la media maratón se queda corta de volumen.`;
      if (reliability === "alta") reliability = "media";
    }
  }

  return {
    key: target.key,
    label: target.label,
    distanceM: target.distanceM,
    timeS: Math.round(best.t),
    reliability,
    basedOn:
      best.e.kind === "best"
        ? `tu mejor esfuerzo en ${fmtDist(best.e.distanceM)}`
        : `una sesión de ${fmtDist(best.e.distanceM)}`,
    basedOnDate: best.e.date,
    ...(warning ? { warning } : {}),
  };
}

export function predictAll(efforts: Effort[], ctx: PredictionContext = {}): Prediction[] {
  return TARGETS.map((t) => predict(t, efforts, ctx)).filter((p): p is Prediction => p !== null);
}

/* ------------------------------- Objetivos -------------------------------- */

export type GoalStatus = "conseguido" | "alcanzable" | "cerca" | "requiere mejora" | "lejos" | "sin datos";

export interface GoalAssessment {
  status: GoalStatus;
  /** Segundos que faltan (positivo) o sobran (negativo) respecto a la predicción actual. */
  gapS: number | null;
  /** Porcentaje 0-100 de cercanía al objetivo (objetivo / predicción). */
  progressPct: number;
  predictedS: number | null;
  text: string;
}

export function fmtTime(totalS: number): string {
  const s = Math.round(totalS);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return h > 0 ? `${h}:${mm}:${String(sec).padStart(2, "0")}` : `${mm}:${String(sec).padStart(2, "0")}`;
}

/** Parsea "1:19:30", "19:45" o "45" (minutos) a segundos. Devuelve null si no es válido. */
export function parseTime(input: string): number | null {
  const t = input.trim().replace(/,/g, ".");
  if (!t) return null;
  const parts = t.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  let s: number;
  if (parts.length === 1) s = parts[0]! * 60;
  else if (parts.length === 2) s = parts[0]! * 60 + parts[1]!;
  else if (parts.length === 3) s = parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  else return null;
  return s > 0 ? Math.round(s) : null;
}

export function assessGoal(goalS: number, distanceM: number, efforts: Effort[], ctx: PredictionContext = {}): GoalAssessment {
  const pred = predict({ key: "x", label: "x", distanceM }, efforts, ctx);
  if (!pred) {
    return {
      status: "sin datos",
      gapS: null,
      progressPct: 0,
      predictedS: null,
      text: "Aún no hay un esfuerzo reciente comparable para estimar tu marca en esta distancia.",
    };
  }
  const gap = pred.timeS - goalS;
  const pct = Math.max(0, Math.min(100, Math.round((goalS / pred.timeS) * 100)));
  const rel = gap / goalS;
  const status: GoalStatus =
    gap <= 0 ? "alcanzable" : rel <= 0.02 ? "cerca" : rel <= 0.05 ? "requiere mejora" : "lejos";
  const text =
    gap <= 0
      ? `Tu marca estimada (${fmtTime(pred.timeS)}) ya está ${fmtTime(-gap)} por debajo del objetivo.`
      : `Tu marca estimada es ${fmtTime(pred.timeS)}: te faltan ${fmtTime(gap)} para el objetivo.`;
  return { status, gapS: gap, progressPct: pct, predictedS: pred.timeS, text };
}
