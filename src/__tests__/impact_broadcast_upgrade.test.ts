import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  canEditMatchRules,
  IMPACT_SUB_LIMIT_OPTIONS,
  parseMatchRulesConfig,
  validateImpactSubstitution,
  validateImpactSubstitutionReversal,
  validateMatchSquadNominations,
  validateTeamSquadSelection,
} from '../lib/impactPlayer';
import {
  getNetworkConnectionSnapshot,
  inspectMediaTrackCapabilities,
  PLAIN_RTMPS_REMOTE_ADAPTER,
  recommendStreamSettings,
  resolveRecommendedCodec,
} from '../lib/broadcastCamera';
import {
  BroadcastMetadataSchema,
  calculateRequiredUploadMbps,
  MULTI_DEVICE_CREW_CHECKLIST,
  STREAM_QUALITY_PROFILES,
  StreamSessionInputSchema,
} from '../lib/streaming';
import {
  buildOverlayUrl,
  DEFAULT_OVERLAY_CONFIG,
  mapSampleToOverlayData,
  parseOverlayConfig,
} from '../lib/overlay';
import {
  CreateHighlightInputSchema,
  deriveHighlightFromDelivery,
  NO_EXTERNAL_REPLAY_CAPABILITY,
  NULL_HIGHLIGHT_CLIP_PROVIDER,
  sortHighlightsChronological,
} from '../lib/highlights';
import { SAMPLE_MATCHES } from '../data/sampleMatches';
import type { MatchHighlightRow, MatchSquadMemberRow, MatchSubstitutionRow } from '../types/database';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Section A: Configurable Impact Player Limits (1–5), Rule Locking & Non-Destructive Reversal', () => {
  it('supports selectable Impact Player limits 1, 2, 3, 4, and 5 and clamps parsed values safely', () => {
    expect([...IMPACT_SUB_LIMIT_OPTIONS]).toEqual([1, 2, 3, 4, 5]);
    for (const limit of IMPACT_SUB_LIMIT_OPTIONS) {
      expect(parseMatchRulesConfig({ maxImpactSubsPerTeam: limit }).maxImpactSubsPerTeam).toBe(limit);
    }
    expect(parseMatchRulesConfig({ maxImpactSubsPerTeam: 0 }).maxImpactSubsPerTeam).toBe(1);
    expect(parseMatchRulesConfig({ maxImpactSubsPerTeam: 99 }).maxImpactSubsPerTeam).toBe(5);
  });

  it('caps both candidate nominations and team substitutions by the configured match limit', () => {
    const teamA = {
      playingXiIds: ['p1', 'p2'],
      substituteIds: [],
      impactCandidateIds: ['c1', 'c2', 'c3'],
    };

    const rejectedAtLimit2 = validateTeamSquadSelection({
      teamName: 'Comilla XI',
      playersPerSide: 11,
      impactPlayerEnabled: true,
      maxImpactCandidates: 2,
      draft: teamA,
    });
    expect(rejectedAtLimit2.valid).toBe(false);
    expect(rejectedAtLimit2.errors[0]).toMatch(/Maximum 2 Impact Player/i);

    const allowedAtLimit3 = validateMatchSquadNominations({
      playersPerSide: 11,
      impactPlayerEnabled: true,
      maxImpactCandidates: 3,
      teamAName: 'Comilla XI',
      teamBName: 'Sylhet XI',
      teamA,
      teamB: {
        playingXiIds: ['b1', 'b2'],
        substituteIds: [],
        impactCandidateIds: ['bc1', 'bc2'],
      },
    });
    expect(allowedAtLimit3.valid).toBe(true);
  });

  it('allows up to N substitutions per team for configured limit N, ignores voided subs, and rejects (N+1)th', () => {
    const squadMembers: MatchSquadMemberRow[] = [
      { id: '1', match_id: 'm1', team_id: 'tA', player_id: 'xi1', squad_role: 'playing_xi', batting_order: 1, is_captain: false, is_wicket_keeper: false, created_at: '' },
      { id: '2', match_id: 'm1', team_id: 'tA', player_id: 'xi2', squad_role: 'playing_xi', batting_order: 2, is_captain: false, is_wicket_keeper: false, created_at: '' },
      { id: '3', match_id: 'm1', team_id: 'tA', player_id: 'xi3', squad_role: 'playing_xi', batting_order: 3, is_captain: false, is_wicket_keeper: false, created_at: '' },
      { id: '4', match_id: 'm1', team_id: 'tA', player_id: 'imp1', squad_role: 'impact_candidate', batting_order: null, is_captain: false, is_wicket_keeper: false, created_at: '' },
      { id: '5', match_id: 'm1', team_id: 'tA', player_id: 'imp2', squad_role: 'impact_candidate', batting_order: null, is_captain: false, is_wicket_keeper: false, created_at: '' },
      { id: '6', match_id: 'm1', team_id: 'tA', player_id: 'imp3', squad_role: 'impact_candidate', batting_order: null, is_captain: false, is_wicket_keeper: false, created_at: '' },
    ];

    const subs: MatchSubstitutionRow[] = [
      {
        id: 's1',
        match_id: 'm1',
        innings_id: 'i1',
        team_id: 'tA',
        player_out_id: 'xi1',
        player_in_id: 'imp1',
        substitution_type: 'impact_player',
        over_index: 4,
        legal_ball_count: 2,
        reason: 'Tactical',
        actor_id: 'u1',
        created_at: '',
        is_voided: false,
      },
      {
        // Voided accidental substitution must NOT consume the team's quota
        id: 's-void',
        match_id: 'm1',
        innings_id: 'i1',
        team_id: 'tA',
        player_out_id: 'xi2',
        player_in_id: 'imp2',
        substitution_type: 'impact_player',
        over_index: 4,
        legal_ball_count: 2,
        reason: 'Mistake',
        actor_id: 'u1',
        created_at: '',
        is_voided: true,
        void_reason: 'Reversed before next ball',
      },
    ];

    const rulesLimit2 = parseMatchRulesConfig({ impactPlayerEnabled: true, maxImpactSubsPerTeam: 2 });

    const secondValid = validateImpactSubstitution({
      matchStatus: 'live',
      rulesConfig: rulesLimit2,
      squadMembers,
      existingSubstitutions: subs,
      teamId: 'tA',
      playerOutId: 'xi2',
      playerInId: 'imp2',
      isAuthorizedScorer: true,
      activeCreasePlayerIds: ['xi3'],
    });
    expect(secondValid.valid).toBe(true);
    expect(secondValid.usedForTeam).toBe(1);
    expect(secondValid.maxForTeam).toBe(2);

    const rulesLimit1 = parseMatchRulesConfig({ impactPlayerEnabled: true, maxImpactSubsPerTeam: 1 });
    const rejectedAtLimit1 = validateImpactSubstitution({
      matchStatus: 'live',
      rulesConfig: rulesLimit1,
      squadMembers,
      existingSubstitutions: subs,
      teamId: 'tA',
      playerOutId: 'xi2',
      playerInId: 'imp2',
      isAuthorizedScorer: true,
    });
    expect(rejectedAtLimit1.valid).toBe(false);
    expect(rejectedAtLimit1.errors[0]).toMatch(/limit reached/i);
  });

  it('locks match rules once match leaves scheduled or an innings starts, and validates non-destructive sub reversal', () => {
    expect(canEditMatchRules({ status: 'scheduled' }, 0)).toBe(true);
    expect(canEditMatchRules({ status: 'scheduled' }, 1)).toBe(false);
    expect(canEditMatchRules({ status: 'live' }, 0)).toBe(false);

    const activeSub: MatchSubstitutionRow = {
      id: 'sub-1',
      match_id: 'm1',
      innings_id: 'i1',
      team_id: 'tA',
      player_out_id: 'xi1',
      player_in_id: 'imp1',
      substitution_type: 'impact_player',
      over_index: 5,
      legal_ball_count: 1,
      reason: 'Bowling change',
      actor_id: 'u1',
      created_at: '',
      is_voided: false,
    };

    expect(
      validateImpactSubstitutionReversal({
        matchStatus: 'live',
        substitution: activeSub,
        isAuthorizedScorer: true,
        incomingPlayerHasRecordedBallAfterSub: false,
      }).valid
    ).toBe(true);

    const blockedAfterBall = validateImpactSubstitutionReversal({
      matchStatus: 'live',
      substitution: activeSub,
      isAuthorizedScorer: true,
      incomingPlayerHasRecordedBallAfterSub: true,
    });
    expect(blockedAfterBall.valid).toBe(false);
    expect(blockedAfterBall.errors[0]).toMatch(/already batted or bowled/i);
  });
});

