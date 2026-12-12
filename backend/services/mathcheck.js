// Tiny safe calculator (no eval). Used for instant arithmetic answers and to double-check the
// numbers inside generated math explanations.
//   + - * / ^ ( ) % (percent), x × ÷ as operators, sqrt(), abs(), pi, e, decimals, commas in numbers.

function tokenize(src) {
  const s = String(src)
    .replace(/[×xX✕]/g, (m, off, all) => (/[xX]/.test(m) && /[a-wyzA-WYZ]/.test(all[off - 1] || "") ? m : "*"))
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/²/g, "^2").replace(/³/g, "^3")
    .replace(/√\s*\(/g, "sqrt(").replace(/√\s*(\d+(?:\.\d+)?)/g, "sqrt($1)")
    .replace(/(\d),(?=\d{3}\b)/g, "$1");
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const num = Number(s.slice(i, j));
      if (!Number.isFinite(num)) throw new Error("bad number");
      out.push({ t: "num", v: num });
      i = j;
    } else if (/[a-z]/i.test(c)) {
      let j = i;
      while (j < s.length && /[a-z]/i.test(s[j])) j++;
      out.push({ t: "id", v: s.slice(i, j).toLowerCase() });
      i = j;
    } else if ("+-*/^()%".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
    } else {
      throw new Error("unsupported character");
    }
  }
  return out;
}

function evaluate(src) {
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p];
  const eat = (v) => {
    if (peek() && peek().t === "op" && peek().v === v) { p++; return true; }
    return false;
  };

  function primary() {
    const tk = tokens[p++];
    if (!tk) throw new Error("unexpected end");
    if (tk.t === "num") return tk.v;
    if (tk.t === "id") {
      if (tk.v === "pi") return Math.PI;
      if (tk.v === "e") return Math.E;
      const fn = { sqrt: Math.sqrt, abs: Math.abs }[tk.v];
      if (!fn || !eat("(")) throw new Error("unknown name");
      const v = expr();
      if (!eat(")")) throw new Error("missing )");
      return fn(v);
    }
    if (tk.v === "(") {
      const v = expr();
      if (!eat(")")) throw new Error("missing )");
      return v;
    }
    if (tk.v === "-") return -power();
    if (tk.v === "+") return power();
    throw new Error("unexpected token");
  }
  function postfix() {
    let v = primary();
    while (peek() && peek().t === "op" && peek().v === "%") { p++; v /= 100; }
    return v;
  }
  function power() {
    const base = postfix();
    if (eat("^")) return Math.pow(base, power());
    return base;
  }
  function term() {
    let v = power();
    for (;;) {
      if (eat("*")) v *= power();
      else if (eat("/")) {
        const d = power();
        if (d === 0) throw new Error("division by zero");
        v /= d;
      } else if (peek() && (peek().t === "num" || peek().t === "id" || (peek().t === "op" && peek().v === "("))) v *= power(); // 2(3+4)
      else return v;
    }
  }
  function expr() {
    let v = term();
    for (;;) {
      if (eat("+")) v += term();
      else if (eat("-")) v -= term();
      else return v;
    }
  }

  const value = expr();
  if (p !== tokens.length) throw new Error("trailing input");
  if (!Number.isFinite(value)) throw new Error("not finite");
  return value;
}

function format(n) {
  if (Number.isInteger(n)) return n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
  const r = Math.round(n * 1e9) / 1e9;
  return String(r);
}

module.exports = { evaluate, format };
