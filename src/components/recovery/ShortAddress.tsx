// ShortAddress — an account shown short ("0x1234...abcd") with a control that
// copies the whole of it. The full value is never printed in the page: 64
// characters tell a member nothing, and whoever needs them can copy them.

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';

export const shortenAccount = (value: string): string =>
  value.length > 12 ? `${value.slice(0, 6)}...${value.slice(-4)}` : value;

export function ShortAddress({
  address,
  whose = 'account',
  className = '',
}: {
  address: string;
  /** What the copy button's label and the manual-copy fallback call it. */
  whose?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if ((await copyToClipboard(address)) === 'failed') {
      toast.error(manualCopyMessage(whose, address), { duration: 12000 });
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <span className={`inline-flex items-center gap-1 ${className}`.trim()}>
      <span className="font-mono text-[15px]">{shortenAccount(address)}</span>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copied ? 'Copied' : `Copy the ${whose}`}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-soot-2 transition-colors hover:bg-paper-sunk hover:text-soot focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold"
      >
        {copied ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}
      </button>
    </span>
  );
}
