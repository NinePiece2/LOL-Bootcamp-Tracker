import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { bootcamperStore } from '@/lib/db';
import { getTwitchClient } from '@/lib/twitch-api';
import { auth } from '@/lib/auth';
import { authorizeBootcamperEdit } from '@/lib/accounts';
import { serializeBootcamperImage } from '@/lib/drizzle/bootcamper';

// Riot accounts are managed through the nested /accounts routes.
const updateBootcamperSchema = z.object({
  name: z.string().optional(),
  twitchLogin: z.string().optional(),
  role: z.enum(['pro', 'streamer', 'rookie']).optional(),
  startDate: z.string().or(z.date()).optional(),
  plannedEndDate: z.string().or(z.date()).nullable().optional(),
  actualEndDate: z.string().or(z.date()).nullable().optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const bootcamper = await bootcamperStore.findWithHistory(id);

    if (!bootcamper) {
      return NextResponse.json(
        { error: 'Bootcamper not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(serializeBootcamperImage(bootcamper));
  } catch (error) {
    console.error('Error fetching bootcamper:', error);
    return NextResponse.json(
      { error: 'Failed to fetch bootcamper' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const authorized = await authorizeBootcamperEdit(id);
    if (authorized.error) return authorized.error;
    const { session, bootcamper: existing } = authorized;
    const data = updateBootcamperSchema.parse(await request.json());

    // Handle Twitch account changes
    let twitchUserId: string | undefined;
    let twitchProfileImage: Buffer | undefined;
    const twitchChanged = data.twitchLogin && data.twitchLogin !== existing.twitchLogin;

    if (twitchChanged) {
      const twitchClient = getTwitchClient();
      const users = await twitchClient.getUsersByLogin([data.twitchLogin!]);

      if (users.length === 0) {
        return NextResponse.json(
          { error: 'Twitch user not found' },
          { status: 404 }
        );
      }

      twitchUserId = users[0].id;

      const imageResponse = await fetch(users[0].profile_image_url);
      const arrayBuffer = await imageResponse.arrayBuffer();
      twitchProfileImage = Buffer.from(arrayBuffer);
    }

    const dates = {
      ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
      ...(data.plannedEndDate !== undefined && {
        plannedEndDate: data.plannedEndDate ? new Date(data.plannedEndDate) : null,
      }),
    };

    const bootcamper = await bootcamperStore.update(id, {
      ...(data.name !== undefined && { name: data.name || null }),
      ...(data.twitchLogin !== undefined && { twitchLogin: data.twitchLogin }),
      ...(twitchUserId && { twitchUserId }),
      ...(twitchProfileImage && { twitchProfileImage }),
      // Role changes reserved for admins
      ...(session.user.isAdmin && data.role !== undefined && { role: data.role }),
      ...dates,
      ...(data.actualEndDate !== undefined && {
        actualEndDate: data.actualEndDate ? new Date(data.actualEndDate) : null,
      }),
    });
    // The owner's personal list shows the dates stored on their association
    if (!bootcamper.isDefault && bootcamper.userId) {
      await bootcamperStore.updateAssociation(bootcamper.userId, id, dates);
    }

    // Note: Worker sync will automatically pick up any changes within 2 minutes
    return NextResponse.json(serializeBootcamperImage(bootcamper));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid request data', details: error.issues },
        { status: 400 }
      );
    }

    console.error('Error updating bootcamper:', error);
    return NextResponse.json(
      { error: 'Failed to update bootcamper' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Check authentication
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const { id } = await params;

    // Check if bootcamper exists
    const existing = await bootcamperStore.find(id);

    if (!existing) {
      return NextResponse.json(
        { error: 'Bootcamper not found' },
        { status: 404 }
      );
    }

    // Check authorization - user can only delete their own bootcampers unless they're admin
    if (existing.userId !== session.user.id && !session.user.isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden - you can only delete your own bootcampers' },
        { status: 403 }
      );
    }

    // Delete bootcamper (jobs will be cleaned up by sync process)
    await bootcamperStore.delete(id);

    console.log(`🗑️  Deleted bootcamper: ${existing.name ?? id}`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting bootcamper:', error);
    return NextResponse.json(
      { error: 'Failed to delete bootcamper' },
      { status: 500 }
    );
  }
}
