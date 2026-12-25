import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Flag, Plus, Target, Trash2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Panel, PremiumPanel } from "@/components/dashboard/sections";
import { usePlanTier } from "@/components/dashboard/plan";
import { useAthleteData } from "@/hooks/use-athlete";
import {
  DISTANCE_OPTIONS,
  useGoals,
  useRaces,
  type Goal,
  type Race,
} from "@/hooks/use-races-goals";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { assessGoal, fmtTime, parseTime, predict, predictAll } from "@/lib/predictions";

const input =
  "w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary";
const btnPrimary =
  "rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-transform hover:scale-[1.03] disabled:opacity-60";
const btnGhost = "rounded-full border border-border px-4 py-2 text-xs transition-colors hover:bg-secondary";

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function daysUntil(date: string): number {
  const d = new Date(`${date}T00:00:00`).getTime();
  return Math.round((d - new Date(`${todayStr()}T00:00:00`).getTime()) / 86_400_000);
}
function fmtDate(date: string | null): string {
  if (!date) return "Sin fecha";
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? "Sin fecha"
    : d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}
function distLabel(m: number, label?: string | null): string {
  if (label) return label;
  const f = DISTANCE_OPTIONS.find((o) => o.m === m);
  return f ? f.label : `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 2)} km`;
}

/* ------------------------- Selector de distancia ------------------------- */

interface DistValue {
  choice: string; // etiqueta de DISTANCE_OPTIONS
  customKm: string;
}
function resolveDistance(v: DistValue): { m: number; label: string } | null {
  const opt = DISTANCE_OPTIONS.find((o) => o.label === v.choice);
  if (opt && opt.m > 0) return { m: opt.m, label: opt.label };
  const km = Number(v.customKm.replace(",", "."));
  if (!Number.isFinite(km) || km <= 0 || km > 300) return null;
  return { m: Math.round(km * 1000), label: `${v.customKm.replace(".", ",")} km` };
}
function DistancePicker({ value, onChange }: { value: DistValue; onChange: (v: DistValue) => void }) {
  const custom = DISTANCE_OPTIONS.find((o) => o.label === value.choice)?.m === 0;
  return (
    <div className="grid grid-cols-2 gap-2">
      <select value={value.choice} onChange={(e) => onChange({ ...value, choice: e.target.value })} className={input}>
        {DISTANCE_OPTIONS.map((o) => (
          <option key={o.label} value={o.label}>{o.label}</option>
        ))}
      </select>
      {custom ? (
        <input
          value={value.customKm}
          onChange={(e) => onChange({ ...value, customKm: e.target.value })}
          placeholder="km (ej. 6,2)"
          inputMode="decimal"
          className={input}
        />
      ) : (
        <div className="grid place-items-center text-[11px] text-muted-foreground">distancia estándar</div>
      )}
    </div>
  );
}

/* ----------------------------- Formulario carrera ---------------------------- */

function RaceForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: Race;
  onSave: (r: {
    name: string; race_date: string; distance_m: number; distance_label: string;
    location: string | null; goal_time_s: number | null; result_time_s: number | null; notes: string | null; status: string;
  }) => Promise<void>;
  onCancel: () => void;
}) {
  const initOpt = initial ? DISTANCE_OPTIONS.find((o) => o.m === Number(initial.distance_m)) : undefined;
  const [name, setName] = useState(initial?.name ?? "");
  const [date, setDate] = useState(initial?.race_date ?? "");
  const [dist, setDist] = useState<DistValue>({
    choice: initOpt?.label ?? (initial ? "Cross / otra distancia" : "10 km"),
    customKm: initial && !initOpt ? String(Number(initial.distance_m) / 1000) : "",
  });
  const [goal, setGoal] = useState(initial?.goal_time_s ? fmtTime(initial.goal_time_s) : "");
  const [result, setResult] = useState(initial?.result_time_s ? fmtTime(initial.result_time_s) : "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!name.trim()) { toast.error("Ponle un nombre a la carrera"); return; }
    if (!date) { toast.error("Elige la fecha"); return; }
    const d = resolveDistance(dist);
    if (!d) { toast.error("Distancia no válida"); return; }
    const g = goal.trim() ? parseTime(goal) : null;
    if (goal.trim() && g === null) { toast.error("Objetivo no válido. Usa 1:19:30 o 19:45"); return; }
    const r = result.trim() ? parseTime(result) : null;
    if (result.trim() && r === null) { toast.error("Resultado no válido. Usa 1:19:30 o 19:45"); return; }
    setSaving(true);
    try {
      await onSave({
        name: name.trim(), race_date: date, distance_m: d.m, distance_label: d.label,
        location: location.trim() || null, goal_time_s: g, result_time_s: r, notes: notes.trim() || null,
        status: r ? "done" : (initial?.status === "cancelled" ? "cancelled" : "planned"),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (ej. Cross de Álora)" className={input} />
      <div className="grid grid-cols-2 gap-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
        <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Lugar (opcional)" className={input} />
      </div>
      <DistancePicker value={dist} onChange={setDist} />
      <div className="grid grid-cols-2 gap-2">
        <input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Objetivo (ej. 19:30)" className={input} />
        <input value={result} onChange={(e) => setResult(e.target.value)} placeholder="Resultado (si ya la corriste)" className={input} />
      </div>
      <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (opcional)" className={input} />
      <div className="flex gap-2 pt-1">
        <button onClick={() => void submit()} disabled={saving} className={btnPrimary}>{saving ? "Guardando…" : "Guardar"}</button>
        <button onClick={onCancel} className={btnGhost}>Cancelar</button>
      </div>
    </div>
  );
}

/* ---------------------------------- Carreras --------------------------------- */

export function RacesSection() {
  const { races, loading, error, add, update, remove } = useRaces();
  const athlete = useAthleteData();
  const { isPro } = usePlanTier();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const today = todayStr();
  const upcoming = useMemo(() => races.filter((r) => r.status === "planned" && r.race_date >= today), [races, today]);
  const past = useMemo(
    () => races.filter((r) => !(r.status === "planned" && r.race_date >= today)).sort((a, b) => b.race_date.localeCompare(a.race_date)),
    [races, today],
  );
  const predictions = useMemo(
    () => predictAll(athlete.efforts, { weeklyKm4w: athlete.weeklyKm4w }),
    [athlete.efforts, athlete.weeklyKm4w],
  );

  async function handleDelete(id: string) {
    if (!window.confirm("¿Eliminar esta carrera?")) return;
    try { await remove(id); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo eliminar"); }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Mis carreras</h2>
          <p className="text-xs text-muted-foreground">Añade las que quieras correr: de 800 m a maratón, cross o la distancia que sea.</p>
        </div>
        {!adding && <button onClick={() => setAdding(true)} className={btnPrimary}><Plus className="mr-1 inline size-3.5" />Añadir carrera</button>}
      </div>

      {error && <p className="rounded-xl border border-destructive/40 p-3 text-xs text-destructive">No se pudieron cargar las carreras: {error}. ¿Ejecutaste el SQL de supabase/setup.sql?</p>}

      {adding && (
        <div className="surface-panel p-5">
          <RaceForm
            onSave={async (r) => { await add(r); setAdding(false); toast.success("Carrera añadida"); }}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}

      {loading ? (
        <div className="surface-panel p-5 text-xs text-muted-foreground">Cargando…</div>
      ) : upcoming.length === 0 && !adding ? (
        <div className="surface-panel p-8 text-center">
          <Flag className="mx-auto size-5 text-primary" />
          <p className="mt-3 text-sm font-medium">Todavía no tienes carreras próximas</p>
          <p className="mt-1 text-xs text-muted-foreground">Pulsa «Añadir carrera» para crear la primera.</p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          {upcoming.map((r) => {
            const pred = isPro
              ? predict({ key: "r", label: r.name, distanceM: Number(r.distance_m) }, athlete.efforts, {
                  weeklyKm4w: athlete.weeklyKm4w,
                })
              : null;
            return (
              <motion.div key={r.id} layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="surface-panel p-5">
                {editing === r.id ? (
                  <RaceForm
                    initial={r}
                    onSave={async (v) => { await update(r.id, v); setEditing(null); }}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary"><Flag className="size-4" /></span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{r.name}</p>
                        <p className="text-xs text-muted-foreground">{fmtDate(r.race_date)}{r.location ? ` · ${r.location}` : ""}</p>
                      </div>
                      <button onClick={() => setEditing(r.id)} className="ml-auto rounded-full border border-border px-3 py-1 text-[11px] text-muted-foreground hover:text-foreground">Editar</button>
                    </div>
                    <div className="mt-4 flex items-end justify-between">
                      <div>
                        <p className="font-display text-2xl font-semibold">{Math.max(0, daysUntil(r.race_date))}</p>
                        <p className="text-xs text-muted-foreground">{daysUntil(r.race_date) === 0 ? "¡es hoy!" : "días restantes"}</p>
                      </div>
                      {r.goal_time_s && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">Objetivo {fmtTime(r.goal_time_s)}</span>}
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {distLabel(Number(r.distance_m), r.distance_label)}
                      {pred ? ` · estimación actual ${fmtTime(pred.timeS)}` : ""}
                    </p>
                    {r.notes && <p className="mt-2 text-xs text-muted-foreground">{r.notes}</p>}
                  </>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {past.length > 0 && (
        <Panel title="Carreras pasadas" subtitle={`${past.length}`}>
          <div className="divide-y divide-border">
            {past.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                {editing === r.id ? (
                  <div className="w-full">
                    <RaceForm initial={r} onSave={async (v) => { await update(r.id, v); setEditing(null); }} onCancel={() => setEditing(null)} />
                  </div>
                ) : (
                  <>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{r.name}</p>
                      <p className="text-xs text-muted-foreground">{fmtDate(r.race_date)} · {distLabel(Number(r.distance_m), r.distance_label)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {r.result_time_s ? (
                        <span className="font-display text-lg font-semibold">{fmtTime(r.result_time_s)}</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">sin resultado</span>
                      )}
                      {r.goal_time_s && <span className="text-xs text-muted-foreground">obj. {fmtTime(r.goal_time_s)}</span>}
                      <button onClick={() => setEditing(r.id)} className="text-[11px] text-primary hover:underline">{r.result_time_s ? "Editar" : "Añadir resultado"}</button>
                      <button onClick={() => void handleDelete(r.id)} aria-label="Eliminar" className="text-muted-foreground hover:text-destructive"><Trash2 className="size-3.5" /></button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}

      <PremiumPanel
        title="Predicción de marca"
        subtitle="Riegel sobre tus mejores esfuerzos reales"
        teaser="Predicciones de 1 500 m a maratón calculadas con tus mejores marcas de Strava."
      >
        {predictions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            Todavía no hay datos suficientes. Sincroniza Strava en Perfil y corre al menos una sesión de 3 km o más en los últimos 120 días.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {predictions.map((p) => (
              <div key={p.key} className="rounded-2xl border border-border p-4">
                <p className="text-xs text-muted-foreground">{p.label}</p>
                <p className="mt-2 font-display text-2xl font-semibold">{fmtTime(p.timeS)}</p>
                <p className="mt-1 text-[11px] text-primary">fiabilidad {p.reliability}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">a partir de {p.basedOn}</p>
                {p.warning && <p className="mt-1 text-[11px] text-muted-foreground">{p.warning}</p>}
              </div>
            ))}
          </div>
        )}
      </PremiumPanel>
    </div>
  );
}

/* --------------------------------- Objetivos --------------------------------- */

type GoalKind = "race_time" | "weekly_km" | "monthly_km" | "custom";
const KIND_LABEL: Record<GoalKind, string> = {
  race_time: "Tiempo en una carrera",
  weekly_km: "Kilómetros por semana",
  monthly_km: "Kilómetros al mes",
  custom: "Objetivo personalizado",
};

function weekStart(d = new Date()): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function GoalForm({
  races,
  onSave,
  onCancel,
  onNewRace,
}: {
  races: Race[];
  onSave: (g: Parameters<ReturnType<typeof useGoals>["add"]>[0]) => Promise<void>;
  onCancel: () => void;
  onNewRace: ReturnType<typeof useRaces>["add"];
}) {
  const [kind, setKind] = useState<GoalKind>("race_time");
  const planned = races.filter((r) => r.status === "planned" && r.race_date >= todayStr());
  const [raceId, setRaceId] = useState<string>(planned[0]?.id ?? "__new");
  const [target, setTarget] = useState("");
  const [label, setLabel] = useState("");
  const [km, setKm] = useState("");
  const [due, setDue] = useState("");
  const [unit, setUnit] = useState("");
  // nueva carrera en línea
  const [nName, setNName] = useState("");
  const [nDate, setNDate] = useState("");
  const [nDist, setNDist] = useState<DistValue>({ choice: "10 km", customKm: "" });
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      if (kind === "race_time") {
        const t = parseTime(target);
        if (!t) throw new Error("Pon un tiempo objetivo válido (ej. 19:30 o 1:19:30)");
        let race: Race | { id: string; name: string; distance_m: number; race_date: string } | undefined;
        if (raceId === "__new") {
          if (!nName.trim() || !nDate) throw new Error("Rellena nombre y fecha de la nueva carrera");
          const d = resolveDistance(nDist);
          if (!d) throw new Error("Distancia no válida");
          await onNewRace({ name: nName.trim(), race_date: nDate, distance_m: d.m, distance_label: d.label, goal_time_s: t, status: "planned" });
          const { data: user } = await supabase.auth.getUser();
          const { data: created } = await supabase
            .from("races").select("*").eq("user_id", user.user?.id ?? "").eq("name", nName.trim()).eq("race_date", nDate)
            .order("created_at", { ascending: false }).limit(1).maybeSingle();
          if (!created) throw new Error("No se pudo crear la carrera");
          race = created;
        } else {
          race = races.find((r) => r.id === raceId);
        }
        if (!race) throw new Error("Elige una carrera");
        await onSave({
          label: label.trim() || `${race.name}: ${fmtTime(t)}`,
          goal_type: "race_time",
          race_id: race.id,
          distance_m: Number(race.distance_m),
          target_time_s: t,
          due_date: race.race_date,
          unit: "s",
        });
      } else {
        const v = Number(km.replace(",", "."));
        if (!Number.isFinite(v) || v <= 0) throw new Error("Pon un valor objetivo mayor que 0");
        const defaultLabel =
          kind === "weekly_km" ? `${v} km por semana` : kind === "monthly_km" ? `${v} km al mes` : "Nuevo objetivo";
        if (kind === "custom" && !label.trim()) throw new Error("Ponle un nombre al objetivo");
        await onSave({
          label: label.trim() || defaultLabel,
          goal_type: kind,
          target_value: v,
          unit: kind === "custom" ? unit.trim() || null : "km",
          due_date: due || null,
        });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
      setSaving(false);
      return;
    }
    setSaving(false);
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border p-4">
      <select value={kind} onChange={(e) => setKind(e.target.value as GoalKind)} className={input}>
        {(Object.keys(KIND_LABEL) as GoalKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
      </select>

      {kind === "race_time" && (
        <>
          <select value={raceId} onChange={(e) => setRaceId(e.target.value)} className={input}>
            {planned.map((r) => <option key={r.id} value={r.id}>{r.name} · {fmtDate(r.race_date)}</option>)}
            <option value="__new">+ Nueva carrera…</option>
          </select>
          {raceId === "__new" && (
            <div className="space-y-2 rounded-xl border border-dashed border-border p-3">
              <input value={nName} onChange={(e) => setNName(e.target.value)} placeholder="Nombre de la carrera" className={input} />
              <input type="date" value={nDate} onChange={(e) => setNDate(e.target.value)} className={input} />
              <DistancePicker value={nDist} onChange={setNDist} />
            </div>
          )}
          <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Tiempo objetivo (ej. 19:30 o 1:19:30)" className={input} />
        </>
      )}

      {(kind === "weekly_km" || kind === "monthly_km" || kind === "custom") && (
        <div className="grid grid-cols-2 gap-2">
          <input value={km} onChange={(e) => setKm(e.target.value)} placeholder={kind === "custom" ? "Valor objetivo" : "Kilómetros"} inputMode="decimal" className={input} />
          {kind === "custom" ? (
            <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unidad (ej. sesiones)" className={input} />
          ) : (
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} aria-label="Fecha límite (opcional)" />
          )}
        </div>
      )}
      {(kind === "custom" || kind === "race_time") && (
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={kind === "custom" ? "Nombre del objetivo" : "Nombre (opcional)"} className={input} />
      )}
      {kind === "custom" && <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} aria-label="Fecha límite (opcional)" />}

      <div className="flex gap-2 pt-1">
        <button onClick={() => void submit()} disabled={saving} className={btnPrimary}>{saving ? "Guardando…" : "Crear objetivo"}</button>
        <button onClick={onCancel} className={btnGhost}>Cancelar</button>
      </div>
    </div>
  );
}

function GoalCard({
  goal, race, progress, onDelete, onUpdate,
}: {
  goal: Goal;
  race?: Race | undefined;
  progress: { pct: number; line: string; sub?: string | undefined };
  onDelete: () => void;
  onUpdate: (g: Partial<Goal>) => Promise<void>;
}) {
  const [manual, setManual] = useState(String(goal.current_value ?? 0));
  return (
    <div className="rounded-2xl border border-border p-4">
      <div className="flex items-start justify-between gap-2 text-sm">
        <span className="flex min-w-0 items-center gap-2">
          <Target className="size-3.5 shrink-0 text-primary" />
          <span className="truncate font-medium">{goal.label}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className="text-muted-foreground">{progress.pct}%</span>
          <button onClick={() => void onUpdate({ status: "completed" })} className="text-[11px] text-primary hover:underline">Marcar cumplido</button>
          <button onClick={onDelete} aria-label="Eliminar" className="text-muted-foreground hover:text-destructive"><Trash2 className="size-3.5" /></button>
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
        <motion.div initial={{ width: 0 }} animate={{ width: `${progress.pct}%` }} transition={{ duration: 0.8 }} className="h-full rounded-full bg-primary" />
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        {KIND_LABEL[(goal.goal_type as GoalKind)] ?? "Objetivo"}
        {goal.due_date ? ` · ${fmtDate(goal.due_date)}${daysUntil(goal.due_date) >= 0 ? ` (${daysUntil(goal.due_date)} días)` : ""}` : ""}
        {race ? ` · ${distLabel(Number(race.distance_m), race.distance_label)}` : ""}
      </p>
      <p className="mt-1 text-xs">{progress.line}</p>
      {progress.sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{progress.sub}</p>}
      {goal.goal_type === "custom" && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Llevo</span>
          <input value={manual} onChange={(e) => setManual(e.target.value)} onBlur={() => { const v = Number(manual.replace(",", ".")); if (Number.isFinite(v) && v >= 0) void onUpdate({ current_value: v }); }} inputMode="decimal" className="w-20 rounded-lg border border-border bg-background px-2 py-1" />
          <span className="text-muted-foreground">de {goal.target_value} {goal.unit ?? ""}</span>
        </div>
      )}
    </div>
  );
}

const PR_NAMES: { name: string; label: string; m: number }[] = [
  { name: "1k", label: "1 km", m: 1000 },
  { name: "1 mile", label: "1 milla", m: 1609.34 },
  { name: "2 mile", label: "2 millas", m: 3218.69 },
  { name: "5k", label: "5 km", m: 5000 },
  { name: "10k", label: "10 km", m: 10000 },
  { name: "Half-Marathon", label: "Media maratón", m: 21097.5 },
  { name: "Marathon", label: "Maratón", m: 42195 },
];

interface ManualPR { id: string; distance_key: string; time_s: number; achieved_at: string }

export function GoalsSection() {
  const { user } = useAuth();
  const { goals, loading, error, add, update, remove } = useGoals();
  const racesApi = useRaces();
  const athlete = useAthleteData();
  const { isPro } = usePlanTier();
  const [creating, setCreating] = useState(false);
  const [manualPRs, setManualPRs] = useState<ManualPR[]>([]);
  const [prDist, setPrDist] = useState("800 m");
  const [prTime, setPrTime] = useState("");
  const [prDate, setPrDate] = useState(todayStr());

  async function loadPRs() {
    if (!user) return;
    const { data } = await supabase.from("personal_records").select("id,distance_key,time_s,achieved_at").eq("user_id", user.id);
    setManualPRs((data ?? []) as ManualPR[]);
  }
  useEffect(() => { void loadPRs(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user]);

  async function addPR() {
    if (!user) return;
    const t = parseTime(prTime);
    if (!t) { toast.error("Tiempo no válido (ej. 2:05 o 19:45)"); return; }
    const { error: e } = await supabase.from("personal_records").upsert(
      { user_id: user.id, distance_key: prDist, time_s: t, achieved_at: new Date(`${prDate}T12:00:00`).toISOString(), source: "manual" },
      { onConflict: "user_id,distance_key" },
    );
    if (e) { toast.error(e.message); return; }
    setPrTime("");
    toast.success("Marca guardada");
    void loadPRs();
  }
  async function delPR(id: string) {
    await supabase.from("personal_records").delete().eq("id", id);
    void loadPRs();
  }

  const active = goals.filter((g) => g.status === "active");
  const done = goals.filter((g) => g.status === "completed");

  const kmWeek = useMemo(() => {
    const ws = weekStart().getTime();
    return athlete.runs.filter((r) => new Date(r.date).getTime() >= ws).reduce((s, r) => s + r.distanceM / 1000, 0);
  }, [athlete.runs]);
  const kmMonth = useMemo(() => {
    const n = new Date();
    const ms = new Date(n.getFullYear(), n.getMonth(), 1).getTime();
    return athlete.runs.filter((r) => new Date(r.date).getTime() >= ms).reduce((s, r) => s + r.distanceM / 1000, 0);
  }, [athlete.runs]);

  function progressFor(g: Goal): { pct: number; line: string; sub?: string | undefined } {
    const t = Number(g.target_value ?? 0);
    if (g.goal_type === "weekly_km") {
      return {
        pct: t > 0 ? Math.min(100, Math.round((kmWeek / t) * 100)) : 0,
        line: `Esta semana: ${kmWeek.toFixed(1)} de ${t} km`,
        sub: `Media de las últimas 4 semanas: ${athlete.weeklyKm4w.toFixed(1)} km`,
      };
    }
    if (g.goal_type === "monthly_km") {
      return { pct: t > 0 ? Math.min(100, Math.round((kmMonth / t) * 100)) : 0, line: `Este mes: ${kmMonth.toFixed(1)} de ${t} km` };
    }
    if (g.goal_type === "race_time" && g.target_time_s && g.distance_m) {
      if (!isPro) return { pct: 0, line: `Objetivo: ${fmtTime(g.target_time_s)}`, sub: "La estimación de tu marca actual es parte del plan Pro." };
      const a = assessGoal(g.target_time_s, Number(g.distance_m), athlete.efforts, { weeklyKm4w: athlete.weeklyKm4w });
      return { pct: a.progressPct, line: a.text, sub: a.status === "sin datos" ? undefined : `Estado: ${a.status}` };
    }
    const cur = Number(g.current_value ?? 0);
    return { pct: t > 0 ? Math.min(100, Math.round((cur / t) * 100)) : 0, line: `${cur} de ${t} ${g.unit ?? ""}` };
  }

  const bestByName = useMemo(() => {
    const m = new Map<string, { time: number; date: string }>();
    for (const e of athlete.bestEfforts) {
      const cur = m.get(e.name);
      if (!cur || e.elapsed_time_s < cur.time) m.set(e.name, { time: e.elapsed_time_s, date: e.started_at });
    }
    return m;
  }, [athlete.bestEfforts]);

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Objetivos activos" subtitle={`${active.length} en curso`}>
        {error && <p className="mb-3 rounded-xl border border-destructive/40 p-3 text-xs text-destructive">No se pudieron cargar los objetivos: {error}</p>}
        <div className="space-y-3">
          {loading ? <p className="text-xs text-muted-foreground">Cargando…</p> : null}
          {!loading && active.length === 0 && !creating && (
            <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">Aún no tienes objetivos. Crea el primero: un tiempo en una carrera, kilómetros semanales…</p>
          )}
          {active.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              race={racesApi.races.find((r) => r.id === g.race_id)}
              progress={progressFor(g)}
              onDelete={() => { if (window.confirm("¿Eliminar este objetivo?")) void remove(g.id).catch((e) => toast.error(e.message)); }}
              onUpdate={async (v) => { try { await update(g.id, v as never); } catch (e) { toast.error(e instanceof Error ? e.message : "Error"); } }}
            />
          ))}
          {creating ? (
            <GoalForm
              races={racesApi.races}
              onNewRace={racesApi.add}
              onCancel={() => setCreating(false)}
              onSave={async (g) => { await add(g); await racesApi.reload(); setCreating(false); toast.success("Objetivo creado"); }}
            />
          ) : (
            <button onClick={() => setCreating(true)} className="w-full rounded-2xl border border-dashed border-border py-2.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary">
              + Añadir objetivo
            </button>
          )}
        </div>
        {done.length > 0 && (
          <div className="mt-5 border-t border-border pt-3">
            <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Cumplidos</p>
            <ul className="mt-2 space-y-1.5 text-xs">
              {done.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">✓ {g.label}</span>
                  <button onClick={() => void update(g.id, { status: "active" })} className="text-[11px] text-muted-foreground hover:text-foreground">Reabrir</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <Panel title="Récords personales" subtitle="de Strava y añadidos por ti">
        <div className="divide-y divide-border">
          {PR_NAMES.filter((p) => bestByName.has(p.name)).map((p) => {
            const b = bestByName.get(p.name)!;
            return (
              <div key={p.name} className="flex items-center justify-between py-3">
                <span className="flex items-center gap-2 text-sm"><Trophy className="size-3.5 text-primary" />{p.label}</span>
                <span className="font-display text-lg font-semibold">{fmtTime(b.time)}</span>
                <span className="text-xs text-muted-foreground">{fmtDate(b.date.slice(0, 10))}</span>
              </div>
            );
          })}
          {manualPRs.map((p) => (
            <div key={p.id} className="flex items-center justify-between py-3">
              <span className="flex items-center gap-2 text-sm"><Trophy className="size-3.5 text-primary" />{p.distance_key} <span className="text-[10px] text-muted-foreground">(manual)</span></span>
              <span className="font-display text-lg font-semibold">{fmtTime(p.time_s)}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">{fmtDate(p.achieved_at.slice(0, 10))}
                <button onClick={() => void delPR(p.id)} aria-label="Eliminar" className="hover:text-destructive"><Trash2 className="size-3" /></button>
              </span>
            </div>
          ))}
          {bestByName.size === 0 && manualPRs.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">Sin marcas todavía. Sincroniza Strava (Perfil) o añade una a mano.</p>
          )}
        </div>
        <div className="mt-4 rounded-2xl border border-border p-3">
          <p className="text-[11px] text-muted-foreground">Añadir marca a mano (útil para 800 m, 1 500 m, 3 000 m…)</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <select value={prDist} onChange={(e) => setPrDist(e.target.value)} className={input}>
              {["400 m", "800 m", "1 500 m", "3 000 m", "5 km", "10 km", "Media maratón", "Maratón"].map((d) => <option key={d}>{d}</option>)}
            </select>
            <input value={prTime} onChange={(e) => setPrTime(e.target.value)} placeholder="2:05" className={input} />
            <input type="date" value={prDate} onChange={(e) => setPrDate(e.target.value)} className={input} />
          </div>
          <button onClick={() => void addPR()} className={`${btnPrimary} mt-2`}>Guardar marca</button>
        </div>
      </Panel>
    </div>
  );
}
