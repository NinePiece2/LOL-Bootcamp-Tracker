import { NextRequest, NextResponse } from 'next/server';
import { rankStore } from '@/lib/db';
import { auth } from '@/lib/auth';
import sharp from 'sharp';

// Cache for compressed images
const imageCache = new Map<string, string>();

/**
 * Compress and cache Twitch profile image
 */
async function compressProfileImage(imageBuffer: Uint8Array, bootcamperId: string): Promise<string | null> {
  try {
    // Check cache first
    if (imageCache.has(bootcamperId)) {
      return imageCache.get(bootcamperId)!;
    }

    // Compress image to 64x64 WebP with quality 80
    const compressedBuffer = await sharp(Buffer.from(imageBuffer))
      .resize(64, 64, { fit: 'cover' })
      .webp({ quality: 80 })
      .toBuffer();

    const base64 = compressedBuffer.toString('base64');
    
    // Cache the result (limit cache to 100 entries to prevent memory leak)
    if (imageCache.size >= 100) {
      // Remove the first (oldest) entry
      for (const key of imageCache.keys()) {
        imageCache.delete(key);
        break;
      }
    }
    imageCache.set(bootcamperId, base64);
    
    return base64;
  } catch (error) {
    console.error(`Error compressing image for bootcamper ${bootcamperId}:`, error);
    return null;
  }
}

type RankRow = Awaited<ReturnType<typeof rankStore.findDefaults>>[number];

function rankData(
  tier: string | null,
  rank: string | null,
  leaguePoints: number | null,
  ladderPosition: number | null,
  wins = 0,
  losses = 0,
) {
  if (!tier || rank === null || leaguePoints === null) return null;
  const games = wins + losses;
  return { tier, rank, leaguePoints, ladderPosition, wins, losses, winRate: games > 0 ? (wins / games) * 100 : 0 };
}

async function toEntry(row: RankRow, liveStreamers: Set<string>) {
  return {
    id: row.id, // account id; one leaderboard row per account
    bootcamperId: row.bootcamperId,
    summonerName: row.summonerName,
    name: row.name || null,
    riotId: row.riotId,
    region: row.region,
    role: row.role,
    status: row.status,
    twitchIsLive: liveStreamers.has(row.bootcamperId),
    twitchLogin: row.twitchLogin,
    twitchProfileImage: row.twitchProfileImage
      ? await compressProfileImage(row.twitchProfileImage, row.bootcamperId)
      : null,
    gamesPlayed: row.gamesPlayed,
    soloQueue: rankData(
      row.currentSoloTier, row.currentSoloRank, row.currentSoloLP, row.currentSoloLadderPosition,
      row.currentSoloWins ?? 0, row.currentSoloLosses ?? 0,
    ),
    flexQueue: rankData(
      row.currentFlexTier, row.currentFlexRank, row.currentFlexLP, row.currentFlexLadderPosition,
      row.currentFlexWins ?? 0, row.currentFlexLosses ?? 0,
    ),
    // Fall back to the flex peak if there is no solo peak.
    peakRank: rankData(row.peakSoloTier, row.peakSoloRank, row.peakSoloLP, row.peakSoloLadderPosition)
      ?? rankData(row.peakFlexTier, row.peakFlexRank, row.peakFlexLP, row.peakFlexLadderPosition),
  };
}

/**
 * GET /api/bootcampers/ranks
 * Fetch current rank data for every bootcamper account (updated by worker)
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const { searchParams } = new URL(request.url);
    const listType = searchParams.get('listType');
    if (listType && listType !== 'default' && listType !== 'user') {
      return NextResponse.json({ error: 'Invalid list type' }, { status: 400 });
    }

    const [rows, liveStreamers] = await Promise.all([
      session?.user && listType === 'user'
        ? rankStore.findForUser(session.user.id)
        : rankStore.findDefaults(new Date()),
      rankStore.findLiveStreamerIds(),
    ]);

    return NextResponse.json(await Promise.all(rows.map((row) => toEntry(row, liveStreamers))));
  } catch (error) {
    console.error('Error fetching ranks:', error);
    return NextResponse.json(
      { error: 'Failed to fetch ranks' },
      { status: 500 }
    );
  }
}
