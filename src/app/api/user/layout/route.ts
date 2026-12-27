import { NextRequest, NextResponse } from 'next/server';
import { userLayoutStore } from '@/lib/db';
import { auth } from '@/lib/auth';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function GET(_request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    return NextResponse.json(await userLayoutStore.get(session.user.id));
  } catch (err) {
    console.error('GET /api/user/layout error', err);
    return NextResponse.json({ error: 'Failed to fetch layout' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    // Expect a JSON object describing layout (e.g., { selectedStreamers: [...] })
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
    }

    await userLayoutStore.save(session.user.id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('POST /api/user/layout error', err);
    return NextResponse.json({ error: 'Failed to save layout' }, { status: 500 });
  }
}
