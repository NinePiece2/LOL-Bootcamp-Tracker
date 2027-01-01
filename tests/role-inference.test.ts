import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { assignRoles, type ChampionPlayrates, type RoleParticipant } from '../src/lib/role-assignment';

interface Fixture {
  cases: Array<{
    name: string;
    participants: RoleParticipant[];
    playrates: Record<string, {
      top: number;
      jungle: number;
      middle: number;
      bottom: number;
      utility: number;
    }>;
    expected: Record<string, string>;
  }>;
}

const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL('./role-inference.fixture.json', import.meta.url)), 'utf8'),
) as Fixture;

for (const testCase of fixture.cases) {
  test(`assignRoles: ${testCase.name}`, () => {
    const playrates = new Map<number, ChampionPlayrates>(
      Object.entries(testCase.playrates).map(([id, rate]) => [Number(id), {
        top: rate.top,
        jungle: rate.jungle,
        mid: rate.middle,
        adc: rate.bottom,
        support: rate.utility,
      }]),
    );
    const assignments = assignRoles(testCase.participants, playrates);
    assert.deepEqual(Object.fromEntries(assignments), testCase.expected);
  });
}
