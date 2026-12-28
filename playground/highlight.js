// Highlights Ritchie source in the browser the way the site's code windows
// are highlighted when Zola builds the site.
//
// Zola highlights fenced code with its highlighter, giallo, from the
// TextMate grammar in syntaxes/ritchie.tmLanguage.json and the one-light
// theme, and writes each token's colour into an inline style. The
// playground page carries the same grammar (the ritchie_grammar shortcode
// puts it in a <script type="application/json">), and this file
// interprets it, so the editor and the code windows tokenise source by the
// same rules. THEME holds the one-light colours of the scopes the grammar
// names, in the inline-style form giallo writes, so that the dark-mode
// rules in site.css, which match those styles, recolour the editor too.
// The names of errors have no colour in one-light. Theirs is the site's
// own, and the code_windows component gives it to them in code windows.
//
// The interpreter covers the parts of the TextMate format the grammar uses:
// `match` rules, `begin`/`end` rules with nested patterns, and `include`
// of repository entries. As in TextMate, source is tokenised a line at a
// time, a rule that began on one line (a block comment) carries over to the
// next, and at each position the rule whose match starts earliest wins,
// with the enclosing rule's `end` winning a tie and the order of the
// patterns breaking the remaining ties.
const RitchieHighlight = (() => {
  const THEME = [
    ["comment", "color: #A0A1A7;font-style: italic;"],
    ["string", "color: #50A14F;"],
    ["constant.character.escape", "color: #0184BC;"],
    ["constant.numeric", "color: #986801;"],
    ["constant.language", "color: #986801;"],
    ["constant.other", "color: #986801;"],
    ["entity.name.class", "color: #C18401;"],
    ["entity.name.type", "color: #C18401;"],
    ["entity.name.exception", "color: #7F4552;"],
    ["support.class", "color: #C18401;"],
    ["entity.name.function", "color: #4078F2;"],
    ["keyword.control", "color: #A626A4;"],
  ];

  // A theme entry applies to a scope it is a prefix of, segment by
  // segment; the longest such entry wins. A token takes the style of its
  // innermost scope that has one.
  const styleCache = new Map();
  const styleOf = (scope) => {
    if (!scope) return "";
    if (styleCache.has(scope)) return styleCache.get(scope);
    let best = "";
    let bestLength = -1;
    for (const [selector, style] of THEME) {
      if ((scope === selector || scope.startsWith(`${selector}.`)) && selector.length > bestLength) {
        best = style;
        bestLength = selector.length;
      }
    }
    styleCache.set(scope, best);
    return best;
  };

  const compile = (grammar) => {
    const repository = new Map();
    const rule = (raw) => {
      if (raw.include) {
        const name = raw.include.slice(1);
        if (!repository.has(name)) {
          const entry = { patterns: [] };
          repository.set(name, entry);
          entry.patterns = (grammar.repository[name].patterns || [grammar.repository[name]]).map(rule);
        }
        return { include: repository.get(name) };
      }
      return {
        scope: raw.name || "",
        match: raw.match && new RegExp(raw.match, "g"),
        begin: raw.begin && new RegExp(raw.begin, "g"),
        end: raw.end && new RegExp(raw.end, "g"),
        patterns: (raw.patterns || []).map(rule),
      };
    };
    // Includes are expanded into the list they appear in, so each context
    // holds a flat list of match and begin rules.
    const flatten = (rules, out = []) => {
      for (const r of rules) {
        if (r.include) flatten(r.include.patterns, out);
        else out.push(r);
      }
      return out;
    };
    const root = { scope: "", patterns: grammar.patterns.map(rule) };
    // A block comment includes the comments, itself among them, so a rule
    // is marked as prepared before the rules inside it are.
    const prepare = (context) => {
      if (context.flat) return;
      context.flat = flatten(context.patterns);
      for (const r of context.flat) if (r.begin) prepare(r);
    };
    prepare(root);
    return root;
  };

  // Tokenises one line from the rule stack `stack` (the rules begun on
  // earlier lines and not yet ended, outermost first). Returns the tokens,
  // each [text, style], and the stack at the end of the line.
  const tokenizeLine = (root, line, stack) => {
    stack = stack.slice();
    const tokens = [];
    const scopes = () => stack.map((r) => r.scope);
    const emit = (text, extra) => {
      if (!text) return;
      const all = extra ? [...scopes(), extra] : scopes();
      let style = "";
      for (let i = all.length - 1; i >= 0 && !style; i--) style = styleOf(all[i]);
      tokens.push([text, style]);
    };
    let pos = 0;
    while (pos <= line.length) {
      const context = stack.length ? stack[stack.length - 1] : root;
      let best = null;
      let bestRule = null;
      let isEnd = false;
      if (context.end) {
        context.end.lastIndex = pos;
        const m = context.end.exec(line);
        if (m) {
          best = m;
          isEnd = true;
        }
      }
      for (const r of context.flat) {
        const re = r.match || r.begin;
        re.lastIndex = pos;
        const m = re.exec(line);
        if (m && (!best || m.index < best.index)) {
          best = m;
          bestRule = r;
          isEnd = false;
        }
      }
      if (!best) break;
      emit(line.slice(pos, best.index));
      const text = best[0];
      if (isEnd) {
        emit(text);
        stack.pop();
      } else if (bestRule.match) {
        emit(text, bestRule.scope);
      } else {
        stack.push(bestRule);
        emit(text);
      }
      pos = best.index + text.length;
      // A rule that matched nothing moves on by a character, so the line
      // is always consumed.
      if (text.length === 0) {
        if (pos >= line.length) break;
        emit(line[pos]);
        pos += 1;
      }
    }
    if (pos < line.length) emit(line.slice(pos));
    return { tokens, stack };
  };

  let root = null;
  const grammar = () => {
    if (!root) {
      const source = document.getElementById("ritchie-grammar");
      root = compile(JSON.parse(source.textContent));
    }
    return root;
  };

  // Tokenises source: one array of [text, style] tokens per line.
  const tokenize = (source) => {
    const rules = grammar();
    let stack = [];
    return source.split("\n").map((line) => {
      const result = tokenizeLine(rules, line, stack);
      stack = result.stack;
      return result.tokens;
    });
  };

  return { tokenize };
})();
