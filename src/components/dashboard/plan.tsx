import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Crown, Loader2, Lock, Minus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import {
  createCheckoutSession,
  createPortalSession,
  confirmCheckout,
} from "@/lib/billing.functions";
import {
  FEATURES,
  PLANS,
  formatPrice,
  planByKey,
  tierRank,
  type CellValue,
  type PlanTier,
} from "@/lib/plans";

export type { PlanTier } from "@/lib/plans";

const REFRESH_EVENT = "pace:tier-refresh";

export function refreshPlanTier() {
  window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
}

/** Plan real del usuario, leído de la tabla subscriptions (solo la escribe el servidor). */
export function usePlanTier() {
  const { user } = useAuth();
  const [tier, setTier] = useState<PlanTier>("free");
  const [status, setStatus] = useState<string>("active");
  const [periodEnd, setPeriodEnd] = useState<string | null>(null);
  const [cancelAtEnd, setCancelAtEnd] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    window.addEventListener(REFRESH_EVENT, on);
    return () => window.removeEventListener(REFRESH_EVENT, on);
  }, []);

  useEffect(() => {
    if (!user) {
      setTier("free");
      setLoading(false);
      return;
    }
    let alive = true;
    void supabase
      .from("subscriptions")
      .select("tier,status,current_period_end,cancel_at_period_end")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return;
        const entitled = data && ["active", "trialing", "past_due"].includes(data.status);
        setTier(entitled ? (data.tier as PlanTier) : "free");
        setStatus(data?.status ?? "active");
        setPeriodEnd(data?.current_period_end ?? null);
        setCancelAtEnd(Boolean(data?.cancel_at_period_end));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user, tick]);

  return {
    tier,
    status,
    periodEnd,
    cancelAtEnd,
    loading,
    isFree: tier === "free",
    isPro: tier !== "free",
    isElite: tier === "elite",
  };
}

export function requestUpgrade() {
  window.dispatchEvent(new CustomEvent("pace:upgrade"));
}

/** Inicia el pago en Stripe para el plan elegido. */
export function useCheckout() {
  const checkoutFn = useServerFn(createCheckoutSession);
  const portalFn = useServerFn(createPortalSession);
  const [busy, setBusy] = useState<string | null>(null);

  const checkout = useCallback(
    async (tier: "pro" | "elite") => {
      setBusy(tier);
      try {
        const { url } = (await checkoutFn({ data: { tier, origin: window.location.origin } })) as { url: string };
        window.location.href = url;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo iniciar el pago");
        setBusy(null);
      }
    },
    [checkoutFn],
  );

  const manage = useCallback(async () => {
    setBusy("portal");
    try {
      const { url } = (await portalFn({ data: { origin: window.location.origin } })) as { url: string };
      window.location.href = url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir el portal de facturación");
      setBusy(null);
    }
  }, [portalFn]);

  return { checkout, manage, busy };
}

