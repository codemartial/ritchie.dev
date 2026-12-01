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
// Whether the topology glass is to be emptied when it has slid back (see
// clearTopology).
let emptyWhenBack = false;
const lineTemplate = document.createElement("template");

for (const example of examples) {
  const option = document.createElement("option");
  option.value = example.id;
  option.textContent = `${example.id}.ri`;
  option.title = example.name;
  examplePicker.append(option);
}
const requestedExample = new URLSearchParams(window.location.search).get("example");
const initialExample = examples.find((example) => example.id === requestedExample) || examples[0];
setGlass("peek");
emptyTopology();
examplePicker.value = initialExample.id;
source.value = initialExample.source;
renderSource();

examplePicker.addEventListener("change", () => {
  const selectedExample = examples.find((example) => example.id === examplePicker.value);
  if (!selectedExample) return;
  source.value = selectedExample.source;
  updateExampleUrl(selectedExample.id);
  clearTopology();
  errorSpans = [];
  renderSource();
  source.focus();
  source.setSelectionRange(0, 0);
  source.closest("pre").scrollTo(0, 0);
});
source.addEventListener("input", () => {
  errorSpans = [];
  renderSource();
});
source.addEventListener("keydown", handleEditorKeydown);

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    run();
  }
});
runButton.addEventListener("click", run);

function updateExampleUrl(exampleId) {
  const url = new URL(window.location.href);
  url.searchParams.set("example", exampleId);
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
    renderResult(result);
  } catch (error) {
    showServiceError(error instanceof Error ? error.message : "The playground service is unavailable.");
  } finally {
    setPending(false);
  }
}

function validResult(value) {
  return value && typeof value.outcome === "string" &&
    typeof value.exitCode === "number" && typeof value.stdout === "string" &&
    typeof value.stderr === "string" && Array.isArray(value.diagnostics) &&
    typeof value.durationMs === "number" && typeof value.compilerRevision === "string" &&
    (value.topology === undefined || validTopology(value.topology));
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
  revision.title = `Compiler revision ${result.compilerRevision}`;
  const output = `${result.stdout}${result.stderr}`;
  terminal.textContent = output || "The program produced no output.";
  renderDiagnostics(result.diagnostics);
  markErrors(result.diagnostics.map(diagnosticSpan).filter(Boolean));
  renderTopology(result.topology);
}

function validTopology(value) {
  return value && typeof value.entry === "boolean" && Array.isArray(value.entryCalls) &&
    value.entryCalls.every(validTopologyLocator) && Array.isArray(value.units) &&
    value.units.every((unit) => unit && typeof unit.kind === "string" &&
      typeof unit.name === "string" && validTopologyLocator(unit.locator) &&
      Array.isArray(unit.methods) && unit.methods.every((method) => typeof method === "string") &&
      Array.isArray(unit.calls) && unit.calls.every(validTopologyLocator));
}

function validTopologyLocator(value) {
  return value && typeof value.publication === "string" && typeof value.module === "string" &&
    typeof value.unit === "string";
}

