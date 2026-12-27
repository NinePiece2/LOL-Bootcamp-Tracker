import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { rosterStore } from '@/lib/db';
import { isMissingAssociationTable } from '@/lib/drizzle/bootcamper';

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
