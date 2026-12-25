import { createHmac, timingSafeEqual } from "node:crypto";

export function stravaEnv() {
  const clientId = process.env['STRAVA_CLIENT_ID'];
  const clientSecret = process.env['STRAVA_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    throw new Error("Faltan STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET");
  }
  return { clientId, clientSecret };
}

export function signState(userId: string, secret: string): string {
  const sig = createHmac("sha256", secret).update(userId).digest("hex");
  return `${userId}.${sig}`;
}

export function verifyState(state: string, secret: string): string | null {
  const idx = state.lastIndexOf(".");
  if (idx <= 0) return null;
  const userId = state.slice(0, idx);
  const sig = state.slice(idx + 1);
  const expected = createHmac("sha256", secret).update(userId).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId;
}

type StravaActivity = {
  id: number;
  name: string;
  sport_type?: string;
  type?: string;
  start_date: string;
  distance: number;
  moving_time: number;
  elapsed_time?: number;
  average_speed?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  total_elevation_gain?: number;
  kilojoules?: number;
  average_watts?: number;
  suffer_score?: number;
};

export function mapActivity(userId: string, a: StravaActivity) {
  const distanceM = Number(a.distance ?? 0);
  const movingTime = Number(a.moving_time ?? 0);
  const paceSPerKm = distanceM > 0 ? (movingTime / (distanceM / 1000)) : null;
  return {
    user_id: userId,
    source: "strava",
    external_id: String(a.id),
    name: a.name ?? "Actividad",
    sport_type: a.sport_type ?? a.type ?? "Run",
    started_at: a.start_date,
    distance_m: distanceM,
    moving_time_s: movingTime,
    elapsed_time_s: a.elapsed_time ?? null,
    avg_pace_s_per_km: paceSPerKm,
    avg_speed_ms: a.average_speed ?? null,
    avg_hr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    max_hr: a.max_heartrate ? Math.round(a.max_heartrate) : null,
    avg_cadence: a.average_cadence ? a.average_cadence * 2 : null,
    elevation_gain_m: a.total_elevation_gain ?? null,
    calories: a.kilojoules ? Math.round(a.kilojoules) : null,
    avg_power: a.average_watts ? Math.round(a.average_watts) : null,
    suffer_score: a.suffer_score ?? null,
    raw: a as unknown as Record<string, unknown>,
  };
}

const RUN_TYPES = ["Run", "TrailRun", "VirtualRun"];

/**
 * Importa actividades de carrera paginando (hasta 6 páginas x 100).
 * `afterEpoch` limita a las posteriores a esa fecha (segundos Unix).
 */
export async function importStravaActivities(
  userId: string,
  accessToken: string,
  afterEpoch?: number,
) {
  const all: StravaActivity[] = [];
  for (let page = 1; page <= 6; page++) {
    const qs = new URLSearchParams({ per_page: "100", page: String(page) });
    if (afterEpoch) qs.set("after", String(afterEpoch));
    const res = await fetch(`https://www.strava.com/api/v3/athlete/activities?${qs}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Strava activities [${res.status}]: ${await res.text()}`);
    }
    const list = (await res.json()) as StravaActivity[];
    all.push(...list);
    if (list.length < 100) break;
  }
  const rows = all
    .filter((a) => RUN_TYPES.includes(a.sport_type ?? a.type ?? ""))
    .map((a) => mapActivity(userId, a));
  if (rows.length === 0) return 0;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("activities")
    .upsert(rows as never, { onConflict: "user_id,source,external_id" });
  if (error) throw new Error(error.message);
  return rows.length;
}

/** Devuelve un access token válido, renovándolo si caducó. */
export async function getValidAccessToken(userId: string): Promise<string> {
  const { clientId, clientSecret } = stravaEnv();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: conn } = await supabaseAdmin
    .from("strava_connections")
    .select("access_token, refresh_token, expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (!conn) throw new Error("Strava no está vinculado");
  if (conn.expires_at && new Date(conn.expires_at).getTime() - 60_000 > Date.now()) {
    return conn.access_token;
  }
  const res = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: conn.refresh_token,
    }),
  });
  if (!res.ok) throw new Error(`Strava refresh [${res.status}]: ${await res.text()}`);
  const t = (await res.json()) as { access_token: string; refresh_token: string; expires_at: number };
  await supabaseAdmin
    .from("strava_connections")
    .update({
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: new Date(t.expires_at * 1000).toISOString(),
    })
    .eq("user_id", userId);
  return t.access_token;
}

type StravaDetail = {
  best_efforts?: { name: string; distance: number; elapsed_time: number; start_date?: string }[];
};

/**
 * Descarga los mejores esfuerzos oficiales de Strava (1 km, 1 milla, 5 K, 10 K,
 * media, maratón…) de las actividades aún no revisadas. Máximo `max` por llamada
 * para respetar el límite de Strava. Devuelve cuántas quedan pendientes.
 */
export async function syncBestEfforts(userId: string, accessToken: string, max = 25) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: pending } = await supabaseAdmin
    .from("activities")
    .select("id, external_id, started_at")
    .eq("user_id", userId)
    .eq("source", "strava")
    .eq("efforts_synced", false)
    .gte("distance_m", 1000)
    .order("started_at", { ascending: false })
    .limit(max);

  let done = 0;
  let rateLimited = false;
  for (const act of pending ?? []) {
    if (!act.external_id) continue;
    const res = await fetch(`https://www.strava.com/api/v3/activities/${act.external_id}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status === 429) {
      rateLimited = true;
      break;
    }
    if (!res.ok) continue;
    const detail = (await res.json()) as StravaDetail;
    const efforts = (detail.best_efforts ?? []).map((e) => ({
      user_id: userId,
      activity_external_id: act.external_id as string,
      name: e.name,
      distance_m: e.distance,
      elapsed_time_s: e.elapsed_time,
      started_at: e.start_date ?? act.started_at,
    }));
    if (efforts.length > 0) {
      const { error } = await supabaseAdmin
        .from("best_efforts")
        .upsert(efforts as never, { onConflict: "user_id,activity_external_id,name" });
      if (error) throw new Error(error.message);
    }
    await supabaseAdmin.from("activities").update({ efforts_synced: true } as never).eq("id", act.id);
    done++;
  }

  const { count } = await supabaseAdmin
    .from("activities")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("source", "strava")
    .eq("efforts_synced", false)
    .gte("distance_m", 1000);
  return { done, pending: count ?? 0, rateLimited };
}
