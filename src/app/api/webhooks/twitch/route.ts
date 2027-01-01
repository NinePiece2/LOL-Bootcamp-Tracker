import { NextRequest, NextResponse } from 'next/server';
import { trackingStore } from '@/lib/db';
import { verifyTwitchEventSubSignature } from '@/lib/twitch-eventsub';
import {
  TwitchStreamOnlineEvent,
  TwitchStreamOfflineEvent,
} from '@/lib/types';

interface TwitchEventSubNotification {
  subscription: {
    id: string;
    type: string;
    version: string;
    status: string;
    cost: number;
    condition: Record<string, string>;
    created_at: string;
  };
  event: TwitchStreamOnlineEvent | TwitchStreamOfflineEvent | Record<string, unknown>;
}

interface TwitchEventSubChallenge {
  challenge: string;
  subscription: {
    id: string;
    type: string;
    version: string;
    status: string;
    cost: number;
    condition: Record<string, string>;
    created_at: string;
  };
}

/**
 * Handle stream.online event
 */
async function handleStreamOnline(event: TwitchStreamOnlineEvent) {
  console.log(`Stream online: ${event.broadcaster_user_login}`);

  const bootcamper = await trackingStore.findBootcamperByTwitchId(event.broadcaster_user_id);

  if (!bootcamper) {
    console.warn(`No bootcamper found for Twitch user ${event.broadcaster_user_login}`);
    return;
  }

  // Find existing stream record
  const existingStream = await trackingStore.findLatestStream(bootcamper.id);

  if (existingStream) {
    // Update existing stream
    await trackingStore.updateStreamOnline(
      existingStream.id, event.broadcaster_user_id,
      `https://www.twitch.tv/${event.broadcaster_user_login}`, new Date(event.started_at),
    );
  } else {
    // Create new stream record
    await trackingStore.createStream(
      bootcamper.id, event.broadcaster_user_id,
      `https://www.twitch.tv/${event.broadcaster_user_login}`, new Date(event.started_at),
    );
  }

  // TODO: Emit WebSocket event for stream online
}

/**
 * Handle stream.offline event
 */
async function handleStreamOffline(event: TwitchStreamOfflineEvent) {
  console.log(`Stream offline: ${event.broadcaster_user_login}`);

  const bootcamper = await trackingStore.findBootcamperByTwitchId(event.broadcaster_user_id);

  if (!bootcamper) {
    console.warn(`No bootcamper found for Twitch user ${event.broadcaster_user_login}`);
    return;
  }

  // Update stream record
  await trackingStore.markStreamsOffline(bootcamper.id, new Date());

  // TODO: Emit WebSocket event for stream offline
}

export async function POST(request: NextRequest) {
  try {
    const secret = process.env.TWITCH_EVENTSUB_SECRET;
    if (!secret) {
      console.error('TWITCH_EVENTSUB_SECRET is not configured');
      return NextResponse.json({ error: 'Webhook verification is not configured' }, { status: 500 });
    }

    const body = await request.text();

    // Verify signature
    if (!verifyTwitchEventSubSignature(request.headers, body, secret)) {
      console.error('Invalid signature');
      return NextResponse.json({ error: 'Invalid signature' }, { status: 403 });
    }

    const data = JSON.parse(body) as (TwitchEventSubNotification | TwitchEventSubChallenge);
    const messageType = request.headers.get('twitch-eventsub-message-type');

    // Handle webhook verification challenge
    if (messageType === 'webhook_callback_verification') {
      const challenge = (data as TwitchEventSubChallenge).challenge;
      return new NextResponse(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    // Handle notification
    if (messageType === 'notification') {
      const notification = data as TwitchEventSubNotification;
      const eventType = notification.subscription.type;

      switch (eventType) {
        case 'stream.online':
          await handleStreamOnline(notification.event as TwitchStreamOnlineEvent);
          break;
        case 'stream.offline':
          await handleStreamOffline(notification.event as TwitchStreamOfflineEvent);
          break;
        default:
          console.warn(`Unknown event type: ${eventType}`);
      }

      return NextResponse.json({ success: true });
    }

    // Handle revocation
    if (messageType === 'revocation') {
      console.warn('Subscription revoked:', data.subscription);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Unknown message type' }, { status: 400 });
  } catch (error) {
    console.error('Error processing Twitch webhook:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
