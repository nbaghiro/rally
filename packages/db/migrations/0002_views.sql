-- Partitions for answers and events, and the views from plan.md's "Where each derived value is
-- computed" table. Views compute; nothing here stores a derived value except the two
-- materialized views, which are refreshed by the jobs (ghosts every 10 minutes, floors nightly).

-- The lowest uuidv7 for a moment: its 48-bit millisecond prefix with every other bit zero. Match
-- ids sort by time, so this turns a time range into a match id range that prunes partitions.
CREATE FUNCTION uuidv7_floor(moment timestamptz) RETURNS uuid
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT (lpad(to_hex(floor(extract(epoch FROM moment) * 1000)::bigint), 12, '0')
        || '00000000000000000000')::uuid
$$;

-- Stops a batched transaction when a precondition fails. Batches can't branch between
-- statements, so a guard statement raises instead and the whole batch rolls back.
CREATE FUNCTION expect(ok boolean, message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN
        RAISE EXCEPTION '%', message;
    END IF;
END
$$;

-- Creates the month's partitions of answers and events (UTC months). Safe to call again.
CREATE FUNCTION make_partitions(month date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    first timestamp := date_trunc('month', month::timestamp);
    starts timestamptz := first AT TIME ZONE 'UTC';
    ends timestamptz := (first + interval '1 month') AT TIME ZONE 'UTC';
    suffix text := to_char(first, 'YYYY_MM');
BEGIN
    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS %I PARTITION OF answers FOR VALUES FROM (%L) TO (%L)',
        'answers_' || suffix, uuidv7_floor(starts), uuidv7_floor(ends));
    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS %I PARTITION OF events FOR VALUES FROM (%L) TO (%L)',
        'events_' || suffix, starts, ends);
END
$$;

-- Drops the partitions of answers or events whose whole month falls before `before`.
CREATE FUNCTION drop_partitions(parent regclass, before date) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
    child record;
    dropped integer := 0;
BEGIN
    IF parent NOT IN ('answers'::regclass, 'events'::regclass) THEN
        RAISE EXCEPTION 'drop_partitions only handles answers and events';
    END IF;
    FOR child IN
        SELECT c.oid::regclass AS name, c.relname
        FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
        WHERE i.inhparent = parent
    LOOP
        IF to_date(right(child.relname, 7), 'YYYY_MM') + interval '1 month' <= before THEN
            EXECUTE format('DROP TABLE %s', child.name);
            dropped := dropped + 1;
        END IF;
    END LOOP;
    RETURN dropped;
END
$$;

SELECT make_partitions((date_trunc('month', now()) + make_interval(months => m))::date)
FROM generate_series(-3, 3) AS m;

-- The deviation shown to the player: the stored one grown by one empty rating period per whole
-- idle day, capped at 350. Mirrors idleDeviation in packages/rules/src/glicko.ts.
CREATE FUNCTION displayed_deviation(
    deviation real, volatility real, played_at timestamptz, moment timestamptz
) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT CASE
        WHEN floor(extract(epoch FROM moment - played_at) / 86400) <= 0 THEN deviation
        ELSE least(350, sqrt(deviation ^ 2
            + floor(extract(epoch FROM moment - played_at) / 86400) * (volatility * 173.7178) ^ 2))
    END
$$;

-- Held, banned and restricted: sanctions that have started and not ended.
CREATE VIEW holds AS
SELECT
    player_id,
    bool_or(type = 'hold') AS held,
    bool_or(type = 'ban') AS banned,
    bool_or(type = 'restrict') AS restricted,
    min(starts_at) FILTER (WHERE type = 'hold') AS held_since
FROM sanctions
WHERE type IN ('hold', 'ban', 'restrict')
    AND starts_at <= now()
    AND (ends_at IS NULL OR ends_at > now())
GROUP BY player_id;

-- Rated games per player and mode (seats with an after-rating, voids left out) and the peak.
CREATE VIEW games AS
SELECT s.player_id, m.mode, count(*)::integer AS games, max(s.rating_after) AS peak
FROM seats s JOIN matches m ON m.id = s.match_id
WHERE s.player_id IS NOT NULL AND s.rating_after IS NOT NULL AND m.ending <> 'void'
GROUP BY s.player_id, m.mode;

