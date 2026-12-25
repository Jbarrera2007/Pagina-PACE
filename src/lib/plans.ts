/**
 * Única fuente de verdad de los planes de PACE.
 * La usan la landing, el perfil, la tabla comparativa y el servidor.
 * Solo se listan funciones que EXISTEN y están bloqueadas de verdad.
 */

export type PlanTier = "free" | "pro" | "elite";

export const FREE_AI_DAILY_LIMIT = 5;
export const FREE_HISTORY_DAYS = 30;

export interface PlanInfo {
  key: PlanTier;
  name: string;
  priceEur: number;
  tagline: string;
}

export const PLANS: PlanInfo[] = [
  { key: "free", name: "Free", priceEur: 0, tagline: "Para empezar a entender tus datos." },
  { key: "pro", name: "Pro", priceEur: 12, tagline: "Toda la inteligencia PACE sobre tus datos." },
  { key: "elite", name: "Elite", priceEur: 29, tagline: "Pro + exportación de tus datos." },
];

export type CellValue = string | boolean;

export interface FeatureRow {
  feature: string;
  free: CellValue;
  pro: CellValue;
  elite: CellValue;
  /** Función aún no disponible: se muestra como "Próximamente". */
  soon?: boolean;
}

export const FEATURES: FeatureRow[] = [
  { feature: "Sincronización con Strava", free: true, pro: true, elite: true },
  { feature: "Historial de entrenamientos", free: `${FREE_HISTORY_DAYS} días`, pro: "Ilimitado", elite: "Ilimitado" },
  { feature: "Métricas básicas (km, ritmo, FC, carga)", free: true, pro: true, elite: true },
  { feature: "Carreras y objetivos propios", free: true, pro: true, elite: true },
  { feature: "Comparativa semana actual vs anterior", free: true, pro: true, elite: true },
  { feature: "IA Coach", free: `${FREE_AI_DAILY_LIMIT} mensajes/día`, pro: "Ilimitado", elite: "Ilimitado" },
  { feature: "PACE IQ: Runner IQ, recuperación y riesgo de fatiga", free: false, pro: true, elite: true },
  { feature: "Predicciones de marca (Riegel, de 1 km a maratón)", free: false, pro: true, elite: true },
  { feature: "Probabilidad de cumplir tus objetivos", free: false, pro: true, elite: true },
  { feature: "Generador de planes de entrenamiento con IA", free: false, pro: true, elite: true },
  { feature: "Exportación de tus actividades a CSV", free: false, pro: false, elite: true },
  { feature: "Panel de entrenador y equipo", free: false, pro: false, elite: false, soon: true },
];

export function tierRank(t: PlanTier): number {
  return t === "elite" ? 2 : t === "pro" ? 1 : 0;
}

export function planByKey(k: PlanTier): PlanInfo {
  return PLANS.find((p) => p.key === k) ?? PLANS[0]!;
}

export function formatPrice(p: PlanInfo): string {
  return p.priceEur === 0 ? "0 €" : `${p.priceEur} €/mes`;
}
