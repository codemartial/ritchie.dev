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
// the run's duration. A single listener on the document serves every key.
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
    screen.querySelector(".code-window-output-text").replaceChildren(...lines);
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

  const run = async (key) => {
    const frame = key.closest(".code-window");
    const source = frame.querySelector("pre code")?.textContent ?? "";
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
      const state = result.outcome === "completed"
        ? "completed"
        : result.outcome === "timed_out" || result.outcome === "output_limit" ? "limit" : "failed";
      const ms = Number(result.durationMs) || 0;
      const took = ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
      const output = `${result.stdout}${result.stderr || ""}`;
      show(screen, state, `${LABELS[result.outcome] || result.outcome} · ${took}`, [
        ...(Array.isArray(result.diagnostics) ? result.diagnostics.map(diagnosticLine) : []),
        line(output || "The program produced no output.", "code-window-terminal"),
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