-- A seat's score: questions answered (Sprint), rounds survived (Recall) or rounds taken (Reach).
-- Every mode writes `ms` only on an answer or round that counts, so the score is the same count.
CREATE VIEW scores AS
SELECT
    s.match_id,
    s.seat,
    count(a.ms)::integer AS score,
    count(a.idx)::integer AS reached,
    coalesce(sum(a.wrong), 0)::integer AS wrong
FROM seats s
LEFT JOIN answers a ON a.match_id = s.match_id AND a.seat = s.seat
GROUP BY s.match_id, s.seat;

-- Head-to-head between two real players, live matches only (ghost seats have no player).
CREATE VIEW rivals AS
SELECT
    a.player_id,
    b.player_id AS opponent_id,
    count(*) FILTER (WHERE a.result = 1)::integer AS won,
    count(*) FILTER (WHERE a.result = 0)::integer AS lost,
    count(*) FILTER (WHERE a.result = 0.5)::integer AS drew
FROM seats a
JOIN seats b ON b.match_id = a.match_id AND b.seat <> a.seat
JOIN matches m ON m.id = a.match_id
WHERE a.player_id IS NOT NULL AND b.player_id IS NOT NULL AND a.result IS NOT NULL
    AND m.ending <> 'void'
GROUP BY a.player_id, b.player_id;

-- "Your usual": the median time over a player's last 50 answers of each template in rated
-- duels, with how many answers that is and the share answered right first time.
CREATE VIEW usuals AS
WITH recent AS (
    SELECT
        s.player_id,
        m.mode,
        a.template,
        a.ms,
        a.wrong,
        row_number() OVER (
            PARTITION BY s.player_id, m.mode, a.template ORDER BY a.match_id DESC, a.idx DESC
        ) AS n
    FROM seats s
    JOIN matches m ON m.id = s.match_id
    JOIN answers a ON a.match_id = s.match_id AND a.seat = s.seat
    WHERE m.rated AND s.player_id IS NOT NULL AND s.rating IS NOT NULL
)
SELECT
    player_id,
    mode,
    template,
    (percentile_cont(0.5) WITHIN GROUP (ORDER BY ms))::integer AS median_ms,
    count(*)::integer AS answers,
    avg(CASE WHEN ms IS NOT NULL AND wrong = 0 THEN 1 ELSE 0 END)::real AS accuracy
FROM recent
WHERE n <= 50
GROUP BY player_id, mode, template;

-- Pro and trial state from each player's latest purchase event and latest known expiry.
-- Players with no events have no row: no Pro, and the free trial is still available.
CREATE VIEW pro AS
WITH latest AS (
    SELECT DISTINCT ON (player_id) player_id, type, product, at
    FROM purchases
    WHERE at <= now()
    ORDER BY player_id, at DESC, id DESC
), expiry AS (
    SELECT DISTINCT ON (player_id) player_id, expires_at
    FROM purchases
    WHERE at <= now() AND expires_at IS NOT NULL
    ORDER BY player_id, at DESC, id DESC
)
SELECT
    l.player_id,
    l.product,
    CASE
        WHEN l.type IN ('expiration', 'refund') THEN 'ended'
        WHEN e.expires_at IS NOT NULL AND e.expires_at <= now() THEN 'ended'
        WHEN l.type = 'trial' THEN 'trial'
        WHEN l.type = 'cancellation' THEN 'cancelled'
        WHEN l.type = 'billing_issue' THEN 'grace'
        ELSE 'active'
    END AS status,
    (l.type NOT IN ('expiration', 'refund') AND (e.expires_at IS NULL OR e.expires_at > now()))
        AS pro,
    e.expires_at,
    l.at AS changed_at
FROM latest l
LEFT JOIN expiry e ON e.player_id = l.player_id;

-- Aborts in the last 24 hours. An aborted match stores only the seat of the player who aborted.
CREATE VIEW aborts AS
SELECT s.player_id, count(*)::integer AS aborts, max(m.ended_at) AS last_at
FROM seats s
JOIN matches m ON m.id = s.match_id
WHERE m.ending = 'abort'
    AND s.player_id IS NOT NULL
    AND m.id >= uuidv7_floor(now() - interval '25 hours')
    AND m.ended_at > now() - interval '24 hours'
GROUP BY s.player_id;

