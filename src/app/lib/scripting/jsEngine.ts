// JavaScript / TypeScript indicators (premium with live replay): the script works on whole series
// (arrays, oldest bar first) like the Python one, and returns the same result as a Pine script, so
// the chart, settings and legend treat it alike. TypeScript is turned into JavaScript here (sucrase,
// types stripped, lines kept), then the script runs in its own worker (jsWorker) that's ended after
// the run, or after 10 s when it doesn't finish.
//
//   indicator("RSI bands", { overlay: false })
//   const length = input.int(14, "Length")
//   const r = ta.rsi(close, length)
//   plot(r, "RSI", { color: color.purple })
//   hline(70, "Upper"); hline(30, "Lower")

import type { Bar, PineInputMeta, PineRunResult, PinePlotResult, PineMarker } from "../pineScriptEngine";

const INPUT_RE = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)(?:\s*:\s*[\w<>[\]| ]+)?\s*=\s*input(?:\.(int|float|bool|string|color|source))?\s*\(\s*([^,)]+)(?:\s*,\s*(["'`])((?:\\.|(?!\4).)*)\4)?/g;

function literal(s: string): unknown {
  const t = s.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  const q = /^(["'`])(.*)\1$/.exec(t);
  if (q) return q[2];
  if (/^(open|high|low|close|volume|hl2|hlc3|ohlc4)$/.test(t)) return t;
  if (/^color\.(\w+)$/.test(t)) return { red: "#F23645", green: "#089981", blue: "#2962FF", orange: "#FF9800", purple: "#9C27B0", yellow: "#FDD835", gray: "#787B86", white: "#FFFFFF", black: "#363A45", teal: "#00897B", aqua: "#00BCD4", lime: "#00E676" }[t.slice(6)] ?? "#2962FF";
  return t;
}

// The inputs, read without running the script: `const name = input.int(20, "Title")`, in order
export function getJsInputsMeta(code: string): PineInputMeta[] {
  const clean = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, m => " ".repeat(m.length));
  const res: PineInputMeta[] = [];
  for (const m of clean.matchAll(INPUT_RE)) {
    const v = literal(m[3]);
    let type = (m[2] || "") as PineInputMeta["type"] | "";
    if (!type) type = typeof v === "boolean" ? "bool" : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : "string";
    res.push({ varName: m[1], type: type as PineInputMeta["type"], title: m[5] ?? m[1], value: v });
  }
  return res;
}

export function isTypeScript(code: string): boolean {
  return /^\s*\/\/\s*@language\s+typescript/im.test(code) || /\b(interface|type)\s+\w+\s*[={<]|:\s*(number|string|boolean|Series|number\[\])\b|\bas\s+(number|string|const)\b/.test(code);
}

export async function runJs(code: string, bars: Bar[], opts: { symbol: string; pineTf: string; inputOverrides?: Record<string, any> }): Promise<PineRunResult> {
  const t0 = performance.now();
  const meta: PineRunResult["meta"] = { title: "My script", isStrategy: false, overlay: false, initialCapital: 100000 };
  const result: PineRunResult = { plots: [], hlines: [], fills: [], markers: [], tables: [], strategyReport: null, inputs: [], logs: [], warnings: [], errors: [], meta, execMs: 0 };
  const fail = (message: string, line = 1) => { result.errors.push({ message, code: "JS", line }); result.execMs = performance.now() - t0; return result; };
  if (typeof Worker === "undefined") return fail("JavaScript indicators need a browser with Web Workers");
  let js = code;
  if (isTypeScript(code)) {
    try {
      const { transform } = await import("sucrase");
      js = transform(code, { transforms: ["typescript"], disableESTransforms: true }).code;
    } catch (e: any) {
      const m = /\((\d+):\d+\)/.exec(String(e?.message));
      return fail(`TypeScript: ${String(e?.message || e).replace(/\s*\(\d+:\d+\)$/, "")}`, m ? Number(m[1]) : 1);
    }
  }
  const names = getJsInputsMeta(code).map(m => m.varName);
  const times = bars.map(b => b.time);
  const reply = await new Promise<any>(resolve => {
    const w = new Worker(new URL("./jsWorker.ts", import.meta.url));
    const timer = setTimeout(() => { w.terminate(); resolve({ error: { message: "The script ran for more than 10 seconds and was stopped (an endless loop?)", line: 1 } }); }, 10_000);
    w.onmessage = e => { clearTimeout(timer); w.terminate(); resolve(e.data); };
    w.onerror = e => { clearTimeout(timer); w.terminate(); resolve({ error: { message: e.message || "The script stopped", line: e.lineno || 1 } }); };
    w.postMessage({
      code: js, overrides: opts.inputOverrides || {}, inputNames: names, symbol: opts.symbol, timeframe: opts.pineTf,
      bars: { time: times, open: bars.map(b => b.open), high: bars.map(b => b.high), low: bars.map(b => b.low), close: bars.map(b => b.close), volume: bars.map(b => b.volume ?? 0) },
    });
  });
  if (reply.error) return fail(reply.error.message, reply.error.line);
  const r = reply.ok;
  Object.assign(meta, { title: r.meta.title, overlay: r.meta.overlay });
  if (r.meta.shortTitle) meta.shortTitle = r.meta.shortTitle;
  result.logs = r.logs;
  result.inputs = r.legend;
  result.plots = (r.plots as any[]).map((p): PinePlotResult => ({
    title: p.title, color: p.color, lineWidth: p.lineWidth, style: p.style,
    values: (p.values as (number | null)[]).reduce<{ time: number; value: number }[]>((a, v, i) => { if (v !== null && i < times.length) a.push({ time: times[i], value: v }); return a; }, []),
  }));
  result.hlines = r.hlines;
  result.fills = r.fills;
  result.markers = (r.markers as any[]).map((m): PineMarker => ({ time: times[m.i], position: m.position, color: m.color, shape: m.shape, text: m.text, price: m.price, textColor: m.textColor }));
  result.execMs = performance.now() - t0;
  return result;
}
