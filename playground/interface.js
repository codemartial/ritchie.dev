// Reads the interface of a Ritchie program: the signatures of its
// declarations and how they nest. playground/app.js compares interfaces to
// tell whether an edited program is still the one chosen in the picker.
//
// RitchieInterface.read(source) returns the interface as text, in a form
// that is the same for two programs exactly when their interfaces are the
// same. The text is compared itself, so no hash of it is needed. It holds:
//
//   - the header of each function, method and query, without its body;
//   - the name of each type, entity, service, view, stream, error and
//     contract, with its members nested in it: fields, enum members, the
//     events of a stream with their fields, and the methods of a contract;
//   - aliases, scalars, conformances, and the types and names of constants.
//
// Declarations and members are sorted, so their order does not count. The
// order of parameters does, because it is part of the signature. Comments,
// layout and the values of constants and defaults do not count, but whether
// a field or parameter has a default does.
//
// It returns null while the brackets, a string or a comment are not closed,
// as happens in the middle of typing, because the rest of the program cannot
// be told apart from a body then.
const RitchieInterface = (() => {
  const CLOSES = { "(": ")", "[": "]", "{": "}" };
  const TOKEN = /[ \t\r]+|\\\r?\n|\n|\/\/[^\n]*|[$@%]?[A-Za-z_][A-Za-z0-9_]*(?:!(?!=))?|\d[\w.]*|:=|::|->|=>|<~|~>|\?\?=|\?\?|[-+*/=!<>]=|[^]/y;
  // A line that ends with one of these, or a next line that starts with one
  // of LEADS, continues the same declaration.
  const TRAILS = new Set(["=", ":=", "->", "|", "<~", "+", "-", "*", "/", "??", "and", "or", "is", "where", "."]);
  const LEADS = new Set(["->", "|", "<~", "."]);

  // The index after the string that starts at `at`, or -1 if it is not closed.
  // An f-string's slots can hold strings of their own.
  const stringEnd = (source, at) => {
    const formatted = source[at] === "f";
    const quote = source[at + (formatted ? 1 : 0)];
    let i = at + (formatted ? 2 : 1);
    while (i < source.length) {
      const c = source[i];
      if (c === quote) return i + 1;
      if (quote === '"' && c === "\n") return -1;
      if (quote === '"' && c === "\\") {
        i += 2;
      } else if (formatted && c === "{") {
        let depth = 1;
        i += 1;
        while (i < source.length && depth > 0) {
          if (/^f?["`]/.test(source.slice(i, i + 2))) {
            i = stringEnd(source, i);
            if (i < 0) return -1;
          } else {
            if (source[i] === "{") depth += 1;
            if (source[i] === "}") depth -= 1;
            i += 1;
          }
        }
      } else {
        i += 1;
      }
    }
    return -1;
  };

  // Block comments nest.
  const commentEnd = (source, at) => {
    let depth = 0;
    for (let i = at; i < source.length; i += 1) {
      const pair = source.slice(i, i + 2);
      if (pair === "/*") {
        depth += 1;
        i += 1;
      } else if (pair === "*/") {
        depth -= 1;
        i += 1;
        if (depth === 0) return i + 1;
      }
    }
    return -1;
  };

  // The program's tokens, without spaces and comments, or null if something
  // in it is not closed.
  const tokenize = (source) => {
    const tokens = [];
    const open = [];
    let at = 0;
    while (at < source.length) {
      const start = at;
      if (/^(?:f?["`]|\/\*)/.test(source.slice(at, at + 2))) {
        const comment = source[at] === "/";
        at = comment ? commentEnd(source, at) : stringEnd(source, at);
        if (at < 0) return null;
        if (!comment) tokens.push(source.slice(start, at));
        continue;
      }
      TOKEN.lastIndex = at;
      const token = TOKEN.exec(source)[0];
      at += token.length;
      if (/^(?:[ \t\r]|\\\r?\n|\/\/)/.test(token)) continue;
      if (CLOSES[token]) open.push(CLOSES[token]);
      else if (")]}".includes(token) && open.pop() !== token) return null;
      tokens.push(token);
    }
    return open.length === 0 ? tokens : null;
  };

  const read = (source) => {
    const tokens = tokenize(source);
    if (!tokens) return null;
    let at = 0;

    // Moves past a bracketed group.
    const skipGroup = () => {
      let depth = 0;
      do {
        if (CLOSES[tokens[at]]) depth += 1;
        else if (")]}".includes(tokens[at])) depth -= 1;
        at += 1;
      } while (depth > 0);
    };

    const continues = () => {
      let next = at;
      while (tokens[next] === "\n") next += 1;
      return TRAILS.has(tokens[at - 1]) || LEADS.has(tokens[next]);
    };

    // Moves past a default or a constant's value, to the separator after it.
    const skipValue = (inGroup) => {
      while (at < tokens.length) {
        const token = tokens[at];
        if (",;)]}".includes(token) || (token === "\n" && !inGroup && !continues())) return;
        if (CLOSES[token]) skipGroup();
        else at += 1;
      }
    };

    // A parameter list or another group in a header, on one line.
    const group = (header) => {
      const close = CLOSES[tokens[at]];
      header.push(tokens[at]);
      at += 1;
      while (tokens[at] !== close) {
        const token = tokens[at];
        if (CLOSES[token]) {
          group(header);
          continue;
        }
        at += 1;
        if (token === "\n") continue;
        header.push(token);
        if (token === "=") skipValue(true);
      }
      if (header.at(-1) === ",") header.pop();
      header.push(close);
      at += 1;
    };

    // The declarations or members up to the end of the block or program.
    const members = () => {
      const found = [];
      while (at < tokens.length && tokens[at] !== "}") {
        if ("\n;,".includes(tokens[at])) {
          at += 1;
          continue;
        }
        const header = [];
        let nested = "";
        let callable = false;
        while (at < tokens.length && !";,}".includes(tokens[at])) {
          const token = tokens[at];
          if (token === "\n") {
            if (!continues()) break;
            at += 1;
          } else if (token === "{") {
            if (callable) {
              skipGroup();
            } else {
              at += 1;
              nested = members();
              at += 1;
            }
            break;
          } else if (token === "(" || token === "[") {
            if (token === "(" && /^%?[a-z_]/.test(header.at(-1) ?? "")) callable = true;
            group(header);
          } else {
            at += 1;
            header.push(token);
            // `Name = Type` is an alias, whose right side is a type. After
            // anything longer the "=" starts a value.
            if (token === "=" && header.filter((part) => part !== "#").length > 2) skipValue(false);
          }
        }
        found.push(header.join(" ") + (nested && ` {\n${nested}\n}`));
      }
      return found.sort().join("\n");
    };

    return members();
  };

  return { read };
})();
