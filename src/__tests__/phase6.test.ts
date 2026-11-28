import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  calculateRequiredUploadMbps,
  extractYouTubeVideoId,
  sanitizePublicWatchUrl,
  STREAM_QUALITY_PROFILES,
  StreamSessionInputSchema,
} from '../lib/streaming';

describe('Phase 6: Video Embed & Stream Management', () => {
  it('extracts valid 11-char YouTube video IDs from watch, share, live, shorts, and raw ID inputs', () => {
    expect(extractYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ?feature=share')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://evil.example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractYouTubeVideoId('not-a-valid-id')).toBeNull();
  });

  it('sanitizes public watch URLs and blocks RTMP/RTMPS ingest URLs or insecure schemes', () => {
    expect(sanitizePublicWatchUrl('https://www.facebook.com/localkhela/live')).toBe(
      'https://www.facebook.com/localkhela/live'
    );
    expect(sanitizePublicWatchUrl('')).toBeNull();

    expect(() =>
      sanitizePublicWatchUrl('rtmps://live-api-s.facebook.com:443/rtmp/FB-secret-key')
    ).toThrow(/RTMP\/RTMPS/i);
    expect(() =>
      sanitizePublicWatchUrl('rtmp://a.rtmp.youtube.com/live2/secret-key')
    ).toThrow(/RTMP\/RTMPS/i);
    expect(() => sanitizePublicWatchUrl('javascript:alert(1)')).toThrow(/https:\/\//i);
    expect(() => sanitizePublicWatchUrl('http://facebook.com/live')).toThrow(/https:\/\//i);
  });

  it('calculates bandwidth requirements accurately for 480p, 720p, and 1080p single and dual outputs', () => {
    expect(Object.keys(STREAM_QUALITY_PROFILES)).toEqual(['480p', '720p', '1080p']);

    const single480 = calculateRequiredUploadMbps('480p', 1);
    const dual720 = calculateRequiredUploadMbps('720p', 2);
    const dual1080 = calculateRequiredUploadMbps('1080p', 2);

    expect(single480.recommendedUploadMbps).toBeCloseTo(2.1, 1);
    expect(dual720.totalBitrateKbps).toBe((3500 + 128) * 2);
    expect(dual720.safetyHeadroomMbps).toBeGreaterThan(dual720.recommendedUploadMbps);
    expect(dual1080.safetyHeadroomMbps).toBeGreaterThan(dual720.safetyHeadroomMbps);
  });

  it('validates StreamSessionInputSchema and verifies schema stores zero private stream keys', () => {
    const valid = StreamSessionInputSchema.safeParse({
      matchId: '44444444-4444-4444-8444-444444444401',
      youtubeInput: 'https://www.youtube.com/live/dQw4w9WgXcQ',
      facebookLiveUrl: 'https://www.facebook.com/page/videos/123',
      status: 'live',
      selectedQualityProfile: '720p',
      broadcastNotes: 'Stream live from main pavilion.',
      enableYouTubeDestination: true,
      enableFacebookDestination: true,
    });
    expect(valid.success).toBe(true);

    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
      'utf8'
    );
    expect(schemaSql).toContain('CREATE TABLE IF NOT EXISTS public.stream_sessions');
    expect(schemaSql).not.toContain('stream_key');
    expect(schemaSql).not.toContain('ingest_url');
  });
});
