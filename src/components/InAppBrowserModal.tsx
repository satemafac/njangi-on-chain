import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Check, Copy } from 'lucide-react';
import { Button, Sheet } from '@/components/njangi';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';

interface InAppBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  browserName: string;
  provider: string;
}

/**
 * Prompts the user to leave an in-app webview (Instagram, Facebook, …) and
 * finish signing in from a real browser.
 *
 * This deliberately hands off a link to OUR OWN app, not a pre-generated OAuth
 * URL. The OAuth nonce is bound to an ephemeral key that lives in the
 * originating context's sessionStorage; sending the user to that URL in a
 * different browser would leave the key stranded in the webview and the login
 * could never complete. The destination browser must run `beginLogin` itself,
 * so it mints its own key.
 *
 * Do not reintroduce a `loginUrl` prop.
 */
export function InAppBrowserModal({
  isOpen,
  onClose,
  browserName,
  provider,
}: InAppBrowserModalProps) {
  const [copyFeedback, setCopyFeedback] = useState(false);

  if (!isOpen) return null;

  // Land on the app itself; the user taps sign-in again in the real browser,
  // which starts a fresh login in that context.
  const handoffUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    // The shared helper does the execCommand fallback this used to inline,
    // and reports when both paths fail instead of claiming a copy anyway.
    const outcome = await copyToClipboard(handoffUrl);
    if (outcome === 'failed') {
      toast.error(manualCopyMessage('app link', handoffUrl), { duration: 12000 });
      return;
    }
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  };

  const handleOpenInBrowser = () => {
    const userAgent = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(userAgent);
    const isAndroid = /Android/.test(userAgent);
    
    try {
      if (isIOS) {
        // iOS: Try multiple approaches
        if (userAgent.includes('Instagram')) {
          // For Instagram on iOS, try to trigger the "Open in Safari" prompt
          // Create a link that might trigger the browser selector
          const link = document.createElement('a');
          link.href = handoffUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          
          // Try to trigger a right-click context menu that shows "Open in Safari"
          const event = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: window,
            button: 0
          });
          
          document.body.appendChild(link);
          link.dispatchEvent(event);
          document.body.removeChild(link);
        } else {
          // Fallback for other iOS browsers
          window.open(handoffUrl, '_blank');
        }
      } else if (isAndroid) {
        // Android: Use intent URLs to force external browser
        if (userAgent.includes('Instagram')) {
          // Try Chrome intent first
          window.location.href = `intent://${handoffUrl.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(handoffUrl)};end`;
        } else {
          // Generic Android intent
          window.location.href = `intent://${handoffUrl.replace(/^https?:\/\//, '')}#Intent;scheme=https;action=android.intent.action.VIEW;end`;
        }
      } else {
        // Desktop or other platforms
        window.open(handoffUrl, '_blank');
      }
    } catch (error) {
      console.error('Failed to open in browser:', error);
      // If all else fails, copy to clipboard
      handleCopyUrl();
    }
  };

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);

  const canShare = (isIOS || isAndroid) && Boolean(navigator.share);
  const browser = isIOS ? 'Safari' : isAndroid ? 'Chrome' : 'your browser';
  const steps = isIOS
    ? [
        <>Tap &quot;Copy app link&quot; below</>,
        <>Leave {browserName} and open Safari (or the browser you prefer)</>,
        <>Tap the address bar and paste the link</>,
        <>Tap Sign in with {provider} again there</>,
      ]
    : isAndroid
      ? [
          <>Tap &quot;Copy app link&quot; below</>,
          <>Open Chrome or your default browser</>,
          <>Paste the link in the address bar</>,
          <>Tap Sign in with {provider} again there</>,
        ]
      : [
          <>Copy the app link below</>,
          <>Open your default browser</>,
          <>Paste and visit the link</>,
          <>Tap Sign in with {provider} again there</>,
        ];

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      title={`Open Njangi in ${browser}`}
      description={
        <>
          {provider} doesn&apos;t allow login from {browserName}&apos;s browser for security reasons.
          Please use your default browser to continue:
        </>
      }
      footer={
        <div className="flex w-full flex-col gap-3">
          <Button
            tone="gold"
            full
            onClick={handleCopyUrl}
            icon={copyFeedback ? <Check aria-hidden className="h-5 w-5" /> : <Copy aria-hidden className="h-5 w-5" />}
          >
            <span aria-live="polite">{copyFeedback ? 'Copied' : 'Copy app link'}</span>
          </Button>
          <div className="flex flex-wrap justify-center gap-x-6">
            <Button tone="text" size="sm" onClick={handleOpenInBrowser}>
              {isAndroid ? 'Try opening in browser' : 'Try to open it for me'}
            </Button>
            {/* Share/Send to yourself option for mobile */}
            {canShare && (
              <Button
                tone="text"
                size="sm"
                onClick={() => {
                  if (navigator.share) {
                    navigator.share({
                      title: `Sign in with ${provider}`,
                      text: `Open this in your browser, then tap Sign in with ${provider}:`,
                      url: handoffUrl
                    }).catch(() => {
                      // Fallback to copy
                      handleCopyUrl();
                    });
                  }
                }}
              >
                Share the link
              </Button>
            )}
          </div>
        </div>
      }
    >
      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-[17px] leading-snug">
            <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper-sunk text-[15px] font-semibold">
              {i + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-base leading-relaxed text-soot-2">
        Your sign-in finishes in that browser. Nothing is lost here: your circles are tied to your {provider} account, not to this window.
      </p>
    </Sheet>
  );
}
