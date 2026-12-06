// Old Pine (v1 to v4): the names before v5's namespaces. A script whose //@version is 4 or lower (or
// that has none) is read with them turned into today's (sma( → ta.sma(, abs( → math.abs(, tostring( →
// str.tostring(, study( → indicator(, a bare `tr` → ta.tr, v3's bare colours → color.*), the way
// TradingView's own converter does. Strings and comments are left alone, and a name the script defines
// itself (sma(x) => …) stays its own.

const TA = ["sma", "ema", "wma", "rma", "vwma", "swma", "alma", "hma", "linreg", "rsi", "stoch", "atr", "cci", "mom", "roc", "macd",
  "bb", "bbw", "kc", "kcw", "dmi", "sar", "supertrend", "mfi", "cmo", "tsi", "cog", "wpr", "obv", "pvt", "accdist", "iii", "nvi", "pvi", "wad", "wvad",
  "crossover", "crossunder", "cross", "change", "valuewhen", "barssince", "highest", "lowest", "highestbars", "lowestbars",
  "pivothigh", "pivotlow", "rising", "falling", "stdev", "variance", "dev", "correlation", "median", "mode", "percentile_linear_interpolation",
  "percentile_nearest_rank", "percentrank", "range", "cum", "tr", "vwap"];
const MATH = ["abs", "max", "min", "round", "floor", "ceil", "sqrt", "pow", "log", "log10", "exp", "sign", "sin", "cos", "tan", "asin", "acos", "atan", "avg", "sum", "round_to_mintick", "random", "todegrees", "toradians"];
const RENAME: Record<string, string> = {
  study: "indicator", security: "request.security", tostring: "str.tostring", tonumber: "str.tonumber",
  iff: "__iff", nz: "nz", na: "na", fixnan: "fixnan", "heikinashi": "ticker.heikinashi", tickerid: "ticker.new",
  offset: "__offset", financial: "request.financial", quandl: "request.quandl", splits: "request.splits", dividends: "request.dividends", earnings: "request.earnings",
};
for (const n of TA) RENAME[n] = `ta.${n}`;
for (const n of MATH) RENAME[n] = `math.${n}`;
RENAME.sum = "math.sum";
// v3's colour names
const COLORS = ["red", "green", "blue", "black", "white", "gray", "silver", "orange", "yellow", "purple", "fuchsia", "lime", "maroon", "navy", "olive", "teal", "aqua"];
// input(…, type=…): the v5 function for each type
const INPUT_TYPES: Record<string, string> = {
  integer: "input.int", int: "input.int", float: "input.float", bool: "input.bool", string: "input.string", symbol: "input.symbol",
  resolution: "input.timeframe", session: "input.session", source: "input.source", color: "input.color", time: "input.time", price: "input.price",
};
// Bare variables that moved into a namespace
const VARS: Record<string, string> = {
  tickerid: "syminfo.tickerid", ticker: "syminfo.ticker", period: "timeframe.period", interval: "timeframe.multiplier",
  isintraday: "timeframe.isintraday", isdaily: "timeframe.isdaily", isweekly: "timeframe.isweekly", ismonthly: "timeframe.ismonthly",
  isdwm: "timeframe.isdwm", isseconds: "timeframe.isseconds", isminutes: "timeframe.isminutes", n: "bar_index",
  circles: "plot.style_circles", histogram: "plot.style_histogram", columns: "plot.style_columns", cross: "plot.style_cross",
  area: "plot.style_area", linebr: "plot.style_linebr", stepline: "plot.style_stepline", areabr: "plot.style_areabr",
  sunday: "dayofweek.sunday", monday: "dayofweek.monday", tuesday: "dayofweek.tuesday", wednesday: "dayofweek.wednesday",
  thursday: "dayofweek.thursday", friday: "dayofweek.friday", saturday: "dayofweek.saturday",
  dashed: "hline.style_dashed", dotted: "hline.style_dotted", solid: "hline.style_solid",
  tr: "ta.tr", vwap: "ta.vwap", obv: "ta.obv", accdist: "ta.accdist", iii: "ta.iii", nvi: "ta.nvi", pvi: "ta.pvi", pvt: "ta.pvt", wad: "ta.wad", wvad: "ta.wvad" };
const LEGACY_RE = new RegExp(`(?<![.\\w])(${Object.keys(VARS).filter(k => !/^(tr|vwap|obv|accdist|iii|nvi|pvi|pvt|wad|wvad)$/.test(k)).join("|")})\\b(?!\\s*[(.])`, "g");

export function pineVersion(code: string): number | null {
  const m = /^\s*\/\/\s*@version\s*=\s*(\d+)/m.exec(code);
  return m ? parseInt(m[1], 10) : null;
}

// Each line's code outside strings and comments, for the replacements below
function mapCode(line: string, fn: (code: string) => string): string {
  let out = "", buf = "", i = 0, q = "";
  while (i < line.length) {
    const ch = line[i];
    if (q) { out += ch; if (ch === "\\") { out += line[i + 1] ?? ""; i += 2; continue; } if (ch === q) q = ""; i++; continue; }
    if (ch === '"' || ch === "'") { out += fn(buf); buf = ""; q = ch; out += ch; i++; continue; }
    if (ch === "/" && line[i + 1] === "/") { out += fn(buf) + line.slice(i); return out; }
    buf += ch; i++;
  }
  return out + fn(buf);
}

