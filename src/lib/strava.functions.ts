import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getStravaAuthUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { origin: string }) => data)
  .handler(async ({ data, context }) => {
    const { stravaEnv, signState } = await import("./strava.server");
    const { clientId, clientSecret } = stravaEnv();
    const state = signState(context.userId, clientSecret);
    const redirectUri = `${data.origin}/api/public/strava/callback`;
    const url =
      `https://www.strava.com/oauth/authorize?client_id=${encodeURIComponent(clientId)}` +
      `&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&approval_prompt=auto&scope=read,activity:read_all&state=${encodeURIComponent(state)}`;
    return { url };
  });

// strava_connections no es accesible con la sesión del usuario (guarda tokens):
// se lee siempre con privilegios de servidor.
export const getStravaStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("strava_connections")
      .select("athlete_id, last_sync_at")
      .eq("user_id", context.userId)
      .maybeSingle();
    const { count } = await context.supabase
      .from("activities")
      .select("id", { count: "exact", head: true })
      .eq("user_id", context.userId)
      .eq("source", "strava");
    return {
      connected: Boolean(data),
      athleteId: data?.athlete_id ?? null,
      lastSyncAt: data?.last_sync_at ?? null,
      activities: count ?? 0,
    };
  });

/**
 * Sincroniza. `full` reimporta el último año; si no, solo lo nuevo desde la
 * última sincronización. Cada llamada también procesa un lote de mejores
 * esfuerzos: el cliente repite mientras `effortsPending` > 0.
 */
export const syncStrava = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { full?: boolean; effortsOnly?: boolean } | undefined) => d ?? {})
  .handler(async ({ data, context }) => {
    const { getValidAccessToken, importStravaActivities, syncBestEfforts } = await import(
      "./strava.server"
    );
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const accessToken = await getValidAccessToken(context.userId);

    let imported = 0;
    if (!data.effortsOnly) {
      const { data: conn } = await supabaseAdmin
        .from("strava_connections")
        .select("last_sync_at")
        .eq("user_id", context.userId)
        .maybeSingle();
      const yearAgo = Math.floor(Date.now() / 1000) - 365 * 86400;
      const incremental = conn?.last_sync_at
        ? Math.floor(new Date(conn.last_sync_at).getTime() / 1000) - 7 * 86400
        : yearAgo;
      imported = await importStravaActivities(
        context.userId,
        accessToken,
        data.full ? yearAgo : Math.max(incremental, yearAgo),
      );
      await supabaseAdmin
        .from("strava_connections")
        .update({ last_sync_at: new Date().toISOString() })
        .eq("user_id", context.userId);
    }
    const efforts = await syncBestEfforts(context.userId, accessToken);
    return { imported, effortsPending: efforts.pending, rateLimited: efforts.rateLimited };
  });

export const disconnectStrava = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("strava_connections").delete().eq("user_id", context.userId);
    return { ok: true };
  });
