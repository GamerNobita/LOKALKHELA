import React, { useEffect, useId, useState } from 'react';
import { ExternalLink, Radio, Tv, AlertCircle } from 'lucide-react';
import { STREAM_QUALITY_PROFILES, type QualityProfileId, type StreamStatus } from '../../lib/streaming';

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string,
        options: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: () => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => {
        destroy: () => void;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    __lkYtCallbacks?: Array<() => void>;
  }
}

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    window.__lkYtCallbacks = window.__lkYtCallbacks ?? [];
    window.__lkYtCallbacks.push(resolve);

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        const callbacks = window.__lkYtCallbacks ?? [];
        window.__lkYtCallbacks = [];
        callbacks.forEach((cb) => cb());
      };

      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  });
}

function mapYouTubePlayerError(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID configured for this stream.';
    case 5:
      return 'HTML5 player could not load this stream on your browser.';
    case 100:
      return 'This YouTube stream is private, deleted, or not yet published.';
    case 101:
    case 150:
      return 'The channel owner disabled embedding for this stream. Use the external Watch on YouTube link below.';
    default:
      return 'Stream playback is currently unavailable. Live scorecard remains active below.';
  }
}

interface YouTubeLivePlayerProps {
  youtubeVideoId?: string | null;
  youtubeWatchUrl?: string | null;
  facebookLiveUrl?: string | null;
  facebookPageName?: string | null;
  status: StreamStatus;
  qualityProfile: QualityProfileId;
  broadcastNotes?: string | null;
}

export const YouTubeLivePlayer: React.FC<YouTubeLivePlayerProps> = ({
  youtubeVideoId,
  youtubeWatchUrl,
  facebookLiveUrl,
  facebookPageName,
  status,
  qualityProfile,
  broadcastNotes,
}) => {
  const playerContainerId = useId().replace(/:/g, '_');
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [playerReady, setPlayerReady] = useState(false);

  const canEmbedVideo =
    Boolean(youtubeVideoId) && (status === 'live' || status === 'ended');

  useEffect(() => {
    setEmbedError(null);
    setPlayerReady(false);
    if (!canEmbedVideo || !youtubeVideoId) return;

    let destroyed = false;
    let playerInstance: { destroy: () => void } | null = null;

    loadYouTubeIframeApi().then(() => {
      if (destroyed || !window.YT || typeof window.YT.Player !== 'function') return;

      playerInstance = new window.YT.Player(playerContainerId, {
        videoId: youtubeVideoId,
        playerVars: {
          autoplay: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          origin: typeof window !== 'undefined' ? window.location.origin : '',
        },
        events: {
          onReady: () => {
            if (!destroyed) setPlayerReady(true);
          },
          onError: (event) => {
            if (!destroyed) setEmbedError(mapYouTubePlayerError(event.data));
          },
        },
      });
    });

    return () => {
      destroyed = true;
      try {
        playerInstance?.destroy();
      } catch {
        // Ignore player teardown errors if DOM node already unmounted
      }
    };
  }, [canEmbedVideo, youtubeVideoId, playerContainerId]);

  const profileSpec = STREAM_QUALITY_PROFILES[qualityProfile] ?? STREAM_QUALITY_PROFILES['720p'];
  const effectiveYoutubeUrl =
    youtubeWatchUrl ?? (youtubeVideoId ? `https://www.youtube.com/watch?v=${youtubeVideoId}` : null);

  return (
    <div className="space-y-3">
      <div className="aspect-video w-full rounded-2xl overflow-hidden bg-[#111C33] border border-white/10 relative flex flex-col items-center justify-center">
        {canEmbedVideo && !embedError ? (
          <>
            <div id={playerContainerId} className="w-full h-full" />
            {!playerReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111C33] text-center p-6 pointer-events-none">
                <Radio className="w-8 h-8 text-[#22C55E] mb-2" aria-hidden="true" />
                <p className="text-sm font-semibold text-white">Loading YouTube Live Player...</p>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Scorecard updates below work independently even on low bandwidth.
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="p-6 text-center space-y-3 max-w-md">
            {embedError ? (
              <AlertCircle className="w-10 h-10 text-[#FBBF24] mx-auto" aria-hidden="true" />
            ) : (
              <Tv className="w-10 h-10 text-[#22C55E] mx-auto" aria-hidden="true" />
            )}
            <div className="space-y-1">
              <h2 className="font-display text-xl font-bold text-white">
                {embedError
                  ? 'YouTube Embed Unavailable'
                  : status === 'waiting'
                  ? 'Stream Starting Soon (Waiting for Encoder)'
                  : status === 'planned'
                  ? 'Live Stream Scheduled'
                  : status === 'ended'
                  ? 'Broadcast Ended'
                  : 'Video Stream Offline'}
              </h2>
              <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                {embedError ??
                  broadcastNotes ??
                  'Live ball-by-ball scoring stays active below even while the video stream is offline or waiting.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Stream Metadata & External Watch Links */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#CBD5E1] px-1">
        <span>
          Profile: <strong className="text-white">{profileSpec.id}</strong> ({profileSpec.resolution} @ {profileSpec.fps} FPS) · Status:{' '}
          <strong className="text-[#22C55E] uppercase">{status}</strong>
        </span>

        <div className="flex flex-wrap items-center gap-3">
          {effectiveYoutubeUrl && (
            <a
              href={effectiveYoutubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#F8FAFC] hover:text-[#4ADE80] underline underline-offset-4 min-h-[32px]"
            >
              <span>Watch on YouTube</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
          {facebookLiveUrl && (
            <a
              href={facebookLiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#93C5FD] hover:text-white underline underline-offset-4 min-h-[32px]"
            >
              <span>
                {facebookPageName ? `Watch on Facebook (${facebookPageName})` : 'Watch on Facebook'}
              </span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