-- Leaderboards: eligible players ranked per mode, globally and within their country. Eligible
-- means signed up, not deleted, not hidden by privacy, not held or banned, 10 or more rated
-- games, a displayed deviation of 110 or less and a rated game in the mode in the last 30 days.
CREATE VIEW boards AS
WITH eligible AS (
    SELECT r.mode, r.player_id, p.username, p.country, r.rating
    FROM ratings r
    JOIN players p ON p.id = r.player_id
    JOIN games g ON g.player_id = r.player_id AND g.mode = r.mode
    WHERE p.signed_up_at IS NOT NULL
        AND p.deleted_at IS NULL
        AND p.username IS NOT NULL
        AND coalesce(p.settings #>> '{privacy,leaderboards}', 'true') <> 'false'
        AND g.games >= 10
        AND displayed_deviation(r.deviation, r.volatility, r.played_at, now()) <= 110
        AND EXISTS (
            SELECT 1 FROM seats s JOIN matches m ON m.id = s.match_id
            WHERE s.player_id = r.player_id
                AND m.mode = r.mode
                AND s.rating_after IS NOT NULL
                AND s.match_id >= uuidv7_floor(now() - interval '31 days')
                AND m.ended_at > now() - interval '30 days'
        )
        AND NOT EXISTS (
            SELECT 1 FROM holds h WHERE h.player_id = r.player_id AND (h.held OR h.banned)
        )
)
SELECT
    mode,
    player_id,
    username,
    country,
    rating,
    rank() OVER (PARTITION BY mode ORDER BY rating DESC)::integer AS rank,
    count(*) OVER (PARTITION BY mode)::integer AS ranked,
    rank() OVER (PARTITION BY mode, country ORDER BY rating DESC)::integer AS country_rank,
    count(*) OVER (PARTITION BY mode, country)::integer AS country_ranked
FROM eligible;

-- The ghost pool: recorded seats that may be played back (product.md 2.2). Per-seeker rules
-- (never their own runs, their friends' or a run they have met) are applied when one is picked.
CREATE MATERIALIZED VIEW ghosts AS
SELECT
    s.match_id,
    s.seat,
    s.player_id,
    m.mode,
    m.generator,
    m.seed,
    m.settings,
    s.rating,
    m.ended_at AS recorded_at,
    (SELECT count(*) FROM seats u WHERE u.ghost_match = s.match_id AND u.ghost_seat = s.seat)::integer
        AS uses
FROM seats s
JOIN matches m ON m.id = s.match_id
JOIN players p ON p.id = s.player_id
JOIN ratings r ON r.player_id = s.player_id AND r.mode = m.mode
JOIN games g ON g.player_id = s.player_id AND g.mode = m.mode
WHERE m.ending = 'finished'
    AND m.rated
    AND s.rating IS NOT NULL
    AND m.id >= uuidv7_floor(now() - interval '91 days')
    AND m.ended_at > now() - interval '90 days'
    AND p.deleted_at IS NULL
    AND g.games >= 10
    AND displayed_deviation(r.deviation, r.volatility, r.played_at, now()) <= 110
    AND NOT EXISTS (
        SELECT 1 FROM holds h WHERE h.player_id = s.player_id AND (h.held OR h.banned)
    )
    AND (SELECT count(*) FROM seats u WHERE u.ghost_match = s.match_id AND u.ghost_seat = s.seat)
        < 50;

CREATE UNIQUE INDEX ghosts_key ON ghosts (match_id, seat);
CREATE INDEX ghosts_mode_rating ON ghosts (mode, rating);

-- The human floor per template: the 1st percentile of right-first-time answers in rated,
-- normally finished matches by players rated 1600 or more, over the last 90 days, from players
-- with no hold or ban. A template needs 100 such answers before it has a floor.
CREATE MATERIALIZED VIEW floors AS
SELECT
    m.mode,
    a.template,
    (percentile_disc(0.01) WITHIN GROUP (ORDER BY a.ms))::integer AS ms,
    count(*)::integer AS answers
FROM answers a
JOIN seats s ON s.match_id = a.match_id AND s.seat = a.seat
JOIN matches m ON m.id = a.match_id
WHERE a.match_id >= uuidv7_floor(now() - interval '90 days')
    AND a.ms IS NOT NULL
    AND a.wrong = 0
    AND m.rated
    AND m.ending = 'finished'
    AND s.player_id IS NOT NULL
    AND s.rating >= 1600
    AND NOT EXISTS (
        SELECT 1 FROM holds h WHERE h.player_id = s.player_id AND (h.held OR h.banned)
    )
GROUP BY m.mode, a.template
HAVING count(*) >= 100;

CREATE UNIQUE INDEX floors_key ON floors (mode, template);
