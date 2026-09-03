---
name: Payrole
description: Konsola de finanzas personales — dark fintech premium, glass sobre near-black, acentos vibrantos con responsabilidad.
colors:
  primary: "#8b5cf6"
  primary-soft: "rgba(139, 92, 246, 0.16)"
  ground: "#0a0e17"
  surface: "rgba(255, 255, 255, 0.05)"
  surface-strong: "rgba(255, 255, 255, 0.07)"
  border-line: "rgba(255, 255, 255, 0.08)"
  text-ink: "#e8ecf4"
  text-mote: "#96a2b8"
  text-faint: "#808ba4"
  positive: "#34d399"
  negative: "#fb7185"
  warning: "#fbbf24"
  info: "#38bdf8"
typography:
  display:
    fontFamily: "'Space Grotesk', 'Inter', system-ui, sans-serif"
    fontWeight: 600
    letterSpacing: "-0.02em"
  body:
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif"
    fontWeight: 400
    fontSize: "14px"
    lineHeight: 1.5
  numeric:
    fontFamily: "'Space Grotesk', 'Inter', system-ui, sans-serif"
    fontSize: "inherit"
    fontFeature: "tnum tabular-nums"
  label:
    fontFamily: "'Inter', system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.08em"
    textTransform: "uppercase"
rounded:
  md: "10px"
  lg: "12px"
  xl: "14px"
  card: "16px"
  pill: "999px"
spacing:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  section: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text-ink}"
    rounded: "{rounded.lg}"
    padding: "0 16px 0 16px"
    height: "40px"
  button-ghost:
    backgroundColor: "rgba(255,255,255,0.05)"
    textColor: "{colors.text-ink}"
    rounded: "{rounded.lg}"
    height: "40px"
    padding: "0 16px 0 16px"
  button-emerald:
    backgroundColor: "#10b981"
    textColor: "#07231a"
    rounded: "{rounded.lg}"
    height: "40px"
  input:
    backgroundColor: "rgba(255,255,255,0.05)"
    textColor: "{colors.text-ink}"
    rounded: "{rounded.lg}"
    height: "44px"
    padding: "0 14px 0 14px"
---

# Design System: Payrole

## Overview

**Creative North Star: "La Sala de Máquinas del Tesoro"**

Payrole is a dark treasury cockpit: a near-black control room where money data reads instantly and the future is never hidden. Every surface is a pane of tinted glass floating over the ground — low-opacity white panels with hairline borders and a soft blur that keeps the page from feeling like a flat slab — but glass is a material, not a decoration: panels stay quiet, and the one moment it earns extra attention is the payment flash, when a pending payment resolves into green.

The palette is intentionally limited: violet is the brand and the primary action; emerald is money in, rose is money out, amber is anything brewing; sky appears only where a third informant is needed (processing states, PayPal). Color is spent on meaning, not decoration, and money numerals are always tabular so a flowing balance can be compared digit by digit.

