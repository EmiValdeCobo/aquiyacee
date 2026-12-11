'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { hasSupabaseEnv } from '@/lib/supabase/env';

const CLAIM_TICKET_KEY = 'aquiyace.claim_ticket';

/** Refresh linked anonymous users and redeem the one-time claim after OAuth returns. */
export function GitHubAccountSync() {
  const t = useTranslations('Auth');
  const router = useRouter();
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    let active = true;

    async function syncAccount() {
      const supabase = createClient();
      const { data: { user }, error } = await supabase.auth.getUser();
      if (!active || error || !user?.identities?.some((identity) => identity.provider === 'github')) return;

      let refreshPage = false;
      if (user.is_anonymous) {
        const { error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError || !active) return;
        refreshPage = true;
      } else {
        const ticket = window.sessionStorage.getItem(CLAIM_TICKET_KEY);
        if (ticket) {
          const { error: claimError } = await supabase.rpc('redeem_claim_ticket', { p_ticket: ticket });
          window.sessionStorage.removeItem(CLAIM_TICKET_KEY);
          if (!claimError) refreshPage = true;
          else setMessage(t('claimFailed'));
        }
      }

      const { error: verificationError } = await supabase.rpc('sync_github_verification');
      if (!verificationError) refreshPage = true;
      if (active && refreshPage) router.refresh();
    }

    void syncAccount();
    return () => { active = false; };
  }, [router, t]);

  return message ? <p className="reaction-message" role="status">{message}</p> : null;
}

export function GitHubAuthButton({ nextPath = '/me' }: { nextPath?: string }) {
  const t = useTranslations('Auth');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function signIn() {
    if (!hasSupabaseEnv() || busy) return;
    setBusy(true);
    setMessage('');
    const supabase = createClient();
    const safeNextPath = nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.startsWith('/\\')
      ? nextPath
      : '/me';
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNextPath)}`;

    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      if (session?.user.is_anonymous) {
        const { error } = await supabase.auth.linkIdentity({
          provider: 'github',
          options: { redirectTo },
        });
        if (!error) return;
        if (error.code !== 'identity_already_exists') throw error;

        const { data: ticket, error: ticketError } = await supabase.rpc('create_claim_ticket');
        if (ticketError || !ticket) throw ticketError ?? new Error('claim_ticket_unavailable');
        window.sessionStorage.setItem(CLAIM_TICKET_KEY, ticket);
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
        if (signOutError) throw signOutError;
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo },
      });
      if (error) throw error;
    } catch {
      setMessage(t('signInFailed'));
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className="btn" onClick={() => void signIn()} disabled={busy}>
        {busy ? t('working') : t('signIn')}
      </button>
      <p className="reaction-message" role="status">{message}</p>
    </div>
  );
}

/** End only this browser's GitHub session. */
export function GitHubSignOutButton() {
  const t = useTranslations('Auth');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setMessage('');

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      window.sessionStorage.removeItem(CLAIM_TICKET_KEY);
      // Supabase clears the local session before attempting remote token revocation.
      // Refresh even if that best-effort request returns an error.
      router.refresh();
      if (error) return;
    } catch {
      setMessage(t('signOutFailed'));
      setBusy(false);
    }
  }

  return (
    <div className="my-account-signout">
      <button type="button" className="btn" onClick={() => void signOut()} disabled={busy}>
        {busy ? t('signingOut') : t('signOut')}
      </button>
      {message && <p className="reaction-message" role="status">{message}</p>}
    </div>
  );
}