/** Al volver de Stripe (?billing=success) confirma el pago y refresca el plan. */
export function BillingReturnHandler() {
  const confirmFn = useServerFn(confirmCheckout);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("billing");
    if (!p) return;
    window.history.replaceState({}, "", window.location.pathname);
    if (p === "cancelled") {
      toast.message("Pago cancelado. No se ha hecho ningún cargo.");
      return;
    }
    void (async () => {
      try {
        const r = (await confirmFn({})) as { tier: PlanTier };
        refreshPlanTier();
        if (r.tier === "free") toast.message("Estamos confirmando tu pago; si no se activa en un minuto, recarga la página.");
        else toast.success(`Plan ${r.tier.toUpperCase()} activado. ¡Gracias!`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo confirmar el pago");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Envuelve una métrica premium: la difumina y muestra el candado con CTA. */
export function Locked({
  locked,
  children,
  label = "PRO",
  teaser,
}: {
  locked: boolean;
  children: React.ReactNode;
  label?: string;
  teaser?: string | undefined;
}) {
  if (!locked) return <>{children}</>;
  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div aria-hidden className="pointer-events-none select-none blur-[7px] saturate-50 opacity-60">
        {children}
      </div>
      <div className="absolute inset-0 grid place-items-center bg-background/40 p-4 text-center backdrop-blur-[2px]">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-xs"
        >
          <span className="mx-auto grid size-10 place-items-center rounded-2xl border border-primary/40 bg-primary/10 text-primary">
            <Lock className="size-4" />
          </span>
          <p className="mt-3 text-sm font-semibold">Disponible en {label}</p>
          {teaser && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{teaser}</p>}
          <button
            onClick={requestUpgrade}
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-transform hover:scale-[1.03]"
          >
            <Sparkles className="size-3.5" /> Ver planes
          </button>
        </motion.div>
      </div>
    </div>
  );
}

/** Banner superior para cuentas gratuitas. */
export function UpgradeBanner({ hiddenCount }: { hiddenCount: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="surface-panel relative flex flex-wrap items-center justify-between gap-4 overflow-hidden p-5"
    >
      <div className="relative min-w-0">
        <p className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-primary">
          <Crown className="size-3.5" /> Plan Free
        </p>
        <h3 className="mt-2 text-sm font-semibold sm:text-base">
          Tienes {hiddenCount} funciones avanzadas bloqueadas
        </h3>
      </div>
      <button
        onClick={requestUpgrade}
        className="relative inline-flex shrink-0 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-medium text-primary-foreground transition-transform hover:scale-[1.03]"
      >
        <Sparkles className="size-3.5" /> Ver planes
      </button>
    </motion.section>
  );
}

function Cell({ value, accent, soon }: { value: CellValue; accent?: boolean; soon?: boolean }) {
  if (soon) return <span className="text-[11px] text-muted-foreground">Próximamente</span>;
  if (value === true) return <Check className={`mx-auto size-4 ${accent ? "text-primary" : "text-foreground"}`} />;
  if (value === false) return <Minus className="mx-auto size-4 text-muted-foreground/50" />;
  return <span className="text-xs text-muted-foreground">{value}</span>;
}

/** Tarjetas de los tres planes con botón de compra real. */
export function PlanCards() {
  const { tier, cancelAtEnd, periodEnd, status } = usePlanTier();
  const { checkout, manage, busy } = useCheckout();

  const renewLabel = periodEnd
    ? new Date(periodEnd).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })
    : null;

  return (
    <div className="grid gap-3 md:grid-cols-3">
      {PLANS.map((p) => {
        const current = p.key === tier;
        const upgrade = tierRank(p.key) > tierRank(tier);
        const perks = FEATURES.filter((f) => {
          const v = f[p.key];
          return v !== false && !f.soon;
        });
        return (
          <div
            key={p.key}
            className={`surface-panel flex flex-col p-5 ${current ? "border-primary/50 ring-1 ring-primary/30" : ""}`}
          >
            <div className="flex items-baseline justify-between">
              <p className="font-display text-lg font-semibold">{p.name}</p>
              <span className="text-xs text-muted-foreground">{formatPrice(p)}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{p.tagline}</p>
            <ul className="mt-4 flex-1 space-y-2 text-xs">
              {perks.map((f) => (
                <li key={f.feature} className="flex gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  <span>
                    {f.feature}
                    {typeof f[p.key] === "string" && (
                      <span className="text-muted-foreground"> · {f[p.key] as string}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-5">
              {current ? (
                <>
                  <p className="rounded-full border border-primary/40 bg-primary/10 px-4 py-2 text-center text-xs font-medium text-primary">
                    Tu plan actual
                  </p>
                  {p.key !== "free" && renewLabel && (
                    <p className="mt-2 text-center text-[11px] text-muted-foreground">
                      {cancelAtEnd ? `Se cancela el ${renewLabel}` : `Próxima renovación: ${renewLabel}`}
                      {status === "past_due" ? " · pago pendiente" : ""}
                    </p>
                  )}
                  {p.key !== "free" && (
                    <button
                      onClick={() => void manage()}
                      disabled={busy !== null}
                      className="mt-2 w-full rounded-full border border-border px-4 py-2 text-xs transition-colors hover:bg-secondary disabled:opacity-60"
                    >
                      {busy === "portal" ? "Abriendo…" : "Gestionar suscripción"}
                    </button>
                  )}
                </>
              ) : upgrade ? (
                <button
                  onClick={() => void checkout(p.key as "pro" | "elite")}
                  disabled={busy !== null}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-4 py-2.5 text-xs font-medium text-primary-foreground transition-transform hover:scale-[1.02] disabled:opacity-60"
                >
                  {busy === p.key ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  Pasar a {p.name} · {formatPrice(p)}
                </button>
              ) : (
                <p className="px-4 py-2 text-center text-[11px] text-muted-foreground">
                  Para bajar de plan usa «Gestionar suscripción».
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PlanComparison({ tier }: { tier: PlanTier }) {
  return (
    <div className="surface-panel p-5">
      <header>
        <h2 className="text-sm font-semibold tracking-tight">Qué incluye cada plan</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Estás en el plan <span className="text-foreground">{planByKey(tier).name}</span>
        </p>
      </header>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <thead>
            <tr className="text-left">
              <th className="py-2 text-xs font-normal text-muted-foreground">Función</th>
              {PLANS.map((p) => (
                <th key={p.key} className="w-28 py-2 text-center">
                  <span className={`block text-xs font-semibold ${p.key === "pro" ? "text-primary" : ""}`}>{p.name}</span>
                  <span className="block text-[11px] font-normal text-muted-foreground">{formatPrice(p)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FEATURES.map((r) => (
              <tr key={r.feature} className="border-t border-border/70">
                <td className="py-2.5 pr-3 text-xs">{r.feature}</td>
                <td className="py-2.5 text-center"><Cell value={r.free} soon={r.soon ?? false} /></td>
                <td className="py-2.5 text-center"><Cell value={r.pro} accent soon={r.soon ?? false} /></td>
                <td className="py-2.5 text-center"><Cell value={r.elite} accent soon={r.soon ?? false} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
