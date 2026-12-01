import {
  calculateRequiredUploadMbps,
  STREAM_QUALITY_PROFILES,
  type CodecPreference,
  type QualityProfileId,
  type StreamFpsOption,
  type VideoCodecId,
} from './streaming';

export type CameraOrientation = 'landscape' | 'portrait';

export interface CodecCapabilityReport {
  browserH264Supported: boolean;
  browserH265Supported: boolean;
  facebookRtmpSupportsH265: false;
  simultaneousDualCodec: 'h264';
  detectionSource: string;
}

export interface CodecResolutionResult {
  selectedCodec: VideoCodecId;
  fallbackApplied: boolean;
  reason: string;
}

export interface AdaptiveRecommendation {
  recommendedProfile: QualityProfileId;
  recommendedBitrateKbps: number;
  recommendedFps: StreamFpsOption;
  requiredUploadMbps: number;
  headroomStatus: 'good' | 'tight' | 'insufficient' | 'unknown';
  explanation: string;
}

export interface DetectedCameraDevice {
  deviceId: string;
  label: string;
  facingGuess: 'user' | 'environment' | 'unknown';
}

export interface HardwareCameraCapabilities {
  permissionGranted: boolean;
  devices: DetectedCameraDevice[];
  canSwitchCamera: boolean;
  canTorch: boolean;
  canFocus: boolean;
  canExposure: boolean;
  canZoom: boolean;
  exposureRange: { min: number; max: number; step: number } | null;
  focusModes: string[];
  activeResolutionLabel: string | null;
  activeFps: number | null;
  browserLimitationsNote: string;
}

export interface NetworkConnectionSnapshot {
  supported: boolean;
  online: boolean;
  effectiveType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
  note: string;
}

export interface EncoderRemoteControlAdapter {
  providerName: string;
  supportsRemoteControl: boolean;
  reason: string;
  startStream?: () => Promise<void>;
  stopStream?: () => Promise<void>;
  getTelemetry?: () => Promise<{
    bitrateKbps?: number;
    fps?: number;
    droppedFrames?: number;
  }>;
}

export const PLAIN_RTMPS_REMOTE_ADAPTER: EncoderRemoteControlAdapter = {
  providerName: 'Manual Dual-RTMPS Mobile Encoder',
  supportsRemoteControl: false,
  reason:
    'Standard RTMP/RTMPS push encoders do not expose a browser remote-control API. Start, stop, and bitrate/codec switching happen directly inside your encoder app on the camera phone.',
};

/**
 * Probes browser-side codec hints safely. Note: external mobile RTMPS encoders
 * have their own hardware codecs independent of the browser runtime.
 */
export function detectCodecCapabilities(): CodecCapabilityReport {
  let browserH264Supported = true;
  let browserH265Supported = false;
  const sources: string[] = [];

  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    sources.push('MediaRecorder');
    browserH264Supported =
      MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01E') ||
      MediaRecorder.isTypeSupported('video/webm;codecs=h264') ||
      true;
    browserH265Supported =
      MediaRecorder.isTypeSupported('video/mp4;codecs=hvc1.1.6.L93.B0') ||
      MediaRecorder.isTypeSupported('video/mp4;codecs=hev1.1.6.L93.B0');
  }

  if (typeof RTCRtpSender !== 'undefined' && typeof RTCRtpSender.getCapabilities === 'function') {
    try {
      const caps = RTCRtpSender.getCapabilities('video');
      const codecs = caps?.codecs ?? [];
      if (codecs.length > 0) sources.push('RTCRtpSender');
      if (codecs.some((c) => /h265|hevc/i.test(c.mimeType))) {
        browserH265Supported = true;
      }
    } catch {
      // Ignore capability probe failures in restricted webviews
    }
  }

  return {
    browserH264Supported,
    browserH265Supported,
    facebookRtmpSupportsH265: false,
    simultaneousDualCodec: 'h264',
    detectionSource: sources.length > 0 ? sources.join(' + ') : 'static-fallback',
  };
}

/**
 * Resolves H.265 vs H.264 safely:
 * - Never advertises H.265 as guaranteed for Facebook and YouTube simultaneously.
 * - Prefers H.265 ONLY when explicitly requested, YouTube-only (or H.265-capable target),
 *   and camera/encoder/browser support is verified; otherwise falls back to H.264.
 */
