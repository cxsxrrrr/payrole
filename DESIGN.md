---
name: Payrole
description: Consola de finanzas personales con Liquid Brutal (Calma + paleta retro): tinta abajo, vidrio arriba, papel oscuro o claro, vidrio solo en controles y superficies flotantes.
colors:
  ink-dark: "#F5F5F0"
  paper-dark: "#000000"
  sheet-dark: "#151515"
  muted-dark: "#B5B5AD"
  ink-light: "#000000"
  paper-light: "#F2F1EA"
  sheet-light: "#FFFFFF"
  muted-light: "#50504A"
  night: "#000000"
  cobalt-cyan: "#92FCF8"
  pink-red: "#FC0001"
  lemon-yellow: "#FCD800"
  mint-green: "#1EFC70"
  pos-dark: "#1EFC70"
  neg-dark: "#FF5C5C"
  pos-light: "#006B2D"
  neg-light: "#B80000"
typography:
  family:
    fontFamily: "'Lexend', system-ui, -apple-system, sans-serif"
    weights: "400-900 (variable, autoalojada en public/fonts/lexend-var.woff2)"
  display:
    fontWeight: 600
    letterSpacing: "0"
    lineHeight: "1.2"
  body:
    fontWeight: 400
    fontSize: "16px"
    lineHeight: "1.55"
rounded:
  paper: "22px (16px en paneles dentro del shell de escritorio)"
  control: "999px (cápsula)"
  glass: "999px / 24-34px en hojas"
  tile: "12-22px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  section: "32px"
components:
  button:
    border: "1.5px solid var(--lb-edge)"
    borderRadius: "999px"
    minHeight: "48px (40px en --sm)"
    shadow: "sombra dura 4px con color de acento (--_cast)"
  panel:
    backgroundColor: "var(--lb-sheet)"
    border: "1.5px solid var(--lb-edge)"
    borderRadius: "22px (16px en shell de escritorio)"
  input:
    backgroundColor: "var(--lb-sheet)"
    border: "1.5px solid var(--lb-edge)"
    borderRadius: "22px"
    minHeight: "48px"
---

# Design System: Payrole — Liquid Brutal

## Overview

**Estrella polar: "Tinta abajo, vidrio arriba".**

Payrole usa **Liquid Brutal** en estilo **Calma** y paleta **retro** (cian, verde,
amarillo y rojo sobre negro). El contenido vive en **papel** opaco (paneles,
tarjetas, tablas) con bordes finos y esquinas muy redondeadas; los **controles y
capas flotantes** (botones, segmentados, barra superior de escritorio, topbar
móvil, tabbar inferior y hojas modales) son **vidrio** con brillo especular,
sombra dura de color y microinteracciones líquidas (gota al pulsar, muelle al
soltar). La tipografía es una sola familia variable local, **Lexend**, que
sustituye a Work Sans para no depender de Google Fonts.

La base son los CSS/JS oficiales de la skill `liquid-brutal`, copiados en
`frontend/src/styles/` y `frontend/src/lib/liquid-brutal.js`, cargados en este
orden: **base → calma → desktop → retro** y después la capa propia
`src/index.css`. El tema se controla con atributos en `<html>`:

```html
<html lang="es" data-lb-estilo="calma" data-lb-paleta="retro" data-lb-theme="dark|light">
<body class="lb">
```

## Principios

- **Papel = contenido; vidrio = controles y flotantes.** Nada de vidrio dentro de
  vidrio; los modales son hojas de vidrio con contenido en papel.
- **Máximo ~8 superficies de vidrio visibles** a la vez. Los grupos de iconos
  comparten un solo vidrio (`.lb-cluster`).
- **Contraste AA en ambos temas.** Texto principal tinta sobre papel/hoja;
  secundario `--lb-muted` (oscuro `#B5B5AD`, claro `#50504A`); acentos solo como
  relleno con texto negro (`#000`) o como trazo/estado.
- **Semántica de color estable:** verde/menta = dinero que entra o positivo;
  rojo/rosa = dinero que sale, vencido o destructivo; amarillo = foco, selección y
  atención; cian = marca, servicios y datos; noche (`#000`) = tinta fija sobre
  rellenos claros.
