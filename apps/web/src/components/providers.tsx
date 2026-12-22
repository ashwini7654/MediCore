"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  SessionProvider,
  type AssistantStreamer,
} from "@/components/session-context";
import { ToastProvider } from "@/components/toast-provider";
import type { Role } from "@/lib/types";

interface ProvidersProps {
  children: ReactNode;
  initialRole?: Role;
  initialAiAvailable?: boolean;
  assistantStreamer?: AssistantStreamer;
}

export function Providers({
  children,
  initialRole,
  initialAiAvailable,
  assistantStreamer,
}: ProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <SessionProvider
          initialRole={initialRole}
          initialAiAvailable={initialAiAvailable}
          assistantStreamer={assistantStreamer}
        >
          {children}
        </SessionProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
