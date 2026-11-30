import { z } from 'zod';

export const FREE_TIER_LIMITS = {
  supabaseDbMb: 500,
  supabaseEgressGbPerMonth: 5,
  supabaseRealtimeConcurrent: 200,
  supabaseMonthlyActiveUsers: 50_000,
  cloudflareBuildsPerMonth: 500,
  cloudflareBandwidthNote: 'Unlimited static bandwidth on Cloudflare Pages Free tier',
} as const;

export const QuotaEstimateInputSchema = z.object({
  concurrentViewers: z.number().int().min(0).max(5000),
  activeLiveMatches: z.number().int().min(0).max(50),
  estimatedDbMb: z.number().min(0).max(2000),
});

export type QuotaEstimateInput = z.infer<typeof QuotaEstimateInputSchema>;

export interface QuotaRiskReport {
  status: 'healthy' | 'warning' | 'critical';
  realtimeConnectionsNeeded: number;
  realtimeUtilizationPct: number;
  dbUtilizationPct: number;
  warnings: string[];
  recommendations: string[];
}

export function evaluateQuotaRisk(rawInput: QuotaEstimateInput): QuotaRiskReport {
  const input = QuotaEstimateInputSchema.parse(rawInput);

  // Each live match viewer tab + scorer + overlay opens ~1 Realtime websocket channel
  const realtimeConnectionsNeeded =
    input.concurrentViewers + input.activeLiveMatches * 2;
  const realtimeUtilizationPct = Math.round(
    (realtimeConnectionsNeeded / FREE_TIER_LIMITS.supabaseRealtimeConcurrent) * 100
  );
  const dbUtilizationPct = Math.round(
    (input.estimatedDbMb / FREE_TIER_LIMITS.supabaseDbMb) * 100
  );

  const warnings: string[] = [];
  const recommendations: string[] = [
    'Keep ball-by-ball commentary paginated (24/page) to minimize Supabase egress.',
    'Never upload match video files or thumbnails > 200KB; host video streams strictly on YouTube/Facebook.',
  ];

  if (realtimeConnectionsNeeded >= FREE_TIER_LIMITS.supabaseRealtimeConcurrent) {
    warnings.push(
      `Estimated ${realtimeConnectionsNeeded} concurrent Realtime connections exceeds Supabase Free tier limit (${FREE_TIER_LIMITS.supabaseRealtimeConcurrent}).`
    );
    recommendations.push(
      'Ask spectators without active scoring roles to refresh periodically or watch the embedded YouTube stream directly if tournament concurrency exceeds 180 concurrent tabs.'
    );
  } else if (realtimeUtilizationPct >= 75) {
    warnings.push(
      `Realtime utilization at ${realtimeUtilizationPct}% of Supabase Free tier (${FREE_TIER_LIMITS.supabaseRealtimeConcurrent} max).`
    );
  }

  if (input.estimatedDbMb >= FREE_TIER_LIMITS.supabaseDbMb * 0.9) {
    warnings.push(
      `Database usage (${input.estimatedDbMb} MB) is approaching the ${FREE_TIER_LIMITS.supabaseDbMb} MB Supabase Free tier ceiling.`
    );
    recommendations.push('Archive completed seasonal audit logs before starting a new season.');
  } else if (dbUtilizationPct >= 70) {
    warnings.push(`Database storage is at ${dbUtilizationPct}% of the 500 MB free limit.`);
  }

  let status: QuotaRiskReport['status'] = 'healthy';
  if (
    realtimeUtilizationPct >= 100 ||
    dbUtilizationPct >= 90
  ) {
    status = 'critical';
  } else if (warnings.length > 0) {
    status = 'warning';
  }

  return {
    status,
    realtimeConnectionsNeeded,
    realtimeUtilizationPct,
    dbUtilizationPct,
    warnings,
    recommendations,
  };
}

export interface EnvChecklistResult {
  readyForProduction: boolean;
  checks: {
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }[];
}

