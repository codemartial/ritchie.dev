// Runs the program in a code window that has a Run key (a fence with
// run=true; see code_windows in templates/components.html) on the
// playground service, as the playground does, and shows what it printed on
// the output screen below the code (see "A code window's output screen" in
// site.css).
//
// While a run is pending the key is held down, the screen is blank and its
// status line reads "Running…". When the run ends, the screen shows the
// compiler's diagnostics, if there are any, and then the program's output,
// coloured by the run's outcome, and the status line shows the outcome and
// the run's duration. teletype.js types the text on the screen. A single listener on the document serves every key.
(() => {
  const LABELS = {
    completed: "Completed",
    rejected: "Source rejected",
    runtime_error: "Runtime error",
    timed_out: "Timed out",
    output_limit: "Output limit reached",
    compiler_failure: "Compiler failure",
  };

  const show = (screen, state, status, lines) => {
    screen.dataset.state = state;
    screen.querySelector(".code-window-output-status").textContent = status;
    const text = screen.querySelector(".code-window-output-text");
    window.ritchieTeletype.stop(text);
    text.replaceChildren(...lines);
    window.ritchieTeletype.type(text, lines);
  };

  const line = (text, className) => {
    const element = document.createElement("div");
    if (className) element.className = className;
    element.textContent = text;
    return element;
  };

  const diagnosticLine = (diagnostic) => {
    const location = diagnostic.location || diagnostic.primary || diagnostic.span || diagnostic;
    const row = location.line || location.start?.line;
    const column = location.column || location.start?.column;
    const where = row ? `${row}:${column || 1}` : "compiler";
    return line(`${where} ${diagnostic.message || diagnostic.text || JSON.stringify(diagnostic)}`, "code-window-diagnostic");
  };

  // A code window that shows only part of its program (see ritchieProgram in
  // copy-key.js) may hold other parts of the page's own, in the same kind of
  // element.
  const part = (frame, name) => {
    const file = frame.querySelector("pre code")?.dataset.file;
    if (!file) return "";
    return document.querySelector(`script[data-for="${CSS.escape(file)}"][data-part="${name}"]`)?.textContent ?? "";
  };

  // The program's output, one row for each line. The page's "calls" element, if
  // it has one, names the call that printed each line as "LINE // CALL", which
  // code-notes.js shows as the line's tooltip. Lines are matched by their text,
  // because concurrent calls can print in any order.
  const outputLines = (frame, output) => {
    const calls = new Map();
    for (const entry of part(frame, "calls").split("\n")) {
      const at = entry.indexOf(" // ");
      if (at < 0) continue;
      const text = entry.slice(0, at);
      calls.set(text, [...(calls.get(text) || []), entry.slice(at + 4)]);
    }
    if (!calls.size) return [line(output, "code-window-terminal")];
    return output.replace(/\n$/, "").split("\n").map((text) => {
      const call = calls.get(text)?.shift();
      if (!call) return line(text || " ", "code-window-terminal");
      const row = line("", "code-window-terminal");
      const hint = document.createElement("span");
      hint.textContent = text;
      hint.className = "code-hint";
      hint.tabIndex = 0;
      hint.dataset.note = call;
      // Makes the line tappable on iOS; see code-notes.js.
      hint.addEventListener("click", () => {});
      hint.setAttribute("aria-description", call);
      row.append(hint);
      return row;
    });
  };

  const run = async (key) => {
    const frame = key.closest(".code-window");
    const source = window.ritchieProgram(frame);
    const screen = frame.querySelector(".code-window-output");
    if (!screen) return;
    const apiUrl = window.RITCHIE_PLAYGROUND_CONFIG?.apiUrl?.replace(/\/$/, "");
    if (!apiUrl) {
      show(screen, "failed", "Service unavailable", [line("The playground service is not configured.")]);
      return;
    }
    key.disabled = true;
    show(screen, "pending", "Running…", []);
    try {
      const response = await fetch(`${apiUrl}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source }),
      });
      if (response.status === 429) throw new Error("The playground is busy. Wait a moment, then run the program again.");
      if (!response.ok) throw new Error(`The playground service returned HTTP ${response.status}.`);
      const result = await response.json().catch(() => null);
      if (!result || typeof result.outcome !== "string" || typeof result.stdout !== "string") {
        throw new Error("The playground service returned a malformed response.");
      }
      // Only the outcome is reported to Umami, never the source or its output.
      window.umami?.track("program-run", { outcome: result.outcome });
      const state = result.outcome === "completed"
        ? "completed"
        : result.outcome === "timed_out" || result.outcome === "output_limit" ? "limit" : "failed";
      const ms = Number(result.durationMs) || 0;
      const took = ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
      const output = `${result.stdout}${result.stderr || ""}`;
      show(screen, state, `${LABELS[result.outcome] || result.outcome} · ${took}`, [
        ...(Array.isArray(result.diagnostics) ? result.diagnostics.map(diagnosticLine) : []),
        ...(output ? outputLines(frame, output) : [line("The program produced no output.", "code-window-terminal")]),
      ]);
    } catch (error) {
      show(screen, "failed", "Service unavailable", [
        line(error instanceof Error ? error.message : "The playground service is unavailable."),
      ]);
    } finally {
      key.disabled = false;
    }
  };

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const key = event.target.closest(".code-run");
    if (key && !key.disabled) run(key);
  });
})();
