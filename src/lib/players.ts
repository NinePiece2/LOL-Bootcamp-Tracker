export type PlayerStatus = 'idle' | 'in_game';

export interface PlayerAccount {
  id: string;
  puuid: string;
  region: string;
  riotId: string | null;
  summonerName: string;
  isPrimary: boolean;
  status: PlayerStatus;
}

/** The account that represents a bootcamper: the one in game, else the primary one. */
export function featuredAccount<T extends Pick<PlayerAccount, 'status' | 'isPrimary'>>(accounts: T[]): T | undefined {
  return accounts.find((account) => account.status === 'in_game' && account.isPrimary)
    ?? accounts.find((account) => account.status === 'in_game')
    ?? accounts.find((account) => account.isPrimary)
    ?? accounts[0];
}

/** Bootcamper fields plus its accounts, with the featured account flattened onto it. */
export function withAccounts<T extends object, A extends PlayerAccount>(player: T, accounts: A[]) {
  const featured = featuredAccount(accounts);
  return {
    ...player,
    accounts,
    accountId: featured?.id ?? null,
    puuid: featured?.puuid ?? '',
    region: featured?.region ?? '',
    riotId: featured?.riotId ?? null,
    summonerName: featured?.summonerName ?? '',
    status: featured?.status ?? 'idle' as PlayerStatus,
  };
}
