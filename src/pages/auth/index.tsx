import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { LoginButton } from '../../components/LoginButton';
import { useAuth } from '../../contexts/AuthContext';
import { LocaleSwitcher } from '../../components/ui/LocaleSwitcher';
import { useTranslation } from '../../hooks/useTranslation';
import { ShieldCheck } from 'lucide-react';
import { AuthScreen, BrandRing } from '@/components/ui/CallbackStatusShell';
import { Button } from '@/components/njangi';

export default function AuthPage() {
  const router = useRouter();
  const { isAuthenticated, account } = useAuth();
  const { t } = useTranslation();
  const [authState, setAuthState] = useState<{
    status: 'loading' | 'needLogin' | 'authenticated' | 'redirecting';
    message: string;
  }>({
    status: 'loading',
    message: 'Checking authentication status...',
  });

  useEffect(() => {
    if (isAuthenticated && account) {
      setAuthState({
        status: 'authenticated',
        message: t('auth.alreadyAuthenticated'),
      });
    } else {
      setAuthState({
        status: 'needLogin',
        message: t('auth.pleaseAuthenticate'),
      });
    }
  }, [isAuthenticated, account, t]);

  // Handle successful authentication
  useEffect(() => {
    if (isAuthenticated && account) {
      setAuthState({
        status: 'redirecting',
        message: t('auth.redirecting'),
      });

      setTimeout(() => {
        router.push('/dashboard');
      }, 2000);
    }
  }, [isAuthenticated, account, router, t]);

  if (authState.status === 'loading') {
    return (
      <AuthScreen header={!isAuthenticated}>
        <div role="status" className="text-center">
          <BrandRing filled={0} className="mx-auto w-28" />
          <p className="mt-6 text-[17px] text-mist-2">{t('auth.checking')}</p>
        </div>
      </AuthScreen>
    );
  }

  if (authState.status === 'authenticated' || authState.status === 'redirecting') {
    return (
      <AuthScreen header={!isAuthenticated}>
        <div className="text-center">
          <BrandRing filled={6} className="mx-auto w-28" />
          <h1 className="mt-6 font-display text-[2rem] font-bold leading-[1.1] tracking-tight">{t('auth.successTitle')}</h1>
          <p role="status" className="mt-3 text-[17px] leading-relaxed text-mist-2">{authState.message}</p>

          <div className="mt-8 flex flex-col gap-3">
            <Button tone="gold" full onClick={() => router.push('/dashboard')}>
              {t('auth.goToDashboard')}
            </Button>
            <Button tone="text" onNight size="sm" onClick={() => window.close()}>
              {t('auth.closePage')}
            </Button>
          </div>
        </div>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen controls={<LocaleSwitcher variant="glass" />}>
      <div className="text-center">
        <BrandRing className="mx-auto w-24 sm:w-28" />
        <h1 className="mt-5 font-display text-[2.25rem] font-bold leading-[1.08] tracking-tight">
          {t('auth.title')}
        </h1>
        <p className="mt-3 text-[17px] leading-relaxed text-mist-2">{authState.message}</p>
      </div>

      <div className="mt-7">
        <p className="mb-3 text-center text-base text-mist-2">{t('auth.chooseMethod')}</p>
        <LoginButton />
      </div>

      <p className="mt-6 flex items-start justify-center gap-2 text-start text-[15px] leading-relaxed text-mist-2">
        <ShieldCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
        <span>{t('auth.poweredByZkLogin')}</span>
      </p>
    </AuthScreen>
  );
}
