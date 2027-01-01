'use client';

import { useState } from 'react';
import { Plus, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RegionSelect } from '@/components/region-select';
import { useToast } from '@/components/ui/toast';
import type { PlayerAccount } from '@/lib/players';
import { regionLabel } from '@/lib/regions';

type Request = (path: string, method: string, body?: unknown) => Promise<boolean>;

function AccountRow({ account, canRemove, busy, request }: {
  account: PlayerAccount;
  canRemove: boolean;
  busy: boolean;
  request: Request;
}) {
  const savedRiotId = account.riotId || account.summonerName;
  const [riotId, setRiotId] = useState(savedRiotId);
  const [region, setRegion] = useState(account.region);
  const dirty = riotId.trim() !== savedRiotId || region !== account.region;
  const description = `${savedRiotId} (${regionLabel(account.region)})`;

  const save = () => {
    if (!confirm('If this points to a different Riot account, its ranks and game history are reset. Continue?')) return;
    request(`/${account.id}`, 'PATCH', { account: { riotId: riotId.trim(), region } });
  };

  return (
    <li className="space-y-2 rounded-lg border p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
        <Input aria-label={`Riot ID for ${description}`} value={riotId} onChange={(event) => setRiotId(event.target.value)} />
        <RegionSelect label={`Server for ${description}`} value={region} onValueChange={setRegion} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {account.isPrimary ? (
          <span className="mr-auto flex items-center gap-1 text-sm text-amber-400">
            <Star className="size-4 fill-current" /> Primary account
          </span>
        ) : (
          <Button type="button" size="sm" variant="ghost" className="mr-auto" disabled={busy}
            onClick={() => request(`/${account.id}`, 'PATCH', { makePrimary: true })}>
            <Star className="size-4" /> Make primary
          </Button>
        )}
        {dirty && (
          <Button type="button" size="sm" disabled={busy || !riotId.trim()} onClick={save}>
            Save account
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={busy || !canRemove}
          aria-label={`Remove ${description}`}
          onClick={() => {
            if (confirm(`Remove ${description} and its game history?`)) request(`/${account.id}`, 'DELETE');
          }}>
          <Trash2 className="size-4" /> Remove
        </Button>
      </div>
    </li>
  );
}

/** Adds, edits and removes a bootcamper's Riot accounts. Each action saves immediately. */
export function AccountManager({ bootcamperId, accounts, onChanged }: {
  bootcamperId: string;
  accounts: PlayerAccount[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [riotId, setRiotId] = useState('');
  const [region, setRegion] = useState('kr');
  const { toast } = useToast();

  const request: Request = async (path, method, body) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/bootcampers/${bootcamperId}/accounts${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error || 'Failed to update accounts');
      }
      toast({ title: 'Accounts updated', variant: 'success' });
      onChanged();
      return true;
    } catch (error) {
      toast({ title: 'Account not saved', description: error instanceof Error ? error.message : undefined, variant: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (await request('', 'POST', { riotId: riotId.trim(), region })) setRiotId('');
  };

  return (
    <section aria-label="Riot accounts" className="space-y-2">
      <h3 className="font-medium">Riot accounts</h3>
      <ul className="space-y-2">
        {accounts.map((account) => (
          <AccountRow
            // Remount when the saved values change so the inputs show them.
            key={`${account.id}:${account.riotId}:${account.region}`}
            account={account}
            canRemove={accounts.length > 1}
            busy={busy}
            request={request}
          />
        ))}
      </ul>
      <div className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
        <Input aria-label="New account Riot ID" placeholder="Another account, e.g. Name#EUW" value={riotId}
          onChange={(event) => setRiotId(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (riotId.trim() && !busy) add();
            }
          }} />
        <RegionSelect label="New account server" value={region} onValueChange={setRegion} />
        <Button type="button" variant="outline" disabled={busy || !riotId.trim()} onClick={add}>
          <Plus className="size-4" /> Add
        </Button>
      </div>
    </section>
  );
}
