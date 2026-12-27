import { createAuthClient } from 'better-auth/react';
import { inferAdditionalFields, usernameClient } from 'better-auth/client/plugins';
import type { authServer } from './auth';

export const authClient = createAuthClient({
  plugins: [usernameClient(), inferAdditionalFields<typeof authServer>()],
});

export function useSession() {
  const session = authClient.useSession();
  return {
    ...session,
    status: session.isPending ? 'loading' : session.data ? 'authenticated' : 'unauthenticated',
  } as const;
}
