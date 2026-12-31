/* Liquid Brutal: comportamiento. Sin dependencias.
   Cargar como script externo con el atributo defer.
   API: LiquidBrutal.init(root) · run(btn, tarea) · toast(texto) · refract(el) */
(() => {
  "use strict";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const solidQuery = matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more)");
  const ready = new WeakSet();
  const once = (el) => !ready.has(el) && ready.add(el);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $$ = (root, sel) => [
    ...(root.matches?.(sel) ? [root] : []),
    ...root.querySelectorAll(sel),
  ];

  /* ---------- luz que sigue al puntero + gota al hacer clic ---------- */
  function light(e) {
    const el = e.target.closest?.(".lb-btn, .lb-action__tile, [data-lb-light]");
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--lx", `${e.clientX - r.left}px`);
    el.style.setProperty("--ly", `${e.clientY - r.top}px`);
  }
  function drop(e) {
    const hit = e.target.closest?.(".lb-btn, .lb-action");
    if (!hit || hit.disabled || reducedMotion.matches) return;
    const btn = hit.querySelector(".lb-action__tile") ?? hit;
    const r = btn.getBoundingClientRect();
    const keyboard = e.detail === 0; // Enter/Espacio: sale del centro
    const host = document.createElement("span");
    host.className = "lb-ripple";
    host.setAttribute("aria-hidden", "true");
    const dot = document.createElement("i");
    dot.style.left = `${keyboard ? r.width / 2 : e.clientX - r.left}px`;
    dot.style.top = `${keyboard ? r.height / 2 : e.clientY - r.top}px`;
    host.append(dot);
    btn.append(host);
    setTimeout(() => host.remove(), 650);
  }

  /* ---------- botón asíncrono ---------- */
  let live;
  function announce(text) {
    if (!live) {
      live = document.createElement("div");
      live.setAttribute("role", "status");
      live.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)";
      document.body.append(live);
    }
    live.textContent = text;
  }
  const labelFor = (btn, state) =>
    btn.querySelector(`[data-when="${state}"]`)?.textContent.trim() ||
    btn.querySelector(`[data-when="${state}"] [aria-label]`)?.getAttribute("aria-label") || "";

  /** tarea: función que devuelve una promesa. Si falla muestra "error". */
  async function run(btn, task) {
    if (btn.dataset.state && btn.dataset.state !== "idle") return;
    const width = btn.offsetWidth;
    const height = btn.offsetHeight;
    btn.style.width = `${width}px`;
    btn.offsetWidth; // fija el punto de partida de la transición
    btn.dataset.state = "loading";
    btn.setAttribute("aria-busy", "true");
    btn.setAttribute("aria-disabled", "true"); // no usar disabled: perdería el foco
    btn.style.width = `${height}px`;
    announce(labelFor(btn, "loading") || "Cargando");
    let state = "done";
    let result, error;
    try { result = await task(); } catch (err) { state = "error"; error = err; }
    btn.dataset.state = state;
    btn.style.width = `${width}px`;
    btn.removeAttribute("aria-busy");
    announce(labelFor(btn, state));
    await wait(1800);
    btn.dataset.state = "idle";
    btn.removeAttribute("aria-disabled");
    await wait(550);
    if (btn.dataset.state === "idle") btn.style.width = "";
    if (error) throw error;
    return result;
  }

  /* ---------- control segmentado (radiogroup) ---------- */
  function segmented(seg) {
    if (!once(seg)) return;
    const items = [...seg.querySelectorAll(".lb-seg__item")];
    let drop = seg.querySelector(".lb-seg__drop");
    if (!drop) {
      drop = document.createElement("span");
      drop.className = "lb-seg__drop";
      drop.setAttribute("aria-hidden", "true");
      seg.prepend(drop);
    }
    let index = Math.max(0, items.findIndex((i) => i.getAttribute("aria-checked") === "true"));
    const place = () => {
      const it = items[index];
      drop.style.setProperty("--l", `${it.offsetLeft}px`);
      drop.style.setProperty("--r", `${seg.clientWidth - it.offsetLeft - it.offsetWidth}px`);
    };
    const select = (next, { focus = false, emit = true } = {}) => {
      seg.dataset.dir = next > index ? "right" : next < index ? "left" : "";
      index = next;
      items.forEach((it, i) => {
        it.setAttribute("aria-checked", String(i === index));
        it.tabIndex = i === index ? 0 : -1;
      });
      place();
      if (focus) items[index].focus();
      if (emit) seg.dispatchEvent(new CustomEvent("lb:change", {
        bubbles: true, detail: { index, value: items[index].dataset.value ?? items[index].textContent.trim() },
      }));
    };
    items.forEach((it, i) => {
      it.type = "button";
      it.setAttribute("role", "radio");
      it.addEventListener("click", () => select(i));
      it.addEventListener("keydown", (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        select((i + step + items.length) % items.length, { focus: true });
      });
    });
    seg.setAttribute("role", "radiogroup");
    select(index, { emit: false });
    new ResizeObserver(() => { seg.dataset.dir = ""; place(); }).observe(seg);
    document.fonts?.ready.then(place);
  }

  /* ---------- barra inferior: la gota se puede arrastrar ---------- */
  function tabbar(bar) {
    if (!once(bar)) return;
    const items = [...bar.querySelectorAll(".lb-tab")];
    const drop = document.createElement("span");
    drop.className = "lb-tabbar__drop";
    drop.setAttribute("aria-hidden", "true");
    bar.prepend(drop);
    let index = Math.max(0, items.findIndex((i) => i.getAttribute("aria-current") === "page"));
    const put = (left, width) => {
      drop.style.setProperty("--l", `${left}px`);
      drop.style.setProperty("--r", `${bar.clientWidth - left - width}px`);
    };
    const place = () => put(items[index].offsetLeft, items[index].offsetWidth);
    const select = (next, { snap = true, source = "click" } = {}) => {
      const changed = next !== index;
      bar.dataset.dir = next > index ? "right" : next < index ? "left" : "";
      index = next;
      items.forEach((it, i) => i === index ? it.setAttribute("aria-current", "page") : it.removeAttribute("aria-current"));
      if (snap) place();
      if (changed) bar.dispatchEvent(new CustomEvent("lb:change", {
        bubbles: true, detail: { index, value: items[index].dataset.value, source },
      }));
    };
    items.forEach((it, i) => {
      it.type = "button";
      it.addEventListener("click", () => select(i, { source: "click" }));
    });

    let startX = null, held = false, suppressClick = false;
    const xIn = (e) => e.clientX - bar.getBoundingClientRect().left - bar.clientLeft;
    const nearestIndex = (x) => {
      let best = 0, bestDist = Infinity;
      items.forEach((it, i) => {
        const dist = Math.abs(it.offsetLeft + it.offsetWidth / 2 - x);
        if (dist < bestDist) { bestDist = dist; best = i; }
      });
      return best;
    };
    bar.addEventListener("click", (e) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    bar.addEventListener("pointerdown", (e) => { startX = e.clientX; suppressClick = false; });
    bar.addEventListener("pointermove", (e) => {
      if (startX === null) return;
      if (!held && Math.abs(e.clientX - startX) < 8) return;
      if (!held) { held = true; bar.setPointerCapture(e.pointerId); bar.classList.add("is-held"); }
      const w = items[0].offsetWidth;
      const x = xIn(e);
      put(Math.max(items[0].offsetLeft, Math.min(x - w / 2, items.at(-1).offsetLeft)), w);
      // Al arrastrar sobre otra pestaña se cambia de sección en vivo
      // (el último botón, «Más», se abre al soltar para no cortar el gesto).
      const idx = nearestIndex(x);
      if (idx !== index && idx < items.length - 1) {
        select(idx, { snap: false, source: "drag" });
      }
    });
    const end = (e) => {
      startX = null;
      if (!held) return;
      held = false;
      bar.classList.remove("is-held");
      select(nearestIndex(xIn(e)), { source: "release" });
      // Se marca después de select() para que el clic programático en «Más»
      // (cuando se suelta ahí) no se confunda con el clic residual del arrastre.
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 80);
    };
    bar.addEventListener("pointerup", end);
    bar.addEventListener("pointercancel", end);
    select(index, { snap: true, source: "init" });
    new ResizeObserver(() => { bar.dataset.dir = ""; place(); }).observe(bar);
    document.fonts?.ready.then(place);
  }

  /* ---------- navegación lateral: la gota viaja entre módulos ---------- */
  function sidenav(nav) {
    if (!once(nav)) return;
    const items = [...nav.querySelectorAll(".lb-nav__item")];
    if (!items.length) return;
    const drop = document.createElement("span");
    drop.className = "lb-nav__drop";
    drop.setAttribute("aria-hidden", "true");
    nav.prepend(drop);
    let cur = items.find((i) => i.getAttribute("aria-current") === "page") ?? items[0];
    const place = () => ["Left x", "Top y", "Width w", "Height h"].forEach((p) => {
      const [prop, v] = p.split(" ");
      drop.style.setProperty(`--${v}`, `${cur[`offset${prop}`]}px`);
    });
    items.forEach((it) => it.addEventListener("click", () => {
      cur = it;
      items.forEach((i) => i === it ? i.setAttribute("aria-current", "page") : i.removeAttribute("aria-current"));
      place();
      nav.dispatchEvent(new CustomEvent("lb:change", { bubbles: true, detail: { value: it.dataset.value ?? it.textContent.trim() } }));
    }));
    place();
    new ResizeObserver(place).observe(nav);
    document.fonts?.ready.then(place);
  }

  /* ---------- interruptor ---------- */
  function toggle(sw) {
    if (!once(sw)) return;
    sw.type = "button";
    sw.setAttribute("role", "switch");
    if (!sw.hasAttribute("aria-checked")) sw.setAttribute("aria-checked", "false");
    sw.addEventListener("click", () => {
      const on = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(on));
      sw.dispatchEvent(new CustomEvent("lb:change", { bubbles: true, detail: { checked: on } }));
    });
  }

  /* ---------- botón que se transforma en diálogo ---------- */
  function morph(trigger) {
    if (!once(trigger)) return;
    const dialog = document.getElementById(trigger.dataset.lbOpen);
    if (!dialog) return;
    const can = () => document.startViewTransition && !reducedMotion.matches;
    let busy = false;

    async function swap(from, to, change) {
      if (!can()) { dialog.classList.remove("lb-vt"); change(); return; }
      busy = true;
      dialog.classList.add("lb-vt");
      from.style.viewTransitionName = "lb-morph";
      const t = document.startViewTransition(() => {
        from.style.viewTransitionName = "";
        change();
        to.style.viewTransitionName = "lb-morph";
      });
      try { await t.finished; } finally {
        to.style.viewTransitionName = ""; // si se queda, rompe el backdrop-filter
        busy = false;
      }
    }
    const open = () => !busy && (dialog.lbFrom = trigger) && swap(trigger, dialog, () => dialog.showModal());
    const close = () => !busy && dialog.open &&
      swap(dialog, dialog.lbFrom, () => { dialog.close(); dialog.lbFrom.focus(); });

    trigger.addEventListener("click", open);
    if (!once(dialog)) return; // varios disparadores, un solo juego de escuchas
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    dialog.addEventListener("click", (e) => {
      if (e.target.closest("[data-lb-close]")) return close();
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if (outside) close();
    });
  }

  /* ---------- avisos ---------- */
  function toast(text, ms = 2600) {
    let stack = document.querySelector(".lb-toasts");
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "lb-toasts";
      stack.setAttribute("role", "status");
      document.body.append(stack);
    }
    const t = document.createElement("div");
    t.className = "lb-toast lb-glass";
    t.textContent = text;
    stack.append(t);
    setTimeout(() => {
      t.classList.add("is-leaving");
      setTimeout(() => t.remove(), 240);
    }, ms);
  }

  /* ---------- refracción real (solo Chromium) ----------
     Genera un mapa de desplazamiento del tamaño exacto del elemento:
     centro neutro, borde que curva el fondo como una lente gruesa.
     Safari y Firefox ignoran url() en backdrop-filter: se quedan con blur. */
  const NS = "http://www.w3.org/2000/svg";
  const chromium = () =>
    navigator.userAgentData?.brands?.some((b) => b.brand === "Chromium") ??
    /Chrome\//.test(navigator.userAgent);
  let defs, uid = 0;

  function mapURL(w, h, radius, bezel) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(w, h);
    const r = Math.min(radius, w / 2, h / 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + .5 - w / 2, py = y + .5 - h / 2;
        const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
        let nx = 0, ny = 0, depth;
        if (qx > 0 && qy > 0) {
          const d = Math.hypot(qx, qy) || 1;
          depth = r - d; nx = qx / d; ny = qy / d;
        } else if (qx > qy) { depth = r - qx; nx = 1; }
        else { depth = r - qy; ny = 1; }
        const k = depth < bezel ? (1 - Math.max(depth, 0) / bezel) ** 1.7 : 0;
        const i = (y * w + x) * 4;
        img.data[i] = 128 - Math.sign(px) * nx * k * 127;   // muestrea hacia adentro
        img.data[i + 1] = 128 - Math.sign(py) * ny * k * 127;
        img.data[i + 2] = 128;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  const node = (name, attrs) => {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  function buildFilter(filter, w, h, url, scale, dispersion) {
    filter.replaceChildren();
    filter.append(node("feImage", { href: url, x: 0, y: 0, width: w, height: h, result: "map", preserveAspectRatio: "none" }));
    const channels = [
      ["1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", 1 + dispersion],
      ["0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", 1],
      ["0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0", 1 - dispersion],
    ];
    channels.forEach(([matrix, k], i) => {
      filter.append(
        node("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: scale * k, xChannelSelector: "R", yChannelSelector: "G", result: `d${i}` }),
        node("feColorMatrix", { in: `d${i}`, type: "matrix", values: matrix, result: `c${i}` }),
      );
    });
    filter.append(
      node("feBlend", { in: "c0", in2: "c1", mode: "screen", result: "rg" }),
      node("feBlend", { in: "rg", in2: "c2", mode: "screen" }),
    );
  }

  /** data-lb-refract="40" (fuerza) · data-lb-blur="2" · data-lb-dispersion=".12" */
  function refract(el) {
    if (!chromium() || !once(el)) return;
    if (!defs) {
      const svg = node("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;pointer-events:none" });
      defs = node("defs", {});
      svg.append(defs);
      document.body.append(svg);
    }
    const id = `lb-refract-${++uid}`;
    const filter = node("filter", { id, x: 0, y: 0, width: "100%", height: "100%", "color-interpolation-filters": "sRGB" });
    defs.append(filter);
    let size = "";
    const paint = () => {
      const off = solidQuery.matches || document.documentElement.hasAttribute("data-lb-solid");
      if (off) { el.style.backdropFilter = ""; size = ""; return; }
      const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
      if (!w || !h || size === `${w}x${h}`) return;
      size = `${w}x${h}`;
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const scale = Number(el.dataset.lbRefract) || 36;
      const bezel = Math.min(34, Math.min(w, h) / 2);
      buildFilter(filter, w, h, mapURL(w, h, radius, bezel), scale, Number(el.dataset.lbDispersion ?? .12));
      el.style.backdropFilter = `url(#${id}) blur(${el.dataset.lbBlur ?? 3}px) saturate(170%)`;
    };
    let frame;
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); };
    new ResizeObserver(schedule).observe(el);
    new MutationObserver(schedule).observe(document.documentElement, { attributeFilter: ["data-lb-solid"] });
    solidQuery.addEventListener("change", schedule);
    paint();
  }

  /* ---------- arranque ---------- */
  let delegated = false;
  function init(root = document.documentElement) {
    if (!delegated) {
      delegated = true;
      document.addEventListener("pointermove", light, { passive: true });
      document.addEventListener("pointerdown", light, { passive: true });
      document.addEventListener("click", drop);
    }
    $$(root, ".lb-seg").forEach(segmented);
    $$(root, ".lb-sidebar").forEach(sidenav);
    $$(root, ".lb-switch").forEach(toggle);
    $$(root, ".lb-tabbar").forEach(tabbar);
    $$(root, "[data-lb-open]").forEach(morph);
    $$(root, "[data-lb-refract]").forEach(refract);
  }

  window.LiquidBrutal = { init, run, toast, refract };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init());
  else init();
})();
