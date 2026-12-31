// The browser playground (see "The playground is one appliance" in
// static/assets/playground.css): an editor that highlights Ritchie as the
// site's code windows do, a Run key that sends the source to the
// playground service, a screen for the program's output, coloured by the
// run's outcome, and a sheet of glass, with the program's topology drawn
// on it, that slides over the editor when a run finds services.
const source = document.querySelector("#source");
const sourceCode = document.querySelector("#source-code");
const sourceStack = document.querySelector(".playground-stack");
const examplePicker = document.querySelector("#examples");
const runButton = document.querySelector("#run");
const outputScreen = document.querySelector(".playground-output");
const outputText = document.querySelector(".playground-output-text");
const outcome = document.querySelector("#outcome");
const duration = document.querySelector("#duration");
const terminal = document.querySelector("#terminal");
const diagnostics = document.querySelector("#diagnostics");
const revision = document.querySelector("#revision");
const topologyCanvas = document.querySelector("#topology-canvas");
const topologySummary = document.querySelector("#topology-summary");
const topologyGlass = document.querySelector(".topology-glass");
const topologyGrip = document.querySelector(".topology-grip");

// The topology glass (see "The topology is drawn on a sheet of glass" in
// static/assets/playground.css) is "peek", pushed back so that only its
// grip shows, until a run finds services, and then "out", over the editor.
// Pressing the grip moves it between "out" and "peek", and Escape pushes
// it back.
function setGlass(state) {
  topologyGlass.dataset.state = state;
  topologyGrip.setAttribute("aria-expanded", String(state === "out"));
  topologyGrip.setAttribute("aria-label", state === "out" ? "Hide topology" : "Show topology");
}
topologyGrip.addEventListener("click", () => {
  setGlass(topologyGlass.dataset.state === "out" ? "peek" : "out");
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && topologyGlass.dataset.state === "out") setGlass("peek");
});
// The highlighted lines last rendered, as markup, and the error spans of
// the last run, which are cleared when the source changes.
let renderedLines = [];
let errorSpans = [];
// The number of the latest run. A response to an earlier one is dropped.
let latestRun = 0;
// Whether the topology glass is to be emptied when it has slid back (see
// clearTopology).
let emptyWhenBack = false;
// The map on the glass, which is fitted again when the glass changes size.
let topologyMap = null;
new ResizeObserver(() => topologyMap?.fit()).observe(topologyCanvas);
const lineTemplate = document.createElement("template");

for (const example of examples) {
  examplePicker.append(new Option(`${example.id}.ri`, example.id));
}
// The program that the page's address holds, if it is a link made by a share
// key (see static/assets/share-code.js), and its entry in the picker.
let sharedProgram = null;
const sharedOption = new Option("", "");
// The file name shown once the program in the editor no longer has the
// interface of the one chosen in the picker (see nameProgram), the entry
// chosen, and its interface.
const CUSTOM_NAME = "custom.ri";
const customOption = new Option(CUSTOM_NAME, "");
let chosenOption = null;
let chosenInterface = null;
const requestedExample = new URLSearchParams(window.location.search).get("example");
const initialExample = examples.find((example) => example.id === requestedExample) || examples[0];
setGlass("peek");
emptyTopology();
openAddress();
window.addEventListener("hashchange", openAddress);

examplePicker.addEventListener("change", () => {
  if (sharedOption.selected) {
    updateUrl(null, sharedProgram.hash);
    showProgram(sharedProgram.source);
    return;
  }
  const selectedExample = examples.find((example) => example.id === examplePicker.value);
  if (!selectedExample) return;
  updateUrl(selectedExample.id, "");
  showProgram(selectedExample.source);
});
source.addEventListener("input", () => {
  errorSpans = [];
  renderSource();
  nameProgram();
});
source.addEventListener("keydown", handleEditorKeydown);

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    run();
  }
});
runButton.addEventListener("click", run);

// Shows the program that the page's address holds, or else, when the page
// opens, the example that it names. A shared program is not run until the
// visitor runs it.
async function openAddress() {
  const hash = window.location.hash;
  let shared = null;
  let unreadable = false;
  try {
    shared = await window.ritchieShare.read(hash);
  } catch {
    unreadable = true;
  }
  if (hash !== window.location.hash) return;
  if (shared) {
    sharedProgram = { ...shared, hash };
    sharedOption.textContent = shared.file;
    examplePicker.prepend(sharedOption);
    sharedOption.selected = true;
    showProgram(shared.source);
  } else if (renderedLines.length === 0) {
    examplePicker.value = initialExample.id;
    showProgram(initialExample.source);
  }
  if (unreadable) showFailure("Link not readable", "The program in this link could not be read. The link may be incomplete.");
}

