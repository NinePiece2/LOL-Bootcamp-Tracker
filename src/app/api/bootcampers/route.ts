import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { bootcamperStore, rosterStore } from '@/lib/db';
import { getRiotClient } from '@/lib/riot-api';
import { getTwitchClient } from '@/lib/twitch-api';
import { RiotRegion } from '@/lib/types';
import { auth } from '@/lib/auth';
import { isMissingAssociationTable, serializeBootcamperImage } from '@/lib/drizzle/bootcamper';

function isDuplicateAssociation(error: unknown) {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) return false;
  const cause = error.cause;
  return 'code' in cause && cause.code === '23505'
    && 'constraint' in cause && cause.constraint === 'user_bootcampers_user_id_bootcamper_id_key';
}

const createBootcamperSchema = z.object({
  name: z.string().optional(),
  summonerName: z.string().optional(), // Made optional for default bootcamper selection
  region: z.string().optional(), // Made optional for default bootcamper selection
  twitchLogin: z.string().optional(),
  role: z.enum(['pro', 'streamer', 'rookie']).optional(),
  startDate: z.string().or(z.date()),
  plannedEndDate: z.string().or(z.date()),
  listType: z.enum(['default', 'user']).optional(),
  defaultBootcamperId: z.string().optional(), // For selecting from default list
}).refine((data) => {
  // Either defaultBootcamperId OR summonerName+region must be provided
  return data.defaultBootcamperId || (data.summonerName && data.region);
}, {
  message: "Either defaultBootcamperId or summonerName+region must be provided"
});

