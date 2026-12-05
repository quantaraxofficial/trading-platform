// The editor's help for Python and MQL5 scripts: Monaco's own Python and C++ highlighting, plus
// suggestions for this app's Python API (indicator, strategy.*, ta.*, input.*, plot …) and
// MQL5's built-in functions, constants and classes.

import type * as Monaco from "monaco-editor";
import type { ScriptLanguage } from "../../lib/scripting";
import { MQL5_BUILTIN_NAMES } from "../../lib/scripting/mql5Runtime";

export const monacoLanguageFor = (language: ScriptLanguage, pineLang: string) =>
  language === "python" ? "python" : language === "mql5" ? "cpp" : language === "javascript" ? "typescript" : pineLang;

// What a JavaScript / TypeScript indicator can use (lib/scripting/jsWorker): Monaco's TypeScript
// checks and completes against it
const JS_API = `
type Series = number[];
type PlotRef = { kind: "plot" | "hline"; index: number };
declare function indicator(title: string, opts?: { overlay?: boolean; shortTitle?: string }): void;
declare const input: ((defval: any, title?: string) => any) & { int(defval: number, title?: string): number; float(defval: number, title?: string): number; bool(defval: boolean, title?: string): boolean; string(defval: string, title?: string): string; color(defval: string, title?: string): string; source(defval: Series, title?: string): Series };
declare const ta: { sma(s: Series, l: number): Series; ema(s: Series, l: number): Series; rma(s: Series, l: number): Series; wma(s: Series, l: number): Series; rsi(s: Series, l: number): Series; stdev(s: Series, l: number): Series; highest(s: Series, l: number): Series; lowest(s: Series, l: number): Series; cci(s: Series, l: number): Series; tr(): Series; atr(l: number): Series; change(s: Series, l?: number): Series; crossover(a: Series | number, b: Series | number): boolean[]; crossunder(a: Series | number, b: Series | number): boolean[]; cross(a: Series | number, b: Series | number): boolean[]; macd(s: Series, fast?: number, slow?: number, signal?: number): { macd: Series; signal: Series; hist: Series }; bb(s: Series, length?: number, mult?: number): { basis: Series; upper: Series; lower: Series }; vwap(): Series };
declare function plot(s: Series | number, title?: string, opts?: { color?: string; linewidth?: number; style?: "line" | "stepline" | "histogram" | "columns" | "circles" | "cross" | "area" }): PlotRef;
declare function hline(price: number, title?: string, opts?: { color?: string; linestyle?: "solid" | "dashed" | "dotted"; linewidth?: number }): PlotRef;
declare function fill(a: PlotRef, b: PlotRef, opts?: { color?: string; title?: string }): void;
declare function plotshape(cond: boolean[] | Series, title?: string, opts?: { location?: "abovebar" | "belowbar" | "absolute"; color?: string; style?: "arrowup" | "arrowdown" | "triangleup" | "triangledown" | "circle" | "square" | "labelup" | "labeldown"; text?: string; textcolor?: string }): void;
declare function log(...values: any[]): void;
declare function nz(s: Series, replacement?: number): Series;
declare const na: number;
declare const color: { red: string; green: string; blue: string; orange: string; purple: string; yellow: string; lime: string; aqua: string; fuchsia: string; gray: string; white: string; black: string; teal: string; maroon: string; navy: string; olive: string; silver: string; rgb(r: number, g: number, b: number, transp?: number): string; "new"(c: string, transp?: number): string };
declare const open: Series, high: Series, low: Series, close: Series, volume: Series, time: Series, hl2: Series, hlc3: Series, ohlc4: Series, bar_index: number[];
declare const symbol: string, timeframe: string;
`;