// Draws the topology on the glass and brings the glass out. The glass was
// pushed back and emptied when the run started, so a run that finds no
// services leaves it pushed back and empty.
function renderTopology(topology) {
  emptyWhenBack = false;
  if (!topology || topology.units.length === 0) return;

  const nodes = [];
  if (topology.entry) {
    nodes.push({ id: "entry", kind: "entry", name: "main", methods: [], calls: topology.entryCalls });
  }
  for (const unit of topology.units) {
    nodes.push({
      id: topologyLocatorKey(unit.locator),
      kind: unit.kind,
      name: unit.name,
      methods: unit.methods,
      calls: unit.calls,
      locator: unit.locator,
    });
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = [];
  for (const node of nodes) {
    for (const call of node.calls) {
      const destination = topologyLocatorKey(call);
      if (nodeIds.has(destination)) edges.push({ from: node.id, to: destination });
    }
  }

  const layout = layoutTopology(nodes, edges);
  const svg = svgElement("svg", {
    class: "topology-svg",
    width: layout.width,
    height: layout.height,
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    role: "img",
    "aria-labelledby": "topology-svg-title topology-svg-description",
  });
  const title = svgElement("title", { id: "topology-svg-title" });
  title.textContent = "Logical program topology";
  const description = svgElement("desc", { id: "topology-svg-description" });
  description.textContent = topologyDescription(nodes, edges);
  svg.append(title, description, topologyMarker());

  const edgeLayer = svgElement("g", { "aria-hidden": "true" });
  edges.forEach((edge, index) => {
    const from = layout.positions.get(edge.from);
    const to = layout.positions.get(edge.to);
    edgeLayer.append(svgElement("path", {
      class: "topology-edge",
      d: topologyEdgePath(from, to, layout, index),
      "marker-end": "url(#topology-arrow)",
    }));
  });
  svg.append(edgeLayer);

  for (const node of nodes) {
    const position = layout.positions.get(node.id);
    const group = svgElement("g", {
      class: `topology-node ${node.kind.replace(/[^a-z0-9_-]/gi, "-")}`,
      transform: `translate(${position.x} ${position.y})`,
    });
    const nodeTitle = svgElement("title");
    nodeTitle.textContent = topologyNodeTitle(node);
    group.append(nodeTitle, svgElement("rect", {
      width: layout.nodeWidth,
      height: layout.nodeHeight,
      rx: 6,
    }));
    const kind = svgElement("text", { class: "node-kind", x: 12, y: 18 });
    kind.textContent = node.kind.toUpperCase();
    const name = svgElement("text", { class: "node-name", x: 12, y: 39 });
    name.textContent = truncateTopologyText(node.name, 19);
    const detail = svgElement("text", { class: "node-detail", x: 12, y: 57 });
    detail.textContent = topologyNodeDetail(node);
    group.append(kind, name, detail);
    svg.append(group);
  }

  topologyCanvas.replaceChildren(svg);
  const nodeCount = nodes.length;
  const callCount = edges.length;
  topologySummary.textContent = `${nodeCount} ${nodeCount === 1 ? "node" : "nodes"} · ${callCount} ${callCount === 1 ? "call" : "calls"}`;
  setGlass("out");
}

// Pushes the glass back and takes the drawing off it once the glass is
// back, so that the drawing does not vanish while it is in view: at once
// if the glass is not moving, or else when its slide ends. A run that finds
// services before then draws on the glass instead. The empty glass carries
// a note saying what it is for.
function emptyTopology() {
  emptyWhenBack = false;
  topologyCanvas.replaceChildren();
  topologySummary.textContent = "Run a program that defines services to see how they call each other.";
}
function clearTopology() {
  setGlass("peek");
  if (topologyGlass.getAnimations().length === 0) emptyTopology();
  else emptyWhenBack = true;
}
topologyGlass.addEventListener("transitionend", (event) => {
  if (event.target === topologyGlass && emptyWhenBack && topologyGlass.dataset.state === "peek") emptyTopology();
});

function topologyLocatorKey(locator) {
  return `${locator.publication}\u0000${locator.module}\u0000${locator.unit}`;
}

// Lays the graph out from the top down, which suits the tall, narrow
// sheet of glass: the entry, or the nodes nothing calls, in the first
// row, and every other node one row below the first node found to call it.
// The nodes of a row are centred across the widest row. A call to a node in
// an earlier row is routed up the left margin, which widens the drawing,
// and a node calling itself loops out of and back into the right end of its
// top edge, which needs room above the first row.
function layoutTopology(nodes, edges) {
  const nodeWidth = 176;
  const nodeHeight = 68;
  const columnGap = 28;
  const rowGap = 40;
  const padding = 16;
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    incoming.set(edge.to, (incoming.get(edge.to) || 0) + 1);
    outgoing.get(edge.from).push(edge.to);
  }

  const entry = nodes.find((node) => node.kind === "entry");
  let roots = entry ? [entry.id] : nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  if (roots.length === 0 && nodes.length > 0) roots = [nodes[0].id];
  const depth = new Map(roots.map((id) => [id, 0]));
  const queue = [...roots];
  for (let index = 0; index < queue.length; index += 1) {
    const from = queue[index];
    for (const to of outgoing.get(from)) {
      if (depth.has(to)) continue;
      depth.set(to, depth.get(from) + 1);
      queue.push(to);
    }
  }
  let maxDepth = Math.max(0, ...depth.values());
  for (const node of nodes) {
    if (!depth.has(node.id)) depth.set(node.id, maxDepth + 1);
  }
  maxDepth = Math.max(0, ...depth.values());

  const layers = Array.from({ length: maxDepth + 1 }, () => []);
  for (const node of nodes) layers[depth.get(node.id)].push(node);
  const columns = Math.max(1, ...layers.map((layer) => layer.length));
  const graphWidth = columns * nodeWidth + (columns - 1) * columnGap;
  const left = edges.some((edge) => depth.get(edge.to) < depth.get(edge.from)) ? 40 : 0;
  const top = edges.some((edge) => edge.to === edge.from) ? 24 : 0;
  const width = padding * 2 + left + graphWidth;
  const height = padding * 2 + top + layers.length * nodeHeight + (layers.length - 1) * rowGap;
  const positions = new Map();
  layers.forEach((layer, row) => {
    const layerWidth = layer.length * nodeWidth + Math.max(0, layer.length - 1) * columnGap;
    const startX = padding + left + (graphWidth - layerWidth) / 2;
    layer.forEach((node, column) => positions.set(node.id, {
      x: startX + column * (nodeWidth + columnGap),
      y: padding + top + row * (nodeHeight + rowGap),
      depth: row,
      column,
    }));
  });
  return { width, height, positions, nodeWidth, nodeHeight, padding };
}