export async function POST(request: NextRequest) {
  try {
    // Check authentication
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const data = createBootcamperSchema.parse(body);

    // If defaultBootcamperId is provided, user is selecting from default list
    if (data.defaultBootcamperId) {
      console.log('Creating user association to default bootcamper:', data.defaultBootcamperId);

      // Fetch the default bootcamper (canonical)
      const defaultBootcamper = await bootcamperStore.find(data.defaultBootcamperId);

      if (!defaultBootcamper || !defaultBootcamper.isDefault) {
        return NextResponse.json({ error: 'Default bootcamper not found' }, { status: 404 });
      }

      // Try to create an association via user_bootcampers. If the table doesn't exist yet
      // (migration not applied), fall back to the legacy behavior of creating a duplicated bootcamper row
      try {
        // Prevent duplicate association
        const existingAssoc = await bootcamperStore.findAssociationByUserAndPlayer(
          session.user.id, defaultBootcamper.id,
        );

        if (existingAssoc) {
          return NextResponse.json({ error: 'This bootcamper is already in your list' }, { status: 400 });
        }

        const assoc = await bootcamperStore.createAssociation({
            userId: session.user.id,
            bootcamperId: defaultBootcamper.id,
            nameOverride: data.name || null,
            startDate: new Date(data.startDate),
            plannedEndDate: new Date(data.plannedEndDate),
        });

        // Return canonical bootcamper data augmented with association details for frontend
        const responseObj = {
          ...defaultBootcamper,
          name: assoc.nameOverride || defaultBootcamper.name,
          startDate: assoc.startDate instanceof Date ? assoc.startDate.toISOString() : new Date(assoc.startDate).toISOString(),
          plannedEndDate: assoc.plannedEndDate ? (assoc.plannedEndDate instanceof Date ? assoc.plannedEndDate.toISOString() : new Date(assoc.plannedEndDate).toISOString()) : null,
          isDefault: false,
          userId: session.user.id,
          userAssociationId: assoc.id,
          linkedToDefaultId: defaultBootcamper.id,
        };

        return NextResponse.json(serializeBootcamperImage(responseObj), { status: 201 });
      } catch (err: unknown) {
        if (isDuplicateAssociation(err)) {
          return NextResponse.json({ error: 'This bootcamper is already in your list' }, { status: 400 });
        }
        if (isMissingAssociationTable(err)) {
          // Fallback: create a user-specific bootcamper row (legacy behavior)
          const userReference = await bootcamperStore.create({
              name: data.name || defaultBootcamper.name,
              summonerName: defaultBootcamper.summonerName,
              summonerId: defaultBootcamper.summonerId,
              puuid: defaultBootcamper.puuid,
              region: defaultBootcamper.region,
              riotId: defaultBootcamper.riotId,
              twitchLogin: defaultBootcamper.twitchLogin,
              twitchUserId: defaultBootcamper.twitchUserId,
              twitchProfileImage: defaultBootcamper.twitchProfileImage,
              role: defaultBootcamper.role, // Use default role, don't allow override
              startDate: new Date(data.startDate),
              plannedEndDate: new Date(data.plannedEndDate),
              status: defaultBootcamper.status, // Sync status with default
              isDefault: false,
              userId: session.user.id,
              linkedToDefaultId: defaultBootcamper.id, // Link to avoid duplicate workers
              // Copy current rank data
              currentSoloTier: defaultBootcamper.currentSoloTier,
              currentSoloRank: defaultBootcamper.currentSoloRank,
              currentSoloLP: defaultBootcamper.currentSoloLP,
              currentSoloWins: defaultBootcamper.currentSoloWins,
              currentSoloLosses: defaultBootcamper.currentSoloLosses,
              currentFlexTier: defaultBootcamper.currentFlexTier,
              currentFlexRank: defaultBootcamper.currentFlexRank,
              currentFlexLP: defaultBootcamper.currentFlexLP,
              currentFlexWins: defaultBootcamper.currentFlexWins,
              currentFlexLosses: defaultBootcamper.currentFlexLosses,
              rankUpdatedAt: defaultBootcamper.rankUpdatedAt,
              // Copy peak rank data
              peakSoloTier: defaultBootcamper.peakSoloTier,
              peakSoloRank: defaultBootcamper.peakSoloRank,
              peakSoloLP: defaultBootcamper.peakSoloLP,
              peakFlexTier: defaultBootcamper.peakFlexTier,
              peakFlexRank: defaultBootcamper.peakFlexRank,
              peakFlexLP: defaultBootcamper.peakFlexLP,
              peakUpdatedAt: defaultBootcamper.peakUpdatedAt,
          });

          console.log(`✅ Created user reference to default bootcamper (legacy fallback): ${userReference.summonerName}`);
          console.log(`   Linked ID: ${defaultBootcamper.id} → User bootcamper ID: ${userReference.id}`);

          return NextResponse.json(serializeBootcamperImage(userReference), { status: 201 });
        }

        throw err;
      }
    }

    // Rest of the existing code for creating new bootcampers...
    // (The rest remains the same)
    
    // Rest of the code for creating new bootcampers (when not selecting from default list)
    // Fetch summoner info from Riot API
    const riotClient = getRiotClient();
    let summoner;
    let riotId: string | null = null;
    let summonerName: string;

    try {
      // Only use Riot ID format (gameName#tagLine)
      summoner = await riotClient.getSummonerByRiotId(
        data.region as RiotRegion,
        data.summonerName!
      );
      console.log('✅ Used Riot ID format successfully');
      console.log('Summoner data:', summoner);

      // Store the full Riot ID with tag
      riotId = data.summonerName!.includes('#') 
        ? data.summonerName! 
        : `${data.summonerName!}#${(data.region as string).toUpperCase()}`;

      // Extract summoner name from Riot ID or use API response
      summonerName = summoner.name || (riotId.includes('#') ? riotId.split('#')[0] : riotId);
    } catch (error) {
      // If Riot ID lookup fails, return error
      console.error('Failed to fetch summoner by Riot ID:', error);
      return NextResponse.json(
        { error: 'Failed to fetch summoner by Riot ID. Please use the correct format (gameName#tagLine).' },
        { status: 400 }
      );
    }

  let twitchUserId: string | undefined;
  let twitchProfileImage: Buffer | undefined;
    if (data.twitchLogin) {
      const twitchClient = getTwitchClient();
      const twitchUser = await twitchClient.getUserByLogin(data.twitchLogin);
      if (twitchUser) {
        twitchUserId = twitchUser.id;

        // Fetch and store profile image
        if (twitchUser.profile_image_url) {
          try {
            const imageResponse = await fetch(twitchUser.profile_image_url);
            if (imageResponse.ok) {
              const arrayBuffer = await imageResponse.arrayBuffer();
              twitchProfileImage = Buffer.from(arrayBuffer);
              console.log('✅ Downloaded Twitch profile image');
            }
          } catch (error) {
            console.error('Failed to download Twitch profile image:', error);
          }
        }
      }
    }

    // Check if this bootcamper already exists in the default list
    const existingDefaultBootcamper = await bootcamperStore.findDefaultByPuuid(summoner.puuid);

    if (existingDefaultBootcamper && !session.user.isAdmin) {
      // User is trying to add someone who's already in the default list
      // Create a reference to the default bootcamper instead (no duplicate workers)
      console.log(`📌 Found existing default bootcamper: ${existingDefaultBootcamper.summonerName}`);

      const userReference = await bootcamperStore.create({
          name: data.name || existingDefaultBootcamper.name,
          summonerName: existingDefaultBootcamper.summonerName,
          summonerId: existingDefaultBootcamper.summonerId,
          puuid: existingDefaultBootcamper.puuid,
          region: existingDefaultBootcamper.region,
          riotId: existingDefaultBootcamper.riotId,
          twitchLogin: existingDefaultBootcamper.twitchLogin,
          twitchUserId: existingDefaultBootcamper.twitchUserId,
          twitchProfileImage: existingDefaultBootcamper.twitchProfileImage,
          role: data.role || existingDefaultBootcamper.role,
          startDate: new Date(data.startDate),
          plannedEndDate: new Date(data.plannedEndDate),
          status: existingDefaultBootcamper.status, // Sync status with default
          isDefault: false,
          userId: session.user.id,
          linkedToDefaultId: existingDefaultBootcamper.id, // Link to avoid duplicate workers
          // Copy current rank data
          currentSoloTier: existingDefaultBootcamper.currentSoloTier,
          currentSoloRank: existingDefaultBootcamper.currentSoloRank,
          currentSoloLP: existingDefaultBootcamper.currentSoloLP,
          currentSoloWins: existingDefaultBootcamper.currentSoloWins,
          currentSoloLosses: existingDefaultBootcamper.currentSoloLosses,
          currentFlexTier: existingDefaultBootcamper.currentFlexTier,
          currentFlexRank: existingDefaultBootcamper.currentFlexRank,
          currentFlexLP: existingDefaultBootcamper.currentFlexLP,
          currentFlexWins: existingDefaultBootcamper.currentFlexWins,
          currentFlexLosses: existingDefaultBootcamper.currentFlexLosses,
          rankUpdatedAt: existingDefaultBootcamper.rankUpdatedAt,
          // Copy peak rank data
          peakSoloTier: existingDefaultBootcamper.peakSoloTier,
          peakSoloRank: existingDefaultBootcamper.peakSoloRank,
          peakSoloLP: existingDefaultBootcamper.peakSoloLP,
          peakFlexTier: existingDefaultBootcamper.peakFlexTier,
          peakFlexRank: existingDefaultBootcamper.peakFlexRank,
          peakFlexLP: existingDefaultBootcamper.peakFlexLP,
          peakUpdatedAt: existingDefaultBootcamper.peakUpdatedAt,
      });

      console.log(`✅ Created user reference to default bootcamper (no duplicate workers): ${userReference.summonerName}`);
      console.log(`   Linked ID: ${existingDefaultBootcamper.id} → User bootcamper ID: ${userReference.id}`);

      return NextResponse.json(serializeBootcamperImage(userReference), { status: 201 });
    }

    // Create bootcamper in database
    // Determine if this should be a default bootcamper based on user permissions and listType
    console.log('Creating bootcamper - listType:', data.listType);
    console.log('User is admin:', session.user.isAdmin);

    let isDefaultBootcamper = false;
    const userId = session.user.id;

    if (session.user.isAdmin) {
      // Admins can create default bootcampers or personal ones based on listType
      if (data.listType === 'default') {
        isDefaultBootcamper = true;
        // For default bootcampers, we still track which admin created them
        // but they appear in the default list
      } else {
        // Admin creating a personal bootcamper
        isDefaultBootcamper = false;
      }
    } else {
      // Regular users can only create personal bootcampers
      isDefaultBootcamper = false;
      // Ignore listType for regular users - they can only create personal bootcampers
    }

    console.log('Final bootcamper settings:', { 
      isDefaultBootcamper, 
      userId, 
      requestedListType: data.listType 
    });

    const bootcamperData = {
      riotId,
      summonerName,
      summonerId: summoner.id || null,
      puuid: summoner.puuid,
      region: data.region!,
      twitchLogin: data.twitchLogin,
      twitchUserId,
      twitchProfileImage,
      role: data.role,
      name: data.name || null,
      startDate: new Date(data.startDate),
      plannedEndDate: new Date(data.plannedEndDate),
      userId: userId, // Link to user
      isDefault: isDefaultBootcamper, // Set based on permissions and listType
    };

    const bootcamper = await bootcamperStore.create(bootcamperData);

    console.log('Created bootcamper:', { 
      id: bootcamper.id, 
      isDefaultFromData: isDefaultBootcamper, 
      userIdFromData: userId 
    });

    // Note: Worker jobs will be automatically added by the periodic sync in the worker process
    // This happens within 10 seconds of creation, then checks every 2 minutes
    console.log(`✅ Bootcamper created. Worker process will pick it up within 10 seconds.`);

    return NextResponse.json(serializeBootcamperImage(bootcamper), { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid request data', details: error.issues },
        { status: 400 }
      );
    }

    console.error('Error creating bootcamper:', error);
    return NextResponse.json(
      { error: 'Failed to create bootcamper' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const { searchParams } = new URL(request.url);
    const listType = searchParams.get('listType');
    if (listType && listType !== 'default' && listType !== 'user') {
      return NextResponse.json({ error: 'Invalid list type' }, { status: 400 });
    }

    if (session?.user && listType === 'user') {
      try {
        return NextResponse.json(await rosterStore.findForUser(session.user.id));
      } catch (error) {
        if (!isMissingAssociationTable(error)) throw error;
        console.warn('user_bootcampers table not found, falling back to legacy user bootcamper query');
        return NextResponse.json(await rosterStore.findLegacyForUser(session.user.id));
      }
    }

    return NextResponse.json(await rosterStore.findDefaults({
      status: searchParams.get('status'),
      role: searchParams.get('role'),
      region: searchParams.get('region'),
    }));
  } catch (error) {
    console.error('Error fetching bootcampers:', error);
    return NextResponse.json({ error: 'Failed to fetch bootcampers' }, { status: 500 });
  }
}
