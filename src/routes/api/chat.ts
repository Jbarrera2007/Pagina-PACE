import { createFileRoute } from "@tanstack/react-router";
import {
  GEMINI_MODEL,
  aiErrorResponse,
  authenticate,
  buildAthleteContext,
  getGemini,
  jsonError,
  madridDay,
} from "@/lib/ai.server";
import { FREE_AI_DAILY_LIMIT } from "@/lib/plans";

const SYSTEM_PROMPT = `Eres el IA Coach de PACE, un entrenador profesional de running con experiencia en fisiología del ejercicio, periodización y prevención de lesiones.

Reglas:
- Responde en español, salvo que el usuario te hable en otro idioma.
- Tono cercano, directo y profesional. Sé concreto.
- Usa SOLO los datos del bloque "DATOS REALES DEL ATLETA". Nunca inventes sesiones, marcas ni fechas. Si falta un dato necesario, dilo y pide solo lo imprescindible.
- Cuando hables de "hoy", "esta semana" o "mañana", usa la fecha y hora indicadas en los datos. Plantea la semana de lunes a domingo y menciona los días concretos de las actividades que veas.
- Con datos suficientes, cita kilómetros, ritmos, frecuencia cardíaca, series y semanas.
- Usa markdown ligero. Máximo unas 250 palabras salvo que el usuario pida un plan detallado.
- Nunca des consejo médico. Ante dolor, lesión o síntomas, recomienda consultar a un profesional sanitario.
- Si te faltan al respeto o te insultan, responde con un toque chulesco y vacilón, pero siempre dentro de lo legal y sin insultar de verdad.`;

type ChatMessage = { role: "user" | "assistant"; content: string };
type ChatBody = { conversationId?: string; messages?: ChatMessage[] };

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await authenticate(request);
          if (auth instanceof Response) return auth;
          const { user, supabase } = auth;

          const ai = getGemini();
          if (ai instanceof Response) return ai;

          let body: ChatBody;
          try {
            body = (await request.json()) as ChatBody;
          } catch {
            return jsonError(400, "Petición no válida.");
          }
          const messages = (Array.isArray(body.messages) ? body.messages : [])
            .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
            .slice(-20)
            .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
          const last = messages[messages.length - 1];
          if (!last || last.role !== "user") return jsonError(400, "Falta el mensaje del usuario.");

          // ---- Límite diario: se aplica AQUÍ, en el servidor, según el plan real ----
          const { getServerTier } = await import("@/lib/billing.server");
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const tier = await getServerTier(user.id);
          const limit = tier === "free" ? FREE_AI_DAILY_LIMIT : null;
          const { data: used, error: usageErr } = await supabaseAdmin.rpc("bump_ai_usage", {
            _user: user.id,
            _day: madridDay(),
            _limit: limit as number,
          });
          if (usageErr) {
            console.error("[IA] bump_ai_usage:", usageErr.message);
            return jsonError(500, "No se pudo comprobar tu límite de uso. ¿Ejecutaste supabase/setup.sql?");
          }
          if (used === -1) {
            return jsonError(
              429,
              `Has usado tus ${FREE_AI_DAILY_LIMIT} mensajes gratuitos de hoy. Pasa a Pro para IA sin límite o vuelve mañana.`,
              "AI_LIMIT",
            );
          }

          const context = await buildAthleteContext(supabase, user.id);

          const conversationId = body.conversationId;
          if (conversationId) {
            const { error } = await supabase
              .from("chat_messages")
              .insert({ conversation_id: conversationId, user_id: user.id, role: "user", content: last.content });
            if (error) console.error("[IA] guardando mensaje:", error.message);
          }

          const stream = await ai.models.generateContentStream({
            model: GEMINI_MODEL,
            contents: messages.map((m) => ({
              role: m.role === "user" ? "user" : "model",
              parts: [{ text: m.content }],
            })),
            config: {
              systemInstruction: `${SYSTEM_PROMPT}\n\n=== DATOS REALES DEL ATLETA ===\n${context}`,
              temperature: 0.6,
            },
          });

          const encoder = new TextEncoder();
          let full = "";
          const body$ = new ReadableStream<Uint8Array>({
            async start(controller) {
              try {
                for await (const chunk of stream) {
                  const text = chunk.text ?? "";
                  if (!text) continue;
                  full += text;
                  controller.enqueue(encoder.encode(text));
                }
                if (conversationId && full) {
                  const { error } = await supabase
                    .from("chat_messages")
                    .insert({ conversation_id: conversationId, user_id: user.id, role: "assistant", content: full });
                  if (error) console.error("[IA] guardando respuesta:", error.message);
                  await supabase.from("chat_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
                }
                controller.close();
              } catch (e) {
                console.error("[IA] streaming:", e);
                controller.error(e);
              }
            },
          });

          return new Response(body$, {
            status: 200,
            headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
          });
        } catch (error) {
          return aiErrorResponse(error);
        }
      },
    },
  },
});
