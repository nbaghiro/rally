import { type FormEvent, useState } from "react";

import {
    type AdminReport,
    EMAIL_ROLES,
    type PlayerFile,
    type PlayerHit,
} from "@rally/contract/admin";

import { PlayerActions } from "./actions.tsx";
import { call } from "./api.ts";
import { AuditTable } from "./audits.tsx";
import { COPY } from "./copy.ts";
import { change, name, rating, result, when } from "./format.ts";
import { Empty, Facts, Loaded, Page, Panel, Tag, useLoad, useRole } from "./kit.tsx";
import { ReportRows } from "./reports.tsx";
import { go, hrefFor } from "./route.ts";

export function Players({ q }: { q: string }) {
    const role = useRole();
    const seesEmail = EMAIL_ROLES.includes(role);
    const [text, setText] = useState(q);
    const hits = useLoad(
        () =>
            q ? call("GET /v1/admin/players", { query: { q } }) : Promise.resolve({ items: [] }),
        [q],
    );

    function submit(event: FormEvent) {
        event.preventDefault();
        const query = text.trim();
        if (!query) return;
        // An exact id goes straight to the player.
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query)) {
            go({ page: "player", id: query.toLowerCase() });
            return;
        }
        go({ page: "players", q: query });
    }

    return (
        <Page
            title={COPY.players.title}
            intro={seesEmail ? COPY.players.intro : COPY.players.introNoEmail}
        >
            <form className="row" onSubmit={submit} role="search">
                <label className="sr" htmlFor="player-search">
                    {seesEmail ? COPY.players.search : COPY.players.searchNoEmail}
                </label>
                <input
                    id="player-search"
                    className="input"
                    style={{ flex: "1 1 320px", maxWidth: 480 }}
                    placeholder={seesEmail ? COPY.players.search : COPY.players.searchNoEmail}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    autoFocus
                />
                <button type="submit" className="btn primary">
                    {COPY.players.submit}
                </button>
            </form>
            {q ? (
                <section className="panel">
                    <Loaded load={hits}>
                        {(data) =>
                            data.items.length === 0 ? (
                                <Empty>{COPY.players.noHits}</Empty>
                            ) : (
                                <HitTable hits={data.items} seesEmail={seesEmail} />
                            )
                        }
                    </Loaded>
                </section>
            ) : null}
        </Page>
    );
}

