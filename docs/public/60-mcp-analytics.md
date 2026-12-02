---
title: MCP analytics
summary: See which agents call your MCP server, how often, how fast and how each call ended, tool by tool, agent by agent and session by session, at Admin → Agents → Analytics. An admin's agent can ask for the same numbers, and with PostHog set up the calls go there too.
section: Operate
updated: 2026-12-02
---

Every site ships with an MCP server for AI agents (see [Agents and the API](/docs/agents-and-the-api)). MCP analytics tells you what those agents do with it: which agents call, which tools they use, which tools fail or run slowly, and what each agent did in one sitting. It's built in, so there's nothing to sign up for, and the numbers sit in **Admin → Agents → Analytics** beside the rest of the admin.

::video{demo="mcp-analytics" title="MCP analytics"}

## What's recorded

Each tool call is logged with:

- the tool, and who called it: the signed-in person, or for a signed-out caller a key made from a hash of their network address (the address itself is never stored);
- the agent: its name and version as it reports them, and the app it belongs to (below);
- the MCP protocol revision it used;
- how long it took and how it ended, with an error type and a short message when it failed (passwords, tokens, email addresses and phone numbers taken out);
- the session it belongs to (below);
- the names of the inputs it sent, such as `experimentId`, but not their values.

Calls that fail before a tool runs are logged too: a tool that doesn't exist (or is switched off) shows as **Unknown tool**, and one the caller may not use as **Not allowed**. They show what agents went looking for. A call that runs out of time is logged as **Timed out**, with how long it ran.

Each day, the server also counts how often each agent asked for the list of tools or started a connection.

Each call is kept for 30 days. Daily totals per tool and per agent are kept for 13 months, so the 90-day view and the trend survive the 30-day clean-up.

## Which agent called

An agent's app is read from what it sends: the client name in the call or in its opening handshake, and failing that its user agent. It's matched against a list of known apps:

Claude Code, Claude Desktop, Claude.ai, Cursor, VS Code, Windsurf, ChatGPT, OpenAI, Codex, Gemini CLI, Goose, Zed, Cline, Roo Code, Continue, LM Studio and MCP Inspector.

Anything else shows as **Other** with the name it gave, like "Other (acme-agent)", and a call with no name and no user agent as **Unknown**. Nothing is guessed. Calls from the tools in a visitor's browser are **Browser (WebMCP)**, and calls you run from Admin → Agents, or approve there, are **Admin panel**.

## Sessions

A session is one agent's run of calls. When the agent sends an id for its conversation, each conversation is a session. Otherwise, calls from the same caller in the same app are one session for as long as they come less than 30 minutes apart.

## The Analytics tab

Open **Admin → Agents** and choose **Analytics**. Pick the last 24 hours, 7 days, 30 days or 90 days, and narrow it to one agent's app with **Harness**. Every number is compared with the period just before. The address keeps the view, the range, the filter and whatever you have open, so a link opens the same thing.

- **Overview**: calls, error rate, how slow the slowest calls are (p95), sessions and callers, a chart of calls and errors, the busiest tools and the apps that call most.
- **Tools**: every tool with its calls, errors, typical (p50) and slow (p95) time, the app that calls it most, its last error and a daily trend. Sort by calls, error rate, p95 or name. Open one to see its errors by type, its slowest calls, the apps that call it, the inputs agents send and the sessions that called it.
- **Clients**: each app and version, with its calls, errors, p95, how often it asked for the list of tools, the tool that fails most for it and when it was last seen. Click one to filter everything to it.
- **Sessions**: each session with when it started, its app, caller, calls, errors, tools and length. Open one for its calls in order, each with how long it took and how it ended.

The 90-day range reads the daily totals, so its percentiles are within about a tenth, and a tool's details and the sessions reach back 30 days.

Admins and read-only viewers can open the tab. Only admins can change its settings, and each change is in the audit log. Until an agent has called, the tab shows the MCP endpoint and how to connect one.

## Keep arguments and responses

By default only the names of a call's inputs are kept. Turn on **Keep arguments and responses** under the Overview to keep each call's inputs and what the tool returned, up to 2 KB each, with passwords, tokens, email addresses and phone numbers taken out. A tool's details then show its recent calls in full. Calls to admin tools are never kept in full. Turning it off stops keeping new ones; what was kept goes with its call after 30 days.

## Ask your agent

Admins' agents get a read-only tool, `get_mcp_usage`, with the same numbers as the tab: totals against the period before, each tool, and each app and version. Give it a range (`24h`, `7d`, `30d` or `90d`) and, if you like, a harness. Ask, for example, "which of my MCP tools fail most this week, and from which agent?"

## Send to PostHog

If you use PostHog, the same calls can go to PostHog's MCP analytics as well, in its own format, so its MCP dashboards fill too. Once `POSTHOG_PROJECT_KEY` is set on the server, they're sent unless you turn off **Send MCP events to PostHog** under the Overview. Without the key, or with the switch off, no MCP data leaves your server.

- Tool calls are sent as `$mcp_tool_call` (calls to a tool that doesn't exist as `$mcp_unknown_tool`), tool lists as `$mcp_tools_list` and handshakes as `$mcp_initialize`, with PostHog's `$mcp_*` properties.
- Each event is about the signed-in person's id, or the hashed key of a signed-out caller, never an email address. Location lookup is off.
- Your own log is written first. Sending happens afterwards and in the background, so PostHog being slow or down never fails or slows an agent's call.

To change or drop events before they leave, give `analytics.beforeSend` in your app file; see [Hooks: What goes to PostHog](/docs/hooks#what-goes-to-posthog).