// Puts a program in the editor, in place of the one there and its output.
function showProgram(text) {
  if (chosenOption) refreshName();
  chosenOption = examplePicker.selectedOptions[0];
  chosenInterface = RitchieInterface.read(text);
  customOption.remove();
  source.value = text;
  resetOutput();
  renderSource();
  source.setSelectionRange(0, 0);
  source.closest("pre").scrollTo(0, 0);
}

// Shows custom.ri as the file name while the program's interface (see
// playground/interface.js) differs from that of the program chosen in the
// picker, and the chosen program's name while it does not. The name stays as
// it is while the program cannot be read, such as before a bracket is closed.
// custom.ri is an entry of its own in the picker, so choosing the original
// again brings back its source.
function nameProgram() {
  const current = RitchieInterface.read(source.value);
  if (current === null || chosenOption.textContent === CUSTOM_NAME) return;
  const custom = current !== chosenInterface;
  if (custom === customOption.isConnected) return;
  if (custom) {
    examplePicker.prepend(customOption);
    customOption.selected = true;
  } else {
    chosenOption.selected = true;
    customOption.remove();
  }
  refreshName();
}

// Redraws the file-name display as an LCD does when its contents change:
// the old name goes at once and the new one is drawn from the top row of
// pixels to the bottom one, in 30 ms.
function refreshName() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  examplePicker.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0)" }], 30);
}

function updateUrl(exampleId, hash) {
  const url = new URL(window.location.href);
  if (exampleId) url.searchParams.set("example", exampleId);
  else url.searchParams.delete("example");
  url.hash = hash;
  window.history.replaceState(window.history.state, "", url);
}

// The highlighted source. Each line is a .giallo-l element holding one
// span per token, as in a code block Zola highlights, plus the error marks
// of the last run. A change to the source rebuilds only the lines from the
// first changed line to the last: the lines before and after it whose
// markup is unchanged are kept.
function renderSource() {
  const lines = RitchieHighlight.tokenize(source.value);
  const markup = lines.map((tokens, index) => lineMarkup(tokens, errorSpans.filter((span) => span.line === index + 1)));
  let first = 0;
  while (first < markup.length && first < renderedLines.length && markup[first] === renderedLines[first]) first += 1;
  let endNew = markup.length;
  let endOld = renderedLines.length;
  while (endNew > first && endOld > first && markup[endNew - 1] === renderedLines[endOld - 1]) {
    endNew -= 1;
    endOld -= 1;
  }
  const children = sourceCode.children;
  for (let index = endOld - 1; index >= first; index -= 1) children[index].remove();
  lineTemplate.innerHTML = markup.slice(first, endNew).join("");
  sourceCode.insertBefore(lineTemplate.content, children[first] || null);
  renderedLines = markup;
  sourceStack.style.setProperty("--digits", String(Math.max(2, String(lines.length).length)));
}

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// One line's markup. `spans` are the line's error spans; the tokens are cut
// where a span starts and ends, so that the span's text can be underlined.
function lineMarkup(tokens, spans) {
  const ranges = spans
    .map((span) => ({ start: span.start - 1, end: Math.max(span.start, span.end - 1) }))
    .sort((a, b) => a.start - b.start);
  let html = "";
  let column = 0;
  for (const [text, style] of tokens) {
    let offset = 0;
    while (offset < text.length) {
      const at = column + offset;
      const inside = ranges.find((range) => range.start <= at && at < range.end);
      const next = inside
        ? inside.end
        : Math.min(...ranges.filter((range) => range.start > at).map((range) => range.start), Infinity);
      const length = Math.min(text.length - offset, next - at);
      const piece = escapeHtml(text.slice(offset, offset + length));
      const attributes = `${style ? ` style="${style}"` : ""}${inside ? ' class="source-error-span"' : ""}`;
      html += `<span${attributes}>${piece}</span>`;
      offset += length;
    }
    column += text.length;
  }
  // A span past the end of the line (a missing token at the end) is shown
  // as an underlined space.
  if (ranges.some((range) => range.start >= column)) html += '<span class="source-error-span"> </span>';
  return `<span class="giallo-l${ranges.length ? " error-line" : ""}">${html}</span>`;
}