function HitTable({ hits, seesEmail }: { hits: PlayerHit[]; seesEmail: boolean }) {
    return (
        <div className="flush">
            <table>
                <thead>
                    <tr>
                        <th>{COPY.players.columns.username}</th>
                        {seesEmail ? <th>{COPY.players.columns.email}</th> : null}
                        <th>{COPY.players.columns.id}</th>
                        <th>{COPY.players.columns.joined}</th>
                        <th>{COPY.players.columns.state}</th>
                    </tr>
                </thead>
                <tbody>
                    {hits.map((hit) => (
                        <tr
                            key={hit.id}
                            className="link"
                            onClick={() => go({ page: "player", id: hit.id })}
                        >
                            <td>
                                <a href={hrefFor({ page: "player", id: hit.id })}>
                                    {hit.username ? `@${hit.username}` : COPY.common.guest}
                                </a>
                            </td>
                            {seesEmail ? <td>{hit.email ?? "–"}</td> : null}
                            <td className="mono">{hit.id}</td>
                            <td>{when(hit.createdAt)}</td>
                            <td>
                                <PlayerState hit={hit} />
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function PlayerState({ hit }: { hit: Pick<PlayerHit, "guest" | "deleted"> }) {
    if (hit.deleted) return <Tag tone="ink">{COPY.common.deleted}</Tag>;
    if (hit.guest) return <Tag tone="line">{COPY.common.guest}</Tag>;
    return null;
}

export function Player({ id }: { id: string }) {
    const file = useLoad(() => call("GET /v1/admin/players/:id", { params: { id } }), [id]);
    const title =
        file.state === "ready"
            ? file.data.player.username
                ? `@${file.data.player.username}`
                : COPY.common.guest
            : COPY.player.profile;
    return (
        <Page
            title={title}
            intro={<a href={hrefFor({ page: "players", q: "" })}>{COPY.player.back}</a>}
        >
            <Loaded load={file} rows={8}>
                {(data) => <PlayerBody file={data} reload={file.reload} />}
            </Loaded>
        </Page>
    );
}

function PlayerBody({ file, reload }: { file: PlayerFile; reload: () => void }) {
    const p = file.player;
    const role = useRole();
    const subject = p.username ? `@${p.username}` : p.id;
    const standing = [
        file.standing.held ? (
            <Tag key="h" tone="hatch">
                {COPY.player.held}
            </Tag>
        ) : null,
        file.standing.banned ? (
            <Tag key="b" tone="ink">
                {COPY.player.banned}
            </Tag>
        ) : null,
        file.standing.restricted ? (
            <Tag key="r" tone="you">
                {COPY.player.restricted}
            </Tag>
        ) : null,
    ].filter(Boolean);
    return (
        <>
            <Panel
                title={COPY.player.actions}
                side={standing.length > 0 ? standing : <Tag tone="line">{COPY.player.clear}</Tag>}
            >
                <PlayerActions
                    playerId={p.id}
                    subject={subject}
                    held={file.standing.held}
                    banned={file.standing.banned}
                    restricted={file.standing.restricted}
                    onDone={reload}
                />
            </Panel>
            <div className="grid two">
                <Panel title={COPY.player.profile}>
                    <Facts
                        items={[
                            [COPY.player.id, <span className="mono">{p.id}</span>],
                            [
                                COPY.player.email,
                                EMAIL_ROLES.includes(role) ? (
                                    (p.email ?? "–")
                                ) : (
                                    <span className="muted">{COPY.player.emailHidden}</span>
                                ),
                            ],
                            [COPY.player.country, p.country ?? "–"],
                            [COPY.player.timezone, p.timezone],
                            [COPY.player.age, p.teen ? COPY.player.teen : COPY.player.adult],
                            [COPY.player.joined, when(p.createdAt)],
                            [
                                COPY.player.signedUp,
                                p.signedUpAt ? when(p.signedUpAt) : COPY.common.guest,
                            ],
                            ...(p.deletedAt
                                ? ([[COPY.player.deletedAt, when(p.deletedAt)]] as [
                                      string,
                                      string,
                                  ][])
                                : []),
                        ]}
                    />
                </Panel>
                <Panel title={COPY.player.ratings} flush>
                    {file.ratings.length === 0 ? (
                        <Empty>{COPY.player.noRatings}</Empty>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>{COPY.columns.mode}</th>
                                    <th className="n">{COPY.columns.rating}</th>
                                    <th className="n">{COPY.player.deviation}</th>
                                    <th className="n">{COPY.player.games}</th>
                                    <th>{COPY.player.lastPlayed}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {file.ratings.map((r) => (
                                    <tr key={r.mode}>
                                        <td>{COPY.modes[r.mode]}</td>
                                        <td className="n">
                                            {rating(r.rating)}
                                            {r.provisional ? "?" : ""}
                                        </td>
                                        <td className="n">{Math.round(r.deviation)}</td>
                                        <td className="n">{r.games}</td>
                                        <td>{when(r.playedAt)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </Panel>
            </div>
            <Panel title={COPY.player.matches} flush>
                {file.matches.length === 0 ? (
                    <Empty>{COPY.player.noMatches}</Empty>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>{COPY.columns.when}</th>
                                <th>{COPY.columns.mode}</th>
                                <th>{COPY.columns.kind}</th>
                                <th>{COPY.columns.opponent}</th>
                                <th>{COPY.columns.result}</th>
                                <th>{COPY.columns.ending}</th>
                                <th className="n">{COPY.columns.rating}</th>
                                <th className="n">{COPY.columns.change}</th>
                                <th className="n">{COPY.columns.suspicion}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {file.matches.map((m) => (
                                <tr
                                    key={m.id}
                                    className="link"
                                    onClick={() => go({ page: "match", id: m.id })}
                                >
                                    <td>
                                        <a href={hrefFor({ page: "match", id: m.id })}>
                                            {when(m.endedAt)}
                                        </a>
                                    </td>
                                    <td>
                                        {COPY.modes[m.mode]}
                                        {m.rated ? "" : ` (${COPY.match.unrated.toLowerCase()})`}
                                    </td>
                                    <td>{COPY.kinds[m.kind]}</td>
                                    <td>{name(m.opponent, m.ghost)}</td>
                                    <td>{result(m.result)}</td>
                                    <td>{COPY.endings[m.ending]}</td>
                                    <td className="n">{rating(m.rating)}</td>
                                    <td className="n">{change(m.rating, m.ratingAfter)}</td>
                                    <td className="n">
                                        {m.suspicion === null ? "–" : m.suspicion.toFixed(2)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </Panel>
            <div className="grid two">
                <ReportsPanel title={COPY.player.reportsAbout} reports={file.reports.about} />
                <ReportsPanel title={COPY.player.reportsFiled} reports={file.reports.filed} />
            </div>
            <Panel title={COPY.player.sanctions} flush>
                {file.sanctions.length === 0 ? (
                    <Empty>{COPY.player.noSanctions}</Empty>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>{COPY.columns.type}</th>
                                <th>{COPY.columns.starts}</th>
                                <th>{COPY.columns.ends}</th>
                                <th>{COPY.columns.reason}</th>
                                <th>{COPY.columns.staff}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {file.sanctions.map((s) => (
                                <tr key={s.id}>
                                    <td>
                                        <Tag
                                            tone={
                                                s.active
                                                    ? s.type === "hold"
                                                        ? "hatch"
                                                        : "ink"
                                                    : "line"
                                            }
                                        >
                                            {COPY.player.sanctionTypes[s.type]}
                                        </Tag>
                                    </td>
                                    <td>{when(s.startsAt)}</td>
                                    <td>{s.endsAt ? when(s.endsAt) : "–"}</td>
                                    <td>{s.reason}</td>
                                    <td>{s.staff ?? COPY.player.system}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </Panel>
            <div className="grid two">
                <Panel
                    title={COPY.player.entitlements}
                    side={
                        <Tag tone={file.pro.pro ? "you" : "line"}>
                            {COPY.player.pro[file.pro.status]}
                        </Tag>
                    }
                    flush
                >
                    {file.purchases.length === 0 ? (
                        <Empty>{COPY.player.noPurchases}</Empty>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>{COPY.columns.when}</th>
                                    <th>{COPY.columns.type}</th>
                                    <th>{COPY.columns.product}</th>
                                    <th>{COPY.columns.store}</th>
                                    <th>{COPY.columns.expires}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {file.purchases.map((x) => (
                                    <tr key={x.id}>
                                        <td>{when(x.at)}</td>
                                        <td>{x.type}</td>
                                        <td>{x.product}</td>
                                        <td>{x.store}</td>
                                        <td>{x.expiresAt ? when(x.expiresAt) : "–"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </Panel>
                <Panel title={COPY.player.devices} flush>
                    {file.devices.length === 0 ? (
                        <Empty>{COPY.player.noDevices}</Empty>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>{COPY.columns.platform}</th>
                                    <th>{COPY.columns.version}</th>
                                    <th>{COPY.columns.integrity}</th>
                                    <th>{COPY.player.push}</th>
                                    <th>{COPY.columns.seen}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {file.devices.map((d) => (
                                    <tr key={d.id} title={d.id}>
                                        <td>{d.platform}</td>
                                        <td>{d.version}</td>
                                        <td>
                                            {d.integrity ? (
                                                <Tag
                                                    tone={d.integrity === "failed" ? "you" : "line"}
                                                >
                                                    {d.integrity}
                                                </Tag>
                                            ) : (
                                                "–"
                                            )}
                                        </td>
                                        <td>{d.push ? COPY.common.yes : COPY.common.no}</td>
                                        <td>{when(d.seenAt)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </Panel>
            </div>
            <Panel title={COPY.player.audits} flush>
                <AuditTable audits={file.audits} empty={COPY.player.noAudits} />
            </Panel>
        </>
    );
}

function ReportsPanel({ title, reports }: { title: string; reports: AdminReport[] }) {
    return (
        <Panel title={title} flush>
            {reports.length === 0 ? (
                <Empty>{COPY.player.noReports}</Empty>
            ) : (
                <ReportRows reports={reports} compact />
            )}
        </Panel>
    );
}
