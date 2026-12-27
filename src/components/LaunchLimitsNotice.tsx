import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { tryReadLaunchLimits, type LaunchLimitsReading } from '@/lib/launch-limits';
import { getAssetRegistryId } from '@/lib/v11-circle-tx';
import { getCurrentNetwork, getNetworkConfig } from '@/services/network-config';
import { useTranslation } from '@/hooks/useTranslation';

const USDC_UNITS_PER_DOLLAR = 1_000_000n;

/**
 * Shown on the create form during an invite-only launch: how to get invited
 * when this account is not on the list, and the amount limits when it is.
 * Renders nothing when launch limits are off, unread or effectively lifted.
 */
export default function LaunchLimitsNotice({ account, goal = false }: {
  account: string | null | undefined;
  /** The form is opening a shared goal, not a circle. */
  goal?: boolean;
}) {
  const { t } = useTranslation();
  const [reading, setReading] = useState<LaunchLimitsReading | null>(null);

  useEffect(() => {
    setReading(null);
    const network = getCurrentNetwork();
    const registryId = getAssetRegistryId(network);
    if (!account || !registryId) return;
    let cancelled = false;
    void tryReadLaunchLimits({
      registryId, account, network, coinType: getNetworkConfig(network).coinTypes.USDC,
    }).then((result) => {
      if (!cancelled) setReading(result);
    });
    return () => {
      cancelled = true;
    };
  }, [account]);

  if (!reading || !account) return null;

  if (!reading.mayCommit) {
    const copy = () => {
      void copyToClipboard(account).then((outcome) => {
        if (outcome === 'failed') toast.error(manualCopyMessage('account address', account), { duration: 12000 });
        else toast.success(t('create.inviteOnlyCopied'));
      });
    };
    return (
      <div className="rounded-[22px] border border-amber-200 bg-amber-50/90 p-4">
        <p className="text-sm font-medium text-amber-900">{t('create.inviteOnlyTitle')}</p>
        <p className="mt-1 text-sm text-amber-800">{t('create.inviteOnlyBody')}</p>
        <p className="mt-2 break-all font-mono text-xs text-amber-900">{account}</p>
        <button
          type="button"
          onClick={copy}
          className="mt-3 inline-flex items-center rounded-full border border-amber-400 bg-amber-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-600"
        >
          {t('create.inviteOnlyCopy')}
        </button>
      </div>
    );
  }

  // A limit past a million dollars is the admin lifting it, not a limit.
  if (!reading.limits || reading.limits.maxCircleFunds > 1_000_000n * USDC_UNITS_PER_DOLLAR) return null;
  const dollars = (units: bigint) => (units / USDC_UNITS_PER_DOLLAR).toLocaleString('en-US');
  return (
    <p className="rounded-[22px] border border-[#e5e7eb] bg-white/80 p-4 text-sm leading-6 text-[#5f6674]">
      {t(goal ? 'create.goalLimits' : 'create.launchLimits', {
        contribution: dollars(reading.limits.maxContribution),
        circle: dollars(reading.limits.maxCircleFunds),
      })}
    </p>
  );
}