- **Movimiento con propósito:** muelle (`--lb-jelly`) y deslizamiento
  (`--lb-glide`) en botones, gotas y hojas; sin rebotes de sombra; todo se anula
  o acorta con `prefers-reduced-motion` y el vidrio se vuelve sólido con
  `prefers-reduced-transparency` / `prefers-contrast: more` (`data-lb-solid`).
- **Sin Tailwind ni UI kits:** CSS propio sobre tokens `--lb-*`, React 19 + Vite.

## Tokens y temas

La paleta retro define los pigmentos y los semánticos en
`src/styles/liquid-brutal-retro.css` (cargado al final):

| Token | Oscuro | Claro |
|---|---|---|
| `--lb-paper` (fondo) | `#000000` | `#F2F1EA` |
| `--lb-sheet` (contenido) | `#151515` | `#FFFFFF` |
| `--lb-ink` (texto/líneas) | `#F5F5F0` | `#000000` |
| `--lb-muted` (secundario) | `#B5B5AD` | `#50504A` |
| `--lb-edge` (borde de controles) | `rgb(255 255 255 / .32)` | `rgb(0 0 0 / .36)` |
| `--lb-cobalt` (cian) | `#92FCF8` | `#92FCF8` |
| `--lb-pink` (rojo) | `#FC0001` | `#FC0001` |
| `--lb-lemon` (amarillo) | `#FCD800` | `#FCD800` |
| `--lb-mint` (verde) | `#1EFC70` | `#1EFC70` |
| `--lb-pos` / `--lb-neg` | `#1EFC70` / `#FF5C5C` | `#006B2D` / `#B80000` |

Los cuatro pigmentos se usan como **rellenos con texto negro** (el rojo va casi
opaco para superar 4,5:1 según `scripts/contraste.py` de la skill). Los botones
líquidos usan variables internas: `--_tint` (vidrio coloreado), `--_text`,
`--_tide`/`--_tide-text` (marea al hover/foco), `--_cast` (sombra dura) y
`--lb-cast` (desplazamiento). La capa de app añade `--app-chart-*` para las
gráficas SVG y alias `--chart-*`.

El tema por defecto es **oscuro** (Calma); el botón de tema alterna
`data-lb-theme`, guarda la preferencia en `localStorage` (`payrole-theme`) y
actualiza `meta[name="theme-color"]`. Un script inline en `index.html` aplica el
tema antes del primer pintado para evitar parpadeos y Clerk recibe su propia
variante (`clerkTheme.js`).

## Geometría y tipografía

- **Papel:** radio `--lb-r-paper` = 22px (16px en paneles dentro del shell de
  escritorio), borde `--lb-line` = 1.5px, sin sombra en reposo.
- **Controles:** cápsulas de 999px; botones `min-height: 48px` (40px en `--sm`,
  62px en `--lg`), inputs y selects 48px; iconos en botones circulares de 40px.
- **Vidrio:** `blur(14px) saturate(180%)`, velo `rgb(var(--lb-glass-rgb) /
  var(--lb-glass-alpha))`, brillo interior (`--lb-rim`) y sombra dura de 4px
  (`--lb-cast`, color en `--lb-drop` o `--_cast`).
- **Títulos:** `h1` 1.55–2.05rem peso 600; `h2` de sección 1.05rem; etiquetas
  `.lb-label` 0.88rem en `--lb-muted`. Números siempre tabulares
  (`.numeric` / `font-variant-numeric: tabular-nums`).

## Componentes

- **Botones** (`ui.jsx` → `.lb-btn`): variantes mapeadas a `--cobalt` (primario
  cian), `--mint` (éxito/pagar), `--pink` (peligro), `--lemon` (acento) y vidrio
  neutro (secundario). Las variantes de color son **vidrio líquido con reflejos
  y sombra dura del color** (degradados radiales muy sutiles, borde interior
  coloreado y `--_cast` del pigmento); al hacer hover/foco la marea de color las
  rellena. Etiqueta obligatoria dentro de `.lb-btn__label`; estados de carga con
  `lb-spinner` y `aria-busy`. Efecto de luz que sigue al puntero, gota al hacer
  clic (`.lb-ripple`) y hundimiento elástico al pulsar.
- **Segmentado** (`Segmented` → `.lb-seg.lb-glass`): radiogroup con gota viajera
  `.lb-seg__drop`; el JS de Liquid Brutal gestiona clic, flechas y foco; React
  sincroniza el valor con el evento `lb:change`.
