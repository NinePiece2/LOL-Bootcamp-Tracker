import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { bootcamperStore, rosterStore } from '@/lib/db';
import { getTwitchClient } from '@/lib/twitch-api';
import { auth } from '@/lib/auth';
import { accountInputSchema, accountNotFound, lookupRiotAccount } from '@/lib/accounts';

function isDuplicateAssociation(error: unknown) {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) return false;
  const cause = error.cause;
  return 'code' in cause && cause.code === '23505'
    && 'constraint' in cause && cause.constraint === 'user_bootcampers_user_id_bootcamper_id_key';
}

const createBootcamperSchema = z.object({
  name: z.string().optional(),
  accounts: z.array(accountInputSchema).max(10).optional(), // First one is the primary account
  twitchLogin: z.string().optional(),
  role: z.enum(['pro', 'streamer', 'rookie']).optional(),
  startDate: z.string().or(z.date()),
  plannedEndDate: z.string().or(z.date()).nullable().optional(),
  listType: z.enum(['default', 'user']).optional(),
  defaultBootcamperId: z.string().optional(), // For selecting from default list
}).refine((data) => data.defaultBootcamperId || data.accounts?.length, {
  message: 'Either defaultBootcamperId or at least one account must be provided',
});

/** Adds a default bootcamper to the user's personal list. */
async function addToUserList(
  userId: string,
  bootcamperId: string,
  data: z.infer<typeof createBootcamperSchema>,
) {
  const duplicate = () => NextResponse.json({ error: 'This bootcamper is already in your list' }, { status: 400 });
  if (await bootcamperStore.findAssociationByUserAndPlayer(userId, bootcamperId)) return duplicate();

  try {
    await bootcamperStore.createAssociation({
      userId,
      bootcamperId,
      nameOverride: data.name || null,
      startDate: new Date(data.startDate),
      plannedEndDate: data.plannedEndDate ? new Date(data.plannedEndDate) : null,
    });
  } catch (error) {
    if (isDuplicateAssociation(error)) return duplicate();
    throw error;
  }

  const added = (await rosterStore.findForUser(userId)).find((player) => player.id === bootcamperId);
  return NextResponse.json(added, { status: 201 });
}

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

    if (data.defaultBootcamperId) {
      const defaultBootcamper = await bootcamperStore.find(data.defaultBootcamperId);
      if (!defaultBootcamper?.isDefault) {
        return NextResponse.json({ error: 'Default bootcamper not found' }, { status: 404 });
      }
      return await addToUserList(session.user.id, defaultBootcamper.id, data);
    }

    const accounts: NonNullable<Awaited<ReturnType<typeof lookupRiotAccount>>>[] = [];
    for (const input of data.accounts!) {
      const account = await lookupRiotAccount(input);
      if (!account) return accountNotFound(input);
      if (accounts.some((other) => other.puuid === account.puuid)) {
        return NextResponse.json({ error: `${account.riotId} was entered twice` }, { status: 400 });
      }
      accounts.push(account);
    }

    // Only admins can create default bootcampers; everything else is personal.
    const isDefault = session.user.isAdmin && data.listType === 'default';

    const existingDefault = await bootcamperStore.findDefaultByPuuids(accounts.map((account) => account.puuid));
    if (existingDefault && !session.user.isAdmin) {
      // Reference the default bootcamper instead of tracking the same player twice
      return await addToUserList(session.user.id, existingDefault.id, data);
    }
    if (existingDefault && isDefault) {
      return NextResponse.json(
        { error: 'One of these accounts already belongs to a default bootcamper. Add it to that bootcamper instead.' },
        { status: 409 },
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
            }
          } catch (error) {
            console.error('Failed to download Twitch profile image:', error);
          }
        }
      }
    }

    const bootcamper = await bootcamperStore.create({
      twitchLogin: data.twitchLogin,
      twitchUserId,
      twitchProfileImage,
      role: data.role,
      name: data.name || null,
      startDate: new Date(data.startDate),
      plannedEndDate: data.plannedEndDate ? new Date(data.plannedEndDate) : null,
      userId: session.user.id,
      isDefault,
    }, accounts);

    // Personal bootcampers also need to show up in the creator's list
    if (!isDefault) {
      await bootcamperStore.createAssociation({
        userId: session.user.id,
        bootcamperId: bootcamper.id,
        startDate: bootcamper.startDate,
        plannedEndDate: bootcamper.plannedEndDate,
      });
    }

    // Worker jobs are added by the worker's periodic sync
    return NextResponse.json(await rosterStore.findOne(bootcamper.id), { status: 201 });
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
      return NextResponse.json(await rosterStore.findForUser(session.user.id));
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
