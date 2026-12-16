// Types for team-strip.js, ARI's web/team-strip.js copied byte for byte (npm run plugin:copy at the repo root).
import type { Lanes, WorkerBlock } from './protocol'
export function workerRows(workers: WorkerBlock[]): { height: number; blocks: (WorkerBlock & { row: number })[]; extra: number }
export function workerSuffix(count: number | undefined, width: number): string
export function workerDescription(worker: WorkerBlock): string
export function workerBoxes(model: Lanes, positions: Map<string, number>, axis: (time: number) => number, rowHeight: number, small: boolean): { key: string; bot: string; left: number; top: number; width: number; height: number; active: boolean; text: string; details: WorkerBlock[]; more: boolean }[]
export type Slot = { from: number; to: number; model: Lanes }
export type Strip = { seam: number | null; past: Slot[]; live: boolean; first: number | null }
export const CAP: number
export const W_MS: number
export const PENDING_MS: number
export function liveOnly(): Strip
export function liveFrom(s: Strip, now: number): number
export function range(s: Strip, now: number): { from: number; to: number }
export function atStart(s: Strip, now: number): boolean
export function wantEarlier(s: Strip, now: number): { from: number; to: number } | null
export function wantLater(s: Strip, now: number): { from: number; to: number } | 'live' | null
export function addSlot(s: Strip, slot: Slot, now: number): Strip | null
export function addLive(s: Strip): Strip
export function trim(s: Strip, a: number, b: number, now: number): Strip
export function trimLive(s: Strip, now: number): Strip
export function openNow(q: { end: number | null; reply?: unknown; at: number }, now: number): boolean
export function mergeParts(models: Lanes[], window: Lanes['window'], now: number): Lanes
export function stripAxis(times: number[], o: { from: number; to: number; k: number; left?: number }): {
  x: (t: number) => number; folds: { a: number; b: number; x0: number; x1: number; idle: number }[]; starts: { t: number; x: number }[]; width: number }
export function timeAt(x: (t: number) => number, from: number, to: number, px: number): number
export function tickStep(k: number, gap?: number): number
export function roundTimes(from: number, to: number, min: number): { t: number; midnight: boolean }[]
export function clock(t: number): string
export function day(t: number): string
export function rangeText(a: number, b: number, live: boolean, now: number): string