function topologyEdgePath(from, to, layout, index) {
  const w = layout.nodeWidth;
  const h = layout.nodeHeight;
  const fromCentreX = from.x + w / 2;
  const toCentreX = to.x + w / 2;
  const fromMiddleY = from.y + h / 2;
  const toMiddleY = to.y + h / 2;

  if (from.x === to.x && from.y === to.y) {
    const startX = from.x + w - 44;
    const endX = from.x + w - 14;
    const loopY = from.y - 26;
    return `M ${startX} ${from.y} C ${startX} ${loopY}, ${endX} ${loopY}, ${endX} ${from.y}`;
  }

  // Down to a later row: from the caller's bottom edge to the callee's top.
  if (to.depth > from.depth) {
    const startY = from.y + h;
    const middle = (startY + to.y) / 2;
    return `M ${fromCentreX} ${startY} C ${fromCentreX} ${middle}, ${toCentreX} ${middle}, ${toCentreX} ${to.y}`;
  }

  // Within a row: side to side between neighbours, a little above the
  // middle going right and below it going left, so that calls both ways
  // between two nodes do not overlap; between nodes further apart, under
  // the nodes between them.
  if (to.depth === from.depth) {
    const rightwards = to.x > from.x;
    if (Math.abs(to.column - from.column) === 1) {
      const y = fromMiddleY + (rightwards ? -9 : 9);
      const startX = rightwards ? from.x + w : from.x;
      const endX = rightwards ? to.x : to.x + w;
      return `M ${startX} ${y} L ${endX} ${y}`;
    }
    const startY = from.y + h;
    const below = startY + 26 + (index % 3) * 6;
    return `M ${fromCentreX} ${startY} C ${fromCentreX} ${below}, ${toCentreX} ${below}, ${toCentreX} ${to.y + h}`;
  }

  // Up to an earlier row: out of the caller's left side, up the left
  // margin and into the callee's left side.
  const routeX = layout.padding + 8 - (index % 3) * 4;
  return `M ${from.x} ${fromMiddleY} C ${routeX} ${fromMiddleY}, ${routeX} ${toMiddleY}, ${to.x} ${toMiddleY}`;
}

function topologyMarker() {
  const defs = svgElement("defs");
  const marker = svgElement("marker", {
    id: "topology-arrow",
    markerWidth: 10,
    markerHeight: 10,
    refX: 8,
    refY: 5,
    viewBox: "0 0 10 10",
    orient: "auto",
    markerUnits: "userSpaceOnUse",
  });
  marker.append(svgElement("path", { class: "topology-arrow", d: "M 1 1 L 8 5 L 1 9" }));
  defs.append(marker);
  return defs;
}

function topologyNodeTitle(node) {
  if (node.kind === "entry") return "main — program entry";
  const locator = [node.locator.publication, node.locator.module, node.locator.unit].filter(Boolean).join("/");
  const methods = node.methods.length ? `; methods: ${node.methods.join(", ")}` : "; no methods";
  return `${node.kind} ${locator}${methods}`;
}

function topologyNodeDetail(node) {
  if (node.kind === "entry") return "program entry";
  if (node.methods.length === 0) return "no methods";
  return truncateTopologyText(node.methods.join(" · "), 25);
}

function topologyDescription(nodes, edges) {
  if (edges.length === 0) return `${nodes.length} logical program nodes with no calls between them.`;
  const names = new Map(nodes.map((node) => [node.id, node.name]));
  const calls = edges.map((edge) => `${names.get(edge.from)} calls ${names.get(edge.to)}`);
  return `${nodes.length} logical program nodes. ${calls.join(". ")}.`;
}

function truncateTopologyText(value, length) {
  return value.length <= length ? value : `${value.slice(0, length - 1)}…`;
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [attribute, value] of Object.entries(attributes)) {
    element.setAttribute(attribute, String(value));
  }
  return element;
}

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
  clearRun();
  outcome.textContent = "Service unavailable";
  outputScreen.dataset.state = "failed";
  terminal.textContent = message;
}

// Clears what the last run showed: its diagnostics and their marks in the
// editor, its output, its duration and compiler revision, and its
// topology.
function clearRun() {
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
