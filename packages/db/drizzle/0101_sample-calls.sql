-- Sample agent activity's calls (PRD 113, part A2), so reports and the
-- removal read only them. Waits at most 5 s for agent_tool_calls' lock, so a
-- long query ahead of it fails the migration instead of queueing every tool
-- call behind it; run it again when that's done. Migrations run in one
-- transaction, so it's reset at the end.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE INDEX "agent_tool_calls_sample_idx" ON "agent_tool_calls" USING btree ("created_at") WHERE "agent_tool_calls"."id" like 'sample\_mcp\_%';