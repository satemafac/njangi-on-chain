import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { tryReadLaunchLimits, type LaunchLimitsReading } from '@/lib/launch-limits';
import { getAssetRegistryId } from '@/lib/v11-circle-tx';
import { getCurrentNetwork, getNetworkConfig } from '@/services/network-config';
import { useTranslation } from '@/hooks/useTranslation';
import { Button, Notice } from '@/components/njangi';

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
      <Notice
        tone="attention"
        title={t('create.inviteOnlyTitle')}
        action={
          <Button tone="ink" size="sm" onClick={copy}>
            {t('create.inviteOnlyCopy')}
          </Button>
        }
      >
        <p>{t('create.inviteOnlyBody')}</p>
        <p className="mt-2 break-all font-mono text-sm">{account}</p>
      </Notice>
    );
  }

  // A limit past a million dollars is the admin lifting it, not a limit.
  if (!reading.limits || reading.limits.maxCircleFunds > 1_000_000n * USDC_UNITS_PER_DOLLAR) return null;
  const dollars = (units: bigint) => (units / USDC_UNITS_PER_DOLLAR).toLocaleString('en-US');
  return (
    <Notice tone="info">
      {t(goal ? 'create.goalLimits' : 'create.launchLimits', {
        contribution: dollars(reading.limits.maxContribution),
        circle: dollars(reading.limits.maxCircleFunds),
      })}
    </Notice>
  );
}
