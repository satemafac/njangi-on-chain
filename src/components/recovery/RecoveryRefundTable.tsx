import React from 'react';
import type { RecoveryMemberRefundSummary } from '@/lib/recovery-execution';
import { ShortAddress } from '@/components/recovery/ShortAddress';

interface RecoveryRefundTableProps {
  refunds: RecoveryMemberRefundSummary[];
  formatDate: (timestamp: number) => string;
  formatSuiAmount: (rawAmount: bigint) => string;
  formatStablecoinAmount: (rawAmount: bigint) => string;
  title?: string;
  emptyMessage?: string;
  maxItems?: number;
  className?: string;
  /**
   * Which amounts get a column. A circle pays in one coin, so the page hides
   * the other coin's column when nothing was sent back in it. Both show by
   * default.
   */
  showSui?: boolean;
  showStablecoin?: boolean;
  /** The stablecoin column's heading: the coin's own symbol when known. */
  stablecoinLabel?: string;
}

export function RecoveryRefundTable({
  refunds,
  formatDate,
  formatSuiAmount,
  formatStablecoinAmount,
  title = 'Sent back to members',
  emptyMessage = 'Nothing sent back to a member is recorded yet.',
  maxItems,
  className = '',
  showSui = true,
  showStablecoin = true,
  stablecoinLabel = 'Stablecoin',
}: RecoveryRefundTableProps) {
  const rows = typeof maxItems === 'number' ? refunds.slice(0, maxItems) : refunds;

  return (
    <div className={`rounded-2xl bg-white ${className}`.trim()}>
      <div className="border-b border-paper-line px-4 py-3 sm:px-5">
        <p className="text-[15px] font-semibold text-soot">{title}</p>
      </div>

      {rows.length === 0 ? (
        <div className="px-4 py-4 text-[15px] leading-relaxed text-soot-2 sm:px-5">{emptyMessage}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-start text-[15px]" aria-label={title}>
            <thead className="bg-stone-50 text-sm text-soot-2">
              <tr>
                <th className="px-4 py-3 text-start font-medium sm:px-5">Member</th>
                <th className="whitespace-nowrap px-4 py-3 text-start font-medium sm:px-5">Sent back on</th>
                {showSui ? <th className="px-4 py-3 text-start font-medium sm:px-5">SUI</th> : null}
                {showStablecoin ? (
                  <th className="px-4 py-3 text-start font-medium sm:px-5">{stablecoinLabel}</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {rows.map((refund) => (
                <tr key={`${refund.member}-${refund.timestamp}`} className="align-middle">
                  <td className="whitespace-nowrap py-1 pe-2 ps-4 font-medium text-soot sm:ps-5">
                    <ShortAddress address={refund.member} whose="member's account" />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-soot-2 sm:px-5">{formatDate(refund.timestamp)}</td>
                  {showSui ? (
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-soot sm:px-5">
                      {formatSuiAmount(refund.suiRefundRaw)}
                    </td>
                  ) : null}
                  {showStablecoin ? (
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-soot sm:px-5">
                      {formatStablecoinAmount(refund.stablecoinRefundRaw)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
