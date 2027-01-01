'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useSession } from '@/lib/auth-client';
import { motion, useReducedMotion } from 'framer-motion';
import { LayoutDashboard, Trophy, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { UserMenu } from './user-menu';
import { LoginDialog } from './login-dialog';
import { RegisterDialog } from './register-dialog';
import { Button } from './ui/button';
import { Hint } from './ui/tooltip';

const links = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, hint: 'Live streams and games' },
  { href: '/roster', label: 'Roster', icon: Users, requiresAuth: true, hint: 'Manage bootcampers and their accounts' },
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy, hint: 'Ranks and win rates for every account' },
];

export function PrimaryNavigationLinks({
  pathname,
  authenticated,
  location,
}: {
  pathname: string | null;
  authenticated: boolean;
  location: 'desktop' | 'mobile';
}) {
  const reduceMotion = useReducedMotion();
  const visibleLinks = links.filter(link => !link.requiresAuth || authenticated);
  return visibleLinks.map((link) => {
    const active = pathname === link.href;
    const Icon = link.icon;
    return (
      <Hint key={link.href} label={link.hint} side="bottom">
        <Link
          href={link.href}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'relative flex items-center justify-center gap-2 rounded-lg px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 sm:px-3',
            location === 'mobile' && 'flex-1',
            active ? 'bg-gray-800/60 text-white' : 'text-gray-400 hover:bg-gray-800/40 hover:text-white',
          )}
        >
          <Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[400px]:block" />
          <span>{link.label}</span>
          {active && (
            <motion.span
              aria-hidden="true"
              layoutId={reduceMotion ? undefined : `navigation-indicator-${location}`}
              initial={false}
              transition={{ duration: reduceMotion ? 0 : 0.2 }}
              className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-emerald-400"
            />
          )}
        </Link>
      </Hint>
    );
  });
}

export function Navigation() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [showLogin, setShowLogin] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const handleSwitchToRegister = () => {
    setShowLogin(false);
    setShowRegister(true);
  };

  const handleSwitchToLogin = () => {
    setShowRegister(false);
    setShowLogin(true);
  };

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-gray-800/50 bg-black/80 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between">
            <div className="flex items-center gap-8">
              <Link href="/" className="flex items-center gap-2 text-white hover:text-gray-200 transition-colors">
                <div className="h-8 w-8 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-400 flex items-center justify-center">
                  <span className="text-xs font-bold text-black">TKR</span>
                </div>
                <span className="hidden text-lg font-semibold tracking-tight min-[380px]:inline">
                  LoL Bootcamp
                </span>
                <span className="sr-only min-[380px]:hidden">LoL Bootcamp</span>
              </Link>
              <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
                <PrimaryNavigationLinks pathname={pathname} authenticated={!!session?.user} location="desktop" />
              </nav>
            </div>
            <div className="flex items-center gap-4">
              {session?.user ? (
                <UserMenu user={session.user} />
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => setShowLogin(true)}
                    className="text-gray-300 hover:text-white hover:bg-gray-800"
                  >
                    Sign In
                  </Button>
                  <Button
                    onClick={() => setShowRegister(true)}
                    className="bg-purple-600 hover:bg-purple-700 text-white"
                  >
                    Sign Up
                  </Button>
                </div>
              )}
            </div>
          </div>
          <nav aria-label="Primary navigation" className="flex items-center gap-1 pb-2 md:hidden">
            <PrimaryNavigationLinks pathname={pathname} authenticated={!!session?.user} location="mobile" />
          </nav>
        </div>
      </header>

      <LoginDialog
        open={showLogin}
        onOpenChange={setShowLogin}
        onSwitchToRegister={handleSwitchToRegister}
      />
      <RegisterDialog
        open={showRegister}
        onOpenChange={setShowRegister}
        onSwitchToLogin={handleSwitchToLogin}
      />
    </>
  );
}
