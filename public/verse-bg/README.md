# Fondos por imagen de la tarjeta del versículo del día

**El fondo de cada tema se administra desde `/admin/configuracion` → "Fondos de
los temas".** Cada tema puede usar: la **acuarela** incluida (estos archivos), un
fondo dibujado por **código** (SVG, ver `Bg*` en `VerseCardBackground.tsx`), o una
**imagen propia** que el admin sube al bucket `app-assets`. La elección se guarda
en `app_config` (`verse_bg_<tema>` = `watercolor` | `code` | `custom`). La lógica
vive en `src/lib/verse-card-config.ts`; las acuarelas incluidas están en
`BUILTIN_VERSE_IMAGES`.

> Nota: `piedra-pizarra` usa por defecto **código** (relieve facetado). Sus dos
> `.webp` siguen aquí por si se vuelve a elegir "acuarela" desde el admin.

Las acuarelas incluidas (esta carpeta). Cada escena se pintó para un **modo**
(día → claro, noche → oscuro); en el otro modo se usa la variante disponible.

| Tema (ThemeId)     | Archivo                | Escena              | Modo   |
| ------------------ | ---------------------- | ------------------- | ------ |
| `river`            | `river.webp`           | día, lago + sol     | claro  |
| `deep-blue`        | `deep-blue-light.webp` | día, lago + sol     | claro  |
| `deep-blue`        | `deep-blue.webp`       | noche, lago + luna  | oscuro |
| `olive`            | `olive.webp`           | valle verde-oliva   | claro  |
| `bosque-cedros`    | `bosque-cedros.webp`   | cedros del Líbano   | claro  |
| `warm-beige`       | `warm-beige.webp`      | sepia dorado        | claro  |
| `gracia-carmesi`   | `gracia-carmesi.webp`  | carmesí             | claro  |
| `rosa-saron`       | `rosa-saron.webp`      | rosa                | claro  |
| `piedra-pizarra`   | `piedra-pizarra-light.webp` | día gris, sendero | claro  |
| `piedra-pizarra`   | `piedra-pizarra.webp`  | noche índigo        | oscuro |
| `spiritual-purple` | `spiritual-purple.webp`| morado              | claro  |

## Especificaciones

- **Formato**: WebP, ~1200×800, calidad 80 (< ~130 KB por imagen).
- **Composición**: la esquina superior-izquierda debe ser la zona más despejada
  (ahí va el versículo); el detalle va a la derecha / borde inferior.

## Convertir PNG/JPG → WebP (con `sharp`, ya en el proyecto)

```bash
node -e "require('sharp')('origen.png').resize(1200,800,{fit:'cover'}).webp({quality:80}).toFile('public/verse-bg/<tema>.webp')"
```
