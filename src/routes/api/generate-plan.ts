import { createFileRoute } from "@tanstack/react-router";
import { Type } from "@google/genai";
import {
  GEMINI_MODEL,
  addDaysStr,
  aiErrorResponse,
  authenticate,
  buildAthleteContext,
  getGemini,
  jsonError,
  weekBounds,
} from "@/lib/ai.server";

interface Body {
  raceId?: string | null;
  weeks?: number;
  daysPerWeek?: number;
  notes?: string;
}

interface AiSession {
  day: number; // 1 = lunes … 7 = domingo
  title: string;
  description: string;
  distanceKm?: number;
}
interface AiPlan {
  name: string;
  level?: string;
  weeks: { week: number; sessions: AiSession[] }[];
}

export const Route = createFileRoute("/api/generate-plan")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await authenticate(request);
          if (auth instanceof Response) return auth;
          const { user, supabase } = auth;

          const { getServerTier } = await import("@/lib/billing.server");
          if ((await getServerTier(user.id)) === "free") {
            return jsonError(403, "El generador de planes es una función del plan Pro.", "PLAN_REQUIRED");
          }
          const ai = getGemini();
          if (ai instanceof Response) return ai;

          const body = (await request.json().catch(() => ({}))) as Body;
          const weeks = Math.min(16, Math.max(2, Math.round(Number(body.weeks) || 8)));
          const days = Math.min(7, Math.max(2, Math.round(Number(body.daysPerWeek) || 4)));

          let raceText = "Sin carrera objetivo: plan de mejora general de forma.";
          let raceName: string | null = null;
          let targetS: number | null = null;
          if (body.raceId) {
            const { data: race } = await supabase.from("races").select("*").eq("id", body.raceId).eq("user_id", user.id).maybeSingle();
            if (race) {
              raceName = race.name;
              targetS = race.goal_time_s;
              raceText = `Carrera objetivo: ${race.name}, el ${race.race_date}, ${race.distance_label ?? `${Number(race.distance_m) / 1000} km`}${race.goal_time_s ? `, objetivo ${Math.round(race.goal_time_s / 60)} minutos` : ""}.`;
            }
          }

          const context = await buildAthleteContext(supabase, user.id);
          const prompt = `Diseña un plan de entrenamiento de running de ${weeks} semanas con ${days} sesiones por semana.
${raceText}
${body.notes ? `Notas del atleta: ${String(body.notes).slice(0, 500)}\n` : ""}
Reglas: parte del volumen real del atleta (no subas más de un 10% semanal), incluye una semana de descarga cada 3-4 semanas, deja días de descanso, y si hay carrera termina con la puesta a punto. Cada sesión indica día (1=lunes … 7=domingo), título corto, descripción concreta (ritmos o sensaciones, series, calentamiento) y distancia aproximada en km. No inventes datos del atleta.

=== DATOS REALES DEL ATLETA ===
${context}`;

          const response = await ai.models.generateContent({
            model: GEMINI_MODEL,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  level: { type: Type.STRING },
                  weeks: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        week: { type: Type.INTEGER },
                        sessions: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              day: { type: Type.INTEGER },
                              title: { type: Type.STRING },
                              description: { type: Type.STRING },
                              distanceKm: { type: Type.NUMBER },
                            },
                            required: ["day", "title", "description"],
                          },
                        },
                      },
                      required: ["week", "sessions"],
                    },
                  },
                },
                required: ["name", "weeks"],
              },
              temperature: 0.5,
            },
          });

          let plan: AiPlan;
          try {
            plan = JSON.parse(response.text ?? "") as AiPlan;
          } catch {
            return jsonError(502, "La IA devolvió un plan ilegible. Inténtalo de nuevo.", "AI_ERROR");
          }
          if (!Array.isArray(plan.weeks) || plan.weeks.length === 0) {
            return jsonError(502, "La IA no devolvió semanas. Inténtalo de nuevo.", "AI_ERROR");
          }

          const startsOn = weekBounds().nextMonday;
          await supabase.from("training_plans").update({ is_active: false }).eq("user_id", user.id).eq("is_active", true);
          const { data: created, error: planErr } = await supabase
            .from("training_plans")
            .insert({
              user_id: user.id,
              name: String(plan.name || "Plan de entrenamiento").slice(0, 120),
              goal_race: raceName,
              target_time_s: targetS,
              weeks: plan.weeks.length,
              level: plan.level ? String(plan.level).slice(0, 60) : null,
              starts_on: startsOn,
              is_active: true,
              generated_by_ai: true,
            })
            .select("id")
            .single();
          if (planErr || !created) return jsonError(500, planErr?.message ?? "No se pudo guardar el plan.");

          const rows = plan.weeks.flatMap((w, wi) =>
            (w.sessions ?? []).map((s) => {
              const day = Math.min(7, Math.max(1, Math.round(Number(s.day) || 1)));
              return {
                plan_id: created.id,
                user_id: user.id,
                week_number: wi + 1,
                scheduled_on: addDaysStr(startsOn, wi * 7 + (day - 1)),
                title: String(s.title).slice(0, 160),
                description: s.description ? String(s.description).slice(0, 1500) : null,
                target_distance_m: s.distanceKm && s.distanceKm > 0 ? Math.round(s.distanceKm * 1000) : null,
              };
            }),
          );
          const { error: sErr } = await supabase.from("plan_sessions").insert(rows);
          if (sErr) return jsonError(500, sErr.message);
          return new Response(JSON.stringify({ ok: true, planId: created.id, sessions: rows.length }), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (error) {
          return aiErrorResponse(error);
        }
      },
    },
  },
});
