import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Locked, usePlanTier } from "@/components/dashboard/plan";
import { useRaces } from "@/hooks/use-races-goals";
import { supabase } from "@/integrations/supabase/client";

const input =
  "w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary";

/** Genera un plan con la IA a partir de tus datos reales y lo guarda en tu cuenta. */
export function PlanGenerator({ onCreated }: { onCreated: () => void }) {
  const { isPro } = usePlanTier();
  const { races } = useRaces();
  const upcoming = races.filter((r) => r.status === "planned" && r.race_date >= new Date().toISOString().slice(0, 10));
  const [raceId, setRaceId] = useState("");
  const [weeks, setWeeks] = useState("8");
  const [days, setDays] = useState("4");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) throw new Error("Sesión no iniciada");
      const res = await fetch("/api/generate-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ raceId: raceId || null, weeks: Number(weeks), daysPerWeek: Number(days), notes }),
      });
      if (!res.ok) {
        let msg = `Error ${res.status}`;
        try { msg = (await res.json()).error ?? msg; } catch { /* sin cuerpo JSON */ }
        throw new Error(msg);
      }
      toast.success("Plan generado");
      onCreated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo generar el plan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="surface-panel p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-primary" /> Generar plan con IA</h2>
      <p className="mt-1 text-xs text-muted-foreground">Usa tu volumen real, tus marcas y tu carrera objetivo. El plan empieza el próximo lunes y sustituye al activo.</p>
      <div className="mt-4">
        <Locked locked={!isPro} teaser="Planes semanales personalizados con tu carrera objetivo, generados por la IA.">
          <div className="grid gap-2 sm:grid-cols-2">
            <select value={raceId} onChange={(e) => setRaceId(e.target.value)} className={`${input} sm:col-span-2`}>
              <option value="">Sin carrera objetivo (mejorar forma)</option>
              {upcoming.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.race_date}</option>)}
            </select>
            <label className="text-xs text-muted-foreground">Semanas
              <select value={weeks} onChange={(e) => setWeeks(e.target.value)} className={`${input} mt-1`}>
                {[4, 6, 8, 10, 12, 16].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="text-xs text-muted-foreground">Sesiones por semana
              <select value={days} onChange={(e) => setDays(e.target.value)} className={`${input} mt-1`}>
                {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (lesiones, días no disponibles…)" className={`${input} sm:col-span-2`} />
            <button onClick={() => void generate()} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-4 py-2.5 text-xs font-medium text-primary-foreground transition-transform hover:scale-[1.02] disabled:opacity-60 sm:col-span-2">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {busy ? "Generando (puede tardar unos segundos)…" : "Generar plan"}
            </button>
          </div>
        </Locked>
      </div>
    </div>
  );
}
