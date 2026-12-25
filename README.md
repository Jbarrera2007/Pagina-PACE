# PACE — Train Smarter. Run Faster.

Plataforma para corredores: importa tus entrenamientos reales desde Strava, calcula carga, predicciones y objetivos, y te da un IA Coach (Gemini) que conoce tus datos.

**Stack:** TanStack Start (React + Vite) · Supabase (login + base de datos) · Strava · Stripe · Google Gemini.

---

## ▶️ Cómo ejecutarlo

Necesitas **Node.js 20 o superior** (https://nodejs.org).

- **Windows:** doble clic en `iniciar.bat`
- **Mac / Linux:** `./iniciar.sh`
- **A mano:** `npm install` y luego `npm run dev`

Se abre en **http://localhost:8080**.
Para ver qué te falta configurar: **http://localhost:8080/api/health** (con `?ai=1` prueba también Gemini).

---

## ⚙️ Configuración (solo la primera vez)

Todo va en el archivo `.env` (hay una plantilla en `.env.example`). Cada servicio es independiente: puedes configurarlos de uno en uno y la web te dirá qué falta.

### 1. Supabase — login y base de datos (obligatorio)

> ✅ **Ya hecho en tu proyecto «PACE»** (`nmlguxhsmwalepifivvj`): las 20 tablas, permisos y seguridad están aplicados, tus 5 usuarios conservados, y el `.env` ya apunta a él. Solo te falta el punto 3 (la clave `service_role`) y revisar el 4. Los pasos 1–2 son para montarlo en un proyecto nuevo.

1. Entra en https://supabase.com → tu proyecto → **SQL Editor**.
2. Pega y ejecuta el contenido de **`supabase/setup.sql`** (proyecto nuevo/vacío).
   - Si usas el proyecto que ya tenías (el de Lovable) y ya tiene las tablas antiguas, ejecuta **solo** `supabase/migrations/20261221000000_pace_v2_races_goals_billing.sql`.
   - Es seguro ejecutarlo más de una vez.
3. **Project Settings → API**: copia la URL, la `anon/publishable` key y la **`service_role`** key al `.env`
   (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_*` y `SUPABASE_SERVICE_ROLE_KEY`).
   > La `service_role` es secreta: solo la usa el servidor (Strava, pagos, límite de IA). Sin ella esas partes no funcionan.
4. **Authentication → URL Configuration**: Site URL `http://localhost:8080` y en Redirect URLs `http://localhost:8080/**`.
5. *(Para probar rápido)* **Authentication → Providers → Email** → desactiva "Confirm email" para entrar sin confirmar el correo.
6. *(Opcional)* Google: **Authentication → Providers → Google** (necesita un OAuth Client de Google Cloud). Sin esto el botón de Google avisa y se puede usar email + contraseña.

### 2. Strava — tus datos reales

1. https://www.strava.com/settings/api → crea una aplicación.
2. **Authorization Callback Domain:** `localhost`
3. Copia *Client ID* y *Client Secret* a `STRAVA_CLIENT_ID` / `STRAVA_CLIENT_SECRET`.
4. En la web: **Perfil → Conectar con Strava**. Importa tus últimos 12 meses de carreras y calcula tus mejores marcas (1 km, 5 K, 10 K…). La primera vez tarda un poco porque Strava limita las peticiones; si se corta, pulsa **Sincronizar** de nuevo.

### 3. Gemini — IA Coach y planes

1. https://aistudio.google.com/apikey → crea una clave → `GEMINI_API_KEY`.
2. Prueba: http://localhost:8080/api/health?ai=1 debe mostrar `"reply": "ok"`.

### 4. Stripe — pagos Pro y Elite

1. https://dashboard.stripe.com (modo **prueba**) → **Product catalog**: crea *PACE Pro* (12 €/mes recurrente) y *PACE Elite* (29 €/mes). Copia sus `price_...` a `STRIPE_PRICE_PRO` y `STRIPE_PRICE_ELITE`.
2. **Developers → API keys**: copia la *Secret key* (`sk_test_...`) a `STRIPE_SECRET_KEY`.
3. **Settings → Billing → Customer portal**: actívalo (lo usa el botón «Gestionar suscripción»).
4. Webhook en local (instala la [Stripe CLI](https://stripe.com/docs/stripe-cli)):
   ```
   stripe listen --forward-to localhost:8080/api/public/stripe/webhook
   ```
   Copia el `whsec_...` que muestra a `STRIPE_WEBHOOK_SECRET` y reinicia.
5. Prueba: **Perfil → Pasar a Pro** → tarjeta `4242 4242 4242 4242`, cualquier fecha futura y CVC.

> Reinicia `npm run dev` cada vez que cambies el `.env`.

**Dar un plan a mano (sin pagar)**, desde el SQL Editor de Supabase:
```sql
update public.subscriptions set tier = 'pro', status = 'active'
where user_id = (select id from auth.users where email = 'tu@email.com');
```

---

## 💳 Qué incluye cada plan (aplicado de verdad, no solo en pantalla)

| | Free | Pro 12 €/mes | Elite 29 €/mes |
|---|---|---|---|
| Strava, métricas básicas, carreras y objetivos | ✅ | ✅ | ✅ |
| Historial | 30 días | Ilimitado | Ilimitado |
| IA Coach | 5 mensajes/día (límite en servidor) | Ilimitado | Ilimitado |
| PACE IQ (Runner IQ, recuperación, fatiga) | — | ✅ | ✅ |
| Predicciones de marca y probabilidad de objetivos | — | ✅ | ✅ |
| Generador de planes con IA | — | ✅ | ✅ |
| Exportar actividades a CSV | — | — | ✅ |
| Panel de entrenador | — | — | Próximamente |

El plan se lee de la tabla `subscriptions`, que **solo escribe el servidor** (webhook de Stripe): un usuario no puede darse un plan desde el navegador. El límite de IA y el generador de planes se comprueban en el servidor.

---

## ✅ Qué se corrigió

- **No compilaba:** `week-compare.tsx` contenía una copia del hook de datos en vez del componente. Restaurado y conectado a datos reales.
- **PACE IQ** usaba una lista vacía y valores inventados (objetivos «Sub 40 en 10K», «Maratón de Valencia», predicciones de 19:11…). Ahora usa tus actividades y **no calcula nada si hay pocos datos**.
- **Datos falsos eliminados:** cifras y testimonios de la landing («128 K corredores»…), integraciones que no existían (Garmin directo, Coros…), predicciones y probabilidades fijas, fecha de renovación fija, ajustes de mentira.
- **Carreras y objetivos:** antes vivían en el navegador y se perdían. Ahora se guardan en Supabase; puedes añadir cualquier carrera (800 m a maratón, cross…), ligar objetivos de tiempo a carreras y marcas manuales. El progreso se calcula con tus datos.
- **Predicciones:** fórmula de Riegel sobre tus mejores esfuerzos reales de Strava, con fiabilidad y avisos de volumen. Sin esfuerzo de referencia, no hay predicción.
- **Strava:** la tabla de tokens no era legible con la sesión del usuario (siempre salía «desconectado»). Ahora va por servidor; importación paginada y mejores marcas oficiales.
- **Pagos:** no existían. Ahora hay Stripe Checkout, portal de cliente y webhook. Eliminado el «código de creador» que dejaba saltarse el pago desde el navegador.
- **IA:** no sabía la fecha (el prompt lo pedía pero no se la daba); ahora recibe fecha/hora de Madrid, semanas, sesiones, marcas, carreras y objetivos. Límite diario aplicado en servidor. Mensajes de error claros. Eliminado `/api/pie-insight` (sin autenticación y dependía de un servicio ajeno).
- **Login:** añadido «¿Olvidaste tu contraseña?», redirección correcta tras confirmar el correo y errores comprensibles.
- **Base de datos:** la 3.ª migración repetía las dos primeras y rompía `db push`; eliminada. Añadida una migración nueva y un `setup.sql` único.
- Eliminados `pie.tsx` (copia muerta de 1 900 líneas), `pace-data.ts` (datos de ejemplo) y botones decorativos sin función.

## ⚠️ Límites honestos

- Probé compilación, tipos, SQL en un Postgres real, la lógica de predicciones/consejos/objetivos y las rutas del servidor. **No pude probar contra tu Supabase, Strava, Stripe ni Gemini reales** (el entorno donde trabajé no tiene acceso a ellos): úsalos con `/api/health` y revisa el primer sync y el primer pago en modo prueba.
- Las predicciones son **estimaciones** (Riegel); la de 800 m no se ofrece porque la fórmula no es fiable en pruebas anaeróbicas.
- El panel de entrenador (Elite) aún no existe y aparece como «Próximamente».
- Producción: sube el proyecto a un hosting Node/Cloudflare con las mismas variables de entorno, cambia las URLs de Supabase/Strava, y crea un webhook de Stripe apuntando a `https://TU-DOMINIO/api/public/stripe/webhook`.

---

## 🌐 Desplegarlo (para abrirlo desde el móvil)

El proyecto detecta solo el destino al compilar:

**Vercel (recomendado, se hace desde el móvil)**
1. vercel.com → *Add New → Project → Import Git Repository* → `Pagina-PACE`.
2. No toques Build ni Output.
3. *Environment Variables*: pega el contenido de `.env.example` y rellena los valores (Supabase URL y clave pública, `VITE_SUPABASE_*`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, y más tarde Strava y Stripe).
4. *Deploy*. Con la URL resultante, en Supabase → Authentication → URL Configuration pon *Site URL* = esa URL y en *Redirect URLs* `https://TU-URL/**`.
5. Abre `https://TU-URL/api/health` para ver qué falta.

**Servidor Node (Render, Railway, VPS…)**
- Build: `npm install && NITRO_PRESET=node-server npm run build`
- Start: `node .output/server/index.mjs`
- Define también `NODE_VERSION=22`.

**Cloudflare Workers:** es el destino por defecto de `npm run build` fuera de Vercel (`npx wrangler deploy`).

Tras desplegar, actualiza también: dominio de callback de Strava, y el webhook de Stripe → `https://TU-URL/api/public/stripe/webhook`.
