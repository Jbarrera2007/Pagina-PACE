import { motion } from "motion/react";
import {
  Activity,
  Brain,
  CalendarCheck,
  Gauge,
  HeartPulse,
  LineChart,
  Sparkles,
  Target,
  Timer,
  Watch,
  Zap,
} from "lucide-react";
import { Reveal, SectionLabel } from "@/components/motion-primitives";
// Qué hace el generador de planes (Pro): descripciones reales del producto.
const trainingPlans = [
  { name: "Con tu carrera objetivo", weeks: "4 a 16", level: "Termina con puesta a punto" },
  { name: "Parte de tu volumen real", weeks: "4 a 16", level: "Sin subidas bruscas" },
  { name: "Con tus días disponibles", weeks: "4 a 16", level: "2 a 6 sesiones por semana" },
];

function SectionHeader({
  label,
  title,
  description,
}: {
  label: string;
  title: string;
  description?: string;
}) {
  return (
    <Reveal className="max-w-2xl">
      <SectionLabel>{label}</SectionLabel>
      <h2 className="mt-5 text-[clamp(2rem,4.5vw,3.25rem)] font-semibold leading-[1.05]">
        {title}
      </h2>
      {description && <p className="mt-4 text-muted-foreground">{description}</p>}
    </Reveal>
  );
}

const benefits = [
  {
    icon: Brain,
    title: "Análisis automático",
    body: "Cada sesión se descompone en carga, zonas, deriva cardíaca y eficiencia sin que toques nada.",
  },
  {
    icon: Gauge,
    title: "Carga bajo control",
    body: "Ratio agudo/crónico en vivo para entrenar al límite sin cruzar la línea de la lesión.",
  },
  {
    icon: Timer,
    title: "Predicciones fiables",
    body: "Marcas estimadas de 1 500 m a maratón con la fórmula de Riegel sobre tus mejores esfuerzos reales.",
  },
  {
    icon: HeartPulse,
    title: "Recuperación real",
    body: "Carga aguda y crónica, monotonía y fatiga calculadas con tus sesiones sincronizadas.",
  },
  {
    icon: Watch,
    title: "Sincronizado con Strava",
    body: "Tus entrenamientos llegan solos desde Strava, sin subir archivos a mano.",
  },
  {
    icon: Target,
    title: "Objetivos vivos",
    body: "Añade las carreras que quieras correr y tus objetivos, y mira cuánto te falta con tus datos reales.",
  },
];

