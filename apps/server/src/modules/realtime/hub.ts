/*
 * The real-time channel (PRD 118, part A). What it sends is in
 * packages/contracts/src/realtime.ts; the stream's route is routes.ts.
 *
 * `publish` writes an event to realtime_events and NOTIFYs its id on
 * `realtime`, in one statement, so an event published inside a transaction
 * goes out only once that commits. Each server instance LISTENs (one
 * connection of its own, opened with the first stream) and sends each
 * event to its own streams on any of the event's topics. A stream that
 * reconnects with Last-Event-ID is sent what it missed from the table;
 * after `realtimeReplayMinutes`, or when this instance lost its LISTEN
 * connection for a moment, it's sent `reset` and refetches. `signal`
 * sends a passing event (someone typing) in the NOTIFY itself: no row, no
 * id, never replayed.
 *
 * Who may hear a topic is decided once when the stream opens and again at
 * each heartbeat: `user:<id>` by its own person only; parts B and C add
 * `space` and `event` with `authorise`. A read-only account hears events
 * through `mask`, so the demo never sees what anyone wrote.
 */
import {
  type RealtimeData,
  type RealtimeEventType,
  type RealtimeTopicKind,
  realtimeEventTypes,
  realtimeReplayMinutes,
  realtimeTopicOf,
  realtimeTopicSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  gt,
  inArray,
  listen,
  lt,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";

const { realtimeEvents } = schema;

export const realtimeLimits = {
  // Streams one person may have open on an instance (a tab each).
  perPerson: 10,
  // Topics a stream may ask for beyond its own.
  topics: 20,
  // Events sent to a reconnecting stream; past this it gets `reset`.
  replay: 500,
  // Events waiting to be written to a slow stream before it's closed (it
  // reconnects, and catches up from the table).
  backlog: 1000,
  // Events are kept this long, then pruned.
  keepMs: 60 * 60 * 1000,
} as const;

export type RealtimePerson = { id: string; role: string; readOnly: boolean };
/** Whether a person may hear the topic with this id now. */
export type RealtimeAuthoriser = (
  person: RealtimePerson,
  id: string,
) => Promise<boolean>;
/** One event as it's written to a stream. */
export type RealtimeEvent = {
  id?: number;
  type: RealtimeEventType;
  topic: string;
  data: unknown;
};

type Row = typeof realtimeEvents.$inferSelect;
/** What a stream is sent: a row, or a signal (no id). */
type Outgoing = Pick<Row, "topics" | "type" | "data"> & { id?: number };

// NOTIFY payloads must stay under 8000 bytes.
const signalBytes = 7000;

type Stream = {
  person: RealtimePerson;
  topics: Set<string>;
  write: (event: RealtimeEvent) => void;
  end: () => void;
  // Live events held while a reconnecting stream is sent what it missed.
  held: Row[] | null;
};

export function createRealtime(
  db: Database,
  {
    url,
    logger,
    listener = listen,
  }: {
    /** Where to LISTEN (DATABASE_URL). */
    url: string;
    logger?: Pick<Logger, "warn">;
    /** Tests may give their own. */
    listener?: typeof listen;
  },
) {
  const streams = new Set<Stream>();
  const authorisers = new Map<RealtimeTopicKind, RealtimeAuthoriser>([
    ["user", async (person, id) => person.id === id],
  ]);
  const masks = new Map<RealtimeEventType, (data: never) => unknown>();
  let channel: ReturnType<typeof listen> | null = null;
  const pending = new Set<number>();
  let fetching = false;

  function deliver(row: Row) {
    for (const stream of streams) {
      if (stream.held) stream.held.push(row);
      else send(stream, row);
    }
  }

  function send(stream: Stream, row: Outgoing) {
    const topic = row.topics.find((each) => stream.topics.has(each));
    if (!topic) return;
    const type = row.type as RealtimeEventType;
    const mask = stream.person.readOnly ? masks.get(type) : undefined;
    stream.write({
      ...(row.id !== undefined ? { id: row.id } : {}),
      type,
      topic,
      data: mask ? mask(row.data as never) : row.data,
    });
  }

  // The ids NOTIFY brought, read in batches: two transactions can commit
  // out of id order, so each is read by its own id.
  async function drain() {
    if (fetching) return;
    fetching = true;
    try {
      while (pending.size) {
        const ids = [...pending].slice(0, 500);
        for (const id of ids) pending.delete(id);
        const rows = await db
          .select()
          .from(realtimeEvents)
          .where(inArray(realtimeEvents.id, ids))
          .orderBy(asc(realtimeEvents.id));
        for (const row of rows) deliver(row);
      }
    } catch (error) {
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Real-time events couldn't be read; streams start again",
      );
      for (const stream of streams)
        stream.write({ type: "reset", topic: "", data: {} });
    } finally {
      fetching = false;
    }
  }

  function listening() {
    channel ??= listener(url, "realtime", {
      onPayload: (payload) => {
        // A signal carries itself; it skips streams still catching up.
        if (payload.startsWith("{")) {
          const signal = signalOf(payload);
          if (signal)
            for (const stream of streams)
              if (!stream.held) send(stream, signal);
          return;
        }
        const id = Number(payload);
        if (!Number.isSafeInteger(id)) return;
        pending.add(id);
        void drain();
      },
      // Whatever was sent while this instance wasn't listening is lost to
      // it: every stream refetches.
      onReconnect: () => {
        for (const stream of streams)
          stream.write({ type: "reset", topic: "", data: {} });
      },
      onError: (error) =>
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "The real-time channel lost its database connection; it reconnects",
        ),
    });
    return channel.ready;
  }

  /** The topics a person asked for that they may hear, their own first. */
  async function allowed(person: RealtimePerson, asked: string[]) {
    const own = `user:${person.id}`;
    const wanted = [...new Set(asked)]
      .filter((topic) => topic !== own)
      .slice(0, realtimeLimits.topics);
    const checks = await Promise.all(
      wanted.map(async (topic) => {
        const parsed = realtimeTopicOf(topic);
        const check = parsed && authorisers.get(parsed.kind);
        return check && (await check(person, parsed.id)) ? topic : null;
      }),
    );
    return [own, ...checks.filter((topic): topic is string => !!topic)];
  }

  return {
    /** Adds who may hear a kind of topic (parts B and C). */
    authorise(
      kind: Exclude<RealtimeTopicKind, "user">,
      check: RealtimeAuthoriser,
    ) {
      authorisers.set(kind, check);
    },

    /** What a read-only account hears of an event in place of its data. */
    mask<T extends RealtimeEventType>(
      type: T,
      hide: (data: RealtimeData<T>) => RealtimeData<T>,
    ) {
      masks.set(type, hide as (data: never) => unknown);
    },

    /**
     * Sends an event to everyone listening on any of `topics`. Inside a
     * transaction (`on`), it goes when that commits.
     */
    async publish<T extends RealtimeEventType>(
      topics: string[],
      type: T,
      data: RealtimeData<T>,
      on: Database | Transaction = db,
    ) {
      const valid = topics.filter(
        (topic) => realtimeTopicSchema.safeParse(topic).success,
      );
      if (!valid.length) return;
      const list = sql.join(
        valid.map((topic) => sql`${topic}`),
        sql`, `,
      );
      await on.execute(sql`
        with made as (
          insert into ${realtimeEvents} (topics, type, data)
          values (array[${list}]::text[], ${type}, ${JSON.stringify(data)}::jsonb)
          returning id
        )
        select pg_notify('realtime', id::text) from made`);
    },

    /**
     * Sends a passing event (someone typing) to everyone listening on any
     * of `topics`, now: it isn't stored, so a stream that reconnects never
     * hears it late.
     */
    async signal<T extends RealtimeEventType>(
      topics: string[],
      type: T,
      data: RealtimeData<T>,
    ) {
      const valid = topics.filter(
        (topic) => realtimeTopicSchema.safeParse(topic).success,
      );
      if (!valid.length) return;
      const payload = JSON.stringify({ topics: valid, type, data });
      if (Buffer.byteLength(payload) > signalBytes)
        throw new Error(`The ${type} signal is too big to send`);
      await db.execute(sql`select pg_notify('realtime', ${payload})`);
    },

    /** How many streams a person has open on this instance. */
    streamsOf(personId: string) {
      let open = 0;
      for (const stream of streams) if (stream.person.id === personId) open++;
      return open;
    },

    allowed,

    /**
     * Opens a stream: `write` gets each event for its topics, starting with
     * what it missed since `lastEventId` (or `reset`), then `ready` with the
     * newest id so a later reconnect catches up from there. `end` is called
     * when the hub closes. Returns the stream's handle.
     */
    async open({
      person,
      topics,
      lastEventId,
      write,
      end,
    }: {
      person: RealtimePerson;
      topics: string[];
      lastEventId: number | null;
      write: (event: RealtimeEvent) => void;
      end: () => void;
    }) {
      const stream: Stream = {
        person,
        topics: new Set(topics),
        write,
        end,
        held: [],
      };
      streams.add(stream);
      const replayed = new Set<number>();
      try {
        await listening();
        const [newest] = await db
          .select({ id: sql<number>`coalesce(max(${realtimeEvents.id}), 0)` })
          .from(realtimeEvents);
        const head = Number(newest?.id ?? 0);
        if (lastEventId !== null && lastEventId < head) {
          const missed = await missedSince(lastEventId, head, topics);
          if (missed) {
            for (const row of missed) {
              replayed.add(row.id);
              send(stream, row);
            }
          } else write({ type: "reset", topic: "", data: {} });
        }
        write({
          id: head,
          type: "ready",
          topic: `user:${person.id}`,
          data: { topics },
        });
      } catch (error) {
        // Not open after all: it mustn't count against the person's tabs or
        // be written to.
        streams.delete(stream);
        stream.held = null;
        throw error;
      } finally {
        const held = stream.held ?? [];
        stream.held = null;
        for (const row of held) if (!replayed.has(row.id)) send(stream, row);
      }
      return {
        /** Hears only these topics from now on (a heartbeat's recheck). */
        keep(still: string[]) {
          stream.topics = new Set(still);
        },
        close() {
          streams.delete(stream);
        },
      };
    },

    /** Deletes events older than an hour. Returns how many. */
    async prune(now = new Date()) {
      const gone = await db
        .delete(realtimeEvents)
        .where(
          lt(
            realtimeEvents.createdAt,
            new Date(now.getTime() - realtimeLimits.keepMs),
          ),
        )
        .returning({ id: realtimeEvents.id });
      return gone.length;
    },

    /** Ends every stream and stops listening (the server's shutdown). */
    async close() {
      for (const stream of [...streams]) stream.end();
      streams.clear();
      const open = channel;
      channel = null;
      await open?.close();
    },
  };

  /** A signal from its NOTIFY payload, or null when it isn't one. */
  function signalOf(payload: string): Outgoing | null {
    try {
      const { topics, type, data } = JSON.parse(payload);
      if (
        !Array.isArray(topics) ||
        !topics.every((topic) => typeof topic === "string") ||
        !realtimeEventTypes.includes(type)
      )
        return null;
      return { topics, type, data };
    } catch {
      return null;
    }
  }

  /**
   * Events on these topics after `after`, up to `head`, if `after` is
   * recent enough to catch up from; null when it isn't (or too many).
   */
  async function missedSince(after: number, head: number, topics: string[]) {
    const since = new Date(Date.now() - realtimeReplayMinutes * 60_000);
    const [last] = await db
      .select({ createdAt: realtimeEvents.createdAt })
      .from(realtimeEvents)
      .where(sql`${realtimeEvents.id} = ${after}`);
    if (!last || last.createdAt < since) return null;
    const rows = await db
      .select()
      .from(realtimeEvents)
      .where(
        and(
          gt(realtimeEvents.id, after),
          sql`${realtimeEvents.id} <= ${head}`,
          overlaps(topics),
        ),
      )
      .orderBy(asc(realtimeEvents.id))
      .limit(realtimeLimits.replay + 1);
    return rows.length > realtimeLimits.replay ? null : rows;
  }

  function overlaps(topics: string[]): SQL {
    const list = sql.join(
      topics.map((topic) => sql`${topic}`),
      sql`, `,
    );
    return sql`${realtimeEvents.topics} && array[${list}]::text[]`;
  }
}

export type Realtime = ReturnType<typeof createRealtime>;
