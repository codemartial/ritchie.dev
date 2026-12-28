// Indexes the program model, lifts its relations to units, modules, and
// containers, and selects the elements and links of the scene for a focus.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const PROGRAM = "program";
  const LINK_KIND = {
    call: "call", message: "message", create: "store", lookup: "store", query: "query", read: "read",
    publish: "publish", cancel: "publish", consume: "consume", lag: "read", rewind: "read",
  };
  const SIGIL = { entry: "()", service: "@", entity: "$", stream: "~>", changes: "~>", queries: "%", functions: "()" };
  const ROUTINE_SIGIL = {
    main: "()", service: "@", consumer: "~>", entity: "$", invariant: "$", query: "%", view: "%", struct: "()", function: "()",
  };
  const NAME = { "()": "function", "@": "service", "$": "entity", "~>": "stream", "%": "query", "::": "module", "->": "client", "r::": "platform", "!": "error", R: "program" };
  const PLACES = {
    "~external": ["External callers", "HTTP", "->"],
    "~internal": ["Internal callers", "HTTP", "->"],
    "~operator": ["Operator", "runs main", "->"],
    "~store": ["Entity store", "transactions"],
    "~log": ["Event log", "streams"],
    "~schedule": ["Schedule", "delayed and recurring events"],
    "~channel": ["Message channels", "asynchronous calls"],
    "~output": ["Standard output", "text"],
    "~clock": ["Clock", "time"],
    "~random": ["Random source", "values"],
  };
  const list = (x) => x || [];
  const push = (map, key, value) => {
    const values = map.get(key);
    if (values) values.push(value);
    else map.set(key, [value]);
  };
  const plural = (n, word) => `${n} ${n === 1 ? word : /y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`}`;

  // Returns a new element. An attribute with a function is a listener, and an attribute without a value is left out.
  Atlas.el = (tag, attrs, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (typeof v === "function") e.addEventListener(k.replace(/^on/, "").toLowerCase(), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    const put = (c) => { if (Array.isArray(c)) c.forEach(put); else if (c != null && c !== false) e.append(c); };
    children.forEach(put);
    return e;
  };

  Atlas.PROGRAM = PROGRAM;
  Atlas.plural = plural;
  Atlas.stripSigil = (label) => String(label).replace(/^(?:[$@%]|<~|\(\))(?=\w)/, "").replace(/~>$/, "");
  Atlas.linkKind = (kind) => LINK_KIND[kind] || "call";

  // The one profile of a model that states none.
  const monolith = (model) => {
    const held = (stream) => model.units.filter((u) => (u.kind === "stream" || u.kind === "changes") === stream).map((u) => u.id);
    const stores = model.units.some((u) => u.kind === "entity" || u.kind === "stream");
    const containers = [{ id: "monolith/process", kind: "process", label: model.program.name || "process", form: "", scaling: "", units: held(false), uses: stores ? ["monolith/store"] : [] }];
    if (stores) containers.push({ id: "monolith/store", kind: "store", label: "store", form: "", scaling: "", units: held(true), uses: [] });
    return { id: "monolith", label: "Monolith", target: "monolith", available: true, summary: "", containers };
  };

  Atlas.index = (model) => {
    for (const key of ["modules", "units", "routines", "edges", "routes", "errors", "settings", "files", "measurements", "profiles", "declarations", "references"]) {
      model[key] = list(model[key]);
    }
    // The model of rcmodel leaves out each empty value. The routines are in source order, so their positions replace the spans.
    for (const u of model.units) for (const key of ["fields", "events"]) u[key] = list(u[key]);
    model.routines.forEach((r, i) => { r.params = list(r.params); r.span = r.span || { start: i }; });
    for (const e of model.edges) e.event = e.event || "";
    if (!model.profiles.length) model.profiles.push(monolith(model));
    const byId = (items) => new Map(items.map((x) => [x.id, x]));
    const ix = {
      model,
      modules: byId(model.modules),
      units: byId(model.units),
      routines: byId(model.routines),
      errors: byId(model.errors),
      profiles: byId(model.profiles),
      declarations: byId(model.declarations),
      containers: new Map(),
      edges: [],
      events: new Map(),
      routes: new Map(),
      single: model.modules.length < 2,
    };
    for (const e of model.edges) ix.edges[e.id] = e;
    for (const r of model.routes) push(ix.routes, r.routine, r);
    for (const u of model.units) for (const e of list(u.events)) ix.events.set(`${u.id}${e.label}`, { ...e, id: `${u.id}${e.label}`, unit: u.id });
    const holders = new Map();
    for (const p of model.profiles) {
      const held = new Map();
      for (const c of list(p.containers)) {
        ix.containers.set(c.id, { ...c, profile: p.id });
        for (const u of list(c.units)) held.set(u, c.id);
      }
      holders.set(p.id, held);
    }

    const unitsByModule = new Map(), routinesByUnit = new Map(), outgoing = new Map(), incoming = new Map();
    const declared = new Map(), usesTo = new Map(), usesFrom = new Map();
    for (const u of model.units) push(unitsByModule, u.module, u);
    for (const r of model.routines) push(routinesByUnit, r.unit, r);
    for (const d of model.declarations) push(declared, d.module, d);
    for (const e of model.edges) {
      push(outgoing, e.from, e);
      push(incoming, e.to, e);
    }
    for (const r of model.references) {
      push(usesTo, r.to, r);
      push(usesFrom, r.from, r);
    }

    const profileOf = (p) => p && p.id ? p.id : p || model.profiles[0].id;
    ix.unitsOf = (id) => ix.containers.has(id) ? list(ix.containers.get(id).units).map((u) => ix.units.get(u)).filter(Boolean) : list(unitsByModule.get(id));
    ix.routinesOf = (unit) => list(routinesByUnit.get(unit));
    ix.declarationsOf = (module) => list(declared.get(module));
    ix.uses = (id) => list(usesTo.get(id));
    ix.usesFrom = (id) => list(usesFrom.get(id));
    ix.containersOf = (profile) => { const p = ix.profiles.get(profileOf(profile)); return p ? list(p.containers) : []; };
    ix.containerOf = (id, profile) => { const held = holders.get(profileOf(profile)); return (held && held.get(ix.unitOf(id))) || ""; };
    // `main` is a unit and a routine with one identifier, and it counts as the unit.
    ix.kindOf = (id) => {
      if (id === PROGRAM || id == null || id === "") return "program";
      if (ix.units.has(id)) return "unit";
      if (ix.routines.has(id)) return "routine";
      if (ix.modules.has(id)) return "module";
      if (ix.containers.has(id)) return "container";
      if (ix.events.has(id)) return "event";
      if (ix.declarations.has(id)) return "declaration";
      return ix.errors.has(id) ? "error" : PLACES[id] ? "platform" : "";
    };
    ix.unitOf = (id) => {
      if (ix.units.has(id)) return id;
      const part = ix.routines.get(id) || ix.events.get(id);
      return part ? part.unit : "";
    };
    ix.moduleOf = (id) => {
      const part = ix.units.get(ix.unitOf(id)) || ix.declarations.get(id) || ix.errors.get(id);
      return part ? part.module : ix.modules.has(id) ? id : "";
    };
    ix.isLocal = (id) => {
      const unit = ix.units.get(ix.unitOf(id));
      return !!unit && unit.kind === "functions";
    };
    // Local functions run inside their callers, and a change stream is a part
    // of its entity, so neither is an element of a map.
    ix.drawn = (id) => { const u = ix.units.get(id); return !!u && u.kind !== "functions" && u.kind !== "changes"; };
    // The single unit that a process holds, which then stands for it.
    ix.soleUnit = (id) => {
      const c = ix.containers.get(id), units = c ? ix.unitsOf(id).filter((u) => ix.drawn(u.id)) : [];
      return c && c.kind !== "store" && c.kind !== "log" && units.length === 1 ? units[0].id : "";
    };
    ix.labelOf = (id) => {
      if (id === PROGRAM || id == null || id === "") return model.program.name || "program";
      if (PLACES[id]) return PLACES[id][0];
      const unit = ix.units.get(id);
      if (unit && unit.kind === "queries") return "queries";
      if (unit && unit.kind === "functions") return "functions";
      if (unit && unit.kind === "entry") return "main";
      const part = unit || ix.routines.get(id) || ix.modules.get(id) || ix.containers.get(id) || ix.events.get(id) || ix.declarations.get(id) || ix.errors.get(id);
      return part ? part.label : String(id);
    };
    ix.sigilOf = (id) => {
      const unit = ix.units.get(id), routine = ix.routines.get(id);
      if (unit) return SIGIL[unit.kind] || "";
      if (routine) return ROUTINE_SIGIL[routine.kind] || "";
      if (ix.events.has(id)) return "~>";
      if (PLACES[id]) return PLACES[id][2] || "r::";
      if (ix.containers.has(id)) return ix.soleUnit(id) ? ix.sigilOf(ix.soleUnit(id)) : "";
      if (ix.modules.has(id)) return "::";
      const label = ix.labelOf(id);
      return ix.kindOf(id) === "program" ? "R" : (/^[$@%]/.exec(label) || /!$/.exec(label) || [""])[0];
    };
    ix.nameOf = (id) => ix.containers.has(id) ? `container-${ix.containers.get(id).kind}` : NAME[ix.sigilOf(id)] || "type";
    // The full label carries the owner of a routine or an event.
    ix.titleOf = (id) => {
      const unit = ix.units.get(id), module = ix.moduleOf(id);
      if (unit && (unit.kind === "queries" || unit.kind === "functions" || unit.kind === "entry")) return ix.labelOf(id);
      if (module && id !== module && id.startsWith(`${module}::`)) return id.slice(module.length + 2);
      return ix.labelOf(id);
    };
    ix.out = (id) => list(outgoing.get(id));
    ix.in = (id) => list(incoming.get(id));

    const reached = new Map();
    ix.reach = (id) => {
      if (reached.has(id)) return reached.get(id);
      const edges = [], seen = new Set([id]), queue = [id];
      for (let at = 0; at < queue.length; at++) {
        for (const e of ix.out(queue[at])) {
          edges.push(e);
          if (ix.isLocal(e.to) && !seen.has(e.to)) {
            seen.add(e.to);
            queue.push(e.to);
          }
        }
      }
      reached.set(id, edges);
      return edges;
    };

    const collect = () => {
      const links = new Map();
      return {
        add(from, to, kind, edges, count, about) {
          if (!from || !to) return;
          const key = `${from} ${to} ${kind}`;
          let link = links.get(key);
          if (!link) links.set(key, (link = { from, to, kind, edges: [], count: 0 }));
          if (about && about.note) {
            link.note = !link.note || link.note === about.note ? about.note : "changes";
            link.subject = !link.subject || link.subject === about.subject ? about.subject : "";
          }
          for (const e of edges) if (!link.edges.includes(e)) {
            link.edges.push(e);
            link.count++;
          }
          link.count += count || 0;
        },
        done: () => [...links.values()],
      };
    };
    // A change stream is a link from its entity to each consumer and to each
    // query or view that reads the entity. An operation on a change stream
    // makes no link.
    const changesOf = new Map(model.units.filter((u) => u.kind === "changes").map((u) => [u.entity, u.id]));
    const kindOf = (id) => (ix.units.get(id) || {}).kind;
    const feed = (entity) => ({ from: entity, kind: "changes", note: `${ix.labelOf(entity)}~>`, subject: changesOf.get(entity) || entity });
    ix.changesOf = (entity) => changesOf.get(entity) || "";
    ix.flow = (e) => {
      if (kindOf(e.from) === "changes") return { ...feed(ix.units.get(e.from).entity), to: e.to };
      if (kindOf(e.to) === "changes") return null;
      if (e.kind === "read" && kindOf(e.to) === "entity" && kindOf(ix.unitOf(e.from)) === "queries") return { ...feed(e.to), to: e.from };
      return { from: e.from, to: e.to, kind: Atlas.linkKind(e.kind), note: "", subject: "" };
    };
    const lifted = new Map();
    const all = (level, profile) => {
      const key = level === "containers" ? `${level} ${profile}` : level;
      if (lifted.has(key)) return lifted.get(key);
      const links = collect();
      if (level === "containers") {
        const at = (unit) => ix.containerOf(unit, profile);
        const joined = new Set();
        for (const l of all("units")) {
          const from = at(l.from), to = at(l.to);
          joined.add(`${from} ${to}`).add(`${to} ${from}`);
          links.add(from, to, l.kind, l.edges, 0, l);
        }
        for (const c of ix.containersOf(profile)) {
          for (const s of list(c.uses)) {
            const events = (ix.containers.get(s) || {}).kind === "log";
            if (!events || !joined.has(`${c.id} ${s}`)) links.add(c.id, s, events ? "publish" : "store", []);
          }
          if (c.kind === "gateway") for (const r of model.routes) links.add(c.id, at(r.routine), "call", [], 1);
        }
      } else if (level === "routines" || level === "body") {
        for (const e of model.edges) {
          const f = ix.flow(e);
          if (f) links.add(f.from, f.to, f.kind, [e.id], 0, f);
        }
      } else {
        const up = level === "modules" ? ix.moduleOf : ix.unitOf;
        for (const r of model.routines) {
          if (ix.isLocal(r.id)) continue;
          for (const e of ix.reach(r.id)) {
            // The caller of a local function holds the links of that function.
            const f = ix.flow(e), across = level === "modules" && ix.moduleOf(e.to) !== ix.moduleOf(e.from);
            if (!f || (ix.isLocal(e.to) && !across)) continue;
            links.add(up(f.from === e.from ? r.id : f.from), up(f.to === e.from ? r.id : f.to), f.kind, [e.id], 0, f);
          }
        }
        for (const e of model.edges) if (e.kind === "consume") {
          const f = ix.flow(e);
          links.add(up(f.from), up(f.to), f.kind, [e.id], 0, f);
        }
      }
      const result = links.done();
      lifted.set(key, result);
      return result;
    };
    ix.within = (id, scope) => !scope || scope === PROGRAM || id === scope || ix.unitOf(id) === scope || ix.moduleOf(id) === scope ||
      (ix.containers.has(scope) && list(ix.containers.get(scope).units).includes(ix.unitOf(id)));
    ix.links = (level, scope, profile, options) => all(level, profileOf(profile)).filter((l) => (l.from !== l.to || (options && options.self)) &&
      (ix.within(l.from, scope) || ix.within(l.to, scope)));

    // The element that contains another one, by the division in use.
    ix.parentOf = (id, view) => {
      const kind = ix.kindOf(id);
      if (kind === "routine" || kind === "event") return ix.unitOf(id);
      if (kind === "unit") {
        if (view && view.grouping === "module" && !ix.single) return ix.moduleOf(id);
        const c = view && ix.containerOf(id, view.profile);
        return c && !ix.soleUnit(c) ? c : PROGRAM;
      }
      if (kind === "declaration" || kind === "error") return ix.moduleOf(id) || PROGRAM;
      return kind === "program" ? "" : PROGRAM;
    };

    // The model counts bytes, and a string counts UTF-16 units.
    const maps = new Map();
    ix.offset = (file, byte) => {
      if (!maps.has(file)) {
        const text = model.files[file].text;
        let map = null;
        if (/[^\x00-\x7f]/.test(text)) {
          map = [0];
          for (let i = 0, b = 0; i < text.length; i++) {
            const c = text.codePointAt(i), n = c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4;
            for (let k = 0; k < n; k++) map[b + k] = i;
            b += n;
            if (c > 65535) i++;
            map[b] = i + 1;
          }
        }
        maps.set(file, map);
      }
      const map = maps.get(file);
      return !map ? byte : map[byte] == null ? model.files[file].text.length : map[byte];
    };
    ix.text = (span) => {
      const file = span && model.files[span.file];
      return file && span.end > span.start ? file.text.slice(ix.offset(span.file, span.start), ix.offset(span.file, span.end)) : "";
    };
    // Paths start after the directory that holds every file of the program.
    const [first = [], ...others] = list(model.files).map((f) => f.path.split("/").slice(0, -1));
    const shared = first.filter((part, i) => others.every((o) => first.slice(0, i + 1).every((p, k) => o[k] === p))).length;
    ix.placeOf = (span) => span && span.line && model.files[span.file] ? `${model.files[span.file].path.split("/").slice(shared).join("/")}:${span.line}` : "";
    return ix;
  };

  // The declarations that the summary of a module counts, by their sigil.
  const COUNTED = {
    service: "@", entity: "$", "stream consumption": "~>", view: "%", query: "%", function: "()", error: "!",
    struct: "types", enum: "types", sum: "types", distinct: "types", alias: "types", contract: "types",
  };
  // Counts what a module publishes and what it keeps private.
  const divide = (ix, n) => {
    const offer = new Map(), keep = new Map();
    for (const d of ix.declarationsOf(n.id)) {
      const sigil = COUNTED[d.kind];
      if (!sigil || d.id === ix.model.program.entry) continue;
      const side = d.reach === "any" ? offer : keep;
      side.set(sigil, (side.get(sigil) || 0) + 1);
    }
    const text = (side) => [...side].map(([sigil, k]) => sigil === "types" ? plural(k, "type") : `${sigil}${k}`).join(" ");
    n.offer = text(offer);
    n.keep = text(keep);
  };

  // Writes the label and the plain description of an element for its level.
  const describe = (ix, n, level) => {
    const unit = ix.units.get(n.id), routine = ix.routines.get(n.id), container = ix.containers.get(n.id), outside = n.role !== "part";
    const drawn = (id) => ix.unitsOf(id).filter((u) => ix.drawn(u.id)).length;
    if (n.id === PROGRAM) {
      const count = (kind) => ix.model.units.filter((u) => u.kind === kind).length;
      const parts = [[ix.model.modules.length, "module"], [count("service"), "service"], [count("entity"), "entity"], [count("stream"), "stream"]];
      n.meta = parts.filter(([k]) => k).map(([k, word]) => plural(k, word)).join(", ");
    } else if (container) {
      const sole = ix.soleUnit(n.id);
      if (sole) n.label = Atlas.stripSigil(ix.titleOf(sole));
      n.meta = [container.form, sole ? (ix.single ? "" : ix.moduleOf(sole)) : drawn(n.id) ? plural(drawn(n.id), "unit") : ""].filter(Boolean).join(", ");
    } else if (ix.modules.has(n.id)) {
      n.meta = plural(drawn(n.id), "unit");
      divide(ix, n);
    } else if (unit && outside) {
      n.meta = ix.single ? "" : unit.module;
    } else if (unit) {
      const own = ix.routinesOf(n.id).filter((r) => r.kind !== "invariant").length;
      if (unit.kind === "entry") n.meta = "entry";
      else if (unit.kind === "stream") n.meta = plural(list(unit.events).length, "event");
      else if (unit.kind === "queries") n.meta = plural(own, "query");
      else if (unit.kind === "entity" && level === "routines") n.meta = "stored rows";
      else n.meta = own ? plural(own, "method") : "";
    } else if (ix.events.has(n.id)) {
      n.label = outside ? ix.titleOf(n.id) : ix.events.get(n.id).label;
      n.meta = "event";
    } else if (routine) {
      if (outside) {
        n.label = Atlas.stripSigil(ix.titleOf(n.id));
        n.meta = ix.single ? "" : ix.moduleOf(n.id);
      } else if (["consumer", "invariant", "view"].includes(routine.kind)) n.meta = routine.kind;
      else n.meta = list(routine.results).length ? `returns ${routine.results.join(", ")}` : ["function", "struct"].includes(routine.kind) ? "local" : "";
      if (n.meta.length > 30) n.meta = `${n.meta.slice(0, 29)}\u2026`;
    }
  };

  const placeOf = (kind) => /clock|time|sleep/i.test(kind) ? "~clock" : /rand|uuid/i.test(kind) ? "~random" : /out|print|log/i.test(kind) ? "~output" : "";

  // Selects the parts of the focus and the neighbours that they use. `view`
  // holds the profile and the grouping.
  Atlas.scene = (ix, level, focus, view) => {
    const { profile, grouping } = view || {};
    const nodes = new Map(), links = new Map(), model = ix.model;
    const inside = focus && focus !== PROGRAM ? focus : "";
    const node = (id, role, group) => {
      let n = nodes.get(id);
      if (n) return n;
      const place = PLACES[id];
      n = {
        id, role, kind: ix.nameOf(id), group: group || "", sigil: ix.sigilOf(id), label: Atlas.stripSigil(ix.labelOf(id)), meta: place ? place[1] : "",
        marks: [], tone: "plain", weight: 0, dim: false,
      };
      if (ix.routines.has(id) && ix.routines.get(id).kind === "consumer") n.consumer = true;
      if (!place) describe(ix, n, level);
      nodes.set(id, n);
      return n;
    };
    const link = (from, to, kind, edges, count, lifted) => {
      if (from === to || !nodes.has(from) || !nodes.has(to)) return;
      const key = `${from} ${to} ${kind}`, old = links.get(key);
      if (old) {
        for (const e of edges) if (!old.edges.includes(e)) old.edges.push(e);
        old.count += count == null ? edges.length : count;
        return;
      }
      links.set(key, { from, to, kind, edges: [...edges], count: count == null ? edges.length : count, tone: "plain", weight: 0, dim: false, note: (lifted && lifted.note) || "", subject: (lifted && lifted.subject) || "" });
    };
    const gateway = level === "containers" ? ix.containersOf(profile).find((c) => c.kind === "gateway") : null;
    const lift = {
      context: () => PROGRAM, containers: (id) => ix.containerOf(id, profile), modules: ix.moduleOf, units: ix.unitOf,
    }[level] || ((id) => id);
    const callers = (accept) => {
      for (const r of model.routes) {
        const to = gateway ? gateway.id : lift(r.routine);
        if (!to || !accept(r.routine)) continue;
        const from = r.external ? "~external" : "~internal";
        node(from, "caller");
        link(from, to, "call", [], 1);
      }
      const entry = model.program.entry;
      if (entry && accept(entry) && lift(entry)) {
        node("~operator", "caller");
        link("~operator", lift(entry), "call", [], 1);
      }
    };
    const effects = () => {
      for (const r of model.routines) for (const f of list(r.effects)) {
        const place = placeOf(f.kind);
        if (!place) continue;
        // A local function uses the platform in the containers of its callers.
        const from = ix.isLocal(r.id) ? model.routines.filter((q) => !ix.isLocal(q.id) && ix.reach(q.id).some((e) => e.to === r.id)).map((q) => q.id) : [r.id];
        for (const at of new Set(from.map(lift))) if (at) {
          node(place, "platform");
          link(at, place, "call", [], 1);
        }
      }
    };

    if (level === "context") {
      node(PROGRAM, "part");
      callers(() => true);
      const use = (id, kind, edges) => {
        if (!edges.length) return;
        node(id, "platform");
        link(PROGRAM, id, kind, edges.map((e) => e.id));
      };
      const byKind = (...kinds) => model.edges.filter((e) => kinds.includes(e.kind));
      use("~store", "store", byKind("create", "lookup"));
      use("~log", "publish", byKind("publish"));
      use("~schedule", "publish", model.edges.filter((e) => e.delay || e.recurs));
      use("~channel", "message", byKind("message"));
      effects();
    } else if (level === "containers") {
      for (const c of ix.containersOf(profile)) node(c.id, "part");
      callers(() => true);
      for (const l of ix.links("containers", "", profile)) link(l.from, l.to, l.kind, l.edges, l.count, l);
      effects();
    } else if (level === "modules") {
      for (const m of model.modules) node(m.id, "part");
      callers(() => true);
      const depends = (a, b) => list((ix.modules.get(a) || {}).dependsOn).includes(b);
      for (const l of ix.links("modules")) link(l.from, l.to, l.kind, l.edges, l.count, l);
      // The layers follow the dependencies, against which events flow.
      for (const l of links.values()) l.against = depends(l.to, l.from) && !depends(l.from, l.to);
    } else if (level === "units") {
      const drawn = ix.drawn;
      const groupOf = (id) => grouping === "module" && !ix.single ? ix.moduleOf(id) : ix.containerOf(id, profile);
      const parts = inside ? ix.unitsOf(inside) : model.units;
      for (const u of parts) if (drawn(u.id)) node(u.id, "part", inside || groupOf(u.id));
      if (inside) callers((routine) => ix.within(routine, inside));
      const related = ix.links("units", inside).filter((l) => drawn(l.from) && drawn(l.to));
      for (const l of related) if (!nodes.has(l.from)) node(l.from, "caller");
      for (const l of related) if (!nodes.has(l.to)) node(l.to, "callee");
      for (const l of related) if (nodes.get(l.from).role === "part" || nodes.get(l.to).role === "part") link(l.from, l.to, l.kind, l.edges, l.count, l);
    } else {
      const u = ix.units.get(ix.unitOf(inside));
      if (u) routineScene(ix, u, node, link);
      callers((routine) => nodes.has(routine) && nodes.get(routine).role === "part");
    }
    // A link between two containers uses the network when the program has
    // several processes.
    const spread = ix.containersOf(profile).filter((c) => c.kind !== "store" && c.kind !== "log").length > 1;
    if (spread && (level === "containers" || (level === "units" && grouping !== "module"))) {
      const home = (id) => ix.containers.has(id) ? id : ix.containerOf(id, profile);
      for (const l of links.values()) l.crosses = !!home(l.from) && !!home(l.to) && home(l.from) !== home(l.to);
    }
    const parts = [...nodes.values()].filter((n) => n.role === "part").length;
    for (const n of nodes.values()) {
      n.size = n.role === "part" ? level : level === "context" ? "modules" : "outside";
      // Many containers are drawn smaller, with every measurement reduced alike.
      n.scale = n.role === "part" && level === "containers" && parts > 7 ? 0.75 : 1;
    }
    return { level, focus: focus || PROGRAM, grouping, nodes: [...nodes.values()], links: [...links.values()] };
  };

  const routineScene = (ix, u, node, link) => {
    const parts = new Set(), queue = [];
    const part = (id) => {
      if (parts.has(id)) return;
      parts.add(id);
      node(id, "part");
      queue.push(id);
    };
    for (const r of ix.routinesOf(u.id)) part(r.id);
    const events = list(u.events).map((v) => `${u.id}${v.label}`);
    for (const event of events) part(event);
    // One element for the whole stream collects its events for a consumer
    // that receives all of them.
    const whole = events.length > 1 && ix.out(u.id).some((e) => !events.includes(`${u.id}${e.event}`));
    const feed = ix.changesOf(u.id);
    const direct = ix.in(u.id).length || ix.out(u.id).length || (feed && ix.out(feed).length) || !parts.size;
    if (whole || (direct && !events.length)) part(u.id);
    if (whole) for (const event of events) link(event, u.id, "publish", [], 0);
    for (let at = 0; at < queue.length; at++) {
      for (const e of ix.out(queue[at])) if (ix.isLocal(e.to) && ix.moduleOf(e.to) === u.module) part(e.to);
    }
    const ends = (id, e) => {
      const one = `${u.id}${e.event}`;
      return id !== u.id ? [id] : events.includes(one) ? [one] : parts.has(id) ? [id] : events;
    };
    const own = (id) => parts.has(id) || ix.unitOf(id) === u.id;
    const seen = new Set();
    for (const id of new Set([...parts, u.id, ...(feed ? [feed] : [])])) {
      for (const e of [...(ix.isLocal(id) ? [] : ix.in(id)), ...ix.out(id)]) {
        const f = seen.has(e.id) ? null : ix.flow(e);
        seen.add(e.id);
        if (!f) continue;
        if (!own(f.from)) node(f.from, "caller");
        if (!own(f.to)) node(f.to, "callee");
        for (const from of own(f.from) ? ends(f.from, e) : [f.from]) for (const to of own(f.to) ? ends(f.to, e) : [f.to]) link(from, to, f.kind, [e.id], 1, f);
      }
    }
  };

  // The path from the program to an element, and the elements beside a step.
  Atlas.path = (ix, level, id, view) => {
    const path = [];
    let at = id || PROGRAM;
    if (level === "body") {
      path.push(at);
      const { unit } = ix.routines.get(at) || {};
      // The entry is a unit and its only routine at the same time.
      at = unit === at ? ix.parentOf(unit, view) : unit || PROGRAM;
    }
    for (; at; at = ix.parentOf(at, view)) path.unshift(at);
    return path;
  };
  Atlas.siblings = (ix, level, id, view) => {
    const drawn = (units) => units.filter((u) => ix.drawn(u.id)).map((u) => u.id);
    if (level === "body" && ix.routines.has(id)) return ix.routinesOf(ix.routines.get(id).unit).map((r) => r.id);
    switch (ix.kindOf(id)) {
      case "module": return ix.model.modules.map((m) => m.id);
      case "container": return ix.containersOf(view.profile).filter((c) => ix.unitsOf(c.id).length).map((c) => c.id);
      case "unit": {
        const parent = ix.parentOf(id, view);
        return drawn(parent === PROGRAM ? ix.model.units : ix.unitsOf(parent));
      }
      default: return [];
    }
  };
})();
