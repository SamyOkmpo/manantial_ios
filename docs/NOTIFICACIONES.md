# Notificaciones push diarias (versículo del día)

Cada usuario puede activar en **Perfil → Notificaciones** un recordatorio
diario a la hora que elija. La notificación es solo el título "Versículo del
día" y el **versículo del día** (el mismo que muestra la home ese día: el
programado por un admin si existe, o el de la rotación automática), con su
sigla al final (p. ej. `… — Romanos 8:18 RVG 2010`). Al tocarla se abre el
capítulo del versículo.

El texto se cita en la versión del usuario **solo si es una versión empaquetada
en JSON estático**; si su versión viene de API.Bible (NTV, NVI, NBLA…) se cita
la versión por defecto: el cron corre cada hora en segundo plano y no debe
gastar cuota de API.Bible.

> En iOS el sistema añade "from Manantial" (el nombre de la PWA) al título de
> toda notificación web push. Es comportamiento de iOS y no se puede quitar
> desde el código.

## Arquitectura

```
Supabase pg_cron (cada hora, en punto)
   └─ pg_net → POST https://TU-APP/api/push/send  (Bearer PUSH_CRON_SECRET)
        └─ src/lib/push-sender.ts
             ├─ lee push_subscriptions (service role)
             ├─ convierte la hora actual a la zona horaria de cada usuario
             ├─ si es su hora elegida y no se le notificó hoy → Web Push
             │    (versículo programado por admin > rotación automática,
             │     texto solo de versiones JSON locales — nunca API.Bible)
             └─ limpia suscripciones caducadas (404/410)
```

No hay Edge Functions ni servicios extra: el envío vive en el propio servidor
de la app (Vercel) y la programación en tu Supabase con `pg_cron` + `pg_net`.

## Puesta en marcha (una sola vez)

### 1. Genera las claves VAPID

```bash
npx web-push generate-vapid-keys
```

### 2. Variables de entorno en Vercel (Settings → Environment Variables)

| Variable | Valor |
| --- | --- |
| `VAPID_PUBLIC_KEY` | La clave pública generada |
| `VAPID_PRIVATE_KEY` | La clave privada generada |
| `VAPID_SUBJECT` | `mailto:tu-correo@ejemplo.com` |
| `PUSH_CRON_SECRET` | Un secreto largo aleatorio (p. ej. `openssl rand -hex 32`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Ya deberías tenerla (Dashboard → API) |
| `SUPABASE_URL` | Ya deberías tenerla |
| `BIBLE_API_KEY` | Ya deberías tenerla (el lector la usa). Las notificaciones NO la usan: nunca citan versiones de API.Bible |

Redeploya la app después de añadirlas.

### 3. Programa el cron en Supabase

Las migraciones (tablas, RLS, `bump_streak`) **NO se aplican a mano**: el
workflow `.github/workflows/supabase-migrations.yml` las aplica solo al hacer
push a `main`. Lo único manual es programar el cron en el **SQL Editor**
(sustituye la URL y el secreto):

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'manantial-daily-push',
  '0 * * * *',  -- cada hora, en punto (la notificación llega a la hora elegida)
  $$
  select net.http_post(
    url := 'https://TU-APP.vercel.app/api/push/send',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer TU_PUSH_CRON_SECRET'
    ),
    body := '{}'::jsonb
  );
  $$
);
```

Para pausarlo: `select cron.unschedule('manantial-daily-push');`

**¿Ya lo tenías programado con `'5 * * * *'`?** Con esa expresión la
notificación llega a las HH:05 en vez de HH:00. Para corregirlo ejecuta
`select cron.unschedule('manantial-daily-push');` y vuelve a programarlo con
el bloque de arriba (`cron.schedule` con el mismo nombre también sobreescribe
la programación existente).

### 4. Prueba manual

```bash
curl -X POST "https://TU-APP.vercel.app/api/push/send" \
  -H "Authorization: Bearer TU_PUSH_CRON_SECRET"
# → {"checked":N,"due":n,"sent":n,"removed":0}
```

`sent` será 0 salvo que alguna suscripción tenga su hora de recordatorio en la
hora actual (hora local del usuario) y no haya sido notificada hoy.

## Notas

- **iOS/Safari**: Web Push solo funciona con la PWA instalada en la pantalla
  de inicio (iOS 16.4+). El ajuste de Perfil lo explica al usuario.
- **Previews de Vercel**: el service worker no se registra ahí
  (`src/lib/pwa-register.ts`), así que las notificaciones solo se pueden
  activar en el dominio de producción.
- **Una al día**: `last_notified_day` garantiza como máximo una notificación
  por día y dispositivo, aunque el cron corra cada hora.
- **Zonas horarias**: se guarda el offset UTC del dispositivo al suscribirse
  (`tz_offset_min`); si el usuario cambia de huso (viaje/DST), se corrige la
  próxima vez que toque el selector de hora en Perfil.
- **Versión de Biblia**: se guarda al suscribirse (`bible_version`) y se
  sincroniza sola cuando el usuario cambia de versión en la app (o al abrir la
  app, para suscripciones anteriores a esta columna). Se usa la versión por
  defecto en su lugar cuando la elegida viene de API.Bible (para no gastar
  cuota desde el cron), no cubre el libro del día (p. ej. una versión solo NT
  con un versículo del AT) o su texto no se puede obtener.
- **Versículo programado**: si un admin programó un versículo para ese día en
  el panel (`scheduled_daily_verses`), la notificación lo usa con prioridad
  sobre la rotación automática — igual que la home.

## Aviso de racha (tarde)

El mismo `/api/push/send` horario envía un segundo aviso a la hora
`push_subscriptions.streak_reminder_hour` (20:00 por defecto; `null` = apagado,
se cambia en Perfil → avisos). Solo sale si ese día aún no se ha leído y:

- la racha depende de hoy (textos «risk», o «grace» si hay gracia en reserva),
- la gracia está cubriendo un día perdido («covering»), o
- hay un reto de recuperación en marcha («repair»).

No sale el día de reposo elegido ni cuando la racha ya se perdió sin reto.
Uno al día por dispositivo (`last_streak_notified_day`) y abre donde se dejó
la lectura (`reading_position`). Textos en `src/lib/streak-reminders.ts`.
No requiere configuración manual: usa el mismo cron.