export function modernizePine(code: string): string {
  const v = pineVersion(code);
  if (v !== null && v >= 5) return code;
  // the script's own functions and variables keep their names
  // (functions and variables apart: v4's `rsi = rsi(close, 14)` is a variable named after the call)
  const ownFns = new Set<string>(), ownVars = new Set<string>();
  for (const m of Array.from(code.matchAll(/^\s*([A-Za-z_]\w*)\s*\([^)]*\)\s*=>/gm))) ownFns.add(m[1]);
  for (const m of Array.from(code.matchAll(/^\s*(?:var\s+)?(?:\w+\s+)?([A-Za-z_]\w*)\s*:?=(?!=)/gm))) ownVars.add(m[1]);
  // (a function's parameters too: f(n, period) => … keeps them)
  for (const m of Array.from(code.matchAll(/^\s*[A-Za-z_]\w*\s*\(([^)]*)\)\s*=>/gm))) for (const p of m[1].split(",")) { const q = p.trim().split(/\s+/).pop(); if (q) ownVars.add(q.replace(/=.*/, "")); }
  const v3 = v === null || v <= 3;
  // `switch = input(true, …)`: before v4 `switch` was free for a variable's name; it's a keyword now
  if (/^\s*switch\s*=(?![=>])/m.test(code)) code = code.replace(/\bswitch\b/g, "switch_");
  const lines = code.replace(/\r\n?/g, "\n").split("\n").map(line => {
    if (/^\s*\/\/\s*@version/.test(line)) return "//@version=5";
    // input(x, type=source …) (v3's bare type names, v4's input.xxx ones) → input.source(x, …), as
    // TradingView's converter writes it (on the whole line: the call's arguments hold strings)
    if (!/^\s*\/\//.test(line)) line = line.replace(/(?<![.\w"'])input\s*\(((?:[^()"']|"[^"]*"|'[^']*'|\([^()]*\))*)\)/g, (all, args: string) => {
      const m = /(^|,)\s*type\s*=\s*(?:input\.)?(integer|int|float|bool|string|symbol|resolution|session|source|color|time|price)\s*(?=,|$)/.exec(args)
        // v1-v3: the type as a bare argument after the default and title (input(20, "Length", integer))
        || (v3 ? /(,)\s*(integer|float|bool|string|symbol|resolution|session|source)\s*(?=,|$)/.exec(args) : null);
      if (!m) return all;
      const rest = (args.slice(0, m.index) + args.slice(m.index + m[0].length)).replace(/^\s*,\s*/, "").replace(/,\s*$/, "");
      return `${INPUT_TYPES[m[2]]}(${rest})`;
    });
    return mapCode(line, s => {
      // calls: name( not after a dot (input.integer( stays)
      // (a lookbehind, so nested calls — sma(stoch(…)) — are both found)
      s = s.replace(/(?<![.\w])([A-Za-z_]\w*)(?=\s*\()/g, (all, name) => (RENAME[name] && !ownFns.has(name) ? RENAME[name] : all));
      // bare variables
      s = s.replace(/(?<![.\w])(tr|vwap|obv|accdist|iii|nvi|pvi|pvt|wad|wvad)\b(?!\s*[(=])/g, (all, name) => (ownVars.has(name) || ownFns.has(name) ? all : VARS[name]));
      // v3 and before: bare tickerid / period / isintraday / n, the plot and hline style names, `style=line`
      // (not a named argument's name — `period=14` — nor an assignment)
      if (v3) {
        s = s.replace(/\bstyle\s*=\s*line\b(?!\s*[.(])/g, "style=plot.style_line");
        s = s.replace(LEGACY_RE, (all, name, off: number, str: string) =>
          ownVars.has(name) || ownFns.has(name) || /^\s*=(?!=)/.test(str.slice(off + name.length)) ? all : VARS[name]);
      }
      if (v3) s = s.replace(/(?<![.\w])(red|green|blue|black|white|gray|silver|orange|yellow|purple|fuchsia|lime|maroon|navy|olive|teal|aqua)\b(?!\s*[(=])/g,
        (all, name) => (ownVars.has(name) || !COLORS.includes(name) ? all : `color.${name}`));
      // v4's input types and transparency keep working under v5's names
      s = s.replace(/\binput\.(integer)\b/g, "input.int");
      return s;
    });
  });
  // iff(cond, a, b): v5 dropped it — a ternary helper defined once at the top
  let out = lines.join("\n");
  // offset(x, n) (v1-v3): x n bars back
  if (/__offset\s*\(/.test(out)) out = out.replace(/^(\/\/@version=5\n)?/, m => `${m}__offset(s, n) => s[n]\n`);
  if (/__iff\s*\(/.test(out)) out = out.replace(/^(\/\/@version=5\n)?/, m => `${m}__iff(c, a, b) => c ? a : b\n`);
  return out;
}
