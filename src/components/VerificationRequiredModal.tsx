// VerificationRequiredModal.tsx — Assistive replacement for the dead-end
// "KYC check has expired" toast on compliance-gated rounds.
//
// There is no self-serve KYC flow yet: ComplianceAttestations are issued
// by the operator's attestor key, arranged through the circle admin. This
// modal tells the member exactly that instead of pointing them at a "ramp
// partner flow" that cannot mint an attestation. When a self-serve
// verification flow ships, its entry point belongs on the primary button
// here.
//
// On the shared Sheet, like every other interruption.

import React from 'react';
import Link from 'next/link';
import { Button, Notice, Sheet, buttonClass } from '@/components/njangi';

export interface VerificationRequiredModalProps {
  open: boolean;
  onClose: () => void;
}

export function VerificationRequiredModal({
  open,
  onClose,
}: VerificationRequiredModalProps) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Identity verification needed"
      description={
        <>
          This circle requires a one-time identity check before you can
          contribute or collect. Your circle&apos;s organizer arranges verification
          for members — ask them to start yours. Once you&apos;re
          verified, come back and your payment will go through normally.
        </>
      }
      footer={
        <>
          <Button tone="ink" onClick={onClose}>
            Got it
          </Button>
          <Link href="/faq#security-&-trust" onClick={onClose} className={buttonClass({ tone: 'quiet' })}>
            How verification works
          </Link>
        </>
      }
    >
      <Notice tone="info">
        Verification is recorded on-chain as a compliance attestation
        tied to your wallet. Njangi On-Chain never sees or stores your
        identity documents.
      </Notice>
    </Sheet>
  );
}

export default VerificationRequiredModal;