const PY: Record<string, [string, string][]> = {
  "": [
    ["indicator", 'indicator(title="My script", overlay=False)'], ["strategy", 'strategy(title, overlay=True, initial_capital=100000)'],
    ["plot", "plot(series, title=None, color=None, linewidth=1, style=\"line\")"], ["hline", "hline(price, title=None, color, linestyle=\"dashed\")"],
    ["fill", "fill(plot_or_hline_1, plot_or_hline_2, color=None)"], ["plotshape", 'plotshape(condition, title=None, location="abovebar", color=None, style="circle", text="")'],
    ["plotchar", "plotchar(condition, title=None, char, location)"], ["nz", "nz(series, replacement=0)"], ["isna", "isna(series)"],
    ["open", "Bar open prices (NumPy array)"], ["high", "Bar highs"], ["low", "Bar lows"], ["close", "Bar closes"], ["volume", "Bar volumes"],
    ["time", "Bar times (UNIX seconds)"], ["hl2", "(high + low) / 2"], ["hlc3", "(high + low + close) / 3"], ["ohlc4", "(open + high + low + close) / 4"],
    ["bar_index", "0 … n-1"], ["na", "NaN (not available)"], ["np", "NumPy"], ["math", "The math module"], ["symbol", "The chart's symbol"], ["timeframe", "The chart's timeframe"],
    ["ta", "Technical analysis functions"], ["input", "Script inputs (shown in Settings)"], ["color", "Colours"], ["shape", "plotshape() shapes"], ["location", "plotshape() locations"],
  ],
  ta: [
    ["sma", "ta.sma(source, length)"], ["ema", "ta.ema(source, length)"], ["rma", "ta.rma(source, length)"], ["wma", "ta.wma(source, length)"], ["vwma", "ta.vwma(source, length)"],
    ["rsi", "ta.rsi(source, length)"], ["macd", "ta.macd(source, fast=12, slow=26, signal=9) → (macd, signal, hist)"], ["bb", "ta.bb(source, length=20, mult=2) → (basis, upper, lower)"],
    ["stdev", "ta.stdev(source, length)"], ["atr", "ta.atr(length)"], ["tr", "ta.tr()"], ["highest", "ta.highest(source, length)"], ["lowest", "ta.lowest(source, length)"],
    ["crossover", "ta.crossover(a, b)"], ["crossunder", "ta.crossunder(a, b)"], ["cross", "ta.cross(a, b)"], ["change", "ta.change(source, length=1)"], ["mom", "ta.mom(source, length)"],
    ["roc", "ta.roc(source, length)"], ["cci", "ta.cci(source, length)"], ["stoch", "ta.stoch(source, high, low, length)"], ["obv", "ta.obv()"], ["cum", "ta.cum(source)"],
    ["sum", "ta.sum(source, length)"], ["barssince", "ta.barssince(condition)"], ["valuewhen", "ta.valuewhen(condition, source, occurrence=0)"], ["vwap", "ta.vwap(source=hlc3)"],
    ["supertrend", "ta.supertrend(factor, atr_period) → (supertrend, direction)"],
  ],
  strategy: [
    ["entry", 'strategy.entry(id, strategy.long, when=condition, qty=None, limit=None, stop=None)'], ["exit", "strategy.exit(id, when=True, stop=None, limit=None)"],
    ["close", "strategy.close(id=None, when=condition)"], ["close_all", "strategy.close_all(when=condition)"], ["cancel", "strategy.cancel(id=None, when=True)"],
    ["long", "Long direction"], ["short", "Short direction"],
  ],
  input: [
    ["int", 'input.int(defval, "Title", minval=None, maxval=None)'], ["float", 'input.float(defval, "Title")'], ["bool", 'input.bool(defval, "Title")'],
    ["string", 'input.string(defval, "Title", options=[...])'], ["source", 'input.source(close, "Source")'], ["color", 'input.color("#2962FF", "Color")'],
  ],
  color: ["red", "green", "blue", "orange", "purple", "yellow", "lime", "aqua", "fuchsia", "gray", "white", "black", "teal", "maroon", "navy", "olive", "silver"].map(c => [c, `color.${c}`] as [string, string]).concat([["new", "color.new(color, transp)"], ["rgb", "color.rgb(r, g, b, transp=0)"]]),
  shape: ["arrowup", "arrowdown", "triangleup", "triangledown", "circle", "square", "diamond", "labelup", "labeldown"].map(s => [s, `shape.${s}`] as [string, string]),
  location: ["abovebar", "belowbar", "absolute"].map(s => [s, `location.${s}`] as [string, string]),
};

const MQL_KEYWORDS = ["input", "sinput", "extern", "static", "const", "return", "if", "else", "for", "while", "do", "switch", "case", "default", "break", "continue", "true", "false", "NULL",
  "int", "uint", "long", "ulong", "short", "ushort", "char", "uchar", "double", "float", "bool", "string", "datetime", "color", "void", "enum", "struct",
  "OnInit", "OnCalculate", "OnTick", "OnDeinit", "OnStart", "_Symbol", "_Period", "_Point", "_Digits", "MqlRates", "MqlTick", "MqlDateTime", "MqlTradeRequest", "MqlTradeResult"];

let registered = false;
export function setupScriptLanguages(monaco: typeof Monaco) {
  if (registered) return;
  registered = true;
  try {
    const ts = (monaco.languages as any).typescript;
    ts?.typescriptDefaults.addExtraLib(JS_API, "ts:tradepilot-indicator.d.ts");
    ts?.typescriptDefaults.setCompilerOptions({ target: 99, allowNonTsExtensions: true, noLib: false, lib: ["es2020"] });
  } catch { /* the TypeScript worker isn't there */ }
  const K = monaco.languages.CompletionItemKind;
  monaco.languages.registerCompletionItemProvider("python", {
    triggerCharacters: ["."],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
      const before = model.getLineContent(position.lineNumber).slice(0, word.startColumn - 1);
      const ns = (before.match(/(\w+)\.$/) || [])[1];
      const list = ns ? PY[ns] : PY[""];
      if (!list) return { suggestions: [] };
      return {
        suggestions: list.map(([label, detail]) => ({
          label, detail, range, insertText: label,
          kind: /\(/.test(detail) ? K.Function : ns === "color" || ns === "shape" || ns === "location" ? K.Constant : K.Variable,
        })),
      };
    },
  });
  const mql = [
    ...MQL5_BUILTIN_NAMES.funcs.map(n => ({ label: n, kind: K.Function })),
    ...MQL5_BUILTIN_NAMES.consts.map(n => ({ label: n, kind: K.Constant })),
    ...MQL5_BUILTIN_NAMES.classes.map(n => ({ label: n, kind: K.Class })),
    ...MQL_KEYWORDS.map(n => ({ label: n, kind: K.Keyword })),
  ];
  monaco.languages.registerCompletionItemProvider("cpp", {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
      return { suggestions: mql.map(m => ({ ...m, insertText: m.label, range })) };
    },
  });
}
