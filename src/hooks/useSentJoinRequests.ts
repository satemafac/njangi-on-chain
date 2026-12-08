// useSentJoinRequests — the dashboard's side of sent-join-requests.ts
// (NJA-4877).
//
// Once per account and network, each remembered request whose circle the
// list doesn't show is checked with the server. Still pending → `waiting`
// (the dashboard says so). Answered → forgotten here and reported in
// `answered`, so a dashboard showing its saved list can read the list again.
// A request whose circle the list shows is forgotten: there is nothing left
// to wait for.

import { useEffect, useRef, useState } from 'react';
import {
  checkSentJoinRequest,
  forgetSentJoinRequests,
  readSentJoinRequests,
  unlistedSentJoinRequests,
  type SentJoinRequest,
} from '@/lib/sent-join-requests';

interface SentJoinRequestsState {
  key: string;
  waiting: SentJoinRequest[];
  answered: string[];
}

const NONE: SentJoinRequest[] = [];
const NO_IDS: string[] = [];

export function useSentJoinRequests(
  userAddress: string | null | undefined,
  network: string,
  listedIds: readonly string[],
): { waiting: SentJoinRequest[]; answered: string[] } {
  const key = userAddress ? `${network}:${userAddress}` : '';
  const [state, setState] = useState<SentJoinRequestsState>({ key: '', waiting: NONE, answered: NO_IDS });
  const listed = useRef(listedIds);
  listed.current = listedIds;
  const listedKey = listedIds.join(',');

  // Ask about each unlisted request once per account and network.
  useEffect(() => {
    if (!userAddress || typeof window === 'undefined') return;
    let current = true;
    const unlisted = unlistedSentJoinRequests(
      readSentJoinRequests(window.localStorage, network, userAddress),
      listed.current,
    );
    setState({ key, waiting: NONE, answered: NO_IDS });
    if (unlisted.length === 0) return;
    void Promise.all(
      unlisted.map(async (request) => ({
        request,
        check: await checkSentJoinRequest(window.fetch.bind(window), request.circleId, userAddress),
      })),
    ).then((checks) => {
      if (!current) return;
      const answered = checks.filter(({ check }) => check === 'answered').map(({ request }) => request.circleId);
      forgetSentJoinRequests(window.localStorage, network, userAddress, answered);
      // A circle the list came to show while the checks ran is no longer waited for.
      const waiting = unlistedSentJoinRequests(
        checks.filter(({ check }) => check === 'pending').map(({ request }) => request),
        listed.current,
      );
      setState({ key, waiting, answered });
    });
    return () => {
      current = false;
    };
  }, [key, network, userAddress]);

  // A request whose circle the list shows is done with.
  useEffect(() => {
    if (!userAddress || typeof window === 'undefined' || listedIds.length === 0) return;
    const shown = readSentJoinRequests(window.localStorage, network, userAddress)
      .filter((request) => !unlistedSentJoinRequests([request], listedIds).length)
      .map((request) => request.circleId);
    forgetSentJoinRequests(window.localStorage, network, userAddress, shown);
    setState((previous) => {
      const waiting = unlistedSentJoinRequests(previous.waiting, listedIds);
      return waiting.length === previous.waiting.length ? previous : { ...previous, waiting };
    });
    // `listedKey` stands for `listedIds`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listedKey, network, userAddress]);

  if (state.key !== key) return { waiting: NONE, answered: NO_IDS };
  return { waiting: state.waiting, answered: state.answered };
}
