// Copies a code window's code when its copy key is pressed (see "The keys
// at the right of a code window's title bar" in site.css).
//
// The code is the text of the window's <code>; the line numbers are
// generated content, so they are not part of it. In the playground the
// code is what is in the editor's <textarea>. Once the code is on the
// clipboard, the LED on the key is lit for 1.2 seconds. A single listener
// on the document serves every key, including keys added later.
(() => {
  const SHOWN = 1200;
  const timers = new WeakMap();

  document.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) return;
    const key = event.target.closest(".copy-key");
    const frame = key?.closest(".code-window");
    if (!frame) return;
    const editor = frame.querySelector("textarea");
    const text = editor ? editor.value : frame.querySelector("pre code")?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(text);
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
