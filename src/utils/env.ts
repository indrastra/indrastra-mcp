export interface RateLimitBinding {
  limit(options: { key: string; delta?: number }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: D1Database;
  MCP_SERVER_NAME?: string;
  MCP_SERVER_VERSION?: string;
  ATOM_FEED_URL?: string;
  OAI_PMH_BASE_URL?: string;
  DEPLOYMENT_STAGE?: string;
  HARVEST_TRIGGER_TOKEN?: string;
  MCP_AUTH_REQUIRED?: string;
  APP_BASE_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  TERMS_URL?: string;
  PRIVACY_URL?: string;
  PORTAL_TERMS_VERSION?: string;
  COMMUNITY_DAILY_QUOTA?: string;
  INSTITUTIONAL_DAILY_QUOTA?: string;
  PARTNER_DAILY_QUOTA?: string;
  CPAAS_API_KEY?: string;
  CPAAS_API_URL?: string;
  CPAAS_FROM_EMAIL?: string;
  CPAAS_FROM_NAME?: string;
  /** @deprecated Temporary compatibility for the existing staging secret name. */
  ZEPTOMAIL_API_KEY?: string;
  MCP_COMMUNITY_RATE_LIMITER?: RateLimitBinding;
  MCP_INSTITUTIONAL_RATE_LIMITER?: RateLimitBinding;
  MCP_PARTNER_RATE_LIMITER?: RateLimitBinding;
  REGISTRATION_RATE_LIMITER?: RateLimitBinding;
  EMAIL_RATE_LIMITER?: RateLimitBinding;
}
