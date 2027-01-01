'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';

interface AdminUser {
  id: string;
  username: string;
  name: string | null;
  email: string;
  isAdmin: boolean;
  createdAt: Date;
}

type PendingAction = { type: 'wipe' } | { type: 'promote'; user: AdminUser };

export function AdminPanel({ users }: { users: AdminUser[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const confirm = async () => {
    if (!pending) return;
    setIsSaving(true);
    try {
      const response = pending.type === 'wipe'
        ? await fetch('/api/admin/peak-ranks', { method: 'DELETE' })
        : await fetch(`/api/admin/users/${encodeURIComponent(pending.user.id)}`, { method: 'PATCH' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);

      toast(pending.type === 'wipe'
        ? { title: 'Peak ranks wiped', variant: 'success', description: `Cleared ${data.wiped} account(s).` }
        : { title: 'Admin added', variant: 'success', description: `${pending.user.username} is now an admin.` });
      setPending(null);
      router.refresh();
    } catch (error) {
      toast({
        title: 'Action failed',
        variant: 'error',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const columns: ColumnDef<AdminUser, unknown>[] = [
    { accessorKey: 'username', header: 'Username' },
    { id: 'name', accessorFn: (user) => user.name ?? '', header: 'Name' },
    { accessorKey: 'email', header: 'Email' },
    {
      accessorKey: 'createdAt',
      header: 'Joined',
      cell: ({ row }) => format(row.original.createdAt, 'MMM d, yyyy'),
    },
    {
      id: 'role',
      accessorFn: (user) => (user.isAdmin ? 'Admin' : 'User'),
      header: 'Role',
      cell: ({ row }) => row.original.isAdmin
        ? <Badge className="bg-purple-600">Admin</Badge>
        : <Badge variant="secondary">User</Badge>,
    },
    {
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      cell: ({ row }) => row.original.isAdmin ? <span className="text-gray-400">—</span> : (
        <Button
          size="sm"
          variant="outline"
          onClick={() => setPending({ type: 'promote', user: row.original })}
          aria-label={`Make ${row.original.username} an admin`}
        >
          Make admin
        </Button>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-3xl font-bold dark:text-white">Admin</h1>
        <p className="text-gray-400 mt-1">Season maintenance and user management</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New season reset</CardTitle>
          <CardDescription>
            Wipe the peak rank of every tracked account. Current ranks and match history are kept.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" onClick={() => setPending({ type: 'wipe' })}>
            Wipe all peak ranks
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-xl font-semibold dark:text-white">Users ({users.length})</h2>
        <DataTable
          columns={columns}
          data={users}
          search={search}
          onSearchChange={setSearch}
          getRowId={(user) => user.id}
          getSearchText={(user) => [user.username, user.name, user.email].filter(Boolean).join(' ')}
          pageSize={20}
          itemLabel="users"
        />
      </div>

      <Dialog open={!!pending} onOpenChange={(open) => !open && !isSaving && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pending?.type === 'promote' ? `Make ${pending.user.username} an admin?` : 'Wipe all peak ranks?'}
            </DialogTitle>
            <DialogDescription>
              {pending?.type === 'promote'
                ? `${pending.user.email} will be able to manage the default roster, other admins and season resets.`
                : 'This permanently clears peak ranks for all accounts, including those on personal lists. It cannot be undone. Do this after the new season has started, or the next rank refresh will record last season’s rank again.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)} disabled={isSaving}>Cancel</Button>
            <Button
              variant={pending?.type === 'wipe' ? 'destructive' : 'default'}
              onClick={confirm}
              disabled={isSaving}
            >
              {isSaving ? 'Saving…' : pending?.type === 'promote' ? 'Make admin' : 'Wipe peak ranks'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
