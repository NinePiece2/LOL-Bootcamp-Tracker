import { NextResponse } from 'next/server';
import { currentGameStore } from '@/lib/db';
import { getChampionNameById } from '@/lib/utils';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const bootcamperId = url.searchParams.get('bootcamperId');
    const puuid = url.searchParams.get('puuid');

    if (!bootcamperId && !puuid) {
      return NextResponse.json({ error: 'bootcamperId or puuid required' }, { status: 400 });
    }

    // Find latest in-progress game for given bootcamperId or by puuid
    type Participant = {
      puuid?: string;
      championId?: number;
      championName?: string;
      summonerName?: string;
    };

    let gameRecord = null;

    if (bootcamperId) {
      // First try to get game directly
      gameRecord = await currentGameStore.findActiveGame(bootcamperId);
      
      // If no game found and this might be a user reference, check linked default bootcamper
      if (!gameRecord) {
        const bootcamper = await currentGameStore.findBootcamperById(bootcamperId);
        
        if (bootcamper?.linkedToDefaultId) {
          gameRecord = await currentGameStore.findActiveGame(bootcamper.linkedToDefaultId);
        }
      }
    } else if (puuid) {
      // Resolve bootcamper by puuid and query by bootcamperId
      const bc = await currentGameStore.findBootcamperByPuuid(puuid);
      if (bc) {
        gameRecord = await currentGameStore.findActiveGame(bc.id);
        
        if (!gameRecord && bc.linkedToDefaultId) {
          gameRecord = await currentGameStore.findActiveGame(bc.linkedToDefaultId);
        }
      }
    }

    if (!gameRecord || !gameRecord.matchData) {
      return NextResponse.json({ championId: null, championName: null });
    }

    const matchData = gameRecord.matchData as { participants?: Participant[] };

    // Try to find participant by puuid if provided, otherwise try to match using bootcamperId -> puuid
    let participant: Participant | undefined;
    if (puuid && matchData.participants) {
      participant = matchData.participants.find((p) => p.puuid === puuid);
    }

    if (!participant && bootcamperId && matchData.participants) {
      const bc = await currentGameStore.findBootcamperById(bootcamperId);
      if (bc) participant = matchData.participants.find((p) => p.puuid === bc.puuid || p.summonerName === bc.summonerName);
    }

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
