---
name: Payrole
description: Consola de finanzas personales — neobrutalismo: fondo crema, bloques planos saturados, bordes negros gruesos, sombras duras sin blur y una sola tipografía variable.
colors:
  bg: "#FFF9E3"
  surface: "#FFFFFF"
  ink: "#000000"
  primary: "#FFE11A"
  income: "#7DF0B4"
  outflow: "#FF4B2B"
  accent: "#FF6FB1"
  accent-2: "#C7A6FF"
  lime: "#C8F02E"
  night-bg: "#14121F"
  night-surface: "#211E33"
  night-ink: "#FFFFFF"
typography:
  family:
    fontFamily: "'Lexend', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
    weights: "400–900 (variable, autoalojada)"
  display:
    fontWeight: 900
    letterSpacing: "-0.035em"
    lineHeight: "1.05"
  body:
    fontWeight: 400
    fontSize: "16px"
    lineHeight: "1.6"
rounded:
  card: "22px"
  field: "14px"
  chip: "12px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  section: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink}"
    border: "3px solid #000000"
    borderRadius: "999px"
    boxShadow: "6px 6px 0 #000000"
    minHeight: "44px"
  card:
    backgroundColor: "{colors.surface}"
    border: "3px solid #000000"
    borderRadius: "22px"
    boxShadow: "6px 6px 0 #000000"
  input:
    backgroundColor: "{colors.surface}"
    border: "2.5px solid #000000"
    borderRadius: "14px"
    boxShadow: "3px 3px 0 #000000"
    minHeight: "46px"
---

# Design System: Payrole

## Overview

**Estrella polar: "El libro de cuentas brutal".**

