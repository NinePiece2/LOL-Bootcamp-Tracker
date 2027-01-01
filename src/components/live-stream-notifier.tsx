'use client';

import { useEffect } from 'react';
import { useSession } from '@/lib/auth-client';
import { useListPreference } from '@/lib/use-list-preference';
import { useToast } from '@/components/ui/toast';

interface Streamer {
  id: string;
  name?: string | null;
  summonerName: string;
  twitchLogin: string | null;
  twitchStreams?: Array<{ live: boolean; title: string | null }>;
}

const POLL_MS = 30_000;

/** Shows a toast when a bootcamper in the current list goes live. */
export function LiveStreamNotifier() {
  const { data: session, status } = useSession();
  const [currentList] = useListPreference(session?.user?.isAdmin);
  const listType = session?.user ? currentList : 'default';
  const { toast } = useToast();

  useEffect(() => {
    if (status === 'loading') return;
    let cancelled = false;
    // Unset until the first response, so people already live aren't announced.
    let live: Set<string> | null = null;

    const poll = async () => {
      try {
        const response = await fetch(`/api/bootcampers?listType=${listType}`);
        if (!response.ok) return;
        const players: Streamer[] = await response.json();
        if (cancelled) return;

        const nowLive = players.filter((player) => player.twitchStreams?.[0]?.live);
        for (const player of nowLive) {
          if (!live || live.has(player.id)) continue;
          toast({
            title: `${player.name || player.summonerName} is live`,
            description: player.twitchStreams?.[0]?.title || 'Streaming on Twitch',
            href: player.twitchLogin ? `https://www.twitch.tv/${player.twitchLogin}` : undefined,
            duration: 8000,
          });
        }
        live = new Set(nowLive.map((player) => player.id));
      } catch (error) {
        console.error('Failed to check for live streams:', error);
      }
    };

    poll();
    const interval = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [status, listType, toast]);

  return null;
}
