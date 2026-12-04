import { ApiError } from '../api/client'
import { createBatch } from '../api/fuelPrices'
import type { FuelPriceBatchRequest, FuelPriceBatchResponse } from '../api/types'

// Readings wait here until the backend takes them, so nobody waits for it to wake up, and a
// closed tab or a dropped connection loses nothing: the next visit sends whatever is left.
const STORAGE_KEY = 'petrotrend.outbox'

export type Queued = { id: string; request: FuelPriceBatchRequest }

export type Sent =
  | { id: string; request: FuelPriceBatchRequest; status: 'saved'; result: FuelPriceBatchResponse }
  | { id: string; request: FuelPriceBatchRequest; status: 'rejected'; error: unknown }

export type OutboxSnapshot = {
  queued: Queued[]
  /** Why a still-queued request failed last time; absent while it is on its way. */
  failures: Record<string, unknown>
  /** What this tab has sent, newest first. */
  sent: Sent[]
}

const listeners = new Set<() => void>()
const inFlight = new Set<string>()
let snapshot: OutboxSnapshot = { queued: load(), failures: {}, sent: [] }

function load(): Queued[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as Queued[]
  } catch {
    return []
  }
}

function commit(next: OutboxSnapshot) {
  snapshot = next
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next.queued))
  listeners.forEach((listener) => listener())
}

function withoutFailure(id: string): Record<string, unknown> {
  const rest = { ...snapshot.failures }
  delete rest[id]
  return rest
}

function settle(entry: Sent) {
  commit({
    queued: snapshot.queued.filter((q) => q.id !== entry.id),
    failures: withoutFailure(entry.id),
    sent: [entry, ...snapshot.sent],
  })
}

/** A network failure or a server error may pass once the backend is up; a 4xx never will. */
function isTransient(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0 || error.status >= 500
}

async function send(item: Queued) {
  inFlight.add(item.id)
  commit({ ...snapshot, failures: withoutFailure(item.id) })
  try {
    const result = await createBatch(item.request)
    settle({ ...item, status: 'saved', result })
  } catch (error) {
    if (isTransient(error)) commit({ ...snapshot, failures: { ...snapshot.failures, [item.id]: error } })
    else settle({ ...item, status: 'rejected', error })
  } finally {
    inFlight.delete(item.id)
  }
}

/** Sends every queued request not already on its way. `/batch` overwrites, so a repeat is harmless. */
export function flushOutbox() {
  snapshot.queued.filter((item) => !inFlight.has(item.id)).forEach((item) => void send(item))
}

export function enqueue(request: FuelPriceBatchRequest) {
  const item: Queued = { id: crypto.randomUUID(), request }
  commit({ ...snapshot, queued: [...snapshot.queued, item] })
  void send(item)
}

export function subscribeOutbox(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function outboxSnapshot(): OutboxSnapshot {
  return snapshot
}