Payrole es una consola de finanzas personales con estética **neobrutalista**: fondo crema (#FFF9E3), paneles blancos con borde negro de 3 px y sombra dura desplazada (sin blur), esquinas muy redondeadas y acentos planos saturados que codifican significado. Los datos mandan: los importes son tabulares y legibles de un vistazo, pero la interfaz tiene personalidad de cartel impreso, con pegatinas, píldoras y titulares enormes.

La base es el framework `neobrutal.css` de la skill **neobrutalist-web**, adaptado a una app React (sidebar, tablas, modales, gráficas). Sin Tailwind, sin gradientes, sin `backdrop-filter`, sin sombras difusas. Un único archivo CSS (`src/index.css`) y una única fuente variable autoalojada (`public/fonts/lexend-var.woff2`, 18,8 KB).

**Características clave:**
- Tinta única (`#000000`) para texto, bordes, sombras e iconos. El texto secundario es tinta al 68 % (≥ 7:1 sobre crema).
- Un color protagonista (`--nb-primary` amarillo) para acción y foco; acentos planos solo en tarjetas pequeñas, badges, iconos y pegatinas.
- Semántica de color fija: **menta = dinero que entra**, **rojo = dinero que sale / vencido**, **amarillo = primario / pendiente / atención**, **lila = servicios / marca**, **rosa = pagos / PayPal**.
- Interacción física "de pulsar": hover desplaza la mitad de la sombra, active la elimina.
- Movimiento solo con `transform`, `opacity` y `background-color`; todo respeta `prefers-reduced-motion`.

## Colors

Solo se personalizan las variables `--nb-*` en `:root` (`frontend/src/index.css`).

### Base
- **Crema (`--nb-bg` #FFF9E3):** fondo de página. Nunca grises intermedios.
- **Blanco (`--nb-surface` #FFFFFF):** tarjetas, paneles, inputs, sidebar.
- **Tinta (`--nb-ink` #000000):** texto, bordes, sombras duras, contorno de foco.
- **Tinta suave (`rgba(0,0,0,.68)`):** texto secundario, hints y metadatos (contraste ≥ 7:1 sobre crema).

### Acentos (siempre con texto negro encima, contraste ≥ 6:1)
- **Amarillo (`--nb-primary` #FFE11A):** CTA primaria, nav activo, foco, tarjeta "Balance total", panel "Registro de hoy".
- **Menta (`--nb-accent-3` #7DF0B4):** ingresos, pagos correctos, estados completados, acción "Pagar/Hecho".
- **Rojo (`--nb-hot` #FF4B2B):** gastos, vencidos, errores, eliminar, "Gastos" del dashboard.
- **Lila (`--nb-accent-2` #C7A6FF):** flujo neto, servicios, calendario (servicios), foco exterior.
- **Rosa (`--nb-accent` #FF6FB1):** pagos, PayPal, recordatorios por email.
- **Lima (`--nb-lime` #C8F02E):** solo destello intermedio del `pay-flash`.

### Tema oscuro ("night")
Se activa con `data-theme="dark"` en `<html>`: por defecto sigue a `prefers-color-scheme` y el botón de tema (`ThemeToggle` en sidebar, header móvil, drawer y auth) guarda la elección manual en `localStorage` (`payrole-theme`). Un script inline en `index.html` fija el atributo antes del primer pintado (sin destello) y actualiza `meta[name="theme-color"]`.

- **Fondo `#14121F`**, **superficie `#211E33`**, **tinta `#FFFFFF`**: en oscuro los bordes y sombras duras pasan a blanco puro; el resto de reglas neobrutalistas no cambia (sin blur, sin gradientes, mismos radios y grosores).
- **Acentos iguales en significado, ligeramente más vivos**: amarillo `#FFE11A`, menta `#4CE6A0`, rojo `#FF4B2B`, lila `#A98BFF`, rosa `#FF6FB1`, lima `#C8F02E`. **El texto sobre cualquier superficie coloreada sigue siendo negro** (`--nb-on-primary: #000`), garantizando contraste ≥ 6:1.
- **Texto secundario** `rgba(255,255,255,.72)` (≥ 7:1 sobre superficie); líneas suaves `rgba(255,255,255,.14)`; placeholder blanco 55 %.
- **Estados**: hover de tablas con tinte amarillo translúcido, "hoy" en calendario con tinte lila, flash de pago en verdes oscuros para mantener texto blanco legible; botón `--dark` sobre la tarjeta amarilla usa fondo `#0D0B15` con texto blanco.
- **Gráficas**: líneas más claras (`--chart-usd #C4B5FD`, `--chart-eur #FF7A93`, `--chart-usdt #4CE6A0`), rejilla y ejes en blanco translúcido; las áreas mantienen relleno menta/rojo con contorno negro.
- **Clerk**: `clerkDarkTheme` replica la misma paleta (tarjeta `#211E33`, borde y sombra blanca, inputs `#14121F`, botón amarillo con texto negro).

### Reglas con nombre
**Regla de la dirección.** Menta siempre significa dinero que entra; rojo siempre significa dinero que sale o alerta. Nunca como decoración.
**Regla de la tinta única.** Bordes y sombras son negros puros en claro y blancos puros en oscuro; prohibido el gris suave o el blur.
**Regla del texto negro sobre color.** Cualquier superficie coloreada (botones, badges, tarjetas, toast, chips) lleva texto negro en ambos temas (`--nb-on-primary`); nunca texto blanco sobre acento.
**Regla del máximo 3.** En una misma pantalla no conviven más de tres acentos protagonistas además del primario; los colores extra solo aparecen en iconos y badges pequeños.

## Typography

**Una sola familia:** Lexend variable (400–900), autoalojada en `/fonts/lexend-var.woff2` con `font-display: swap` y `<link rel="preload" … crossorigin>`. Sin Google Fonts remoto.

- **Display / H1:** 900, `clamp(1.7rem, 2.2vw + .8rem, 2.4rem)`, interlineado 1.05, tracking −0.035em. En auth llega a ~4rem.
- **H2 de sección:** 800, `clamp(1.35rem, 1.6vw + .7rem, 1.85rem)`.
- **Cuerpo:** 400–500, 16px/1.6.
- **Etiquetas / campos / cabeceras de tabla:** 700–800, 10–11px, mayúsculas, tracking 0.08–0.16em.
- **Números:** `.numeric` + `font-variant-numeric: tabular-nums` en importes, tasas y contadores.

## Layout

- **Shell:** sidebar fija de 272px en `md+` (blanco, borde derecho 3px, sticky 100vh) con marca, nav en dos grupos (Panel / Control) y tarjeta de usuario abajo. En móvil: header sticky con logo, botón atrás y botón de menú que abre un drawer lateral con trampa de foco.
- **Contenido:** columna fluida `max-width: 1400px`, padding 16 → 28 → 32px; páginas en grid de una columna (`minmax(0, 1fr)`), separación 24px.
- **Dashboard:** stats en 2 columnas (4 desde 1200px); gráfica + vencimientos (`1fr 400px` desde 1200px); balances + movimientos (`400px 1fr`).
- **Tablas:** dentro de `.panel` con `overflow: hidden`; scroll horizontal interno (`.table-wrap`) y aviso "Desliza…" visible bajo 1200px.
- **Formularios:** grid de 1 columna; 2 columnas desde 480px; 3 desde 620px.
- **Calendario:** 7 columnas, `min-width: 640px` con scroll horizontal en móvil.

## Elevation & Depth

Profundidad **gráfica, no tonal**: borde negro + sombra dura desplazada.
- Tarjetas, paneles, modales, botones, píldoras y filas de lista: `box-shadow: 6px 6px 0 #000` (3px en elementos pequeños).
- Hover en botones: `translate(3px, 3px)` + sombra de 3px. Active: `translate(6px, 6px)` + sombra 0.
- Hover en tarjetas interactivas (servicios, cuentas, métodos): `translate(-3px, -3px)` + sombra 9px (solo en dispositivos con hover).
- Modales: sombra 10px; drawer: borde izquierdo + sombra dura.
- Prohibido: `blur`, `backdrop-filter`, gradientes, sombras difusas.

## Shapes

- Tarjetas y paneles: 22px. Campos e inputs: 14px. Botones y filtros: píldora completa (999px).
- Iconos en tiles cuadrados de 40px con radio 12px, borde 2,5px y sombra 2px.
- Pegatinas estrella (`.nb-star`) en CSS puro con clip-path; solo en auth y estados vacíos.
- Rotaciones leves (±1–2,5°) reservadas a la maqueta del hero de auth y a estados vacíos decorativos; nunca en datos.

## Components

### Botones
- `.nb-btn`: 44px mínimo, píldora, borde 3px, sombra 6px, peso 700. Variantes: primario (amarillo), `--mint` (dinero), `--white` (secundario), `--dark` (acción sobre amarillo), `--danger` (rojo), `--sm` (40px, sombra 3px).
- `.icon-btn`: 40×40, radio 12px, borde 2,5px, sombra 3px; hover amarillo, `--danger` hover rojo.
- Estado `loading`: spinner CSS + `aria-busy`, botón deshabilitado.

### Badges y píldoras
- `.badge`: texto 11,5px peso 800, borde 2px, fondo plano según tono: emerald(menta), rose(rojo), amber(amarillo), violet(lila), sky(rosa), neutral(blanco).
- `.nb-pill`: píldora con borde 2,5px y sombra 3px para auth y notas destacadas.
- `.highlight`: resalta cifras dentro de texto (amarillo por defecto, variantes menta/rosa/lila).

### Tarjetas de entidad (servicios, cuentas, métodos)
- Cabecera: tile de icono + badge de estado. Cuerpo: título, descripción, precio grande tabular, metadatos. Acciones siempre visibles (no ocultas al hover): botón principal + iconos de pausar/editar/eliminar.

### Tablas
- Cabecera con fondo crema, etiquetas mayúsculas 10,5px y borde inferior 2,5px. Filas separadas por línea suave (10 % tinta) y hover amarillo pálido. Acciones con `.icon-btn` siempre visibles. Estado con badge; importes con `.amount-pill` menta/rojo.

### Formularios
- `.nb-input`, `.nb-select`, `.nb-textarea`: 46px mínimo, borde 2,5px, sombra 3px, radio 14px, placeholder tinta 58 %. Focus visible: contorno negro + halo lila de 6px.
- `.form-error`: banner rojo con borde negro y `role="alert"`.
- Modal: `.modal__dialog` (blanco, borde 3px, sombra 10px, radio 22px, máx. 520/680px), título con `useId`, trampa de foco, Escape cierra, devuelve el foco al disparador.

### Navegación
- Enlace activo: fondo amarillo, borde negro (blanco en oscuro), sombra 3px, texto negro, `aria-current="page"`.
- Hover: fondo crema (fondo página en oscuro) + borde tinta.
- `ThemeToggle`: botón de icono sol/luna (o botón texto "Modo oscuro/claro" en sidebar y drawer) con `aria-pressed`; presente también en la pantalla de auth.

### Movimiento (`.pay-flash`)
- Al pagar/procesar: fondo salta a menta → lima → vuelve al original (1,1 s). Es el único momento de movimiento "extra" permitido, junto con el marquee de auth.

## Motion

- Entrada de página/tarjetas: `fade-up` 0,42 s con escalonado `--i` (55 ms por elemento), `animation-fill-mode: backwards` para no bloquear hovers.
- Modal: `pop-in` (escala 0,96 + desplazamiento). Drawer: deslizamiento desde la derecha. Toasts: entrada con rotación leve.
- Gráficas Recharts: 700 ms; desactivadas si el usuario pide movimiento reducido (`useReducedMotion`).
- `@media (prefers-reduced-motion: reduce)` desactiva animaciones, transiciones, marquee y scroll suave.

## Accessibility

- Skip link "Saltar al contenido" como primer elemento enfocable.
- Foco visible global: contorno negro 3px + halo lila; nunca se elimina el outline.
- Al cambiar de ruta: `document.title` se actualiza, scroll al inicio y foco programático en `<main id="contenido">`.
- Modal y drawer: `role="dialog"`, `aria-modal`, `aria-labelledby`/`aria-label`, trampa de foco, Escape, bloqueo de scroll y retorno de foco.
- Iconos decorativos con `aria-hidden`; botones icono con `aria-label` descriptivo (incluye el nombre del elemento).
- Filtros con `aria-pressed`; paginación con `aria-current="page"`; gráficas con `role="img"` + `aria-label`; barras de progreso con `role="progressbar"` y valores ARIA.
- Avisos de éxito/error vía toasts con `aria-live="polite"` y `role="status"` (sin `alert()` bloqueante).
- Objetivos táctiles ≥ 40px (44px en botones principales); contraste AA/AAA con texto negro sobre todos los acentos.
- Soporte para `forced-colors`.

## Do's and Don'ts

### Do
- **Sí:** usa tinta negra para todo texto sobre color; fondos planos; bordes y sombras siempre juntos en lo que "flota".
- **Sí:** mantén las cifras tabulares y alineadas a la derecha en tablas.
- **Sí:** usa amarillo para la acción principal de cada pantalla y menta/rojo solo con su significado.
- **Sí:** deja las acciones de fila siempre visibles (teclado y táctil).

### Don't
- **No:** uses `backdrop-filter`, `filter`, sombras con blur ni gradientes.
- **No:** introduzcas grises suaves ni más de una familia tipográfica.
- **No:** ocultes acciones solo al hover (`opacity: 0`).
- **No:** uses menta o rojo como decoración sin significado.
- **No:** animes propiedades de layout (`width`, `height`, `top`, `left`); solo `transform`, `opacity` y color.
