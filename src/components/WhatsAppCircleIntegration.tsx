/**
 * 📱 WhatsApp Circle Integration Component
 * 
 * Seamlessly integrated WhatsApp management for circle admins
 * - Link/unlink circles to WhatsApp
 * - Link a phone number (group links are not supported; see PHONE_LINK_TYPE)
 * - View WhatsApp status
 * - No additional login required
 */

import React, { useState, useEffect } from 'react';
import { MessageCircle, Link as LinkIcon, Unlink, Loader, RefreshCw } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { AccountData } from '@/services/zkLoginService';
import { ZkLoginClient } from '@/services/zkLoginClient';
import { getCurrentNetwork } from '@/services/network-config';
import {
  fetchWhatsAppLinkStatus,
  type WhatsAppLinkStatus,
} from '@/lib/whatsapp-link-status';
import WhatsAppLinkedRecipient from './WhatsAppLinkedRecipient';
import ConfirmationModal from './ConfirmationModal';
import BillingUpsellModal, {
  parseUpgradeRequired,
  type UpgradeRequiredDetails,
} from './BillingUpsellModal';
import { humanizeErrorMessage } from '@/lib/user-error-messages';
import { WHATSAPP_UPDATE_LINES } from '@/content/whatsapp-updates';
import PhoneInput, { isValidPhoneNumber } from 'react-phone-number-input';
import 'react-phone-number-input/style.css';

// Links are always to a phone number. The WhatsApp Cloud API can message a
// group only if our business number created it through Meta's Groups API, so a
// group id copied from the WhatsApp app (…@g.us) never received anything, and
// admin-link-circle now refuses linkType 2. The registry still holds any group
// link made earlier; the linked view marks those unsupported.
const PHONE_LINK_TYPE = 1;

interface WhatsAppIntegrationProps {
  circleId: string;
  adminAddress: string;
  account: AccountData;  // Full zkLogin account data
  // The manage page's own admin check. Only then does the card ask the
  // server for the masked linked number; the server checks again.
  isAdmin?: boolean;
  onLinked?: (status: boolean) => void;
}

// Validation functions
const validatePhoneNumber = (phone: string | undefined): { valid: boolean; error?: string } => {
  if (!phone) {
    return { valid: false, error: 'Phone number is required' };
  }
  
  // Use the library's validation
  if (!isValidPhoneNumber(phone)) {
    return { valid: false, error: 'Please enter a valid phone number' };
  }
  
  return { valid: true };
};

const getValidationError = (value: string): string | null =>
  validatePhoneNumber(value).error || null;

