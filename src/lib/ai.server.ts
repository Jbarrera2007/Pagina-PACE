import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { GoogleGenAI } from "@google/genai";
import type { Database } from "@/integrations/supabase/types";

export const GEMINI_MODEL = process.env["GEMINI_MODEL"] || "gemini-3.5-flash-lite";
const TZ = "Europe/Madrid";

export function jsonError(status: number, error: string, code?: string): Response {
  return new Response(JSON.stringify({ error, ...(code ? { code } : {}) }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export interface AuthedRequest {
  user: User;
  supabase: SupabaseClient<Database>;
}

/** Valida el Bearer token y devuelve un cliente Supabase que actúa como ese usuario. */
export async function authenticate(request: Request): Promise<AuthedRequest | Response> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return jsonError(401, "Sesión no iniciada.");
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return jsonError(500, "Falta SUPABASE_URL o SUPABASE_PUBLISHABLE_KEY en el .env.");
  const supabase = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return jsonError(401, "Sesión no válida. Vuelve a iniciar sesión.");
  return { user: data.user, supabase };
}

export function getGemini(): GoogleGenAI | Response {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) return jsonError(500, "Falta GEMINI_API_KEY en el .env del servidor.");
  return new GoogleGenAI({ apiKey });
}

/** Traduce errores del proveedor de IA a mensajes comprensibles. */
export function aiErrorResponse(err: unknown): Response {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[IA] error de Gemini:", msg);
  if (/API key|API_KEY|PERMISSION_DENIED|UNAUTHENTICATED|\b40[13]\b/i.test(msg)) {
    return jsonError(502, "La clave de Gemini (GEMINI_API_KEY) no es válida o no tiene permiso.", "AI_KEY");
  }
  if (/\b404\b|not found|is not supported/i.test(msg)) {
    return jsonError(502, `El modelo de IA «${GEMINI_MODEL}» no está disponible para tu clave. Cambia GEMINI_MODEL en el .env.`, "AI_MODEL");
  }
  if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return jsonError(503, "La IA ha superado su cuota en este momento. Inténtalo de nuevo en unos minutos.", "AI_QUOTA");
  }
  return jsonError(502, "La IA no ha podido responder ahora mismo. Inténtalo de nuevo.", "AI_ERROR");
}

