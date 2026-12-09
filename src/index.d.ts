export type JobStatus =
  | "queued"
  | "active"
  | "retrying"
  | "completed"
  | "failed"
  | "cancelled"
  | "dead";


export interface RetryOptions {
  strategy?: "fixed" | "linear" | "exponential" | "full-jitter" | "decorrelated";
  baseMs?: number;
  maxDelayMs?: number;
  prevDelayMs?: number;
  random?: () => number;
}


export interface JobOptions {
  id?: string;
  priority?: number;
  delayMs?: number;
  runAt?: number;
  now?: number;
  dedupKey?: string;
  groupKey?: string;
  maxAttempts?: number;
  timeoutMs?: number;
  retry?: RetryOptions;
}


export interface JobRecord<T = unknown, R = unknown> {
  id: string;
  name: string;
  payload: T;
  dedupKey: string | null;
  groupKey: string | null;
  priority: number;
  basePriority: number;
  seq: number;
  runAt: number;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  timeoutMs: number;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  result: R | undefined;
  error: string | null;
}


export interface QueueOptions {
  concurrency?: number;
  pollIntervalMs?: number;
  priorityBoostMs?: number;
  dlqMaxSize?: number;
  limiter?: TokenBucketLimiter | SlidingWindowLimiter;
  events?: EventBus;
  metrics?: MetricsCollector;
}


export class MinHeap<T> {
  constructor(compareFn: (a: T, b: T) => number, keyFn?: (item: T) => string);
  size(): number;
  peek(): T | null;
  push(item: T): number;
  pop(): T | null;
  updateKey(key: string): boolean;
  removeByKey(key: string): T | null;
  toArray(): T[];
  clear(): void;
}


export class PermanentError extends Error {
  readonly permanent: boolean;
  constructor(message: string);
}


export class DeadLetterQueue {
  readonly maxSize: number;
  constructor(opts?: { maxSize?: number });
  push(job: JobRecord, reason?: string): unknown;
  get(jobId: string): unknown | null;
  list(filterName?: string | null): unknown[];
  remove(jobId: string): boolean;
  purge(): number;
  size(): number;
}


export class TokenBucketLimiter {
  constructor(opts?: { maxTokens?: number; capacity?: number; refillPerSec?: number });
  tryConsume(key?: string, cost?: number, now?: number): boolean;
  waitTimeMs(key?: string, cost?: number, now?: number): number;
}


export class SlidingWindowLimiter {
  constructor(opts?: { limit?: number; windowMs?: number });
  tryConsume(key?: string, cost?: number, now?: number): boolean;
  waitTimeMs(key?: string, cost?: number, now?: number): number;
}


export class EventBus {
  on(eventName: string, fn: (payload: unknown, eventName: string) => void): () => boolean;
  once(eventName: string, fn: (payload: unknown, eventName: string) => void): () => boolean;
  off(eventName: string, fn: (payload: unknown, eventName: string) => void): boolean;
  emit(eventName: string, payload?: unknown): number;
}


export class MiddlewareChain {
  use(fn: (ctx: Record<string, unknown>, next: () => Promise<unknown>) => Promise<unknown>): this;
  execute(ctx: Record<string, unknown>, finalHandler: () => unknown): Promise<unknown>;
}


export class MetricsCollector {
  constructor(opts?: { maxSamples?: number });
  recordEvent(name: string): void;
  recordDuration(jobName: string, durationMs: number, ok?: boolean): void;
  snapshot(): Record<string, unknown>;
}


export class JobQueue {
  readonly concurrency: number;
  readonly dlq: DeadLetterQueue;
  readonly events: EventBus;
  readonly middleware: MiddlewareChain;
  readonly metrics: MetricsCollector;
  constructor(opts?: QueueOptions);
  use(middlewareFn: (ctx: Record<string, unknown>, next: () => Promise<unknown>) => Promise<unknown>): this;
  process<T = unknown, R = unknown>(name: string, handler: (job: JobRecord<T, R>, ctx: Record<string, unknown>) => Promise<R> | R): this;
  enqueue<T = unknown>(name: string, payload?: T, opts?: JobOptions): JobRecord<T>;
  schedule(name: string, cronExpr: string, payload?: unknown, opts?: JobOptions & { overlap?: "skip" | "queue" | "replace" }): unknown;
  reprioritize(id: string, nextPriority: number): JobRecord;
  next(now?: number): JobRecord | null;
  cancel(id: string): boolean;
  complete(id: string, result?: unknown): JobRecord;
  fail(id: string, err: unknown, opts?: { now?: number; permanent?: boolean; deadLetter?: boolean }): JobRecord;
  start(): this;
  pause(): this;
  resume(): this;
  stop(): this;
  drain(): Promise<void>;
  get(id: string): JobRecord | null;
  size(): number;
}


export class JournaledQueue extends JobQueue {
  constructor(dataDir: string, opts?: QueueOptions & { leaseMs?: number; skipCorruptedFrames?: boolean });
  restore(): this;
  touch(id: string, now?: number): boolean;
  reapStalled(now?: number): JobRecord[];
  checkpoint(): number;
}


export class CronSchedule {
  constructor(expr: string, opts?: { seconds?: boolean; tzOffsetMinutes?: number; maxSteps?: number });
  nextRun(fromDate?: Date | number): Date;
  nextRuns(count?: number, fromDate?: Date | number): Date[];
  prevRun(fromDate?: Date | number): Date;
}


