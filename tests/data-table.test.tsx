import assert from 'node:assert/strict';
import test from 'node:test';
import type { ColumnDef } from '@tanstack/react-table';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataTable } from '../src/components/ui/data-table';
import { PrimaryNavigationLinks } from '../src/components/navigation';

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
