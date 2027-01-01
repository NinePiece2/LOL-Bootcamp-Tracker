import { playrateStore } from './db';
import type { ChampionPlayrates } from './role-assignment';

/** Reads the playrates maintained by the Go worker for role inference. */
export async function getChampionPlayrates(): Promise<Map<number, ChampionPlayrates>> {
  const rows = await playrateStore.getAll();
  return new Map(rows.map((row) => [row.championId, {
    top: row.topRate,
    jungle: row.jungleRate,
    mid: row.midRate,
    adc: row.adcRate,
    support: row.supportRate,
  }]));
}
