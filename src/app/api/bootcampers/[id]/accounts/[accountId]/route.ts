import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { bootcamperStore } from '@/lib/db';
import { accountInputSchema, accountNotFound, authorizeBootcamperEdit, lookupRiotAccount } from '@/lib/accounts';

type Context = { params: Promise<{ id: string; accountId: string }> };

const updateAccountSchema = z.object({
  account: accountInputSchema.optional(),
  makePrimary: z.boolean().optional(),
});

const notFound = () => NextResponse.json({ error: 'Account not found' }, { status: 404 });

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    const { id, accountId } = await params;
    const authorized = await authorizeBootcamperEdit(id);
    if (authorized.error) return authorized.error;

    const data = updateAccountSchema.safeParse(await request.json());
    if (!data.success) {
      return NextResponse.json({ error: 'A Riot ID and a valid server are required' }, { status: 400 });
    }

    let account;
    if (data.data.account) {
      account = await lookupRiotAccount(data.data.account);
      if (!account) return accountNotFound(data.data.account);
      if (authorized.bootcamper.isDefault && await bootcamperStore.findDefaultByPuuids([account.puuid], id)) {
        return NextResponse.json({ error: 'That account belongs to another default bootcamper' }, { status: 409 });
      }
    }

    const result = await bootcamperStore.updateAccount(id, accountId, {
      account, makePrimary: data.data.makePrimary,
    });
    if (result.error === 'not_found') return notFound();
    if (result.error === 'duplicate') {
      return NextResponse.json({ error: 'That account is already linked to this bootcamper' }, { status: 409 });
    }
    return NextResponse.json(result.account);
  } catch (error) {
    console.error('Error updating account:', error);
    return NextResponse.json({ error: 'Failed to update account' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const { id, accountId } = await params;
    const authorized = await authorizeBootcamperEdit(id);
    if (authorized.error) return authorized.error;

    const result = await bootcamperStore.deleteAccount(id, accountId);
    if (result === 'not_found') return notFound();
    if (result === 'last_account') {
      return NextResponse.json({ error: 'A bootcamper needs at least one account' }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting account:', error);
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 });
  }
}
