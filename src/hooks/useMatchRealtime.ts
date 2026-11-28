import { useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapDbDeliveryToDomain, type DbDeliveryRow, type Delivery } from '../lib/scoring';

export type RealtimeConnectionState =
  | 'unconfigured'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

/**
 * Idempotently merges an incoming delivery row into an existing list,
 * updating in-place on void/correction or appending without duplicates.
 */
export function mergeDeliveryIdempotently(
  existing: readonly Delivery[],
  incoming: Delivery
): Delivery[] {
  const index = existing.findIndex(
    (d) =>
      d.idempotencyKey === incoming.idempotencyKey ||
      (d.id && incoming.id && d.id === incoming.id)
  );
  if (index >= 0) {
    const next = [...existing];
    next[index] = incoming;
    return next.sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  }
  return [...existing, incoming].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
}

interface UseMatchRealtimeOptions {
  matchId: string | null | undefined;
  enabled?: boolean;
  onDeliveryChange?: (delivery: Delivery, eventType: 'INSERT' | 'UPDATE') => void;
  onInningsChange?: () => void;
  onMatchChange?: () => void;
  onStreamChange?: () => void;
  onResyncRequired?: () => void;
}

export function useMatchRealtime({
  matchId,
  enabled = true,
  onDeliveryChange,
  onInningsChange,
  onMatchChange,
  onStreamChange,
  onResyncRequired,
}: UseMatchRealtimeOptions) {
  const [connectionState, setConnectionState] = useState<RealtimeConnectionState>(
    isSupabaseConfigured ? 'connecting' : 'unconfigured'
  );

  const callbacksRef = useRef({
    onDeliveryChange,
    onInningsChange,
    onMatchChange,
    onStreamChange,
    onResyncRequired,
  });
  callbacksRef.current = {
    onDeliveryChange,
    onInningsChange,
    onMatchChange,
    onStreamChange,
    onResyncRequired,
  };

  const hadDisconnectRef = useRef(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !matchId || !enabled) {
      setConnectionState(isSupabaseConfigured ? 'offline' : 'unconfigured');
      return;
    }

    setConnectionState('connecting');

    const channel = supabase
      .channel(`match-sync-${matchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'deliveries',
          filter: `match_id=eq.${matchId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const mapped = mapDbDeliveryToDomain(payload.new as DbDeliveryRow);
            callbacksRef.current.onDeliveryChange?.(mapped, payload.eventType);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'innings',
          filter: `match_id=eq.${matchId}`,
        },
        () => {
          callbacksRef.current.onInningsChange?.();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'matches',
          filter: `id=eq.${matchId}`,
        },
        () => {
          callbacksRef.current.onMatchChange?.();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'stream_sessions',
          filter: `match_id=eq.${matchId}`,
        },
        () => {
          callbacksRef.current.onStreamChange?.();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionState('connected');
          if (hadDisconnectRef.current) {
            hadDisconnectRef.current = false;
            callbacksRef.current.onResyncRequired?.();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          hadDisconnectRef.current = true;
          setConnectionState('reconnecting');
        } else if (status === 'CLOSED') {
          hadDisconnectRef.current = true;
          setConnectionState('offline');
        }
      });

    const handleOnline = () => {
      callbacksRef.current.onResyncRequired?.();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('online', handleOnline);
      supabase?.removeChannel(channel);
    };
  }, [matchId, enabled]);

  return { connectionState };
}
