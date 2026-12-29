// BillingUpsellModal.tsx — Reusable upgrade prompt for entitlement 402s.
//
// API routes guarded by src/lib/entitlement-gate.ts reject un-entitled
// calls with HTTP 402 and the stable body produced by
// entitlementErrorBody():
//
//   { success: false, error: 'UPGRADE_REQUIRED', code: 'UPGRADE_REQUIRED',
//     feature, requiredPlan: 'premium', message, upgradeUrl: '/pricing' }
//
// Call sites detect that shape with `extractUpgradeRequired(response)`
// (or `parseUpgradeRequired(body)` for an already-parsed payload) and
// render <BillingUpsellModal> with the result instead of a generic error.
//
// IMPORTANT: only `import type` from entitlement-gate here. The gate
// transitively imports the Stripe SDK and the pg pool, which must never
// land in the client bundle; type-only imports are erased at compile time.
//
// i18n: per-feature copy is resolved at render time from the shared
// dictionary in src/lib/i18n.ts (billing.* keys, EN/FR). The server-sent
// 402 `message`, when present, still takes precedence over the localized
// body so back-end context isn't lost.

import React from 'react';
import Link from 'next/link';
import { Button, Notice, Sheet, buttonClass } from '@/components/njangi';
import type { EntitlementFeature } from '@/lib/entitlement-gate';
import { useTranslation } from '@/hooks/useTranslation';

// ---------------------------------------------------------------------------
// 402 response detection
// ---------------------------------------------------------------------------

/** Parsed form of the entitlement-gate 402 body (UI upsell contract). */
export interface UpgradeRequiredDetails {
  code: 'UPGRADE_REQUIRED';
  /** Null when the body omitted/garbled the feature — use generic copy. */
  feature: EntitlementFeature | null;
  requiredPlan: 'premium';
  /** Server-provided sentence; safe to show verbatim. */
  message: string;
  upgradeUrl: string;
}

const KNOWN_FEATURES: readonly EntitlementFeature[] = [
  'maxMembers',
  'maxCircles',
  'whatsappSuite',
  'smartGoals',
  'analytics',
];

function isEntitlementFeature(value: unknown): value is EntitlementFeature {
  return (
    typeof value === 'string' && (KNOWN_FEATURES as readonly string[]).includes(value)
  );
}

/**
 * Detects the entitlement-gate error shape in an already-parsed JSON body.
 * Returns null for anything that is not an UPGRADE_REQUIRED rejection.
 */
export function parseUpgradeRequired(body: unknown): UpgradeRequiredDetails | null {
  if (!body || typeof body !== 'object') return null;
  const candidate = body as Record<string, unknown>;
  if (candidate.code !== 'UPGRADE_REQUIRED' && candidate.error !== 'UPGRADE_REQUIRED') {
    return null;
  }
  return {
    code: 'UPGRADE_REQUIRED',
    feature: isEntitlementFeature(candidate.feature) ? candidate.feature : null,
    requiredPlan: 'premium',
    message: typeof candidate.message === 'string' ? candidate.message : '',
    upgradeUrl: typeof candidate.upgradeUrl === 'string' ? candidate.upgradeUrl : '/pricing',
  };
}

/**
 * Detects the 402 UPGRADE_REQUIRED shape on a fetch Response without
 * consuming its body (clones before reading). Usage:
 *
 *   const upgrade = await extractUpgradeRequired(response);
 *   if (upgrade) { setUpsell(upgrade); return; }
 */
export async function extractUpgradeRequired(
  response: Response,
): Promise<UpgradeRequiredDetails | null> {
  if (response.status !== 402) return null;
  try {
    const body = await response.clone().json();
    return parseUpgradeRequired(body);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Per-feature copy
// ---------------------------------------------------------------------------

// Each feature maps to a pair of i18n keys (billing.<feature>.title/body)
// resolved at render time so the upsell follows the active EN/FR locale.
const FEATURE_COPY_KEYS: Record<
  EntitlementFeature,
  { titleKey: string; bodyKey: string }
> = {
  whatsappSuite: {
    titleKey: 'billing.whatsappSuite.title',
    bodyKey: 'billing.whatsappSuite.body',
  },
  maxMembers: {
    titleKey: 'billing.maxMembers.title',
    bodyKey: 'billing.maxMembers.body',
  },
  maxCircles: {
    titleKey: 'billing.maxCircles.title',
    bodyKey: 'billing.maxCircles.body',
  },
  smartGoals: {
    titleKey: 'billing.smartGoals.title',
    bodyKey: 'billing.smartGoals.body',
  },
  analytics: {
    titleKey: 'billing.analytics.title',
    bodyKey: 'billing.analytics.body',
  },
};

const GENERIC_COPY_KEYS = {
  titleKey: 'billing.generic.title',
  bodyKey: 'billing.generic.body',
};

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export interface BillingUpsellModalProps {
  open: boolean;
  onClose: () => void;
  /** Which gate rejected — drives the headline copy. */
  feature?: EntitlementFeature | null;
  /** Replaces the feature's headline. */
  title?: string;
  /** Optional server message (from the 402 body) shown under the headline. */
  message?: string;
}

export function BillingUpsellModal({
  open,
  onClose,
  feature,
  title,
  message,
}: BillingUpsellModalProps) {
  const { t } = useTranslation();
  const copyKeys = feature ? FEATURE_COPY_KEYS[feature] : GENERIC_COPY_KEYS;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title || t(copyKeys.titleKey)}
      description={message || t(copyKeys.bodyKey)}
      footer={
        <>
          <Link href="/pricing" onClick={onClose} className={buttonClass({ tone: 'ink' })}>
            {t('billing.seePlans')}
          </Link>
          <Button tone="quiet" onClick={onClose}>
            {t('billing.notNow')}
          </Button>
        </>
      }
    >
      <Notice tone="done">{t('billing.alwaysFreeNote')}</Notice>
    </Sheet>
  );
}

export default BillingUpsellModal;
