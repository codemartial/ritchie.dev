// Atlas.embed(host, model, options) draws the map of the modules inside an element of another
// page. It needs index.js, modules.js, embed.css, and modules.css, and no other file.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  // The smallest scale at which the text of the map is legible.
  const LEAST = 0.7;
  const UNITS = ["service", "entity", "stream"], QUERIES = ["view", "query"];

  // `model` is the output of rcmodel or of `rcatlas --json`. `host` needs a width and a height.
  // `options.entry` shows `main` with a line to each element that it uses. `options.least` is the
  // smallest scale of the map, and the map scrolls inside the host when it does not fit at that scale.
  // The result has these members:
  //   element   the element that holds the map
  //   empty     whether the program has no service, entity, stream, view, or query
  //   fit()     fits the map to the current size of the host
  //   remove()  removes the map from the host
  Atlas.embed = (host, model, { entry = false, least = LEAST } = {}) => {
    const { el } = Atlas, ix = Atlas.index(structuredClone(model)), frame = el("div", { class: "atlas-embed" });
    const session = { open: new Set(), plans: new Map() };
    let view = null, chosen = "", drawn = false, removed = false;

    // The first map measures its text before the fonts of the page are present, so it is drawn again with them.
    const awaitFonts = () => {
      const style = getComputedStyle(frame), text = style.getPropertyValue("--text"), mono = style.getPropertyValue("--mono");
      const fonts = [`400 20px ${text}`, `700 20px ${text}`, `400 20px ${mono}`];
      if (fonts.every((f) => document.fonts.check(f))) return;
      Promise.all(fonts.map((f) => document.fonts.load(f))).catch(() => {}).then(() => { drawn = false; fit(); });
    };
    let waits = true;
    // A host without a size, such as one in a hidden tab, gets its map at the first call with a size.
    const fit = () => {
      if (removed || !view.page.clientWidth || !view.page.clientHeight) return;
      if (drawn) return view.fit();
      drawn = true;
      session.plans.clear();
      view.draw();
      if (waits) { waits = false; awaitFonts(); }
    };
    // Shows one module, or all modules when the identifier is empty.
    const show = (focus) => {
      const shared = Atlas.modules.current;
      view = Atlas.modules({ ix, el, state: { focus }, entry, least, session, pick, open: show });
      Atlas.modules.current = shared;
      chosen = "";
      drawn = false;
      frame.replaceChildren(view.page);
      fit();
    };
    // A click selects an element, and a second click ends the selection. A click on the title of a module leads back to all modules.
    const pick = (id) => {
      if (id === view.focus) return show("");
      chosen = chosen === id ? "" : id;
      view.select(chosen, 0);
    };

    host.append(frame);
    show("");
    return {
      element: frame,
      empty: !ix.model.units.some((u) => UNITS.includes(u.kind)) && !ix.model.routines.some((r) => QUERIES.includes(r.kind)),
      fit,
      remove() { removed = true; frame.remove(); },
    };
  };
})();
