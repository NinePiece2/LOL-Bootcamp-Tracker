import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, games, twitchStreams, userBootcampers } from './schema';

function omitColumn<T extends object, K extends keyof T>(columns: T, key: K): Omit<T, K> {
  const selected = { ...columns };
  delete selected[key];
  return selected;
}

const playerColumns = omitColumn(getTableColumns(bootcampers), 'twitchProfileImage');

export function createRosterStore(db: NodePgDatabase) {
  async function withLiveActivity<T extends { id: string }>(players: T[]) {
    if (players.length === 0) return [];
    const ids = players.map((player) => player.id);
    const [liveGames, liveStreams] = await Promise.all([
      db.selectDistinctOn([games.bootcamperId]).from(games)
        .where(and(inArray(games.bootcamperId, ids), inArray(games.status, ['live', 'in_progress'])))
        .orderBy(games.bootcamperId, desc(games.startedAt)),
      db.selectDistinctOn([twitchStreams.bootcamperId]).from(twitchStreams)
        .where(and(inArray(twitchStreams.bootcamperId, ids), eq(twitchStreams.live, true)))
        .orderBy(twitchStreams.bootcamperId, desc(twitchStreams.startedAt)),
    ]);
    const gameByPlayer = new Map(liveGames.map((game) => [game.bootcamperId, game]));
    const streamByPlayer = new Map(liveStreams.map((stream) => [stream.bootcamperId, stream]));
    return players.map((player) => {
      const game = gameByPlayer.get(player.id);
      const stream = streamByPlayer.get(player.id);
      return { ...player, games: game ? [game] : [], twitchStreams: stream ? [stream] : [] };
    });
  }

  return {
    async findDefaults(filters: { status: string | null; role: string | null; region: string | null }) {
      const players = await db.select(playerColumns).from(bootcampers).where(and(
        eq(bootcampers.isDefault, true),
        filters.status ? eq(sql<string>`${bootcampers.status}`, filters.status) : undefined,
        filters.role ? eq(sql<string>`${bootcampers.role}`, filters.role) : undefined,
        filters.region ? eq(bootcampers.region, filters.region) : undefined,
      )).orderBy(desc(bootcampers.createdAt));
      const enriched = await withLiveActivity(players);
      const linkedIds = [...new Set(players.flatMap((player) => player.linkedToDefaultId ? [player.linkedToDefaultId] : []))];
      if (linkedIds.length === 0) return enriched;
      const linkedPlayers = await withLiveActivity(await db.select(playerColumns).from(bootcampers)
        .where(inArray(bootcampers.id, linkedIds)));
      const linkedById = new Map(linkedPlayers.map((player) => [player.id, player]));
      return enriched.map((player) => {
        if (!player.linkedToDefaultId) return player;
        const linked = linkedById.get(player.linkedToDefaultId);
        return {
          ...player,
          games: linked?.games ?? [],
          twitchStreams: linked?.twitchStreams ?? [],
          status: linked?.status ?? player.status,
          lastGameId: linked?.lastGameId ?? player.lastGameId,
          summonerName: player.summonerName || linked?.summonerName || player.summonerName,
          riotId: player.riotId || linked?.riotId || player.riotId,
          puuid: player.puuid || linked?.puuid || player.puuid,
          twitchLogin: player.twitchLogin || linked?.twitchLogin || player.twitchLogin,
          twitchUserId: player.twitchUserId || linked?.twitchUserId || player.twitchUserId,
        };
      });
    },
    async findForUser(userId: string) {
      const rows = await db.select({ association: userBootcampers, player: playerColumns })
        .from(userBootcampers)
        .innerJoin(bootcampers, eq(userBootcampers.bootcamperId, bootcampers.id))
        .where(eq(userBootcampers.userId, userId));
      const players = await withLiveActivity(rows.map((row) => row.player));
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
    async findLegacyForUser(userId: string) {
      const players = await db.select(playerColumns).from(bootcampers).where(and(
        eq(bootcampers.userId, userId),
        eq(bootcampers.isDefault, false),
      ));
      return (await withLiveActivity(players)).map((player) => ({ ...player, userAssociationId: null }));
    },
  };
}
