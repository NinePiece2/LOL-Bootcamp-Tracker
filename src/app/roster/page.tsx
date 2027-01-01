'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSession } from '@/lib/auth-client';
import { useRouter } from 'next/navigation';
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/ui/data-table';
import { AddBootcamperDialog } from '@/components/add-bootcamper-dialog';
import { EditBootcamperDialog } from '@/components/edit-bootcamper-dialog';
import { SelectBootcamperDialog } from '@/components/select-bootcamper-dialog';
import { ListSwitcher } from '@/components/list-switcher';
import { GameProfileLinks } from '@/components/game-profile-links';
import { format } from 'date-fns';
import { Pencil, Trash2, Plus } from 'lucide-react';
import { useToast } from '@/components/ui/toast';
import type { PlayerAccount } from '@/lib/players';
import { regionLabel } from '@/lib/regions';
import { Hint } from '@/components/ui/tooltip';

interface Game {
  id: string;
  status: string;
}

interface TwitchStream {
  id: string;
  live: boolean;
}

interface Bootcamper {
  id: string;
  name?: string | null;
  summonerName: string;
  riotId?: string | null;
  accounts: PlayerAccount[];
  twitchLogin: string | null;
  role: string | null;
  status: string;
  startDate: string;
  plannedEndDate: string | null;
  actualEndDate: string | null;
  games: Game[];
  twitchStreams: TwitchStream[];
  userAssociationId?: string | null;
  userId?: string | null;
}

const ROLE_COLORS: Record<string, string> = {
  pro: 'bg-yellow-500',
  streamer: 'bg-purple-500',
  rookie: 'bg-blue-500',
};

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const formatDate = (value: string | null) => (value ? format(new Date(value), 'MMM d, yyyy') : '');

// Filtering and searching match the text shown in the table, not the stored values.
const statusText = (player: Bootcamper) => [
  player.status === 'in_game' && 'In Game',
  player.twitchStreams?.length > 0 && 'Live',
].filter(Boolean).join(' ') || 'Idle';
const playerText = (player: Bootcamper) => [
  player.name,
  ...player.accounts.flatMap((account) => [account.summonerName, account.riotId]),
].filter(Boolean).join(' ');
const serverText = (player: Bootcamper) =>
  [...new Set(player.accounts.map((account) => regionLabel(account.region)))].join(', ');
const roleText = (player: Bootcamper) => (player.role ? capitalize(player.role) : '');

const dateColumn = (
  id: 'startDate' | 'plannedEndDate',
  header: string,
): ColumnDef<Bootcamper, unknown> => ({
  id,
  header,
  accessorFn: (row) => row[id] ?? '',
  enableColumnFilter: false,
  cell: ({ row }) => row.original[id]
    ? <span className="whitespace-nowrap">{formatDate(row.original[id])}</span>
    : <span className="text-gray-400">—</span>,
});

const textColumn = (
  id: string,
  header: string,
  text: (player: Bootcamper) => string,
  cell: (player: Bootcamper) => React.ReactNode,
): ColumnDef<Bootcamper, unknown> => ({
  id,
  header,
  accessorFn: text,
  filterFn: 'includesString',
  cell: ({ row }) => cell(row.original),
});

