import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  Check,
  FlipHorizontal2,
  History,
  Radio,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sun,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import {
  detectCodecCapabilities,
  getNetworkConnectionSnapshot,
  inspectMediaTrackCapabilities,
  listAvailableCameraDevices,
  PLAIN_RTMPS_REMOTE_ADAPTER,
  recommendStreamSettings,
  resolveRecommendedCodec,
  STREAM_RECONNECT_STEPS,
  type CameraOrientation,
  type DetectedCameraDevice,
  type HardwareCameraCapabilities,
} from '../../lib/broadcastCamera';
import {
  calculateRequiredUploadMbps,
  DUAL_RTMPS_ENCODER_GUIDE,
  MULTI_DEVICE_CREW_CHECKLIST,
  MULTI_PHONE_CHECKLIST,
  SINGLE_PHONE_CHECKLIST,
  STREAM_QUALITY_PROFILES,
  type CodecPreference,
  type QualityProfileId,
  type StreamFpsOption,
  type StreamStatus,
  type WorkflowMode,
} from '../../lib/streaming';
import {
  fetchMatchStreamBundle,
  saveMatchStreamSession,
  type StreamSessionEventRow,
} from '../../services/streamService';
import type { MatchRow } from '../../types/database';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';

interface BroadcastStudioPanelProps {
  isConfigured: boolean;
  userId?: string;
  ownedMatches: MatchRow[];
  selectedMatchId: string;
  onSelectMatchId: (matchId: string) => void;
  onGoToMatchSetup: () => void;
}

type StudioWizardStep = 1 | 2 | 3 | 4;

