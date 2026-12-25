import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { Database } from "@/integrations/supabase/types";

export type Race = Database["public"]["Tables"]["races"]["Row"];
export type RaceInput = Omit<Database["public"]["Tables"]["races"]["Insert"], "user_id" | "id">;
export type Goal = Database["public"]["Tables"]["goals"]["Row"];
export type GoalInput = Omit<Database["public"]["Tables"]["goals"]["Insert"], "user_id" | "id">;

/** Distancias estándar para elegir al crear carreras y objetivos. */
export const DISTANCE_OPTIONS: { label: string; m: number }[] = [
  { label: "800 m", m: 800 },
  { label: "1 500 m", m: 1500 },
  { label: "3 000 m", m: 3000 },
  { label: "5 km", m: 5000 },
  { label: "10 km", m: 10000 },
  { label: "Media maratón", m: 21097.5 },
  { label: "Maratón", m: 42195 },
  { label: "Cross / otra distancia", m: 0 },
];

export function useRaces() {
  const { user } = useAuth();
  const [races, setRaces] = useState<Race[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!user) {
      setRaces([]);
      setLoading(false);
      return;
    }
    const { data, error: e } = await supabase
      .from("races")
      .select("*")
      .eq("user_id", user.id)
      .order("race_date", { ascending: true });
    if (e) setError(e.message);
    else setError(null);
    setRaces(data ?? []);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const add = async (r: RaceInput) => {
    if (!user) throw new Error("Sin sesión");
    const { error: e } = await supabase.from("races").insert({ ...r, user_id: user.id });
    if (e) throw new Error(e.message);
    await reload();
  };
  const update = async (id: string, r: Partial<RaceInput>) => {
    const { error: e } = await supabase.from("races").update(r).eq("id", id);
    if (e) throw new Error(e.message);
    await reload();
  };
  const remove = async (id: string) => {
    const { error: e } = await supabase.from("races").delete().eq("id", id);
    if (e) throw new Error(e.message);
    await reload();
  };
  return { races, loading, error, add, update, remove, reload };
}

export function useGoals() {
  const { user } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!user) {
      setGoals([]);
      setLoading(false);
      return;
    }
    const { data, error: e } = await supabase
      .from("goals")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });
    if (e) setError(e.message);
    else setError(null);
    setGoals(data ?? []);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const add = async (g: GoalInput) => {
    if (!user) throw new Error("Sin sesión");
    const { error: e } = await supabase.from("goals").insert({ ...g, user_id: user.id });
    if (e) throw new Error(e.message);
    await reload();
  };
  const update = async (id: string, g: Partial<GoalInput>) => {
    const { error: e } = await supabase.from("goals").update(g).eq("id", id);
    if (e) throw new Error(e.message);
    await reload();
  };
  const remove = async (id: string) => {
    const { error: e } = await supabase.from("goals").delete().eq("id", id);
    if (e) throw new Error(e.message);
    await reload();
  };
  return { goals, loading, error, add, update, remove, reload };
}
