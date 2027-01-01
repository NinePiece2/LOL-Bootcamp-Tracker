import { NextResponse } from 'next/server';
import { adminStore } from '@/lib/db';
import { authorizeAdmin } from '@/lib/accounts';

/** End-of-season reset of every account's peak ranks. */
export async function DELETE() {
  try {
    const authorized = await authorizeAdmin();
    if (authorized.error) return authorized.error;

    const wiped = await adminStore.wipePeakRanks();
    console.log(`Admin ${authorized.session.user.id} wiped peak ranks on ${wiped} accounts`);
    return NextResponse.json({ wiped });
  } catch (error) {
    console.error('Error wiping peak ranks:', error);
    return NextResponse.json({ error: 'Failed to wipe peak ranks' }, { status: 500 });
  }
}
