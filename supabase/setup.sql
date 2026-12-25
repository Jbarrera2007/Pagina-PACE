-- =====================================================================
-- PACE — esquema completo e IDEMPOTENTE.
-- Sirve para una base de datos vacía y para una que ya tenga tablas de
-- versiones antiguas (conserva los datos y reconcilia columnas y permisos).
-- =====================================================================

-- ---- 0) Reconciliar tablas de versiones antiguas (sin borrar datos) ----
DO $$
DECLARE r record;
BEGIN
  -- Las políticas antiguas se sustituyen por las definidas más abajo
  FOR r IN SELECT schemaname, tablename, policyname FROM pg_policies
           WHERE schemaname = 'public'
             AND tablename IN ('profiles','activities','chat_conversations','chat_messages','strava_connections')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles
      ADD COLUMN IF NOT EXISTS full_name text,
      ADD COLUMN IF NOT EXISTS avatar_url text,
      ADD COLUMN IF NOT EXISTS birth_date date,
      ADD COLUMN IF NOT EXISTS gender text,
      ADD COLUMN IF NOT EXISTS weight_kg numeric(5,2),
      ADD COLUMN IF NOT EXISTS height_cm numeric(5,1),
      ADD COLUMN IF NOT EXISTS vo2max numeric(4,1),
      ADD COLUMN IF NOT EXISTS weekly_target_km numeric(6,2),
      ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es',
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
    -- Esquema antiguo: name / weight / height
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='name') THEN
      UPDATE public.profiles SET full_name = COALESCE(full_name, name);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='weight') THEN
      UPDATE public.profiles SET weight_kg = COALESCE(weight_kg, weight::numeric(5,2));
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='height') THEN
      UPDATE public.profiles SET height_cm = COALESCE(height_cm, height::numeric(5,1));
    END IF;
    -- Al borrar un usuario se borra su perfil
    ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

-- ============ helpers ============
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

