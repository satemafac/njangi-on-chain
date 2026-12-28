import React, { type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { RecoveryStateBadge } from '@/components/recovery/RecoveryStateBadge';
import type { RecoveryProposalUiState } from '@/lib/recovery-ui';

interface RecoveryVoteLike {
  voter: string;
  approved: boolean;
  votedAt: number;
}

interface RecoveryProposalLike {
  proposer: string;
  deadline: number;
  yesVotes: number;
  noVotes: number;
  majorityThreshold: number;
  eligibleVoters: string[];
  votes: RecoveryVoteLike[];
}

interface RecoveryProposalCardProps {
  eyebrow: string;
  title: string;
  description: string;
  stateLabel: string;
  rawState: number;
  proposal: RecoveryProposalLike;
  proposalUi: RecoveryProposalUiState;
  now: number;
  formatDate: (timestamp: number, useLocalTime?: boolean) => string;
  formatRelativeDuration: (milliseconds: number) => string;
  onRefresh?: () => void;
  loading?: boolean;
  footerTags?: ReactNode;
  actionArea?: ReactNode;
  className?: string;
}

const shortenAddress = (value: string): string => `${value.slice(0, 6)}...${value.slice(-4)}`;

export function RecoveryProposalCard({
  eyebrow,
  title,
  description,
  stateLabel,
  rawState,
  proposal,
  proposalUi,
  now,
  formatDate,
  formatRelativeDuration,
  onRefresh,
  loading = false,
  footerTags,
  actionArea,
  className = '',
}: RecoveryProposalCardProps) {
  return (
    <div className={`rounded-2xl bg-white p-4 sm:p-6 ${className}`.trim()}>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-soot-2">{eyebrow}</p>
          <h3 className="mt-1 text-[21px] font-semibold leading-tight tracking-tight text-soot">{title}</h3>
          <p className="mt-2 text-base leading-relaxed text-soot-2">{description}</p>
        </div>

        <div className="w-full max-w-sm rounded-2xl bg-paper-sunk p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-soot-2">Proposal status</p>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 border border-slate-300 bg-white text-soot hover:border-slate-400 hover:bg-paper-sunk"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
                Refresh
              </button>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <RecoveryStateBadge rawState={rawState} stateLabel={stateLabel} />
            <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-soot-2">
              Proposed by {shortenAddress(proposal.proposer)}
            </span>
          </div>

          <p className="mt-3 text-sm leading-6 text-soot-2">Deadline: {formatDate(proposal.deadline, true)}</p>
          <p className="mt-1 text-sm leading-6 text-soot-2">
            {proposalUi.deadlineSummary || `${formatRelativeDuration(proposal.deadline - now)} remaining`}
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-x-8 divide-y divide-paper-line sm:grid-cols-2 sm:divide-y-0">
        <div className="py-3">
          <p className="text-sm font-medium text-soot-2">Yes votes</p>
          <p className="mt-2 text-2xl font-semibold text-soot">{proposal.yesVotes}</p>
          <p className="mt-1 text-sm text-soot-2">Need {proposal.majorityThreshold} to pass</p>
        </div>
        <div className="py-3">
          <p className="text-sm font-medium text-soot-2">No votes</p>
          <p className="mt-2 text-2xl font-semibold text-soot">{proposal.noVotes}</p>
          <p className="mt-1 text-sm text-soot-2">{proposalUi.voteCount} total votes recorded</p>
        </div>
        <div className="py-3">
          <p className="text-sm font-medium text-soot-2">Eligible voters</p>
          <p className="mt-2 text-2xl font-semibold text-soot">{proposalUi.eligibleVoterCount}</p>
          <p className="mt-1 text-sm text-soot-2">{proposalUi.pendingVoteCount} votes still pending</p>
        </div>
        <div className="py-3">
          <p className="text-sm font-medium text-soot-2">Threshold</p>
          <p className="mt-2 text-2xl font-semibold text-soot">{proposal.majorityThreshold}</p>
          <p className="mt-1 text-sm text-soot-2">Snapshot-based majority requirement</p>
        </div>
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-soot-2">Approval progress</p>
          <p className="text-sm text-soot-2">
            {proposal.yesVotes} / {proposal.majorityThreshold} yes votes
          </p>
        </div>
        <div className="h-3 rounded-full bg-stone-200" aria-label="Emergency stop approval progress">
          <div
            className={`h-3 rounded-full transition-all duration-500 ${
              proposalUi.isPassed ? 'bg-emerald-500' : proposalUi.isFailed ? 'bg-red-500' : 'bg-amber-500'
            }`}
            style={{ width: `${proposalUi.progressPercent}%` }}
          />
        </div>
      </div>

      {footerTags ? <div className="mt-5 flex flex-wrap items-center gap-2">{footerTags}</div> : null}

      {proposalUi.resultBannerTone && (
        <div
          className={`mt-5 rounded-2xl p-4 text-sm ${
            proposalUi.resultBannerTone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <p className="font-medium">{proposalUi.resultBannerTitle}</p>
          <p className="mt-2 leading-6">{proposalUi.resultBannerMessage}</p>
        </div>
      )}

      {actionArea ? <div className="mt-5">{actionArea}</div> : null}

      {proposal.votes.length > 0 && (
        <div className="mt-5 rounded-2xl bg-paper-sunk">
          <div className="border-b border-paper-line px-4 py-3 sm:px-5">
            <p className="text-sm font-medium text-soot">Recent votes</p>
          </div>
          <div className="divide-y divide-stone-200">
            {proposal.votes
              .slice()
              .sort((left, right) => right.votedAt - left.votedAt)
              .slice(0, 6)
              .map((vote) => (
                <div key={`${vote.voter}-${vote.votedAt}`} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div>
                    <p className="font-mono text-sm font-medium text-soot">{shortenAddress(vote.voter)}</p>
                    <p className="mt-1 text-sm text-soot-2">{formatDate(vote.votedAt, true)}</p>
                  </div>
                  <span
                    className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${
                      vote.approved ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-soot-2'
                    }`}
                  >
                    {vote.approved ? 'Approved' : 'Rejected'}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