**Key Characteristics:**
- Near-black slate ground (#0a0e17) with tinted-glass surfaces and hairline layers.
- Space Grotesk for display and numerals, Inter for UI; every money figure is tabular.
- Emerald / rose / violet meaning system held to a strict traffic-light discipline.
- One authored motion moment per page state change (the pay flash) plus staggered entrances.
- Density of a cockpit: balances, rates and due-dates first; chrome recedes.

## Colors

A restrained palette on a near-black field: violet brand, emerald/rose meaning accents for money direction, amber for attention. Color at page scale, never confetti.

### Primary
- **Electric Violet** (#8b5cf6): brand, primary action, active nav, live ticker links. Used in fills (buttons), on small plates, and as the ambient auth glow. Never a background wash over text.

### Tertiary (meaning roles)
- **Mint Income** (#34d399): every incoming number, income chips, "pagado" flashes, positive rates.
- **Rose Outflow** (#fb7185): every outgoing number, expense chips, negative rates, overdue reminders.
- **Amber Attention** (#fbbf24): pending statuses, upcoming pay boards, "próximos" counters.
- **Sky Information** (#38bdf8): processing states and PayPal accents (the only third voice).

### Neutral
- **Ground** (#0a0e17): page field, applied to body; the darkest value in the system.
- **Surface** (rgba(255,255,255,0.05) on ground): every glass panel; hover raises to 0.07.
- **Ink** (#e8ecf4): primary text. **Mote** (#96a2b8): secondary text. **Faint** (#808ba4): tertiary text — the floor; do not go darker or AA fails on ground.
- **Line** (rgba(255,255,255,0.08)): all hairlines and dividers; borders never exceed this opacity except on active/branded elements.

### Named Rules
**The Direction Rule.** Emerald always means money in, rose always means money out, in every context, forever. No decorative use of either.
**The One Meaning Per Accent Rule.** Amber = brewing, violet = brand. Don't swap their jobs.

## Typography

**Display Font:** Space Grotesk (weights 400–700; fallback Inter, system-ui)
**Body Font:** Inter (400–700; fallback system-ui)
**Numeric Voice:** Space Grotesk with `font-variant-numeric: tabular-nums` and feature `tnum` — applied via the `.numeric` class to every amount, rate and balance.

**Character:** A modern treasury hand: display type carries a slight geometric edge and tight tracking; UI text stays quiet and neutral; numbers are monospaced figures so sums always compare.

### Hierarchy
- **Display** (600, 30px/1.1, −0.02em): page titles ("Resumen de finanzas", section headings). No uppercase transform.
- **Title** (600, 18px, leading-tight): card and modal headings.
- **Body** (400, 14px, 1.5): lists, table cells, descriptions.
- **Label** (600, 11px, uppercase +0.08em): field labels, table headers, stat-plate captions. Don't use as kickers above headings.

### Named Rules
**The Tabular Money Rule.** Any number that can be compared (amounts, balances, rates, totals) is tabular and in Space Grotesk. Italy-serifed systems don't belong in a treasury.
**The No-Flow Rule.** Body text grade: 65–75ch. Numbers displayed at max 28px in plates, 30px in titles.

## Layout

- **Shell:** fixed left rail (260px) on md+; brand, sectioned nav (Panel / Control), user chip bottom. Mobile: sticky header + horizontally scrollable pill nav, rail hidden.
- **Content:** single fluid column, max 1400px, 32–48px horizontal padding; page sections spaced 24–32px apart.
- **Stat plates:** 2-col → 4-col grid from 640px to 1400px; always a same-height row.
- **Midsection:** flow chart (flex-1) + upcoming board (400px) from xl; stacked below.
- **Charts:** full-bleed into panel with 12px tick labels; axis lines removed, only hairline series divider.
- **Rhythm:** 8px spacing base; fields in a 2-col grid at ≥480px; rows 44px minimum; headings get more space above than below.

## Elevation & Depth

Depth is tonal layering, not stacking shadows: ground → surface (4–6% white) → surface-strong (7%); hairlines carry the separation, blur (14–18px) carries the material feel. Two soft shadows exist and are always ambient: `.glass-frame` on modal/dialog shells (0 18px 38px −18px rgba(0,0,0,0.7)) and a lift for panels' hover (0 12px 28px −14px rgba(0,0,0,0.6)). No hard offsets, no halos.

### Named Rules
**The One Plane Rule.** Declare elevation once per element: either a hairline border or a shadow, never both heavy together. Panels at rest: border + ambient glass; raised elements: slightly stronger surface, no new border.

## Shapes

Form language is "soft glass chrome": rounded rects everywhere at a narrow band — 10px small controls, 12px buttons/inputs, 16px panels; pills reserved for small chips/badges and mobile nav. Borders are hairline by default (1px, 8% white). Cards never nest inside cards: a glass panel is a leaf container, not a wrapper.

## Components

### Buttons
- **Shape:** rounded 12px, 40px height (sm 32px, lg 48px), gap 8px between icon/text.
- **Primary:** violet fill on white text — hover 600→500 stepping; focus-visible = 2px violet ring, offset 2px.
- **Emerald:** green fill, dark-green text — reserved for "Pagar ahora"/"Hecho" (money-out actions).
- **Ghost:** 5% white fill, hairline border, ink text — hover +5%. **Danger ghost:** rose-text on rose-10% hover.
- **Loading:** 45% opacity + spinner; never shrinks. Active state: scale 0.98.

### Chips / Badges
- **Style:** 999px pill, 11px semibold label, tinted fill + matching 25%-opacity border per meaning (emerald/rose/amber/violet/sky). Neutral: 5% white fill.

### Cards / Containers
- **Corner:** 16px. **Background:** 5% white surface + 1px hairline + 14px blur. **Shadow:** ambient lift on hover only. **Padding:** 20–24px. Stat plates: caption up, icon chip right, 28px tabular figure, tiny footer note.

### Inputs / Fields
- **Style:** 44px height, 12px radius, 5% white fill, hairline border, 14px ink text. **Hover:** border 14%. **Focus:** violet border + violet-5% fill + 2px outside ring; caret violet; placeholder = faint. **Error:** rose message text 12px below field.

### Navigation
- **Rail:** 10px radius, 44px rows, 13px medium text. Active: violet-15% tint + violet-25% border + violet-200 text; inactive: mote text 5% white hover. Section labels: 10px uppercase +0.18em, faint.
- **Mobile:** sticky pills, same meaning states.

### Signature Component — Upcoming Payments Board
Rows of 44–52px: an icon tile (violet = service, sky = payment, rose = overdue reminder), label + due date + amount, and an action button (emerald "Pagar", accent-colored for overdue). When a payment resolves, the row flashes — background pulsing to emerald and back once (1.1s) — then is re-fetched out. This is the app's single authored motion moment.

## Do's and Don'ts

### Do:
- **Do** spend emerald/rose only on money direction; violet only on brand/actions; amber only on brewing.
- **Do** use tabular Space Grotesk numerals for every comparable figure.
- **Do** keep hairlines at ≤8% white and borders 1px.
- **Do** put money numbers at 28px max, labels at 11px max.
- **Do** let empty states, hover states and loading states exist on every list and action.

### Don't:
- **Don't** put violet/emerald/rose as decorations — they mean things.
- **Don't** use glass blur on content-bearing text or as a background wash behind dense text.
- **Don't** nest cards inside cards.
- **Don't** use uppercase kickers above headings.
- **Don't** use gradient text, hard offset shadows, or glyph icons (emojis) in place of the lucide stroke set.
- **Don't** drop text below #808ba4 on the ground — contrast is the system's floor.
- **Don't** add a second accent for "variety": sky is already the third voice and it's only for information.
