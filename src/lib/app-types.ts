import type { PlayerAccount } from './players';

export type BootcamperRole = 'pro' | 'streamer' | 'rookie';

export interface GamePerks {
  perkIds: number[];
  perkStyle: number;
  perkSubStyle: number;
}

export interface GameParticipant {
  puuid: string;
  summonerId?: string;
  summonerName?: string | null;
  riotId?: string | null;
  riotIdGameName?: string | null;
  riotIdTagline?: string | null;
  championId: number;
  championName?: string | null;
  spell1Id: number;
  spell2Id: number;
  teamId: number;
  rank?: string | null;
  tier?: string | null;
  division?: string | null;
  leaguePoints?: number;
  inferredRole?: string;
  roleKey?: string;
  perks: GamePerks;
}

export interface BannedChampion {
  championId: number;
  teamId: number;
  pickTurn: number;
}

export interface TrackedGame {
  id: string;
  riotGameId?: string;
  startedAt: string;
  endedAt?: string | null;
  status?: string;
  matchData?: {
    participants?: GameParticipant[];
    bannedChampions?: BannedChampion[];
  };
}

export interface BootcamperIdentity {
  id: string;
  name?: string | null;
  summonerName: string;
  riotId?: string | null;
  puuid?: string;
  region?: string;
  accountId?: string | null;
}

export interface GameViewAccount extends PlayerAccount {
  games?: TrackedGame[];
}

export interface LiveGameBootcamper extends BootcamperIdentity {
  games?: TrackedGame[];
}

export type BootcamperWithGames = LiveGameBootcamper;

export interface BootcamperListItem extends BootcamperIdentity {
  accounts: GameViewAccount[];
  games?: TrackedGame[];
}

export interface RankData {
  tier: string;
  rank: string;
  leaguePoints: number;
  ladderPosition: number | null;
  wins: number;
  losses: number;
  winRate: number;
}

export interface LeaderboardEntry {
  id: string;
  bootcamperId: string;
  summonerName: string;
  name?: string | null;
  riotId?: string | null;
  region: string;
  role?: BootcamperRole | null;
  gamesPlayed: number;
  status: string;
  twitchLogin?: string | null;
  twitchProfileImage?: string | null;
  twitchIsLive?: boolean;
  soloQueue: RankData | null;
  flexQueue: RankData | null;
  peakRank: RankData | null;
  currentRankSort?: number;
  currentRankString?: string;
  peakRankSort?: number;
  peakRankString?: string;
}

export interface DashboardBootcamper extends BootcamperIdentity {
  name?: string | null;
  summonerName: string;
  region: string;
  riotId: string | null;
  accountId: string | null;
  accounts: PlayerAccount[];
  twitchLogin: string | null;
  role: BootcamperRole | null;
  status: string;
  games: TrackedGame[];
  twitchStreams: Array<{
    id: string;
    streamUrl: string;
    live: boolean;
    title: string | null;
    startedAt: string | null;
  }>;
}

export interface RosterBootcamper extends BootcamperIdentity {
  accounts: PlayerAccount[];
  twitchLogin: string | null;
  role: BootcamperRole | null;
  status: string;
  startDate: string;
  plannedEndDate: string | null;
  actualEndDate: string | null;
  games: Array<Pick<TrackedGame, 'id' | 'status'>>;
  twitchStreams: Array<{ id: string; live: boolean }>;
  userAssociationId?: string | null;
  userId?: string | null;
}

export interface EditableBootcamper extends BootcamperIdentity {
  accounts: PlayerAccount[];
  twitchLogin?: string | null;
  role?: BootcamperRole | null;
  startDate: Date | string;
  plannedEndDate: Date | string | null;
  actualEndDate?: Date | string | null;
}