export default function RosterPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [bootcampers, setBootcampers] = useState<Bootcamper[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showSelectDialog, setShowSelectDialog] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Looked up by ID so the edit dialog sees refetched accounts.
  const editingBootcamper = bootcampers.find((player) => player.id === editingId) ?? null;
  const [search, setSearch] = useState('');
  const { toast } = useToast();
  
  const [selection, setSelection] = useState<{
    user: NonNullable<typeof session>['user'];
    list: 'default' | 'user';
  } | null>(null);
  const currentList = session?.user && selection?.user === session.user
    ? selection.list
    : session?.user && !session.user.isAdmin ? 'user' : 'default';
  const setCurrentList = (list: 'default' | 'user') => {
    if (session?.user) setSelection({ user: session.user, list });
  };

  // Redirect if not authenticated
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/');
    }
  }, [status, router]);

  const user = session?.user;
  const fetchBootcampers = useCallback(() => {
    const listType = user ? currentList : 'default';
    return fetch(`/api/bootcampers?listType=${listType}`)
      .then((response) => response.json())
      .then((data) => setBootcampers(data))
      .catch((error) => console.error('Error fetching bootcampers:', error))
      .finally(() => setIsLoading(false));
  }, [user, currentList]);

  useEffect(() => {
    if (user) {
      fetchBootcampers();
    }
  }, [user, fetchBootcampers]);

  const statusTemplate = (props: Bootcamper) => {
    const isLive = props.status === 'in_game';
    const isStreaming = props.twitchStreams && props.twitchStreams.length > 0;
    
    return (
      <div className="flex gap-2 justify-center">
        {isLive && <Badge variant="destructive">In Game</Badge>}
        {isStreaming && <Badge className="bg-purple-600">Live</Badge>}
        {!isLive && !isStreaming && <Badge variant="secondary">Idle</Badge>}
      </div>
    );
  };

  const twitchTemplate = (props: Bootcamper) => {
    if (!props.twitchLogin) return <span className="text-gray-400">—</span>;
    
    return (
      <a
        href={`https://www.twitch.tv/${props.twitchLogin}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-purple-600 hover:underline"
      >
        {props.twitchLogin}
      </a>
    );
  };

  const summonerTemplate = (props: Bootcamper) => {
    return (
      <div className="flex flex-col items-center gap-1">
        {props.name && <span className="font-medium">{props.name}</span>}
        {props.accounts.map((account) => (
          <div key={account.id} className="flex items-center gap-2">
            <Badge variant="outline">{regionLabel(account.region)}</Badge>
            <span className={props.name ? 'text-sm text-gray-400' : 'font-medium'}>
              {account.riotId || account.summonerName}
            </span>
            <GameProfileLinks
              riotId={account.riotId}
              summonerName={account.summonerName}
              region={account.region}
              size="sm"
            />
          </div>
        ))}
      </div>
    );
  };

  const roleTemplate = (props: Bootcamper) => {
    if (!props.role) return <span className="text-gray-400">—</span>;
    return <Badge className={ROLE_COLORS[props.role] || ''}>{capitalize(props.role)}</Badge>;
  };

  const actionsTemplate = (props: Bootcamper) => {
    // Only admins can edit canonical/default bootcampers.
    const canEdit = Boolean(session?.user?.isAdmin);
    // Allow delete if admin OR this row is a user association owned by current user
    const canDelete = Boolean(
      session?.user?.isAdmin || (props.userAssociationId && props.userId === session?.user?.id)
    );

    return (
      <div className="flex gap-2 justify-center">
        {canEdit && (
          <Hint label="Edit bootcamper and accounts">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditingId(props.id)}
              aria-label={`Edit ${props.name || props.summonerName}`}
              className="h-8 px-2"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </Hint>
        )}
        {canDelete && (
          <Hint label="Remove from list">
            <Button
              size="sm"
              variant="destructive"
              onClick={() => handleDelete(props.id)}
              aria-label={`Remove ${props.name || props.summonerName}`}
              className="h-8 px-2"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </Hint>
        )}
        {!canEdit && !canDelete && <span className="text-sm text-gray-400">—</span>}
      </div>
    );
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to remove this bootcamper from your list?')) return;

  try {
      // Find bootcamper in current list to determine if this is an association
      const bc = bootcampers.find(b => b.id === id);

      let response: Response;
      if (bc && bc.userAssociationId) {
        // Delete the user association
        response = await fetch(`/api/user-bootcampers/${bc.userAssociationId}`, { method: 'DELETE' });
      } else {
        // Admin deletion of canonical bootcamper (or legacy user row)
        response = await fetch(`/api/bootcampers/${id}`, { method: 'DELETE' });
      }

      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: 'Unknown' }));
        throw new Error(err?.error || 'Failed to delete bootcamper');
      }

      toast({ title: 'Bootcamper removed', variant: 'success', description: 'Bootcamper removed from your list.' });
      fetchBootcampers();
    } catch (error) {
      console.error('Error deleting bootcamper:', error);
      toast({ title: 'Failed to remove', variant: 'error', description: error instanceof Error ? error.message : 'Failed to delete bootcamper' });
    }
  };

  // Determine which dialog to show based on user role and current list
  const handleAddClick = () => {
    if (session?.user?.isAdmin && currentList === 'default') {
      // Admins can create new default bootcampers
      setShowAddDialog(true);
    } else {
      // Regular users or admins on their personal list select from defaults
      setShowSelectDialog(true);
    }
  };

  const getAddButtonText = () => {
    if (session?.user?.isAdmin && currentList === 'default') {
      return 'Add New Bootcamper';
    }
    return 'Add from Default List';
  };

  if (status === 'loading' || isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-lg">Loading...</div>
      </div>
    );
  }

  // Show nothing while redirecting
  if (!session?.user) {
    return null;
  }

  const columns: ColumnDef<Bootcamper, unknown>[] = [
    textColumn('summonerName', 'Summoner', playerText, summonerTemplate),
    textColumn('region', 'Server', serverText, (player) => serverText(player)),
    textColumn('status', 'Status', statusText, statusTemplate),
    textColumn('role', 'Role', roleText, roleTemplate),
    { ...textColumn('twitchLogin', 'Twitch', (player) => player.twitchLogin ?? '', twitchTemplate), enableColumnFilter: false },
    dateColumn('startDate', 'Start Date'),
    dateColumn('plannedEndDate', 'End Date'),
  ];
  if (session.user.isAdmin || currentList === 'user') {
    columns.push({
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }) => actionsTemplate(row.original),
    });
  }

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <h1 className="text-3xl font-bold dark:text-white">Bootcamp Roster</h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">
              Tracking {bootcampers.length} bootcampers
            </p>
          </div>
          <ListSwitcher currentList={currentList} onSwitch={setCurrentList} />
        </div>
        <Button onClick={handleAddClick} className="flex items-center gap-2">
          <Plus className="h-4 w-4" />
          {getAddButtonText()}
        </Button>
      </div>

      <DataTable
        columns={columns}
        data={bootcampers}
        search={search}
        onSearchChange={setSearch}
        getRowId={(row) => row.id}
        getSearchText={(row) => [playerText(row), serverText(row), statusText(row), roleText(row), row.twitchLogin].filter(Boolean).join(' ')}
        showColumnFilters
        pageSize={20}
      />

      {/* Admin dialog for creating new bootcampers */}
      <AddBootcamperDialog
        open={showAddDialog}
        onOpenChange={setShowAddDialog}
        onSuccess={fetchBootcampers}
        currentList={currentList}
      />

      {/* Selection dialog for choosing from default list */}
      <SelectBootcamperDialog
        open={showSelectDialog}
        onOpenChange={setShowSelectDialog}
        onSuccess={fetchBootcampers}
      />

      <EditBootcamperDialog
        bootcamper={editingBootcamper}
        open={!!editingBootcamper}
        onOpenChange={(open) => !open && setEditingId(null)}
        onSuccess={fetchBootcampers}
      />
    </div>
  );
}
