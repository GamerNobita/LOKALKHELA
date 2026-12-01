import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { isSupabaseConfigured } from '../lib/supabase';
import { SAMPLE_MATCHES } from '../data/sampleMatches';
import {
  mapDbTotalsToOverlayData,
  mapSampleToOverlayData,
  parseOverlayConfig,
} from '../lib/overlay';
import { mergeDeliveryIdempotently, useMatchRealtime } from '../hooks/useMatchRealtime';
import {
  fetchPublicMatchCenter,
  type PublicMatchCenterData,
} from '../services/publicService';
import {
  fetchMatchStreamBundle,
  type MatchStreamBundle,
} from '../services/streamService';
import { BroadcastScoreOverlay } from '../components/stream/BroadcastScoreOverlay';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const OverlayPage: React.FC = () => {
  const { matchId } = useParams<{ matchId: string }>();
  const [searchParams] = useSearchParams();

  const isLiveUuidMatch = isSupabaseConfigured && Boolean(matchId && UUID_REGEX.test(matchId));
  const [centerData, setCenterData] = useState<PublicMatchCenterData | null>(null);
  const [streamBundle, setStreamBundle] = useState<MatchStreamBundle>({
    session: null,
    destinations: [],
  });

  const loadOverlayData = useCallback(async () => {
    if (!isLiveUuidMatch || !matchId) return;
    try {
      const [center, stream] = await Promise.all([
        fetchPublicMatchCenter(matchId),
        fetchMatchStreamBundle(matchId).catch(() => ({ session: null, destinations: [] })),
      ]);
      setCenterData(center);
      setStreamBundle(stream);
    } catch {
      // Keep last known score rendered on transient mobile disconnects
    }
  }, [isLiveUuidMatch, matchId]);

  useEffect(() => {
    loadOverlayData();
  }, [loadOverlayData]);

  useMatchRealtime({
    matchId: isLiveUuidMatch ? matchId : null,
    enabled: isLiveUuidMatch,
    onDeliveryChange: (incoming) => {
      setCenterData((prev) => {
        if (!prev) return prev;
        const currentList = prev.deliveriesByInnings[incoming.inningsId] ?? [];
        const updatedList = mergeDeliveryIdempotently(currentList, incoming);
        return {
          ...prev,
          deliveriesByInnings: {
            ...prev.deliveriesByInnings,
            [incoming.inningsId]: updatedList,
          },
        };
      });
      loadOverlayData();
    },
    onInningsChange: loadOverlayData,
    onMatchChange: loadOverlayData,
    onStreamChange: loadOverlayData,
    onSubstitutionChange: loadOverlayData,
    onResyncRequired: loadOverlayData,
  });

  const config = useMemo(
    () => parseOverlayConfig(streamBundle.session?.overlay_config, searchParams),
    [streamBundle.session?.overlay_config, searchParams]
  );

  // Ensure transparent canvas (or chroma green) without inheriting dark navy body background
  useEffect(() => {
    const prevBodyBg = document.body.style.backgroundColor;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const targetBg = config.bg === 'chroma' ? '#00B140' : 'transparent';
    document.body.style.backgroundColor = targetBg;
    document.documentElement.style.backgroundColor = targetBg;
    return () => {
      document.body.style.backgroundColor = prevBodyBg;
      document.documentElement.style.backgroundColor = prevHtmlBg;
    };
  }, [config.bg]);

  const overlayData = useMemo(() => {
    if (isLiveUuidMatch && centerData) {
      const activeInn =
        centerData.innings.find((i) => !i.is_completed) ??
        centerData.innings[centerData.innings.length - 1] ??
        null;
      const totals = activeInn ? centerData.totalsByInnings[activeInn.id] ?? null : null;
      return mapDbTotalsToOverlayData({
        match: centerData.match,
        activeInnings: activeInn,
        totals,
        players: centerData.players,
        innings: centerData.innings,
        totalsByInnings: centerData.totalsByInnings,
        substitutions: centerData.substitutions,
        resultSummary: centerData.result?.result_summary ?? null,
      });
    }

    const sampleMatch =
      SAMPLE_MATCHES.find((m) => m.id === matchId) ?? SAMPLE_MATCHES[0];
    return mapSampleToOverlayData(sampleMatch);
  }, [isLiveUuidMatch, centerData, matchId]);

  const isCenteredMode =
    config.layout === 'fullscreen' || (config.screenMode ?? 'live') !== 'live';

  return (
    <div
      className={`min-h-screen w-full flex flex-col ${
        isCenteredMode ? 'justify-center' : 'justify-end'
      } p-3 sm:p-6 ${config.bg === 'chroma' ? 'bg-[#00B140]' : 'bg-transparent'}`}
    >
      <div className="w-full flex justify-center">
        <BroadcastScoreOverlay data={overlayData} config={config} />
      </div>
    </div>
  );
};