describe('Sections B, C & F: Camera Capabilities, H.265/H.264 Codec Fallback, Adaptive Bitrate & Zero-Secret Studio', () => {
  it('never guarantees H.265 for Facebook or simultaneous YouTube+Facebook and falls back cleanly to H.264', () => {
    const dualWithPref = resolveRecommendedCodec({
      preference: 'prefer_h265',
      enableYouTube: true,
      enableFacebook: true,
      externalEncoderSupportsH265: true,
    });
    expect(dualWithPref.selectedCodec).toBe('h264');
    expect(dualWithPref.fallbackApplied).toBe(true);

    const fbOnlyWithPref = resolveRecommendedCodec({
      preference: 'prefer_h265',
      enableYouTube: false,
      enableFacebook: true,
      externalEncoderSupportsH265: true,
    });
    expect(fbOnlyWithPref.selectedCodec).toBe('h264');
    expect(fbOnlyWithPref.fallbackApplied).toBe(true);

    const ytOnlyReady = resolveRecommendedCodec({
      preference: 'prefer_h265',
      enableYouTube: true,
      enableFacebook: false,
      externalEncoderSupportsH265: true,
    });
    expect(ytOnlyReady.selectedCodec).toBe('h265');
    expect(ytOnlyReady.fallbackApplied).toBe(false);

    const ytOnlyUnsupported = resolveRecommendedCodec({
      preference: 'prefer_h265',
      enableYouTube: true,
      enableFacebook: false,
      capabilities: {
        browserH264Supported: true,
        browserH265Supported: false,
        facebookRtmpSupportsH265: false,
        simultaneousDualCodec: 'h264',
        detectionSource: 'test',
      },
      externalEncoderSupportsH265: false,
    });
    expect(ytOnlyUnsupported.selectedCodec).toBe('h264');
    expect(ytOnlyUnsupported.fallbackApplied).toBe(true);
  });

  it('scales bitrate and safety upload requirements accurately for 480p/720p/1080p and 24/30/60 FPS', () => {
    expect(STREAM_QUALITY_PROFILES['480p'].width).toBe(854);
    expect(STREAM_QUALITY_PROFILES['720p'].width).toBe(1280);
    expect(STREAM_QUALITY_PROFILES['1080p'].width).toBe(1920);

    const r30 = calculateRequiredUploadMbps('720p', 1, 30);
    const r60 = calculateRequiredUploadMbps('720p', 1, 60);
    expect(r60.totalBitrateKbps).toBeGreaterThan(r30.totalBitrateKbps);

    const highBw = recommendStreamSettings({ estimatedUploadMbps: 22, destinationCount: 2, preferredFps: 30 });
    expect(highBw.recommendedProfile).toBe('1080p');
    expect(highBw.headroomStatus).toBe('good');

    const lowBw = recommendStreamSettings({ estimatedUploadMbps: 2.5, destinationCount: 2, preferredFps: 30 });
    expect(lowBw.recommendedProfile).toBe('480p');
    expect(lowBw.recommendedFps).toBe(24);
    expect(lowBw.headroomStatus).toBe('insufficient');
  });

  it('detects actual MediaStreamTrack capabilities honestly without claiming unsupported hardware controls', () => {
    const noTrack = inspectMediaTrackCapabilities(null, []);
    expect(noTrack.permissionGranted).toBe(false);
    expect(noTrack.canTorch).toBe(false);
    expect(noTrack.canFocus).toBe(false);
    expect(noTrack.canExposure).toBe(false);

    const mockTrack = {
      getCapabilities: () => ({
        torch: true,
        focusMode: ['continuous', 'manual'],
        exposureCompensation: { min: -2, max: 2, step: 0.5 },
      }),
      getSettings: () => ({ width: 1280, height: 720, frameRate: 30 }),
    } as unknown as MediaStreamTrack;

    const detected = inspectMediaTrackCapabilities(mockTrack, [
      { deviceId: 'cam-1', label: 'Back Camera', facingGuess: 'environment' },
      { deviceId: 'cam-2', label: 'Front Camera', facingGuess: 'user' },
    ]);
    expect(detected.permissionGranted).toBe(true);
    expect(detected.canTorch).toBe(true);
    expect(detected.canFocus).toBe(true);
    expect(detected.canExposure).toBe(true);
    expect(detected.canSwitchCamera).toBe(true);
    expect(detected.activeResolutionLabel).toBe('1280×720');
    expect(detected.activeFps).toBe(30);

    expect(getNetworkConnectionSnapshot().online).toBeTypeOf('boolean');
    expect(PLAIN_RTMPS_REMOTE_ADAPTER.supportsRemoteControl).toBe(false);
    expect(MULTI_DEVICE_CREW_CHECKLIST.length).toBeGreaterThanOrEqual(3);
  });

  it('blocks stream keys and RTMP URLs inside broadcastMetadata and session inputs', () => {
    expect(() =>
      BroadcastMetadataSchema.parse({
        targetFps: 30,
        targetBitrateKbps: 3500,
        codecPreference: 'auto_h264',
        resolvedCodec: 'h264',
        workflowMode: 'two_phone',
        orientation: 'landscape',
        encoderAppLabel: 'rtmps://a.rtmp.youtube.com/live2/secret',
      })
    ).toThrow(/RTMP URLs or stream keys/i);

    const valid = StreamSessionInputSchema.safeParse({
      matchId: '11111111-1111-4111-8111-111111111111',
      status: 'live',
      selectedQualityProfile: '720p',
      targetFps: 60,
      codecPreference: 'auto_h264',
      workflowMode: 'multi_device',
    });
    expect(valid.success).toBe(true);
  });
});

