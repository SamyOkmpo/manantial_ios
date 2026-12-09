# Manantial — guía operativa del proyecto

App de Biblia en español (PWA). TanStack Start + React + Tailwind + Supabase.
Historia: nació en Lovable, pero **ya NO usa Lovable para nada** — cualquier
referencia a Lovable que encuentres es un resto histórico y puede limpiarse.

## Cómo se despliega (LEER ANTES DE DAR INSTRUCCIONES DE DEPLOY)

- **App**: Vercel vía integración Git. Cada push a `main` despliega producción
  automáticamente. Dominio de producción: `manantial-mu.vercel.app` (único host
  donde se registra el service worker — ver `src/lib/pwa-register.ts`).
- **Base de datos**: Supabase propio del dueño (project ref en
  `supabase/config.toml`). Las migraciones de `supabase/migrations/` se aplican
  **automáticamente** con el workflow `.github/workflows/supabase-migrations.yml`
  (`supabase db push --linked`) en cada push a `main`.
  - ⚠️ **Nunca pidas aplicar migraciones a mano en el SQL Editor**: se
    duplicaría la aplicación y `db push` fallará después. Si algo se aplicó
    manualmente alguna vez, las migraciones deben ser idempotentes
    (`if not exists`, `drop policy if exists` antes de `create policy`, etc.).
  - ⚠️ **El timestamp de una migración nueva debe ser POSTERIOR a todas las
    existentes** (usa la fecha/hora actual). Una migración con fecha anterior
    a la última aplicada hace que `db push` falle ("Found local migration files
    to be inserted before the last migration") y BLOQUEA todas las siguientes:
    pasó del 9 al 24 de sept. de 2026 con `verse_card_config`. Tras fusionar,
    revisa que el workflow "Supabase migrations" quede en verde.
    El paso usa `supabase db push --linked --yes`: el CLI `latest` empezó a
    pedir confirmación (nov. 2026) y sin `--yes` fallaba sin aplicar nada.
    También se puede lanzar a mano (`workflow_dispatch`).
  - Lo único que sí se configura a mano en Supabase es lo que no es migración
    (p. ej. el cron `pg_cron` de notificaciones — ver `docs/NOTIFICACIONES.md` —
    y el ajuste Authentication → "Enable manual linking", necesario para que un
    invitado pueda vincular Google conservando su progreso; sin él, el código
    cae al flujo normal y crea un usuario nuevo).
- **Gestor de paquetes**: hay tres lockfiles (`bun.lock`, `pnpm-lock.yaml`,
  `package-lock.json`). **Vercel instala con pnpm en modo frozen-lockfile**:
  al añadir/quitar dependencias hay que actualizar LOS TRES
  (`bun install`, `pnpm install --lockfile-only`, `npm install --package-lock-only`)
  o el deploy falla con `ERR_PNPM_OUTDATED_LOCKFILE`.

## Comandos

- `bun run dev` — desarrollo (necesita `.env` con las VITE_SUPABASE_*)
- `bunx tsc --noEmit` — typecheck
- `bunx eslint --fix <files>` — lint (Prettier integrado)
- `bun run build` — build de producción (genera también el service worker)
- ⚠️ Con `bun run dev` encendido, el plugin de rutas de TanStack **reescribe
  un archivo de `src/routes/` con una plantilla vacía** si lo guardas con un
  error de sintaxis (se perdió así el lector una vez). Apaga el dev server
  antes de editar rutas grandes, o haz commit antes de probar.

## App iOS (Capacitor)

- `npm run build:ios` (SPA en `dist-ios/`) y `npx cap sync ios`; proyecto en
  `ios/App`. Las funciones del servidor y `/api` van a Vercel
  (`src/lib/native.ts`).
- **Acceso en la app** (`src/lib/native-auth.ts`, dic. 2026): Google NO se
  abre en el WebView (lo bloquea): `signInWithGoogle` pide la URL con
  `skipBrowserRedirect` y la abre con `@capacitor/browser`. Supabase vuelve al
  esquema propio `app.manantial.biblia://auth/callback` (`CFBundleURLTypes`
  en `Info.plist`); `NativeAppBridge` (`__root`) cierra el navegador y lleva
  el enlace a `/auth/callback` o `/reset-password`, que canjean el `?code=`
  como en la web (el code verifier PKCE está en el WebView). Todo
  `redirectTo`/`emailRedirectTo` va con `authRedirectUrl(…)`, nunca
  `window.location.origin` (en la app es `capacitor://localhost`). Requiere
  `app.manantial.biblia://**` en Supabase → Authentication → URL
  Configuration → Redirect URLs.
- **YouTube en la app** (dic. 2026): WKWebView no manda Referer desde
  `capacitor://localhost` y YouTube daba el error 150/152/153. En la app el
  reproductor va en la página PUENTE `/yt-embed` de la web (https,
  `src/lib/yt-embed-page.ts`, ruta en `src/server.ts`) metida en un iframe y
  manejada por postMessage (`src/lib/yt-bridge.ts`, imita la IFrame API que usa
  `GlobalMusicPlayer`; solo obedece a `capacitor://localhost`/`ionic://localhost`).
  Tiene que estar DESPLEGADA en producción. Método nuevo del reproductor →
  añadirlo a los dos archivos (lista `METHODS` del puente).
- **Límites de uso** (dic. 2026, migración `20261209140000_rate_limits.sql`,
  `src/lib/rate-limit.server.ts`): contador en Supabase (`rate_limit_hit`,
  solo `service_role`), no en memoria (Vercel). Solo cuenta lo que va a
  API.Bible o a Gemini (la caché no): capítulos 60 / búsquedas 30 cada 10 min
  y listas 20/h por IP (con el tope, el capítulo sale de la copia guardada si
  la hay); Explorar 30 análisis nuevos al día por cuenta, 10 por invitado y 80
  por IP. Si Supabase falla, deja pasar. Responde 429 con un Error que empieza
  por `[límite]`; la interfaz lo muestra con `rateLimitMessage`
  (`src/lib/rate-limit-message.ts`). Funciones del servidor sin datos →
  `.inputValidator(noInput)` (`src/lib/no-input.ts`).
- **CORS para la app** (`src/server.ts`): solo `capacitor://localhost` /
  `ionic://localhost` (nunca `*`). El cliente de TanStack manda
  `x-tsr-serverFn` y LEE `x-tss-serialized`/`x-tss-raw`: si se quitan de
  Allow/Expose-Headers, ninguna función del servidor responde en la app.
  Tiene que estar DESPLEGADO en la web de producción.
- **Solo en la app** (`src/lib/native-ui.ts`, `html[data-native]`,
  `useIsNativeApp`): enlaces externos en el navegador interno, enlaces a la
  web propia abiertos dentro de la app, renovación de sesión parada en
  segundo plano, sin avisos push (hasta APNs, `docs/PUSH-IOS-APNS.md`) ni
  textos de «instalar/navegador». El interruptor háptico oculto va apagado
  (vibra `@capacitor/haptics`; si no, vibraba dos veces).
- App Store: `PrivacyInfo.xcprivacy` (en el target), solo iPhone y vertical,
  textos de cámara/fotos en `Info.plist`. Icono y splash salen del logo de
  `/api/icon` (fondo azul `#011835`, igual en `LaunchScreen.storyboard` y
  `SplashScreen.backgroundColor`).

## PWA / Service worker

- El SW se **escribe a mano** en `src/sw.js` (fuente) y `scripts/generate-sw.mjs`
  lo empaqueta post-build con esbuild + inyecta el manifiesto de precache
  (`getManifest`) hacia `.vercel/output/static/sw.js`. **Editar `src/sw.js`, NO
  el generado.** Importa `public/sw-push.js` (handlers de Web Push).
  - Navegaciones = **NetworkFirst**: online va a la red (SSR fresco); si la
    red falla sirve la copia guardada. Si la red NO RESPONDE en 8 s
    (`NAV_SLOW_MS`, mala señal / wifi sin internet) arranca con la copia de ESTE
    build (página o app shell "/") y la petición sigue por detrás; sin eso la
    pantalla quedaba en blanco más de un minuto. NO bajar ese límite a pocos
    segundos: con 3 s (PR #271) un cold-start de Vercel servía la copia estando
    online.
  - `activate` NO hace nada con red (mientras no termina, TODAS las peticiones
    de la página esperan): re-descargar libros o el app shell ahí dejaba la app
    en blanco tras cada deploy con mala señal. Ese trabajo va en
    `maintenance()`, cuando la app manda `CHECK_PRECACHE`.
  - `setCatchHandler`: una navegación offline que no está cacheada arranca la
    SPA desde un app-shell cacheado (así se lee lo descargado aunque no se
    hubiera visitado la página) y, si no hay ninguna, sirve `public/offline.html`.
  - Páginas HTML en caché **por build** (`pages-<BUILD_ID>`, lo inyecta
    `generate-sw.mjs`): cada HTML apunta a los JS/CSS de SU build. El `install`
    guarda "/" del build nuevo y el `activate` borra las de builds anteriores.
  - **NUNCA borrar cachés desde la app al actualizar** (`pwa-register.ts`): se
    hacía y vaciaba el precache recién instalado (mismo nombre entre versiones;
    Workbox no lo repara) → la app no arrancaba sin conexión tras cada deploy.
    El SW se autorrepara: `repairPrecache` cuando la app manda
    `CHECK_PRECACHE` (al arrancar con red; no dentro de `activate`, que
    bloquearía las peticiones de la página).
  - **Ninguna petición espera sin fin** (`fetchWithTimeout` /
    `resilientFetch`, `src/lib/network.ts`): Supabase (15 s, salvo subidas a
    Storage), funciones del servidor (`serverFns.fetch` en `src/start.ts`, 25 s;
    Explorar pasa su propio fetch), libros `/bibles/` (15 s). Sin conexión,
    Supabase y las funciones fallan al instante. El token para las funciones
    (`auth-attacher.ts`) y la sesión al arrancar (`useSession`, 3,5 s) no
    esperan a la red: siguen con lo guardado. EXCEPCIÓN: la renovación del
    token (`/auth/v1/token?grant_type=refresh_token`) NUNCA se corta por tiempo: cortar la renovación del token
    hacía que supabase-js reintentara con el refresh token ya rotado, fuera del
    margen de reuso (10 s), y Supabase revocaba la sesión («Tu sesión se
    cerró», nov. 2026; más frecuente tras cada deploy). Y la renovación SOLO sale con la
    app VISIBLE (`supabaseFetch` en `integrations/supabase/client.ts` espera
    a `visibilitychange`): la recarga tras un deploy ocurre con la app OCULTA
    y, si renovaba entonces, iOS congelaba la PWA con la respuesta en vuelo →
    Supabase rotaba el token, el teléfono se quedaba con el viejo y horas
    después lo presentaba fuera del margen de reuso → sesión revocada. Cada
    renovación (ok / error con su `error_code`) y cada cierre no pedido quedan
    en `src/lib/auth-log.ts` (Perfil → Acerca de → Diagnóstico de la sesión):
    mirarlo ANTES de adivinar la causa de un «me sacó de la sesión».
    `refresh_token_not_found` = el servidor BORRÓ la sesión: lo hacía «Cerrar
    sesión» en cualquier otro sitio (vista previa, otro navegador), porque
    `signOut()` sin `scope` es GLOBAL. `signOutUser` usa `scope: "local"`;
    no volver a llamar `signOut()` sin él. Un
    `SIGNED_OUT` que nadie pidió ya no se ignora a ciegas (`verifyUnrequestedSignOut`,
    `useSession.ts`): se intenta recuperar desde el espejo y solo si el
    servidor rechazó el token de verdad (espejo borrado) y hay red se acepta el
    cierre y se avisa; antes la app seguía «dentro» sin guardar nada hasta
    recargar. Un fallo de red o 5xx NUNCA cuenta como rechazo
    (`isConfirmedAuthError`). El loader raíz no consulta nada
    en el navegador (si se colgaba, TODA la app quedaba en blanco). Los
    reintentos internos de postgrest-js están APAGADOS (`client.rest.retry`):
    sin red cada lectura tardaba ~8 s en fallar. También llevan tiempo límite
    las descargas sin conexión, párrafos, títulos y referencias cruzadas (una
    promesa colgada se quedaba guardada toda la sesión), y la cola de guardados
    se detiene al primer fallo de red.
  - El lector NO muestra el texto del capítulo anterior (keepPreviousData) más
    de 300 ms ni con subrayados/notas/favoritos del nuevo encima: se veía p. ej.
    «Salmos 121» con el texto de Ezequiel 37 cuando la carga se colgaba.
  - Guardados (subrayar, favorito, nota): se encolan si el fallo es de RED
    (`isNetworkError`, `src/lib/network.ts`), no solo con `navigator.onLine ===
    false` (wifi sin internet deja `onLine` en true). Las colas
    (`mutationQueue`, `activityQueue`, FUMS) al terminar RELEEN y quitan solo lo
    enviado: guardar la copia del inicio borraba lo encolado mientras tanto.
- **Modo sin conexión**: los libros de las versiones LOCALES se pueden descargar
  en bloque (perfil → "Sin conexión") a la caché dedicada `bible-download`
  (`src/lib/offline-downloads.ts`); el SW la consulta antes que la caché de
  runtime. Los datos de usuario (subrayados, notas, favoritos, racha) se leen
  offline desde la caché de React Query persistida por usuario
  (`src/lib/query-persistence.ts`). La ESCRITURA offline de esos datos aún
  necesita red (salvo la racha, que ya tiene su cola en
  `services/activityQueue.ts`).
  - **La licencia de API.Bible es SOLO de Manantial**: no compartir la clave,
    la caché ni ningún endpoint con otra app (Lamad la usaba vía
    `/api/capitulo`, contra los términos; se retiró en nov. 2026 y responde 410).
  - Las versiones de API.Bible (NBLA/NVI/NTV…) **no
  se descargan** (términos de API.Bible: no redistribuir, cachear <500
  versículos consecutivos y refrescar a menudo; además, cuota). Sin conexión
  solo se releen los ÚLTIMOS capítulos leídos con red: `src/lib/api-chapter-recent.ts`
  (Cache API, máx. 400 versículos por versión y 14 días; con red se pide siempre
  al servidor). No subir esos topes ni añadir descarga en bloque sin permiso
  escrito de API.Bible/editorial. Para leer la Biblia entera offline, versión local.
  - Los JSON de `/bibles/` no llevan hash: si se corrige su TEXTO (p. ej. con
    `node scripts/fix-local-text.mjs`, erratas de espacios/puntuación de las
    versiones locales), sube `BIBLE_DATA_REV` en `src/sw.js` o quien ya leyó o
    descargó ese libro seguirá viendo el texto viejo.
  - Imágenes de Supabase Storage (foto de perfil, fondos propios del versículo)
    van por la caché `storage-images` del SW; la foto además se guarda pequeña
    en localStorage (`ProfileAvatar`) para salir al instante y sin conexión.
    Perfil le pasa `url={undefined}` mientras llega la query del perfil: así
    sale la copia guardada (sin fundido) en vez de las iniciales; si la URL
    cambió, la nueva se descarga por detrás y reemplaza la copia al estar lista.
  - La query del capítulo usa `networkMode: "always"` (`src/lib/chapter-query.ts`):
    con el modo por defecto, offline React Query PAUSA la query y —con
    `keepPreviousData`— el lector se quedaba pegado mostrando el último capítulo
    abierto con red en todos los siguientes. Ejecutándola siempre, offline sirve
    lo descargado (local) o falla de verdad y aparece el estado vacío correcto.
    Lo mismo vale para TODA query que lea JSON de `/bibles/` (mapa de párrafos,
    títulos `headings-es.json`): sin `networkMode: "always"` offline se quedan
    en pausa y el lector sale sin títulos y sin párrafos.
- **Tutorial de instalación**: solo en DOS sitios — tarjeta de Inicio
  (`InstallPrompt`, desde la 1.ª visita, se cierra con la X) y Perfil →
  Aplicación (`InstallAppEntry`, permanente). Los pasos se escriben una vez en
  `src/components/InstallPrompt.tsx`; cualquier otro sitio solo enlaza con
  `openInstallEntry()` (`src/lib/pwa-install.ts`). No añadir más copias. Solo
  aparece en el host de producción y si la app no está ya instalada.
- **Barra de estado (franja de la hora, iOS)**: con una hoja abierta
  (`BottomSheet`), la `theme-color` pasa al color de la barra oscurecido por el
  velo (`dimStatusBarForSheet`, `src/lib/themes.ts`: `--chrome-base` con
  `--scrim` encima, mezclado con `color-mix`) y vuelve apenas la hoja empieza a
  irse (`useSheetExit`, `onLeave`) o al desmontarse; con varias hojas, al cerrar
  la última. Así la franja se oscurece junto con el velo, que ahora es liso hasta
  arriba. Se probó primero en Sabidú (iPhone, iOS 26, nov. 2026): ahí la franja
  se oscureció con la `theme-color`, aunque antes se creía que iOS 26 la
  ignoraba. Lo que NO funcionó antes (no volver): una tira fija `.status-strip`
  que aparecía oscurecida con cada hoja (iOS se confundía al muestrearla) y
  oscurecer `<html>` (Safari teñía de gris su barra de abajo). Sin hoja, iOS
  tiñe la franja con el elemento FIJO y opaco que toca el borde de arriba (en el
  lector, `.reader-head`) o con el fondo de `<html>`. Al cambiar de tema `<html>`
  cambia AL INSTANTE (sin fundido: iOS tomaba un color a medio camino y la
  franja se quedaba con el tema anterior) y la cabecera del lector se funde con
  la página. Las hojas usan topes en `dvh` y como mucho 90 %: con `vh` en Safari
  llegaban arriba. En vidrio el ambiente arranca arriba con un color liso
  (`--glass-top`) que usan `<html>` y `theme-color`; el conmutador de pestañas es
  liso (`--tabs-top`).
- `viewport-fit=cover` está activo: cualquier UI fija al borde inferior debe
  compensar `env(safe-area-inset-bottom)` (ver la barra de tabs en
  `src/components/AppShell.tsx`).
- **Háptica** (`src/lib/haptics.ts`): Android usa `navigator.vibrate` con
  pulsos de 25 ms o más (nov. 2026: con 8–14 ms los Samsung no vibraban
  nada; no volver a bajarlos); iPhone
  (iOS 18+) un `<label>` con `<input type="checkbox" switch>` DENTRO,
  `display:none`, se pulsa y se quita. Llamar a `haptic()` SIEMPRE desde un
  `onClick` (no `onPointerDown`/`touchstart`): en iOS el gesto del usuario
  llega al soltar y sin él no vibra. Dentro de un efecto o tras un `await` en
  iOS no vibra (p. ej. la celebración al terminar el capítulo): si la acción
  espera a la red, vibrar ANTES del primer `await`. Se puede apagar en
  Perfil → Vibración (`hapticsEnabled`, localStorage `manantial.haptics`); en
  iPhone ese interruptor es el nativo de iOS, que vibra solo (sirve de prueba).
  Seleccionar un versículo da un toque «light» (lector y lectura paralela).
  **iOS 26 ya NO vibra con `label.click()` por código**: solo cuando el
  USUARIO cambia un interruptor. Por eso los versículos son
  `<label htmlFor={HAPTIC_SWITCH_ID}>` de un interruptor oculto
  (`HapticSwitch` en `__root`, `disabled` si la vibración está apagada): el
  toque real lo cambia y el sistema vibra. El interruptor va en el CENTRO de
  la pantalla, no en `top:0` (en la PWA esa zona es la de la isla). La
  preferencia de vibración de la PWA es aparte de la de Safari (cada una
  tiene su localStorage). Sitio nuevo con «toque» en iPhone
  → envolverlo así (no sirve dentro de un enlace: el router cancela el clic).
- **Rebote de la barra inferior** (`src/lib/tab-bounce.ts`): al tocar una
  pestaña el ícono se hunde (`:active`, propiedad `scale`) y rebota con un
  RESORTE real (`tab-pop`, 600 ms, curva `linear()` calculada con la física
  de un muelle, amortiguación 0,32) más un saltito (`tab-lift`, `translate`);
  la barra entera se aplasta DESDE la pestaña tocada (`--tap-x` como
  transform-origin) y se estira con otro resorte (`bar-bounce`, 520 ms;
  apagado en bajo consumo / gama baja). Usar `scale`/`translate` (no
  `transform`) para que se sumen; quitar la clase al acabar `tab-pop`. Cada página monta su AppShell: la barra nueva sigue el rebote
  con retraso negativo para que no se corte al navegar.
- iOS: Web Push solo funciona con la PWA instalada, y el
  `Notification.requestPermission()` debe ser lo PRIMERO tras el gesto del
  usuario (cualquier `await` de red antes hace que iOS deniegue en silencio).

## Dominio de la app (rasgos no obvios)

- **Cuenta OPCIONAL**: ninguna página exige sesión (AppShell ya no tiene
  `requireAuth`). Sin sesión se lee todo; el login/registro vive en el Perfil.
  Las queries de datos de usuario van con `enabled: !!user` y cada acción que
  GUARDA algo llama antes a `ensureUser()` / `tryEnsureUser()`
  (`src/lib/guest.ts`), que crea el invitado al vuelo. No redirigir a `/login`
  para guardar: crear el invitado. Comunidad (reaccionar/comentar) sí exige
  cuenta real.
- **Invitados**: se crean "perezosamente" (subrayar, favorito, nota, completar
  un capítulo/devocional, activar avisos) como usuario anónimo REAL en
  `auth.users` (aparece como "Invitado" en `/admin/usuarios`, con filtro
  propio). Si se guardó algo offline sin sesión, `__root` crea el invitado al
  reconectar para sincronizar las colas. Supabase limita los sign-ins anónimos
  por IP (Authentication → Rate limits): revisarlo si muchos usan la app desde
  la misma red. Al registrarse desde una sesión de invitado, la cuenta se
  convierte (`updateUser` / `linkIdentity`) conservando el mismo id y por
  tanto favoritos, racha y logros. Los invitados abandonados (>30 días sin
  sesión ni lectura) los borra a diario el job `pg_cron`
  `manantial-cleanup-anonymous-users` (función
  `public.cleanup_anonymous_users`, programado por migración — nada manual).

- **Recuperar contraseña** (`/reset-password`, dic. 2026): pasos pedir →
  «Revisa tu correo» (reenviar con cuenta atrás) → contraseña nueva → listo;
  un enlace que no sirve muestra POR QUÉ (caducado u otro navegador) en vez de
  volver al formulario en silencio. Una cuenta de Google NO tiene contraseña,
  pero el enlace le llega igual y la contraseña se AÑADE a la misma cuenta.
  El enlace por defecto (`?code=`, PKCE) solo vale en el MISMO navegador que
  lo pidió (en iPhone, pedido desde la app instalada se abre en Safari y
  falla); la plantilla «Reset password» de Supabase (Authentication → Emails,
  manual) debe apuntar a
  `{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery`,
  que la página canjea con `verifyOtp` en cualquier navegador. Errores de
  acceso en español con `authErrorMessage` (`src/lib/auth-errors.ts`): nunca
  mostrar `error.message` de Supabase tal cual.
- **Meta diaria** (nov. 2026, migración `20261110120000`): 1–3 capítulos al
  día (`streaks.daily_goal`, vía `set_daily_goal`; vale desde
  `daily_goal_since`, los días anteriores se miden con 1). NO cambia la racha.
  Capítulos por día: RPC `get_chapter_day_counts` (en `getStreak`);
  `useDailyActivity` da `dailyGoal`, `chaptersToday` y `meetsGoal`. Se ve en
  Inicio (aro «1/2», solo con meta > 1), en la meta semanal de Logros (cuenta
  días que la cumplen) y el lector avisa al cumplirla (`registerDailyActivity`
  devuelve `chaptersToday`/`dailyGoal`).
- **Canciones no disponibles** (migración `20261110130000`): si YouTube da
  error 100 (eliminado) o 101/150 (su dueño no deja reproducirlo fuera), el
  reproductor lo anota en `music_unavailable` (RPC `report_music_unavailable`,
  también sin cuenta), muestra un aviso SIN jerga ni códigos y pasa sola a la
  siguiente tras 3 s («Quedarme aquí» lo cancela). Las anotadas se SALTAN para
  todos y salen atenuadas en la lista. Admin → Música las lista con enlace al
  video; «Volver a probar» borra la fila. Lógica en `src/lib/music-unavailable.ts`.
- **Me gusta, Actividad y perfil público** (nov. 2026, migración
  `20261115120000`): los comentarios llevan corazón (`community_comment_likes`,
  optimista, solo cuentas reales) dentro de `CommentsSection`. Los avisos son
  una lista DENTRO de la app (tabla `notifications`, la llenan disparadores:
  me gusta y respuestas; quitar el me gusta borra su aviso): campanita
  `ActivityBell` (`src/components/community/`) en Inicio y Contenido, solo con
  cuenta real; al abrirla todo queda visto (`mark_notifications_read`) y cada
  fila lleva al comentario (`?c=<id>` en `/devocional/$id` o
  `/comunidad?post=`), que se resalta con CONTORNO (un `ring` no se ve: en
  `.glass-surface` el box-shadow de `bg-card` manda). SIN push a propósito: el
  push se reserva para lo que llama a leer. **Uniones con perfiles SIEMPRE
  con la FK nombrada** (`profiles!community_post_comments_user_id_fkey(...)`,
  `actor:profiles!notifications_actor_id_fkey(...)`). Borrar un comentario:
  «Eliminar» junto a «Responder» en los propios (y en todos para el admin,
  política «Admins moderate comments»), confirmación en la misma línea; sus
  respuestas, me gusta y avisos se van en cascada. Sin permiso RLS no da
  error: se comprueba con las filas devueltas (`.select("id")`). Una tabla que apunte a
  la vez a dos tablas (likes, notifications) crea otro camino entre ellas y
  PostgREST rechaza la unión a secas (PGRST201). Pasó tras #405: los
  comentarios salían como «Sé el primero» sin estar borrados. Tabla nueva con
  dos FK → revisar los `select` que unan esas tablas. `reply_to_id` = a qué respuesta
  se contesta (`parent_id` sigue siendo el hilo). Tocar un nombre abre
  `PublicProfileSheet` (RPC `get_public_profile`, migración `20261116120000`).
  La CONSTANCIA es SIEMPRE pública, sin interruptor (lo decidió el dueño:
  menos decisiones; el `show_streak` del primer día se quitó): racha viva,
  mejor racha, capítulos distintos leídos, etapa del camino y logros (iconos
  en `streak/achievement-icons.ts`, compartidos con Constancia). Qué se lee,
  notas, subrayados y correo NO salen: no añadirlos al RPC sin que su dueño
  los publique a propósito. «Mi perfil» es ESA MISMA hoja: la tarjeta de
  cuenta del Perfil la abre («Ver mi perfil y mis amigos») y dentro están
  «Editar perfil» (→ hoja de nombre/correo/contraseña) e «Invitar amigos»;
  no volver a poner una vista del perfil aparte en los ajustes (confundía).
  La hoja se carga BAJO DEMANDA (`community/LazyProfileSheet.tsx`; importar
  siempre de ahí, no `PublicProfileSheet` directo) y la campanita se pinta
  tras montar (el servidor no conoce la sesión).
  Diseño: franja `.profile-banner` con la foto montada, nombre en display,
  UNA tarjeta con tres cifras, tarjeta del camino y logros en 4 columnas (8 +
  «Ver los N»); no añadir más bloques (se pidió «sin saturar»).
- **Moderación y textos legales** (dic. 2026, App Store 1.2, migración
  `20261209120000_moderation.sql`): «⋯» en cada comentario ajeno
  (`CommentActionsSheet`) y pie del perfil público → Denunciar (motivo,
  `report_content`, tabla `content_reports`) y Bloquear (`block_user`, tabla
  `user_blocks`, oculta en los DOS sentidos y borra amistad y avisos). Lo
  filtra la BASE: la política SELECT de comentarios quita ocultados
  (`hidden_at`), bloqueados y lo que yo denuncié; disparadores descartan
  avisos y amistades entre bloqueados. Antes de comentar hay que aceptar los
  términos (`profiles.terms_accepted_at`; el disparador
  `community_comment_guard` responde `terms_required` y la app abre
  `CommunityTermsSheet` y reenvía lo escrito); el mismo disparador rechaza
  palabras ofensivas (`is_offensive`, palabras COMPLETAS: no meter «zorra»,
  «perra», «putativo»… que salen en la Biblia), cuentas expulsadas
  (`banned_at`, protegida como `role`) y más de 6 comentarios por minuto.
  Admin → Personas → Denuncias (`admin_resolve_report`: ocultar, borrar,
  expulsar, descartar; hay que actuar en < 24 h). Explorar lleva el aviso
  «puede contener errores» y «Reportar respuesta» (`ai_answer`); Gemini va con
  `SAFETY_SETTINGS` explícitos. Páginas públicas `/privacidad` y `/terminos`
  (datos del responsable en `LEGAL`, `src/components/legal/LegalParts.tsx`:
  rellenar los «[COMPLETAR: …]»); enlazadas desde Perfil → Acerca de y bajo
  los botones de acceso (`LegalConsent`). Si cambia qué datos se guardan o con
  quién se comparten: actualizar `/privacidad`, `PrivacyInfo.xcprivacy` y la
  ficha de la App Store.
- **Amigos** (nov. 2026, migración `20261116130000`, `src/lib/friends.ts`):
  amistad ACEPTADA por los dos (no seguidores: se descartó porque exige
  contenido público). Tabla `friendships` (una fila por pareja), escrita SOLO
  por `send_friend_request` (si el otro ya me la pidió, acepta),
  `respond_friend_request` y `remove_friend`; `get_friends` da amigos (con su
  racha), recibidas, enviadas y rechazadas. Un RECHAZO es silencioso: la
  fila queda `declined` y quien la envió la sigue viendo «enviada», sin poder
  insistir. Quien rechazó puede ARREPENTIRSE (un toque sin querer): «Deshacer»
  en el aviso (`declineWithUndo`), «N solicitudes rechazadas» al final de sus
  amigos, o «Aceptarla ahora» en el perfil de esa persona (`friendship:
  "declined"`). Si quien la envió cancela una rechazada pasa a `cancelled`
  (él la ve cancelada) y volver a pedirla solo la reabre de verdad a los 30
  días del rechazo; antes vuelve a `declined` sin avisar. No cambiar esto por
  un «borrar y volver a pedir»: sería insistir sin fin. Solo
  cuentas reales (ni invitados ni hacia invitados), tope de 50 pendientes.
  Avisos `friend_request` (con Aceptar/✕ en la propia fila de Actividad) y
  `friend_accept`, sin post ni comentario. Se llega a un perfil tocando un
  nombre en los comentarios, desde la lista de amigos (se apila dentro de la
  misma hoja, con «atrás») o por el enlace de invitación
  `/perfil?amigo=<id>`. Hoy ser amigos da la lista con rachas; es la base
  para compartir notas SOLO con amigos (pendiente, no público).
  **Felicitar** (migración `20261116150000`): al conseguir un logro o hito
  RARO o superior (los comunes NO, decisión del dueño: llegan muchos al
  empezar), `syncAchievements` llama a `announce_achievements` y cada amigo
  recibe en Actividad `friend_achievement` («María consiguió Mes sereno», en
  el color de su rareza) con «Felicitar» de un toque (`congratulate_friend`:
  solo amigos y por un logro que de verdad tiene; marca `congratulated` en mi
  aviso) → quien lo ganó recibe `congrats`. La base solo anuncia logros
  PROPIOS de hace < 15 min, y el servidor no anuncia si salen más de 3 de
  golpe (historial recuperado). Sin texto libre ni push. El perfil muestra
  «N felicitaciones de amigos». `remove_friend` borra también esos avisos.
  La caja de escribir un comentario va FIJA al pie de la hoja de Contenido
  (`composerSlot`, portal fuera de lo que se desplaza) y al final de la lista
  en el devocional: como `sticky` translúcida se veía encima de los
  comentarios. OJO al probar en una vista previa de Vercel: usa la base de
  producción y las migraciones solo corren al fusionar a `main`, así que lo
  que dependa de una migración nueva falla ahí hasta aplicarla (se puede
  lanzar el workflow a mano sobre la rama). `loadErrorHint` solo culpa a la
  conexión cuando el fallo es de red.
- **Pantalla encendida** (`src/lib/keep-awake.ts`): Wake Lock mientras el
  lector está abierto, si la preferencia (localStorage `manantial.keepAwake`)
  está activa; se re-pide al volver a la app. Interruptor en Perfil → Lectura
  y en el menú del capítulo (`KeepAwakeRow`); sin soporte no se muestra.
- **Racha**: mide lectura real, no aperturas. Solo avanza vía
  `registerDailyActivity` cuando se completa un capítulo en el lector: al
  llegar al final (sentinela) cuenta AL INSTANTE, o al escucharlo entero.
  Pasar de capítulo sin llegar al final NO cuenta, y abrir en una posición
  guardada que ya deja ver el final tampoco (hay que salir y volver a llegar). La función SQL `bump_streak` devuelve
  jsonb con `day_completed`/`grace_consumed` e incluye el "día de gracia".
  `bump_streak` también apunta el día en `reading_days` (fuente del
  calendario), así racha y calendario no pueden divergir. Un día puenteado
  con gracia NO va a `reading_days` (no se leyó): va a `streak_grace_days`
  (kind `grace` / `rest` / `repair`) y se pinta punteado con la paloma.
  - **Racha renovada** (nov. 2026, migración `20261109120000`): al romperse se
    guarda (`broken_streak/broken_on/broken_last`) y, si se leen los 3 días
    siguientes, `bump_streak` la RESTAURA sola (hueco ≤ 7 días, una vez cada
    30). Día de reposo: `rest_weekday` (ISO 1–7, vía `set_rest_weekday`, cuenta
    desde mañana). Los clientes ya NO escriben en `streaks` (sin políticas
    insert/update): todo va por funciones security definer.
  - UI en `src/components/streak/`: `StreakWeek` (semana en CADENA, SIEMPRE de
    lunes a domingo —`weekDays` de `useDailyActivity`—, con los días que faltan
    apagados; antes eran «los últimos 7 días» y las letras cambiaban de orden), palomita
    `StreakCheck`, `GraceDove` (paloma propia; NO volver al emoji 🕊️),
    `CaminoIcon` (las seis etapas de «Tu camino», dibujos propios con colores
    `--cam-*`; tampoco volver a sus emojis — el de `CAMINO_STAGES` queda solo
    para el texto e imagen que se comparten),
    `GlyphIcon` (hitos de racha, retos del mes y logros: sus datos guardan un
    emoji, pero en pantalla se pinta el icono de línea equivalente; emoji
    nuevo en los datos → añadirlo a su mapa. Ningún texto de la interfaz
    lleva ya emojis),
    `GraceReserve` (fichas), `RepairStreakCard`, `StreakRulesSheet` («¿Cómo
    funciona?» + día de reposo), `WeeklyGoal` (5 de 7: `useWeeklyGoal` +
    `WeeklyGoalSummary`, pie del calendario de Constancia). La lógica de qué
    día está en la cadena vive en `useDailyActivity` (no recalcularla).
  - `StreakCelebration`: mensaje según lo que devolvió `bump_streak`; hoja
    compacta los días normales y pantalla completa en hitos/récord/recuperada.
- **Lecturas**: `reading_progress` guarda solo la ÚLTIMA lectura de cada
  capítulo (cuadrícula, "continuar"); cada lectura completada va además a
  `chapter_reads` (una fila por capítulo y día local) vía la función SQL
  `record_chapter_read`. Reto del mes y logros de ritmo cuentan sobre
  `chapter_reads`. No volver a contar lecturas con `reading_progress.read_at`.
- **Logros**: definidos en `src/lib/achievements.ts` (única fuente de verdad,
  ids estables persistidos en `user_achievements`); se desbloquean en servidor
  vía `syncAchievements` y se celebran con toasts en el lector.
- **Notificaciones diarias**: `pg_cron` (Supabase) llama cada hora a
  `/api/push/send` (implementado en `src/lib/push-sender.ts`, montado en
  `src/server.ts`). Requiere en Vercel: `VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_CRON_SECRET`. Ver
  `docs/NOTIFICACIONES.md`. El mismo envío manda por la tarde el **aviso de
  racha** (`streak_reminder_hour`, 20:00 por defecto, null = apagado; Perfil →
  avisos) SOLO si ese día no se ha leído y la racha está en juego, la cubre la
  gracia o hay reto de recuperación (`streakReminderKind`). Textos que rotan
  por día y usuario en `src/lib/streak-reminders.ts`: añadir ahí los nuevos.
- **Pestañas de lectura** (`src/lib/reading-tabs.ts`): se guardan en el
  dispositivo y se copian a la cuenta (tabla `reading_tabs`,
  `src/lib/reading-tabs-sync.ts`; gana el `rev` más nuevo, la primera vez se
  juntan; sin miniaturas). todo lo que te SACA de
  lo que lees (referencias, enlaces de notas, Lectura paralela, Buscar,
  Guardados, versículo del día, temas, devocional…) abre con
  `useOpenPassage` (`src/hooks/useOpenPassage.ts`): activa la pestaña que ya
  tenga ese pasaje o usa una pestaña "de consulta" (que los saltos siguientes
  reutilizan, para no multiplicar pestañas) y ofrece "Volver". Seguir leyendo
  (capítulo siguiente/anterior, selector, "Continuar leyendo") NO es un salto:
  mueve la pestaña actual. Al activar otra pestaña por código, llama antes a
  `readingTabs.markNavigating` (el cambio de versión llega al lector antes que
  la ruta y, si no, movería la pestaña recién activada).
  Entrar DESDE FUERA (notificación, enlace compartido: la página se carga ya en
  `/biblia/…?verse=` o `?hl=`) también es un salto: el lector lo detecta una
  vez por carga con `readingTabs.consumeExternalEntry` (URL de la navegación
  de `performance`) y llama a `prepare`; antes movía la pestaña activa y se
  perdía la lectura.
  Volver a una pestaña: `search.verse = readingTabs.resumeVerse(tab)` (con
  ancla guardada NO se pasa `verse`, ganaría a la posición y deslizaría el
  texto). `?verse=` es de un solo uso: el lector lo quita de la URL tras
  aplicarlo. La posición solo se captura si la pestaña activa es la que se ve
  y nunca con el conmutador abierto (que solo admite deslizar de lado).
  Posiciones y miniaturas van en claves separadas de localStorage
  (`manantial.readingTabs` y UNA CLAVE POR PESTAÑA,
  `manantial.readingTabs.preview.<id>`): no volver a juntarlas. Cada pausa al
  leer captura la miniatura de la activa; con una sola clave (`.previews`,
  hasta nov. 2026, se migra sola al arrancar) eso reescribía las de TODAS y el
  tirón crecía con cada pestaña. `persistPreviews` solo escribe la que cambió
  (`written`) y respeta `PREVIEWS_BUDGET` sumando todas.
  **Posición sin saltos** (nov. 2026, medido en build de producción):
  - El último guardado al salir del lector va en la limpieza de un
    `useLayoutEffect` y exige el texto en la página (`isConnected`): con
    `useEffect` corría ya desmontado y guardaba el versículo 1 (al volver,
    principio del capítulo).
  - Tras restaurar, el ancla se mantiene ~4 s: el `ResizeObserver` corrige en
    su propio aviso (sin rAF: se pintaba un cuadro desplazado) y cualquier
    desplazamiento que no sea del usuario (la restauración de scroll del router
    con «Atrás» o un enlace) vuelve al ancla. Tocar/rueda/tecla la sueltan, y
    cambiar de capítulo suelta la del anterior.
  - `notifyReaderAt` espera también a títulos y mapa de párrafos (se piden a la
    vez que el capítulo) o al error; el conmutador espera hasta 6 s con la
    miniatura a pantalla completa. No volver a retirarlo antes: se veía la
    página vacía y luego el salto a la lectura.
  - En `bun run dev` React monta los efectos dos veces (StrictMode) y suelta el
    ancla al instante: lo de la posición se prueba con `bun run build` +
    `vite preview`.
- **Devocional del día** (Inicio): solo hay UNO "en vivo" (`is_published`);
  al publicar otro, el panel archiva los demás (`is_published = false`, pero
  conservan su fecha pasada y siguen legibles). Inicio muestra el en vivo; si
  no hay, nada (para ocultarlo, se despublica: ya no hay interruptor de
  "mostrar"). Con `devotionals_repeat` (admin → Devocionales, arriba; apagado por
  defecto), los días sin devocional nuevo sale uno ya emitido "de repaso"
  (fecha ≤ hoy, archivados incluidos); no avisa ni crea posts. Cuál sale lo
  decide `pickRepaso` (`src/lib/devotional-repaso.ts`): el que lleva MÁS
  tiempo sin aparecer, recorriendo la historia día a día (determinista, sin
  guardar nada). No volver a `día % cantidad`: al publicar uno nuevo la
  rotación se corría y saltaba o repetía uno reciente.
- **Notas libres y «Mi reflexión»** (dic. 2026, migración `20261208120000`):
  `notes.book/chapter/reference` ya pueden ser null; columnas `title` y
  `devotional_id`. Guardados → Notas tiene «Nueva nota» (nota libre, título
  opcional) y el devocional, al final, «Mi reflexión» (UNA por persona y
  devocional; `reference` = título del devocional). Mismo editor
  (`VerseNotesSheet` con `free={…}`), cargado con `React.lazy`; funciones
  `getFreeNote`/`saveFreeNote` (`bible.functions.ts`). Sin cola offline: con
  fallo de red el editor se queda abierto con lo escrito. Código que lea
  `notes` → no asumir `book`/`chapter` (las libres no tienen).
  La lista (`NotesTab`, `favoritos.tsx`) imita Notas de iOS: buscar +
  «Nueva nota», filtros por tipo (solo si hay más de uno), grupos por fecha
  (Hoy · Ayer · 7 días · 30 días · mes) en tarjetas con separadores con
  sangría; fila = título (sin título, la 1.ª línea) · fecha corta + vista
  previa · tipo. El editor: «‹ Notas» y «Guardar» en pastilla, fecha
  centrada, título grande y contador solo cerca del límite.
- **Lectura del devocional** (dic. 2026, `devocional.$id.tsx`, estilo iOS):
  arriba UNA barra de botones redondos `.icon-raised` (atrás · «Aa» ·
  guardar · compartir); debajo rótulo con fecha, título, «autor · N min» y
  la pastilla «Escuchar». «Aa» = `DevoTextSheet` (tamaño 15–23 px y letra
  Moderna/Libro en `src/lib/devo-text.ts`, localStorage `manantial.devoText`,
  por `useSyncExternalStore` para no desajustar la hidratación; también la usa
  la hoja de publicaciones de Contenido). La cita va SIN caja (filo dorado a
  la izquierda + «Leer en la Biblia ›»), la oración en tarjeta dorada suave.
  «Escuchar» con `useChapterSpeech` (cada bloque `data-speak` o hijo de
  `[data-speak-body]` es un «versículo»; el que suena lleva
  `.devo-speaking`); pantalla encendida. Al final, tres puntitos y UNA lista
  agrupada (Mi reflexión + devocional anterior/siguiente, solo ya emitidos,
  filas a todo el ancho). Quitados a petición del dueño (no volver): la
  barra de progreso dorada de arriba («se ve muy fea»), «Leer el capítulo
  completo» (la cita ya lleva «Leer en la Biblia»), la fila «Guardar
  devocional» del final y las dos tarjetas anterior/siguiente en columnas
  (con solo una quedaba cojo). En xl los comentarios van en una columna fija
  a la derecha (si no hay publicación, el texto se centra). **Contenido abre
  los devocionales en esta página** (`openAny`, por
  `community_posts.devotional_id`), no en la hoja.
- **Sin categorías en el contenido diario** (nov. 2026, migración
  `20261117120000`): el versículo programado y el devocional ya no llevan
  categoría (eran pocas, se elegían deprisa y llenaban «Temas» de versículos
  que no eran del tema). «Temas» (`/temas/$cat`) usa SOLO la lista elegida a
  mano (`DAILY_VERSES`); `theme_verses` ya no se escribe ni se lee. El tema
  destacado del Inicio rota con esa lista (`autoEntry.category`).
- Fechas "de hoy": SIEMPRE con los helpers de `src/lib/day.ts` (nunca
  `toISOString().slice(0,10)`, rompe en husos negativos).
- **IA (Explorar versículo)**: Gemini con lista de modelos de reserva en
  `src/lib/explore.functions.ts` (`DEFAULT_MODELS`): si uno está retirado,
  saturado o sin cuota, prueba el siguiente. Se puede cambiar sin tocar código
  con `GEMINI_MODELS` en Vercel (lista separada por comas). No volver a fijar un
  solo modelo: `gemini-2.5-flash` se retiró en oct. 2026, y `gemini-3.5-flash` se
  cambió por `gemini-3.6-flash` a petición de Google. Si `GEMINI_MODELS` existe en
  Vercel, manda él: revisarlo también.
  «Personajes» (pestaña Contexto): `context.people` dentro del mismo análisis
  guardado (`verse_analyses.context`, sin migración); `peopleV` marca que ya se
  buscaron. Los análisis anteriores no lo tienen: `explorePeople` pide solo los
  personajes al abrir Contexto y los guarda. Solo personas NOMBRADAS en el
  versículo, sin Dios ni Jesús; sus citas se validan con `parseReference` y se
  abren como salto. Al prompt solo va el texto de versiones LOCALES (el de
  API.Bible no se pasa a terceros).
- **Buscar versículos** (`/biblia/buscar`, nov. 2026): reglas en
  `src/lib/verse-search.ts` (servidor y resaltado): FRASE EXACTA primero, sin
  palabras vacías (los, de, que…: «los» traía Romanos 4:17), cada palabra por
  su comienzo («llamado» → «llamados») pero la ENTERA primero («amor» antes
  que «amorreos», que salían arriba), ordenado por relevancia y cercanía (no
  por libro). En versiones de API.Bible se REORDENA lo que devuelve su
  búsqueda y, si nada coincide de verdad, se añade lo de una local (`rvg`,
  `fromVersion`, se abre en la versión que se lee).
  «Buscar por idea» (`searchByIdea`, `explore.functions.ts`, migración
  `20261116160000`): Gemini SOLO devuelve citas; se validan con
  `parseReference` y el texto lo pone la app (de la versión local que se lee
  o de `rvg` si es de API.Bible: no gasta API.Bible ni pasa su texto a
  terceros). Con el botón, o SOLA cuando la búsqueda por palabras no da nada
  (tras 1,2 s con lo escrito quieto, una vez por búsqueda y solo con sesión:
  sin ella crearía un invitado sin guardar nada). Caché compartida por
  consulta (60 días, `idea_search_cache`) y tope de 25 al día por persona
  (`use_idea_search`); lo vencido lo borra a diario el `pg_cron`
  `manantial-cleanup-idea-search` (migración `20261116221000`).
  Usa SU PROPIA lista de modelos (`IDEA_MODELS`, flash-lite primero; Google
  cuenta el cupo por modelo y proyecto, así no gasta el de Explorar):
  `GEMINI_IDEA_MODELS` en Vercel la cambia, y `GEMINI_IDEA_API_KEY` (opcional,
  otro proyecto de Google) le da un cupo aparte; sin ella usa `GEMINI_API_KEY`.
- **FUMS (API.Bible, OBLIGATORIO en apps web)**: todo texto de API.Bible que
  se MUESTRA debe reportarse a FUMS. El servidor pide con `fums-version=3` y
  guarda `meta.fumsToken` como `Chapter.fums` (también en la caché de Supabase)
  y en cada resultado de búsqueda; el cliente llama a `reportFums(token)`
  (`src/lib/fums.ts`: ids anónimos de dispositivo/sesión, una vez por sesión,
  cola sin conexión). Pantalla nueva que muestre texto de API → `reportFums`.
- Rutas API manuales (`/api/manifest`, `/api/icon`, `/api/push/send`,
  `/api/yt-titles`) viven en el fetch handler de `src/server.ts`, no en rutas
  de archivo.

## Rendimiento y fluidez (NO romper — se trabajó a propósito)

Antes de añadir algo, comprueba que no deshace alguna de estas decisiones:

- **Paneles bajo demanda**: en el lector, los paneles que solo aparecen al
  abrirlos (notas/TipTap, compartir, explorar, comparar, referencias, lectura
  en voz alta, lectura paralela) van con `React.lazy` + `<Suspense>` y se
  precargan al seleccionar un versículo (`prefetchVersePanels`). No los
  importes de forma estática en el lector: TipTap solo son ~130 KB gzip.
- **El lector está dividido**: selectores de libros y de capítulos y ajustes
  viven en `src/components/reader/` (la lectura paralela reutiliza esos mismos
  selectores; no crear copias); lectura paralela en `src/components/parallel/`;
  compartir versículo en `src/components/share-verse/`. Piezas nuevas del
  lector → componente propio, no más líneas en `biblia.$book.$chapter.tsx`.
- **Subrayar** vive en `useHighlightActions` (lógica: optimista, cola offline,
  invitado, colores propios) + `src/components/highlight/HighlightPicker.tsx`
  (tipo + paleta). Lo usan la hoja del lector y la de la lectura paralela
  (`ParallelVerseSheet`, solo en Columnas); no duplicar esa lógica.
- **Explorar versículo** tiene DOS posiciones (iOS «detents»): mediana (64 %,
  abre así) y grande (90 %). La hoja mide siempre la grande y la mediana es
  la misma hoja bajada con transform; un espaciador final (`hidden`) evita que
  el final del texto quede fuera de pantalla. Arrastre con impulso; tocar el
  asa alterna; bajar desde la mediana cierra.
- **Subrayado «Brocha»**: su geometría va en em desde la línea base
  (`useFontMetrics` mide la fuente real del lector y se recoloca al cargar
  fuentes). Sin eso la brocha dependía de la caja que declara cada fuente y con
  Stanberry salía fina, cruzando las letras como un tachado.
- **Subrayados en poesía**: cada línea poética se coloca con un hueco de
  margen NEGATIVO (`Spacer`, `VerseText.tsx`) y el fondo del subrayado no lo
  sigue: la brocha/línea empezaba a mitad de palabra. El hueco pinta ese tramo
  con la sombra de su caja usando `--hl-ext-*` (lo publica
  `customHighlightStyle`); es UNA sola caja + U+2060 para no crear puntos de
  corte. En la lectura paralela el «Bloque» va en el versículo entero (con su
  número dentro). Bloque = barra del color + velo en degradado; brocha en
  oscuro al 40 % (`BRUSH_ALPHA_DARK`).
- **Color de los subrayados**: se pre-mezclan con el fondo REAL de la página
  (`measurePageBg` → `parseCssRgb`). Los navegadores devuelven los colores de
  los temas en `oklch(…)`: `parseCssRgb` los convierte con un lienzo de 1 px.
  Antes solo leía `rgb(…)`, la medida fallaba siempre y en oscuro los
  subrayados salían grisáceos (mezclados con el fondo de respaldo).
- **Subrayado «Fondo»** (`customHighlightStyle`): SOLO propiedades largas de
  margen (nunca `margin`): el lector pone `marginLeft` al seleccionar y, al
  quitarlo, React no reaplicaba la abreviada (la caja quedaba descuadrada). En
  el lector la barra sale al margen (`hang`) y el texto no se mueve.
- **Lectura paralela**: Columnas e Intercalado son lecturas INDEPENDIENTES;
  cada columna y el Intercalado recuerdan su versículo (ancla por versículo,
  `src/lib/scroll-anchor.ts`). Con "Recordar dónde iba cada columna" (apagado
  por defecto) todo eso se guarda en el dispositivo.
- **Comparar versiones** (`VerseCompareSheet`, nov. 2026): compara TODOS los
  versículos elegidos (con su número si son varios). La hoja solo muestra los
  textos; elegir y ordenar versiones va en la vista «Versiones» DENTRO de la
  misma hoja (botón de ajustes junto a la ✕, «‹ Atrás»): interruptores y asa
  para ordenar, estilo Ajustes de iOS. No volver a poner chips ni asas encima
  de los textos (con 8 versiones en español saturaban la hoja). Solo salen
  las versiones del idioma que se lee; lo elegido se guarda POR IDIOMA
  (`manantial.compareVersions.<lang>`).
- **Copiar** (lector y paralela) = solo el pasaje, SIN enlace y con la cita
  abajo; "Compartir texto" añade "Léelo en Manantial" + enlace. Formato único
  en `buildShareText` (`src/lib/share-verse.ts`).
- **Barra inferior `.glassnav`** (nov. 2026): VIDRIO CLARO SIN DESENFOQUE.
  Al rebotar la página iOS le quitaba el `backdrop-filter` y quedaba un cristal
  nítido, con lo de detrás visible sin emborronar; al dueño le gustó más que
  el normal y lo pidió SIEMPRE. Ahora es solo un velo (`--nav-fill`: blanco al
  44 % en claro, ahumado al 52 % en oscuro, con un brillo en diagonal) + filo
  de luz + sombra, sin `backdrop-filter`: se ve igual quieta, al desplazar, al
  rebotar y en las transiciones, y no cuesta nada de pintar. NO volver a
  ponerle `backdrop-filter` (vuelve el cambio de aspecto al rebotar) ni
  desactivar el rebote (`overscroll-behavior: none`: se probó y la app se
  sentía rara). La legibilidad la ponen los glifos: tinta inactiva OPACA
  (`--nav-ink`), íconos con contorno nítido (dos drop-shadow de 0,6 px) y
  etiquetas con un filo de luz fino (1 + 4 px). NO poner contorno de trazo a
  las letras (`-webkit-text-stroke`) ni halos amplios (manchas lechosas).
  EN EL LECTOR (`html[data-reader]`) el velo es más denso (78–80 %): detrás pasa el texto que se lee, grande y con contraste.
  Lo de detrás se APAGA antes de llegar a la barra (`.nav-fade`, un degradado
  del color de la página dentro del bloque sticky, como el borde inferior de
  iOS): es lo que hace legibles las etiquetas; el velo es del 70–72 %.
  Se probó una CÁPSULA deslizante tras la pestaña activa y se quitó (se movía
  con cada gesto): la pestaña activa se marca con icono relleno y negrita.
  La pastilla del lector (`.reader-glass`) usa el MISMO material: las
  variables se declaran una vez para `.glassnav, .reader-glass` (y en
  `.dark :is(…)`); no volver a darle un material propio. Solo su velo es más
  denso (90 % frente al 78–80 % de la barra en el lector): bajo la barra lo de
  detrás ya llega apagado por `.nav-fade` y bajo la pastilla no; con el mismo
  velo la pastilla se veía más transparente.
  La pastilla es sticky SIN transición en `bottom`: en Safari con barra de
  direcciones `env(safe-area-inset-bottom)` cambia al encogerse y, con
  transición, la pastilla iba detrás de la barra (en la PWA no se notaba). El
  alto de la mini de música va en su transform.
- **Vidrio durante las View Transitions** (abrir el devocional, volver a la
  Biblia): las «fotos» de la transición NO aplican `backdrop-filter`. La barra
  y la pastilla del lector ya no lo usan, así que salen igual; el mini
  reproductor sí, y `html.vt-running` (`src/lib/view-transition-flag.ts`) le
  da un fondo casi opaco mientras dura. Pieza nueva con `backdrop-filter` que
  siga en pantalla al navegar → añadirla a esa regla.
- **Capas a pantalla completa abiertas desde una página** (celebraciones):
  SIEMPRE con `BodyPortal` (`src/components/ui/body-portal.tsx`). Dentro de
  `.glass-surface` su `bg-card` se volvía tinte translúcido SIN blur y se leía
  la página a través (pasó en el devocional). La hoja de la celebración usa
  `.celebration-glass` (vidrio iOS: --card al 74–84 % + blur 24 px; solo se
  recalcula mientras entra). Fondo ambiental del vidrio: UNA capa fija
  (`.glass-ambient-layer` en `__root`), no por página: re-rasterizarla en cada
  navegación era el «lag» de las transiciones con vidrio.
- **Bajo consumo / gama baja** (`src/lib/motion-budget.ts`, nov. 2026):
  `html.low-fps` se MIDE (mediana de rAF ≥ 25 ms dos veces seguidas: el
  «Ahorro de energía» de iOS limita la página a ~30 fps) y `html.low-end` es
  Android con ≤ 4 GB (antes 3: los Samsung de gama media iban a tirones con
  todos los efectos) o ≤ 4 núcleos. Con cualquiera de las dos: el devocional
  abre sin la tarjeta que crece (anima ancho/alto, no acelerado) y la página
  sube y se funde; desenfoques más cortos; sin adornos infinitos (llama,
  latido de hoy, confeti). Animación nueva → solo transform/opacity; si es
  decorativa e infinita, que se apague bajo `html:is(.low-fps, .low-end)`.
  Nunca animar box-shadow/tamaños en bucle (repinta cada cuadro).
- **Arranque en gama baja** (medido nov. 2026, Moto G4 emulado ×6 CPU): el
  reproductor de música (`GlobalMusicPlayer`) NO va en el arranque: lo monta
  `MusicPlayerProvider` (`src/components/music-player-context.tsx`, de donde
  se importan `useMusicPlayer`/`MusicItem`) cuando el hilo queda libre o al
  dar a reproducir. `syncThemeColorMeta` se agrupa en UN cuadro (leer el
  color forzaba recalcular estilos en plena hidratación), `showNav`/`resync`
  miden el scroll en el cuadro siguiente y `todayLabel` formatea a mano (el
  primer `toLocaleDateString` carga los datos del idioma). No volver a meter
  lecturas de layout/estilo ni trabajo pesado en el montaje de `__root`.
  En `html.low-end` el vidrio va LISO (sin backdrop-filter, casi opaco).
- **Vidrio sin tirones** (medido, sept. 2026): `backdrop-filter` es de lo más
  caro de pintar y se recalcula en CADA cuadro si lo de detrás o lo de dentro
  se mueve. Regla: blur REAL solo en piezas SUELTAS que flotan sobre contenido
  que se mueve y son translúcidas de verdad — barra inferior (`.glassnav`),
  pastilla de capítulos (`.reader-glass`), hoja de
  acciones del versículo (`.verse-sheet` sin `sheet-solid`), mini reproductor.
  - En modo vidrio ese tinte es DENSO (blanco al 74→62 %, en oscuro 70→78 %):
    más transparente, cada tarjeta tomaba el color del ambiente de detrás y
    el Inicio parecía de piezas distintas. Tarjetas del Inicio: todas
    `rounded-3xl` y sin tintes propios encima (la racha llevaba uno azul);
    solo la del versículo tiene material propio (`.verse-glass`), con el
    cuerpo de la MISMA familia (64→48 % en claro, 72→80 % en oscuro): lo suyo
    son los brillos de color, el filo degradado y el halo. Más transparente se
    veía como un hueco entre tarjetas claras; y en oscuro, filo y brillos
    fuertes dejaban la esquina de arriba blanca.
  - Orden del Inicio: saludo + frase del día (cita en Lora itálica con filo
    dorado, tinta al 80 %; no volver al gris pequeño) → versículo del día →
    «Tu lectura de hoy» → devocional → constancia.
  - `bg-card` dentro de `.glass-surface`/`.home-surface` es tinte de vidrio
    (translúcido + filo de luz + sombra) SIN blur: detrás solo hay fondo liso
    o la aurora, el blur no se veía y costaba ~10× (Perfil: 21 capas, ~12 ms
    por cuadro → ~1 ms). En listas largas, `bg-card glass-flat` (más opaca).
  - Hojas casi opacas (`.sheet-solid`, menú del capítulo, lector en voz alta)
    son OPACAS y sin blur: al 93–97 % el blur no se veía y, con listas que se
    desplazan dentro, costaba ~16 ms/cuadro frente a ~4 ms.
  - No apiles un fondo de pantalla completa con blur debajo de una hoja que
    ya desenfoca.
  - Cabecera del lector (`src/components/reader/ReaderHeader.tsx`): franja
    `.reader-head` OPACA a TODO el ancho (barra de estado + botones, con ella
    tiñe iOS la franja de la hora) + degradado corto, SIN blur. Piezas
    `.head-chip` de 36 px de alto: racha (cápsula ajustada a su número, en
    línea), pastilla libro|versión de siempre y menú (círculo; sin conexión =
    insignia). Racha y menú van en columnas laterales del mismo ancho
    (`--side`, crece con las cifras de la racha) para centrar la pastilla, pero
    los botones NO se estiran a ese ancho (se veían como bloques). La racha sale siempre (sin sesión, apagada). NO volver a una
    «isla» flotante (nov. 2026): el número grande del capítulo asomaba por los
    lados y la franja de la hora salía gris. Se esconde con la barra de
    pestañas al leer (solo transform). El progreso del capítulo vive en el
    botón «3 / 21» del riel (`ChapterProgressBar`), no arriba.
  - **Música en el lector**: NO hay barra mini apilada sobre el riel. El
    lector se acopla (`useMusicDock`, `src/lib/music-dock.ts`) y la mini se
    retira; el reproductor publica lo que suena (`publishNowPlaying`) y sus
    acciones. En el riel (`src/components/reader/RailMusic.tsx`): la portada
    con aro de progreso ocupa el hueco del audio (tocar = pausa/sigue;
    mantener = abre el reproductor) y «Escuchar capítulo» pasa al menú
    del capítulo. La pastilla MIDE SIEMPRE LO MISMO y no mezcla música y
    capítulo: mientras SUENA, el hueco central (`RailCenter`, encima de
    ‹ 3 / 21 ›, flechas incluidas) muestra solo la canción (título + pista); el
    riel NO se tiñe con la portada (se quitó en nov. 2026: ensuciaba el vidrio;
    el aro de la portada lleva el COLOR DE LA CANCIÓN: se pinta con la propia
    miniatura muy desenfocada en un `<pattern>` SVG, porque las miniaturas de
    YouTube no dan CORS para leer sus píxeles en un canvas); en pausa o sin música vuelve
    ‹ 3 / 21 ›. Tocar el título abre el reproductor; deslizarlo cambia de
    canción. No volver a poner el título junto al capítulo ni a ensanchar el
    riel con música (nov. 2026, se pidió así). Dentro del riel nada se
    anima de forma continua (lleva blur): el aro (`[data-mp-ring]`) lo pinta el
    reproductor cada 500 ms, sin transición. Fuera del lector, la mini es la
    cápsula OSCURA de siempre (`bg-neutral-900/60` + blur, portada cuadrada) y,
    en el móvil, se pinta DENTRO del bloque sticky de la barra de pestañas
    (portal a `setMiniSlot`, `src/lib/mini-slot.ts`): como `fixed` en Safari
    se movía distinto a la barra (sticky) al encoger/crecer su barra de
    direcciones. No volver a sacarla a `fixed` en el móvil.
  - **Modo vidrio** (`data-glass` en `<html>`): aurora siempre, o cualquier
    tema cuyo fondo de la tarjeta del versículo sea «Vidrio» (admin →
    Apariencia). Trae fondo ambiental fijo (nunca en el lector), tarjeta
    `.verse-glass` y tintes de cristal, teñidos por tema con `--g-h`/`--g-c`
    en `styles.css`. Lo ponen el script previo al pintado de `__root` y
    `GlassModeSync`; para saber si aplica, `isGlassMode`/`isGlassCard`
    (`verse-card-config.ts`), nunca `theme === "aurora"`. La tarjeta de vidrio
    va SIN `backdrop-filter` (se movía sobre el fondo fijo: ~5 ms/cuadro) y
    los botoncitos de dentro de la tarjeta, también sin blur. Aurora usa la
    misma receta pastel que los demás (con sus matices `--g-h2`/`--g-h3`).
  - Barra inferior (`.glassnav`) en claro: halo CLARO bajo íconos y etiquetas
    (`--nav-glyph-halo`). Una sombra oscura bajo un glifo oscuro lo emborrona;
    solo en oscuro la sombra oscura recorta bien.
  Cambios de estado SUAVES: el relieve (`.raised`, `.chip`, `.seg-btn`) pinta
  su fondo con `background-color` + un brillo FIJO en `background-image`
  (`--tile-sheen`/`--chip-sheen`); un degradado en `background` no se
  interpola y saltaba de golpe. Los segmentados llevan `<SegIndicator>`
  (`.seg-ind`, lámina que se desliza solo con transform). En OSCURO el carril
  del segmentado va bien hundido y con borde (se notaba poco) y la lámina es
  un cristal claro nítido (blanco al 11 % + filo de luz), no la tarjeta
  aclarada de antes, que se veía lechosa (nov. 2026).
  Botones de ACCIÓN principal (Aceptar, Enviar, Entrar, Ver pasaje,
  Reintentar, Felicitar, reproducir…): `.btn-tint` (tinte del color en `--c`
  + filo de luz), NUNCA sólidos `bg-primary text-primary-foreground` (nov.
  2026, el dueño no los quiere; solo quedan sólidos los puntos, barras y
  contadores, que no son botones). El panel de admin aún usa `ui/button`.
  Estado activo = relieve o filo, NUNCA un bloque sólido `bg-primary` ni el
  antiguo «vidrio lechoso» (`.glass-pill`, retirado en nov. 2026): pestañas →
  `<Segmented>` (`src/components/ui/segmented.tsx`); chips que se encienden →
  `.chip` + `aria-pressed`/`is-on` (color `--c`, primario por defecto); opción
  elegida y botones secundarios → `.raised` + `data-state="current"`; avisos
  que no se pulsan → `.callout`. Las hojas usan `.verse-sheet` +
  `.glass-surface` (+ `.sheet-solid` si van sobre el texto del lector con
  listas).
- **Perfil** (`src/routes/perfil.tsx`, nov. 2026): filas agrupadas estilo
  Ajustes de iOS (`Group`/`Row`/`SwitchRow`), en este orden: cuenta (tarjeta
  con foto → hoja «Tu cuenta» con nombre/correo/contraseña; invitado →
  «Guarda tu progreso» con Google de un toque, que VINCULA conservando el id
  y sirve para ENTRAR o CREAR (si ese Google ya tiene cuenta, entra y se
  lleva lo del invitado), más un enlace «Usar correo y contraseña». El correo
  es UNA pantalla (`/login`, segmentado «Entrar · Crear cuenta»; `/signup`
  redirige a `?modo=crear`): no volver a separarlas ni a poner un segundo
  botón grande en la tarjeta (parecían caminos distintos);
  SIN resumen de cifras, se descartó) · Mi racha (día de reposo y meta diaria,
  piezas en `src/components/streak/StreakSettings.tsx`, compartidas con
  «¿Cómo funciona?») · Apariencia (modo como segmentado DENTRO de su fila,
  temas en una fila desplegable) · Lectura («Versión bíblica» → hoja con los
  idiomas, «Sin conexión» → hoja de descargas, palabras de Jesús en rojo y
  pantalla encendida; el dueño la prefiere así, sin «Texto del lector») ·
  Avisos (UNA fila → hoja con recordatorio, aviso de racha y vibración) ·
  Manantial (instalar —`InstallAppEntry row`, solo si no está instalada—,
  invitar, enviar una sugerencia → tabla `app_feedback`, admin →
  Sugerencias, y «Acerca de» con créditos de las traducciones y privacidad;
  «Aplicación» ya no va sola) · sesión. Iconos
  de fila = cuadrito de COLOR propio (`TONE`, como iOS), no todos en primario.
  El invitado ve UNA tarjeta (quién es + «Guarda tu progreso» + Mi constancia).
  «Eliminar cuenta» BORRA de verdad (`deleteMyAccount`,
  `src/lib/account-delete.functions.ts`, solo a uno mismo) y pide escribir
  ELIMINAR.
  No volver a dejar campos o listas largas siempre abiertos: van en hojas.
  Las hojas del Perfil (`SettingsSheet`) van en `BodyPortal`: las secciones
  entran con transform (`animate-float-up`) y una hoja `fixed` dentro quedaba
  anclada a la sección, flotando a media pantalla. Igual para cualquier hoja
  abierta desde una sección animada.
  Lo que dependa de localStorage sin cookie (tamaño de letra, fuentes propias)
  se pinta tras montar, y el icono de una fila no cambia con el modo (desajuste
  de hidratación en la 1.ª visita, sin cookie).
- **Panel de administración** (`src/routes/admin.tsx`, nov. 2026): CINCO
  pestañas fijas (`navGroups`), no una barra que se desliza: Inicio (Resumen ·
  Sugerencias · Música), Diario (Calendario · Devocionales · Listas), Contenido
  (Publicaciones · Planes), Personas (Usuarios · Estadísticas) y Ajustes
  (General · Apariencia · Versiones). Las secciones de cada grupo se cambian
  con el segmentado de arriba; las rutas `/admin/...` no cambiaron. Sección
  nueva → añadirla a un grupo, NO una sexta pestaña. El Resumen
  (`admin/index.tsx`) muestra lo que sale hoy y lo que pide atención
  (`useAdminAlerts`, `src/components/admin/alerts.ts`; las sugerencias
  «leídas» se apuntan en localStorage). Piezas comunes en
  `src/components/admin/` (`Section`, `Field`, `SaveBar` siempre a la vista,
  `saveConfigKeys`): cada página guarda SOLO sus claves de `app_config`
  (guardar la tabla entera pisaba lo cambiado en otra sección). Se quitaron
  por no hacer nada: modo mantenimiento, imagen Open Graph (la app usa una
  fija, `public/og-manantial.jpg`, `OG_IMAGE` en `__root`) y el diagnóstico de
  notas de API.Bible. Los diálogos del panel (`ui/dialog.tsx`, solo los usa el
  admin) son hoja inferior en el teléfono y diálogo centrado en pantalla ancha.
  **Diario** (nov. 2026): «Calendario» (`admin/calendario.tsx`) es la
  pantalla de trabajo: cada día con sus tres piezas (versículo, frase,
  devocional), lo que falta en ámbar, y UNA hoja por día para completarlo
  (cita escrita a mano con vista previa y aviso de repetido, frase, elegir un
  borrador o escribir uno). Citas → texto con `useVerseLookup`
  (`src/lib/verse-lookup.ts`, SOLO versiones locales). «Devocionales» es UNA
  lista (Hoy en Inicio · Próximos · Borradores · Anteriores); datos y estados
  en `src/components/admin/devotionals.tsx`. La cita del devocional es
  OPCIONAL (la app oculta lo que depende de ella) y el editor guarda un
  borrador local del nuevo. «Listas» (`/admin/versiculos`) solo muestra lo
  programado y la rotación; programar se hace en el Calendario. Botones del
  panel: `ui/button` ya es tintado/relieve y `ui/badge` tiene estados por
  forma (`live`, `scheduled`, `draft`, `muted`): no volver a sólidos.
  **Publicaciones** (Contenido): filas compactas (título + UNA línea:
  estado si no es visible —«Sale el jue 20» u «Oculta»—, carpeta y cifras
  solo si hay); buscar + UN desplegable de carpeta en vez de un chip por
  carpeta; tocar la fila edita y «Eliminar» vive dentro de la edición. Las
  propias llevan un INTERRUPTOR (encendido = visible); las que salen de un
  devocional o plan llevan el ícono de enlace y ningún control (las publica
  su devocional en su fecha: `sync_devotional_to_community`). NO volver a un
  ojo que muestra la ACCIÓN en vez del estado (se leía al revés). En
  Devocionales, igual: acción con nombre solo donde sirve («Quitar de Inicio»
  en el de hoy —pasa a Anteriores CON su fecha y sigue en Contenido—,
  «Volver a Inicio» para deshacerlo el mismo día, «Publicar hoy» en
  borradores, que le pone la fecha de hoy) y «Eliminar devocional…» en el
  editor. En el editor, con fecha manda la fecha («Publicar hoy en Inicio»
  solo sale sin fecha) y «Quitar fecha» lo devuelve a borrador.
  **Ocultar de Contenido** (migración `20261117140000`,
  `devotionals.hidden_in_community`): casilla del editor; el trigger
  `sync_devotional_to_community` y el job `publish_due_devotional_posts`
  la respetan (antes el job re-publicaba cada hora lo que se ocultaba a mano).
  No toca el Inicio ni la lectura por enlace. La app solo envía la columna si
  la fila ya la trae (bases sin la migración no fallan al guardar). **Usuarios**: acciones tras
  «⋯» de UNA cuenta a la vez; dar/quitar administrador pide confirmar, una
  cuenta de administrador NO se elimina (primero se le quita el permiso; lo
  exige también `deleteAdminUser`), nadie se quita el permiso a sí mismo ni
  se deja la app sin administradores (`setAdminRole`), y eliminar una cuenta
  registrada pide escribir ELIMINAR.
  **El permiso de administrador lo protege la BASE** (migración
  `20261117200000`, disparador `guard_profile_role`): `profiles_update_own`
  deja a cada usuario editar su fila y `role` vive en ella; hasta nov. 2026
  cualquiera podía ponerse `role = 'admin'` desde la consola del navegador.
  Ahora solo un admin o el servidor (sin `auth.uid()`: clave de servicio,
  SQL Editor) cambian `role`. Columna nueva sensible en `profiles` → añadirla
  a ese disparador.
- **PC / escritorio** (dic. 2026): `AppShell` tiene tres anchos de
  navegación: teléfono = barra inferior; tableta (md) = riel de íconos de 64 px;
  PC (lg+) = barra lateral de 240 px con logo, pestañas con nombre y «Seguir
  leyendo». Piezas FIJAS alineadas con ella: `md:left-16 lg:left-60`.
  `<AppShell wide>` deja a la página usar hasta 1080 px en lg (Inicio, Biblia,
  Guardados, Contenido, Constancia); el lector, el Perfil y las páginas de
  lectura se quedan en ~680 px a propósito. Dos columnas en PC con el truco
  `contents lg:block` (en el teléfono los envoltorios no existen: mismo orden).
  Hojas (`BottomSheet`) con mouse y pantalla ancha (`DESK_SHEET_MQ`,
  `sheet-physics.ts`) = ventana centrada (`.sheet-desk` en styles.css), sin
  asa, Esc cierra la de más arriba. Arrastre con mouse en filas (Contenido):
  empieza tras moverse > 4 px; capturar el puntero al pulsar se comía los clics.
  Simetría en PC: Inicio y Constancia van en FILAS EMPAREJADAS (versículo |
  constancia, racha | camino, calendario | reto + recorrido), cada pareja con
  el mismo alto por `lg:col-start/row-start` sobre envoltorios `contents`;
  abajo, el último bloque de cada columna crece (`flex-1`). Dos columnas
  sueltas no medían igual («se nota un pelín»). Temas en 5 columnas (15 =
  3 filas). Las listas de logros van a dos columnas; la fila de Contenido son CINCO tarjetas que llenan el
  ancho exacto (`calc((100%-56px)/5)`, flechas con `cqw`). En md+ el panel de
  acciones del versículo flota centrado (`.verse-float`, máx. 560 px),
  Explorar se centra en la columna de lectura y el editor de notas usa una
  columna de ~720 px (`.note-col`). Con mouse: cursor de mano en lo pulsable
  y barras de desplazamiento finas (bloque `hover:hover` al final de
  `styles.css`).
  **Panel de estudio acoplado** (dic. 2026, `src/lib/study-dock.ts`): en PC
  ancho con mouse (≥ 1280 px, `STUDY_DOCK_MQ`) Explorar, Comparar y
  Referencias NO tapan el texto: se acoplan a la derecha (`--dock-w`, 400 /
  440 px), sin velo, y la lectura se corre (`html[data-study-dock]` →
  `.app-main` y las piezas fijas `.dock-shift`). La forma va en CSS sobre
  `[data-docked]`/`[data-dock-panel]` (con `!important` donde la hoja pone
  estilos en línea); `<BottomSheet dock>` lo hace solo. Acoplado: la página
  no se bloquea (`modalSheetOpen` los excluye), se puede elegir otro
  versículo (Comparar lo sigue, `compareVerses`), un panel a la vez, al
  cambiar de capítulo se cierran (hablan de otro versículo) y Esc cierra el
  de arriba (`useEscToClose`) o quita la selección. La NOTA no se acopla a
  propósito: cambiar de versículo con la nota abierta podría perder lo
  escrito. Rótulos al pasar el mouse: `installHoverTitles`
  (`src/lib/hover-titles.ts`) copia `aria-label` a `title` en botones sin
  texto; `.press` se levanta 1 px con hover.
- **Selector de libros** (pestaña Biblia + hoja «Elegir libro»): UNA sola
  ficha, encabezado, chips, pestañas AT/NT y buscador en
  `src/components/books/BookPickerParts.tsx` (+ `bookTileProps` en
  `src/lib/book-tile.ts`). Material «relieve» en `styles.css` (`.book-tile`,
  `.book-seal`, `.seg-track`/`.seg-btn`, `.sec-chip`, `.field-sunken`,
  `.icon-raised`): sólido con filo de luz y sombra, SIN `backdrop-filter`. No
  volver a copiar fichas en cada pantalla.
- **Hojas con contenido largo**: asa y cabecera FIJAS (`shrink-0`) y UN
  contenedor interior `flex-1 min-h-0 overflow-y-auto overscroll-contain`;
  nunca `overflow-y-auto` en el panel entero con cabecera `sticky` (en Safari
  se veía y se movía raro: detalle de Contenido, nov. 2026). Topes de alto en
  `dvh`, no `vh`.
- **Hojas inferiores**: TODAS con `BottomSheet` / `Sheet`
  (`src/components/ui/bottom-sheet.tsx`): velo único `.sheet-scrim` (sin blur),
  entrada `.animate-sheet-up`, asa fina iOS `<SheetGrabber>` (36 × 3 px, se
  arrastra para cerrar), cerrar `<SheetClose>` (círculo en relieve) y salida
  animada con `useSheetExit` (`keepScrim` al pasar de una hoja a otra, p. ej.
  libros → capítulos). Hoja nueva → úsalas; no desmontes de golpe ni copies
  velos, asas o botones de cerrar propios.
  Cerrar arrastrando (nov. 2026, «costaba mucho»): `BottomSheet` deja
  arrastrar desde CUALQUIER parte del panel (`attachPanelDrag`, oyentes
  nativos para poder `preventDefault`) si lo tocado no está desplazado y el
  gesto es vertical hacia abajo; cierra con > 80 px o con un tirón
  (> 0,35 px/ms en los últimos 100 ms, > 24 px). Zonas que necesitan el gesto:
  `data-no-sheet-drag` (deslizadores, campos y `[role=slider]` ya van
  excluidos).
  **Una sola física para todas** (`src/lib/sheet-physics.ts`: umbrales, tirón,
  `blocksSheetDrag`, `attachVerticalDrag`). Tres tipos de hoja: normal
  (`BottomSheet`/`Sheet`, también el menú del capítulo y Referencias), de dos
  alturas (Explorar: media ↔ grande; reproductor de música) y panel sin velo
  (acciones del versículo y Escuchar capítulo, que minimiza al bajar). Ya NO
  se usa vaul (`Drawer`) en la app: no volver a meterlo.
  **Nada «atraviesa» una hoja**: un gesto que no es de la hoja y no puede
  desplazar nada dentro se frena (`canScrollInside`; `blockScrollThrough` en
  velos, `scrollGuardRef` en capas propias). Sin eso iOS desplazaba la página
  de detrás. Se decide en el PRIMER `touchmove` (después ya no se cancela).
  **Reproductor de música** (nov. 2026): hoja normal de 90dvh (la de
  pantalla completa no gustó) con asa, ⌄ y ✕ (SIN rótulo arriba: el nombre de
  la lista va en la cabecera de la lista; «Reproduciendo la lista» + nombre
  llenaban la cabecera).
  Dos vistas: reproductor (asoma la lista) y lista (sube encima del video,
  que se funde; arriba, fila compacta con la PORTADA en imagen). Todo lo
  mueve una posición (`place(v)` → `morph(p)`) con `glide()` (Web
  Animations desde el valor que se ve; NO transiciones de CSS: al soltar
  tras arrastrar Safari ponía la posición final de golpe). En la vista del
  reproductor todo arrastre es de la hoja (`ownsGesture`): arriba = lista,
  abajo = minimizar. Es la ÚNICA hoja siempre montada (el iframe de YouTube
  no puede recargarse), así que nada dentro puede costar al moverse — se
  medía a tirones por esto, NO volver a meterlo:
  - nada de `filter` (el ambiente es la miniatura de 120 px AMPLIADA ×4 y
    tenue: estirada solo a la hoja se leían las letras del video detrás de
    los controles) ni sombras grandes;
  - el escenario del video NUNCA se escala ni cambia de tamaño (Safari
    redibujaba el iframe en cada cuadro): solo opacidad;
  - el progreso (`[data-mp-prog]`) va con `scaleX`, no `width` (repintaba la
    hoja cada 500 ms);
  - nada de `:root:has(...)` que dependa de la hoja (con ella abierta, cada
    cambio recalculaba toda la página);
  - la posición escondida va en PÍXELES (`closedY`), nunca `calc(100% + …)`;
  - los hijos con texto van con `relative` (si no, el ambiente absoluto se
    pinta encima y se ven apagados); al minimizar en el lector se queda en
    z 110 (bajo z 49 la tapaba la página).
  Medido con CPU ×4: arrastrar y cerrar sin cuadros largos, como una hoja
  común.
  «Escuchar capítulo» conserva SU diseño (cabecera con ⌄ redondo · estado y
  capítulo · ✕, sin tarjeta): se probó copiar la estructura de la música y no
  gustó. En el menú, la voz
  arranca EN el toque y el menú se cierra después (iOS exige el gesto).
- **Escala visual** (`@theme` en `styles.css`): texto `text-micro` 9 ·
  `text-2xs` 10 · `text-caption` 11 · `text-label` 12 · `text-footnote` 13 ·
  `text-body-sm` 14 · `text-callout` 15 · `text-body` 16 · `text-headline` 17;
  rótulos `tracking-label` / `tracking-eyebrow` / `tracking-eyebrow-wide`;
  esquinas `rounded-lg` 10 · `xl` 14 · `2xl` 18 · `3xl` 22 · `4xl` 26. No
  volver a escribir `text-[Npx]`, `tracking-[0.Nem]` ni `rounded-[Npx]` (salvo
  títulos de 18 px o más). Nombres nuevos de la escala → añadirlos también a
  `extendTailwindMerge` en `src/lib/utils.ts` o `cn()` los borra.
- **Colores con significado** (`:root`/`.dark` + `@theme inline`):
  `streak` (racha, naranja), `warning` (aviso/pendiente, ámbar legible),
  `gold` (devocional, logros, estrellas) y `success` (completado, verde); se
  usan como `text-streak`, `bg-gold/12`, `ring-success/40`… y ya cambian solos
  en oscuro: no volver a escribir `orange-*`/`amber-*`/`emerald-*` con su
  `dark:` al lado. Las paletas de CATEGORÍAS (secciones de libros, tipos de
  Comunidad, colores de versión, logros) sí son datos y siguen con su color.
- **Plantilla de página** (`src/components/PageParts.tsx`): las secciones
  (Biblia, Guardados, Contenido, Constancia, Perfil) usan `<PageHeader>`
  (rótulo + título + subtítulo, mismos márgenes) y `<EmptyState>` para «aún no
  hay nada» y «no se pudo cargar» (un fallo de carga NO se muestra como vacío).
  La sección de racha y logros se llama **«Constancia»** en todas partes
  (página, Inicio, fila «Mi constancia» del Perfil); la ruta sigue en `/logros`.
- **Títulos de página**: `.page-eyebrow` + `.page-title` (secciones, 2.5rem) o
  `.page-title-sm` (Inicio, devocional, acceso, 1.9rem) + `.page-subtitle`.
  No volver a escribir `font-display italic text-[…]` en una página nueva.
- **Preferencias en cookie para el SSR** (`src/lib/prefs-cookie.ts`, cookie
  `mn_prefs`): tema, modo, versión, idioma y fuente del lector se copian de
  localStorage a una cookie (ThemeProvider la reescribe al montar y en cada
  cambio) y el loader raíz la lee en el servidor (`readSsrPrefs`) para que el
  HTML ya salga con los ajustes de cada quien. Sin esto React tiraba la página
  («Hydration failed») y la reconstruía en el cliente. Preferencia nueva que se
  pinte en la primera carga → añadirla a la cookie. El HTML NO se cachea en el
  edge: si algún día se cachea, debe variar por esta cookie.
- **Enlaces compartidos en la app instalada**: el manifiesto (`/api/manifest`)
  lleva `launch_handler` (`navigate-existing`) y `handle_links`. En Android
  (instalada con Chrome) los enlaces del dominio abren en la app; en iPhone NO
  es posible (Apple no deja que una app de la pantalla de inicio abra enlaces):
  siempre abren en Safari.
- **Pestaña nueva («+»)**: la página crece desde el botón y se navega con
  `viewTransition`; no volver a cerrar el conmutador antes de navegar.
- **Ampliación del conmutador de pestañas** (`zoomTiles`,
  `ReadingTabsSwitcher.tsx`): la transformación «de la cuadrícula» se aplica a
  cada tarjeta VISIBLE y las de fuera de pantalla se ocultan (`data-off`)
  mientras dura; solo la que se amplía (`data-hero`) funde su pie y su X. NO
  volver a animar `.tab-grid` entera: pintaba TODAS las miniaturas a ×2,3 y con
  muchas pestañas iba a tirones (nov. 2026).
  La cuadrícula NUNCA lleva `pointer-events: none` (ni al abrir ni al salir):
  el gesto se iba al LECTOR de debajo (lo movía sin verse) y la cuadrícula se
  quedaba «pegada» hasta acabar la apertura. Tocar durante la apertura la
  termina (`skipOpen`); al salir, el desplazamiento se bloquea con
  `touch-action`/oyentes. Las barras y el menú llevan `touch-none` por lo mismo.
  Bajo el conmutador (`html.ts-chrome-hide`) los controles del lector NO animan
  la posición (solo opacidad): el `showNav` al restaurar deslizaba 600 ms y el
  final se veía al retirarse el conmutador («se acomodaban»). Al ELEGIR una
  pestaña (`chromeReveal`) se colocan ya en su sitio y se funden por ENCIMA de
  la tarjeta en la segunda mitad de la ampliación (como Safari/Logos): cuando
  llena la pantalla ya están, y al retirarse el conmutador nada cambia. No
  volver a mostrarlos al final (`chromeShow` solo sin animación).
  Al ABRIR solo se montan las miniaturas que caben en pantalla (filas
  alrededor de la actual, `eagerIds`); las demás se pintan al acercarse
  (IntersectionObserver, una pantalla de margen). Montar las 12 a la vez
  alargaba la apertura con cada pestaña (medido CPU ×4: ~410 → ~300 ms, igual
  con 2 que con 12).
  Una miniatura capturada en el OTRO modo (claro/oscuro) se pinta como texto
  plano (`PlainMiniature`): sus subrayados van pre-mezclados con el fondo de
  entonces y salían claros en oscuro. Se recaptura al volver a esa pestaña.
  Miniatura «pantalla exacta» (`ScreenMiniature`): el interlineado va como
  PROPORCIÓN (`miniLineHeight`), no en px: los títulos de sección heredaban
  los 34 px del texto (28,8 en el lector) y arriba del capítulo la miniatura
  quedaba 17 px más abajo (texto doble al ampliar). Y compensa el margen del
  primer bloque (y0 es su borde). Medido: 0 px en cualquier posición.
- **Constancia** (`src/routes/logros.tsx`, nov. 2026): mismo material que el
  Inicio en TODAS las tarjetas (`CARD` = `rounded-3xl bg-card ring-1
  ring-border/60`, sin fondos teñidos ni degradados); el color lo ponen iconos y
  barras (`Bar`): racha naranja, camino verde, reto dorado, recorrido azul.
  Orden: racha → calendario (con la meta semanal de pie) → camino → reto → «Tu
  recorrido de la Biblia» (UNA tarjeta con 4 cifras: capítulos, libros, días y
  tiempo) → Hitos/Lectura. El calendario usa el lenguaje de `StreakWeek`
  (`.cal-day`/`.cal-link`: fuego unido por bandas, gracia a rayas, reposo con
  borde verde) y su leyenda solo sale si hay gracia o reposo en el mes.
  Hitos y logros: COLOR DE SU RAREZA (`tierHex`; común verde, raro azul,
  épico violeta, legendario dorado — el mismo de las insignias del perfil y de
  la imagen compartida), en `AchievementRow`; bloqueados = su icono y color
  apagados + candadito. Sin pastillas «Logrado» ni halos por rareza (ruido).
  FUERA de Constancia, mismo color de rareza: recuadro «Logros» del Inicio (el
  nuevo y el próximo hito; el «N nuevos» y su filo van en el color DEL LOGRO,
  no dorado: chocaba con los legendarios), hito de «Tu constancia» y la hoja
  «Logro desbloqueado» (`tierSolidBackground`). Icono propio de cada logro con
  `AchievementGlyph` (antes los de lectura salían con un trofeo).
  Pestaña Lectura por SECCIONES (`ACHIEVEMENT_SECTIONS` en `achievements.ts`:
  recorrer, libros, estudio, devocional y comunidad, ritmo y escucha): en cada
  una, vitrina de insignias de lo conseguido, filas EN CURSO y lo no empezado
  plegado («N por empezar»); arriba, «Casi lo logras» (los 3 más cercanos,
  tarjeta compacta). TODA fila es una META con el mismo formato: nombre ·
  descripción informativa («Escribe 10 notas», «Lee 14 días seguidos») ·
  rareza · «6/10»; una familia se muestra como su SIGUIENTE nivel (+ «Nivel
  2/5») y cada nivel ya conseguido va a la vitrina (no volver a poner el
  nombre del nivel como subtítulo: mezclaba nombres con descripciones).
  Colores SIN desorden: UN color por fila (icono, rareza y barra; en una
  familia, el de su meta: `familyTier`), la rareza SIEMPRE escrita (también «Común») y todo ordenado
  por rareza común → celestial (`byTier`), dentro por cercanía. Ordenar solo
  por cercanía o pintar la barra con el nivel siguiente salteaba colores. Logro nuevo → SIEMPRE en una
  sección (si no, no se ve).
  Rareza **Celestial** por encima de Legendario (degradado nacarado quieto,
  `tierTileStyle`/`tierBarBackground` en `streak/tier-style.ts`), solo para la
  cima: 365 y 730 días, Toda la Biblia, 1000 subrayados, 500 notas. No
  repartirla más.
  Logros de nov. 2026 (migración `20261116140000`, cifras en
  `get_extra_stats` → `fetchExtraStats`): devocionales (tabla
  `devotional_reads`, la escribe el devocional al llegar al final con
  `record_devotional_read`), escuchar (`chapter_listens`, desde
  `goToNextForSpeech` → `attemptCompleteRef({ listened: true })`), doble
  porción (días con ≥ 2 capítulos en `chapter_reads`), primer amigo y primer
  comentario (se celebran al momento con `syncAndToastAchievements`). Lo de
  devocionales y escuchas cuenta desde que se guarda, no hacia atrás.
- **Tema Personalizado** (nov. 2026, EN PRUEBAS, solo administradores):
  `custom` en `THEMES` con `adminOnly` (el Perfil solo lo muestra a admins o
  a quien ya lo tiene; Admin → Apariencia lo omite). Todos sus colores salen
  de `--cu-h` (tono) y `--cu-k` (intensidad), fijados en `<html>` por
  `applyCustomPalette` y por el script previo al pintado (localStorage
  `manantial.customTheme`); `[data-theme="custom"]` en `styles.css` usa las
  MISMAS luminosidades que Manantial. 12 tonos elegidos a mano
  (`CUSTOM_HUES`) × 3 intensidades: no un selector libre (con algunos colores
  el texto no se leía). Siempre en vidrio (`isAlwaysGlassTheme`, igual que
  Aurora). Sus muestras usan las variables CSS (sin desajuste al hidratar).
  En la cuadrícula ocupa la fila entera para que quede pareja.
  `useIsDark` va con `useSyncExternalStore` (servidor = claro): antes los
  temas de vidrio en oscuro hidrataban con clases de claro en la tarjeta.
- **Racha**: SOLO fuego (`STREAK_LOOK`, `src/lib/streak-style.ts`); el estilo
  «agua» se retiró en nov. 2026.
- **Hojas de compartir** (Explorar, nota, logro): `.verse-sheet
  .sheet-solid`. El editor de imagen del versículo (`ShareVerseSheet`) es
  PANTALLA COMPLETA (bloquea el scroll del body; solo se desplaza la lista de
  opciones): como hoja, arrastrar sobre ella movía el lector de detrás
  (`preventDefault` en un onTouchMove de React no hace nada: es pasivo).
  Todas llevan SIEMPRE los dos botones gemelos de
  `src/components/share-verse/ShareActions.tsx` ("Compartir texto" /
  "Compartir imagen"). Sin botón de "Guardar" (el panel nativo ya lo trae) ni
  de "Enlace" (el texto ya lo lleva).
- **No fijar barras con fondo propio encima del vidrio** (se ve una "franja
  plana"): los índices/chips van en la cabecera fija de la hoja.
- **Fuentes**: Public Sans, Fraunces, Lora y Manrope están alojadas en
  `/public/fonts` (woff2 latinas) y declaradas en `styles.css`; las opcionales
  se piden a Google con una hoja insertada por script (`LAZY_FONTS_SCRIPT` en
  `__root.tsx`). No vuelvas a poner un `<link>` a Google Fonts en el `<head>`
  (bloquea el primer pintado). Fuentes propias nuevas: en `.woff2`.
- **Precache del SW** (~3 MB): no metas imágenes grandes u opcionales en el
  precache; los fondos del versículo (`/verse-bg/`) van por caché de runtime.
  Imágenes nuevas: WebP y comprimidas.
- **Caché offline de datos de usuario** (`query-persistence.ts`): usa
  `localStorage` a propósito (lectura SÍNCRONA antes del primer render). No
  migrar a IndexedDB sin resolver eso. Solo escribe cuando cambian datos de
  queries persistidas y en momento ocioso.
- **Cuota de localStorage (~5 MB en Safari) compartida con la sesión**: si se
  llena, supabase-js no puede guardar el token renovado y la cuenta «se cierra
  sola» (pasó en oct. 2026 con las miniaturas de pestañas). Safari cuenta 2
  bytes por carácter. Topes: miniaturas `PREVIEWS_BUDGET` (400 K caracteres,
  `reading-tabs.ts`), caché de queries `MAX_BYTES` (1 M, `query-persistence.ts`);
  y el storage de auth (`integrations/supabase/client.ts`) libera cachés y
  reintenta. No guardes nada grande en localStorage sin tope.
- **Fondo de la página**: en modo vidrio el `<body>` es transparente; para leer
  el color real usa `pageBackgroundColor()` (`reading-tabs.ts`), no
  `getComputedStyle(document.body)`.
- **Inicio sin saltos al cargar** (nov. 2026, medido: CLS de la 2.ª visita
  0,33 → 0,01): lo que mostró el Inicio HOY (frase, versículo programado,
  texto del versículo, devocional recortado y si hay «Tu lectura de hoy») va
  en la cookie `mn_home` (`src/lib/home-snapshot.ts`, mismo patrón que
  `mn_prefs`); el loader de `/` la lee (servidor: cookie de la petición con el
  desfase horario guardado; navegador: `document.cookie`) y el SSR ya pinta
  todo. Solo vale el mismo día local (de otro día solo se conserva `r`). Lo
  que aún no se sabe reserva su hueco con un esqueleto del MISMO alto
  (devocional: `DevoSkeleton`; lectura: el de siempre) y la tarjeta de
  recuperar la racha va DEBAJO de la constancia. Bloque nuevo del Inicio que
  dependa de la red → o va en la copia, o reserva su alto; nunca aparecer
  encima de otro empujándolo. Marcadores de texto con `\u00A0`, no " " (un
  espacio no ocupa línea y la fila crecía al hidratar).
- **Inicio corto** (nov. 2026): un versículo del día largo (> 190 caracteres)
  se recorta a 5 líneas con «Leer completo» (se abre al tocarlo), para que
  versículo, racha y devocional quepan en la primera pantalla. No volver a
  dejar que la tarjeta llene la pantalla.
- **Tarjeta del versículo**: `useVerseCardConfig().ready` evita mostrar un
  fondo que no es el elegido; no vuelvas a pintar un fondo "por defecto"
  mientras la config no está lista. Mientras carga la acuarela, la base es su
  COLOR MEDIO (`IMG_AVG` en `VerseCardBackground.tsx`; recalcúlalo si cambias
  una imagen), no el tinte del velo (casi negro: salía una tarjeta oscura un
  instante). Sin fundido en cada visita: solo si el fondo cambia en pantalla, y
  las imágenes ya vistas en la sesión salen al instante (`shownImages`).
- **Voz (Escuchar capítulo)**: no uses `speechSynthesis.pause()/resume()`
  (en iPhone se quedan mudos); pausar = cancelar y recordar el versículo.
  En modo silencio del iPhone la voz no suena (no se puede cambiar desde web).
- **Trozos de JS de un deploy anterior** (`src/lib/chunk-reload.ts`): con la
  página abierta durante un deploy, un `React.lazy` pedía un archivo que ya no
  existe y salía «Esta página no cargó». El `ErrorComponent` de `__root` y el
  evento `vite:preloadError` recargan la página UNA vez (30 s de tope, nunca
  sin conexión). No quitarlo: pasa en cada deploy con alguien dentro.
- **Antes de dar por buena una mejora de rendimiento, mídela**: `bun run build`
  muestra el tamaño de cada chunk y `[generate-sw] Precached N files (X MB)`.

## Pendiente (anotado en nov. 2026, sin hacer)

- **Barra de navegación de Android clara en modo oscuro** (app instalada): su
  color NO lo pone la página; Chrome lo toma del manifiesto (Admin → General →
  color de fondo de la PWA, `pwa_background_color` en `/api/manifest`), que es
  fijo y no tiene variante oscura. Hoy: elegir en Admin un color que sirva en
  los dos modos (cambia al actualizarse la WebAPK, días, o reinstalando).
  Pendiente: probar en un Samsung real si Chrome ya pinta la página detrás de
  esa barra en apps instaladas (borde a borde) y, si sí, que la cubra el fondo
  de la página.
- **Gama baja en Android, a fondo**: con `html.low-end` ya ampliado a 4 GB,
  falta medir en un Samsung de gama media (o emulado, CPU ×4–6) qué sigue
  costando —vidrio, sombras grandes, animaciones de entrada, miniaturas del
  conmutador— y recortarlo bajo `html:is(.low-fps, .low-end)`, con números
  antes/después.
- **Vibración en Samsung**: verificar en el teléfono que con 25 ms ya vibra
  (Perfil → Avisos → Vibración, en la app instalada; el modo Silencio y la
  «vibración al tocar» de Samsung también la apagan).
- **Captura de la miniatura al leer** (~50 ms con CPU ×4 en Salmos 119):
  `capturePreview` recorre TODOS los bloques del capítulo con
  `getBoundingClientRect` para hallar los visibles; buscar desde el versículo
  ancla y parar al salir de la pantalla.

