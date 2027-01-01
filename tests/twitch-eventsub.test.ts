import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { verifyTwitchEventSubSignature } from '../src/lib/twitch-eventsub';

const secret = 'eventsub-test-secret';
const body = '{"event":"test"}';
const now = Date.parse('2027-01-01T12:00:00.000Z');

function headers(timestamp = new Date(now).toISOString()) {
  const messageId = 'message-123';
  const signature = createHmac('sha256', secret)
    .update(messageId + timestamp + body)
    .digest('hex');
  return new Headers({
    'twitch-eventsub-message-id': messageId,
    'twitch-eventsub-message-timestamp': timestamp,
    'twitch-eventsub-message-signature': `sha256=${signature}`,
  });
}

test('accepts a valid recent EventSub signature', () => {
  assert.equal(verifyTwitchEventSubSignature(headers(), body, secret, now), true);
});

test('rejects missing secrets and invalid signatures', () => {
  assert.equal(verifyTwitchEventSubSignature(headers(), body, undefined, now), false);
  assert.equal(verifyTwitchEventSubSignature(headers(), `${body} `, secret, now), false);
});

test('rejects stale and future EventSub timestamps', () => {
  const stale = headers(new Date(now - 10 * 60 * 1000 - 1).toISOString());
  const future = headers(new Date(now + 10 * 60 * 1000 + 1).toISOString());
  assert.equal(verifyTwitchEventSubSignature(stale, body, secret, now), false);
  assert.equal(verifyTwitchEventSubSignature(future, body, secret, now), false);
});
