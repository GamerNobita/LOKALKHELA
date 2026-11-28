import type { Delivery } from './scoring';

export type SyncState = 'pending' | 'syncing' | 'failed';

export interface QueuedDeliveryItem {
  delivery: Delivery;
  syncState: SyncState;
  lastError: string | null;
  queuedAt: string;
}

const QUEUE_KEY_PREFIX = 'localkhela_scoring_queue_v1_';

function getStorageKey(inningsId: string): string {
  return `${QUEUE_KEY_PREFIX}${inningsId}`;
}

export function loadPendingQueue(inningsId: string): QueuedDeliveryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(inningsId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedDeliveryItem[]) : [];
  } catch {
    return [];
  }
}

export function savePendingQueue(inningsId: string, items: QueuedDeliveryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(getStorageKey(inningsId));
    } else {
      window.localStorage.setItem(getStorageKey(inningsId), JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function enqueuePendingDelivery(
  inningsId: string,
  delivery: Delivery,
  lastError: string | null = null
): QueuedDeliveryItem[] {
  const current = loadPendingQueue(inningsId);
  if (current.some((item) => item.delivery.idempotencyKey === delivery.idempotencyKey)) {
    return current;
  }
  const next: QueuedDeliveryItem[] = [
    ...current,
    {
      delivery,
      syncState: lastError ? 'failed' : 'pending',
      lastError,
      queuedAt: new Date().toISOString(),
    },
  ];
  savePendingQueue(inningsId, next);
  return next;
}

export function removeQueuedDelivery(
  inningsId: string,
  idempotencyKey: string
): QueuedDeliveryItem[] {
  const current = loadPendingQueue(inningsId);
  const next = current.filter((item) => item.delivery.idempotencyKey !== idempotencyKey);
  savePendingQueue(inningsId, next);
  return next;
}

/**
 * Removes any locally queued items whose idempotencyKey has already been
 * confirmed in authoritative server deliveries, preventing silent duplicates.
 */
export function pruneConfirmedFromQueue(
  inningsId: string,
  confirmedDeliveries: readonly Delivery[]
): QueuedDeliveryItem[] {
  const confirmedKeys = new Set(confirmedDeliveries.map((d) => d.idempotencyKey));
  const current = loadPendingQueue(inningsId);
  const remaining = current.filter((item) => !confirmedKeys.has(item.delivery.idempotencyKey));
  savePendingQueue(inningsId, remaining);
  return remaining;
}

/**
 * Reconciles pending queued deliveries sequentially against a commit callback.
 * Stops cleanly on version conflict or network failure without dropping remaining items.
 */
export async function reconcilePendingQueue(params: {
  inningsId: string;
  initialVersion: number;
  confirmedDeliveries: readonly Delivery[];
  commitFn: (
    delivery: Delivery,
    expectedVersion: number
  ) => Promise<{ status: 'committed' | 'duplicate_ignored'; newVersion?: number }>;
}): Promise<{
  syncedCount: number;
  remainingQueue: QueuedDeliveryItem[];
  latestVersion: number;
  conflictOrError: string | null;
}> {
  let queue = pruneConfirmedFromQueue(params.inningsId, params.confirmedDeliveries);
  let version = params.initialVersion;
  let syncedCount = 0;

  while (queue.length > 0) {
    const head = queue[0];
    try {
      const res = await params.commitFn(head.delivery, version);
      if (typeof res.newVersion === 'number') {
        version = res.newVersion;
      } else if (res.status === 'committed') {
        version += 1;
      }
      queue = removeQueuedDelivery(params.inningsId, head.delivery.idempotencyKey);
      syncedCount += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync error';
      const updatedHead: QueuedDeliveryItem = {
        ...head,
        syncState: 'failed',
        lastError: message,
      };
      const updatedQueue = [updatedHead, ...queue.slice(1)];
      savePendingQueue(params.inningsId, updatedQueue);
      return {
        syncedCount,
        remainingQueue: updatedQueue,
        latestVersion: version,
        conflictOrError: message,
      };
    }
  }

  return {
    syncedCount,
    remainingQueue: [],
    latestVersion: version,
    conflictOrError: null,
  };
}
