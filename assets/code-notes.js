// Shows a tooltip on a keyword of a code window, or on a line of its output,
// when the mouse is over it or the keyboard focuses it (see "Tooltips on the keywords of a code window" in site.css). A tap also puts the mouse over
// what it lands on, because phones send a page mouse events for a tap. An
// output line, which run-key.js adds, has its tooltip's text in its data-note.
//
// The tooltips are a list after the code window, <ul class="code-notes"
// data-for="FILE">, in which each item's data-term is the text it explains.
// The first place in the code with that text is wrapped in a span of class
// code-hint, which has a dotted underline. The wrapping leaves the code's
// text unchanged, so the copy and Run keys are not affected. The list is
// visually hidden, so that a screen reader reads the tooltips after the code.
// One tooltip element, appended to the body, shows the text below the
// keyword, or above it when there is no room below. It is hidden when the
// mouse or the focus leaves the keyword, when the page or the code scrolls,
// when the window is resized, on Escape, and on a press elsewhere.
(() => {
  const notes = new Map();

  // The first occurrence of term in one piece of text that no hint has
  // taken, wrapped in a span.
  const wrap = (code, term) => {
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.data.indexOf(term);
      if (at < 0 || node.parentElement.closest(".code-hint")) continue;
      const found = node.splitText(at);
      found.splitText(term.length);
      const span = document.createElement("span");
      span.className = "code-hint";
      span.tabIndex = 0;
      found.replaceWith(span);
      span.append(found);
      return span;
    }
    return null;
  };

  for (const list of document.querySelectorAll("ul.code-notes[data-for]")) {
    const code = document.querySelector(`code[data-file="${CSS.escape(list.dataset.for)}"]`);
    if (!code) continue;
    [...list.children].forEach((item, index) => {
      const span = wrap(code, item.dataset.term);
      if (!span) return;
      item.id = `${list.dataset.for}-note-${index}`;
      span.setAttribute("aria-describedby", item.id);
      notes.set(span, item);
      // Safari on iOS sends mouse events for a tap only to an element that
      // listens for a click, so the keyword has a listener that does nothing.
      span.addEventListener("click", () => {});
    });
  }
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

  const show = (hint) => {
    if (hint === current) return;
    hide();
    current = hint;
    hint.setAttribute("data-noted", "");
    if (hint.dataset.note) {
      const call = document.createElement("code");
      call.className = "code-note-call";
      call.textContent = hint.dataset.note;
      tip.replaceChildren(call);
      tip.hidden = false;
      // The " via " clauses are left out when they do not fit on one line.
      if (call.scrollWidth > call.clientWidth) call.textContent = hint.dataset.note.split(" via ")[0];
    } else {
      tip.innerHTML = notes.get(hint).innerHTML;
      tip.hidden = false;
    }
    const box = hint.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const left = Math.max(EDGE, Math.min(box.left, window.innerWidth - width - EDGE));
    const below = box.bottom + GAP;
    const top = below + height <= window.innerHeight - EDGE ? below : box.top - GAP - height;
    tip.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
  };

  const hintAt = (target) => target instanceof Element ? target.closest(".code-hint") : null;

  // The keyword whose tooltip Escape has hidden, until the mouse leaves it.
  let dismissed = null;

  // mousemove is used and not mouseover, because a second tap on a keyword
  // sends only a mousemove. The event's pointerType is not used, because
  // Safari on iOS gives "mouse" for some of a tap's events.
  document.addEventListener("mousemove", (event) => {
    const hint = hintAt(event.target);
    if (hint !== dismissed) dismissed = null;
    if (!hint) hide();
    else if (hint !== dismissed) show(hint);
  });
  document.documentElement.addEventListener("mouseleave", hide);
  // Safari on iOS sends no mouse events for a tap on plain text, so a press
  // hides the tooltip.
  document.addEventListener("pointerdown", (event) => {
    dismissed = null;
    if (!hintAt(event.target)) hide();
  });
  document.addEventListener("focusin", (event) => {
    const hint = hintAt(event.target);
    if (hint?.matches(":focus-visible")) show(hint);
  });
  // A tap on a keyword shows its tooltip before the focus leaves another.
  document.addEventListener("focusout", (event) => {
    if (hintAt(event.target) === current) hide();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    dismissed = current;
    hide();
  });
  // Scrolling the page or the code moves the keyword away from the tooltip,
  // which is fixed in the window. A scroll event does not bubble, so it is
  // caught on its way down.
  window.addEventListener("scroll", hide, { passive: true, capture: true });
  window.addEventListener("resize", hide);
})();
