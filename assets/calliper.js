// Replaces the page's scrollbar with a digital vernier calliper.
//
// The calliper (see "The page's scrollbar is a digital calliper" in
// site.css) stands at the right of the window, over the page's content where
// the margin is too narrow for it, with its fixed jaw at the top. The
// sliding head moves down the beam as the page scrolls, so the gap between
// the jaws is the distance scrolled, and the head's display reads how far
// down the page is as a percentage, to two decimal places. Pressing on the
// beam brings the jaw to that point, and dragging the head slides it. Wheel,
// trackpad and keyboard scrolling are untouched. The calliper is out of
// sight until it is wanted: it slides in when the page scrolls or the
// pointer comes over the strip at the right of the window where it stands,
// and slides out 1.2 seconds after the last of these, unless the pointer is
// over it or dragging it then. The calliper is hidden from assistive
// technology, because it repeats what scrolling already gives.
//
// It is only used with a mouse or trackpad; with touch the native scrollbar
// stays. The script runs straight after the header, so the scrollbar is gone
// before the page is first painted and the page does not shift.
(() => {
  const suitable = window.matchMedia("(pointer: fine)");
  const root = document.documentElement;
  const header = document.querySelector(".site-header");

  const part = (name, parent) => {
    const element = document.createElement("div");
    element.className = name;
    parent.append(element);
    return element;
  };
  const calliper = part("calliper", document.body);
  calliper.setAttribute("aria-hidden", "true");
  const beam = part("calliper-beam", calliper);
  part("calliper-jaw", part("calliper-fixed", calliper));
  const head = part("calliper-head", calliper);
  part("calliper-slide", head);
  const body = part("calliper-body", head);
  const lcd = part("calliper-lcd", body);
  part("calliper-button", body);
  part("calliper-roller", head);
  const readout = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  readout.setAttribute("class", "calliper-readout");
  readout.setAttribute("viewBox", "0 -0.5 81 19");
  lcd.append(readout);

  // Seven-segment digits, each in a 10 by 18 cell with segments 2 units
  // thick, slanted as on a liquid-crystal display.
  const T = 2;
  const GAP = 0.35;
  const across = (x0, x1, y) =>
    [[x0, y], [x0 + T / 2, y - T / 2], [x1 - T / 2, y - T / 2], [x1, y], [x1 - T / 2, y + T / 2], [x0 + T / 2, y + T / 2]];
  const down = (x, y0, y1) =>
    [[x, y0], [x + T / 2, y0 + T / 2], [x + T / 2, y1 - T / 2], [x, y1], [x - T / 2, y1 - T / 2], [x - T / 2, y0 + T / 2]];
  const segments = {
    a: across(1 + GAP, 9 - GAP, 1),
    b: down(9, 1 + GAP, 9 - GAP),
    c: down(9, 9 + GAP, 17 - GAP),
    d: across(1 + GAP, 9 - GAP, 17),
    e: down(1, 9 + GAP, 17 - GAP),
    f: down(1, 1 + GAP, 9 - GAP),
    g: across(1 + GAP, 9 - GAP, 9),
  };
  const lit = {
    0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg",
    5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg",
  };
  // Five cells 13 units apart, with 4 more after the third to make room for
  // the decimal point, and a small per cent sign. Every cell holds all
  // seven segments, built once; a new reading only shows and hides them.
  const cell = (i) => i * 13 + 2 + (i >= 3 ? 4 : 0);
  let markup = "";
  for (let i = 0; i < 5; i++) {
    markup += `<g class="calliper-digit" transform="translate(${cell(i)} 0) skewX(-6)">`;
    for (const points of Object.values(segments)) {
      markup += `<polygon points="${points.map((p) => p.join(",")).join(" ")}" visibility="hidden"/>`;
    }
    markup += "</g>";
  }
  readout.innerHTML =
    markup +
    '<circle cx="39.7" cy="17" r="1.1"/>' +
    '<g transform="translate(70 7.5)" stroke-width="1.1" fill="none">' +
    '<circle cx="1.6" cy="2" r="1.3"/><circle cx="7.4" cy="8.5" r="1.3"/><path d="M0.5 10 8.5 0.5"/></g>';
  const names = Object.keys(segments);
  const cells = [...readout.querySelectorAll(".calliper-digit")].map((g) => [...g.children]);
  let shown = "     ";
  const show = (percent) => {
    const digits = percent.toFixed(2).replace(".", "").padStart(5, " ");
    for (let i = 0; i < 5; i++) {
      if (digits[i] === shown[i]) continue;
      const on = lit[digits[i]] ?? "";
      cells[i].forEach((segment, k) => {
        segment.setAttribute("visibility", on.includes(names[k]) ? "visible" : "hidden");
      });
    }
    shown = digits;
  };

  const maxScroll = () => root.scrollHeight - window.innerHeight;
  // The jaw and head sizes are set in site.css. layout() measures them, the
  // distance the head can travel and the page's scroll range, so that a
  // frame of scrolling does not read layout.
  let jaw = 0;
  let headLength = 0;
  let travel = 1;
  let max = 0;

  // Called once per frame while the page scrolls. It moves the head with a
  // translation, which needs no layout, and changes only the segments of the
  // readout whose digits change.
  let frame = 0;
  let scrolled = false;
  const update = () => {
    frame = 0;
    const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    const at = progress * travel;
    head.style.translate = `0 ${at.toFixed(1)}px`;
    show(progress * 100);
    if (scrolled) {
      scrolled = false;
      wake();
    }
  };
  const scheduleUpdate = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };

  const layout = () => {
    max = maxScroll();
    const active = suitable.matches && max > 0;
    root.classList.toggle("has-calliper", suitable.matches);
    calliper.hidden = !active;
    if (header) root.style.setProperty("--header-h", `${header.offsetHeight}px`);
    if (active) {
      const style = getComputedStyle(calliper);
      jaw = parseFloat(style.getPropertyValue("--jaw"));
      headLength = parseFloat(style.getPropertyValue("--head"));
      edge = calliper.offsetWidth + (parseFloat(style.right) || 0);
      const box = calliper.getBoundingClientRect();
      stripTop = box.top;
      stripBottom = box.bottom;
      travel = Math.max(1, calliper.clientHeight - jaw - headLength);
      update();
    }
  };

  // Moves the head's jaw to the pointer, less `grab`, the distance from the
  // jaw to where the head was taken hold of.
  let grab = 0;
  const slideTo = (event) => {
    const box = calliper.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (event.clientY - box.top - jaw - grab) / travel));
    window.scrollTo({ top: at * max, behavior: "instant" });
  };
  const follow = (element) => {
    element.addEventListener("pointermove", (event) => {
      if (element.hasPointerCapture(event.pointerId)) slideTo(event);
    });
  };
  beam.addEventListener("pointerdown", (event) => {
    beam.setPointerCapture(event.pointerId);
    grab = 0;
    slideTo(event);
    event.preventDefault();
  });
  head.addEventListener("pointerdown", (event) => {
    head.setPointerCapture(event.pointerId);
    grab = event.clientY - head.getBoundingClientRect().top;
    event.preventDefault();
  });
  follow(beam);
  follow(head);

  // Sliding in and out. The slide itself is a transition in site.css.
  const IDLE = 1200; // milliseconds without use before it slides out
  // The strip at the right of the window that brings it in: as wide as
  // the calliper and its gap from the window's edge, and as tall as the
  // calliper, which stands below the header. layout() measures it. Controls
  // outside it, such as the playground's topology grip, do not bring it in.
  let edge = 0;
  let stripTop = 0;
  let stripBottom = Infinity;
  let hovered = false;
  let dragging = false;
  let idle = 0;
  const wake = () => {
    if (!calliper.classList.contains("is-in")) calliper.classList.add("is-in");
    window.clearTimeout(idle);
    if (!hovered && !dragging) {
      idle = window.setTimeout(() => calliper.classList.remove("is-in"), IDLE);
    }
  };
  calliper.addEventListener("pointerenter", () => {
    hovered = true;
    wake();
  });
  calliper.addEventListener("pointerleave", () => {
    hovered = false;
    wake();
  });
  for (const handle of [beam, head]) {
    handle.addEventListener("gotpointercapture", () => {
      dragging = true;
    });
    handle.addEventListener("lostpointercapture", () => {
      dragging = false;
      wake();
    });
  }
  window.addEventListener("pointermove", (event) => {
    if (
      event.pointerType !== "touch" &&
      event.clientX >= window.innerWidth - edge &&
      event.clientY >= stripTop &&
      event.clientY <= stripBottom
    ) {
      wake();
    }
  }, { passive: true });

  window.addEventListener("scroll", () => {
    if (calliper.hidden) return;
    scrolled = true;
    scheduleUpdate();
  }, { passive: true });
  window.addEventListener("resize", layout);
  suitable.addEventListener("change", layout);
  // The page's height settles as the rest of it loads, its fonts arrive and
  // its images take their size.
  new ResizeObserver(layout).observe(document.body);
  document.fonts?.ready.then(layout);
  layout();
})();
