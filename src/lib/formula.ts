/**
 * Formulas for calculated metrics, for example "appointments / conversations * 100".
 * Numbers, metric keys, + - * / and brackets. Nothing else is understood, and nothing is executed.
 */

type Token = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokens(src: string): Token[] {
  const out: Token[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([a-z][a-z0-9_]*)|([-+*/()]))/gy;
  let at = 0;
  while (at < src.length) {
    if (/^\s*$/.test(src.slice(at))) break;
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) throw new Error(`Unexpected "${src.slice(at).trim()[0]}"`);
    if (m[1] !== undefined) out.push({ t: "num", v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: "id", v: m[2] });
    else out.push({ t: "op", v: m[3] });
    at = re.lastIndex;
  }
  return out;
}

/** The value of a formula, or null when it cannot be worked out (a missing input, or dividing by zero). */
export function evaluate(formula: string, vars: Record<string, number | null | undefined>): number | null {
  let list: Token[];
  try { list = tokens(formula.toLowerCase()); } catch { return null; }
  let i = 0;
  const peek = () => list[i];
  const isOp = (v: string) => peek()?.t === "op" && peek().v === v;

  function factor(): number | null {
    const tok = list[i++];
    if (!tok) throw new Error("Incomplete");
    if (tok.t === "num") return tok.v;
    if (tok.t === "id") return vars[tok.v] ?? null;
    if (tok.v === "-") { const v = factor(); return v === null ? null : -v; }
    if (tok.v === "(") {
      const v = sum();
      if (!isOp(")")) throw new Error("Missing )");
      i++;
      return v;
    }
    throw new Error(`Unexpected ${tok.v}`);
  }
  function product(): number | null {
    let left = factor();
    while (isOp("*") || isOp("/")) {
      const op = list[i++].v;
      const right = factor();
      if (left === null || right === null) left = null;
      else if (op === "*") left *= right;
      else left = right === 0 ? null : left / right;
    }
    return left;
  }
  function sum(): number | null {
    let left = product();
    while (isOp("+") || isOp("-")) {
      const op = list[i++].v;
      const right = product();
      left = left === null || right === null ? null : op === "+" ? left + right : left - right;
    }
    return left;
  }

  try {
    const value = sum();
    if (i < list.length) return null;
    return value !== null && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** The metric keys a formula uses. */
export function formulaKeys(formula: string): string[] {
  try {
    return [...new Set(tokens(formula.toLowerCase()).flatMap((t) => (t.t === "id" ? [t.v] : [])))];
  } catch {
    return [];
  }
}

/** A plain-language problem with a formula, or null when it is fine. */
export function checkFormula(formula: string, known: string[]): string | null {
  if (!formula.trim()) return "Write the formula, for example: booked / calls * 100";
  let list: Token[];
  try { list = tokens(formula.toLowerCase()); } catch (e) { return `The formula has a character it cannot use: ${(e as Error).message}.`; }
  const unknown = list.flatMap((t) => (t.t === "id" && !known.includes(t.v) ? [t.v] : []));
  if (unknown.length) return `The formula uses "${unknown[0]}", which is not the short name of a metric in the same set.`;
  // Try it with made-up inputs that never divide to zero, to catch things like "a + * b".
  const probe = Object.fromEntries(known.map((k, n) => [k, 1.37 + n * 0.731]));
  if (evaluate(formula, probe) === null) return "The formula is not complete. Use numbers, short names, + - * / and brackets.";
  return null;
}