export function verifyProductionEnvChecklist(params: {
  supabaseUrl: string;
  supabaseAnonKey: string;
  origin: string;
}): EnvChecklistResult {
  const url = params.supabaseUrl.trim();
  const key = params.supabaseAnonKey.trim();
  const origin = params.origin.trim();

  let validHttpsSupabase = false;
  try {
    if (url) {
      const parsed = new URL(url);
      validHttpsSupabase =
        parsed.protocol === 'https:' && !parsed.hostname.includes('example');
    }
  } catch {
    validHttpsSupabase = false;
  }

  const keyPresent = key.length > 20;
  const noServiceRoleLeak = !key.toLowerCase().includes('service_role');
  const httpsOrLocalOrigin =
    origin.startsWith('https://') ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1');

  const checks = [
    {
      id: 'supabase-url',
      label: 'VITE_SUPABASE_URL configured with HTTPS',
      passed: validHttpsSupabase,
      detail: validHttpsSupabase
        ? 'Valid HTTPS Supabase project endpoint detected.'
        : 'Set VITE_SUPABASE_URL in Cloudflare Pages environment variables.',
    },
    {
      id: 'supabase-anon-key',
      label: 'VITE_SUPABASE_ANON_KEY configured (Public anon key only)',
      passed: keyPresent && noServiceRoleLeak,
      detail: !keyPresent
        ? 'Set VITE_SUPABASE_ANON_KEY in Cloudflare Pages environment variables.'
        : !noServiceRoleLeak
        ? 'CRITICAL: Remove service_role key from frontend variables immediately.'
        : 'Public anon key configured safely.',
    },
    {
      id: 'https-origin',
      label: 'Secure Origin for PWA & OAuth',
      passed: httpsOrLocalOrigin,
      detail: httpsOrLocalOrigin
        ? `Origin (${origin || 'localhost'}) supports Service Workers & OAuth.`
        : 'Deploy over HTTPS (Cloudflare Pages provides automatic SSL).',
    },
  ];

  return {
    readyForProduction: checks.every((c) => c.passed),
    checks,
  };
}

export interface DeploymentStep {
  step: number;
  title: string;
  toolOnAndroid: string;
  instructions: string[];
}

export const PHONE_ONLY_DEPLOYMENT_STEPS: DeploymentStep[] = [
  {
    step: 1,
    title: 'Provision Free Supabase Project & Apply SQL Migrations',
    toolOnAndroid: 'Android Chrome -> supabase.com/dashboard',
    instructions: [
      'Create a Free-tier Supabase project from your Android browser.',
      'Open SQL Editor and paste migrations 001 through 005 in order from supabase/migrations/.',
      'Register your Owner account in LocalKhela, then run a one-time SQL update in Supabase Table Editor / SQL Editor to set role = owner and is_approved = true on your profile.',
    ],
  },
  {
    step: 2,
    title: 'Configure Google OAuth Redirect URLs',
    toolOnAndroid: 'Android Chrome -> console.cloud.google.com & Supabase Auth',
    instructions: [
      'Enable Google provider in Supabase Authentication -> Providers.',
      'Add your Cloudflare Pages domain (e.g., https://localkhela.pages.dev/**) to Supabase Authentication -> URL Configuration -> Redirect URLs.',
      'In Google Cloud OAuth Client settings, add the Supabase callback URL (https://<project-ref>.supabase.co/auth/v1/callback) as an Authorized Redirect URI.',
    ],
  },
  {
    step: 3,
    title: 'Deploy Zero-Cost PWA to Cloudflare Pages',
    toolOnAndroid: 'Android Chrome -> dash.cloudflare.com',
    instructions: [
      'Push repository to GitHub (via mobile GitHub or AI Studio export).',
      'In Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git.',
      'Set Build command to `npm run build` and Build output directory to `dist`.',
      'Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under Environment Variables (Production + Preview) and deploy.',
    ],
  },
  {
    step: 4,
    title: 'Install PWA & Test Offline Scoring on Android',
    toolOnAndroid: 'Android Chrome -> Your deployed .pages.dev URL',
    instructions: [
      'Open your deployed Cloudflare Pages URL in Android Chrome.',
      'Tap Install App (or Chrome menu -> Add to Home screen).',
      'Assign a scorer invite link to a second phone, open Scorer Console, toggle Airplane Mode briefly to queue a delivery, then reconnect to verify idempotent sync.',
    ],
  },
  {
    step: 5,
    title: 'Configure External Android Encoder & Broadcast Overlay',
    toolOnAndroid: 'Android Encoder App (e.g., Prism Live Studio / Larix)',
    instructions: [
      'Test ground upload bandwidth before toss (minimum 3.5+ Mbps for single 720p, 10+ Mbps for dual YouTube + Facebook 720p).',
      'Enter YouTube/Facebook RTMPS keys ONLY inside your Android encoder app — never in LocalKhela.',
      'Paste https://<your-site>.pages.dev/overlay/<match-uuid> as a web overlay source (or ?bg=chroma if alpha transparency is unsupported), and set your public YouTube Live & Facebook Page watch URLs in Match Hub.',
    ],
  },
];