DO $$ BEGIN CREATE TYPE public.app_role AS ENUM ('user','coach','admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.plan_tier AS ENUM ('free','pro','elite'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.goal_status AS ENUM ('active','completed','abandoned'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============ profiles ============
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  avatar_url text,
  city text,
  birth_date date,
  gender text,
  weight_kg numeric(5,2),
  height_cm numeric(5,1),
  max_hr integer,
  resting_hr integer,
  vo2max numeric(4,1),
  weekly_target_km numeric(6,2),
  locale text NOT NULL DEFAULT 'es',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own profile" ON public.profiles;
CREATE POLICY "own profile" ON public.profiles FOR ALL TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
DROP TRIGGER IF EXISTS trg_profiles_updated ON public.profiles;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ user_roles ============
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'user',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "read own roles" ON public.user_roles;
CREATE POLICY "read own roles" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

-- ============ strava_connections (server only) ============
CREATE TABLE IF NOT EXISTS public.strava_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  athlete_id bigint,
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  scope text,
  last_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.strava_connections TO service_role;
ALTER TABLE public.strava_connections ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_strava_athlete ON public.strava_connections(athlete_id);
DROP TRIGGER IF EXISTS trg_strava_updated ON public.strava_connections;
CREATE TRIGGER trg_strava_updated BEFORE UPDATE ON public.strava_connections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ activities ============
CREATE TABLE IF NOT EXISTS public.activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'manual',
  external_id text,
  name text NOT NULL DEFAULT 'Entrenamiento',
  sport_type text NOT NULL DEFAULT 'Run',
  started_at timestamptz NOT NULL,
  distance_m numeric(10,1) NOT NULL DEFAULT 0,
  moving_time_s integer NOT NULL DEFAULT 0,
  elapsed_time_s integer,
  avg_pace_s_per_km numeric(7,2),
  avg_speed_ms numeric(6,3),
  avg_hr integer,
  max_hr integer,
  avg_cadence numeric(5,1),
  elevation_gain_m numeric(7,1),
  calories integer,
  avg_power integer,
  suffer_score integer,
  training_load numeric(7,2),
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source, external_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.activities TO authenticated;
GRANT ALL ON public.activities TO service_role;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own activities" ON public.activities;
CREATE POLICY "own activities" ON public.activities FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_activities_user_date ON public.activities(user_id, started_at DESC);
DROP TRIGGER IF EXISTS trg_activities_updated ON public.activities;
CREATE TRIGGER trg_activities_updated BEFORE UPDATE ON public.activities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ personal_records ============
CREATE TABLE IF NOT EXISTS public.personal_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  distance_key text NOT NULL,
  time_s integer NOT NULL,
  achieved_at timestamptz NOT NULL DEFAULT now(),
  activity_id uuid REFERENCES public.activities(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, distance_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.personal_records TO authenticated;
GRANT ALL ON public.personal_records TO service_role;
ALTER TABLE public.personal_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own records" ON public.personal_records;
CREATE POLICY "own records" ON public.personal_records FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_pr_user ON public.personal_records(user_id);

-- ============ training_plans ============
CREATE TABLE IF NOT EXISTS public.training_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  goal_race text,
  target_time_s integer,
  weeks integer NOT NULL DEFAULT 12,
  level text,
  starts_on date,
  is_active boolean NOT NULL DEFAULT true,
  generated_by_ai boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_plans TO authenticated;
GRANT ALL ON public.training_plans TO service_role;
ALTER TABLE public.training_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own plans" ON public.training_plans;
CREATE POLICY "own plans" ON public.training_plans FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_plans_user ON public.training_plans(user_id);
DROP TRIGGER IF EXISTS trg_plans_updated ON public.training_plans;
CREATE TRIGGER trg_plans_updated BEFORE UPDATE ON public.training_plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.plan_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.training_plans(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_number integer NOT NULL,
  scheduled_on date,
  title text NOT NULL,
  description text,
  target_distance_m numeric(10,1),
  target_pace_s_per_km numeric(7,2),
  completed boolean NOT NULL DEFAULT false,
  activity_id uuid REFERENCES public.activities(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plan_sessions TO authenticated;
GRANT ALL ON public.plan_sessions TO service_role;
ALTER TABLE public.plan_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own plan sessions" ON public.plan_sessions;
CREATE POLICY "own plan sessions" ON public.plan_sessions FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_plan_sessions_plan ON public.plan_sessions(plan_id, week_number);

-- ============ goals ============
CREATE TABLE IF NOT EXISTS public.goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL,
  goal_type text NOT NULL DEFAULT 'distance',
  target_value numeric(10,2),
  current_value numeric(10,2) NOT NULL DEFAULT 0,
  unit text,
  due_date date,
  status public.goal_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goals TO authenticated;
GRANT ALL ON public.goals TO service_role;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own goals" ON public.goals;
CREATE POLICY "own goals" ON public.goals FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_goals_user ON public.goals(user_id, status);
DROP TRIGGER IF EXISTS trg_goals_updated ON public.goals;
CREATE TRIGGER trg_goals_updated BEFORE UPDATE ON public.goals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ race_predictions ============
CREATE TABLE IF NOT EXISTS public.race_predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  distance_key text NOT NULL,
  predicted_time_s integer NOT NULL,
  confidence numeric(5,2),
  model text,
  computed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, distance_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.race_predictions TO authenticated;
GRANT ALL ON public.race_predictions TO service_role;
ALTER TABLE public.race_predictions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own predictions" ON public.race_predictions;
CREATE POLICY "own predictions" ON public.race_predictions FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============ ai_analysis ============
CREATE TABLE IF NOT EXISTS public.ai_analysis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_id uuid REFERENCES public.activities(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'activity',
  title text NOT NULL,
  summary text NOT NULL,
  details jsonb,
  model text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_analysis TO authenticated;
GRANT ALL ON public.ai_analysis TO service_role;
ALTER TABLE public.ai_analysis ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own analysis" ON public.ai_analysis;
CREATE POLICY "own analysis" ON public.ai_analysis FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_ai_analysis_user ON public.ai_analysis(user_id, created_at DESC);

-- ============ weekly_reports ============
CREATE TABLE IF NOT EXISTS public.weekly_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  total_distance_m numeric(12,1) NOT NULL DEFAULT 0,
  total_time_s integer NOT NULL DEFAULT 0,
  total_elevation_m numeric(10,1) NOT NULL DEFAULT 0,
  training_load numeric(10,2) NOT NULL DEFAULT 0,
  fitness numeric(10,2),
  fatigue numeric(10,2),
  form numeric(10,2),
  summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, week_start)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.weekly_reports TO authenticated;
GRANT ALL ON public.weekly_reports TO service_role;
ALTER TABLE public.weekly_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own reports" ON public.weekly_reports;
CREATE POLICY "own reports" ON public.weekly_reports FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_reports_user ON public.weekly_reports(user_id, week_start DESC);

-- ============ chat ============
CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Nueva conversación',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_conversations TO authenticated;
GRANT ALL ON public.chat_conversations TO service_role;
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own conversations" ON public.chat_conversations;
CREATE POLICY "own conversations" ON public.chat_conversations FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_conv_user ON public.chat_conversations(user_id, updated_at DESC);
DROP TRIGGER IF EXISTS trg_conv_updated ON public.chat_conversations;
CREATE TRIGGER trg_conv_updated BEFORE UPDATE ON public.chat_conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO authenticated;
GRANT ALL ON public.chat_messages TO service_role;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own messages" ON public.chat_messages;
CREATE POLICY "own messages" ON public.chat_messages FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON public.chat_messages(conversation_id, created_at);

-- ============ notifications ============
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  type text NOT NULL DEFAULT 'info',
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own notifications" ON public.notifications;
CREATE POLICY "own notifications" ON public.notifications FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_notif_user ON public.notifications(user_id, created_at DESC);

-- ============ subscriptions ============
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  tier public.plan_tier NOT NULL DEFAULT 'free',
  status text NOT NULL DEFAULT 'active',
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "read own subscription" ON public.subscriptions;
CREATE POLICY "read own subscription" ON public.subscriptions FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP TRIGGER IF EXISTS trg_subs_updated ON public.subscriptions;
CREATE TRIGGER trg_subs_updated BEFORE UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ settings ============
CREATE TABLE IF NOT EXISTS public.settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  locale text NOT NULL DEFAULT 'es',
  units text NOT NULL DEFAULT 'metric',
  theme text NOT NULL DEFAULT 'dark',
  email_notifications boolean NOT NULL DEFAULT true,
  push_notifications boolean NOT NULL DEFAULT true,
  weekly_report boolean NOT NULL DEFAULT true,
  ai_autoanalysis boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings TO authenticated;
GRANT ALL ON public.settings TO service_role;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own settings" ON public.settings;
CREATE POLICY "own settings" ON public.settings FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP TRIGGER IF EXISTS trg_settings_updated ON public.settings;
CREATE TRIGGER trg_settings_updated BEFORE UPDATE ON public.settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ logs (server only) ============
CREATE TABLE IF NOT EXISTS public.logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  scope text NOT NULL,
  level text NOT NULL DEFAULT 'info',
  message text NOT NULL,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.logs TO service_role;
ALTER TABLE public.logs ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_logs_created ON public.logs(created_at DESC);

-- ============ signup bootstrap ============
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'avatar_url')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.settings (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.subscriptions (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user') ON CONFLICT DO NOTHING;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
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
DROP POLICY IF EXISTS "own races" ON public.races;
CREATE POLICY "own races" ON public.races FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_races_user_date ON public.races(user_id, race_date);
DROP TRIGGER IF EXISTS trg_races_updated ON public.races;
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

-- ---- Backfill de usuarios que ya existían ----
INSERT INTO public.user_roles (user_id, role) SELECT id, 'user' FROM auth.users ON CONFLICT DO NOTHING;

-- ---- Seguridad: la clave pública (anon) no necesita tocar tablas ----
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;

-- Los tokens de Strava solo los toca el servidor (service_role)
REVOKE ALL ON public.strava_connections FROM anon, authenticated;
GRANT ALL ON public.strava_connections TO service_role;

-- Vistas antiguas: que respeten el RLS de quien las consulta
DO $$
DECLARE v text;
BEGIN
  FOREACH v IN ARRAY ARRAY['monthly_volume','pace_monthly_volume','pace_weekly_metrics','recent_activity_feed','weekly_activity_stats']
  LOOP
    IF to_regclass('public.'||v) IS NOT NULL THEN
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', v);
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM authenticated', v);
    END IF;
  END LOOP;
END $$;