export function resolveRecommendedCodec(params: {
  preference: CodecPreference;
  enableYouTube: boolean;
  enableFacebook: boolean;
  capabilities?: CodecCapabilityReport;
  externalEncoderSupportsH265?: boolean;
}): CodecResolutionResult {
  const caps = params.capabilities ?? detectCodecCapabilities();
  const encoderH265Ready = Boolean(params.externalEncoderSupportsH265) || caps.browserH265Supported;

  if (params.enableFacebook && params.enableYouTube) {
    return {
      selectedCodec: 'h264',
      fallbackApplied: params.preference === 'prefer_h265',
      reason:
        'Simultaneous YouTube + Facebook Live RTMPS uses H.264 so both destinations accept a single dual-output stream reliably.',
    };
  }

  if (params.enableFacebook && !params.enableYouTube) {
    return {
      selectedCodec: 'h264',
      fallbackApplied: params.preference === 'prefer_h265',
      reason:
        'Facebook Live RTMPS requires H.264 for reliable ingest and viewer playback; falling back to H.264.',
    };
  }

  if (params.preference === 'prefer_h265') {
    if (params.enableYouTube && encoderH265Ready) {
      return {
        selectedCodec: 'h265',
        fallbackApplied: false,
        reason:
          'H.265/HEVC selected for YouTube Live (requires HEVC-enabled encoder and YouTube HLS/HEVC ingest confirmation).',
      };
    }
    return {
      selectedCodec: 'h264',
      fallbackApplied: true,
      reason:
        'H.265/HEVC is not verified across camera/browser/ingest for this target; automatically using H.264 fallback.',
    };
  }

  return {
    selectedCodec: 'h264',
    fallbackApplied: false,
    reason: 'H.264/AVC active for universal mobile encoder, YouTube, and Facebook Live compatibility.',
  };
}

export function recommendStreamSettings(params: {
  estimatedUploadMbps: number | null;
  destinationCount: 1 | 2;
  preferredProfile?: QualityProfileId;
  preferredFps?: StreamFpsOption;
}): AdaptiveRecommendation {
  const targetFps: StreamFpsOption = params.preferredFps ?? 30;
  const fpsMultiplier = targetFps === 60 ? 1.35 : targetFps === 24 ? 0.9 : 1.0;

  if (params.estimatedUploadMbps === null || !Number.isFinite(params.estimatedUploadMbps) || params.estimatedUploadMbps <= 0) {
    const profileId = params.preferredProfile ?? '720p';
    const spec = STREAM_QUALITY_PROFILES[profileId];
    const req = calculateRequiredUploadMbps(profileId, params.destinationCount, targetFps);
    return {
      recommendedProfile: profileId,
      recommendedBitrateKbps: Math.round(spec.recommendedVideoBitrateKbps * fpsMultiplier),
      recommendedFps: targetFps,
      requiredUploadMbps: req.safetyHeadroomMbps,
      headroomStatus: 'unknown',
      explanation: `Run an upload speed check at the ground. ${profileId} @ ${targetFps}fps (${params.destinationCount === 2 ? 'dual' : 'single'}) needs ~${req.safetyHeadroomMbps} Mbps sustained upload.`,
    };
  }

  const upload = params.estimatedUploadMbps;
  const order: QualityProfileId[] = ['1080p', '720p', '480p'];
  for (const pid of order) {
    const req = calculateRequiredUploadMbps(pid, params.destinationCount, targetFps);
    if (upload >= req.safetyHeadroomMbps) {
      const spec = STREAM_QUALITY_PROFILES[pid];
      return {
        recommendedProfile: pid,
        recommendedBitrateKbps: Math.round(spec.recommendedVideoBitrateKbps * fpsMultiplier),
        recommendedFps: targetFps,
        requiredUploadMbps: req.safetyHeadroomMbps,
        headroomStatus: 'good',
        explanation: `${upload.toFixed(1)} Mbps upload supports ${pid} @ ${targetFps}fps comfortably (~${req.safetyHeadroomMbps} Mbps needed with 35% headroom).`,
      };
    }
  }

  // Upload is below even 480p @ targetFps safety headroom — step down FPS to 24 or flag tight/insufficient
  const fallbackReq = calculateRequiredUploadMbps('480p', params.destinationCount, 24);
  const tight = upload >= fallbackReq.recommendedUploadMbps;
  return {
    recommendedProfile: '480p',
    recommendedBitrateKbps: STREAM_QUALITY_PROFILES['480p'].minVideoBitrateKbps,
    recommendedFps: 24,
    requiredUploadMbps: fallbackReq.safetyHeadroomMbps,
    headroomStatus: tight ? 'tight' : 'insufficient',
    explanation: tight
      ? `${upload.toFixed(1)} Mbps upload is tight for ${params.destinationCount === 2 ? 'dual output' : 'streaming'}. Use 480p @ 24fps (${STREAM_QUALITY_PROFILES['480p'].minVideoBitrateKbps} kbps) or switch to single-destination output.`
      : `${upload.toFixed(1)} Mbps upload is too low for stable video (${fallbackReq.safetyHeadroomMbps} Mbps needed). Keep scoreboard live and stream single-destination 480p only if signal improves.`,
  };
}

