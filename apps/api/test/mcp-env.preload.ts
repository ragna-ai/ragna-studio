// Must have no imports: @repo/config reads env at first import, and MCP_ENABLED is off in .env.
process.env.MCP_ENABLED = 'true';
