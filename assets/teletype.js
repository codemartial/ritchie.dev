// Types text on an output screen at the speed of a terminal on a serial line,
// and keeps the last line in view. run-key.js uses it for the screen of a code
// window, and playground/app.js for the playground's.
//
// The line runs at 1200 baud, which is 120 characters per second. Output that
// would take longer than LONGEST is typed faster, so that it takes that long.
//
//   ritchieTeletype.type(screen, rows)  Types the text that is already in
//       `rows`, which are elements inside `screen`, the element that scrolls.
//       A row is not displayed until typing reaches it.
//   ritchieTeletype.stop(screen)        Shows the rest of the text at once.
//
// The screen follows the text unless the reader scrolls up, and follows it
// again when the reader scrolls back to the end. The screen is marked busy
// while it types, so that a screen reader waits for the whole text. A reader
// who prefers reduced motion gets the text at once.
window.ritchieTeletype = (() => {
  const SPEED = 120; // characters per second
  const LONGEST = 4; // seconds
  const jobs = new WeakMap();

  const atEnd = (screen) => screen.scrollHeight - screen.clientHeight - screen.scrollTop < 4;
  const toEnd = (screen) => { screen.scrollTop = screen.scrollHeight; };

  const stop = (screen) => {
    const job = jobs.get(screen);
    if (!job) return;
    cancelAnimationFrame(job.frame);
    job.advance(Infinity);
    jobs.delete(screen);
    screen.removeAttribute("aria-busy");
  };

  const type = (screen, rows) => {
    stop(screen);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      toEnd(screen);
      return;
    }
    const pieces = [];
    for (const row of rows) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        pieces.push({ row, node, text: node.data });
        node.data = "";
      }
      row.style.display = "none";
    }
    const total = pieces.reduce((sum, piece) => sum + piece.text.length, 0);
    const speed = Math.max(SPEED, total / LONGEST);
    let current = 0; // the piece being typed
    let before = 0; // the characters in the pieces before it

    // Shows the first `count` characters.
    const advance = (count) => {
      while (current < pieces.length) {
        const { row, node, text } = pieces[current];
        row.style.display = "";
        let end = Math.min(text.length, count - before);
        // A character outside the basic plane is two units, typed together.
        if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end += 1;
        if (end > node.length) node.appendData(text.slice(node.length, end));
        if (end < text.length) return;
        before += text.length;
        current += 1;
      }
    };

    const job = { advance, frame: 0 };
    jobs.set(screen, job);
    screen.setAttribute("aria-busy", "true");
    toEnd(screen);
    let start;
    const step = (now) => {
      start ??= now;
      const follow = atEnd(screen);
      advance(Math.floor(((now - start) / 1000) * speed));
      if (follow) toEnd(screen);
      if (current < pieces.length) job.frame = requestAnimationFrame(step);
      else stop(screen);
    };
    job.frame = requestAnimationFrame(step);
  };

  return { type, stop };
})();
