// Types for lane-layout.js, ARI's web/lane-layout.js copied byte for byte (npm run plugin:copy at the repo root).
export function laneRows(rows: { divider?: boolean }[], o: { row: number; head: number; divider: number }): { ys: number[]; height: number }
export function timeX(end: number, left: number, right: number, span: number): (t: number) => number
export function fitText(s: string, px: number, cw: number): string
type BarIn = { id: string; from: string; to: string; kind: string; at: number; end: number | null; expired?: boolean; label: string }
export type Bar = { id: string; row: string; lane: 0 | 1; x0: number; x1: number; open: boolean; place: 'in' | 'left' | 'dot'; text: string; dot: boolean }
export function barLayout(requests: BarIn[], o: { x: (t: number) => number; left: number; right: number; cw: number; pad?: number; leftMax?: number }): Bar[]
export function waitLayout(requests: BarIn[], o: { x: (t: number) => number; left: number }): { row: string; names: string[]; lines: { id: string; x0: number }[] }[]
export function clearLabels(boxes: { x0: number; x1: number; y0: number; y1: number; win?: boolean }[], gap?: number): boolean[]
export function circled(n: number): string
export function chainPaths(bars: { id: string; step: number; from: string; to: string; x0: number; x1: number; y: number; y0: number; y1: number }[]): { id: string; d: string }[]
export function laneTaken(bars: { row: string; lane: number; x0: number; x1: number }[], row: string, lane: number, x0: number, x1: number): boolean
export function nameBeside(rows: { name: string; label: string; team: string }[], here: string, name: string): string
export const DOT_GAP: number
export function keepFocus(box: Element, rebuild: () => void): void