export class DagCycleError extends Error {
  readonly cyclePath: string[];
  constructor(cyclePath: string[]);
}


export interface WorkflowStepDef {
  dependsOn?: string[];
  run?: (ctx: { input: unknown; results: Record<string, unknown>; stepId: string; signal?: AbortSignal }) => unknown;
  runIf?: (ctx: { input: unknown; results: Record<string, unknown>; stepId: string }) => boolean;
  compensate?: (ctx: { input: unknown; results: Record<string, unknown>; errors: Record<string, string>; stepId: string }) => unknown;
  joinMode?: "all" | "any";
}


export class WorkflowGraph {
  addNode(id: string, def?: WorkflowStepDef): this;
  validate(): boolean;
  topologicalOrder(): string[];
}


export class WorkflowRunner {
  constructor(graph: WorkflowGraph, opts?: { concurrency?: number; failurePolicy?: "failFast" | "continueIndependent" });
  run(initialInput?: Record<string, unknown>, runOpts?: { signal?: AbortSignal; pauseAfterStep?: string; resumeFrom?: unknown }): Promise<Record<string, unknown>>;
}

export const JOB_STATUSES: Readonly<Record<string, JobStatus>>;
export function createJobRecord(name: string, payload?: unknown, opts?: JobOptions, seq?: number, now?: number): JobRecord;
export function transitionJob(job: JobRecord, nextStatus: JobStatus, details?: { error?: string | null; result?: unknown }, now?: number): JobRecord;
export function canRetryJob(job: JobRecord, err?: unknown, retryIf?: (err: unknown, job: JobRecord) => boolean): boolean;
export function toPrometheus(snap: Record<string, unknown>, prefix?: string): string;
export function evaluateHealth(queue: JobQueue, metricsSnap: Record<string, unknown>, thresholds?: { maxDead?: number; maxQueued?: number }): Record<string, unknown>;
export function createQueue(opts?: QueueOptions): JobQueue;
export function createSchedule(expr: string, opts?: { seconds?: boolean; tzOffsetMinutes?: number }): CronSchedule;
export function parseCron(expr: string, opts?: { seconds?: boolean }): Record<string, unknown>;
export function describeCron(expr: string, opts?: { seconds?: boolean }): string;
export function computeBackoff(attempt: number, opts?: RetryOptions): number;
export function createWorkflow(opts?: { concurrency?: number; failurePolicy?: "failFast" | "continueIndependent" }): {
  step(id: string, def: WorkflowStepDef): ReturnType<typeof createWorkflow>;
  graph: WorkflowGraph;
  run(input?: Record<string, unknown>, runOpts?: Record<string, unknown>): Promise<Record<string, unknown>>;
};


export class CronRegistry {
  register(name: string, cronExpr: string, payload?: unknown, opts?: JobOptions & { overlap?: "skip" | "queue" | "replace"; paused?: boolean }): unknown;
  unregister(name: string): boolean;
  list(): Record<string, unknown>[];
  tick(now?: number, isHolidayFn?: ((date: Date) => boolean) | null): JobRecord[];
}


export class WorkerPool {
  readonly concurrency: number;
  constructor(opts?: { concurrency?: number });
  activeCount(): number;
  hasCapacity(): boolean;
  abortRunning(jobId: string, reason?: unknown): boolean;
  abortAll(reason?: unknown): number;
}


export class ShardCoordinator {
  readonly partitionCount: number;
  constructor(opts?: { partitionCount?: number; heartbeatTtlMs?: number });
  partitionForKey(key: string): number;
  registerWorker(workerId: string, now?: number): number[];
  heartbeat(workerId: string, now?: number): boolean;
  evictStale(now?: number): string[];
  partitionsFor(workerId: string): number[];
  ownsKey(workerId: string, routingKey: string): boolean;
  clusterSummary(): Record<string, number[]>;
}


export class CalendarWindow {
  constructor(opts?: { holidays?: string[]; blackoutHours?: number[]; allowedWeekdays?: number[]; maxJitterMs?: number });
  addHoliday(isoDate: string): this;
  isBlocked(date: Date | number): boolean;
  applyJitter(timestampMs: number, rng?: () => number): number;
}


export interface TraceSpan {
  spanId: string;
  parentSpanId: string | null;
  name: string;
  attrs: Record<string, unknown>;
  startMs: number;
  endMs: number | null;
  durationMs: number | null;
  status: "running" | "ok" | "error";
  error: string | null;
}


export class TraceRecorder {
  readonly maxSpans: number;
  constructor(opts?: { maxSpans?: number });
  startSpan(name: string, attrs?: Record<string, unknown>, parentSpanId?: string | null): TraceSpan;
  endSpan(span: TraceSpan, err?: unknown): TraceSpan;
  slowest(limit?: number): TraceSpan[];
  list(): TraceSpan[];
}


export function renderWorkflowMermaid(graph: WorkflowGraph, direction?: "TD" | "LR" | "RL" | "BT"): string;
export function renderWorkflowDot(graph: WorkflowGraph, title?: string): string;
export function exportQueueBundle(journaledQueue: JournaledQueue, outFile: string): { filePath: string; bytes: number };
export function readQueueBundle(bundleFile: string): Record<string, unknown>;
export function createTimingMiddleware(onTiming: (info: { job: JobRecord; elapsedMs: number }) => void): (ctx: Record<string, unknown>, next: () => Promise<unknown>) => Promise<unknown>;
export function describeBackoffPolicy(opts?: RetryOptions): string;
