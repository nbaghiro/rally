import type { QueueHealth } from "@rally/contract/admin";

import { call } from "./api.ts";
import { COPY } from "./copy.ts";
import { ms, when } from "./format.ts";
import { Empty, Loaded, Page, Panel, useLoad } from "./kit.tsx";

/** Polled every 10 seconds, as product.md's realtime table says for queue health. */
export const HEALTH_POLL_MS = 10_000;

/** Ghost and pace-line games as a share of rated games, as a whole percentage. */
export function ghostShare(row: QueueHealth["share"][number]): string {
    if (row.games === 0) return "–";
    return `${Math.round(((row.ghost + row.pace) / row.games) * 100)}%`;
}

export function Health() {
    const health = useLoad(() => call("GET /v1/admin/queues"), [], HEALTH_POLL_MS);
    return (
        <Page
            title={COPY.health.title}
            intro={COPY.health.intro}
            side={
                health.state === "ready" ? (
                    <span className="row muted">
                        <span className="live" aria-hidden="true" />
                        {COPY.health.updated} {when(health.data.at)}
                    </span>
                ) : null
            }
        >
            <Loaded load={health} rows={8}>
                {(data) => (
                    <>
                        <div className="grid three">
                            {data.share.map((row) => (
                                <section key={row.mode} className="panel stat">
                                    <b>{ghostShare(row)}</b>
                                    <span>
                                        {COPY.modes[row.mode]}:{" "}
                                        {COPY.health.ghostShare.toLowerCase()}, {row.games}{" "}
                                        {COPY.health.games.toLowerCase()}
                                    </span>
                                </section>
                            ))}
                            <section className="panel stat">
                                <b>{data.duels.reduce((sum, d) => sum + d.live, 0)}</b>
                                <span>{COPY.health.duels}</span>
                            </section>
                        </div>
                        <Panel title={COPY.health.searching} flush>
                            {data.searching.length === 0 ? (
                                <Empty>{COPY.health.noneSearching}</Empty>
                            ) : (
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{COPY.columns.mode}</th>
                                            <th>{COPY.health.band}</th>
                                            <th className="n">{COPY.health.players}</th>
                                            <th className="n">{COPY.health.p50}</th>
                                            <th className="n">{COPY.health.p95}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.searching.map((row) => (
                                            <tr key={`${row.mode}-${row.rated}-${row.band}`}>
                                                <td>
                                                    {COPY.modes[row.mode]},{" "}
                                                    {(row.rated
                                                        ? COPY.health.rated
                                                        : COPY.health.unrated
                                                    ).toLowerCase()}
                                                </td>
                                                <td>{row.band}</td>
                                                <td className="n">{row.players}</td>
                                                <td className="n">{ms(row.waitP50Ms)}</td>
                                                <td className="n">{ms(row.waitP95Ms)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </Panel>
                        <div className="grid two">
                            <Panel title={COPY.health.share} flush>
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{COPY.columns.mode}</th>
                                            <th className="n">{COPY.health.games}</th>
                                            <th className="n">{COPY.health.ghost}</th>
                                            <th className="n">{COPY.health.pace}</th>
                                            <th className="n">{COPY.health.ghostShare}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.share.map((row) => (
                                            <tr key={row.mode}>
                                                <td>{COPY.modes[row.mode]}</td>
                                                <td className="n">{row.games}</td>
                                                <td className="n">{row.ghost}</td>
                                                <td className="n">{row.pace}</td>
                                                <td className="n">{ghostShare(row)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </Panel>
                            <Panel title={COPY.health.duels} flush>
                                {data.duels.length === 0 ? (
                                    <Empty>{COPY.health.noDuels}</Empty>
                                ) : (
                                    <table>
                                        <thead>
                                            <tr>
                                                <th>{COPY.health.colo}</th>
                                                <th className="n">{COPY.health.live}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {data.duels.map((d) => (
                                                <tr key={d.colo}>
                                                    <td>{d.colo}</td>
                                                    <td className="n">{d.live}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </Panel>
                        </div>
                    </>
                )}
            </Loaded>
        </Page>
    );
}