const WhatsAppCircleIntegration: React.FC<WhatsAppIntegrationProps> = ({
  circleId,
  adminAddress,
  account,
  isAdmin = false,
  onLinked
}) => {
  const [linkedStatus, setLinkedStatus] = useState<WhatsAppLinkStatus>({ isLinked: false });
  // Starts true: until the first read answers, the status is unknown and the
  // card shows the spinner, not the "Link to WhatsApp" button.
  const [loading, setLoading] = useState(true);
  // Distinguishes "couldn't check" from "not linked". A failed read used to
  // set isLinked: false, so a 500 from the status route offered to link a
  // circle that may already be linked on chain.
  const [loadError, setLoadError] = useState(false);
  const [linking, setLinking] = useState(false);
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [showUnlinkConfirm, setShowUnlinkConfirm] = useState(false);

  const [phone, setPhone] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  // WhatsApp linking is a premium feature — a 402 opens the upsell
  // modal instead of toasting the raw UPGRADE_REQUIRED code.
  const [upsell, setUpsell] = useState<UpgradeRequiredDetails | null>(null);

  // Fetch current link status
  useEffect(() => {
    checkLinkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circleId, isAdmin]);

  const checkLinkStatus = async () => {
    setLoadError(false);
    try {
      setLoading(true);

      // Only the route's answer is a status: fetchWhatsAppLinkStatus throws
      // when the read fails or the reply has no isLinked flag, and the catch
      // below shows "couldn't check". The admin view also asks for the masked
      // number; a 401/403 falls back to the public probe
      // (src/lib/whatsapp-link-status.ts). Don't log the result: it can carry
      // that number.
      setLinkedStatus(
        await fetchWhatsAppLinkStatus({
          circleId,
          network: getCurrentNetwork(),
          includeRecipient: isAdmin,
        }),
      );
    } catch (error) {
      // warn, not error: the failure is handled below, and in dev
      // console.error opens Next's error overlay over the card.
      console.warn('Error checking link status:', error);
      // Not "not linked": the circle may already be linked on chain. Leave
      // linkedStatus alone; the card shows "Couldn't check" and Retry instead.
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleLinkCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      setValidationError(null);
      setLinking(true);

      if (!phone.trim()) {
        const error = 'Phone number is required';
        setValidationError(error);
        toast.error(error);
        setLinking(false);
        return;
      }

      // Validate input
      const error = getValidationError(phone);
      if (error) {
        setValidationError(error);
        toast.error(error);
        setLinking(false);
        return;
      }

      // Get current network selection
      const currentNetwork = getCurrentNetwork();

      // Step 1 — the server encrypts the phone number into Walrus and returns
      // the anchor inputs. It is NOT sent any signing material: this request
      // used to carry `account.ephemeralPrivateKey` (plus zkProofs, salt, sub
      // and aud), which let the server sign anything for this address until
      // the epoch rolled. The key stays in this tab now.
      const response = await fetch('/api/whatsapp/admin-link-circle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          circleId,
          linkType: PHONE_LINK_TYPE,
          phoneOrGroup: phone.trim(),
          adminAddress,
          network: currentNetwork,
        })
      });

      const data = await response.json();

      if (!response.ok) {
        console.error('Failed to link circle:', data);
        const upgrade = parseUpgradeRequired(data);
        if (upgrade) {
          setUpsell(upgrade);
          return;
        }
        toast.error(humanizeErrorMessage(data.error, 'Failed to link circle'));
        return;
      }

      // Step 2 — sign the on-chain anchor locally.
      const prepared = data.data as {
        packageId: string;
        registryObjectId: string;
        walrusBlobId: string;
        linkNonceHex: string;
        walrusEndEpoch?: number;
      };
      const linkNonce = Uint8Array.from(
        (prepared.linkNonceHex.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)),
      );

      let anchoredDigest: string;
      try {
        const signed = await new ZkLoginClient().linkCircleToWhatsApp(account, {
          packageId: prepared.packageId,
          registryObjectId: prepared.registryObjectId,
          circleId,
          linkType: PHONE_LINK_TYPE,
          walrusBlobId: prepared.walrusBlobId,
          linkNonce,
          network: currentNetwork,
        });
        anchoredDigest = signed.digest;
      } catch (signErr) {
        toast.error(
          humanizeErrorMessage(
            signErr instanceof Error ? signErr.message : undefined,
            'Could not sign the on-chain link. Your number was not linked.',
          ),
        );
        return;
      }

      // Step 3 — tell the server the anchor landed so the webhook index is
      // written only for links that actually exist on chain.
      await fetch('/api/whatsapp/admin-link-circle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          circleId,
          linkType: PHONE_LINK_TYPE,
          phoneOrGroup: phone.trim(),
          adminAddress,
          network: currentNetwork,
          anchoredDigest,
          walrusBlobId: prepared.walrusBlobId,
          walrusEndEpoch: prepared.walrusEndEpoch,
        }),
      }).catch((indexErr) => {
        // The link exists on chain; a failed index write degrades routing
        // but must not report failure to the admin.
        console.warn('Link anchored but index confirmation failed', indexErr);
      });

      toast.success('✅ Circle linked to WhatsApp successfully!');
      setShowLinkForm(false);
      setPhone('');
      setValidationError(null);
      onLinked?.(true);
      
      // Wait a bit for blockchain indexing, then refresh status from chain
      console.log('⏳ Waiting for blockchain indexing before refreshing status...');
      setTimeout(() => {
        console.log('🔄 Refreshing WhatsApp link status from blockchain...');
        checkLinkStatus();
      }, 2000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to link circle');
    } finally {
      setLinking(false);
    }
  };

  const handleUnlinkCircle = async () => {
    try {
      setLinking(true);

      // Get current network selection
      const currentNetwork = getCurrentNetwork();

      // Step 1 — ask for the anchor inputs. No signing material is sent.
      const response = await fetch('/api/whatsapp/admin-unlink-circle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          circleId,
          adminAddress,
          network: currentNetwork,
        })
      });

      const data = await response.json();

      if (!response.ok) {
        toast.error(data.error || 'Failed to unlink circle');
        return;
      }

      // Step 2 — sign the unlink locally, then confirm so the index is dropped.
      const prepared = data.data as { packageId: string; registryObjectId: string };
      let anchoredDigest: string;
      try {
        const signed = await new ZkLoginClient().unlinkCircleFromWhatsApp(account, {
          packageId: prepared.packageId,
          registryObjectId: prepared.registryObjectId,
          circleId,
          network: currentNetwork,
        });
        anchoredDigest = signed.digest;
      } catch (signErr) {
        toast.error(
          humanizeErrorMessage(
            signErr instanceof Error ? signErr.message : undefined,
            'Could not sign the unlink. The circle is still linked.',
          ),
        );
        return;
      }

      await fetch('/api/whatsapp/admin-unlink-circle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          circleId,
          adminAddress,
          network: currentNetwork,
          anchoredDigest,
        }),
      }).catch((indexErr) => {
        console.warn('Unlink anchored but index confirmation failed', indexErr);
      });

      toast.success('✅ Circle unlinked from WhatsApp');
      setShowUnlinkConfirm(false);
      onLinked?.(false);
      
      // Wait a bit for blockchain indexing, then refresh status from chain
      console.log('⏳ Waiting for blockchain indexing before refreshing status...');
      setTimeout(() => {
        console.log('🔄 Refreshing WhatsApp link status from blockchain...');
        checkLinkStatus();
      }, 2000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to unlink circle');
    } finally {
      setLinking(false);
    }
  };

  // Returns before the views below: while the status is unknown the card
  // offers no link form, no Link button and no Unlink, only Retry.
  if (loadError) {
    return (
      <div className="space-y-4">
        <div className="flex items-center space-x-2">
          <MessageCircle className="w-5 h-5 text-green-600" />
          <h3 className="font-semibold text-soot">WhatsApp Integration</h3>
        </div>
        <div role="alert" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">{"Couldn't check WhatsApp status"}</p>
          <p className="mt-2">
            {"This circle may already be linked, so we're not offering to link or unlink it until a check succeeds."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => checkLinkStatus()}
          className="w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 border border-slate-300 bg-white text-soot hover:border-slate-400 hover:bg-paper-sunk"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-4">
        <Loader className="animate-spin motion-reduce:animate-none w-5 h-5 text-soot-2" />
        <span className="ms-2 text-sm text-soot-2">Checking WhatsApp status...</span>
      </div>
    );
  }

  // A group link made before admin-link-circle refused them: it is on chain,
  // but nothing can message it (see PHONE_LINK_TYPE).
  const isGroupLink = linkedStatus.isLinked && linkedStatus.linkType === 2;

  return (
    <div className="space-y-4">
      <div className="mb-3 flex flex-col gap-2 sm:mb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center space-x-2">
          <MessageCircle className="w-5 h-5 text-green-600" />
          <h3 className="font-semibold text-soot">WhatsApp Integration</h3>
        </div>
        {linkedStatus.isLinked && (
          isGroupLink ? (
            <span className="bg-amber-100 text-amber-800 px-3 py-1 rounded-full text-sm font-medium">
              ⚠️ Not supported
            </span>
          ) : (
            <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full text-sm font-medium">
              ✅ Linked
            </span>
          )
        )}
      </div>

      {linkedStatus.isLinked ? (
        // Show linked status
        <div className="space-y-3">
          {isGroupLink ? (
            <div className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">👥 This circle is linked to a WhatsApp group</p>
              <p className="mt-2">
                Group links are not supported. WhatsApp only lets a business number message
                groups it created itself, so this group gets no updates. Unlink it, then link
                a phone number.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-green-50/70 p-3">
                  <p className="text-sm font-medium text-soot-2">Link Type</p>
                  <p className="mt-2 text-lg font-semibold text-soot">📱 Individual</p>
                </div>
                <WhatsAppLinkedRecipient status={linkedStatus} />
              </div>

              <div className="rounded-2xl bg-leaf-50 p-3">
                <p className="text-sm text-soot-2">
                  ✨ The linked number gets:
                </p>
                <ul className="mt-3 space-y-1 ps-4 text-sm text-soot-2">
                  {WHATSAPP_UPDATE_LINES.map((line) => (
                    <li key={line}>✓ {line}</li>
                  ))}
                </ul>
              </div>
            </>
          )}

          <button
            onClick={() => setShowUnlinkConfirm(true)}
            disabled={linking}
            className="w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 border border-camwood-200 bg-white text-camwood-700 hover:bg-camwood-50"
          >
            {linking ? (
              <>
                <Loader className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                Unlinking...
              </>
            ) : (
              <>
                <Unlink className="h-4 w-4" />
                Unlink from WhatsApp
              </>
            )}
          </button>
        </div>
      ) : (
        // Show link form
        <div className="space-y-3">
          {!showLinkForm ? (
            <button
              onClick={() => setShowLinkForm(true)}
              className="w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 bg-soot text-paper hover:bg-slate-700"
            >
              <LinkIcon className="h-4 w-4" />
              Link to WhatsApp
            </button>
          ) : (
            <form
              onSubmit={handleLinkCircle}
              className="space-y-3 rounded-2xl bg-leaf-50 p-3 sm:p-4"
            >
              <div>
                <label className="block text-sm font-medium text-soot-2 mb-2">
                  Phone Number
                </label>
                <div className="phone-input-wrapper">
                  <PhoneInput
                    international
                    countryCallingCodeEditable={false}
                    defaultCountry="US"
                    value={phone}
                    onChange={(value) => {
                      setPhone(value || '');
                      // Real-time validation
                      if (value) {
                        const error = getValidationError(value);
                        setValidationError(error);
                      } else {
                        setValidationError(null);
                      }
                    }}
                    disabled={linking}
                    className="phone-input-custom"
                  />
                  <style jsx global>{`
                    .phone-input-wrapper .PhoneInput {
                      display: flex;
                      flex-direction: column;
                      align-items: stretch;
                      gap: 10px;
                    }
                    @media (min-width: 640px) {
                      .phone-input-wrapper .PhoneInput {
                        flex-direction: row;
                        align-items: center;
                        gap: 8px;
                      }
                    }
                    .phone-input-wrapper .PhoneInputCountry {
                      display: flex;
                      align-items: center;
                      justify-content: space-between;
                      width: 100%;
                      padding: 8px 12px;
                      background: #f9fafb;
                      border: 1px solid #d1d5db;
                      border-radius: 8px;
                      cursor: pointer;
                      transition: all 0.2s;
                    }
                    @media (min-width: 640px) {
                      .phone-input-wrapper .PhoneInputCountry {
                        justify-content: flex-start;
                        width: auto;
                      }
                    }
                    .phone-input-wrapper .PhoneInputCountry:hover {
                      background: #f3f4f6;
                      border-color: #9ca3af;
                    }
                    .phone-input-wrapper .PhoneInputCountryIcon {
                      width: 24px;
                      height: 18px;
                      border-radius: 2px;
                      overflow: hidden;
                      box-shadow: 0 1px 2px rgba(0,0,0,0.1);
                    }
                    .phone-input-wrapper .PhoneInputCountryIcon--border {
                      background-color: transparent;
                      box-shadow: none;
                    }
                    .phone-input-wrapper .PhoneInputCountrySelectArrow {
                      margin-left: 8px;
                      width: 8px;
                      height: 8px;
                      border-style: solid;
                      border-color: #6b7280;
                      border-width: 0 2px 2px 0;
                      transform: rotate(45deg);
                      opacity: 0.7;
                    }
                    .phone-input-wrapper .PhoneInputInput {
                      flex: 1;
                      width: 100%;
                      min-width: 0;
                      padding: 10px 14px;
                      border: 1px solid #d1d5db;
                      border-radius: 8px;
                      font-size: 15px;
                      outline: none;
                      transition: all 0.2s;
                    }
                    .phone-input-wrapper .PhoneInputInput:focus {
                      border-color: #22c55e;
                      box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.1);
                    }
                    .phone-input-wrapper .PhoneInputInput:disabled {
                      background: #f9fafb;
                      cursor: not-allowed;
                    }
                    .phone-input-wrapper .PhoneInputInput::placeholder {
                      color: #9ca3af;
                    }
                    .phone-input-wrapper .PhoneInputCountrySelect {
                      position: absolute;
                      top: 0;
                      left: 0;
                      height: 100%;
                      width: 100%;
                      z-index: 1;
                      border: 0;
                      opacity: 0;
                      cursor: pointer;
                    }
                    .phone-input-wrapper .PhoneInputCountrySelect option {
                      padding: 8px;
                    }
                  `}</style>
                </div>
                {validationError && (
                  <p className="text-sm text-red-500 mt-1">{validationError}</p>
                )}
              </div>

              <div className="rounded-2xl bg-blue-50 p-3 text-sm text-blue-700 space-y-1">
                <p>💡 <strong>Tip:</strong> Organizers will receive WhatsApp notifications for circle events.</p>
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="submit"
                  disabled={linking || !phone.trim() || !!validationError}
                  className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 bg-soot text-paper hover:bg-slate-700"
                >
                  {linking ? (
                    <>
                      <Loader className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                      Linking...
                    </>
                  ) : (
                    <>
                      <LinkIcon className="h-4 w-4" />
                      Link Circle
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLinkForm(false);
                    setPhone('');
                    setValidationError(null);
                  }}
                  disabled={linking}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-4 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 border border-slate-300 bg-white text-soot hover:border-slate-400 hover:bg-paper-sunk"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      <ConfirmationModal
        isOpen={showUnlinkConfirm}
        onClose={() => setShowUnlinkConfirm(false)}
        onConfirm={handleUnlinkCircle}
        title="Confirm Unlink"
        message="Are you sure you want to unlink this circle from WhatsApp? This action cannot be undone."
        confirmText="Unlink"
        cancelText="Cancel"
      />

      {/* Premium upsell when WhatsApp linking is not on the caller's plan */}
      <BillingUpsellModal
        open={!!upsell}
        onClose={() => setUpsell(null)}
        feature={upsell?.feature ?? 'whatsappSuite'}
        message={upsell?.message}
      />
    </div>
  );
};

export default WhatsAppCircleIntegration;