async function run() {
  if (runButton.disabled) return;
  const apiUrl = window.RITCHIE_PLAYGROUND_CONFIG?.apiUrl?.replace(/\/$/, "");
  if (!apiUrl) {
    showServiceError("The playground API has not been configured. Copy web/config.js.example to web/config.js and set apiUrl.");
    return;
  }
  latestRun += 1;
  const thisRun = latestRun;
  setPending(true);
  clearRun();
  try {
    const response = await fetch(`${apiUrl}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: source.value }),
    });
    if (response.status === 429) {
      throw new Error("The playground is busy. Wait a moment, then run the program again.");
    }
    if (!response.ok) {
      throw new Error(`The playground service returned HTTP ${response.status}.`);
    }
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("The playground service returned a malformed response.");
    }
    if (!validResult(result)) {
      throw new Error("The playground service returned a malformed response.");
    }
    // Only the outcome is reported to Umami, never the source or its output.
    window.umami?.track("program-run", { outcome: result.outcome });
    if (thisRun === latestRun) renderResult(result);
  } catch (error) {
    if (thisRun === latestRun) showServiceError(error instanceof Error ? error.message : "The playground service is unavailable.");
  } finally {
    if (thisRun === latestRun) setPending(false);
  }
}

function validResult(value) {
  return value && typeof value.outcome === "string" &&
    typeof value.exitCode === "number" && typeof value.stdout === "string" &&
    typeof value.stderr === "string" && Array.isArray(value.diagnostics) &&
    typeof value.durationMs === "number" && typeof value.compilerRevision === "string" &&
    (value.model === undefined || (value.model.version === 1 && Array.isArray(value.model.units)));
}

function renderResult(result) {
  const labels = {
    completed: "Completed",
    rejected: "Source rejected",
    runtime_error: "Runtime error",
    timed_out: "Timed out",
    output_limit: "Output limit reached",
    compiler_failure: "Compiler failure",
  };
  outcome.textContent = labels[result.outcome] || result.outcome;
  outputScreen.dataset.state = result.outcome === "completed"
    ? "completed"
    : result.outcome === "timed_out" || result.outcome === "output_limit" ? "limit" : "failed";
  duration.textContent = result.durationMs < 1000
    ? `${Math.round(result.durationMs)} ms`
    : `${(result.durationMs / 1000).toFixed(1)} s`;
  revision.textContent = `Compiler ${result.compilerRevision.slice(0, 7)}`;
  const output = `${result.stdout}${result.stderr}`;
  terminal.textContent = output || "The program produced no output.";
  renderDiagnostics(result.diagnostics);
  typeOutput();
  markErrors(result.diagnostics.map(diagnosticSpan).filter(Boolean));
  renderTopology(result.model);
}

// Draws the program's model as a map on the glass and brings the glass out.
// The map is ritchie-explorer's (scripts/sync-atlas.sh copies it into
// static/assets/atlas/). The glass was pushed back and emptied when the run
// started, so a run that finds no units leaves it pushed back and empty.
function renderTopology(model) {
  emptyTopology();
  if (!model) return;
  const map = Atlas.embed(topologyCanvas, model, { entry: true });
  if (map.empty) {
    map.remove();
    return;
  }
  topologyMap = map;
  topologySummary.hidden = true;
  // A map that is too wide for the glass widens it (see .topology-glass).
  const page = map.element.firstElementChild;
  const excess = page.scrollWidth - page.clientWidth;
  if (excess > 0) {
    topologyGlass.style.setProperty("--map-width", `${topologyGlass.offsetWidth + excess}px`);
    map.fit();
  }
  setGlass("out");
}

// Pushes the glass back and takes the drawing off it once the glass is
// back, so that the drawing does not vanish while it is in view: at once
// if the glass is not moving, or else when its slide ends. A run that finds
// services before then draws on the glass instead. The empty glass carries
// a note saying what it is for.
function emptyTopology() {
  emptyWhenBack = false;
  topologyMap?.remove();
  topologyMap = null;
  topologyGlass.style.removeProperty("--map-width");
  topologySummary.hidden = false;
  topologySummary.textContent = "Run a program that declares services, entities, views or streams to see how they connect.";
}
function clearTopology() {
  setGlass("peek");
  if (topologyGlass.getAnimations().length === 0) emptyTopology();
  else emptyWhenBack = true;
}
topologyGlass.addEventListener("transitionend", (event) => {
  if (event.target === topologyGlass && emptyWhenBack && topologyGlass.dataset.state === "peek") emptyTopology();
});

function renderDiagnostics(items) {
  diagnostics.hidden = items.length === 0;
  for (const diagnostic of items) {
    const row = document.createElement("div");
    row.className = "diagnostic";
    const location = diagnostic.location || diagnostic.primary || diagnostic.span || diagnostic;
    const line = location.line || location.start?.line;
    const column = location.column || location.start?.column;
    const where = line ? `${line}:${column || 1}` : "compiler";
    const label = document.createElement("strong");
    label.textContent = where;
    const message = document.createElement("span");
    message.textContent = diagnostic.message || diagnostic.text || JSON.stringify(diagnostic);
    row.append(label, message);
    diagnostics.append(row);
  }
}

function handleEditorKeydown(event) {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();

  const indentation = "  ";
  const value = source.value;
  const start = source.selectionStart;
  const end = source.selectionEnd;

  if (!event.shiftKey && start === end) {
    source.setRangeText(indentation, start, end, "end");
    source.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }

  const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const selectedEnd = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const followingNewline = value.indexOf("\n", selectedEnd);
  const lineEnd = followingNewline === -1 ? value.length : followingNewline;
  const lines = value.slice(lineStart, lineEnd).split("\n");

  if (!event.shiftKey) {
    const replacement = lines.map((line) => indentation + line).join("\n");
    source.setRangeText(replacement, lineStart, lineEnd);
    source.setSelectionRange(start + indentation.length, end + indentation.length * lines.length);
  } else {
    let firstRemoved = 0;
    let totalRemoved = 0;
    const replacement = lines.map((line, index) => {
      const prefix = line.match(/^(?: {1,2}|\t)/)?.[0] || "";
      if (index === 0) firstRemoved = prefix.length;
      totalRemoved += prefix.length;
      return line.slice(prefix.length);
    }).join("\n");
    source.setRangeText(replacement, lineStart, lineEnd);
    const nextStart = Math.max(lineStart, start - firstRemoved);
    source.setSelectionRange(nextStart, Math.max(nextStart, end - totalRemoved));
  }

  source.dispatchEvent(new Event("input", { bubbles: true }));
}

function diagnosticSpan(diagnostic) {
  const location = diagnostic.location || diagnostic.primary || diagnostic.span || diagnostic;
  const start = location.start || location;
  const end = location.end || start;
  if (!Number.isInteger(start.line) || !Number.isInteger(start.column)) return null;
  return {
    line: start.line,
    start: start.column,
    end: end.line === start.line && Number.isInteger(end.column) ? end.column : start.column + 1,
  };
}

// While a program runs, the Run key stays down, and the output screen's
// last line says so.
function setPending(pending) {
  runButton.disabled = pending;
  if (pending) {
    outputScreen.dataset.state = "pending";
    outcome.textContent = "Running…";
  }
}

function showServiceError(message) {
  showFailure("Service unavailable", message);
}

function showFailure(status, message) {
  clearRun();
  outcome.textContent = status;
  outputScreen.dataset.state = "failed";
  terminal.textContent = message;
  typeOutput();
}

// Types the diagnostics and then the output on the screen, as a terminal does
// (see static/assets/teletype.js).
function typeOutput() {
  window.ritchieTeletype.type(outputText, [...diagnostics.children, terminal]);
}

// Returns the output to its state before the first run, for another program.
// The response to a run that is still pending will be dropped.
function resetOutput() {
  latestRun += 1;
  setPending(false);
  clearRun();
  delete outputScreen.dataset.state;
  outcome.textContent = "Ready";
  const placeholder = document.createElement("span");
  placeholder.className = "muted";
  placeholder.textContent = "Output will appear here.";
  terminal.append(placeholder);
}

// Clears what the last run showed: its diagnostics and their marks in the
// editor, its output, its duration and compiler revision, and its
// topology.
function clearRun() {
  window.ritchieTeletype.stop(outputText);
  diagnostics.hidden = true;
  diagnostics.replaceChildren();
  markErrors([]);
  terminal.textContent = "";
  duration.textContent = "";
  revision.textContent = "";
  clearTopology();
}

// Marks the error spans of a run in the editor, redrawing it only when
// there are marks to add or remove.
function markErrors(spans) {
  if (spans.length === 0 && errorSpans.length === 0) return;
  errorSpans = spans;
  renderSource();
}