describe('Section D: Professional Score Overlay Config, Branding Sanitization & Screen Modes', () => {
  it('supports 5 themes, fullscreen layout, intro/closing screen modes, ticker & sanitized sponsor branding while keeping URL backward compatibility', () => {
    const legacyCfg = parseOverlayConfig(undefined, new URLSearchParams('layout=compact&bg=chroma'));
    expect(buildOverlayUrl('https://localkhela.pages.dev', 'm-1', legacyCfg)).toBe(
      'https://localkhela.pages.dev/overlay/m-1?layout=compact&fontScale=md&theme=dark&bg=chroma'
    );

    const richCfg = parseOverlayConfig(
      {
        ...DEFAULT_OVERLAY_CONFIG,
        layout: 'fullscreen',
        theme: 'gold',
        screenMode: 'closing',
        sponsorName: 'Padma Sports',
        sponsorLogoUrl: 'https://cdn.example.com/padma.png',
        promoBannerText: 'Finals Live',
      },
      new URLSearchParams('sponsorLogoUrl=javascript:alert(1)&tickerText=rtmps://live-api-s.facebook.com/secret')
    );
    expect(richCfg.layout).toBe('fullscreen');
    expect(richCfg.theme).toBe('gold');
    expect(richCfg.screenMode).toBe('closing');
    // Malicious or secret query overrides are sanitized away (omitted/null/empty)
    expect(richCfg.sponsorLogoUrl ?? null).toBeNull();
    expect(richCfg.tickerText ?? '').toBe('');
    expect(richCfg.sponsorName).toBe('Padma Sports');
    expect(richCfg.promoBannerText).toBe('Finals Live');

    const sampleOverlay = mapSampleToOverlayData(SAMPLE_MATCHES[0]);
    expect(sampleOverlay.teamAName).toBe(SAMPLE_MATCHES[0].teamA.name);
    expect(sampleOverlay.teamBName).toBe(SAMPLE_MATCHES[0].teamB.name);
  });
});

