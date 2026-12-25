-- =====================================================================
-- PACE v2: carreras reales, objetivos ligados a carreras, mejores
-- esfuerzos de Strava, límite diario de IA y utilidades de facturación.
-- Es idempotente: se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- ============ races ============
CREATE TABLE IF NOT EXISTS public.races (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  race_date date NOT NULL,
  distance_m numeric(10,1) NOT NULL CHECK (distance_m > 0),
  distance_label text,
  location text,
  goal_time_s integer CHECK (goal_time_s IS NULL OR goal_time_s > 0),
  result_time_s integer CHECK (result_time_s IS NULL OR result_time_s > 0),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','done','cancelled')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.races TO authenticated;
GRANT ALL ON public.races TO service_role;
ALTER TABLE public.races ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own races" ON public.races;
CREATE POLICY "own races" ON public.races FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_races_user_date ON public.races(user_id, race_date);
DROP TRIGGER IF EXISTS trg_races_updated ON public.races;
CREATE TRIGGER trg_races_updated BEFORE UPDATE ON public.races
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ goals: vínculo con carreras y objetivo de tiempo ============
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS race_id uuid REFERENCES public.races(id) ON DELETE SET NULL;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS target_time_s integer;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS distance_m numeric(10,1);
-- goal_type: 'race_time' | 'weekly_km' | 'monthly_km' | 'custom'

-- ============ personal_records: origen del dato ============
ALTER TABLE public.personal_records ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';

-- ============ best_efforts (mejores marcas reales de Strava) ============
CREATE TABLE IF NOT EXISTS public.best_efforts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_external_id text NOT NULL,
  name text NOT NULL,
  distance_m numeric(10,1) NOT NULL,
  elapsed_time_s integer NOT NULL,
  started_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, activity_external_id, name)
);
GRANT SELECT ON public.best_efforts TO authenticated;
GRANT ALL ON public.best_efforts TO service_role;
ALTER TABLE public.best_efforts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "read own best efforts" ON public.best_efforts;
CREATE POLICY "read own best efforts" ON public.best_efforts FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_best_efforts_user ON public.best_efforts(user_id, name, elapsed_time_s);

-- Marca qué actividades ya se han revisado para sus mejores esfuerzos
ALTER TABLE public.activities ADD COLUMN IF NOT EXISTS efforts_synced boolean NOT NULL DEFAULT false;

-- ============ ai_usage (límite diario del plan Free, solo servidor) ============
CREATE TABLE IF NOT EXISTS public.ai_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "read own ai usage" ON public.ai_usage;
CREATE POLICY "read own ai usage" ON public.ai_usage FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Suma 1 mensaje de forma atómica. Devuelve el nuevo total, o -1 si ya
-- se alcanzó el límite (_limit NULL = sin límite).
CREATE OR REPLACE FUNCTION public.bump_ai_usage(_user uuid, _day date, _limit integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_count integer;
BEGIN
  INSERT INTO public.ai_usage (user_id, day, count) VALUES (_user, _day, 0)
    ON CONFLICT (user_id, day) DO NOTHING;
  UPDATE public.ai_usage SET count = count + 1
    WHERE user_id = _user AND day = _day AND (_limit IS NULL OR count < _limit)
    RETURNING count INTO new_count;
  RETURN COALESCE(new_count, -1);
END; $$;
REVOKE ALL ON FUNCTION public.bump_ai_usage(uuid, date, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_ai_usage(uuid, date, integer) TO service_role;

-- ============ subscriptions: búsqueda por cliente de Stripe ============
CREATE INDEX IF NOT EXISTS idx_subs_customer ON public.subscriptions(provider_customer_id);

-- ============ usuarios que ya existían sin fila de perfil/ajustes/suscripción ============
INSERT INTO public.profiles (id, full_name, avatar_url)
  SELECT u.id, u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'avatar_url' FROM auth.users u
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.settings (user_id) SELECT id FROM auth.users ON CONFLICT (user_id) DO NOTHING;
INSERT INTO public.subscriptions (user_id) SELECT id FROM auth.users ON CONFLICT (user_id) DO NOTHING;