export function inspectMediaTrackCapabilities(
  track: MediaStreamTrack | null | undefined,
  devices: DetectedCameraDevice[]
): HardwareCameraCapabilities {
  if (!track) {
    return {
      permissionGranted: false,
      devices,
      canSwitchCamera: devices.length > 1,
      canTorch: false,
      canFocus: false,
      canExposure: false,
      canZoom: false,
      exposureRange: null,
      focusModes: [],
      activeResolutionLabel: null,
      activeFps: null,
      browserLimitationsNote:
        'Start Camera Preview to inspect real device capabilities. Browser APIs cannot force hardware features unsupported by your phone or WebView.',
    };
  }

  const caps = (
    typeof track.getCapabilities === 'function' ? track.getCapabilities() : {}
  ) as MediaTrackCapabilities & {
    torch?: boolean;
    focusMode?: string[];
    exposureCompensation?: { min?: number; max?: number; step?: number };
    zoom?: { min?: number; max?: number; step?: number };
  };
  const settings =
    typeof track.getSettings === 'function' ? track.getSettings() : ({} as MediaTrackSettings);

  const canTorch = Boolean(caps.torch);
  const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
  const canFocus = focusModes.length > 0;
  const canExposure = Boolean(
    caps.exposureCompensation &&
      typeof caps.exposureCompensation.min === 'number' &&
      typeof caps.exposureCompensation.max === 'number'
  );
  const canZoom = Boolean(caps.zoom);

  return {
    permissionGranted: true,
    devices,
    canSwitchCamera:
      devices.length > 1 || (Array.isArray(caps.facingMode) && caps.facingMode.length > 1),
    canTorch,
    canFocus,
    canExposure,
    canZoom,
    exposureRange: canExposure
      ? {
          min: caps.exposureCompensation!.min!,
          max: caps.exposureCompensation!.max!,
          step: caps.exposureCompensation!.step ?? 0.5,
        }
      : null,
    focusModes,
    activeResolutionLabel:
      settings.width && settings.height ? `${settings.width}×${settings.height}` : null,
    activeFps: typeof settings.frameRate === 'number' ? Math.round(settings.frameRate) : null,
    browserLimitationsNote:
      'Only controls exposed by your browser MediaStreamTrack.getCapabilities() are active. iOS Safari and some Android WebViews restrict torch/manual focus inside browser previews.',
  };
}

export async function listAvailableCameraDevices(): Promise<DetectedCameraDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all
      .filter((d) => d.kind === 'videoinput')
      .map((d, idx) => {
        const lower = (d.label || '').toLowerCase();
        const facingGuess: DetectedCameraDevice['facingGuess'] = lower.includes('front') ||
          lower.includes('user')
          ? 'user'
          : lower.includes('back') || lower.includes('rear') || lower.includes('environment')
          ? 'environment'
          : 'unknown';
        return {
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
          facingGuess,
        };
      });
  } catch {
    return [];
  }
}

export function getNetworkConnectionSnapshot(): NetworkConnectionSnapshot {
  if (typeof navigator === 'undefined') {
    return {
      supported: false,
      online: true,
      effectiveType: null,
      downlinkMbps: null,
      rttMs: null,
      saveData: false,
      note: 'Network Information API unavailable in non-browser environment.',
    };
  }

  const navWithConn = navigator as Navigator & {
    connection?: {
      effectiveType?: string;
      downlink?: number;
      rtt?: number;
      saveData?: boolean;
    };
  };
  const conn = navWithConn.connection;

  return {
    supported: Boolean(conn),
    online: typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
    effectiveType: conn?.effectiveType ?? null,
    downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : null,
    rttMs: typeof conn?.rtt === 'number' ? conn.rtt : null,
    saveData: Boolean(conn?.saveData),
    note: conn
      ? 'Browser NetworkInformation reports estimated downlink/RTT only. Verify actual ground upload bandwidth before going live.'
      : 'Your browser does not expose NetworkInformation telemetry; enter a manual upload speed check from Speedtest/Fast.',
  };
}

export const STREAM_RECONNECT_STEPS: string[] = [
  '1. Keep the scoring phone running — ball-by-ball scoring queues offline automatically and syncs when 4G/Wi-Fi returns.',
  '2. Check YouTube Studio & Facebook Live Producer: if the broadcast stayed in "Waiting" (< 2–3 mins dropout), your mobile encoder can resume the same RTMPS stream key without creating a new watch link.',
  '3. Drop profile one tier (e.g. 1080p -> 720p, or 720p -> 480p @ 24fps) inside your encoder if dropped frames spike above 5%.',
  '4. If a platform closed the broadcast session and generated a new live video URL, update ONLY the public watch link in Broadcast Studio so viewers follow seamlessly.',
];
