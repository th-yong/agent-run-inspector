// Types for lane-layout.js, ARI's web/lane-layout.js copied byte for byte (npm run plugin:copy at the repo root).
export function laneRows(rows: { divider?: boolean }[], o: { row: number; head: number; divider: number }): { ys: number[]; height: number }
export function timeX(end: number, left: number, right: number, span: number): (t: number) => number
export function fitText(s: string, px: number, cw: number, m?: (s: string) => number): string
export const WIDE: number
export function textW(s: string, cw: number, m?: (s: string) => number): number
export function cleanTitle(s?: string): string
export function openTitle(request: import('./protocol').Request): string
export const IDLE: number
export const FOLD: number
export function foldX(times: number[], o: { from: number; to: number; left: number; right: number; idle?: number; fold?: number }): {
  x: (t: number) => number; folds: { a: number; b: number; x0: number; x1: number; idle: number }[]; starts: { t: number; x: number }[] }
export type BarIn = { id: string; from: string; to: string; kind: string; at: number; end: number | null; expired?: boolean; label: string; tail?: string; mark?: string; win?: boolean }
export type Bar = { id: string; row: string; lane: 0 | 1; x0: number; x1: number; open: boolean; place: 'in' | 'left' | 'dot'; text: string; tail: string; dot: boolean }
export type More = { row: string; lane: 0 | 1; x0: number; x1: number; ids: string[] }
export function barLayout(requests: BarIn[], o: { x: (t: number) => number; left: number; right: number; cw: number; pad?: number; leftMax?: number; maxW?: number; drift?: number; minW?: number; openW?: number; keep?: boolean; measure?: (s: string, q: BarIn) => number; moreGap?: number }): { bars: Bar[]; more: More[] }
export function waitLayout(requests: BarIn[], o: { x: (t: number) => number; left: number }): { row: string; names: string[]; lines: { id: string; x0: number }[] }[]
export function clearLabels(boxes: { x0: number; x1: number; y0: number; y1: number; win?: boolean }[], gap?: number): boolean[]
export function circled(n: number): string
export function chainPaths(bars: { id: string; step: number; from: string; to: string; x0: number; x1: number; y: number; y0: number; y1: number }[]): { id: string; d: string }[]
export function laneTaken(bars: { row: string; lane: number; x0: number; x1: number }[], row: string, lane: number, x0: number, x1: number): boolean
export function nameBeside(rows: { name: string; label: string; team: string }[], here: string, name: string): string
export const DOT_GAP: number
export function axisKeep(ticks: { kind: 'end' | 'time' | 'fold'; x0: number; x1: number }[], gap?: number, foldGap?: number): boolean[]
export function homeOf(id: string, mores: Map<string, string[]>, kept: Map<string, Element>): Element | undefined
export function keepFocus(box: Element, rebuild: () => void): void
