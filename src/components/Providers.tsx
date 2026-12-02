'use client';

import { ClerkProvider, useAuth } from '@clerk/nextjs';
import { ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

const EnvReadyContext = createContext<{ configured: boolean }>({ configured: false });

export function useBackendConfigured(): boolean {
  return useContext(EnvReadyContext).configured;
}

function hasValidEnvValue(value: string | undefined, placeholderFragment: string): value is string {
  return Boolean(value && !value.includes(placeholderFragment) && value.startsWith('http'));
}

export function Providers({ children }: { children: ReactNode }) {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

  const isConvexReady = hasValidEnvValue(convexUrl, 'your-deployment');
  const isClerkReady = Boolean(clerkKey && !clerkKey.includes('replace_me') && clerkKey.startsWith('pk_'));

  const client = useMemo(() => {
    if (!isConvexReady) {
      return null;
    }
    return new ConvexReactClient(convexUrl);
  }, [convexUrl, isConvexReady]);

  if (!isClerkReady || !client) {
    return (
      <EnvReadyContext.Provider value={{ configured: false }}>
        {children}
      </EnvReadyContext.Provider>
    );
  }

  return (
    <EnvReadyContext.Provider value={{ configured: true }}>
      <ClerkProvider publishableKey={clerkKey}>
        <ConvexProviderWithClerk client={client} useAuth={useAuth}>
          {children}
        </ConvexProviderWithClerk>
      </ClerkProvider>
    </EnvReadyContext.Provider>
  );
}
