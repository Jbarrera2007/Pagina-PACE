import { createFileRoute } from "@tanstack/react-router";

/**
 * Diagnóstico: abre http://localhost:8080/api/health para ver qué falta configurar.
 * Con ?ai=1 hace además una llamada mínima real a Gemini.
 * Nunca devuelve valores secretos, solo si existen.
 */
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const has = (k: string) => Boolean(process.env[k]);
        const checks: Record<string, unknown> = {
          env: {
            SUPABASE_URL: has("SUPABASE_URL"),
            SUPABASE_PUBLISHABLE_KEY: has("SUPABASE_PUBLISHABLE_KEY"),
            SUPABASE_SERVICE_ROLE_KEY: has("SUPABASE_SERVICE_ROLE_KEY"),
            GEMINI_API_KEY: has("GEMINI_API_KEY"),
            STRAVA_CLIENT_ID: has("STRAVA_CLIENT_ID"),
            STRAVA_CLIENT_SECRET: has("STRAVA_CLIENT_SECRET"),
            STRIPE_SECRET_KEY: has("STRIPE_SECRET_KEY"),
            STRIPE_WEBHOOK_SECRET: has("STRIPE_WEBHOOK_SECRET"),
            STRIPE_PRICE_PRO: has("STRIPE_PRICE_PRO"),
            STRIPE_PRICE_ELITE: has("STRIPE_PRICE_ELITE"),
          },
        };

        // Base de datos: ¿existen las tablas y la clave de servicio funciona?
        if (has("SUPABASE_URL") && has("SUPABASE_SERVICE_ROLE_KEY")) {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const tables = ["profiles", "activities", "races", "goals", "best_efforts", "ai_usage", "subscriptions", "strava_connections"] as const;
            const result: Record<string, string> = {};
            for (const t of tables) {
              const { error } = await supabaseAdmin.from(t).select("*", { head: true, count: "exact" }).limit(1);
              result[t] = error ? `ERROR: ${error.message}` : "ok";
            }
            checks["database"] = result;
          } catch (e) {
            checks["database"] = `ERROR: ${e instanceof Error ? e.message : String(e)}`;
          }
        } else {
          checks["database"] = "no comprobada (faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY)";
        }

        if (new URL(request.url).searchParams.get("ai") === "1") {
          try {
            const { GoogleGenAI } = await import("@google/genai");
            const { GEMINI_MODEL } = await import("@/lib/ai.server");
            const ai = new GoogleGenAI({ apiKey: process.env["GEMINI_API_KEY"] ?? "" });
            const r = await ai.models.generateContent({ model: GEMINI_MODEL, contents: "Responde solo: ok" });
            checks["gemini"] = { model: GEMINI_MODEL, reply: (r.text ?? "").slice(0, 40) };
          } catch (e) {
            checks["gemini"] = `ERROR: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
          }
        }
        return new Response(JSON.stringify(checks, null, 2), {
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      },
    },
  },
});
