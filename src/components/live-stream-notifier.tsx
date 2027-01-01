'use client';

import { useEffect, useRef } from 'react';
import { useToast } from '@/components/ui/toast';
import { useBootcamperData } from './bootcamper-data-context';

/** Shows a toast when a bootcamper in the current list goes live. */
export function LiveStreamNotifier() {
  const { bootcampers, isLoading, listType } = useBootcamperData();
  const { toast } = useToast();
  const previousLive = useRef<{ listType: 'default' | 'user'; ids: Set<string> } | null>(null);

  useEffect(() => {
    if (isLoading) return;
    const nowLive = bootcampers.filter((player) => player.twitchStreams[0]?.live);
    if (previousLive.current?.listType === listType) {
      for (const player of nowLive) {
        if (previousLive.current.ids.has(player.id)) continue;
        toast({
          title: `${player.name || player.summonerName} is live`,
          description: player.twitchStreams[0]?.title || 'Streaming on Twitch',
          href: player.twitchLogin ? `https://www.twitch.tv/${player.twitchLogin}` : undefined,
          duration: 8000,
        });
      }
    }
    previousLive.current = { listType, ids: new Set(nowLive.map((player) => player.id)) };
  }, [bootcampers, isLoading, listType, toast]);

  return null;
}
