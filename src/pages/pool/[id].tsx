import React from 'react';
import type { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { useAuth } from '@/contexts/AuthContext';
import { getCurrentNetwork } from '@/services/network-config';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import GoalPoolPanel from '@/components/goals/GoalPoolPanel';
import { Seo } from '@/components/Seo';
import { Screen, StageHeader } from '@/components/njangi';
import { buildGoalShareCopy, readGoalPreview, type GoalPreview } from '@/lib/goal-preview';
import { normalizeCircleIdParam } from '@/lib/invite-preview';
import { getReadingSuiClient } from '@/lib/reading-sui-client';
import { SITE_URL } from '@/lib/structured-data';

interface GoalPoolPageProps {
  goalPreview: GoalPreview | null;
}

/** For the link card only (goal-preview.ts); the panel reads the live goal itself. */
export const getServerSideProps: GetServerSideProps<GoalPoolPageProps> = async ({ params, res }) => {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  const poolId = normalizeCircleIdParam(params?.id);
  if (!poolId) return { props: { goalPreview: null } };
  const network = getCurrentNetwork() as NetworkType;
  return { props: { goalPreview: await readGoalPreview(poolId, network, getReadingSuiClient(network)) } };
};

/**
 * Public goal-pool page. Anyone with the link can watch the pot grow and (after
 * signing in) chip in. The whole "pool money with friends" experience lives
 * here — no circle membership, no security deposit.
 */
export default function GoalPoolPage({ goalPreview }: GoalPoolPageProps) {
  const router = useRouter();
  const { id } = router.query;
  const { userAddress } = useAuth();
  const poolId = typeof id === 'string' ? id : '';
  const network = getCurrentNetwork() as NetworkType;
  const shareCopy = buildGoalShareCopy(goalPreview);

  return (
    <div className="min-h-screen bg-paper text-soot">
      {/* noindex: this overrides _app's tags, which block app pages from search. */}
      <Seo
        title={shareCopy.title}
        titleAbsolute
        description={shareCopy.description}
        canonical={`${SITE_URL}/pool/${poolId}`}
        noindex
        nofollow
      />
      {poolId ? (
        <GoalPoolPanel poolId={poolId} network={network} userAddress={userAddress ?? null} />
      ) : (
        <Screen width="narrow" stage={<StageHeader back={{ href: '/dashboard', label: 'Home' }} title="Shared goal" />}>
          <p className="text-base text-soot-2" role="status">Loading…</p>
        </Screen>
      )}
    </div>
  );
}
