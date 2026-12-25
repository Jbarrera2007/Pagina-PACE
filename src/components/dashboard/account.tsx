import { useEffect, useState } from "react";
import { Download, KeyRound, LogOut, Save } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/sections";
import { PlanCards, PlanComparison, usePlanTier } from "@/components/dashboard/plan";
import { StravaConnect } from "@/components/dashboard/strava-connect";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";

const input =
  "w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary";
const btn =
  "inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-transform hover:scale-[1.03] disabled:opacity-60";

interface ProfileForm {
  full_name: string;
  city: string;
  birth_date: string;
  weight_kg: string;
  height_cm: string;
  max_hr: string;
  resting_hr: string;
  weekly_target_km: string;
}
const EMPTY: ProfileForm = {
  full_name: "", city: "", birth_date: "", weight_kg: "", height_cm: "", max_hr: "", resting_hr: "", weekly_target_km: "",
};

function num(v: string): number | null {
  if (!v.trim()) return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

export function ProfileSection({ email }: { name?: string; email: string }) {
  const { user } = useAuth();
  const { tier } = usePlanTier();
  const [f, setF] = useState<ProfileForm>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    void supabase
      .from("profiles")
      .select("full_name,city,birth_date,weight_kg,height_cm,max_hr,resting_hr,weekly_target_km")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        setF({
          full_name: data?.full_name ?? (user.user_metadata?.["full_name"] as string | undefined) ?? "",
          city: data?.city ?? "",
          birth_date: data?.birth_date ?? "",
          weight_kg: data?.weight_kg != null ? String(data.weight_kg) : "",
          height_cm: data?.height_cm != null ? String(data.height_cm) : "",
          max_hr: data?.max_hr != null ? String(data.max_hr) : "",
          resting_hr: data?.resting_hr != null ? String(data.resting_hr) : "",
          weekly_target_km: data?.weekly_target_km != null ? String(data.weekly_target_km) : "",
        });
        setLoaded(true);
      });
  }, [user]);

  async function save() {
    if (!user) return;
    const w = num(f.weight_kg), h = num(f.height_cm), mhr = num(f.max_hr), rhr = num(f.resting_hr), wk = num(f.weekly_target_km);
    if ([w, h, mhr, rhr, wk].some((x) => Number.isNaN(x))) { toast.error("Hay un número no válido"); return; }
    if (mhr != null && (mhr < 120 || mhr > 230)) { toast.error("FC máxima fuera de rango (120–230)"); return; }
    if (rhr != null && (rhr < 25 || rhr > 120)) { toast.error("FC en reposo fuera de rango (25–120)"); return; }
    setSaving(true);
    const { error } = await supabase.from("profiles").upsert({
      id: user.id,
      full_name: f.full_name.trim() || null,
      city: f.city.trim() || null,
      birth_date: f.birth_date || null,
      weight_kg: w, height_cm: h,
      max_hr: mhr != null ? Math.round(mhr) : null,
      resting_hr: rhr != null ? Math.round(rhr) : null,
      weekly_target_km: wk,
    });
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Perfil guardado");
  }

  const field = (key: keyof ProfileForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="text-xs text-muted-foreground">{label}</span>
      <input value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} className={`${input} mt-1`} {...props} />
    </label>
  );

  return (
    <div className="space-y-3">
      <Panel title="Tu perfil" subtitle="lo usa la IA Coach y el cálculo de zonas">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border p-3">
            <p className="text-xs text-muted-foreground">Email</p>
            <p className="mt-1 truncate text-sm font-medium">{email}</p>
          </div>
          {field("full_name", "Nombre")}
          {field("city", "Ciudad")}
          {field("birth_date", "Fecha de nacimiento", { type: "date" })}
          {field("weight_kg", "Peso (kg)", { inputMode: "decimal" })}
          {field("height_cm", "Altura (cm)", { inputMode: "decimal" })}
          {field("max_hr", "FC máxima (ppm)", { inputMode: "numeric" })}
          {field("resting_hr", "FC en reposo (ppm)", { inputMode: "numeric" })}
          {field("weekly_target_km", "Objetivo semanal de km", { inputMode: "decimal" })}
        </div>
        <button onClick={() => void save()} disabled={saving || !loaded} className={`${btn} mt-4`}>
          <Save className="size-3.5" /> {saving ? "Guardando…" : "Guardar perfil"}
        </button>
      </Panel>

      <PlanCards />
      <PlanComparison tier={tier} />
      <StravaConnect />
    </div>
  );
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function SettingsSection() {
  const { user, signOut } = useAuth();
  const { isElite } = usePlanTier();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  async function changePassword() {
    if (pw.length < 6) { toast.error("Mínimo 6 caracteres"); return; }
    if (pw !== pw2) { toast.error("Las contraseñas no coinciden"); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setPw(""); setPw2("");
    toast.success("Contraseña actualizada");
  }

  async function exportCsv() {
    if (!user) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("activities")
      .select("started_at,name,sport_type,distance_m,moving_time_s,elapsed_time_s,avg_pace_s_per_km,avg_hr,max_hr,avg_cadence,elevation_gain_m,calories,suffer_score,source")
      .eq("user_id", user.id)
      .order("started_at", { ascending: false });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const rows = data ?? [];
    if (rows.length === 0) { toast.message("No hay actividades que exportar"); return; }
    const cols = Object.keys(rows[0]!);
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => csvEscape((r as Record<string, unknown>)[c])).join(","))].join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pace-actividades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Seguridad" subtitle="cuenta y contraseña">
        <div className="space-y-2">
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Nueva contraseña" autoComplete="new-password" className={input} />
          <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Repite la contraseña" autoComplete="new-password" className={input} />
          <div className="flex flex-wrap gap-2 pt-1">
            <button onClick={() => void changePassword()} disabled={busy} className={btn}><KeyRound className="size-3.5" /> Cambiar contraseña</button>
            <button onClick={() => void signOut()} className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs hover:bg-secondary"><LogOut className="size-3.5" /> Cerrar sesión</button>
          </div>
          <p className="text-[11px] text-muted-foreground">Si entras solo con Google, la contraseña que pongas aquí te permitirá también entrar con email.</p>
        </div>
      </Panel>

      <Panel title="Tus datos" subtitle="exportación">
        <p className="text-xs text-muted-foreground">Descarga todas tus actividades sincronizadas en un archivo CSV compatible con Excel.</p>
        {isElite ? (
          <button onClick={() => void exportCsv()} disabled={busy} className={`${btn} mt-3`}><Download className="size-3.5" /> Exportar actividades (CSV)</button>
        ) : (
          <p className="mt-3 rounded-xl border border-border p-3 text-xs text-muted-foreground">La exportación a CSV está incluida en el plan Elite.</p>
        )}
      </Panel>
    </div>
  );
}
