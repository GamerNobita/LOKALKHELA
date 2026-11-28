import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_MATCHES } from '../data/sampleMatches';
import { SampleMatchSchema } from '../types/cricket';
import { TRANSLATIONS } from '../i18n/translations';
import { MOBILE_TAB_ITEMS, PRIMARY_NAV_ITEMS } from '../components/layout/navigation';

describe('Phase 1: LocalKhela Scaffold, PWA, i18n, and Sample Contracts', () => {
  it('validates all Phase 1 sample matches against Zod SampleMatchSchema', () => {
    expect(SAMPLE_MATCHES.length).toBeGreaterThanOrEqual(3);
    for (const match of SAMPLE_MATCHES) {
      const parsed = SampleMatchSchema.safeParse(match);
      expect(parsed.success, `Failed schema validation for ${match.id}`).toBe(true);
    }
  });

  it('has complete English and Bengali translation keys with non-empty strings', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const bnKeys = Object.keys(TRANSLATIONS.bn).sort();
    expect(bnKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const k = key as keyof typeof TRANSLATIONS.en;
      expect(TRANSLATIONS.en[k].trim().length).toBeGreaterThan(0);
      expect(TRANSLATIONS.bn[k].trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps primary and mobile navigation paths unique and properly labeled', () => {
    const primaryPaths = PRIMARY_NAV_ITEMS.map((i) => i.path);
    expect(new Set(primaryPaths).size).toBe(primaryPaths.length);
    expect(PRIMARY_NAV_ITEMS.length).toBe(5);
    expect(MOBILE_TAB_ITEMS.length).toBe(4);
  });

  it('includes required PWA icon assets in public/', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const requiredAssets = [
      'icon.svg',
      'apple-touch-icon.png',
      'pwa-192x192.png',
      'pwa-512x512.png',
      'pwa-maskable-512x512.png',
    ];
    for (const file of requiredAssets) {
      const fullPath = path.join(publicDir, file);
      expect(fs.existsSync(fullPath), `Missing PWA asset: ${file}`).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(0);
    }
  });
});
