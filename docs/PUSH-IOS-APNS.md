# Notificaciones en la app iOS (APNs) — plan

Estado: **sin hacer** (dic. 2026). Hoy los avisos son Web Push (VAPID, ver
`NOTIFICACIONES.md`), que solo funcionan en la web/PWA instalada. Dentro de la
app nativa (Capacitor) no hay service worker ni Web Push: hace falta APNs.

## Qué necesita el dueño de Apple

1. Cuenta de Apple Developer y el equipo asignado en Xcode (firma).
2. En Xcode → target App → Signing & Capabilities: añadir **Push
   Notifications** (crea `App.entitlements` con `aps-environment`) y, opcional,
   **Background Modes → Remote notifications**.
3. En developer.apple.com → Keys: crear una **clave APNs (.p8)**. Anotar Key
   ID y Team ID. Se guardan en Vercel como variables (no en el repo):
   `APNS_KEY_P8` (contenido de la clave), `APNS_KEY_ID`, `APNS_TEAM_ID`,
   `APNS_BUNDLE_ID=app.manantial.biblia` y `APNS_ENV` (`sandbox` en pruebas
   desde Xcode, `production` en TestFlight/App Store).

## Base de datos (migración nueva, fecha posterior a la última)

Opción simple: reutilizar `push_subscriptions` con una columna
`kind text not null default 'web'` (`'web' | 'apns'`) y `apns_token text`
(para `apns`, `endpoint`/claves quedan null). Así las preferencias que ya
cuelgan de la suscripción (hora, zona, aviso de racha) valen igual y
`push-sender.ts` sigue leyendo UNA tabla. Índice único por `apns_token`.
Políticas RLS iguales que hoy (cada usuario sus filas). Idempotente
(`add column if not exists`).

## Cliente (`src/lib/push-client.ts` / `NotificationSettings`)

- En nativo (`isNativeApp()`): `PushNotifications.requestPermissions()` →
  `register()` → evento `registration` con el token → guardarlo con una
  función del servidor (como `push.functions.ts`, con `kind: 'apns'`).
- `pushNotificationActionPerformed`: abrir la ruta del aviso (mismo `url` que
  ya manda el payload web) con el router.
- Al cerrar sesión o apagar avisos: borrar la fila del token.

## Envío (`src/lib/push-sender.ts`)

- Separar las filas por `kind`. Las `web` siguen con `web-push`.
- Las `apns`: petición HTTP/2 a `api.push.apple.com` (o
  `api.sandbox.push.apple.com`) con un JWT ES256 firmado con la .p8
  (cachearlo ~50 min). Sin dependencias nuevas: `node:http2` + `node:crypto`
  (o la librería `@parse/node-apn` si se prefiere).
- Payload: `{ aps: { alert: { title, body }, sound: "default" }, url }`.
- Respuestas 410 / `BadDeviceToken` / `Unregistered` → borrar la fila (igual
  que hoy con 404/410 de Web Push).

## Pruebas

Las notificaciones remotas no llegan al simulador con APNs real desde el
servidor de forma fiable: probar en un iPhone con la app instalada desde Xcode
(`APNS_ENV=sandbox`) y después en TestFlight (`production`).
