import React from 'react';
import { Button, Sheet } from '@/components/njangi';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  confirmButtonVariant?: 'primary' | 'danger' | 'warning';
}

/**
 * The app's "are you sure": what will happen in the body, the two answers in
 * the footer. `danger` is for what cannot be undone, `warning` for a step with
 * a consequence worth reading twice.
 */
const CONFIRM_TONE = { primary: 'ink', danger: 'danger', warning: 'gold' } as const;

const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  confirmButtonVariant = 'primary',
}) => {
  if (!isOpen) return null;

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button
            tone={CONFIRM_TONE[confirmButtonVariant] ?? 'ink'}
            className="sm:min-w-[9rem]"
            onClick={() => {
              // Close BEFORE confirming, not after.
              //
              // Some consumers chain a second dialog from onConfirm — the
              // manage page's Resume Cycle opens one to spell out that
              // resuming resets every member's deposit. Closing afterwards
              // clobbered it: the close ran against the state the consumer
              // had just set, so the second dialog opened and shut in the
              // same tick and its action never ran. Resume Cycle silently
              // did nothing, stranding circles paused at the end of a round.
              //
              // This way the queued close lands first, so a dialog opened
              // by onConfirm wins, and a consumer that opens nothing still
              // just closes.
              onClose();
              onConfirm();
            }}
          >
            {confirmText}
          </Button>
          <Button tone="quiet" onClick={onClose}>
            {cancelText}
          </Button>
        </>
      }
    >
      <div className="text-[17px] leading-relaxed text-soot-2 [overflow-wrap:anywhere]">{message}</div>
    </Sheet>
  );
};

export default ConfirmationModal;
