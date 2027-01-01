import { NextRequest, NextResponse } from 'next/server';
import { bootcamperStore } from '@/lib/db';
import { accountInputSchema, accountNotFound, authorizeBootcamperEdit, lookupRiotAccount } from '@/lib/accounts';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const authorized = await authorizeBootcamperEdit(id);
    if (authorized.error) return authorized.error;

    const input = accountInputSchema.safeParse(await request.json());
    if (!input.success) {
      return NextResponse.json({ error: 'A Riot ID and a valid server are required' }, { status: 400 });
    }
    const account = await lookupRiotAccount(input.data);
    if (!account) return accountNotFound(input.data);

    if (authorized.bootcamper.isDefault && await bootcamperStore.findDefaultByPuuids([account.puuid], id)) {
      return NextResponse.json({ error: 'That account belongs to another default bootcamper' }, { status: 409 });
    }

    const created = await bootcamperStore.addAccount(id, account);
    if (!created) {
      return NextResponse.json({ error: 'That account is already linked to this bootcamper' }, { status: 409 });
    }
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error adding account:', error);
    return NextResponse.json({ error: 'Failed to add account' }, { status: 500 });
  }
}