- **Campos** (`Field`, `Input`, `Select`, `Textarea`): etiqueta pequeña
  `--lb-muted`, control tipo papel con foco que se eleva y proyecta sombra cian;
  errores en bloque rojo con texto negro; `checkbox-row` y `split-share-row`
  como filas táctiles de ≥40px.
- **Paneles y tablas:** `.lb-panel` / `.panel` (papel), `.lb-sec` para cabeceras
  de sección, tablas `.table` con cabecera `--lb-muted`, filas con hover sutil,
  celdas numéricas a la derecha y `.table-wrap` con scroll horizontal + aviso
  `.table-hint` en pantallas estrechas. Paginador `.app-pager` con botones
  líquidos circulares de 40px y página actual en amarillo.
- **Estados:** `.lb-tag` (badges) en neutro/menta/amarillo/rojo/cian; `.tile`
  para iconos de lista; `.app-empty` para vacíos; `.app-loader` y
  `.app-panel-loading` con `lb-spinner`; `.delta` para variaciones de tasas;
  `.pay-flash` como destello tras pagar.
- **Toasts** (`ToastProvider`): pila `.lb-toasts`, aviso `.lb-toast.lb-glass` con
  sombra de color según tono (menta/rojo/amarillo), icono, mensaje y cierre de
  40px; `aria-live="polite"`.
- **Modales** (`Modal`): hoja de vidrio anclada a la derecha en escritorio y hoja
  inferior en móvil, con fondo atenuado, `role="dialog"`, `aria-modal`,
  `aria-labelledby`, bloqueo de scroll, `inert` sobre `#root`, trampa de Tab,
  cierre con Escape/backdrop y retorno de foco.
- **Gráficas** (`charts.jsx`): SVG propio sin dependencias; área de flujo
  ingresos/gastos y líneas de tasas BCV/P2P. Colores por variables
  (`--chart-*`), tooltip en papel con sombra cian, leyenda y texto alternativo.
- **Notificaciones e invitaciones:** campana `.app-bell` en topbar (escritorio) y
  en `.lb-cluster` (móvil) con contador `.app-bell__badge`; abre un `Modal` con
  lista `.notif-item` (icono por tipo, mensaje, fecha y acciones Aceptar /
  Rechazar para invitaciones pendientes, o Abrir grupo si ya fue aceptada). En
  el detalle de grupo, `.split-invite-box` permite invitar por correo a una
  cuenta existente, muestra invitaciones pendientes y permite cancelarlas.
- **Calendario** (`/calendar`): panel `.calendar-shell` de vidrio con reflejos
  cian/amarillo y sombra dura cian; celdas translúcidas, celda de hoy con velo
  amarillo, número de hoy en cápsula y eventos `.cal-event` como chips de vidrio
  tintado por tipo (cian servicio, verde pago, amarillo recordatorio, rojo
  vencido) con brillo y mini sombra de color.

## Shell y navegación

### Escritorio (≥700px)

- **Sidebar** de 256px (220px entre 700–1099px) con fondo `--lb-sheet`, marca
  (icono amarillo con sombra cian), grupos «Panel» y «Control», gota activa
  amarilla con sombra roja (`.lb-nav__drop`, colocada por el JS), bloque de
  usuario Clerk y botón de tema. La gota se recoloca al navegar desde cualquier
  enlace.
- **Topbar** sticky de vidrio con título de página (`.lb-topbar__title`), botón
  de privacidad (difumina importes con `.lb-hidden-amounts`), botón de tema y
  acción primaria **Nuevo gasto** (abre `/transactions?nuevo=gasto`).
- **Contenido** fluido a todo el ancho disponible con padding de 28px, rejilla
  de 12 columnas `.lb-grid` (gap 16px) con columnas `.lb-col-4/6/8/12` que
  colapsan a ancho completo por debajo de 1100px. El botón «Volver» aparece en
  rutas internas.
- **Dashboard:** aviso de próximo vencimiento (`.lb-alert`), hero `.lb-hero` con
  franjas de color, balance total / flujo neto con segmentado y acciones de
  vidrio (`.lb-acts`), panel de balance histórico con medidor, accesos rápidos
  `.lb-quicks`, gráfica de flujo, próximos vencimientos con acción Pagar/Visto,
  movimientos recientes en tabla y balances por moneda.
