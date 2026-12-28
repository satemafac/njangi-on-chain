import { isNetworkSwitchEnabled } from '../../config/feature-flags';
import { LocaleSwitcher } from '../ui/LocaleSwitcher';
import SiteHeader from './SiteHeader';
import { focusRing } from './ui';

type Network = 'testnet' | 'mainnet';

type Props = {
  signedIn: boolean;
  network: Network;
  onSwitchNetwork: (network: Network) => void;
  onLogin: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

/**
 * The landing's header: the shared Apple bar (SiteHeader) plus the two
 * controls only the home page carries — language and the Testnet/Mainnet
 * switch — inline on desktop and as rows in the mobile sheet.
 *
 * The Testnet/Mainnet switch is offered only while
 * NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is on. While it is off the deployment's
 * NEXT_PUBLIC_SUI_NETWORK is the only network, so neither row renders.
 */
export default function LandingHeader({ signedIn, network, onSwitchNetwork, onLogin, t }: Props) {
  const networkName = network === 'testnet' ? t('nav.testnet') : t('nav.mainnet');
  const showNetworkSwitch = isNetworkSwitchEnabled();

  const networkControl = (size: 'sm' | 'lg', beforeSwitch?: () => void) => (
    <div
      role="group"
      aria-label={t('nav.viewing', { network: networkName })}
      className={`inline-flex items-center rounded-full bg-white/[0.08] p-[3px] ${
        size === 'lg' ? 'h-11 w-full' : 'h-10'
      }`}
    >
      {(['testnet', 'mainnet'] as const).map((value) => {
        const selected = network === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              if (!selected) {
                beforeSwitch?.();
                onSwitchNetwork(value);
              }
            }}
            className={`inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-full px-3 font-medium transition-colors duration-200 ${
              size === 'lg' ? 'text-[15px]' : 'text-[14px]'
            } ${selected ? 'bg-white/[0.16] text-mist' : 'text-mist-3 hover:text-mist'} ${focusRing}`}
          >
            {selected && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-gold" />}
            {value === 'testnet' ? t('nav.testnet') : t('nav.mainnet')}
          </button>
        );
      })}
    </div>
  );

  return (
    <SiteHeader
      links={[
        { href: '/learn', label: t('nav.learn') },
        { href: '/faq', label: t('nav.faq') },
        { href: '/pricing', label: t('pricing.breadcrumbPricing') },
        { href: '#launch', label: t('nav.mainnetUpdates') },
      ]}
      primary={
        signedIn
          ? { label: t('nav.openDashboard'), href: '/dashboard' }
          : { label: t('nav.login'), onClick: onLogin, quiet: true }
      }
      controls={
        <>
          <LocaleSwitcher compact variant="glass" />
          {showNetworkSwitch && networkControl('sm')}
        </>
      }
      sheetExtras={(close) => (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[15px] text-mist-3">Language</span>
            <LocaleSwitcher compact variant="glass" />
          </div>
          {showNetworkSwitch && (
            <div className="space-y-3">
              <span className="block text-[15px] text-mist-3">
                {t('nav.viewing', { network: networkName })}
              </span>
              {networkControl('lg', close)}
            </div>
          )}
        </>
      )}
    />
  );
}