export function Benefits() {
  return (
    <section id="beneficios" className="mx-auto w-[min(1200px,92vw)] py-28">
      <SectionHeader
        label="Beneficios"
        title="Todo lo que un entrenador vería. Cada día."
        description="PACE convierte datos crudos de tu reloj en decisiones concretas de entrenamiento."
      />
      <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {benefits.map((b, i) => (
          <Reveal key={b.title} delay={i % 3}>
            <motion.div
              whileHover={{ y: -4 }}
              transition={{ type: "spring", stiffness: 300, damping: 22 }}
              className="surface-panel h-full p-6"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-secondary text-primary">
                <b.icon className="size-5" />
              </span>
              <h3 className="mt-5 text-lg font-semibold">{b.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{b.body}</p>
            </motion.div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

const steps = [
  {
    n: "01",
    title: "Conecta tu reloj",
    body: "Autoriza Strava una vez. Importamos tus últimos 12 meses de carreras.",
  },
  {
    n: "02",
    title: "La IA analiza",
    body: "Calculamos carga, ritmos, zonas y tendencias a partir de tus actividades reales.",
  },
  {
    n: "03",
    title: "Corres más rápido",
    body: "Recibes el entrenamiento del día, el ajuste semanal y la predicción de tu próxima marca.",
  },
];

export function HowItWorks() {
  return (
    <section id="como-funciona" className="border-y border-border bg-surface/30 py-28">
      <div className="mx-auto w-[min(1200px,92vw)]">
        <SectionHeader label="Cómo funciona" title="Tres pasos. Cero hojas de cálculo." />
        <div className="mt-14 grid gap-px overflow-hidden rounded-3xl border border-border bg-border md:grid-cols-3">
          {steps.map((s, i) => (
            <Reveal key={s.n} delay={i} className="bg-background">
              <div className="h-full p-8">
                <span className="font-display text-sm text-primary">{s.n}</span>
                <h3 className="mt-6 text-xl font-semibold">{s.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function DashboardShowcase() {
  return (
    <section id="dashboard" className="relative mx-auto w-[min(1200px,92vw)] py-28">
      <SectionHeader
        label="Dashboard"
        title="Tu temporada entera en una sola pantalla."
        description="Carga, forma y fatiga en tiempo real. Diseñado para leerse en tres segundos."
      />
      <Reveal delay={1}>
        <div className="surface-panel mt-14 overflow-hidden p-4 md:p-6" style={{ boxShadow: "var(--shadow-elevated)" }}>
          <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <div className="rounded-2xl border border-border bg-background/60 p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Carga vs Forma</p>
                <span className="text-xs text-muted-foreground">Últimas 7 semanas</span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                PACE calcula tu carga aguda y crónica a partir de cada sesión que sincronizas y te
                muestra cómo evoluciona tu forma semana a semana. Sin estimaciones inventadas: solo
                tus entrenamientos.
              </p>
            </div>
            <div className="grid gap-4">
              {[
                { icon: Activity, k: "Volumen semanal", v: "Kilómetros y tiempo reales de cada semana" },
                { icon: Zap, k: "Carga y fatiga", v: "Calculadas con tus sesiones sincronizadas" },
                { icon: LineChart, k: "Ritmo medio", v: "Media ponderada por distancia recorrida" },
              ].map((c) => (
                <div key={c.k} className="rounded-2xl border border-border bg-background/60 p-5">
                  <c.icon className="size-4 text-primary" />
                  <p className="mt-4 font-display text-lg font-semibold">{c.k}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{c.v}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

export function AICoach() {
  return (
    <section className="border-y border-border bg-surface/30 py-28">
      <div className="mx-auto grid w-[min(1200px,92vw)] gap-14 lg:grid-cols-2 lg:items-center">
        <div>
          <SectionHeader
            label="IA Coach"
            title="Un entrenador que nunca duerme."
            description="Pregúntale qué te toca esta semana: responde con tus entrenamientos, tus carreras y la fecha de hoy."
          />
          <div className="mt-8 space-y-3">
            {[
              "Conoce tus últimas sesiones, tus marcas y tus carreras",
              "Plantea la semana de lunes a domingo con la fecha real",
              "Te explica cada recomendación en lenguaje claro",
            ].map((t, i) => (
              <Reveal key={t} delay={i}>
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <Sparkles className="size-4 text-primary" />
                  {t}
                </div>
              </Reveal>
            ))}
          </div>
        </div>
        <Reveal delay={1}>
          <div className="surface-panel space-y-3 p-5">
            <div className="rounded-2xl border border-border bg-background/70 p-4 text-sm">
              <p className="text-xs text-primary">PACE IA Coach</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                El coach lee tus entrenamientos sincronizados, tu carga acumulada y tus objetivos, y
                responde sobre tu situación concreta: qué sesión toca, a qué ritmo y por qué. Todas
                sus respuestas parten de tus datos, nunca de ejemplos genéricos.
              </p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export function Predictions() {
  return (
    <section className="mx-auto w-[min(1200px,92vw)] py-28">
      <SectionHeader
        label="Predicciones"
        title="Sabe tu marca antes de la salida."
        description="Estimaciones con la fórmula de Riegel a partir de tus mejores marcas recientes, con su nivel de fiabilidad."
      />
      <div className="mt-14 grid gap-4 md:grid-cols-3">
        {[
          {
            title: "5K y 10K",
            body: "Proyección a partir de tus mejores esfuerzos en 1 km, 5 K y 10 K de los últimos 120 días.",
          },
          {
            title: "Media maratón",
            body: "Con aviso si tu volumen semanal es corto para la distancia.",
          },
          {
            title: "Maratón",
            body: "Solo se estima si tienes un esfuerzo de referencia suficientemente largo; si no, no se inventa.",
          },
        ].map((p, i) => (
          <Reveal key={p.title} delay={i}>
            <div className="surface-panel h-full p-6">
              <p className="text-xs uppercase tracking-widest text-muted-foreground">{p.title}</p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{p.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function Plans() {
  return (
    <section className="border-y border-border bg-surface/30 py-28">
      <div className="mx-auto w-[min(1200px,92vw)]">
        <SectionHeader
          label="Planes"
          title="Planes generados con tus datos, para tu carrera."
        />
        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {trainingPlans.map((p, i) => (
            <Reveal key={p.name} delay={i}>
              <motion.div whileHover={{ y: -4 }} className="surface-panel h-full p-6">
                <CalendarCheck className="size-5 text-primary" />
                <h3 className="mt-5 text-lg font-semibold">{p.name}</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  {p.weeks} semanas
                </p>
                <p className="mt-6 text-xs uppercase tracking-widest text-muted-foreground">
                  {p.level}
                </p>
              </motion.div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
