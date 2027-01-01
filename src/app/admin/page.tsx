import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { adminStore } from '@/lib/db';
import { AdminPanel } from './admin-panel';

export default async function AdminPage() {
  const session = await auth();
  if (!session?.user?.isAdmin) redirect('/');

  return <AdminPanel users={await adminStore.listUsers()} />;
}
