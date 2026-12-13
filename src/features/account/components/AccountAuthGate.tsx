import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { KeyRound, Mail, Sparkles } from 'lucide-react';
import { Button, Input } from '@/design-system';
import { useToast } from '@/app/providers';
import {
  signInWithEmailOtp,
  signInWithPassword,
  signUpWithPassword,
} from '@/services/accountService';

export function AccountAuthGate() {
  const { showToast } = useToast();
  const [authMode, setAuthMode] = useState<'otp' | 'password' | 'signup'>('otp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);

  const otpMutation = useMutation({
    mutationFn: () => signInWithEmailOtp(email, fullName),
    onSuccess: () => {
      setOtpSentTo(email.trim().toLowerCase());
      showToast({
        title: 'Magic sign-in link sent',
        description: 'Check your inbox to open your Giftology hub.',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not send magic link',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const passwordMutation = useMutation({
    mutationFn: () =>
      authMode === 'signup'
        ? signUpWithPassword(email, password, fullName)
        : signInWithPassword(email, password).then(() => ({
            needsEmailConfirmation: false,
          })),
    onSuccess: (res) => {
      if (res.needsEmailConfirmation) {
        setOtpSentTo(email.trim().toLowerCase());
        showToast({
          title: 'Confirm your email',
          description: 'We sent a verification link to activate your account.',
          variant: 'success',
        });
      } else {
        showToast({
          title: 'Welcome back to Giftology',
          variant: 'success',
        });
      }
    },
    onError: (err: Error) => {
      showToast({
        title: 'Authentication failed',
        description: err.message,
        variant: 'error',
      });
    },
  });

  return (
    <section className="mx-auto flex min-h-[calc(100dvh-14rem)] max-w-md items-center justify-center px-4 py-12">
      <div className="w-full rounded-sm border border-hairline bg-surface p-6 sm:p-8 space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F8ECE8] text-brand">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Giftology Account
          </p>
          <h1 className="font-serif text-2xl font-medium text-ink sm:text-3xl">
            Your Gifting Concierge Hub
          </h1>
          <p className="text-sm text-muted">
            Track orders, manage saved recipient addresses, view loyalty points, and set occasion reminders.
          </p>
        </div>

        {/* Auth Mode Switcher */}
        <div className="grid grid-cols-3 gap-1.5 rounded-sm bg-subtle p-1">
          {[
            { id: 'otp', label: 'Magic Link' },
            { id: 'password', label: 'Password' },
            { id: 'signup', label: 'New Account' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setOtpSentTo(null);
                setAuthMode(tab.id as typeof authMode);
              }}
              className={[
                'min-h-[40px] rounded-sm px-2 text-xs font-medium transition-colors',
                authMode === tab.id
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-muted hover:text-ink',
              ].join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {otpSentTo ? (
          <div className="rounded-sm border border-trust/35 bg-[#EBF2EF] p-4 space-y-2 text-sm text-trust">
            <p className="font-semibold">Check your inbox ({otpSentTo})</p>
            <p className="text-xs leading-relaxed text-ink">
              Tap the 1-click sign-in link in your email to unlock your Giftology account.
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setOtpSentTo(null)}
            >
              Use a different email
            </Button>
          </div>
        ) : authMode === 'otp' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              otpMutation.mutate();
            }}
            className="space-y-4"
          >
            <Input
              type="email"
              label="Email Address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
            <Button
              type="submit"
              variant="primary"
              fullWidth
              isLoading={otpMutation.isPending}
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              <span>Send 1-Tap Sign-In Link</span>
            </Button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              passwordMutation.mutate();
            }}
            className="space-y-4"
          >
            {authMode === 'signup' && (
              <Input
                label="Full Name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                required
              />
            )}
            <Input
              type="email"
              label="Email Address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
            <Input
              type="password"
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              minLength={6}
              required
            />
            <Button
              type="submit"
              variant="primary"
              fullWidth
              isLoading={passwordMutation.isPending}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>{authMode === 'signup' ? 'Create Account' : 'Sign In'}</span>
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
