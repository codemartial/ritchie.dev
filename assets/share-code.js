// Copies a link to the program in a code window that has a Run key, when its
// link key is pressed: a link that opens the program in the playground.
//
// The link holds the program itself, so no server stores it:
//
//   /playground/#file=NAME&code=SOURCE
//
// where SOURCE is the program compressed with raw DEFLATE and written in
// URL-safe base64. Browsers do not send the part of an address after the "#"
// to the server, and base.html tells Umami's script to leave it out of its
// reports. playground/app.js reads the link with ritchieShare.read.
//
// The key copies the link. For 1.2 seconds afterwards the LED on the key is
// lit and the file-name display reads "Link copied". The listeners are on the
// document and serve every key.
(() => {
  const SHOWN = 1200;
  const timers = new WeakMap();

  const pipe = async (bytes, transform) =>
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());

  const link = async (source, file) => {
    const bytes = await pipe(new TextEncoder().encode(source), new CompressionStream("deflate-raw"));
    const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
    const code = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const url = new URL("/playground/", window.location.href);
    url.hash = new URLSearchParams({ ...(file && { file }), code }).toString();
    return url.href;
  };

  // The program in an address's hash: null if the hash holds none. Throws an
  // error if the hash holds a program that cannot be decoded.
  const read = async (hash) => {
    const fields = new URLSearchParams(hash.replace(/^#/, ""));
    const code = fields.get("code");
    if (!code) return null;
    const binary = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = await pipe(
      Uint8Array.from(binary, (character) => character.charCodeAt(0)),
      new DecompressionStream("deflate-raw"),
    );
    return {
      source: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      file: fields.get("file") || "shared.ri",
    };
  };

  window.ritchieShare = { link, read };

  const programOf = (frame) => {
    const editor = frame.querySelector("textarea");
    return {
      source: editor ? editor.value : window.ritchieProgram(frame),
      file: editor
        ? frame.querySelector("select")?.selectedOptions[0]?.textContent
        : frame.querySelector("pre code")?.dataset.file,
    };
  };

  // Where navigator.clipboard is missing (see copy-key.js), Safari copies only
  // in the click's own event handler, but compressing the program takes a
  // moment. So the link is made when the key is pressed down or focused, and
  // is ready when the click comes.
  const links = new WeakMap();
  const prepare = (key) => {
    const { source, file } = programOf(key.closest(".code-window"));
    let made = links.get(key);
    if (made?.source !== source || made.file !== file) {
      made = { source, file, url: null };
      made.promise = link(source, file).then((url) => (made.url = url));
      made.promise.catch(() => {});
      links.set(key, made);
    }
    return made;
  };
  const keyOf = (event) =>
    event.target instanceof Element ? event.target.closest(".code-window .share-code-key") : null;
  for (const type of ["pointerdown", "focusin"]) {
    document.addEventListener(type, (event) => {
      const key = keyOf(event);
      if (key) prepare(key);
    });
  }

  document.addEventListener("click", async (event) => {
    const key = keyOf(event);
    if (!key) return;
    const made = prepare(key);
    try {
      await window.ritchieCopy(made.url ?? made.promise);
    } catch {
      // The browser did not copy the link, so it is shown for copying by hand.
      const url = await made.promise.catch(() => null);
      if (url) window.prompt("Copy this link to the program:", url);
      return;
    }
    const display = key.closest(".code-window").querySelector(".code-window-file");
    key.setAttribute("data-copied", "");
    key.setAttribute("aria-label", "Link copied");
    display?.setAttribute("data-message", "Link copied");
    window.clearTimeout(timers.get(key));
    timers.set(key, window.setTimeout(() => {
      key.removeAttribute("data-copied");
      key.setAttribute("aria-label", "Copy link");
      display?.removeAttribute("data-message");
    }, SHOWN));
  });
})();
