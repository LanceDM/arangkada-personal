import { useNavigate } from 'react-router-dom';
import { BarChart3, Gauge, LogOut, User } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import ThemeToggle from './ThemeToggle';
import { accountLabel, signOut, useAuthModal, useAuthSession } from '@/features/auth';
import { useText } from '@/shared/i18n/useText';
import { headerMessages as m } from './messages';

const Header = () => {
  const navigate = useNavigate();
  const { isLoggedIn, profile, loading, user, studyAccount } = useAuthSession();
  const { open } = useAuthModal();
  const t = useText();

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-6 h-16 bg-background/80 backdrop-blur border-b border-border">

      {/* Logo */}
      <button onClick={() => navigate('/')} className="flex items-center gap-2">
        <Gauge className="w-5 h-5 text-primary" />
        <span className="font-display text-lg font-bold tracking-wider">
          ARANG<span className="text-primary">KADA</span>
        </span>
      </button>

      {/* Right side */}
      <div className="flex items-center gap-2">
        <ThemeToggle />

        {/* Show skeleton while Firebase resolves auth state */}
        {loading ? (
          <div className="w-24 h-8 rounded-lg bg-muted animate-pulse" />

        ) : isLoggedIn ? (
          /* ── LOGGED IN STATE ── */
          <div className="flex items-center gap-2">
            {/* The learner's own progress report, open to every signed-in account, study ones included. */}
            <Button variant="ghost" size="sm" onClick={() => navigate('/play/progress')} className="text-muted-foreground hover:text-foreground" aria-label="My progress">
              <BarChart3 className="w-4 h-4 sm:mr-1" />
              <span className="hidden sm:inline">Progress</span>
            </Button>
            {/* USER BUTTON: the profile, or Settings for a study account (StudyGate keeps it off /profile) */}
            <button
              onClick={() => navigate(studyAccount ? '/settings' : '/profile')}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-muted/50 border border-border hover:border-primary/40 hover:bg-muted/70 transition"
            >
              <User className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-sm font-medium max-w-[120px] truncate">
                {accountLabel(user?.email, profile?.username) ?? t(m.driver)}
              </span>
            </button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="text-muted-foreground hover:text-foreground"
            >
              <LogOut className="w-4 h-4 mr-1" />
              {t(m.signOut)}
            </Button>
          </div>
        ) : (
          /* ── LOGGED OUT STATE ── */
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => open({ defaultView: 'login' })}
            >
              {t(m.logIn)}
            </Button>
            <Button
              size="sm"
              className="bg-primary text-primary-foreground font-bold"
              onClick={() => open({ defaultView: 'register' })}
            >
              {t(m.signUp)}
            </Button>
          </div>
        )}
      </div>
    </header>
  );
};

export default Header;