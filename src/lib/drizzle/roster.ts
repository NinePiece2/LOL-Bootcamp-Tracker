import { and, asc, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { withAccounts } from '../players';
import { bootcampers, games, riotAccounts, twitchStreams, userBootcampers } from './schema';

function omitColumn<T extends object, K extends keyof T>(columns: T, key: K): Omit<T, K> {
  const selected = { ...columns };
  delete selected[key];
  return selected;
}

const playerColumns = omitColumn(getTableColumns(bootcampers), 'twitchProfileImage');

const accountColumns = {
  id: riotAccounts.id,
  bootcamperId: riotAccounts.bootcamperId,
  puuid: riotAccounts.puuid,
  region: riotAccounts.region,
  riotId: riotAccounts.riotId,
  summonerName: riotAccounts.summonerName,
  isPrimary: riotAccounts.isPrimary,
  status: riotAccounts.status,
};

export function createRosterStore(db: NodePgDatabase) {
  async function withActivity<T extends { id: string }>(players: T[]) {
    if (players.length === 0) return [];
    const ids = players.map((player) => player.id);
    const [accounts, liveGames, liveStreams] = await Promise.all([
      db.select(accountColumns).from(riotAccounts)
        .where(inArray(riotAccounts.bootcamperId, ids))
        .orderBy(desc(riotAccounts.isPrimary), asc(riotAccounts.createdAt), asc(riotAccounts.id)),
      db.selectDistinctOn([games.accountId]).from(games)
        .where(and(inArray(games.bootcamperId, ids), inArray(games.status, ['live', 'in_progress'])))
        .orderBy(games.accountId, desc(games.startedAt)),
      db.selectDistinctOn([twitchStreams.bootcamperId]).from(twitchStreams)
        .where(and(inArray(twitchStreams.bootcamperId, ids), eq(twitchStreams.live, true)))
        .orderBy(twitchStreams.bootcamperId, desc(twitchStreams.startedAt)),
    ]);
    const gameByAccount = new Map(liveGames.map((game) => [game.accountId, game]));
    const streamByPlayer = new Map(liveStreams.map((stream) => [stream.bootcamperId, stream]));
    return players.map((player) => {
      const playerAccounts = accounts.filter((account) => account.bootcamperId === player.id).map((account) => {
        const game = gameByAccount.get(account.id);
        return { ...account, games: game ? [game] : [] };
      });
      const view = withAccounts(player, playerAccounts);
      const stream = streamByPlayer.get(player.id);
      return {
        ...view,
        games: view.accounts.find((account) => account.id === view.accountId)?.games ?? [],
        twitchStreams: stream ? [stream] : [],
      };
    });
  }

  const hasAccount = (condition: ReturnType<typeof sql>) => sql`exists (
    select 1 from "riot_accounts"
    where "riot_accounts"."bootcamper_id" = "bootcampers"."id" and ${condition}
  )`;

  return {
    async findDefaults(filters: { status: string | null; role: string | null; region: string | null }) {
      const inGame = hasAccount(sql`"riot_accounts"."status" = 'in_game'`);
      const players = await db.select(playerColumns).from(bootcampers).where(and(
        eq(bootcampers.isDefault, true),
        filters.status === 'in_game' ? inGame : undefined,
        filters.status && filters.status !== 'in_game'
          ? and(sql`not ${inGame}`, filters.status === 'idle' ? undefined : sql`false`)
          : undefined,
        filters.role ? eq(sql<string>`${bootcampers.role}`, filters.role) : undefined,
        filters.region ? hasAccount(sql`"riot_accounts"."region" = ${filters.region}`) : undefined,
      )).orderBy(desc(bootcampers.createdAt));
      return withActivity(players);
    },
    async findForUser(userId: string) {
      const rows = await db.select({ association: userBootcampers, player: playerColumns })
        .from(userBootcampers)
        .innerJoin(bootcampers, eq(userBootcampers.bootcamperId, bootcampers.id))
        .where(eq(userBootcampers.userId, userId));
      const players = await withActivity(rows.map((row) => row.player));
      return rows.map(({ association }, index) => {
        const player = players[index];
        return {
          ...player,
          name: association.nameOverride || player.name,
          startDate: association.startDate.toISOString(),
          plannedEndDate: association.plannedEndDate?.toISOString() ?? null,
          isDefault: false,
          userId,
          userAssociationId: association.id,
          linkedToDefaultId: player.isDefault ? player.id : null,
        };
      });
    },
    async findOne(id: string) {
      const players = await db.select(playerColumns).from(bootcampers)
        .where(eq(bootcampers.id, id)).limit(1);
      const [player] = await withActivity(players);
      return player ?? null;
    },
  };
}
