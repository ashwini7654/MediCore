export const webEnv = {
  appName: process.env.NEXT_PUBLIC_APP_NAME ?? "MediCore",
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
  analyticsUrl:
    process.env.NEXT_PUBLIC_ANALYTICS_URL ?? "http://localhost:8000",
  aiEnabled: process.env.NEXT_PUBLIC_AI_ENABLED !== "false",
} as const;
