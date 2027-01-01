'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSession } from '@/lib/auth-client';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Modal } from '@/components/ui/modal';
import { Badge } from '@/components/ui/badge';
import { Hint } from '@/components/ui/tooltip';
import LiveGamesSection from './LiveGamesSection';
import { ListSwitcher } from '@/components/list-switcher';
import { GameProfileLinks } from '@/components/game-profile-links';
import { MAX_STREAMS, STREAM_DRAG_TYPE, StreamStage } from '@/components/stream-stage';
import { useListPreference } from '@/lib/use-list-preference';
import type { PlayerAccount } from '@/lib/players';
import { regionLabel } from '@/lib/regions';
import { Check, GripVertical, Play, RotateCcw, X } from 'lucide-react';

interface Bootcamper {
  id: string;
  name?: string | null;
  summonerName: string;
  region: string;
  riotId: string | null;
  accountId: string | null;
  accounts: PlayerAccount[];
  twitchLogin: string | null;
  role: string | null;
  status: string;
  games: Game[];
  twitchStreams: TwitchStream[];
}

interface Perks{
  perkIds: number[];
  perkStyle: number;
  perkSubStyle: number;
}

interface Game {
  id: string;
  riotGameId: string;
  startedAt: string;
  endedAt: string | null;
  status: string;
  matchData?: {
    participants?: Array<{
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
      perks: Perks;
    }>;
  };
}

interface TwitchStream {
  id: string;
  streamUrl: string;
  live: boolean;
  title: string | null;
  startedAt: string | null;
}

// Same surface as .card-modern, minus its backdrop blur, which would offset the fixed drag preview.
const surfaceClass = 'rounded-xl border border-gray-700/50 bg-gradient-to-br from-[#0a0a0a] to-[#1a1a1a] shadow-[0_8px_32px_rgba(0,0,0,0.3)]';
const panelClass = `${surfaceClass} p-4 sm:p-6`;
const isStreaming = (bootcamper: Bootcamper) => Boolean(bootcamper.twitchStreams?.[0]?.live);
const displayName = (bootcamper: Bootcamper) => bootcamper.name || bootcamper.summonerName;

export default function Home() {
  const { data: session } = useSession();
  return <Dashboard key={session?.user.id ?? 'guest'} session={session} />;
}