- **Resto de páginas:** cabecera con subtítulo y acciones (el `h1` visible queda
  en la topbar; en móvil y en el detalle de grupo se muestra el título), filtros
  segmentados, rejillas de tarjetas `.card-grid` / `.entity-card` (servicios,
  cuentas, métodos, grupos), paneles con tabla y paginador, y modales de
  formulario. El detalle de grupo (`/splits/:id`) mantiene su `h1` con el nombre
  del grupo.

### Móvil (<700px)

- Marco `.lb-app` (máx. 430px) con padding lateral de 20px y **prisma** de color
  al 45% de opacidad detrás de la cabecera; cabecera `.lb-top` con píldora de
  marca y racimo de vidrio `.lb-cluster` (privacidad + tema).
- **Tabbar flotante** `.lb-tabbar.lb-glass` con 5 pestañas: Inicio,
  Movimientos, Calendario, Cuentas y **Más**; gota amarilla arrastrable /
  deslizante (JS Liquid Brutal) y refracción real en Chromium
  (`data-lb-refract`). «Más» abre una hoja `<dialog>` de vidrio con Servicios,
  Cambios, Pagos, Recordatorios, Gastos compartidos, tema, usuario y cierre de
  sesión.
- **Dashboard móvil:** pager horizontal de saldos con puntos, tres acciones
  redondas (Gasto, Ingreso, Cambiar), banner destacado del próximo vencimiento,
  carrusel «Para ti» (`.lb-rail` / `.lb-tile`), gráfica, actividad reciente,
  próximos vencimientos y balances por moneda, con nota de actualización y
  botón Actualizar.
- **Auth:** prisma de color, titular con píldora cian y subrayado, etiquetas de
  características, formulario Clerk en tarjeta de papel y marquesina inferior.

## Temas y accesibilidad

- **Contraste:** auditoría automática de texto y SVG en todas las rutas con
  `contrast_fails=0` en oscuro y claro a 1440, 1024, 768, 390 y 360px. Los textos
  sobre color usan negro; `--lb-muted` mantiene ≥7:1 sobre papel/hoja; los
  botones líquidos usan los valores validados por `scripts/contraste.py`.
- **Foco:** anillo de 3px `--lb-ink` con offset; en botones, el foco también
  dispara la marea de color. Los modales y la hoja «Más» restauran el foco al
  cerrar.
- **Movimiento:** `prefers-reduced-motion` reduce duraciones a 1ms, desactiva
  animaciones de gráficas y gotas; `prefers-reduced-transparency` y
  `prefers-contrast: more` hacen sólidos vidrio y botones.
- **Privacidad:** el botón de ojo añade `.lb-hidden-amounts` al shell/app y
  difumina importes (`.numeric`, `[data-private]`, `.lb-amount`, `.lb-stat`,
  `.entity-card__price`, `.account-balance`).
- **Responsive:** sin scroll horizontal de página a 1440/1024/768/390/360; las
  tablas anchas y el calendario (mín. 640px) se desplazan dentro de su propio
  contenedor con aviso visible en pantallas estrechas.

## Mapa de archivos

- `frontend/src/styles/liquid-brutal*.css` — base, Calma, escritorio y retro de
  la skill (no editar salvo actualización de la skill).
- `frontend/src/lib/liquid-brutal.js` — comportamiento (luz, gota, run, seg,
  sidenav, tabbar, switch, morph, toast, refracción).
- `frontend/src/index.css` — tokens propios, shell, componentes de app, páginas,
  auth y ajustes responsive.
- `frontend/src/components/ui.jsx` — Button, Badge, Field, Input, Select,
  Textarea, Segmented, Modal, EmptyState, PageLoader, PanelLoader, Pager.
- `frontend/src/components/Layout.jsx` — shell de escritorio y móvil, hoja Más,
  privacidad, prefetch y foco de ruta.
- `frontend/src/components/charts.jsx` — gráficas SVG.
- `frontend/src/theme.js`, `clerkTheme.js`, `Root.jsx` — tema y Clerk.
- `frontend/src/pages/*.jsx` — Dashboard, Transactions, Services, Exchanges,
  Payments, Reminders, Accounts, Calendar, Splits.
