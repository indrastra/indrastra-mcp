export const INDRASTRA_MCP_LOGO_URL = "https://raw.githubusercontent.com/indrastra/indrastra-mcp/main/public/indrastra-mcp-transparent.png";

export function brandLogoHtml(): string {
  return '<a class="brand" href="/" aria-label="IndraStra MCP home"><img src="' + INDRASTRA_MCP_LOGO_URL + '" alt="IndraStra MCP"></a>';
}

export const brandLogoCss = `.brand{display:inline-flex;align-items:center;color:var(--ink);text-decoration:none}.brand img{display:block;width:178px;height:auto;max-height:44px;object-fit:contain}@media(max-width:620px){.brand img{width:145px;max-height:38px}}`;