function Dashboard({ session }: { session: ReturnType<typeof useSession>['data'] }) {
  const [bootcampers, setBootcampers] = useState<Bootcamper[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [teammatesOnly, setTeammatesOnly] = useState(false);
  const [selectedLobbyId, setSelectedLobbyId] = useState<string | null>(null);
  const [selectedStreamers, setSelectedStreamers] = useState<string[]>([]);
  // False until the user picks streams; the first live ones are shown meanwhile.
  const [explicitSelection, setExplicitSelection] = useState(false);
  const [layoutLoaded, setLayoutLoaded] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const user = session?.user;
  const [currentList, setCurrentList] = useListPreference(user?.isAdmin);

  const fetchData = useCallback(() => {
    const listType = user ? currentList : 'default';
    return fetch(`/api/bootcampers?listType=${listType}`)
      .then((response) => response.json())
      .then((data) => setBootcampers(data))
      .catch((error) => console.error('Error fetching data:', error))
      .finally(() => setIsLoading(false));
  }, [user, currentList]);

  useEffect(() => {
    fetchData();
    // Refresh data every 30 seconds
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // Load saved layout for authenticated users
  useEffect(() => {
    if (!session?.user) return;

    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/user/layout');
        if (!res.ok) return;
        const data = await res.json();
        if (!mounted) return;
        if (Array.isArray(data?.selectedStreamers)) {
          setSelectedStreamers(data.selectedStreamers);
          setExplicitSelection(data.explicitSelection ?? data.selectedStreamers.length > 0);
        }
        setLayoutLoaded(true);
      } catch (err) {
        console.error('Failed to load user layout', err);
      }
    })();

    return () => { mounted = false; };
  }, [session?.user]);

  // Persist layout for authenticated users when selection changes (debounced).
  // Waiting for the load keeps the initial empty state from overwriting it.
  useEffect(() => {
    if (!session?.user || !layoutLoaded) return;
    const payload = { selectedStreamers, explicitSelection };
    const id = setTimeout(async () => {
      try {
        await fetch('/api/user/layout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch (err) {
        console.error('Failed to save user layout', err);
      }
    }, 500);

    return () => clearTimeout(id);
  }, [session?.user, layoutLoaded, selectedStreamers, explicitSelection]);

  const liveStreamers = bootcampers.filter((b) => isStreaming(b) && b.twitchLogin);
  const inGameBootcampers = bootcampers.filter((b) => b.status === 'in_game');

  // Live streamers who share a game with another live streamer
  const gameGroups = new Map<string, Bootcamper[]>();
  for (const bootcamper of liveStreamers) {
    const game = bootcamper.games?.[0];
    if (bootcamper.status !== 'in_game' || game?.status !== 'in_progress') continue;
    gameGroups.set(game.riotGameId, [...(gameGroups.get(game.riotGameId) ?? []), bootcamper]);
  }
  const teammateStreamers = [...gameGroups.values()].find((group) => group.length > 1) ?? [];
  const showingTeammates = teammatesOnly && teammateStreamers.length > 1;

  const chosen = showingTeammates
    ? teammateStreamers
    : explicitSelection
      ? selectedStreamers.flatMap((id) => liveStreamers.find((s) => s.id === id) ?? [])
      : liveStreamers;
  const streamsToShow = chosen.slice(0, MAX_STREAMS);
  const shownIds = streamsToShow.map((s) => s.id);
  const canAdd = shownIds.length < MAX_STREAMS;

  const showStreams = (ids: string[]) => {
    setTeammatesOnly(false);
    setExplicitSelection(true);
    // Remember offline picks so they come back when those streamers go live again.
    setSelectedStreamers((previous) => [
      ...ids,
      ...previous.filter((id) => !liveStreamers.some((s) => s.id === id)),
    ]);
  };

  const toggleStream = (id: string) => {
    if (shownIds.includes(id)) showStreams(shownIds.filter((other) => other !== id));
    else if (canAdd) showStreams([...shownIds, id]);
  };

  const resetLayout = () => {
    setTeammatesOnly(false);
    setExplicitSelection(false);
    setSelectedStreamers([]);
  };

  const selectedLobby = inGameBootcampers.find((b) => b.id === selectedLobbyId);
  const lobbyGroup = selectedLobby?.games?.[0]?.riotGameId
    ? inGameBootcampers.filter((b) => b.games?.[0]?.riotGameId === selectedLobby.games[0].riotGameId)
    : selectedLobby ? [selectedLobby] : [];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-lg">Loading dashboard...</div>
      </div>
    );
  }

  const stats = [
    { label: 'Bootcampers', value: bootcampers.length, dot: 'bg-emerald-500' },
    { label: 'Live Streams', value: liveStreamers.length, dot: 'bg-red-500 animate-pulse' },
    { label: 'In Game', value: inGameBootcampers.length, dot: 'bg-green-500 animate-pulse' },
  ];

  const bootcamperGrid = (list: Bootcamper[], empty: string) => list.length ? (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {list.map((bootcamper) => (
        <BootcamperCard
          key={bootcamper.id}
          bootcamper={bootcamper}
          isSelected={shownIds.includes(bootcamper.id)}
          canAdd={canAdd}
          onToggle={toggleStream}
          onDragChange={setDraggingId}
        />
      ))}
    </div>
  ) : (
    <p className="py-8 text-center text-sm text-gray-500">{empty}</p>
  );

  return (
    <div className="min-h-screen bg-black">
      <div className="mx-auto w-full max-w-screen-2xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 animate-fade-in">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-white via-gray-200 to-gray-400 bg-clip-text text-transparent">
              Korean Bootcamp
            </h1>
            <p className="mt-1 text-gray-400">
              Real-time tracking of League of Legends players during their Korean soloq journey
            </p>
          </div>
          {session?.user && <ListSwitcher currentList={currentList} onSwitch={setCurrentList} />}
        </div>

        <dl className="grid grid-cols-3 gap-3 animate-fade-in">
          {stats.map((stat) => (
            <div key={stat.label} className={`${surfaceClass} p-4`}>
              <dt className="flex items-center gap-2 text-sm text-gray-400">
                <span className={`size-2 rounded-full ${stat.dot}`} />
                {stat.label}
              </dt>
              <dd className="mt-1 text-3xl font-bold text-white">{stat.value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-4">
          <section aria-labelledby="streams-heading" className={`${panelClass} space-y-4 xl:col-span-3`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="streams-heading" className="text-xl font-semibold text-white">Live Streams</h2>
              <div className="flex items-center gap-2 text-sm">
                {teammateStreamers.length > 1 && (
                  <Hint label="Show streamers who are in the same game">
                    <button
                      type="button"
                      aria-pressed={showingTeammates}
                      onClick={() => setTeammatesOnly(!showingTeammates)}
                      className={`rounded-lg px-3 py-1.5 ${showingTeammates ? 'bg-purple-500 text-white' : 'bg-neutral-800 text-gray-300 hover:bg-neutral-700'}`}
                    >
                      Same game
                    </button>
                  </Hint>
                )}
                {explicitSelection && (
                  <Hint label="Go back to showing the first live streams">
                    <button type="button" onClick={resetLayout} className="flex items-center gap-2 rounded-lg bg-neutral-800 px-3 py-1.5 text-gray-300 hover:bg-neutral-700">
                      <RotateCcw className="size-3.5" />
                      Reset layout
                    </button>
                  </Hint>
                )}
              </div>
            </div>

            {liveStreamers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {liveStreamers.map((streamer) => {
                  const shown = shownIds.includes(streamer.id);
                  return (
                    <button
                      key={streamer.id}
                      type="button"
                      aria-pressed={shown}
                      disabled={!shown && !canAdd}
                      onClick={() => toggleStream(streamer.id)}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-40 ${shown ? 'border-purple-400 bg-purple-500/20 text-white' : 'border-neutral-700 text-gray-300 hover:border-neutral-500'}`}
                    >
                      {shown ? <Check className="size-3.5" /> : <span className="size-2 rounded-full bg-red-500" />}
                      {displayName(streamer)}
                    </button>
                  );
                })}
                <span className="ml-auto text-xs text-gray-500">{shownIds.length}/{MAX_STREAMS} showing</span>
              </div>
            )}

            <StreamStage
              streams={streamsToShow.map((s) => ({ id: s.id, title: displayName(s), twitchLogin: s.twitchLogin! }))}
              onChange={showStreams}
              incomingId={draggingId}
              emptyMessage={liveStreamers.length ? (
                <>
                  <p className="text-lg font-semibold text-gray-100">No streams selected</p>
                  <p className="mt-1 text-sm">Pick a streamer above, or drag a live bootcamper here.</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-semibold text-gray-100">No live streams</p>
                  <p className="mt-1 text-sm">Streams will appear here when bootcampers go live.</p>
                </>
              )}
            />
          </section>

          <section aria-labelledby="games-heading" className={panelClass}>
            <div className="mb-4 flex items-center justify-between">
              <h2 id="games-heading" className="text-xl font-semibold text-white">Live Games</h2>
              {inGameBootcampers.length > 0 && (
                <span className="text-sm text-gray-400">{inGameBootcampers.length} in game</span>
              )}
            </div>
            <LiveGamesSection
              inGameBootcampers={inGameBootcampers}
              onLobbyClick={setSelectedLobbyId}
            />
          </section>
        </div>

        <Modal
          isOpen={selectedLobbyId !== null}
          onClose={() => setSelectedLobbyId(null)}
          title="Game Lobby Details"
          maxWidth="6xl"
        >
          {selectedLobbyId && (
            <LiveGamesSection
              inGameBootcampers={lobbyGroup}
              expandedByDefault={true}
              focusBootcamperId={selectedLobbyId}
              focusOnly={true}
            />
          )}
        </Modal>

        <section aria-labelledby="bootcampers-heading" className={panelClass}>
          <div className="mb-4 flex items-center justify-between">
            <h2 id="bootcampers-heading" className="text-xl font-semibold text-white">All Bootcampers</h2>
            <span className="text-sm text-gray-400">{bootcampers.length} total</span>
          </div>
          <Tabs defaultValue="all" className="w-full">
            <TabsList className="bg-neutral-900 border border-neutral-800">
              <TabsTrigger value="all" className="data-[state=active]:bg-neutral-800 cursor-pointer">All</TabsTrigger>
              <TabsTrigger value="live" className="data-[state=active]:bg-neutral-800 cursor-pointer">In Game</TabsTrigger>
              <TabsTrigger value="streaming" className="data-[state=active]:bg-neutral-800 cursor-pointer">Streaming</TabsTrigger>
            </TabsList>
            <TabsContent value="all" className="mt-4">
              {bootcamperGrid(bootcampers, 'No bootcampers yet.')}
            </TabsContent>
            <TabsContent value="live" className="mt-4">
              {bootcamperGrid(inGameBootcampers, 'Nobody is in game right now.')}
            </TabsContent>
            <TabsContent value="streaming" className="mt-4">
              {bootcamperGrid(liveStreamers, 'Nobody is streaming right now.')}
            </TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  );
}

function BootcamperCard({ bootcamper, isSelected, canAdd, onToggle, onDragChange }: {
  bootcamper: Bootcamper;
  isSelected: boolean;
  canAdd: boolean;
  onToggle: (id: string) => void;
  onDragChange: (id: string | null) => void;
}) {
  const live = isStreaming(bootcamper) && Boolean(bootcamper.twitchLogin);

  return (
    <div
      draggable={live}
      onDragStart={(e) => {
        e.dataTransfer.setData(STREAM_DRAG_TYPE, bootcamper.id);
        e.dataTransfer.effectAllowed = 'copy';
        // Changing the page during dragstart makes Chrome cancel the drag.
        setTimeout(() => onDragChange(bootcamper.id));
      }}
      onDragEnd={() => onDragChange(null)}
      className={`rounded-xl border bg-black/40 p-4 transition-colors hover:bg-black/60 ${isSelected ? 'border-purple-500/60' : 'border-neutral-800 hover:border-neutral-700'} ${live ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {live && <GripVertical aria-hidden="true" className="size-4 shrink-0 text-gray-600" />}
          <h3 className="truncate font-medium text-white">{displayName(bootcamper)}</h3>
          {bootcamper.role && <Badge variant="secondary" className="capitalize">{bootcamper.role}</Badge>}
        </div>
        <div className="flex shrink-0 gap-1">
          {bootcamper.status === 'in_game' && <Badge className="bg-green-500/15 text-green-400">In game</Badge>}
          {isStreaming(bootcamper) && <Badge className="bg-purple-500/15 text-purple-300">Live</Badge>}
        </div>
      </div>

      <ul className="mt-3 space-y-1">
        {bootcamper.accounts.map((account) => (
          <li key={account.id} className="flex items-center gap-2 text-xs text-gray-400">
            <Badge variant="outline">{regionLabel(account.region)}</Badge>
            <span className="truncate">{account.riotId || account.summonerName}</span>
            <GameProfileLinks
              riotId={account.riotId}
              summonerName={account.summonerName}
              region={account.region}
              size="sm"
              className="ml-auto shrink-0"
            />
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between gap-2">
        {bootcamper.twitchLogin ? (
          <a
            href={`https://www.twitch.tv/${bootcamper.twitchLogin}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 text-xs text-gray-400 hover:text-purple-400"
          >
            <svg className="size-3 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/>
            </svg>
            <span className="truncate">{bootcamper.twitchLogin}</span>
          </a>
        ) : <span />}
        {live && (
          <button
            type="button"
            onClick={() => onToggle(bootcamper.id)}
            disabled={!canAdd && !isSelected}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40 ${isSelected ? 'bg-purple-500 text-white hover:bg-purple-600' : 'bg-neutral-800 text-gray-300 hover:bg-neutral-700'}`}
          >
            {isSelected ? <X className="size-3" /> : <Play className="size-3" />}
            {isSelected ? 'Stop watching' : 'Watch'}
          </button>
        )}
      </div>
    </div>
  );
}
