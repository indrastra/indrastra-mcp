export interface Env {
  DB: D1Database;
  MCP_SERVER_NAME?: string;
  MCP_SERVER_VERSION?: string;
  ATOM_FEED_URL?: string;
  OAI_PMH_BASE_URL?: string;
  DEPLOYMENT_STAGE?: string;
  HARVEST_TRIGGER_TOKEN?: string;
}
