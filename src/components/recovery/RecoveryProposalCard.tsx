// RecoveryProposalCard — a stop vote in plain words: how many yes votes it has
// and needs, who can vote, when it closes, who called it, and the votes so
// far. The words are written here from the vote's phase (recovery-ui.ts
// decides open / passed / ran out); once the circle is stopped the card only
// reports, and says nothing about what anyone "can now" do.

import React, { type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Facts, Notice } from '@/components/njangi';
import { ShortAddress } from '@/components/recovery/ShortAddress';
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
  /** Omit when the section around the card already carries the heading. */
  title?: string;
  description: string;
  proposal: RecoveryProposalLike;
  proposalUi: RecoveryProposalUiState;
  now: number;
  formatDate: (timestamp: number, useLocalTime?: boolean) => string;
  formatRelativeDuration: (milliseconds: number) => string;
  /** The circle is already stopped: the card reports the vote, nothing more. */
  circleStopped?: boolean;
  onRefresh?: () => void;
  loading?: boolean;
  footerTags?: ReactNode;
  actionArea?: ReactNode;
  className?: string;
}

export function RecoveryProposalCard({
  title,
  description,
  proposal,
  proposalUi,
  now,
  formatDate,
  formatRelativeDuration,
  circleStopped = false,
  onRefresh,
  loading = false,
  footerTags,
  actionArea,
  className = '',
}: RecoveryProposalCardProps) {
  const votes = proposal.votes.slice().sort((left, right) => right.votedAt - left.votedAt);
  const result: { tone: 'done' | 'attention'; title: string; body: string } | null = proposalUi.isPassed
    ? {
        tone: 'done',
        title: 'The vote passed',
        body: circleStopped
          ? 'Enough members voted yes, and the circle was stopped.'
          : "Enough members voted yes. Anyone in the circle can now stop it. It doesn't wait for the organizer.",
      }
    : proposalUi.isFailed
      ? {
          tone: 'attention',
          title: 'The vote ran out without a majority',
          body: circleStopped
            ? 'The voting time ended before enough members voted yes. The circle was stopped another way.'
            : 'The voting time ended before enough members voted yes. Stopping the circle now needs a new vote.',
        }
      : null;

  return (
    <div className={className}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 max-w-prose flex-1 basis-64">
          {title ? <h3 className="text-[19px] font-semibold leading-tight tracking-tight text-soot">{title}</h3> : null}
          <p className={`text-base leading-relaxed text-soot-2 ${title ? 'mt-2' : ''}`}>{description}</p>
        </div>
        {onRefresh && (
          <Button
            size="sm"
            tone="quiet"
            onClick={onRefresh}
            disabled={loading}
            icon={<RefreshCw aria-hidden className={`h-4 w-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />}
          >
            Refresh
          </Button>
        )}
      </div>

      <div className="mt-5">
        <Facts
          items={[
            {
              label: 'Yes votes',
              value: `${proposal.yesVotes} of ${proposal.majorityThreshold} needed`,
              note: 'More than half of the members who can vote',
            },
            { label: 'No votes', value: proposal.noVotes },
            {
              label: 'Members who can vote',
              value: proposalUi.eligibleVoterCount,
              note: proposalUi.isPending
                ? proposalUi.pendingVoteCount === 0
                  ? 'Everyone has voted'
                  : `${proposalUi.pendingVoteCount} ${proposalUi.pendingVoteCount === 1 ? 'has' : 'have'} not voted yet`
                : `${proposalUi.voteCount} voted`,
            },
            {
              label: proposalUi.isPending ? 'Voting closes' : 'Voting was open until',
              value: formatDate(proposal.deadline, true),
              note: proposalUi.isPending
                ? `${formatRelativeDuration(proposal.deadline - now)} left`
                : proposalUi.isPassed
                  ? 'Passed'
                  : 'Ran out',
            },
            {
              label: 'Called by',
              value: <ShortAddress address={proposal.proposer} whose="account that called the vote" />,
            },
          ]}
        />
      </div>

      {footerTags ? <div className="mt-5 flex flex-wrap items-center gap-2">{footerTags}</div> : null}

      {result ? (
        <div className="mt-5">
          <Notice tone={result.tone} title={result.title}>
            {result.body}
          </Notice>
        </div>
      ) : null}

      {actionArea ? <div className="mt-5">{actionArea}</div> : null}

      {votes.length > 0 && (
        <div className="mt-6">
          <p className="text-[15px] font-semibold text-soot-2">Votes so far</p>
          <ul className="mt-1 divide-y divide-paper-line">
            {votes.slice(0, 6).map((vote) => (
              <li key={`${vote.voter}-${vote.votedAt}`} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  <ShortAddress address={vote.voter} whose="member's account" />
                  <span className="block text-sm text-soot-2">{formatDate(vote.votedAt, true)}</span>
                </span>
                <span className="shrink-0 text-base font-semibold text-soot">{vote.approved ? 'Yes' : 'No'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
