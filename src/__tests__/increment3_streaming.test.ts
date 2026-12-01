import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  calculateRequiredUploadMbps,
  DUAL_RTMPS_ENCODER_GUIDE,
  sanitizePublicWatchUrl,
  STREAM_QUALITY_PROFILES,
  StreamSessionInputSchema,
} from '../lib/streaming';

describe('Increment 3: Per-Owner Facebook Page Streaming, Dual-RTMPS Guidance & Meta OAuth Plan', () => {
  it('blocks private RTMPS/RTMP URLs, ingest hosts, and stream key query parameters from public watch links', () => {
    expect(
      sanitizePublicWatchUrl('https://www.facebook.com/cumillacricket/videos/1234567890/')
    ).toBe('https://www.facebook.com/cumillacricket/videos/1234567890/');

    expect(() =>
      sanitizePublicWatchUrl('rtmps://live-api-s.facebook.com:443/rtmp/FB-secret-123')
    ).toThrow(/RTMP\/RTMPS/i);

    expect(() =>
      sanitizePublicWatchUrl('https://live-api-s.facebook.com/rtmp/FB-secret-123')
    ).toThrow(/RTMP\/RTMPS/i);

    expect(() =>
      sanitizePublicWatchUrl('https://a.rtmp.youtube.com/live2/abcd-efgh')
    ).toThrow(/RTMP\/RTMPS/i);

    expect(() =>
      sanitizePublicWatchUrl('https://www.facebook.com/live/producer?s_sw=12345&s_vt=fb')
    ).toThrow(/stream keys/i);

    expect(() =>
      sanitizePublicWatchUrl('https://www.youtube.com/watch?v=abc&stream_key=secret')
    ).toThrow(/stream keys/i);
  });

  it('accepts optional per-owner facebookPageName while rejecting RTMPS or stream key strings in Page Name', () => {
    const valid = StreamSessionInputSchema.safeParse({
      matchId: '11111111-1111-4111-8111-111111111111',
      youtubeInput: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      facebookLiveUrl: 'https://www.facebook.com/cumillacricket/live',
      facebookPageName: 'Cumilla Cricket Club',
      status: 'live',
      selectedQualityProfile: '720p',
      broadcastNotes: 'Simultaneous YouTube + Facebook Live',
      enableYouTubeDestination: true,
      enableFacebookDestination: true,
    });
    expect(valid.success).toBe(true);

    const leakedInName = StreamSessionInputSchema.safeParse({
      matchId: '11111111-1111-4111-8111-111111111111',
      facebookPageName: 'rtmps://live-api-s.facebook.com:443/rtmp/FB-123',
      status: 'planned',
      selectedQualityProfile: '720p',
    });
    expect(leakedInName.success).toBe(false);
  });

  it('preserves 480p, 720p, and 1080p quality profiles and provides dual-RTMPS encoder guidance without relaying video', () => {
    expect(Object.keys(STREAM_QUALITY_PROFILES)).toEqual(['480p', '720p', '1080p']);
    expect(calculateRequiredUploadMbps('480p', 2).recommendedUploadMbps).toBeGreaterThan(3);
    expect(calculateRequiredUploadMbps('720p', 2).recommendedUploadMbps).toBeGreaterThan(6);
    expect(calculateRequiredUploadMbps('1080p', 2).recommendedUploadMbps).toBeGreaterThan(10);
    expect(DUAL_RTMPS_ENCODER_GUIDE.length).toBeGreaterThanOrEqual(4);
    expect(DUAL_RTMPS_ENCODER_GUIDE.some((s) => /own Facebook Page/i.test(s.detail))).toBe(true);
  });

  it('persists facebook_page_name in streamService and keeps zero stream_key or client console logging of stream secrets', () => {
    const streamServiceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/streamService.ts'),
      'utf8'
    );
    const adminPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/AdminDashboardPage.tsx'),
      'utf8'
    );
    const studioPanelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/stream/BroadcastStudioPanel.tsx'),
      'utf8'
    );
    const livePlayerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/stream/YouTubeLivePlayer.tsx'),
      'utf8'
    );

    expect(streamServiceSrc).toContain('facebook_page_name');
    expect(streamServiceSrc).not.toContain('stream_key');
    expect(streamServiceSrc).not.toContain('ingest_url');
    expect(streamServiceSrc).not.toMatch(/console\.(log|info|debug)/);

    expect(adminPageSrc).toContain('BroadcastStudioPanel');
    expect(studioPanelSrc).toContain('stream-facebook-page-name');
    expect(studioPanelSrc).toContain('DUAL_RTMPS_ENCODER_GUIDE');
    expect(studioPanelSrc).toContain('docs/META_OAUTH_PLAN.md');

    expect(livePlayerSrc).toContain('facebookPageName');
  });

  it('documents future optional Meta OAuth architecture without assuming Meta permissions are approved', () => {
    const planPath = path.resolve(process.cwd(), 'docs/META_OAUTH_PLAN.md');
    expect(fs.existsSync(planPath)).toBe(true);
    const planMd = fs.readFileSync(planPath, 'utf8');

    expect(planMd).toContain('pages_show_list');
    expect(planMd).toContain('publish_video');
    expect(planMd).toMatch(/NOT assumed to be approved/i);
    expect(planMd).toMatch(/manual RTMPS/i);
    expect(planMd).not.toContain('central LocalKhela Facebook Page is used');
  });
});
