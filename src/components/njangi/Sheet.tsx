import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The app's one dialog: a sheet from the bottom edge on a phone, where a thumb
 * reaches it, and a centred panel on a larger screen. The title stays put while
 * the body scrolls, and `footer` keeps the action in view.
 */
export function Sheet({ open, onClose, title, description, children, footer, dismissible = true }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** false while something that must not be interrupted is running. */
  dismissible?: boolean;
}) {
  // The sheet has no Radix trigger, so remember what had focus when it opened
  // and hand focus back there on close (a keyboard user stays where they were).
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open && typeof document !== 'undefined') {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    }
  }, [open]);
  const block = (e: Event) => {
    if (!dismissible) e.preventDefault();
  };
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && dismissible && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-scrim fixed inset-0 z-[80] bg-night/60" />
        <Dialog.Content
          onEscapeKeyDown={block}
          onInteractOutside={block}
          // Focus the sheet itself, not its Close button: the title is read first.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus();
          }}
          onCloseAutoFocus={(e) => {
            const opener = openerRef.current;
            if (opener && opener.isConnected) {
              e.preventDefault();
              opener.focus();
            }
          }}
          aria-modal="true"
          tabIndex={-1}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className="sheet-up fixed inset-x-0 bottom-0 z-[81] flex max-h-[92dvh] flex-col rounded-t-[28px] bg-paper text-soot shadow-2xl focus:outline-none sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:max-w-lg sm:rounded-[28px]"
        >
          <div className="flex items-start justify-between gap-4 px-6 pb-3 pt-6">
            <div className="min-w-0">
              <Dialog.Title className="font-display text-[1.75rem] font-bold leading-tight">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1.5 text-base leading-relaxed text-soot-2">{description}</Dialog.Description>}
            </div>
            {dismissible && (
              <Dialog.Close className="-me-2 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-soot-2 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                <X aria-hidden className="h-5 w-5" />
                <span className="sr-only">Close</span>
              </Dialog.Close>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6">{children}</div>
          {footer && (
            <div className="flex flex-col gap-3 border-t border-paper-line px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:flex-row-reverse">{footer}</div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
