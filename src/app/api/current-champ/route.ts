import { NextResponse } from 'next/server';
import { currentGameStore } from '@/lib/db';
import { getChampionNameById } from '@/lib/utils';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const accountId = url.searchParams.get('accountId');
    const bootcamperId = url.searchParams.get('bootcamperId');
    const puuid = url.searchParams.get('puuid');

    if (!accountId && !bootcamperId && !puuid) {
      return NextResponse.json({ error: 'accountId, bootcamperId or puuid required' }, { status: 400 });
    }

    type Participant = {
      puuid?: string;
      championId?: number;
      championName?: string;
      summonerName?: string;
    };

    const gameRecord = await currentGameStore.findActiveGame({ accountId, bootcamperId, puuid });

    if (!gameRecord?.matchData) {
      return NextResponse.json({ championId: null, championName: null });
    }

    const { participants } = gameRecord.matchData as { participants?: Participant[] };
    const participant = participants?.find((p) => p.puuid === gameRecord.puuid)
      ?? participants?.find((p) => p.summonerName === gameRecord.summonerName);

    if (!participant) return NextResponse.json({ championId: null, championName: null });

    // Convert championId to championName if we have the ID but not the name
    let championName = participant.championName ?? null;
    if (!championName && participant.championId) {
      championName = await getChampionNameById(participant.championId);
    }

    return NextResponse.json({ championId: participant.championId ?? null, championName });
  } catch (err) {
    console.error('Error in current-champ route', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
