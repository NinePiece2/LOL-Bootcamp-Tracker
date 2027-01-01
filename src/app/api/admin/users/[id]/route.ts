import { NextRequest, NextResponse } from 'next/server';
import { adminStore } from '@/lib/db';
import { authorizeAdmin } from '@/lib/accounts';

/** Make a user an administrator. */
export async function PATCH(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorized = await authorizeAdmin();
    if (authorized.error) return authorized.error;

    const { id } = await params;
    if (!await adminStore.findById(id)) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const user = await adminStore.grantAdmin(id);
    console.log(`Admin ${authorized.session.user.id} granted admin to user ${id}`);
    return NextResponse.json(user);
  } catch (error) {
    console.error('Error granting admin:', error);
    return NextResponse.json({ error: 'Failed to make user an admin' }, { status: 500 });
  }
}