/* ------------------------------ Fecha en Madrid ----------------------------- */

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export function madridDay(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function weekdayIndex(d: Date): number {
  const w = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d);
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(w);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekBounds(now: Date = new Date()) {
  const today = madridDay(now);
  const monday = addDays(today, -weekdayIndex(now));
  return { today, monday, sunday: addDays(monday, 6), prevMonday: addDays(monday, -7), nextMonday: addDays(monday, 7) };
}

export function addDaysStr(day: string, n: number) {
  return addDays(day, n);
}

function labelDay(iso: string): string {
  const d = new Date(iso);
  const wd = WEEKDAYS[weekdayIndex(d)] ?? "";
  return `${wd} ${madridDay(d)}`;
}

function fmtT(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}
function fmtPace(sPerKm: number): string {
  const m = Math.floor(sPerKm / 60), s = Math.round(sPerKm % 60);
  return `${m}:${String(s).padStart(2, "0")}/km`;
}

/** Contexto REAL del atleta para el prompt: fecha, perfil, semanas, sesiones, marcas, carreras y objetivos. */
export async function buildAthleteContext(supabase: SupabaseClient<Database>, userId: string): Promise<string> {
  const now = new Date();
  const wb = weekBounds(now);
  const since = new Date(now.getTime() - 45 * 86_400_000).toISOString();

  const [prof, acts, eff, races, goals] = await Promise.all([
    supabase.from("profiles").select("full_name,city,birth_date,weight_kg,height_cm,max_hr,resting_hr,weekly_target_km").eq("id", userId).maybeSingle(),
    supabase.from("activities")
      .select("name,started_at,distance_m,moving_time_s,avg_pace_s_per_km,avg_hr,max_hr,elevation_gain_m,suffer_score")
      .eq("user_id", userId).gte("started_at", since).order("started_at", { ascending: false }).limit(60),
    supabase.from("best_efforts").select("name,elapsed_time_s,started_at").eq("user_id", userId),
    supabase.from("races").select("name,race_date,distance_label,distance_m,goal_time_s,status").eq("user_id", userId).eq("status", "planned").gte("race_date", wb.today).order("race_date").limit(10),
    supabase.from("goals").select("label,goal_type,target_value,unit,due_date,target_time_s").eq("user_id", userId).eq("status", "active").limit(10),
  ]);

  const runs = acts.data ?? [];
  const sumKm = (from: string, to: string) =>
    runs.filter((r) => { const d = madridDay(new Date(r.started_at)); return d >= from && d <= to; })
      .reduce((s, r) => s + Number(r.distance_m) / 1000, 0);
  const countIn = (from: string, to: string) =>
    runs.filter((r) => { const d = madridDay(new Date(r.started_at)); return d >= from && d <= to; }).length;

  const hoy = new Intl.DateTimeFormat("es-ES", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(now);

  const bestByName = new Map<string, number>();
  for (const e of eff.data ?? []) {
    const c = bestByName.get(e.name);
    if (c === undefined || e.elapsed_time_s < c) bestByName.set(e.name, e.elapsed_time_s);
  }

  const lines: string[] = [];
  lines.push(`FECHA Y HORA ACTUAL (Madrid): ${hoy}. La semana va de lunes ${wb.monday} a domingo ${wb.sunday}.`);
  const p = prof.data;
  if (p) {
    const bits = [
      p.full_name && `nombre: ${p.full_name}`, p.city && `ciudad: ${p.city}`,
      p.birth_date && `nacimiento: ${p.birth_date}`, p.weight_kg && `peso: ${p.weight_kg} kg`,
      p.height_cm && `altura: ${p.height_cm} cm`, p.max_hr && `FC máx: ${p.max_hr}`,
      p.resting_hr && `FC reposo: ${p.resting_hr}`, p.weekly_target_km && `objetivo semanal: ${p.weekly_target_km} km`,
    ].filter(Boolean);
    lines.push(`PERFIL: ${bits.length ? bits.join(", ") : "sin datos rellenados"}.`);
  }
  lines.push(
    `VOLUMEN: esta semana (lunes→hoy) ${sumKm(wb.monday, wb.today).toFixed(1)} km en ${countIn(wb.monday, wb.today)} sesiones; ` +
      `semana pasada ${sumKm(wb.prevMonday, addDays(wb.monday, -1)).toFixed(1)} km en ${countIn(wb.prevMonday, addDays(wb.monday, -1))} sesiones.`,
  );
  if (runs.length === 0) {
    lines.push("ENTRENAMIENTOS: no hay actividades registradas en los últimos 45 días (puede que Strava no esté conectado). No inventes sesiones.");
  } else {
    lines.push("ÚLTIMOS ENTRENAMIENTOS (más reciente primero):");
    for (const r of runs.slice(0, 25)) {
      const km = Number(r.distance_m) / 1000;
      lines.push(
        `- ${labelDay(r.started_at)} · ${r.name ?? "Entrenamiento"} · ${km.toFixed(2)} km · ${fmtT(r.moving_time_s)}` +
          `${r.avg_pace_s_per_km ? ` · ${fmtPace(Number(r.avg_pace_s_per_km))}` : ""}` +
          `${r.avg_hr ? ` · FC ${r.avg_hr}` : ""}${Number(r.elevation_gain_m) > 0 ? ` · +${Math.round(Number(r.elevation_gain_m))} m` : ""}`,
      );
    }
  }
  if (bestByName.size > 0) {
    lines.push("MEJORES MARCAS REALES (Strava): " + [...bestByName.entries()].map(([n, t]) => `${n} ${fmtT(t)}`).join(" · "));
  }
  if ((races.data ?? []).length > 0) {
    lines.push("PRÓXIMAS CARRERAS DEL USUARIO:");
    for (const r of races.data ?? []) {
      lines.push(`- ${r.race_date} · ${r.name} · ${r.distance_label ?? `${Number(r.distance_m) / 1000} km`}${r.goal_time_s ? ` · objetivo ${fmtT(r.goal_time_s)}` : ""}`);
    }
  }
  if ((goals.data ?? []).length > 0) {
    lines.push("OBJETIVOS ACTIVOS: " + (goals.data ?? []).map((g) => g.label + (g.due_date ? ` (${g.due_date})` : "")).join(" · "));
  }
  return lines.join("\n");
}
