import assert from 'node:assert/strict';
import test from 'node:test';
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy';
import { renderToStaticMarkup } from 'react-dom/server';
import { ImageConfigContext } from 'next/dist/shared/lib/image-config-context.shared-runtime';
import { imageConfigDefault } from 'next/dist/shared/lib/image-config';
import nextConfig from '../next.config';
import { DataTable } from '../src/components/ui/data-table';
import { PrimaryNavigationLinks } from '../src/components/navigation';
import { useListPreference } from '../src/lib/use-list-preference';
import LiveGamesSection from '../src/app/LiveGamesSection';

type Player = { id: string; name: string; region: string };

const columns: ColumnDef<Player, unknown>[] = [
  { accessorKey: 'name', header: 'Player' },
  { accessorKey: 'region', header: 'Region' },
];

const players: Player[] = Array.from({ length: 25 }, (_, index) => ({
  id: String(index),
  name: `Player${String(index + 1).padStart(2, '0')}`,
  region: index === 24 ? 'NA' : 'KR',
}));

function renderTable(search: string, pageSize?: number) {
  return renderToStaticMarkup(
    <DataTable
      columns={columns}
      data={players}
      search={search}
      onSearchChange={() => {}}
      getRowId={(player) => player.id}
      getSearchText={(player) => `${player.name} ${player.region}`}
      showColumnFilters
      pageSize={pageSize}
    />
  );
}

test('paginates the roster at the requested page size', () => {
  const html = renderTable('', 20);
  assert.match(html, /Player20/);
  assert.doesNotMatch(html, /Player21/);
  assert.match(html, /25 players · Page 1 of 2/);
});

test('search filters rows across the supplied searchable fields', () => {
  const html = renderTable('na', 20);
  assert.match(html, /Player25/);
  assert.doesNotMatch(html, /Player24/);
  assert.match(html, /1 players · Page 1 of 1/);
});

test('shows an empty state when no players match', () => {
  const html = renderTable('missing', 20);
  assert.match(html, /No players found/);
  assert.match(html, /0 players · Page 1 of 1/);
});

test('mobile navigation exposes the current page and authenticated roster', () => {
  const html = renderToStaticMarkup(
    <PrimaryNavigationLinks pathname="/roster" authenticated location="mobile" />
  );
  assert.match(html, /<a(?=[^>]*aria-current="page")(?=[^>]*href="\/roster")[^>]*>/);
  assert.match(html, /href="\/leaderboard"/);
  assert.match(html, /href="\/"/);
});

test('guest navigation does not expose the roster', () => {
  const html = renderToStaticMarkup(
    <PrimaryNavigationLinks pathname="/" authenticated={false} location="mobile" />
  );
  assert.doesNotMatch(html, /href="\/roster"/);
  assert.match(html, /<a(?=[^>]*aria-current="page")(?=[^>]*href="\/")[^>]*>/);
});

test('list preference defaults to the appropriate list for each user', () => {
  function Preference({ isAdmin }: { isAdmin: boolean | undefined }) {
    const [list] = useListPreference(isAdmin);
    return <span>{list}</span>;
  }
  assert.equal(renderToStaticMarkup(<Preference isAdmin={undefined} />), '<span>default</span>');
  assert.equal(renderToStaticMarkup(<Preference isAdmin={true} />), '<span>default</span>');
  assert.equal(renderToStaticMarkup(<Preference isAdmin={false} />), '<span>user</span>');
});

test('live game images handle available and missing icon data in both lobby views', () => {
  const bootcamper = {
    id: 'player',
    puuid: 'puuid',
    summonerName: 'Player',
    games: [{
      id: 'game',
      startedAt: '2026-01-01T00:00:00Z',
      matchData: {
        participants: [{
          puuid: 'puuid',
          summonerName: 'Player',
          championId: 0,
          championName: 'Unknown Champion',
          spell1Id: 0,
          spell2Id: 0,
          teamId: 100,
          perks: { perkIds: [], perkStyle: 0, perkSubStyle: 0 },
        }],
        bannedChampions: [{ championId: 0, teamId: 100, pickTurn: 1 }],
      },
    }],
  };
  for (const focusOnly of [false, true]) {
    const html = renderToStaticMarkup(
      <LiveGamesSection
        inGameBootcampers={[bootcamper]}
        focusBootcamperId={focusOnly ? bootcamper.id : undefined}
        focusOnly={focusOnly}
        expandedByDefault
      />
    );
    assert.match(html, /alt="Unranked"/);
    assert.doesNotMatch(html, /(?:src|srcSet)=""/);
    assert.doesNotMatch(html, /alt="(?:spell-0|keystone-style|perk-substyle)"/);
  }

  const participant = bootcamper.games[0].matchData.participants[0];
  const withIcons = {
    ...bootcamper,
    games: [{
      ...bootcamper.games[0],
      matchData: {
        ...bootcamper.games[0].matchData,
        participants: [{
          ...participant,
          championId: 1,
          championName: 'Annie',
          spell1Id: 4,
          perks: { ...participant.perks, perkIds: [8005], perkSubStyle: 8000 },
        }],
      },
    }],
  };
  for (const focusOnly of [false, true]) {
    const html = renderToStaticMarkup(
      <ImageConfigContext.Provider value={{ ...imageConfigDefault, ...nextConfig.images }}>
        <LiveGamesSection
          inGameBootcampers={[withIcons]}
          focusBootcamperId={focusOnly ? withIcons.id : undefined}
          focusOnly={focusOnly}
          expandedByDefault
        />
      </ImageConfigContext.Provider>
    );
    assert.match(html, /alt="Annie"/);
    assert.match(html, /alt="spell-4"/);
    assert.match(html, /alt="keystone-style"/);
    assert.match(html, /alt="perk-substyle"/);
  }
});
