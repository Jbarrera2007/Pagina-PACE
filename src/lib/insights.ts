/**
 * Consejos calculados con las actividades reales (sin texto genérico).
 * Cada consejo cita las cifras que lo justifican.
 */
import type { AthleteRun } from "@/hooks/use-athlete";

export interface Insight {
  title: string;
  body: string;
  tone: "ok" | "cuidado" | "info";
}

const DAY = 86_400_000;

function load(r: AthleteRun): number {
  return r.sufferScore && r.sufferScore > 0 ? r.sufferScore : r.movingTimeS / 60;
}

function mondayOf(d: Date): number {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x.getTime();
}

export function buildInsights(runs: AthleteRun[], now: Date = new Date()): Insight[] {
  const out: Insight[] = [];
  if (runs.length === 0) return out;
  const t = now.getTime();
  const sorted = [...runs].sort((a, b) => +new Date(b.date) - +new Date(a.date));

  // 1) Tiempo sin correr
  const last = sorted[0]!;
  const daysSince = Math.floor((t - new Date(last.date).getTime()) / DAY);
  if (daysSince >= 5) {
    out.push({
      title: `Llevas ${daysSince} días sin correr`,
      body: `Tu última sesión fue «${last.name}» (${(last.distanceM / 1000).toFixed(1)} km). Retoma con un rodaje suave de 30–40 minutos antes de volver a la calidad.`,
      tone: "info",
    });
  }

  // 2) Carga aguda vs crónica (solo con al menos 3 semanas de historia)
  const first = new Date(sorted[sorted.length - 1]!.date).getTime();
  if (t - first >= 21 * DAY) {
    const acute = runs.filter((r) => t - +new Date(r.date) <= 7 * DAY).reduce((s, r) => s + load(r), 0);
    const chronic = runs.filter((r) => t - +new Date(r.date) <= 28 * DAY).reduce((s, r) => s + load(r), 0) / 4;
    if (chronic > 0) {
      const acwr = acute / chronic;
      if (acwr > 1.5) {
        out.push({
          title: "Carga reciente muy por encima de tu media",
          body: `Tus últimos 7 días suman ${Math.round(acute)} puntos de carga frente a una media de ${Math.round(chronic)} por semana (ratio ${acwr.toFixed(2)}). Por encima de 1,5 sube el riesgo de lesión: recorta volumen o intensidad unos días.`,
          tone: "cuidado",
        });
      } else if (acwr > 1.3) {
        out.push({
          title: "Estás subiendo la carga deprisa",
          body: `Ratio carga aguda/crónica ${acwr.toFixed(2)} (${Math.round(acute)} vs ${Math.round(chronic)}). Mantén esta semana sin más subidas.`,
          tone: "cuidado",
        });
      } else if (acwr < 0.7 && acute > 0) {
        out.push({
          title: "Carga reciente por debajo de tu media",
          body: `Ratio ${acwr.toFixed(2)} (${Math.round(acute)} vs ${Math.round(chronic)}). Si no es una semana de descarga planificada, hay margen para subir un poco.`,
          tone: "info",
        });
      } else {
        out.push({
          title: "Carga equilibrada",
          body: `Ratio carga aguda/crónica ${acwr.toFixed(2)}: estás dentro de la zona recomendada (0,8–1,3).`,
          tone: "ok",
        });
      }
    }
  }

  // 3) Tirada larga
  const recent28 = runs.filter((r) => t - +new Date(r.date) <= 28 * DAY);
  if (recent28.length >= 3) {
    const total = recent28.reduce((s, r) => s + r.distanceM, 0);
    const longest = recent28.reduce((a, r) => (r.distanceM > a.distanceM ? r : a));
    const share = longest.distanceM / total;
    if (share > 0.4) {
      out.push({
        title: "Una sola sesión concentra mucho volumen",
        body: `Tu sesión más larga de las últimas 4 semanas (${(longest.distanceM / 1000).toFixed(1)} km) supone el ${Math.round(share * 100)}% del volumen. Reparte mejor los kilómetros entre más sesiones.`,
        tone: "info",
      });
    }
  }

  // 4) Frecuencia semanal
  const ws = mondayOf(now);
  const weeks = [1, 2, 3, 4].map((i) => runs.filter((r) => {
    const x = new Date(r.date).getTime();
    return x >= ws - i * 7 * DAY && x < ws - (i - 1) * 7 * DAY;
  }).length);
  if (t - first >= 28 * DAY) {
    const avg = weeks.reduce((a, b) => a + b, 0) / 4;
    out.push({
      title: `Corres una media de ${avg.toFixed(1).replace(".", ",")} días por semana`,
      body: `En las últimas 4 semanas completas: ${weeks.reverse().join(" · ")} sesiones por semana (de más antigua a más reciente).`,
      tone: "info",
    });
  }
  return out.slice(0, 4);
}
