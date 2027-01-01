import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_MESSAGE_AGE_MS = 10 * 60 * 1000;

export function verifyTwitchEventSubSignature(
  headers: Pick<Headers, 'get'>,
  body: string,
  secret: string | undefined,
  now = Date.now(),
): boolean {
  if (!secret) return false;

  const messageId = headers.get('twitch-eventsub-message-id');
  const timestamp = headers.get('twitch-eventsub-message-timestamp');
  const signature = headers.get('twitch-eventsub-message-signature');
  if (!messageId || !timestamp || !signature) return false;

  const timestampMs = Date.parse(timestamp);
  if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > MAX_MESSAGE_AGE_MS) return false;

  const match = /^sha256=([a-f0-9]{64})$/i.exec(signature);
  if (!match) return false;

  const expected = createHmac('sha256', secret)
    .update(messageId + timestamp + body)
    .digest();
  const received = Buffer.from(match[1], 'hex');
  return timingSafeEqual(received, expected);
}