export const BroadcastStudioPanel: React.FC<BroadcastStudioPanelProps> = ({
  isConfigured,
  userId,
  ownedMatches,
  selectedMatchId,
  onSelectMatchId,
  onGoToMatchSetup,
}) => {
  const [wizardStep, setWizardStep] = useState<StudioWizardStep>(1);

  // Persisted stream session state
  const [youtubeInput, setYoutubeInput] = useState('');
  const [facebookLiveUrl, setFacebookLiveUrl] = useState('');
  const [facebookPageName, setFacebookPageName] = useState('');
  const [status, setStatus] = useState<StreamStatus>('planned');
  const [qualityProfile, setQualityProfile] = useState<QualityProfileId>('720p');
  const [targetFps, setTargetFps] = useState<StreamFpsOption>(30);
  const [targetBitrateKbps, setTargetBitrateKbps] = useState<number>(3500);
  const [codecPreference, setCodecPreference] = useState<CodecPreference>('auto_h264');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('two_phone');
  const [orientation, setOrientation] = useState<CameraOrientation>('landscape');
  const [testedUploadMbps, setTestedUploadMbps] = useState<string>('');
  const [encoderAppLabel, setEncoderAppLabel] = useState<string>('PRISM Live / Larix');
  const [broadcastNotes, setBroadcastNotes] = useState('');
  const [enableYouTube, setEnableYouTube] = useState(true);
  const [enableFacebook, setEnableFacebook] = useState(false);

  const [sessionEvents, setSessionEvents] = useState<StreamSessionEventRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedScorerLink, setCopiedScorerLink] = useState(false);

  // Browser camera preview & hardware capability state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [torchOn, setTorchOn] = useState(false);
  const [exposureVal, setExposureVal] = useState<number>(0);
  const [cameraDevices, setCameraDevices] = useState<DetectedCameraDevice[]>([]);
  const [cameraCaps, setCameraCaps] = useState<HardwareCameraCapabilities>(() =>
    inspectMediaTrackCapabilities(null, [])
  );

  // Pre-live checklist state
  const [checkPermissions, setCheckPermissions] = useState(false);
  const [checkUpload, setCheckUpload] = useState(false);
  const [checkKeysInEncoder, setCheckKeysInEncoder] = useState(false);

  const codecCaps = useMemo(() => detectCodecCapabilities(), []);
  const networkSnapshot = useMemo(() => getNetworkConnectionSnapshot(), []);

  const stopCameraPreview = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraPreview();
    };
  }, [stopCameraPreview]);

  useEffect(() => {
    listAvailableCameraDevices().then(setCameraDevices);
  }, []);

  const startCameraPreview = useCallback(
    async (opts?: { nextFacing?: 'environment' | 'user'; nextDeviceId?: string; nextOrientation?: CameraOrientation }) => {
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera preview API (navigator.mediaDevices.getUserMedia) is unavailable in this browser.');
        return;
      }

      stopCameraPreview();
      const targetFacing = opts?.nextFacing ?? facingMode;
      const targetOrient = opts?.nextOrientation ?? orientation;
      const profileSpec = STREAM_QUALITY_PROFILES[qualityProfile];
      const reqWidth = targetOrient === 'landscape' ? profileSpec.width : profileSpec.height;
      const reqHeight = targetOrient === 'landscape' ? profileSpec.height : profileSpec.width;

      try {
        const videoConstraint: MediaTrackConstraints = opts?.nextDeviceId
          ? {
              deviceId: { exact: opts.nextDeviceId },
              width: { ideal: reqWidth },
              height: { ideal: reqHeight },
              frameRate: { ideal: targetFps },
            }
          : {
              facingMode: { ideal: targetFacing },
              width: { ideal: reqWidth },
              height: { ideal: reqHeight },
              frameRate: { ideal: targetFps },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });
        mediaStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        const track = stream.getVideoTracks()[0] ?? null;
        const devices = await listAvailableCameraDevices();
        setCameraDevices(devices);
        setCameraCaps(inspectMediaTrackCapabilities(track, devices));
        setCameraActive(true);
        setCheckPermissions(true);
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? `Camera preview unavailable: ${err.message}`
            : 'Camera permission denied or no camera available.'
        );
        setCameraActive(false);
      }
    },
    [facingMode, orientation, qualityProfile, targetFps, stopCameraPreview]
  );

  const handleToggleTorch = async () => {
    const track = mediaStreamRef.current?.getVideoTracks()[0];
    if (!track || !cameraCaps.canTorch) return;
    const nextTorch = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextTorch } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(nextTorch);
    } catch {
      setCameraError('This device browser blocked toggling the camera torch.');
    }
  };

  const handleExposureChange = async (value: number) => {
    setExposureVal(value);
    const track = mediaStreamRef.current?.getVideoTracks()[0];
    if (!track || !cameraCaps.canExposure) return;
    try {
      await track.applyConstraints({
        advanced: [{ exposureCompensation: value } as unknown as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore constraint rejection on restricted camera drivers
    }
  };

  // Load persisted bundle when match changes
  const loadStreamBundle = useCallback(async () => {
    if (!isConfigured || !selectedMatchId) {
      setSessionEvents([]);
      return;
    }
    try {
      const bundle = await fetchMatchStreamBundle(selectedMatchId, true);
      if (bundle.session) {
        setYoutubeInput(bundle.session.youtube_watch_url ?? bundle.session.youtube_video_id ?? '');
        setFacebookLiveUrl(bundle.session.facebook_live_url ?? '');
        const fbDest = bundle.destinations.find((d) => d.platform === 'facebook');
        const ytDest = bundle.destinations.find((d) => d.platform === 'youtube');
        setFacebookPageName(fbDest?.facebook_page_name ?? '');
        setStatus(bundle.session.status);
        const prof = bundle.session.selected_quality_profile;
        setQualityProfile(prof);
        setCodecPreference(bundle.session.codec_preference ?? 'auto_h264');
        setWorkflowMode(bundle.session.workflow_mode ?? 'two_phone');
        setTargetFps(bundle.session.broadcast_metadata?.targetFps ?? 30);
        setTargetBitrateKbps(
          bundle.session.broadcast_metadata?.targetBitrateKbps ??
            STREAM_QUALITY_PROFILES[prof].recommendedVideoBitrateKbps
        );
        setOrientation(bundle.session.broadcast_metadata?.orientation ?? 'landscape');
        setTestedUploadMbps(
          bundle.session.broadcast_metadata?.testedUploadMbps
            ? String(bundle.session.broadcast_metadata.testedUploadMbps)
            : ''
        );
        setEncoderAppLabel(bundle.session.broadcast_metadata?.encoderAppLabel ?? 'PRISM Live / Larix');
        setBroadcastNotes(bundle.session.broadcast_notes ?? '');
        setEnableYouTube(ytDest ? ytDest.is_enabled : Boolean(bundle.session.youtube_video_id));
        setEnableFacebook(fbDest ? fbDest.is_enabled : Boolean(bundle.session.facebook_live_url));
      } else {
        setYoutubeInput('');
        setFacebookLiveUrl('');
        setFacebookPageName('');
        setStatus('planned');
        setQualityProfile('720p');
        setTargetFps(30);
        setTargetBitrateKbps(STREAM_QUALITY_PROFILES['720p'].recommendedVideoBitrateKbps);
        setCodecPreference('auto_h264');
        setWorkflowMode('two_phone');
        setBroadcastNotes('');
        setEnableYouTube(true);
        setEnableFacebook(false);
      }
      setSessionEvents(bundle.events ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load stream session.');
    }
  }, [isConfigured, selectedMatchId]);

  useEffect(() => {
    loadStreamBundle();
  }, [loadStreamBundle]);

  const parsedUploadMbps = useMemo(() => {
    const n = Number(testedUploadMbps);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [testedUploadMbps]);

  const destinationCount: 1 | 2 = enableYouTube && enableFacebook ? 2 : 1;

  const codecResolution = useMemo(
    () =>
      resolveRecommendedCodec({
        preference: codecPreference,
        enableYouTube,
        enableFacebook,
        capabilities: codecCaps,
      }),
    [codecPreference, enableYouTube, enableFacebook, codecCaps]
  );

  const adaptiveAdvice = useMemo(
    () =>
      recommendStreamSettings({
        estimatedUploadMbps: parsedUploadMbps,
        destinationCount,
        preferredProfile: qualityProfile,
        preferredFps: targetFps,
      }),
    [parsedUploadMbps, destinationCount, qualityProfile, targetFps]
  );

  const bandwidthReq = useMemo(
    () => calculateRequiredUploadMbps(qualityProfile, destinationCount, targetFps, targetBitrateKbps),
    [qualityProfile, destinationCount, targetFps, targetBitrateKbps]
  );

  const handleSaveSession = async (overrideStatus?: StreamStatus) => {
    if (!isConfigured || !selectedMatchId) return;
    setSaveMsg(null);
    setErrorMsg(null);
    setSaving(true);
    const nextStatus = overrideStatus ?? status;
    if (overrideStatus) setStatus(overrideStatus);

    try {
      await saveMatchStreamSession(
        {
          matchId: selectedMatchId,
          youtubeInput,
          facebookLiveUrl,
          facebookPageName,
          status: nextStatus,
          selectedQualityProfile: qualityProfile,
          codecPreference,
          workflowMode,
          broadcastMetadata: {
            targetFps,
            targetBitrateKbps,
            selectedCodec: codecResolution.selectedCodec,
            orientation,
            testedUploadMbps: parsedUploadMbps,
            encoderAppLabel: encoderAppLabel.trim() || undefined,
          },
          broadcastNotes,
          enableYouTubeDestination: enableYouTube,
          enableFacebookDestination: enableFacebook,
        },
        userId
      );
      await loadStreamBundle();
      setSaveMsg(`Broadcast session saved (${nextStatus.toUpperCase()}, ${qualityProfile} · ${codecResolution.selectedCodec.toUpperCase()}) and synced via Realtime.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save stream session.');
    } finally {
      setSaving(false);
    }
  };

  const scorerUrl =
    typeof window !== 'undefined' && selectedMatchId
      ? `${window.location.origin}/scorer?matchId=${selectedMatchId}`
      : '';

  return (
    <div className="space-y-6">
      {/* Broadcast Dashboard Header & Stream Wizard Stepper */}
      <Card className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-white">
              <Radio className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
              <h2 className="text-base sm:text-lg font-semibold">
                Mobile Broadcast Studio (Zero-Relay Dual-RTMPS)
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
              Each Match Owner streams directly from their mobile encoder to their own YouTube channel and/or own Facebook Page. LocalKhela never receives, stores, or proxies video or stream keys.
            </p>
          </div>

          {isConfigured && ownedMatches.length > 0 && (
            <div className="min-w-[220px]">
              <label htmlFor="stream-match" className="block text-[11px] text-[#94A3B8] mb-1">
                My Owned Match
              </label>
              <select
                id="stream-match"
                value={selectedMatchId}
                onChange={(e) => onSelectMatchId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
              >
                {ownedMatches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* 4-Step Stream Setup Wizard Switcher */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#0B1324] border border-white/10">
          {(
            [
              { id: 1, label: '1. Workflow & Devices' },
              { id: 2, label: '2. Camera & Quality' },
              { id: 3, label: '3. YT & FB Destinations' },
              { id: 4, label: '4. Go Live & Reconnect' },
            ] as const
          ).map((stepItem) => (
            <button
              key={stepItem.id}
              type="button"
              onClick={() => setWizardStep(stepItem.id)}
              className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold text-left sm:text-center transition-colors ${
                wizardStep === stepItem.id
                  ? 'bg-[#15803D] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {stepItem.label}
            </button>
          ))}
        </div>

        {!isConfigured && (
          <p className="text-xs text-[#CBD5E1] rounded-xl bg-[#0B1324] border border-white/10 p-3">
            Supabase is not connected — camera checks, codec detection, bitrate recommendations, and dual-RTMPS setup work locally; connect Supabase to save match stream sessions &amp; history.
          </p>
        )}

        {isConfigured && ownedMatches.length === 0 && (
          <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#CBD5E1]">
              Create a match in Match Setup first. Only Match Owners can manage stream settings.
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={onGoToMatchSetup}>
              Go to Match Setup
            </Button>
          </div>
        )}
      </Card>

      {/* STEP 1: Single-Phone, Two-Phone & Multi-Device Crew Workflow */}
      {wizardStep === 1 && (
        <div className="space-y-5">
          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-white">
              <Smartphone className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
              <h3 className="text-base font-semibold">Select Ground Device Workflow</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'two_phone',
                    title: 'Two-Phone (Recommended)',
                    desc: 'Phone 1 mounts on tripod with external encoder; Phone 2 scores live with Realtime sync.',
                  },
                  {
                    id: 'single_phone',
                    title: 'Single-Phone Compact',
                    desc: 'One phone encodes in background/PiP while scoring. Higher battery & thermal load.',
                  },
                  {
                    id: 'multi_device',
                    title: 'Multi-Device Crew (3+)',
                    desc: 'Dedicated Camera Phone + Lead Scorer + Assistant marking highlights via invite.',
                  },
                ] as const
              ).map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => setWorkflowMode(wf.id)}
                  className={`text-left rounded-xl bg-[#0B1324] border p-4 space-y-1.5 transition-colors ${
                    workflowMode === wf.id
                      ? 'border-[#22C55E] ring-1 ring-[#22C55E]'
                      : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  <p className="text-sm font-bold text-white">{wf.title}</p>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">{wf.desc}</p>
                </button>
              ))}
            </div>

            <div className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-2 text-xs text-[#CBD5E1]">
              <p className="font-semibold text-[#4ADE80]">
                Active Workflow Checklist ({workflowMode.replace('_', ' ').toUpperCase()})
              </p>
              <ul className="space-y-1.5 list-disc pl-4">
                {(workflowMode === 'single_phone'
                  ? SINGLE_PHONE_CHECKLIST
                  : workflowMode === 'multi_device'
                  ? MULTI_DEVICE_CREW_CHECKLIST
                  : MULTI_PHONE_CHECKLIST
                ).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            {scorerUrl && (
              <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="text-[#94A3B8]">Scorer Phone Sync Link (Requires Owner/Approved Invite Auth)</p>
                  <p className="font-mono text-white truncate">{scorerUrl}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    if (!navigator.clipboard) return;
                    await navigator.clipboard.writeText(scorerUrl);
                    setCopiedScorerLink(true);
                    setTimeout(() => setCopiedScorerLink(false), 2000);
                  }}
                >
                  {copiedScorerLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedScorerLink ? 'Copied' : 'Copy Scorer URL'}</span>
                </Button>
              </div>
            )}

            <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3.5 text-xs space-y-1">
              <p className="font-semibold text-white">
                External Encoder Remote Control Capability: {PLAIN_RTMPS_REMOTE_ADAPTER.providerName}
              </p>
              <p className="text-[#94A3B8]">{PLAIN_RTMPS_REMOTE_ADAPTER.reason}</p>
            </div>
          </Card>
        </div>
      )}

      {/* STEP 2: Camera Preview, Hardware Capability Detection, Quality 480p/720p/1080p & Codec */}
      {wizardStep === 2 && (
        <div className="space-y-5">
          {/* Camera Preview & Detected Hardware Controls */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-white">
                <Camera className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                <h3 className="text-base font-semibold">Camera Preview &amp; Capability Inspector</h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {cameraActive ? (
                  <Button type="button" size="sm" variant="danger" onClick={stopCameraPreview}>
                    <VideoOff className="w-4 h-4" aria-hidden="true" />
                    <span>Stop Preview</span>
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="primary" onClick={() => startCameraPreview()}>
                    <Video className="w-4 h-4" aria-hidden="true" />
                    <span>Start Camera Check</span>
                  </Button>
                )}
              </div>
            </div>

            {cameraError && (
              <p role="alert" className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3">
                {cameraError}
              </p>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-7">
                <div
                  className={`mx-auto rounded-xl overflow-hidden bg-[#0B1324] border border-white/15 flex items-center justify-center ${
                    orientation === 'portrait' ? 'aspect-[9/16] max-h-[340px]' : 'aspect-video w-full'
                  }`}
                >
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                  />
                  {!cameraActive && (
                    <div className="p-6 text-center space-y-1.5 text-xs text-[#94A3B8]">
                      <Camera className="w-8 h-8 text-[#64748B] mx-auto" aria-hidden="true" />
                      <p className="text-white font-medium">Local Framing &amp; Hardware Check</p>
                      <p>
                        Preview stays 100% local on your device — LocalKhela never uploads or relays camera video.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = orientation === 'landscape' ? 'portrait' : 'landscape';
                      setOrientation(next);
                      if (cameraActive) startCameraPreview({ nextOrientation: next });
                    }}
                    className="min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-white font-semibold hover:border-white/30"
                  >
                    Orientation: {orientation === 'landscape' ? '16:9 Landscape' : '9:16 Portrait'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === 'environment' ? 'user' : 'environment';
                      setFacingMode(next);
                      setSelectedDeviceId('');
                      if (cameraActive) startCameraPreview({ nextFacing: next });
                    }}
                    className="min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-white font-semibold inline-flex items-center justify-center gap-1.5 hover:border-white/30"
                  >
                    <FlipHorizontal2 className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />
                    <span>{facingMode === 'environment' ? 'Rear Cam' : 'Front Cam'}</span>
                  </button>
                </div>

                {cameraDevices.length > 0 && (
                  <div>
                    <label htmlFor="cam-device-select" className="block text-[11px] text-[#94A3B8] mb-1">
                      Detected Video Devices ({cameraDevices.length})
                    </label>
                    <select
                      id="cam-device-select"
                      value={selectedDeviceId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedDeviceId(val);
                        if (cameraActive && val) startCameraPreview({ nextDeviceId: val });
                      }}
                      className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                    >
                      <option value="">Auto ({facingMode})</option>
                      {cameraDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3 space-y-2">
                  <p className="font-semibold text-white">Hardware Control Capabilities</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={torchOn ? 'primary' : 'secondary'}
                      disabled={!cameraActive || !cameraCaps.canTorch}
                      onClick={handleToggleTorch}
                    >
                      <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {cameraCaps.canTorch
                          ? torchOn
                            ? 'Torch ON'
                            : 'Torch OFF'
                          : 'Torch Unsupported'}
                      </span>
                    </Button>
                    <span className="inline-flex items-center text-[11px] text-[#94A3B8]">
                      Focus: {cameraCaps.canFocus ? cameraCaps.focusModes.join(', ') : 'Auto/Browser-managed'}
                    </span>
                  </div>

                  {cameraCaps.canExposure && cameraCaps.exposureRange && (
                    <div className="pt-1">
                      <label htmlFor="cam-exposure" className="block text-[11px] text-[#94A3B8] mb-1">
                        Exposure Compensation ({exposureVal})
                      </label>
                      <input
                        id="cam-exposure"
                        type="range"
                        min={cameraCaps.exposureRange.min}
                        max={cameraCaps.exposureRange.max}
                        step={cameraCaps.exposureRange.step}
                        value={exposureVal}
                        onChange={(e) => handleExposureChange(Number(e.target.value))}
                        className="w-full accent-[#15803D]"
                      />
                    </div>
                  )}

                  {cameraCaps.activeResolutionLabel && (
                    <p className="font-mono text-[11px] text-[#4ADE80]">
                      Active Capture: {cameraCaps.activeResolutionLabel}
                      {cameraCaps.activeFps ? ` @ ${cameraCaps.activeFps} FPS` : ''}
                    </p>
                  )}
                  <p className="text-[11px] text-[#94A3B8]">{cameraCaps.browserLimitationsNote}</p>
                </div>
              </div>
            </div>
          </Card>

          {/* Resolution Profiles (480p / 720p / 1080p), FPS, Bitrate, Adaptive Upload & H.265/H.264 */}
          <Card className="space-y-4">
            <h3 className="text-base font-semibold text-white">
              Quality Profile (480p / 720p / 1080p), Bitrate/FPS &amp; Codec
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(['480p', '720p', '1080p'] as const).map((pid) => {
                const spec = STREAM_QUALITY_PROFILES[pid];
                const selected = qualityProfile === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => {
                      setQualityProfile(pid);
                      setTargetBitrateKbps(spec.recommendedVideoBitrateKbps);
                      if (!spec.supportedFps.includes(targetFps)) {
                        setTargetFps(30);
                      }
                    }}
                    className={`text-left rounded-xl bg-[#0B1324] border p-3.5 space-y-1 transition-colors ${
                      selected ? 'border-[#22C55E] ring-1 ring-[#22C55E]' : 'border-white/10 hover:border-white/25'
                    }`}
                  >
                    <p className="text-sm font-bold text-white">
                      {spec.id} · {spec.resolution}
                    </p>
                    <p className="font-mono text-xs text-[#22C55E]">
                      Single: {spec.singleOutputUploadMbps} · Dual: {spec.dualOutputUploadMbps}
                    </p>
                    <p className="text-xs text-[#94A3B8]">{spec.notes}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="stream-fps-select" className="block text-xs text-[#94A3B8] mb-1">
                  Target FPS
                </label>
                <select
                  id="stream-fps-select"
                  value={targetFps}
                  onChange={(e) => setTargetFps(Number(e.target.value) as StreamFpsOption)}
                  className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                >
                  {STREAM_QUALITY_PROFILES[qualityProfile].supportedFps.map((fps) => (
                    <option key={fps} value={fps}>
                      {fps} FPS {fps === 30 ? '(Standard)' : fps === 60 ? '(Smooth Motion)' : '(Low Bandwidth)'}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                id="stream-bitrate-input"
                label={`Video Bitrate (${STREAM_QUALITY_PROFILES[qualityProfile].minVideoBitrateKbps}–${STREAM_QUALITY_PROFILES[qualityProfile].maxVideoBitrateKbps} kbps)`}
                type="number"
                min={800}
                max={12000}
                step={250}
                value={targetBitrateKbps}
                onChange={(e) => setTargetBitrateKbps(Math.max(800, Number(e.target.value)))}
              />

              <div>
                <label htmlFor="stream-codec-pref" className="block text-xs text-[#94A3B8] mb-1">
                  Codec Preference
                </label>
                <select
                  id="stream-codec-pref"
                  value={codecPreference}
                  onChange={(e) => setCodecPreference(e.target.value as CodecPreference)}
                  className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                >
                  <option value="auto_h264">Auto H.264 / AVC (Universal)</option>
                  <option value="prefer_h265">Prefer H.265 / HEVC (When Supported)</option>
                </select>
              </div>

              <Input
                id="stream-upload-test"
                label="Measured Ground Upload (Mbps)"
                type="number"
                min={0.5}
                max={500}
                step={0.5}
                value={testedUploadMbps}
                onChange={(e) => setTestedUploadMbps(e.target.value)}
                placeholder="e.g. 8.5"
              />
            </div>

            {/* Honest Codec Selection & H.264 Fallback Banner */}
            <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3.5 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-white">
                  Effective Codec:{' '}
                  <span className="font-mono text-[#4ADE80]">
                    {codecResolution.selectedCodec.toUpperCase()}
                  </span>
                  {codecResolution.fallbackApplied ? ' (Automatic H.264 Fallback Applied)' : ''}
                </span>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  Browser Probe ({codecCaps.detectionSource}): H.265{' '}
                  {codecCaps.browserH265Supported ? 'Detected' : 'Not Exposed'}
                </span>
              </div>
              <p className="text-[#CBD5E1]">{codecResolution.reason}</p>
              <p className="text-[11px] text-[#94A3B8]">
                Active Output Target: {STREAM_QUALITY_PROFILES[qualityProfile].resolution} @ {targetFps} FPS ·{' '}
                {targetBitrateKbps} kbps · {bandwidthReq.recommendedUploadMbps} Mbps ({bandwidthReq.safetyHeadroomMbps} Mbps needed with headroom for {destinationCount === 2 ? 'Dual YT + FB' : 'Single Output'}).
              </p>
            </div>

            {/* Adaptive Bandwidth & Network Telemetry */}
            <div className="rounded-xl bg-[#0B1324] border border-[#F59E0B]/40 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#FDE68A] inline-flex items-center gap-1.5">
                  <Wifi className="w-4 h-4" aria-hidden="true" />
                  <span>Adaptive Recommendation: {adaptiveAdvice.recommendedProfile} @ {adaptiveAdvice.recommendedFps} FPS ({adaptiveAdvice.recommendedBitrateKbps} kbps)</span>
                </span>
                {parsedUploadMbps && adaptiveAdvice.recommendedProfile !== qualityProfile && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setQualityProfile(adaptiveAdvice.recommendedProfile);
                      setTargetFps(adaptiveAdvice.recommendedFps);
                      setTargetBitrateKbps(adaptiveAdvice.recommendedBitrateKbps);
                    }}
                  >
                    Apply Recommended
                  </Button>
                )}
              </div>
              <p className="text-[#CBD5E1]">{adaptiveAdvice.explanation}</p>
              <p className="text-[11px] text-[#94A3B8]">
                Network API: {networkSnapshot.online ? 'Online' : 'Offline'}
                {networkSnapshot.effectiveType ? ` · ${networkSnapshot.effectiveType.toUpperCase()}` : ''}
                {networkSnapshot.downlinkMbps !== null ? ` · Est. Downlink ${networkSnapshot.downlinkMbps} Mbps` : ''}
                {networkSnapshot.rttMs !== null ? ` · RTT ${networkSnapshot.rttMs} ms` : ''} — {networkSnapshot.note}
              </p>
            </div>
          </Card>
        </div>
      )}

      {/* STEP 3: Per-Owner Facebook Page & YouTube Destinations (Zero Stream Keys) */}
      {wizardStep === 3 && (
        <div className="space-y-5">
          <Card className="space-y-4">
            <h3 className="text-base font-semibold text-white">
              YouTube Channel &amp; Your Own Facebook Page Destinations
            </h3>

            <div className="rounded-xl bg-[#7F1D1D]/25 border border-[#EF4444]/40 p-3 flex items-start gap-2.5 text-xs text-[#FCA5A5]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Never enter RTMP/RTMPS ingest URLs or private stream keys here. Paste ONLY public viewer watch links; private stream keys stay strictly inside your external mobile encoder app.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                id="stream-youtube-url"
                label="Your YouTube Live Watch URL or Video ID"
                type="text"
                value={youtubeInput}
                onChange={(e) => setYoutubeInput(e.target.value)}
                placeholder="https://youtube.com/watch?v=..."
              />
              <Input
                id="stream-facebook-page-name"
                label="Your Facebook Page Name (Optional)"
                type="text"
                value={facebookPageName}
                onChange={(e) => setFacebookPageName(e.target.value)}
                placeholder="e.g. Cumilla Cricket Club"
              />
              <Input
                id="stream-facebook-url"
                label="Your Facebook Page Live Watch URL (Optional)"
                type="url"
                value={facebookLiveUrl}
                onChange={(e) => setFacebookLiveUrl(e.target.value)}
                placeholder="https://www.facebook.com/..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                id="stream-encoder-label"
                label="External Encoder App Label"
                type="text"
                value={encoderAppLabel}
                onChange={(e) => setEncoderAppLabel(e.target.value)}
                placeholder="e.g. PRISM Live Studio / Larix"
              />
              <Input
                id="stream-notes"
                label="Viewer / Broadcast Status Note"
                type="text"
                value={broadcastNotes}
                onChange={(e) => setBroadcastNotes(e.target.value)}
                placeholder="e.g. Toss at 6:30 PM; dual-RTMPS active."
              />
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-[#CBD5E1]">
              <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={enableYouTube}
                  onChange={(e) => setEnableYouTube(e.target.checked)}
                  className="w-4 h-4 accent-[#15803D]"
                />
                <span>YouTube Destination Active</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={enableFacebook}
                  onChange={(e) => setEnableFacebook(e.target.checked)}
                  className="w-4 h-4 accent-[#15803D]"
                />
                <span>My Facebook Page Active (Dual Output)</span>
              </label>
            </div>
          </Card>

          <Card className="space-y-4">
            <h3 className="text-base font-semibold text-white">
              Dual-RTMPS External Encoder Setup Guide
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DUAL_RTMPS_ENCODER_GUIDE.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl bg-[#0B1324] border border-white/10 p-3.5 space-y-1 text-xs"
                >
                  <p className="font-semibold text-[#4ADE80]">
                    Step {item.step}: {item.title}
                  </p>
                  <p className="text-[#CBD5E1] leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#94A3B8] rounded-xl bg-[#0B1324] border border-white/10 p-3">
              <strong className="text-white">Future Optional Meta OAuth:</strong> One-click Facebook Page selection via Meta OAuth is documented in{' '}
              <span className="font-mono text-[#CBD5E1]">docs/META_OAUTH_PLAN.md</span> and remains optional pending Meta App Review. Manual RTMPS configuration always works without Meta permissions.
            </p>
          </Card>
        </div>
      )}

      {/* STEP 4: Pre-Live Checklist, Start/Stop/Status, Reconnect Guide & Session History */}
      {wizardStep === 4 && (
        <div className="space-y-5">
          <Card className="space-y-4">
            <h3 className="text-base font-semibold text-white">Pre-Live Checklist &amp; Stream Controls</h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs text-[#CBD5E1]">
              <label className="rounded-xl bg-[#0B1324] border border-white/10 p-3 flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkPermissions}
                  onChange={(e) => setCheckPermissions(e.target.checked)}
                  className="w-4 h-4 accent-[#15803D]"
                />
                <span>Camera/Audio permissions verified</span>
              </label>
              <label className="rounded-xl bg-[#0B1324] border border-white/10 p-3 flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkUpload}
                  onChange={(e) => setCheckUpload(e.target.checked)}
                  className="w-4 h-4 accent-[#15803D]"
                />
                <span>Upload &ge; {bandwidthReq.safetyHeadroomMbps} Mbps verified</span>
              </label>
              <label className="rounded-xl bg-[#0B1324] border border-white/10 p-3 flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkKeysInEncoder}
                  onChange={(e) => setCheckKeysInEncoder(e.target.checked)}
                  className="w-4 h-4 accent-[#15803D]"
                />
                <span>RTMPS keys entered in encoder only</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="stream-status" className="block text-xs text-[#94A3B8] mb-1">
                  Stream Status
                </label>
                <select
                  id="stream-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as StreamStatus)}
                  className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                >
                  <option value="planned">Planned</option>
                  <option value="waiting">Waiting for Encoder</option>
                  <option value="live">Live Now</option>
                  <option value="ended">Ended</option>
                  <option value="unavailable">Unavailable / Offline</option>
                </select>
              </div>
              <div className="rounded-xl bg-[#0B1324] border border-white/10 px-3 py-2 flex flex-col justify-center text-xs">
                <span className="text-[#94A3B8]">Configured Output</span>
                <span className="font-mono text-white font-semibold">
                  {qualityProfile} · {targetFps} FPS · {targetBitrateKbps} kbps · {codecResolution.selectedCodec.toUpperCase()}
                </span>
              </div>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3">
                {errorMsg}
              </p>
            )}
            {saveMsg && (
              <p role="status" className="text-xs text-[#86EFAC] bg-[#14532D]/40 border border-[#22C55E]/40 rounded-xl p-3">
                {saveMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="primary"
                disabled={!isConfigured || !selectedMatchId || saving}
                onClick={() => handleSaveSession('live')}
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Updating...' : 'Mark Stream Live'}</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!isConfigured || !selectedMatchId || saving}
                onClick={() => handleSaveSession()}
              >
                <span>Save Draft / Status</span>
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={!isConfigured || !selectedMatchId || saving}
                onClick={() => handleSaveSession('ended')}
              >
                <span>End Broadcast</span>
              </Button>
              {selectedMatchId && (
                <Link
                  to={`/overlay/${selectedMatchId}`}
                  className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#0B1324] border border-white/15 text-xs font-semibold text-[#CBD5E1] hover:text-white"
                >
                  Open Overlay URL
                </Link>
              )}
            </div>
          </Card>

          {/* Network Interruption & Reconnect Guide */}
          <Card className="space-y-3">
            <div className="flex items-center gap-2 text-white">
              <RefreshCw className="w-5 h-5 text-[#FBBF24]" aria-hidden="true" />
              <h3 className="text-base font-semibold">Network Drop &amp; Reconnect Recovery</h3>
            </div>
            <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
              {STREAM_RECONNECT_STEPS.map((stepText) => (
                <li key={stepText} className="rounded-lg bg-[#0B1324] border border-white/10 p-2.5">
                  {stepText}
                </li>
              ))}
            </ul>
          </Card>

          {/* Stream Session History */}
          <Card className="space-y-3">
            <div className="flex items-center gap-2 text-white">
              <History className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
              <h3 className="text-base font-semibold">Stream Session History</h3>
            </div>
            {sessionEvents.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                No broadcast events logged for this match yet. Save or start a stream session to record history.
              </p>
            ) : (
              <ul className="divide-y divide-white/10 text-xs max-h-60 overflow-y-auto">
                {sessionEvents.map((ev) => (
                  <li key={ev.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-white">
                        {ev.event_type.toUpperCase()} · {ev.quality_profile} ({ev.codec_used.toUpperCase()} @ {ev.target_fps}fps · {ev.target_bitrate_kbps} kbps)
                      </p>
                      {ev.notes && <p className="text-[#94A3B8] truncate">{ev.notes}</p>}
                    </div>
                    <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
                      {new Date(ev.created_at).toLocaleTimeString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Step Footer Navigation */}
      <div className="flex items-center justify-between">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={wizardStep === 1}
          onClick={() => setWizardStep((s) => Math.max(1, s - 1) as StudioWizardStep)}
        >
          Previous Step
        </Button>
        <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
          <AlertTriangle className="w-3.5 h-3.5 text-[#FBBF24]" aria-hidden="true" />
          <span>Zero video relay · Zero stream keys in LocalKhela</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={wizardStep === 4}
          onClick={() => setWizardStep((s) => Math.min(4, s + 1) as StudioWizardStep)}
        >
          Next Step
        </Button>
      </div>
    </div>
  );
};
