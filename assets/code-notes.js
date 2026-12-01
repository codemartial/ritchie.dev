// Shows a note on a line of a code window when the line is hovered with a
// mouse, or tapped (see "Notes on the lines of a code window" in site.css).
//
// The notes are an ordered list after the code window, <ol class="code-notes"
// data-for="FILE">, in which each item's value is the number of the line it
// is about. The list is visually hidden, so that a screen reader reads the
// notes after the code. Each line that has a note is marked with the class
// has-note, and one tooltip element, appended to the body, shows the note of
// the hovered or tapped line below that line, starting where the line's
// text starts, or above the line when there is no room below. The tooltip is hidden when the pointer leaves the line, when
// the page or the code scrolls, when the window is resized, on Escape, and
// on a tap elsewhere.
(() => {
  const notes = new Map();
  const codes = [];
  for (const list of document.querySelectorAll("ol.code-notes[data-for]")) {
    const code = document.querySelector(`code[data-file="${CSS.escape(list.dataset.for)}"]`);
    if (!code) continue;
    codes.push(code);
    const lines = code.querySelectorAll(":scope > .giallo-l");
    for (const item of list.children) {
      const line = lines[item.value - 1];
      if (!line) continue;
      line.classList.add("has-note");
      notes.set(line, item);
    }
  }
  if (notes.size === 0) return;

  const GAP = 6;
  const EDGE = 8;
  const tip = document.createElement("div");
  tip.className = "code-note";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);
  let current = null;

  const hide = () => {
    if (!current) return;
    current.removeAttribute("data-noted");
    current = null;
    tip.hidden = true;
  };

  const show = (line) => {
    if (line === current) return;
    hide();
    current = line;
    line.setAttribute("data-noted", "");
    tip.innerHTML = notes.get(line).innerHTML;
    tip.hidden = false;
    const box = line.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const left = Math.max(EDGE, Math.min(box.left, window.innerWidth - width - EDGE));
    const below = box.bottom + GAP;
    const top = below + height <= window.innerHeight - EDGE ? below : box.top - GAP - height;
    tip.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
  };

  const lineAt = (target) => target instanceof Element ? target.closest(".has-note") : null;

  for (const code of codes) {
    code.addEventListener("pointerover", (event) => {
      if (event.pointerType !== "mouse") return;
      const line = lineAt(event.target);
      if (line) show(line);
      else hide();
    });
    code.addEventListener("pointerleave", hide);
  }
  // A mouse shows notes by hovering, so only a tap or a pen's press
  // toggles a note.
  document.addEventListener("click", (event) => {
    if (event.pointerType === "mouse") return;
    const line = lineAt(event.target);
    if (line && line !== current) show(line);
    else hide();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  });
  // Scrolling the page or the code moves the line away from the tooltip,
  // which is fixed in the window. A scroll event does not bubble, so it is
  // caught on its way down.
  window.addEventListener("scroll", hide, { passive: true, capture: true });
  window.addEventListener("resize", hide);
})();