describe('Section E: Highlights Timeline & Capability-Aware Replay Contracts', () => {
  it('validates highlight inputs, rejects secrets, sorts chronologically, and exposes honest replay capability limits', () => {
    const valid = CreateHighlightInputSchema.parse({
      matchId: '11111111-1111-4111-8111-111111111111',
      overIndex: 4,
      legalBallCount: 3,
      category: 'six',
      title: 'Tanvir launches a huge six over midwicket',
    });
    expect(valid.category).toBe('six');

    expect(() =>
      CreateHighlightInputSchema.parse({
        matchId: '11111111-1111-4111-8111-111111111111',
        category: 'custom',
        title: 'rtmps://a.rtmp.youtube.com/live2/abc',
      })
    ).toThrow(/never be entered/i);

    const derived = deriveHighlightFromDelivery({
      category: 'wicket',
      delivery: null,
      resolvePlayerName: () => 'Player',
    });
    expect(derived.title).toBe('Crucial Wicket');

    const rows: MatchHighlightRow[] = [
      {
        id: 'h2',
        match_id: 'm1',
        innings_id: null,
        delivery_id: null,
        over_index: 5,
        legal_ball_count: 1,
        category: 'wicket',
        title: 'Late Wicket',
        notes: null,
        event_timestamp: '2026-06-01T10:15:00Z',
        created_by: 'u1',
        created_at: '2026-06-01T10:15:00Z',
        is_voided: false,
      },
      {
        id: 'h1',
        match_id: 'm1',
        innings_id: null,
        delivery_id: null,
        over_index: 2,
        legal_ball_count: 4,
        category: 'four',
        title: 'Early Boundary',
        notes: null,
        event_timestamp: '2026-06-01T10:05:00Z',
        created_by: 'u1',
        created_at: '2026-06-01T10:05:00Z',
        is_voided: false,
      },
      {
        id: 'h3',
        match_id: 'm1',
        innings_id: null,
        delivery_id: null,
        over_index: 1,
        legal_ball_count: 1,
        category: 'custom',
        title: 'Voided Moment',
        notes: null,
        event_timestamp: '2026-06-01T10:01:00Z',
        created_by: 'u1',
        created_at: '2026-06-01T10:01:00Z',
        is_voided: true,
      },
    ];
    const sorted = sortHighlightsChronological(rows);
    expect(sorted.map((h) => h.id)).toEqual(['h1', 'h2']);
    expect(NO_EXTERNAL_REPLAY_CAPABILITY.supportsInstantReplay).toBe(false);
    expect(NULL_HIGHLIGHT_CLIP_PROVIDER.isAvailable()).toBe(false);
  });
});

describe('Section G: Migration 008 Schema, Rules Lock, Substitution Reversal RPC & Security Verification', () => {
  it('defines rules-lock triggers, 1-5 Impact enforcement, non-destructive reversal RPC, stream history, highlights RLS, and zero stream keys', () => {
    const sql008 = readProjectFile('supabase/migrations/008_configurable_impact_broadcast_highlights.sql');

    expect(sql008).toContain('enforce_match_rules_lock');
    expect(sql008).toContain('enforce_match_squad_rules');
    expect(sql008).toContain('perform_impact_substitution');
    expect(sql008).toContain('correct_or_void_impact_substitution');
    expect(sql008).toContain('is_voided');
    expect(sql008).toContain('stream_session_events');
    expect(sql008).toContain('match_highlights');
    expect(sql008).toContain('SET search_path = public, auth');
    expect(sql008).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE public.stream_session_events');
    expect(sql008).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE public.match_highlights');
    expect(sql008).toContain('stream_sessions_no_secret_metadata');
    expect(sql008).not.toMatch(/ADD\s+COLUMN[^;]*stream_key/i);
  });
});
