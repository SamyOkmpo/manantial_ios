# Correo transaccional (SMTP con Resend)

Supabase, sin SMTP propio, usa un servicio de correo integrado **muy limitado**
(unos pocos correos por hora, sin garantía de entrega) pensado solo para pruebas.
En producción eso hace que los correos de **confirmación**, **recuperación de
contraseña** y **cambio de correo** no lleguen o caigan en spam. La solución es
configurar un SMTP propio. Aquí se documenta con **Resend** (plan gratis: 3.000
correos/mes), pero cualquier proveedor SMTP sirve.

> Nada de esto es código del repo: es configuración en Resend y en el panel de
> Supabase. No requiere migración ni deploy.

## 1. Crear cuenta en Resend

1. Entra a https://resend.com y regístrate (gratis).
2. Verifica tu propio correo al crear la cuenta.

## 2. Verificar un dominio de envío

El correo debe salir de un dominio que controles (no de `manantial-mu.vercel.app`,
que es un subdominio de Vercel sin acceso a DNS). Opciones:

- **Recomendado**: usa un dominio propio (p. ej. `manantial.app`). En Resend →
  **Domains → Add Domain**, escribe el dominio y Resend te dará unos registros
  **DNS (SPF, DKIM y DMARC)**. Añádelos en el panel DNS de tu dominio (donde lo
  compraste). Cuando Resend los marque como *verified*, listo. Esto es lo que
  hace que los correos NO caigan en spam.
- **Solo para probar rápido**: Resend permite enviar desde `onboarding@resend.dev`
  sin dominio, pero solo a tu propio correo y no sirve para usuarios reales.

## 3. Obtener las credenciales SMTP

En Resend → **API Keys → Create API Key** (permiso *Sending access*). Guarda la
clave (empieza por `re_...`); solo se muestra una vez.

Datos SMTP de Resend:

| Campo    | Valor                         |
| -------- | ----------------------------- |
| Host     | `smtp.resend.com`             |
| Puerto   | `465` (SSL) o `587` (TLS)     |
| Usuario  | `resend`                      |
| Password | tu API key `re_...`           |

## 4. Configurarlo en Supabase

1. Dashboard de Supabase → **Project Settings → Authentication → SMTP Settings**
   (o **Authentication → Emails**).
2. Activa **Enable Custom SMTP**.
3. Rellena:
   - **Sender email**: p. ej. `hola@tudominio.com` (del dominio verificado).
   - **Sender name**: `Manantial`.
   - **Host**: `smtp.resend.com`, **Port**: `465`, **Username**: `resend`,
     **Password**: la API key `re_...`.
4. Guarda.

## 5. Ajustar límites y probar

- **Authentication → Rate Limits**: sube el límite de *Emails per hour* (ya no
  estás atado al de prueba).
- Registra un usuario con un correo real y confirma que llega el correo (revisa
  también spam). Si algo falla, mira **Authentication → Logs** en Supabase y
  **Logs / Emails** en Resend.

## Relación con el registro de la app

- Con SMTP funcionando puedes dejar **"Confirm email" activado** (Authentication
  → Providers → Email) y el registro por correo queda completo: confirmación +
  recuperación + cambio de correo.
- El login con **Google** no depende de nada de esto (Google gestiona la
  identidad), por eso en la app es el método principal.
