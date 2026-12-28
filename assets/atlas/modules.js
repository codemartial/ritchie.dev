// The map of the modules: one card for each module with its entities and events, and
// one arrow for each way in which a module uses another. Atlas.flows derives the arrows.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const bare = (id) => id.slice(id.indexOf("::") + 2);
  const ENTRIES = ["service", "consumer", "main"], SHARED = ["service", "consumer"];

  // -------------------------------------------------------------- flows --

  // Returns the arrows between modules. An arrow holds the uses with one source, one target,
  // and one trigger. The trigger is the event whose consumer leads to the use. The uses that
  // only `main` leads to are not a part of the result.
  Atlas.flows = (ix) => {
    const { model } = ix, callers = new Map(), triggers = new Map(), flows = new Map();
    const push = (map, key, value) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(value); };
    for (const e of model.edges) {
      if (e.kind === "consume") push(triggers, e.to, e.event ? `${e.from}${e.event}` : e.from);
      else if (ix.routines.has(e.from) && ix.routines.has(e.to)) push(callers, e.to, e.from);
    }
    const known = new Map();
    // The service methods, consumers, and `main` from which a routine is reached.
    const roots = (id) => {
      if (known.has(id)) return known.get(id);
      const found = new Set(), seen = new Set([id]), queue = [id];
      for (const at of queue) {
        const up = callers.get(at);
        if (ENTRIES.includes(ix.routines.get(at).kind) || !up) found.add(at);
        else for (const c of up) if (!seen.has(c)) { seen.add(c); queue.push(c); }
      }
      known.set(id, found);
      return found;
    };
    const add = (from, to, kind, trigger, target, root) => {
      const id = [from, to, kind, trigger].join("|");
      if (!flows.has(id)) flows.set(id, { id, from, to, kind, trigger, targets: new Map() });
      const f = flows.get(id);
      if (!f.targets.has(target)) f.targets.set(target, new Set());
      if (root) f.targets.get(target).add(root);
    };
    for (const e of model.edges) {
      const from = ix.moduleOf(e.from), to = ix.moduleOf(e.to);
      if (!from || !to || from === to) continue;
      if (e.kind === "consume") { add(from, to, "delivery", e.event ? `${e.from}${e.event}` : e.from, e.to); continue; }
      if (!ix.routines.has(e.from)) continue;
      const target = ix.routines.get(e.to), service = !!target && SHARED.includes(target.kind);
      const all = [...roots(e.from)], own = all.filter((r) => ix.routines.get(r).kind !== "main");
      for (const r of own) {
        // A value type or a query of another module runs inside its caller, so its trigger has no arrow of its own.
        if (!service) add(from, to, "use", "", e.to, r);
        else if (triggers.has(r)) for (const t of triggers.get(r)) add(from, to, "event", t, e.to, r);
        else add(from, to, "call", "", e.to, r);
      }
    }
    // A call that an event starts is not repeated in the arrow of the direct calls.
    for (const f of flows.values()) if (f.kind === "call") {
      for (const g of flows.values()) if (g.kind === "event" && g.from === f.from && g.to === f.to) for (const t of g.targets.keys()) f.targets.delete(t);
    }
    // The routines that change something or receive a value come before the ones that only read.
    const rank = (id) => { const r = ix.routines.get(id); return [r && (r.mutates || r.params.length) ? 0 : 1, r ? r.span.start : 0]; };
    return [...flows.values()].filter((f) => f.targets.size).map((f) => ({
      ...f, starts: f.targets, roots: [...new Set([...f.targets.values()].flatMap((r) => [...r]))], targets: [...f.targets.keys()].sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1]; }),
    }));
  };

  // Returns the type that owns a method of a struct or an enum, or an empty text.
  const typeOf = (ix, id) => {
    const r = ix.routines.get(id), owner = id.slice(0, id.lastIndexOf("."));
    return r && r.kind === "struct" && ix.declarations.has(owner) ? owner : "";
  };

  // Collects elements, and in `found.edges` the uses between them. `follow` adds a routine and all that it leads to before it returns, and
  // `module` limits it to one module.
  const collector = (ix) => {
    const found = new Set();
    found.edges = new Set();
    const add = (id) => {
      const unit = ix.unitOf(id), owner = unit.replace(/~>$/, "");
      found.add(id);
      if (unit) found.add(unit);
      if (owner !== unit && ix.units.has(owner)) found.add(owner);
      if (typeOf(ix, id)) found.add(typeOf(ix, id));
    };
    const follow = (start, module) => {
      const seen = new Set([start]), queue = [start];
      add(start);
      for (const at of queue) for (const e of ix.out(at)) {
        if (e.kind === "consume" || (module && ix.moduleOf(e.to) !== module)) continue;
        found.edges.add(e.id);
        add(e.kind === "publish" && e.event ? `${e.to}${e.event}` : e.to);
        if (ix.routines.has(e.to) && !seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
      }
    };
    return { found, add, follow };
  };
  // Returns the elements that take part in one call of a routine.
  Atlas.reachOf = (ix, id) => { const { found, follow } = collector(ix); follow(id); return found; };
  // Returns the elements that take part in the operation of a flow: the routines that start it, what
  // they use in their own module, and all that the used routines lead to before they return.
  // `only` limits the operation to one used routine.
  Atlas.partsOf = (ix, f, only) => {
    const { found, add, follow } = collector(ix);
    // The routines that contain the use, with the callers of a function up to the element that owns the call.
    const climb = (target) => {
      const seen = new Set([target]), queue = [target];
      for (const at of queue) for (const e of ix.in(at)) {
        const r = ix.routines.get(e.from);
        if (!r || seen.has(e.from) || r.kind === "main" || ix.moduleOf(e.from) !== f.from) continue;
        seen.add(e.from);
        found.edges.add(e.id);
        add(e.from);
        if (ix.isLocal(e.from)) queue.push(e.from);
      }
    };
    if (f.trigger) {
      add(f.trigger);
      for (const r of f.roots) for (const e of ix.in(r)) if (e.kind === "consume" && (e.event ? `${e.from}${e.event}` : e.from) === f.trigger) found.edges.add(e.id);
    }
    for (const [target, starts] of f.starts) {
      if (only && target !== only) continue;
      if (f.kind === "use") climb(target);
      else for (const r of starts) follow(r, f.from);
      follow(target);
    }
    return found;
  };

  // -------------------------------------------------------------- texts --

  const TOKEN = /([$@%][A-Za-z]\w*(?:\.\w+)?|[A-Za-z]\w*~>|\$[A-Z]\w*~>)|\b(after|every|on|in|to)\b(?= )|\b([A-Z]\w*|\d+[a-z]+)\b/g;
  const code = (el, text) => {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(TOKEN)) {
      if (m.index > at) out.push(text.slice(at, m.index));
      out.push(el("span", { class: m[1] ? "is-unit" : m[2] ? (/^(on|in|to)$/.test(m[2]) ? "is-aside" : "is-word") : "is-type" }, m[0]));
      at = m.index + m[0].length;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  };
  const signature = (ix, id) => {
    const r = ix.routines.get(id), title = bare(id);
    if (!r || r.kind === "consumer" || (r.kind === "view" && !r.params.length)) return title;
    return `${title}(${r.params.length ? r.params[0].label + (r.params.length > 1 ? ", ..." : "") : ""})`;
  };
  // The delays with which the program publishes an event.
  const timing = (ix, unit, event) => [...new Set(ix.in(unit).filter((e) => e.kind === "publish" && e.event === event && e.delay).map((e) => `${e.recurs ? "every" : "after"} ${e.delay}`))].join(", ");

  // ---------------------------------------------------------- placement --

  const random = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  // Assigns each card to a cell of a grid. The cost of an arrow is low between
  // neighbours in a row, and high when another card lies between its ends.
  const placements = (cards, flows, stage, gap) => {
    const n = cards.length, results = new Map(), at = new Map(cards.map((c, i) => [c.id, i])), next = random(7);
    const pairs = flows.map((f) => [at.get(f.from), at.get(f.to)]), beside = cards.map((_, i) => [...new Set(pairs.filter((p) => p.includes(i)).map(([a, b]) => a === i ? b : a))]);
    for (let cols = Math.min(n, 5); cols >= 1; cols--) {
      const rows = Math.min(n, Math.ceil(n / cols) + (cols > 1 && n > 2 ? 1 : 0));
      if (rows > 5) continue;
      const cost = (cell) => {
        const taken = new Set(cell), width = Array(cols).fill(0), height = Array(rows).fill(0);
        let sum = 0;
        cell.forEach((c, i) => { width[c % cols] = Math.max(width[c % cols], cards[i].w); height[Math.floor(c / cols)] = Math.max(height[Math.floor(c / cols)], cards[i].h); });
        for (const [a, b] of pairs) {
          const ax = cell[a] % cols, ay = Math.floor(cell[a] / cols), bx = cell[b] % cols, by = Math.floor(cell[b] / cols), dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
          let between = 0;
          if (!dx || !dy) for (let k = 1; k < dx + dy; k++) if (taken.has((ay + Math.sign(by - ay) * k) * cols + ax + Math.sign(bx - ax) * k)) between++;
          sum += dx && dy ? 2.1 + 0.9 * (dx + dy - 2) : (dx ? 1 : 1.25) + 0.9 * (dx + dy - 1) + 1.6 * between + (bx < ax ? 0.7 : 0);
        }
        // A card lies between its neighbours when the directions to them cancel each other.
        cell.forEach((c, i) => {
          let x = 0, y = 0;
          for (const j of beside[i]) { const dx = cell[j] % cols - c % cols, dy = Math.floor(cell[j] / cols) - Math.floor(c / cols), long = Math.hypot(dx, dy); x += dx / long; y += dy / long; }
          sum += 1.7 * Math.hypot(x, y);
        });
        // The fuller row comes first.
        for (const c of cell) sum += 0.05 * Math.floor(c / cols);
        sum += 0.5 * height.filter(Boolean).length + 0.2 * width.filter(Boolean).length;
        const sizes = (all, space) => { const used = all.filter(Boolean); return used.reduce((x, y) => x + y, 0) + space * (used.length - 1); };
        const scale = Math.min(1, stage.w / (sizes(width, gap.x) + 80), stage.h / (sizes(height, gap.y) + 80));
        return sum + (1 / scale - 1) * (6 + pairs.length * 0.5);
      };
      // Every assignment that the search meets is a candidate. Empty rows and columns take no
      // space, so two assignments that differ only in them are the same.
      const known = new Map();
      const note = (cell) => {
        const id = cell.join();
        if (known.has(id)) return known.get(id);
        const now = cost(cell), xs = [...new Set(cell.map((c) => c % cols))].sort((a, b) => a - b), ys = [...new Set(cell.map((c) => Math.floor(c / cols)))].sort((a, b) => a - b);
        const packed = cell.map((c) => ys.indexOf(Math.floor(c / cols)) * xs.length + xs.indexOf(c % cols)), key = `${xs.length}:${packed}`;
        if (!results.has(key) || results.get(key).cost > now) results.set(key, { cols: xs.length, cells: packed, cost: now });
        known.set(id, now);
        return now;
      };
      for (let round = 0; round < 24; round++) {
        const cells = Array.from({ length: cols * rows }, (_, i) => i);
        for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
        let best = note(cells.slice(0, n)), moved = true;
        while (moved) {
          moved = false;
          for (let i = 0; i < n; i++) for (let j = i + 1; j < cells.length; j++) {
            [cells[i], cells[j]] = [cells[j], cells[i]];
            const now = note(cells.slice(0, n));
            if (now < best - 1e-9) { best = now; moved = true; } else [cells[i], cells[j]] = [cells[j], cells[i]];
          }
        }
      }
    }
    return [...results.values()].sort((a, b) => a.cost - b.cost);
  };

  // ------------------------------------------------------------ routing --

  // `SMALL` is the cost of a map that has to be drawn at half its size.
  const STEP = 12, MARGIN = 36, SMALL = 900;
  const meets = (a, b, by = 0) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;

  // Routes every arrow on a square grid and places its label beside it. An arrow leads from an element
  // inside one card to an element inside another, or it ends at the edge of the card when `source` or
  // `target` is empty. `c.parts` holds the box of each element, and `c.marks` the points of the lines in the card.
  // The function returns null as soon as the cost must reach `limit`. `f.least` is a length that an arrow has at least.
  const route = (cards, flows, width, height, order, limit = Infinity) => {
    const W = Math.ceil(width / STEP) + 1, H = Math.ceil(height / STEP) + 1, size = W * H;
    const blocked = new Uint8Array(size), weight = new Float32Array(size), used = [new Uint8Array(size), new Uint8Array(size)], near = [new Float32Array(size), new Float32Array(size)], taken = new Uint8Array(size), cardAt = new Int16Array(size).fill(-1), shared = new Map();
    const each = (r, grow, run) => {
      for (let y = Math.max(0, Math.ceil((r.y - grow) / STEP)); y <= Math.min(H - 1, Math.floor((r.y + r.h + grow) / STEP)); y++)
        for (let x = Math.max(0, Math.ceil((r.x - grow) / STEP)); x <= Math.min(W - 1, Math.floor((r.x + r.w + grow) / STEP)); x++) run(y * W + x);
    };
    const partOf = (c, id) => { const p = id && c.parts && c.parts.get(id); return p ? { ...p, x: c.x + p.x, y: c.y + p.y + (c.shift || 0) } : null; };
    for (const c of cards) { each(c, 22, (i) => { weight[i] += 4; }); each(c, 13, (i) => { weight[i] += 14; }); }
    cards.forEach((c, k) => {
      each(c, 1, (i) => { cardAt[i] = k; weight[i] = 12; });
      each(c, -9, (i) => { weight[i] = 1.5; });
      each({ x: c.x, y: c.y, w: c.w, h: 60 }, 0, (i) => { weight[i] += 5; });
      each({ x: c.x, y: c.y, w: c.title || 0, h: 60 }, 0, (i) => { blocked[i] = 1; });
      if (c.parts) for (const id of c.parts.keys()) each(partOf(c, id), 3, (i) => { blocked[i] = 1; });
      const cells = new Set((c.marks || []).map(([x, y]) => Math.round((c.y + y + (c.shift || 0)) / STEP) * W + Math.round((c.x + x) / STEP)));
      for (const i of cells) weight[i] += 5;
    });
    const at = new Map(cards.map((c, i) => [c.id, i])), labels = [], done = [];
    // What a step into a cell costs, for a level and for an upright line. The arrows that are complete add to it.
    const step = [0, 1].map(() => Float64Array.from(weight, (w, i) => blocked[i] ? Infinity : 1 + w));
    const cost = new Float32Array(size * 4), from = new Int32Array(size * 4);
    // The cells beside a box, with the direction that leaves it.
    const ports = (c, inset, sides) => {
      const out = [], x0 = Math.floor((c.x - 4) / STEP), x1 = Math.ceil((c.x + c.w + 4) / STEP), y0 = Math.floor((c.y - 4) / STEP), y1 = Math.ceil((c.y + c.h + 4) / STEP);
      for (let y = Math.ceil((c.y + inset) / STEP); y <= (c.y + c.h - inset) / STEP; y++) out.push([x1, y, 0], [x0, y, 2]);
      if (!sides) for (let x = Math.ceil((c.x + inset) / STEP); x <= (c.x + c.w - inset) / STEP; x++) out.push([x, y1, 1], [x, y0, 3]);
      return out.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H && !blocked[y * W + x]);
    };
    // The end of a flow: the box of its element when a line can reach it, or the box of the card.
    const endOf = (card, id, role) => {
      const c = cards[card], part = partOf(c, id), cells = part ? ports(part, part.row ? 7 : 6, part.row) : [];
      return cells.length ? { box: part, cells, key: `${role}|${id}`, card, inside: true, space: 3 } : { box: c, cells: ports(c, 30), key: "", card, inside: false, space: 5 };
    };
    const find = (f) => {
      const goal = new Uint8Array(size), buckets = [];
      cost.fill(Infinity);
      from.fill(-1);
      const start = endOf(at.get(f.from), f.source, "from"), end = endOf(at.get(f.to), f.target, "to");
      // The search goes toward the target. A state counts with the steps and the turns that it needs at least.
      const xs = end.cells.map((c) => c[0]), ys = end.cells.map((c) => c[1]), left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      const ahead = (s) => {
        const i = s >> 2, d = s & 3, x = i % W, y = (i - x) / W, dx = x < left ? left - x : x > right ? right - x : 0, dy = y < top ? top - y : y > bottom ? bottom - y : 0;
        if (!dx && !dy) return 0;
        const on = d === 0 ? dx : d === 1 ? dy : d === 2 ? -dx : -dy, turns = on > 0 ? (dx && dy ? 1 : 0) : on < 0 ? 2 : 1;
        return Math.abs(dx) + Math.abs(dy) + 12 * turns;
      };
      const put = (s, c, p) => { if (c < cost[s]) { cost[s] = c; from[s] = p; const b = Math.floor(c + ahead(s)); (buckets[b] = buckets[b] || []).push(s); } };
      f.ends = [start, end];
      const open = (i) => !blocked[i] && (cardAt[i] < 0 || (start.inside && cardAt[i] === start.card) || (end.inside && cardAt[i] === end.card));
      // Arrows with the same element at one end can join inside its card.
      const joins = (i) => cardAt[i] >= 0 && shared.has(i) && shared.get(i).has(cardAt[i] === start.card ? start.key : end.key);
      const off = ({ box: c, inside }, x, y, d) => Math.abs(d % 2 ? x * STEP - c.x - c.w / 2 : y * STEP - c.y - c.h / 2) / STEP * (inside ? 0.5 : 0.12);
      for (const [x, y, d] of end.cells) goal[y * W + x] |= 1 << ((d + 2) % 4);
      for (const [x, y, d] of start.cells) { const i = y * W + x; if (open(i)) put(i * 4 + d, off(start, x, y, d) + (start.box.row && d === 2 ? 60 : 0) + (joins(i) ? 0 : near[d % 2][i] * 4 + taken[i] * 80), -1); }
      for (let b = 0; b < buckets.length; b++) for (let q = 0; buckets[b] && q < buckets[b].length; q++) {
        const s = buckets[b][q], i = s >> 2, d = s & 3, c = cost[s];
        if (Math.floor(c + ahead(s)) !== b) continue;
        if (goal[i] & (1 << d)) {
          const path = [];
          for (let k = s; k >= 0; k = from[k]) path.unshift([(k >> 2) % W, Math.floor((k >> 2) / W), k & 3]);
          return path;
        }
        const x = i % W, y = (i - x) / W, back = (d + 2) % 4;
        for (let turn = 0; turn < 4; turn++) {
          if (turn === back || (turn === 0 ? x === W - 1 : turn === 1 ? y === H - 1 : turn === 2 ? x === 0 : y === 0)) continue;
          const j = turn === 0 ? i + 1 : turn === 1 ? i + W : turn === 2 ? i - 1 : i - W, card = cardAt[j];
          if (card >= 0 && !open(j)) continue;
          let next = c + (turn === d ? 0 : 12) + (card >= 0 && joins(j) ? 1 + weight[j] : step[turn & 1][j]);
          if (next >= cost[j * 4 + turn]) continue;
          if (goal[j] & (1 << turn)) next += off(end, j % W, Math.floor(j / W), turn) + taken[j] * 80;
          put(j * 4 + turn, next, s);
        }
      }
      return null;
    };
    let faults = 0, crossings = 0, spent = 0, rest = flows.reduce((sum, f) => sum + f.least, 0);
    for (const k of order) {
      rest -= flows[k].least;
      const f = flows[k], path = find(f);
      if (!path) { faults += 5; continue; }
      const [start, end] = f.ends, first = path[0], last = path[path.length - 1];
      const joined = ([x, y]) => { const i = y * W + x, keys = shared.get(i); return cardAt[i] >= 0 && !!keys && keys.has(cardAt[i] === start.card ? start.key : end.key); };
      // The corners of the path, from the edge of one card to the edge of the other.
      const edge = (c, [x, y], d, space) => d === 0 ? [c.x + c.w + space, y * STEP] : d === 2 ? [c.x - space, y * STEP] : d === 1 ? [x * STEP, c.y + c.h + space] : [x * STEP, c.y - space];
      const points = [edge(start.box, first, first[2], start.space)];
      for (let i = 1; i < path.length; i++) if (path[i][2] !== path[i - 1][2]) points.push([path[i - 1][0] * STEP, path[i - 1][1] * STEP]);
      points.push(edge(end.box, last, (last[2] + 2) % 4, end.space));
      for (const [x, y, d] of path) if (!joined([x, y])) { if (used[1 - d % 2][y * W + x]) crossings++; if (used[d % 2][y * W + x]) crossings += 2; }
      // No other arrow starts or ends within two cells of the ends of this one.
      for (const [[x, y, d], e] of [[first, start], [last, end]]) if (!e.inside) for (let by = -2; by <= 2; by++) { const u = x + (d % 2 ? by : 0), v = y + (d % 2 ? 0 : by); if (u >= 0 && v >= 0 && u < W && v < H) taken[v * W + u] = 1; }
      for (const [x, y, d] of path) {
        const cell = y * W + x, card = cardAt[cell];
        if (!used[d % 2][cell]) { used[d % 2][cell] = 1; step[d % 2][cell] += 60; step[1 - d % 2][cell] += 8; }
        if (card >= 0) { if (!shared.has(cell)) shared.set(cell, new Set()); shared.get(cell).add(card === start.card ? start.key : end.key); }
        // Parallel lines keep a distance that leaves room for the label between them.
        const reach = card >= 0 ? 1 : Math.ceil((d % 2 ? Math.min(f.label.w, 150) : f.label.above + f.label.below + 18) / STEP);
        for (let by = -reach; by <= reach; by++) { const u = x + (d % 2 ? by : 0), v = y + (d % 2 ? 0 : by); if (by && u >= 0 && v >= 0 && u < W && v < H) { const more = 1 + 5 * (1 - Math.abs(by) / (reach + 1)); near[d % 2][v * W + u] += more; step[d % 2][v * W + u] += more; } }
      }
      done.push({ flow: f, points, bends: points.length - 2, length: path.length, cells: path });
      spent += path.length + (points.length - 2) * 9;
      if (spent + rest + crossings * 110 + faults * 900 >= limit) return null;
    }
    // Labels come after all routes, so that a label can avoid every line.
    // The part of a line inside a card has no label.
    const outside = (line) => cards.reduce((all, c) => all.flatMap((l) => {
      if (!meets(l, c)) return [l];
      const flat = l.w > l.h, cut = flat ? [[l.x, c.x], [c.x + c.w, l.x + l.w]] : [[l.y, c.y], [c.y + c.h, l.y + l.h]];
      return cut.filter(([p, q]) => q - p > 1).map(([p, q]) => flat ? { ...l, x: p, w: q - p } : { ...l, y: p, h: q - p });
    }), [line]);
    const lines = done.flatMap((r) => r.points.slice(1).flatMap((p, i) => outside({ r, x: Math.min(p[0], r.points[i][0]), y: Math.min(p[1], r.points[i][1]), w: Math.abs(p[0] - r.points[i][0]), h: Math.abs(p[1] - r.points[i][1]) })));
    const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    for (const r of [...done].sort((p, q) => p.length - q.length)) {
      const { w, above, below } = r.flow.label, tall = above + below;
      let best = null;
      for (const l of lines.filter((x) => x.r === r)) {
        const flat = l.w > l.h, long = flat ? l.w : l.h;
        for (let t = 0; t <= 10; t++) {
          const spots = [];
          if (flat) spots.push({ x: l.x + 12 + (l.w - w - 24) * t / 10, y: l.y - above - 6, w, h: tall + 12, flat: true });
          else for (const x of [l.x + 14, l.x - w - 14]) spots.push({ x, y: l.y + 8 + (l.h - tall - 16) * t / 10, w, h: tall, flat: false, left: x < l.x });
          for (const s of spots) {
            let bad = Math.max(0, (flat ? w + 24 : tall + 16) - long) * 1.5 + Math.abs(t - 5) * 0.4 + (flat ? 0 : 4) - Math.min(long, 400) * 0.02;
            if (s.x < 4 || s.y < 4 || s.x + s.w > width - 4 || s.y + s.h > height - 4) bad += 12;
            for (const c of cards) if (meets(s, c, 4)) bad += 400 + area(s, c);
            for (const o of labels) if (meets(s, o, 6)) bad += 400 + area(s, o);
            for (const o of lines) if ((o !== l) && meets(s, { x: o.x - 3, y: o.y - 3, w: o.w + 6, h: o.h + 6 })) bad += o.r === r ? 160 : 240;
            if (!best || bad < best.bad) best = { ...s, bad };
          }
        }
      }
      if (!best) best = { x: r.points[0][0], y: r.points[0][1], w, h: tall, flat: true, bad: 900 };
      if (best.bad > 100) faults++;
      labels.push(best);
      r.label = best;
    }
    return { routes: done, faults, crossings, cost: faults * 900 + crossings * 110 + done.reduce((s, r) => s + r.length + r.bends * 9, 0) };
  };

  // Moves the parts of a plan so that its edges have an equal margin, and returns its size.
  const trim = (cards, routes) => {
    const boxes = [...cards, ...routes.map((r) => r.label), ...routes.flatMap((r) => r.points.map(([x, y]) => ({ x, y, w: 0, h: 0 })))], pad = MARGIN;
    const x0 = Math.min(...boxes.map((b) => b.x)) - pad, y0 = Math.min(...boxes.map((b) => b.y)) - pad;
    for (const b of [...cards, ...routes.map((r) => r.label)]) { b.x -= x0; b.y -= y0; }
    for (const r of routes) r.points = r.points.map(([x, y]) => [x - x0, y - y0]);
    return { width: Math.max(...boxes.map((b) => b.x + b.w)) + pad, height: Math.max(...boxes.map((b) => b.y + b.h)) + pad };
  };

  // `kept` is an earlier plan. Its cells stay in effect, so that a card keeps its place when the arrows change.
  const plan = (cards, flows, stage, kept) => {
    const widest = Math.max(80, ...flows.map((f) => f.label.w)), tallest = Math.max(40, ...flows.map((f) => f.label.above + f.label.below));
    let best = null;
    for (const grow of [1, 1.3, 1.7]) {
      const gap = { x: (widest + 60) * grow, y: (tallest + 62) * grow };
      const tries = (kept ? [kept.cells] : placements(cards, flows, stage, gap).slice(0, 16)).map((p) => {
        const cols = new Map(), rows = new Map(), col = (i) => p.cells[i] % p.cols, row = (i) => Math.floor(p.cells[i] / p.cols), sides = new Map();
        // A card is as tall as the arrows to its neighbours in the row need.
        for (const f of flows) {
          const a = cards.findIndex((c) => c.id === f.from), b = cards.findIndex((c) => c.id === f.to);
          if (row(a) !== row(b)) continue;
          const way = col(a) < col(b) ? 1 : -1;
          for (const key of [`${a}:${way}`, `${b}:${-way}`]) sides.set(key, (sides.get(key) || 0) + f.label.above + f.label.below + 30);
        }
        const tall = cards.map((c, i) => Math.max(c.h, 30 + (sides.get(`${i}:1`) || 0), 30 + (sides.get(`${i}:-1`) || 0)));
        cards.forEach((c, i) => { cols.set(col(i), Math.max(cols.get(col(i)) || 0, c.w)); rows.set(row(i), Math.max(rows.get(row(i)) || 0, tall[i])); });
        const starts = (sizes, space) => { let at = 60; const out = new Map(); for (const k of [...sizes.keys()].sort((a, b) => a - b)) { out.set(k, Math.round(at / STEP) * STEP); at += sizes.get(k) + space; } return [out, at - space + 60]; };
        const [xs, width] = starts(cols, gap.x), [ys, height] = starts(rows, gap.y);
        const placed = cards.map((c, i) => ({ ...c, h: tall[i], shift: (tall[i] - c.h) / 2, x: xs.get(col(i)), y: ys.get(row(i)) }));
        const far = (f) => { const a = placed.find((c) => c.id === f.from), b = placed.find((c) => c.id === f.to); return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); };
        const near = flows.map((_, i) => i).sort((a, b) => far(flows[a]) - far(flows[b]));
        // The arrows are at least as long as the gaps between their cards, and the map is at least as large as its cards.
        const apart = (f) => { const a = placed.find((c) => c.id === f.from), b = placed.find((c) => c.id === f.to); return Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w) + Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h); };
        const sized = flows.map((f) => ({ ...f, least: Math.max(0, apart(f) / STEP - 2) }));
        const full = (a, b) => Math.max(...placed.map((c) => c[a] + c[b])) - Math.min(...placed.map((c) => c[a])) + 2 * MARGIN;
        const fixed = p.cost * 50 + (1 / Math.min(1, stage.w / full("x", "w"), stage.h / full("y", "h")) - 1) * SMALL;
        return { p, placed, flows: sized, width, height, near, fixed, least: fixed + sized.reduce((sum, f) => sum + f.least, 0) };
      });
      // The most promising arrangement comes first, so that the others can be left out early.
      for (const { p, placed, flows: sized, width, height, near, fixed, least } of tries.sort((a, b) => a.least - b.least)) {
        if (best && least >= best.cost) break;
        for (const order of [near, [...near].reverse()]) {
          const own = placed.map((c) => ({ ...c })), r = route(own, sized, width, height, order, best ? best.cost - fixed : Infinity);
          if (!r) continue;
          const size = trim(own, r.routes), scale = Math.min(1, stage.w / size.width, stage.h / size.height), cost = r.cost + (1 / scale - 1) * SMALL + p.cost * 50;
          if (!best || cost < best.cost) best = { ...r, cost, cards: own, ...size, cells: p };
        }
      }
      if (!best || !best.faults) break;
    }
    return best;
  };

  // The path through some corners, with round turns.
  const drawn = (points, round = 16) => {
    let d = `M${points[0]}`;
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i], [px, py] = points[i - 1], after = points[i + 1], long = Math.hypot(x - px, y - py);
      if (!after) { d += `L${x},${y}`; continue; }
      const r = Math.min(round, long / 2, Math.hypot(after[0] - x, after[1] - y) / 2), sx = Math.sign(x - px), sy = Math.sign(y - py), tx = Math.sign(after[0] - x), ty = Math.sign(after[1] - y);
      d += `L${x - sx * r},${y - sy * r}Q${x},${y} ${x + tx * r},${y + ty * r}`;
    }
    return d;
  };

  // --------------------------------------------------- inside a module --

  // Returns the function that finds the element of a card to which a routine or an event belongs.
  const elementsOf = (ix, shown) => (id, event = "") => [event && `${id}${event}`, typeOf(ix, id), id, ix.unitOf(id), id.replace(/~>$/, "")].find((x) => x && shown.has(x)) || "";

  // Returns the relations between the elements of a module that its card shows. A relation passes
  // through what the card leaves out, such as local functions and queries. `paths` holds the first
  // and the last use of each way from one element to the other. `endOf` finds the element at which a relation ends.
  const relationsOf = (ix, module, elementOf, endOf = elementOf) => {
    const found = new Map();
    const add = (from, to, kind, first, last) => {
      if (!from || !to || from === to || ix.unitOf(to) === from) return;
      const key = `${from}|${to}|${kind}`;
      if (!found.has(key)) found.set(key, { from, to, kind, paths: [] });
      found.get(key).paths.push([first.id, last.id]);
    };
    for (const r of ix.model.routines) {
      const from = ix.moduleOf(r.id) === module ? elementOf(r.id) : "";
      if (!from) continue;
      for (const first of ix.out(r.id)) {
        const seen = new Set(), queue = [first];
        for (const e of queue) {
          if (e.kind === "consume" || ix.moduleOf(e.to) !== module) continue;
          const to = endOf(e.to, e.kind === "publish" ? e.event : "");
          if (to) add(from, to, e.kind === "publish" ? "event" : "use", first, e);
          else if (ix.routines.has(e.to) && !seen.has(e.to)) { seen.add(e.to); queue.push(...ix.out(e.to)); }
        }
      }
    }
    for (const e of ix.model.edges) if (e.kind === "consume" && ix.moduleOf(e.from) === module && ix.moduleOf(e.to) === module) add(elementOf(e.from, e.event), endOf(e.to), "consume", e, e);
    return [...found.values()];
  };

  const KINDS = ["service", "type", "view", "entity", "stream"], COLUMN = 46, ROW = 9;

  // Assigns the nodes of a card to columns from left to right, and orders each column so that few
  // lines cross. A node has `id`, `kind`, `w`, and `h`. A stream has `events` with their identifiers.
  // The function sets `implied` on a relation whose ends other relations connect as well.
  // `gaps` holds the distance between the columns and between the nodes of a column. A service can have `rows` with
  // the identifiers of its methods, and an event then leads to the row of its consumer. With `gaps.direct`, a use through
  // a query does not stand for a direct use, and a query that no node uses is beside what it reads.
  const arrange = (nodes, relations, gaps = { column: COLUMN, row: ROW }) => {
    const holder = new Map(nodes.flatMap((n) => [[n.id, n], ...(n.events || n.rows || []).map((e) => [e, n])])), out = new Map(nodes.map((n) => [n, new Set()])), ends = (r) => [holder.get(r.from), holder.get(r.to)];
    // The changes of an entity lead to the service that consumes them.
    const forward = relations.filter((r) => (r.kind !== "consume" || ends(r)[0].kind !== "stream") && ends(r)[0] !== ends(r)[1]);
    // A relation that closes a cycle has no effect on the columns.
    const state = new Map(), visit = (n) => {
      state.set(n, 1);
      for (const r of forward) if (ends(r)[0] === n) { const to = ends(r)[1]; if (state.get(to) === 1) r.back = true; else { out.get(n).add(to); if (!state.has(to)) visit(to); } }
      state.set(n, 2);
    };
    for (const n of [...nodes].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))) if (!state.has(n)) visit(n);
    const rank = (floor) => {
      const at = new Map(nodes.map((n) => [n, n.kind === "entity" ? floor : 0]));
      for (let k = 0; k < nodes.length; k++) for (const [a, next] of out) for (const b of next) at.set(b, Math.max(at.get(b), at.get(a) + 1));
      return at;
    };
    const free = rank(0), entities = nodes.filter((n) => n.kind === "entity"), first = entities.filter((n) => !entities.some((m) => out.get(m).has(n)));
    const at = rank(Math.max(0, ...first.map((n) => free.get(n)))), last = Math.max(0, ...nodes.filter((n) => n.kind !== "stream").map((n) => at.get(n)), ...entities.map((n) => at.get(n) + 1).filter(() => nodes.some((n) => n.kind === "stream")));
    for (const n of nodes) if (n.kind === "stream") at.set(n, Math.max(at.get(n), last));
    if (gaps.direct) for (const n of nodes) if (n.kind === "view" && out.get(n).size && ![...out.values()].some((next) => next.has(n))) at.set(n, Math.max(0, Math.min(...[...out.get(n)].map((b) => at.get(b))) - 1));
    const used = [...new Set(at.values())].sort((a, b) => a - b);
    for (const n of nodes) n.column = used.indexOf(at.get(n));

    // A relation is implied when a longer way leads from its source to its target. `main` keeps a line to each element that it uses.
    const steps = new Map();
    for (const r of forward) if (!r.back) { if (!steps.has(r.from)) steps.set(r.from, new Set()); steps.get(r.from).add(r.to); }
    const leads = (from, to) => { const seen = new Set(), queue = [...(steps.get(from) || [])].filter((x) => x !== to); for (const x of queue) for (const y of gaps.direct && holder.get(x).kind === "view" ? [] : steps.get(x) || []) { if (y === to) return true; if (!seen.has(y)) { seen.add(y); queue.push(y); } } return false; };
    for (const r of forward) r.implied = !r.back && r.kind !== "consume" && holder.get(r.from).kind !== "main" && leads(r.from, r.to);

    // A line that passes a column takes a place in it.
    const columns = used.map(() => []), links = [];
    for (const n of nodes) columns[n.column].push(n);
    for (const r of forward) {
      const [a, b] = ends(r);
      if (r.implied || r.back || b.column <= a.column) continue;
      r.stops = [];
      let from = a;
      for (let c = a.column + 1; c < b.column; c++) { const stop = { stop: true, w: 0, h: 6, column: c }; columns[c].push(stop); r.stops.push(stop); links.push([from, stop, r]); from = stop; }
      links.push([from, b, r]);
    }
    const spread = () => {
      const tall = columns.map((c) => c.reduce((s, n) => s + n.h, 0) + gaps.row * (c.length - 1)), height = Math.max(...tall);
      columns.forEach((c, i) => { let y = (height - tall[i]) / 2; for (const n of c) { n.y = y; y += n.h + gaps.row; } });
      return height;
    };
    // The height at which a line meets a node: the row of an event, the first row of a service, or the middle.
    const listed = (n) => n.events || n.rows || [], row = (n, id) => n.stop ? n.y + n.h / 2 : listed(n).includes(id) ? n.y + n.head + (listed(n).indexOf(id) + 0.5) * n.each : n.head ? n.y + n.head / 2 : n.y + n.h / 2;
    const crossings = () => {
      let sum = 0;
      for (let i = 0; i < links.length; i++) for (let j = i + 1; j < links.length; j++) {
        const [a, b, r] = links[i], [c, d, s] = links[j];
        if (a.column === c.column && (row(a, r.from) - row(c, s.from)) * (row(b, r.to) - row(d, s.to)) < 0) sum++;
      }
      return sum;
    };
    const mean = (list) => list.length ? list.reduce((s, x) => s + x, 0) / list.length : null;
    let best = null;
    spread();
    const note = () => { const now = crossings(); if (!best || now < best.now) best = { now, columns: columns.map((c) => [...c]), events: nodes.map((n) => n.events && [...n.events]) }; };
    note();
    for (let round = 0; round < 12; round++) {
      const down = round % 2 === 0;
      for (let k = 0; k < columns.length; k++) {
        const c = columns[down ? k : columns.length - 1 - k];
        for (const n of c) n.pull = mean(links.filter((l) => l[down ? 1 : 0] === n).map(([a, b, r]) => down ? row(a, r.from) : row(b, r.to))) ?? n.y + n.h / 2;
        c.sort((a, b) => a.pull - b.pull);
        if (down) for (const n of c) if (n.events) { const pull = new Map(n.events.map((e, i) => [e, mean(links.filter((l) => l[1] === n && l[2].to === e).map(([a, , r]) => row(a, r.from))) ?? 1e6 + i])); n.events.sort((a, b) => pull.get(a) - pull.get(b)); }
        spread();
      }
      note();
    }
    best.columns.forEach((c, i) => { columns[i] = c; });
    nodes.forEach((n, i) => { if (n.events) n.events = best.events[i]; });
    const height = spread(), consumed = relations.filter((r) => r.kind === "consume" && ends(r)[0].kind === "stream");
    // The consumers of a service have the order of their events. The lowest event then has the innermost line to the lowest consumer, and the lines do not cross.
    const above = new Map(consumed.map((r) => [r.to, row(ends(r)[0], r.from)]));
    for (const n of nodes) if (n.rows) n.rows.sort((a, b) => (above.get(a) || 0) - (above.get(b) || 0));
    const lane = (r) => gaps.lane ? r.to : ends(r)[1], returns = [...new Set((gaps.lane ? [...consumed].sort((a, b) => above.get(b.to) - above.get(a.to)) : consumed).map(lane))], apart = gaps.lane || 8;
    let x = returns.length ? 16 + (gaps.lane ? (returns.length - 1) * gaps.lane : 0) : 0;
    columns.forEach((c) => { const w = Math.max(...c.map((n) => n.w)); for (const n of c) { n.x = x; n.end = x + w; if (n.stop) n.w = w; } x += w + gaps.column; });
    const right = x - gaps.column, width = right + (returns.length ? 12 + returns.length * apart : 0);

    // Each relation becomes a path. The events that a service of the module consumes return below the nodes.
    for (const r of relations) {
      const [a, b] = ends(r);
      if (r.kind === "consume" && a.kind === "stream") {
        const k = returns.indexOf(lane(r)), y = height + 14 + k * apart, side = right + 12 + k * apart, left = b.x - 14 - k * (gaps.lane || 3);
        r.d = drawn([[a.x + a.w, row(a, r.from)], [side, row(a, r.from)], [side, y], [left, y], [left, row(b, r.to)], [b.x - 2, row(b, r.to)]], 9);
        continue;
      }
      const ahead = b.column > a.column, y0 = row(a, r.from) + (ahead ? 0 : 7), y1 = row(b, r.to) + (ahead ? 0 : 7), points = [[ahead ? a.end : a.x, y0], ...(r.stops || []).flatMap((s) => [[s.x, row(s)], [s.x + s.w, row(s)]]), [ahead ? b.x - 2 : b.x + b.w + 2, y1]];
      r.d = ahead ? `M${a.x + a.w},${y0}L${points[0]}` : `M${points[0]}`;
      for (let i = 1; i < points.length; i++) {
        const [px, py] = points[i - 1], [qx, qy] = points[i];
        r.d += i % 2 === 0 && r.stops ? `L${qx},${qy}` : `C${(px + qx) / 2},${py} ${(px + qx) / 2},${qy} ${qx},${qy}`;
      }
    }
    return { width, height: height + (returns.length ? 14 + returns.length * apart : 0), crossings: best.now };
  };

  // --------------------------------------------------------------- page --

  const TONES = ["mint", "amber", "violet", "sky", "rose", "teal", "olive", "slate"];
  const SVG = "http://www.w3.org/2000/svg";
  const svg = (tag, props, ...kids) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(props)) n.setAttribute(k, v); n.append(...kids); return n; };
  // The number of uses in a label.
  const SHOWN = 3;
  // The reader's choices apply until the page is loaded again.
  const choices = { open: new Set(), plans: new Map() };

  // The view of one module: the distances in its diagram, the length of a line to a satellite, and the largest scale.
  const ROOMY = { column: 88, row: 18, direct: true, lane: 10 }, TIE = 130, SCALE = 1.7;
  const FACTS = 30, brief = (items) => {
    const out = [];
    let long = 0;
    for (const x of items) { if (out.length && long + x.length > FACTS) break; out.push(x); long += x.length + 3; }
    return out.join(" \u00b7 ") + (items.length > out.length ? ` +${items.length - out.length}` : "");
  };

  // ------------------------------------------------- zoom between two views --

  const ZOOM = 560, STEPS = 28, FARTHEST = 4;
  let landing = null;
  // Ends a zoom at once, so that only the new view remains.
  const land = () => { if (landing) landing(); };
  // Zooms between a view that has a module as a card or as a satellite, and the view of that module. The card becomes
  // the frame of the view, and what is around the card moves away with it. `opening` states the direction, and the
  // view that the reader leaves is `outer` when a module opens and `inner` when it closes.
  const zoom = (outer, inner, id, opening) => {
    land();
    const left = opening ? outer.page : inner.page, now = opening ? inner.page : outer.page, host = now.parentNode;
    if (!host || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // The view that the reader leaves returns as a picture. Its place in the page is necessary for the measurements.
    left.inert = true;
    if (opening) now.before(left); else now.after(left);
    const card = outer.anchor(id), frame = inner.anchor(id);
    if (!card || !frame) return left.remove();
    const looks = [card, frame].map(({ el: at }) => { const s = getComputedStyle(at); return { backgroundColor: s.backgroundColor, borderColor: s.borderTopColor, boxShadow: s.boxShadow }; });
    const shell = Object.assign(document.createElement("div"), { className: "zoom-frame", ariaHidden: "true" }), pages = [outer.page, inner.page];
    host.prepend(shell);
    for (const p of pages) p.classList.add("is-zooming");
    for (const { el: at } of [card, frame]) at.classList.add("is-hollow");
    const c = card.rect, f = frame.rect, ratio = Math.sqrt((f.w * f.h) / (c.w * c.h)), most = Math.max(1, Math.min(FARTHEST, Math.max(f.w / c.w, f.h / c.h)));
    const mix = (a, b, p) => a + (b - a) * p, move = (at, r, k) => `translate(${r.x + r.w / 2 - (at.x + at.w / 2) * k}px, ${r.y + r.h / 2 - (at.y + at.h / 2) * k}px) scale(${k})`;
    const steps = Array.from({ length: STEPS + 1 }, (_, i) => {
      const u = i / STEPS, p = Math.abs(ratio - 1) < 0.01 ? u : (Math.pow(ratio, u) - 1) / (ratio - 1), r = { x: mix(c.x, f.x, p), y: mix(c.y, f.y, p), w: mix(c.w, f.w, p), h: mix(c.h, f.h, p) }, away = mix(1, most, p);
      return {
        shell: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, borderWidth: `${mix(card.border, frame.border, p)}px`, borderRadius: `${mix(card.radius, frame.radius, p)}px` },
        outer: { transform: move(card.at, r, card.k * away) },
        // The contents of the card stay inside the frame, although its proportions change.
        card: { transform: `scale(${Math.min(r.w / c.w, r.h / c.h) / away})` },
        inner: { transform: move(frame.at, r, frame.k * Math.min(r.w / f.w, r.h / f.h)) },
      };
    });
    // The easing of the reverse direction is the mirror image, so that both directions start and end alike.
    const running = [], run = (at, frames, options = {}) => { if (at) running.push(at.animate(frames, { duration: ZOOM, easing: opening ? "cubic-bezier(0.45, 0, 0.15, 1)" : "cubic-bezier(0.85, 0, 0.55, 1)", fill: "both", direction: opening ? "normal" : "reverse", ...options })); };
    run(shell, steps.map((s) => s.shell));
    run(shell, looks);
    run(outer.board, steps.map((s) => s.outer));
    run(outer.board, [{ opacity: 1 }, { opacity: 0, offset: 0.6 }, { opacity: 0 }]);
    run(card.el, steps.map((s) => s.card));
    run(inner.board, steps.map((s) => s.inner));
    run(inner.board, [{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1, offset: 0.85 }, { opacity: 1 }]);
    // The other modules appear when the frame is almost in its place, because the smaller contents leave no room for them before.
    for (const at of inner.board.querySelectorAll(".satellite, .ties")) run(at, [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: getComputedStyle(at).opacity }]);
    const end = () => {
      if (landing !== end) return;
      landing = null;
      clearTimeout(timer);
      left.remove();
      shell.remove();
      for (const { el: at } of [card, frame]) at.classList.remove("is-hollow");
      for (const a of running) a.cancel();
      // The final style applies before the transitions return.
      for (const p of pages) { p.getBoundingClientRect(); p.classList.remove("is-zooming"); }
    };
    landing = end;
    running[0].onfinish = end;
    // A hidden window can hold the animation, so a timer ends it as well.
    const timer = setTimeout(end, ZOOM + 200);
  };

  // Returns the page of the map with its functions. `ctx.pick(id, event)` selects an element, and `ctx.open(id)` opens
  // one. The page shows all modules, or one module with the others as satellites when the state has a module in focus
  // or the program has one module. With `ctx.entry`, the view of the module that contains `main` shows it with a line to
  // each element that it uses. `ctx.least` is the smallest scale, below which the page scrolls. `ctx.session` holds the
  // choices of the reader when the page does not share them with the other maps.
  Atlas.modules = (ctx) => {
    const { ix, el } = ctx, all = Atlas.flows(ix), tone = new Map(ix.model.modules.map((m, i) => [m.id, TONES[i % TONES.length]]));
    const page = el("div", { class: "modules", tabindex: -1 }), board = el("div", { class: "board" });
    page.append(board);
    const session = ctx.session || choices;
    let current = null, chosen = "", space = 0;

    const pick = (id, text, props = {}) => el("button", { type: "button", "data-id": id, onclick: (e) => ctx.pick(id, e), ...props }, code(el, text));
    // The endpoints of a service are the methods that a caller outside the service reaches. They
    // are in source order, and the ones with an external route come first.
    const external = new Set(ix.model.routes.filter((r) => r.external).map((r) => r.routine)), routed = new Set(ix.model.routes.map((r) => r.routine));
    const endpoints = (service) => {
      const list = ix.model.routines.filter((r) => r.kind === "service" && r.unit === service && (r.published || routed.has(r.id)));
      return [...list.filter((r) => external.has(r.id)), ...list.filter((r) => !external.has(r.id))];
    };
    const reach = new Map(), reachOf = (id) => { if (!reach.has(id)) reach.set(id, Atlas.reachOf(ix, id)); return reach.get(id); };
    // A service is a part of its module. A click shows or hides its endpoints.
    // The view of one module lists the endpoints and then the consumers of each service.
    const consumers = (service) => ix.model.routines.filter((r) => r.kind === "consumer" && r.unit === service).map((r) => r.id);
    const rowsOf = (id) => [...endpoints(id).map((r) => r.id), ...consumers(id)];
    const listing = (n) => el("div", { class: "element is-service" }, pick(n.id, bare(n.id)), n.rows.length ? el("div", { class: "endpoints" }, n.rows.map((id) => {
      const r = ix.routines.get(id), at = pick(id, r.label, { title: r.signature, class: r.kind === "consumer" ? "is-consumer" : null });
      if (external.has(id)) at.append(el("span", { class: "is-aside" }, " external"));
      return at;
    })) : null);
    const service = (u) => {
      const list = endpoints(u.id), key = `service|${u.id}`, open = session.open.has(key);
      if (!list.length) return el("div", { class: "element is-service" }, pick(u.id, bare(u.id)));
      const flip = () => { if (open) session.open.delete(key); else session.open.add(key); draw(); board.querySelector(`.service[data-id="${CSS.escape(u.id)}"]`).focus({ preventScroll: true }); };
      const chip = el("button", { type: "button", class: "service", "data-id": u.id, "aria-expanded": String(open), title: `${open ? "Hide" : "Show"} the endpoints of ${bare(u.id)}`, onclick: flip }, code(el, bare(u.id)), el("span", { class: "is-aside" }, ` ${list.length}`));
      return el("div", { class: "element is-service" }, chip, open ? el("div", { class: "endpoints" }, list.map((r) => { const at = pick(r.id, bare(r.id), { title: r.signature }); if (external.has(r.id)) at.append(el("span", { class: "is-aside" }, " external")); return at; })) : null);
    };
    // The views of a module that another module uses, and the types that another module uses or
    // whose methods lead to an entity, a service, or an event.
    const targets = (m) => all.filter((f) => f.to === m.id).flatMap((f) => f.targets);
    const works = (id) => [...reachOf(id)].some((p) => ix.units.has(p) && ["entity", "service", "stream"].includes(ix.units.get(p).kind));
    const views = (m) => [...new Set(targets(m).filter((t) => ix.routines.has(t) && ix.routines.get(t).kind === "view"))];
    const types = (m) => [...new Set([...targets(m), ...ix.model.routines.filter((r) => r.kind === "struct" && ix.moduleOf(r.id) === m.id && works(r.id)).map((r) => r.id)].map((id) => typeOf(ix, id)))].filter(Boolean);
    // The elements of a module, and the relations between them.
    // `whole` adds the queries and the views that only the module itself uses.
    // `entry` adds `main` when the module has other elements.
    const insideOf = (m, whole, entry) => {
      const units = (kind) => ix.unitsOf(m.id).filter((u) => u.kind === kind).map((u) => ({ id: u.id, kind, unit: u })), nodes = [...units("service"), ...types(m).map((id) => ({ id, kind: "type" })), ...(whole ? ix.model.routines.filter((r) => ["view", "query"].includes(r.kind) && ix.moduleOf(r.id) === m.id).map((r) => r.id) : views(m)).map((id) => ({ id, kind: "view" })), ...units("entity"), ...units("stream")];
      if (entry && nodes.length && ix.moduleOf(ix.model.program.entry) === m.id) nodes.unshift({ id: ix.model.program.entry, kind: "main" });
      for (const n of nodes) if (n.kind === "stream") n.events = n.unit.events.map((e) => `${n.id}${e.label}`);
      const elementOf = elementsOf(ix, new Set(nodes.flatMap((n) => [n.id, ...(n.events || [])])));
      const rows = new Set();
      if (whole) for (const n of nodes) if (n.kind === "service") { n.rows = rowsOf(n.id); for (const id of n.rows) rows.add(id); }
      return { nodes, elementOf, relations: relationsOf(ix, m.id, elementOf, (id, event) => rows.has(id) ? id : elementOf(id, event)) };
    };
    const insides = new Map(ix.model.modules.map((m) => [m.id, insideOf(m)]));
    // A module that holds nothing but `main` and has no arrow is not a part of the map.
    const linked = new Set(all.flatMap((f) => [f.from, f.to])), visible = ix.model.modules.filter((m) => ix.single || linked.has(m.id) || insides.get(m.id).nodes.length || !ix.unitsOf(m.id).some((u) => u.kind === "entry"));
    const focus = ix.modules.has(ctx.state.focus) ? ctx.state.focus : visible.length === 1 ? visible[0].id : "";
    if (focus) insides.set(focus, insideOf(ix.modules.get(focus), true, ctx.entry));
    // Each arrow starts at the element that contains the use, or at the event that the program delivers,
    // and it ends at the element that owns the used routine. An arrow of several elements has no single end.
    for (const f of all) {
      const only = (found) => { const ids = [...new Set(found)]; return ids.length === 1 ? ids[0] : ""; }, { elementOf } = insides.get(f.from);
      f.owners = new Map(f.targets.map((t) => [t, new Set()]));
      const sources = [], seen = new Set(), queue = f.roots.map((r) => [r, elementOf(r)]);
      for (const [r, element] of queue) for (const e of ix.out(r)) {
        if (f.targets.includes(e.to)) { sources.push(element); f.owners.get(e.to).add(element); }
        const next = [e.to, elementOf(e.to) || element], key = next.join("|");
        if (e.kind !== "consume" && ix.moduleOf(e.to) === f.from && ix.routines.has(e.to) && !seen.has(key)) { seen.add(key); queue.push(next); }
      }
      f.source = f.kind === "delivery" ? elementOf(f.trigger) : only(sources);
      f.target = only(f.targets.map((t) => insides.get(f.to).elementOf(t)));
    }
    // An event with a delay has a timer. The delay is the title of its row.
    const timer = (delay) => svg("svg", { class: "timer", width: 16, height: 16, role: "img", "aria-label": delay }, svg("path", { class: "line", d: "M13.5,9A5.5,5.5 0 1 1 2.5,9A5.5,5.5 0 1 1 13.5,9M8,9V5.8M6.2,1.2H9.8M8,1.2V3.5M12.6,3.6L13.6,4.6" }));
    // The second line of an element in the view of one module.
    const facts = (n) => {
      const own = (kind, unit = n.id) => ix.model.routines.filter((r) => r.kind === kind && r.unit === unit), open = (labels) => labels.filter((x) => !x.startsWith("_"));
      if (n.kind === "main") return "entry point";
      if (n.kind === "service") {
        const calls = endpoints(n.id).length, events = consumers(n.id).length;
        return [calls && Atlas.plural(calls, "endpoint"), events && Atlas.plural(events, "consumer")].filter(Boolean).join(" \u00b7 ");
      }
      if (n.kind === "entity") return brief([...new Set(open([...n.unit.fields.map((f) => f.label), ...own("entity").map((r) => r.label)]))]);
      if (n.kind === "type") return brief(open(ix.model.routines.filter((r) => typeOf(ix, r.id) === n.id).map((r) => r.id.slice(r.id.lastIndexOf(".") + 1))));
      if (n.kind === "view") { const read = [...reachOf(n.id)].filter((id) => ix.units.has(id) && ix.units.get(id).kind === "entity"); return read.length ? `reads ${read.map(bare).join(", ")}` : ""; }
      return Atlas.plural(new Set(ix.out(n.id).filter((e) => e.kind === "consume").map((e) => e.to)).size, "consumer");
    };
    const card = (m) => {
      const node = (n) => {
        const at = plain(n);
        if (!focus) return at;
        // Each kind of element has its colour, and the first button of an element states facts about it.
        at.dataset.sort = n.kind;
        const head = at.firstChild, text = facts(n);
        head.classList.add("head-line");
        if (text) head.append(el("span", { class: "facts" }, text));
        return at;
      };
      const plain = (n) => {
        if (n.kind === "service") return n.rows ? listing(n) : service(n.unit);
        if (n.kind !== "stream") return el("div", { class: `element is-${n.kind}` }, pick(n.id, bare(n.id)));
        return el("div", { class: "element is-stream" }, pick(n.id, bare(n.id), { class: "stream" }), n.events.map((id) => { const event = id.slice(n.id.length), times = timing(ix, n.id, event).split(", ").filter(Boolean), delays = times.filter((t) => t.startsWith("after ")), rest = times.filter((t) => !delays.includes(t)).join(", "), row = pick(id, `${event}${rest ? ` ${rest}` : ""}`); if (delays.length) { row.append(timer(delays.join(", "))); row.title = delays.join(", "); } return row; }));
      };
      const { nodes } = insides.get(m.id);
      // A click on a card opens the view of its module. The title in that view selects the module.
      const enter = focus ? {} : { onclick: (e) => { if (!e.target.closest("button, .relation")) ctx.open(m.id); } };
      if (focus && visible.length === 1) return el("section", { class: "module is-focus is-bare", "data-module": m.id, "aria-label": `Module ${m.label}` }, nodes.length ? el("div", { class: "inside" }, nodes.map(node)) : el("p", { class: "is-aside" }, "No service, entity, or event"));
      return el("section", { class: focus ? "module is-focus" : "module", "data-module": m.id, "data-tone": tone.get(m.id), "aria-label": `Module ${m.label}`, ...enter },
        el("header", {}, el("button", { type: "button", class: "title", "data-id": m.id, onclick: (e) => focus ? ctx.pick(m.id, e) : ctx.open(m.id) }, ix.single && m.label === "main" ? ix.model.program.name || m.label : m.label)),
        nodes.length ? el("div", { class: "inside" }, nodes.map(node)) : el("p", { class: "is-aside" }, "No service, entity, or event"));
    };
    // Measures the nodes of a card and draws the diagram in it.
    const furnish = (m, section) => {
      const host = section.querySelector(".inside"), title = section.querySelector(".title"), box = { title: title ? title.offsetLeft + title.offsetWidth + 8 : 0, parts: new Map(), marks: [] };
      if (!host) return box;
      const { nodes, relations } = insides.get(m.id), parts = [...host.children];
      nodes.forEach((n, i) => {
        const at = parts[i];
        Object.assign(n, { at, w: at.offsetWidth, h: at.offsetHeight, head: n.kind === "stream" || n.kind === "service" ? at.firstChild.offsetHeight + 2 * at.firstChild.offsetTop : 0 });
        if (n.rows && n.rows.length) n.each = at.lastChild.lastChild.offsetHeight;
        if (n.kind === "stream") n.each = n.events.length ? at.lastChild.offsetHeight : 0;
      });
      const size = arrange(nodes, relations, focus ? ROOMY : undefined), sorts = new Map(nodes.map((n) => [n.id, n.kind]));
      for (const n of nodes) {
        Object.assign(n.at.style, { left: `${n.x}px`, top: `${n.y}px` });
        if (n.events) for (const id of n.events) n.at.append(n.at.querySelector(`[data-id="${CSS.escape(id)}"]`));
      }
      for (const n of nodes) if (n.rows) for (const id of n.rows) n.at.lastChild.append(n.at.querySelector(`[data-id="${CSS.escape(id)}"]`));
      Object.assign(host.style, { width: `${size.width}px`, height: `${size.height}px` });
      const lines = svg("svg", { class: "relations", width: size.width, height: size.height, "aria-hidden": "true" });
      relations.forEach((r) => {
        r.line = svg("g", { class: `relation${r.implied ? " is-implied" : ""}`, "data-kind": r.kind }, svg("path", { class: "hit", d: r.d }), svg("path", { class: "line", d: r.d }));
        r.line.relation = r;
        if (focus && r.kind === "use") r.line.dataset.sort = sorts.get(r.to) || "service";
        const line = r.line.lastChild, long = line.getTotalLength ? line.getTotalLength() : 0, end = line.getPointAtLength(long), before = line.getPointAtLength(Math.max(0, long - 3)), turn = Math.atan2(end.y - before.y, end.x - before.x) * 180 / Math.PI;
        r.line.append(svg("path", { class: "head", d: "M1,0L-6,-3.5L-6,3.5Z", transform: `translate(${end.x},${end.y}) rotate(${turn})` }));
        // Lines that share an end have their dashes at the same places there.
        if (r.kind === "consume") line.style.strokeDashoffset = `${-long}px`;
        if (!r.implied) for (let k = 0; k <= long; k += 8) { const p = line.getPointAtLength(k); box.marks.push([p.x, p.y]); }
        for (let i = 0; i < 3; i++) r.line.append(svg("circle", { class: "dot", r: 2.5 }));
        r.trace = Array.from({ length: Math.ceil(long / 4) + 1 }, (_, k) => line.getPointAtLength(Math.min(long, k * 4)));
        r.line.dataset.time = Math.max(0.9, long / 170);
        lines.append(r.line);
      });
      host.prepend(lines);
      const x = host.offsetLeft + section.clientLeft, y = host.offsetTop + section.clientTop;
      box.marks = box.marks.map((p) => [p[0] + x, p[1] + y]);
      for (const n of nodes) {
        box.parts.set(n.id, { x: x + n.x, y: y + n.y, w: n.w, h: n.h });
        if (n.events) n.events.forEach((id, i) => box.parts.set(id, { x: x + n.x, y: y + n.y + n.head + i * n.each, w: n.w, h: n.each, row: true }));
      }
      return box;
    };
    const label = (f) => {
      const open = session.open.has(f.id), shown = open || f.targets.length <= SHOWN + 1 ? f.targets : f.targets.slice(0, SHOWN), rest = f.targets.length - shown.length;
      const more = rest || (open && f.targets.length > SHOWN + 1) ? el("button", { type: "button", class: "more", onclick: () => { if (open) session.open.delete(f.id); else session.open.add(f.id); draw(); } }, rest ? `+${rest} more` : "fewer") : null;
      if (f.kind === "delivery") return el("div", { class: "flow-label", "data-flow": f.id, "data-kind": f.kind }, el("div", { class: "above" }, pick(f.trigger, bare(f.trigger))), el("div", { class: "below" }, shown.map((t) => pick(t, `to ${bare(t)}`)), more));
      const why = f.kind === "event" ? pick(f.trigger, `on ${bare(f.trigger)}`) : f.roots.length === 1 ? pick(f.roots[0], `in ${bare(f.roots[0])}`) : f.kind === "call" ? el("span", { class: "is-aside" }, `in ${f.roots.length} methods`) : null;
      return el("div", { class: "flow-label", "data-flow": f.id, "data-kind": f.kind }, el("div", { class: "above" }, shown.map((t) => pick(t, signature(ix, t))), more), el("div", { class: "below" }, why));
    };

    // Three dots move along each line that is running.
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let moving = false;
    const place = (now) => {
      const lines = board.isConnected && !still.matches ? board.querySelectorAll(":is(.flow, .relation).is-running") : [];
      for (const g of lines) {
        const line = g.querySelector(".line"), long = line.getTotalLength();
        g.querySelectorAll(".dot").forEach((dot, i) => { const p = line.getPointAtLength(((now / 1000 / g.dataset.time + i / 3) % 1) * long); dot.setAttribute("cx", p.x); dot.setAttribute("cy", p.y); });
      }
      return lines.length > 0;
    };
    const run = (now) => { moving = place(now); if (moving) requestAnimationFrame(run); };

    const known = new Map();
    const partsOf = (f, only = "") => { const key = `${f.id}|${only}`; if (!known.has(key)) known.set(key, Atlas.partsOf(ix, f, only)); return known.get(key); };
    const states = (f, id) => f.trigger === id || f.targets.includes(id) || f.roots.includes(id);

    // The pointer on a flow emphasizes the flow and the elements of its operation. The pointer on an
    // element, or the selection, emphasizes each place that states it and the flows that it takes part in.
    // The pointer on the line of an event emphasizes the way of the event: what publishes it, the services
    // that consume it, and what they do. Where the lines of several events lie on each other, it
    // emphasizes only those lines. The pointer on another line in a card emphasizes the line and its ends.
    // `over` holds the flow and the element, the lines in a card, or the satellite under the pointer.
    const light = (over) => {
      const id = over ? over.id : chosen, module = !over && ix.modules.has(chosen) ? chosen : "", lit = new Set(), parts = new Set(), passed = new Set(), near = new Set();
      const take = (found) => { for (const p of found) parts.add(p); for (const e of found.edges) passed.add(e); };
      const lines = over && over.relations || [], ways = new Set(lines.filter((r) => r.kind !== "use").map((r) => r.kind === "event" ? r.to : r.from)), way = ways.size === 1 ? [...ways][0] : "", running = new Set(lines);
      for (const r of lines) parts.add(r.from).add(r.to);
      for (const { relations } of ways.size ? insides.values() : []) for (const r of relations) {
        if ((r.kind === "consume" && r.from === way) || (r.kind === "event" && ways.has(r.to) && lines.some((l) => l.kind === "consume" && l.from === r.to))) { running.add(r); parts.add(r.from).add(r.to); }
      }
      // The pointer on a satellite emphasizes the elements that take part in an interaction with its module.
      if (over && over.module) for (const f of all) {
        if (f.from === focus && f.to === over.module) { if (f.trigger) parts.add(f.trigger); for (const r of f.roots) parts.add(r); for (const found of f.owners.values()) for (const p of found) parts.add(p); }
        if (f.to === focus && f.from === over.module) for (const t of f.targets) parts.add(t).add(insides.get(focus).elementOf(t));
      }
      if (way) for (const e of ix.model.edges) if (e.kind === "consume" && [`${e.from}${e.event}`, e.from, e.from.replace(/~>$/, "")].includes(way)) take(reachOf(e.to));
      for (const { flow: f } of current ? current.routes : []) {
        if (over && over.flow === f.id) { lit.add(f.id); take(partsOf(f, f.targets.includes(id) ? id : "")); }
        else if (way && f.trigger.replace(/~>$/, "") === way) lit.add(f.id);
        else if (module ? f.from === module || f.to === module : id && (states(f, id) || (!(over && over.flow) && partsOf(f).has(id)))) lit.add(f.id);
      }
      // A service method in a card is an operation of its own.
      const method = !(over && over.flow) && ix.routines.has(id) && (ix.routines.get(id).kind === "service" || (!!focus && ix.routines.get(id).kind === "consumer"));
      if (method) take(reachOf(id));
      // Inside the cards, an operation emphasizes the relations that it passes, and an element emphasizes its own relations.
      const events = new Set(over && over.flow && current ? current.routes.filter((r) => r.flow.id === over.flow).map((r) => r.flow.trigger) : []);
      const operation = method || !!way || !!(over && over.flow), held = (x) => x === id || ix.unitOf(x) === id;
      for (const { relations } of insides.values()) for (const r of relations) {
        const is = operation ? (r.kind === "event" && events.has(r.to)) || r.paths.some(([a, b]) => passed.has(a) && passed.has(b)) : !module && !!id && (held(r.from) || held(r.to));
        // The lines into a method of a service lead to its row.
        const into = method && r.to === id;
        if (into) near.add(r.from);
        if (r.line) { r.line.classList.toggle("is-lit", is || into || running.has(r)); r.line.classList.toggle("is-running", running.has(r)); }
        if (is && (!operation || events.has(r.to))) near.add(r.from).add(r.to);
      }
      const same = (n) => !!id && (n.dataset.id === id || ix.unitOf(n.dataset.id) === id || typeOf(ix, n.dataset.id) === id);
      let marked = 0;
      for (const n of board.querySelectorAll("[data-id]")) {
        const inCard = !n.closest(".flow-label"), is = !module && (same(n) || (inCard && parts.has(n.dataset.id)));
        n.classList.toggle("is-part", is);
        n.classList.toggle("is-near", inCard && !is && near.has(n.dataset.id));
        n.classList.toggle("is-selected", n.dataset.id === chosen);
        if (is && inCard) marked++;
      }
      // The head of a service or a stream stands for all of it, so it has no emphasis of its own while single rows have it.
      if (focus) for (const head of board.querySelectorAll(".head-line.is-part")) {
        if (!same(head) && head.closest(".element").querySelector(".is-part:not(.head-line)")) { head.classList.remove("is-part"); head.classList.add("is-near"); }
      }
      board.classList.toggle("has-lit", lit.size + marked > 0);
      board.classList.toggle("has-parts", marked > 0);
      for (const n of board.querySelectorAll("[data-flow]")) { n.classList.toggle("is-lit", lit.has(n.dataset.flow)); n.classList.toggle("is-running", !!over && (over.flow === n.dataset.flow || (!!way && lit.has(n.dataset.flow)))); }
      for (const n of board.querySelectorAll(".module")) n.classList.toggle("is-lit", n.dataset.module === module);
      tie(over, id, way);
      if (over && (over.flow || lines.length)) { if (moving) place(performance.now()); else run(performance.now()); }
    };
    // A card is not an element of an operation, so the pointer on its title or its empty area has no effect.
    const distance = (points, { x, y }) => Math.min(...points.slice(1).map((q, i) => {
      const p = points[i], dx = q.x - p.x, dy = q.y - p.y, t = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(p.x + t * dx - x, p.y + t * dy - y);
    }));
    const overOf = (e) => {
      const other = e.target.closest("[data-other]");
      if (other) return { flow: "", id: "", module: other.dataset.other };
      const flow = e.target.closest("[data-flow]"), part = e.target.closest("[data-id]"), id = part && !ix.modules.has(part.dataset.id) ? part.dataset.id : "";
      if (e.target.closest(".relation")) {
        const own = e.target.closest(".relation"), found = [...new Set([own, ...document.elementsFromPoint(e.clientX, e.clientY).map((n) => n.closest(".relation")).filter(Boolean)])].map((n) => n.relation);
        // Only the nearest line counts, with the lines that lie on it.
        const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(own.getScreenCTM().inverse()), far = found.map((r) => distance(r.trace, at)), least = Math.min(...far);
        return { flow: "", id: "", relations: found.filter((_, i) => far[i] < least + 0.75) };
      }
      return flow || id ? { flow: flow ? flow.dataset.flow : "", id } : null;
    };
    board.addEventListener("pointerover", (e) => light(overOf(e)));
    // The lines under the pointer can change without a new target, because lines in a card lie on each other.
    let under = "";
    board.addEventListener("pointermove", (e) => {
      const over = e.target.closest(".relation") ? overOf(e) : null, now = over ? over.relations.map((r) => `${r.from}|${r.to}|${r.kind}`).join() : "";
      if (over && now !== under) light(over);
      under = now;
    });
    board.addEventListener("pointerleave", () => light(null));

    // The place of a module in this view: its card or its satellite, in the units of the board and in those of the page.
    let camera = { x: 0, y: 0, k: 1 };
    const anchor = (id) => {
      const at = board.querySelector(`.module[data-module="${CSS.escape(id)}"]`) || board.querySelector(`.satellite[data-other="${CSS.escape(id)}"]`);
      if (!at || !current) return null;
      const box = { x: at.offsetLeft, y: at.offsetTop, w: at.offsetWidth, h: at.offsetHeight }, { x, y, k } = camera, s = getComputedStyle(at);
      return { el: at, at: box, k, rect: { x: x + box.x * k, y: y + box.y * k, w: box.w * k, h: box.h * k }, border: parseFloat(s.borderTopWidth) * k, radius: parseFloat(s.borderTopLeftRadius) * k };
    };
    const fit = () => {
      if (!current) return;
      const w = page.clientWidth - space, h = page.clientHeight, k = Math.max(ctx.least || 0, Math.min(focus ? SCALE : 1.1, w / current.width, h / current.height));
      camera = { x: Math.max(0, (w - current.width * k) / 2), y: Math.max(0, (h - current.height * k) / 2), k };
      board.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${k})`;
      page.style.setProperty("--space", `${space}px`);
    };

    // Draws one module with the others as satellites beside it, or above and below it when the map is larger that way.
    const drawOne = () => {
      const m = ix.modules.get(focus), section = card(m), others = visible.filter((o) => o.id !== focus).map((o) => {
        const flows = all.filter((f) => (f.from === focus && f.to === o.id) || (f.to === focus && f.from === o.id));
        return { id: o.id, flows, pull: flows.reduce((sum, f) => sum + (f.to === focus ? -1 : 1), 0), el: el("button", { type: "button", class: `satellite${flows.length ? "" : " is-apart"}`, "data-other": o.id, title: `Open the module ${o.label}`, onclick: () => ctx.open(o.id) }, o.label) };
      }).sort((a, b) => a.pull - b.pull);
      board.style.transform = "none";
      board.style.width = board.style.height = "";
      board.classList.add("is-measured");
      section.style.width = section.style.height = "";
      board.replaceChildren(section, ...others.map((o) => o.el));
      furnish(m, section);
      const box = { w: Math.ceil(section.offsetWidth), h: Math.ceil(section.offsetHeight) }, wide = Math.max(0, ...others.map((o) => Math.ceil(o.el.offsetWidth))), tall = Math.max(0, ...others.map((o) => Math.ceil(o.el.offsetHeight)));
      board.classList.remove("is-measured");
      board.style.width = board.style.height = "0";
      // The first modules use the one in focus more than it uses them, so they are on the left or above.
      const half = Math.floor(others.length / 2), sides = [others.slice(0, half), others.slice(half)], most = Math.max(...sides.map((s) => s.length)), count = sides.filter((s) => s.length).length;
      const across = { w: box.w + count * (wide + TIE), h: Math.max(box.h, most * (tall + 34)) }, above = { w: Math.max(box.w, most * (wide + 34)), h: box.h + count * (tall + TIE * 0.7) };
      const scaleOf = (s) => Math.min(SCALE, page.clientWidth / (s.w + 2 * MARGIN), page.clientHeight / (s.h + 2 * MARGIN)), level = scaleOf(across) >= scaleOf(above), size = level ? across : above;
      const frame = level ? { x: MARGIN + (sides[0].length ? wide + TIE : 0), y: MARGIN, w: box.w, h: size.h } : { x: MARGIN, y: MARGIN + (sides[0].length ? tall + TIE * 0.7 : 0), w: size.w, h: box.h };
      Object.assign(section.style, { left: `${frame.x}px`, top: `${frame.y}px`, width: `${frame.w}px`, height: `${frame.h}px` });
      const lines = svg("svg", { class: "ties", width: size.w + 2 * MARGIN, height: size.h + 2 * MARGIN, "aria-hidden": "true" });
      sides.forEach((side, k) => side.forEach((o, i) => {
        const w = Math.ceil(o.el.offsetWidth), h = Math.ceil(o.el.offsetHeight), share = (i + 0.5) / side.length;
        const x = level ? (k ? frame.x + frame.w + TIE : frame.x - TIE - w) : frame.x + frame.w * share - w / 2, y = level ? frame.y + frame.h * share - h / 2 : (k ? frame.y + frame.h + TIE * 0.7 : frame.y - TIE * 0.7 - h);
        Object.assign(o.el.style, { left: `${x}px`, top: `${y}px` });
        if (!o.flows.length) return;
        // The line leads from the module in focus to the satellite.
        const way = k ? 1 : -1, from = level ? [k ? frame.x + frame.w + 5 : frame.x - 5, y + h / 2] : [x + w / 2, k ? frame.y + frame.h + 5 : frame.y - 5], to = level ? [k ? x - 5 : x + w + 5, y + h / 2] : [x + w / 2, k ? y - 5 : y + h + 5], d = `M${from}L${to}`;
        const g = svg("g", { class: "tie", "data-other": o.id }, svg("path", { class: "hit", d }), svg("path", { class: "line is-plain", d }), svg("g", { class: "strands" }));
        g.ends = { from, to, side: level ? [0, 1] : [1, 0], turn: level ? (way > 0 ? 0 : 180) : way * 90 };
        lines.append(g);
      }));
      board.prepend(lines);
      current = { width: size.w + 2 * MARGIN, height: size.h + 2 * MARGIN, cards: [], routes: [], cells: { cells: [], cols: 1 }, faults: 0, crossings: 0, cost: 0 };
      fit();
      light(null);
    };
    // The kinds of interaction between the module in focus and another one, each with its directions. `id` limits them
    // to the interactions in which an element takes part: it contains the use, it starts it, or it is used.
    const strandsOf = (other, id) => {
      const found = new Map(), { elementOf } = insides.get(focus), holds = (x) => !!x && (x === id || ix.unitOf(x) === id || typeOf(ix, x) === id || elementOf(x) === id);
      for (const f of all) {
        const out = f.from === focus && f.to === other;
        if (!out && !(f.to === focus && f.from === other)) continue;
        for (const t of f.targets) {
          if (id && !holds(f.trigger) && !holds(t) && ![...f.owners.get(t), ...f.starts.get(t)].some(holds)) continue;
          const unit = ix.units.get(ix.unitOf(t)), routine = ix.routines.get(t);
          const sort = f.kind === "delivery" ? "stream" : routine && ["view", "query"].includes(routine.kind) ? "view" : unit && ["service", "entity"].includes(unit.kind) ? unit.kind : "type";
          if (!found.has(sort)) found.set(sort, { sort, out: false, in: false });
          found.get(sort)[out ? "out" : "in"] = true;
        }
      }
      return [...found.values()].sort((a, b) => KINDS.indexOf(a.sort) - KINDS.indexOf(b.sort));
    };
    // The line to a satellite states no kind and no direction until an element that takes part in an interaction is
    // emphasized. The kinds and the directions of that interaction then replace it.
    const tie = (over, id, way) => {
      for (const g of focus ? board.querySelectorAll(".tie") : []) {
        const { other } = g.dataset, on = over ? over.module === other : chosen === other, key = over && over.relations ? way : id, strands = on ? strandsOf(other, "") : key && key !== focus && !(over && over.module) ? strandsOf(other, key) : [];
        const { from, to, side, turn } = g.ends;
        g.querySelector(".strands").replaceChildren(...strands.map((s, i) => {
          const by = (i - (strands.length - 1) / 2) * 13, at = ([x, y]) => [x + side[0] * by, y + side[1] * by], head = (p, angle) => svg("path", { class: "head", d: "M0,0L-13,-6L-13,6Z", transform: `translate(${at(p)}) rotate(${angle})` });
          return svg("g", { "data-sort": s.sort }, svg("path", { class: "line", d: `M${at(from)}L${at(to)}` }), ...(s.out ? [head(to, turn)] : []), ...(s.in ? [head(from, turn + 180)] : []));
        }));
        g.classList.toggle("is-styled", strands.length > 0);
        for (const n of [g, board.querySelector(`.satellite[data-other="${CSS.escape(other)}"]`)]) n.classList.toggle("is-lit", strands.length > 0);
      }
    };

    const draw = () => {
      if (focus) return drawOne();
      const flows = all, present = visible.map((m) => ({ m, el: card(m) }));
      const cards = present.map((c) => c.el), labels = flows.map(label);
      board.style.transform = "none";
      board.style.width = board.style.height = "";
      board.classList.add("is-measured");
      board.replaceChildren(...cards, ...labels);
      const boxes = present.map((c) => furnish(c.m, c.el));
      const sizes = present.map(({ m }, i) => ({ id: m.id, w: Math.ceil(cards[i].offsetWidth), h: Math.ceil(cards[i].offsetHeight), ...boxes[i] }));
      const sized = flows.map((f, i) => ({ ...f, label: { w: Math.ceil(labels[i].offsetWidth), above: labels[i].firstChild.offsetHeight, below: labels[i].lastChild.offsetHeight } }));
      const stage = { w: page.clientWidth, h: page.clientHeight }, key = JSON.stringify([stage, sizes.map((c) => [c.id, c.w, c.h, [...c.parts]]), sized.map((f) => [f.id, f.label])]);
      if (!session.plans.has(key)) session.plans.set(key, plan(sizes, sized, stage, current));
      current = session.plans.get(key);
      board.classList.remove("is-measured");
      // The board itself takes no space, so that the page scrolls only when the scaled cards need it.
      board.style.width = board.style.height = "0";
      current.cards.forEach((c, i) => Object.assign(cards[i].style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px` }));
      const lines = svg("svg", { class: "flows", width: current.width, height: current.height, "aria-hidden": "true" });
      current.routes.forEach((r, n) => {
        const d = drawn(r.points), [x, y] = r.points[r.points.length - 1], [px, py] = r.points[r.points.length - 2], turn = Math.atan2(y - py, x - px) * 180 / Math.PI;
        const g = svg("g", { class: "flow", "data-flow": r.flow.id, "data-kind": r.flow.kind, "data-tone": tone.get(r.flow.to) },
          svg("path", { class: "hit", d }), svg("path", { class: "line", d, id: `flow-${n}` }), svg("path", { class: "head", d: "M0,0L-12,-5.5L-12,5.5Z", transform: `translate(${x},${y}) rotate(${turn})` }));
        const time = Math.max(1.2, r.length * STEP / 170);
        for (let i = 0; i < 3; i++) g.append(svg("circle", { class: "dot", r: 3.5 }));
        g.dataset.time = time;
        lines.append(g);
        const at = labels[flows.findIndex((f) => f.id === r.flow.id)], l = r.label;
        at.classList.toggle("is-flat", l.flat);
        at.classList.toggle("is-left", !!l.left);
        Object.assign(at.style, { left: `${l.x}px`, top: `${l.y}px`, width: `${l.w}px` });
      });
      board.prepend(lines);
      for (const line of lines.querySelectorAll('[data-kind="delivery"] .line')) line.style.strokeDashoffset = `${-line.getTotalLength()}px`;
      fit();
      light(null);
    };
    // Assigns the cards to new places that suit the current size of the window.
    const redraw = () => {
      session.plans.clear();
      current = null;
      draw();
      if (!still.matches) board.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
    };
    // The picture shows the whole map without a selection. The page restores the selection before it paints.
    const picture = () => {
      const kept = chosen, transform = board.style.transform;
      chosen = "";
      board.classList.add("is-still");
      board.style.transform = "none";
      light(null);
      try {
        return Atlas.picture(board, { width: Math.ceil(current.width), height: Math.ceil(current.height), title: focus && visible.length > 1 ? `${ix.model.program.name}-${ix.labelOf(focus)}` : ix.model.program.name });
      } finally {
        chosen = kept;
        board.style.transform = transform;
        light(null);
        board.getBoundingClientRect();
        board.classList.remove("is-still");
      }
    };
    const view = Atlas.modules.current = {
      page, board, draw, fit, redraw, picture, focus, anchor, land,
      // Shows the way from the view `left` to this one.
      from: (left, id) => { if (focus) zoom(left, view, id, true); else zoom(view, left, id, false); },
      title: focus && visible.length > 1 ? `${ix.model.program.name}-${ix.labelOf(focus)}` : ix.model.program.name,
      select(id, width) { chosen = id; space = id ? width : 0; if (current) { fit(); light(null); } },
      plan: () => current, flows: () => all, session,
    };
    return view;
  };

  (Atlas.forms = Atlas.forms || []).push({ id: "modules", label: "Modules", levels: ["units"], whole: true, focuses: true, page: Atlas.modules });
})();
