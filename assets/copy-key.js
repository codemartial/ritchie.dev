// Copies a code window's code when its copy key is pressed (see "The keys
// on a code window's title bar" in site.css).
//
// The code is the text of the window's <code>; the line numbers are
// generated content, so they are not part of it. A window that shows only
// part of its program copies the whole program (see ritchieProgram). In the
// playground the code is what is in the editor's <textarea>. Once the code is on the
// clipboard, the LED on the key is lit for 1.2 seconds. A single listener
// on the document serves every key, including keys added later.
(() => {
  const SHOWN = 1200;
  const timers = new WeakMap();

  // The whole program of a code window, which the copy key copies and
  // run-key.js runs. A window may show only part of its program: the page
  // then holds the rest in <script type="text/plain" data-for="FILE">
  // elements whose data-part is "before" or "after".
  window.ritchieProgram = (frame) => {
    const code = frame.querySelector("pre code");
    if (!code) return "";
    const part = (name) => code.dataset.file
      ? document.querySelector(`script[data-for="${CSS.escape(code.dataset.file)}"][data-part="${name}"]`)?.textContent
      : undefined;
    const before = part("before") ?? "";
    const after = part("after");
    return after === undefined ? before + code.textContent : `${before}${code.textContent}\n${after}`;
  };

  // Browsers provide navigator.clipboard only on https pages and localhost, so
  // a preview at a network address copies from a selected field instead.
  // `text` may be a promise, for share-code.js: Safari allows a copy only
  // during the click, so the clipboard is given the promise to wait for.
  const copy = async (text) => {
    if (navigator.clipboard) {
      if (typeof text === "string") return navigator.clipboard.writeText(text);
      const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
      return navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    }
    if (typeof text !== "string") text = await text;
    const focused = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.style.cssText = "position: fixed; top: 0; opacity: 0";
    document.body.append(field);
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    field.remove();
    focused?.focus?.({ preventScroll: true });
    if (!copied) throw new Error("The browser did not copy the code.");
  };
  window.ritchieCopy = copy;

  document.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) return;
    const key = event.target.closest(".copy-key");
    const frame = key?.closest(".code-window");
    if (!frame) return;
    const editor = frame.querySelector("textarea");
    const text = editor ? editor.value : window.ritchieProgram(frame);
    try {
      await copy(text);
    } catch {
      return;
    }
    key.setAttribute("data-copied", "");
    key.setAttribute("aria-label", "Copied");
    window.clearTimeout(timers.get(key));
    timers.set(key, window.setTimeout(() => {
      key.removeAttribute("data-copied");
      key.setAttribute("aria-label", "Copy code");
    }, SHOWN));
  });
})();
