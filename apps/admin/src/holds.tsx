import { useState } from "react";

import { type HoldCase, mayCall } from "@rally/contract/admin";

import { PlayerActions } from "./actions.tsx";
import { call } from "./api.ts";
import { COPY } from "./copy.ts";
import { errorText, name, until, when } from "./format.ts";
import { Empty, Loaded, Page, Tag, useLoad, useRole, useStaff } from "./kit.tsx";
import { hrefFor } from "./route.ts";

/** The fair-play queue: open holds, oldest first, against the 72-hour review target. */
export function Holds() {
    const role = useRole();
    const list = useLoad(() => call("GET /v1/admin/holds"), []);
    if (!mayCall(role, "GET /v1/admin/holds")) {
        return <Page title={COPY.holds.title}>{<Empty>{COPY.common.notAllowed}</Empty>}</Page>;
    }
    return (
        <Page
            title={COPY.holds.title}
            intro={COPY.holds.intro}
            side={
                <button type="button" className="btn small" onClick={list.reload}>
                    {COPY.common.refresh}
                </button>
            }
        >
            <section className="panel">
                <Loaded load={list} rows={6}>
                    {(data) =>
                        data.items.length === 0 ? (
                            <Empty>{COPY.holds.empty}</Empty>
                        ) : (
                            <div className="flush">
                                <HoldTable holds={data.items} onChange={list.reload} />
                            </div>
                        )
                    }
                </Loaded>
            </section>
        </Page>
    );
}

function HoldTable({ holds, onChange }: { holds: HoldCase[]; onChange: () => void }) {
    const staff = useStaff();
    const [error, setError] = useState<string | null>(null);
    const [now] = useState(() => Date.now());

    async function assign(hold: HoldCase, mine: boolean) {
        setError(null);
        try {
            await call("POST /v1/admin/holds/:id/assign", {
                params: { id: hold.id },
                body: { mine },
            });
            onChange();
        } catch (e) {
            setError(errorText(e));
        }
    }

    return (
        <>
            {error ? (
                <p className="notice bad" role="alert">
                    {error}
                </p>
            ) : null}
            <table>
                <thead>
                    <tr>
                        <th>{COPY.columns.player}</th>
                        <th>{COPY.columns.starts}</th>
                        <th>{COPY.columns.due}</th>
                        <th>{COPY.columns.reason}</th>
                        <th className="n">{COPY.columns.suspicion}</th>
                        <th className="n">{COPY.columns.matches}</th>
                        <th>{COPY.columns.staff}</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {holds.map((h) => {
                        const due = until(h.dueAt, now);
                        const mine = h.staff === staff.email;
                        return (
                            <tr key={h.id}>
                                <td>
                                    <a href={hrefFor({ page: "player", id: h.player.id })}>
                                        {name(h.player)}
                                    </a>
                                </td>
                                <td style={{ whiteSpace: "nowrap" }}>{when(h.startsAt)}</td>
                                <td style={{ whiteSpace: "nowrap" }}>
                                    {due.past ? (
                                        <Tag tone="you">
                                            {COPY.holds.overdue} {due.text}
                                        </Tag>
                                    ) : (
                                        due.text
                                    )}
                                </td>
                                <td>{h.reason}</td>
                                <td className="n">{h.suspicion.toFixed(2)}</td>
                                <td className="n">{h.matches}</td>
                                <td>
                                    {h.staff ? (
                                        mine ? (
                                            <Tag tone="ink">{COPY.holds.yours}</Tag>
                                        ) : (
                                            h.staff
                                        )
                                    ) : (
                                        <span className="muted">{COPY.holds.unassigned}</span>
                                    )}
                                </td>
                                <td>
                                    <div className="row" style={{ justifyContent: "flex-end" }}>
                                        {h.staff === null ? (
                                            <button
                                                type="button"
                                                className="btn small"
                                                onClick={() => assign(h, true)}
                                            >
                                                {COPY.holds.take}
                                            </button>
                                        ) : null}
                                        {mine ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="btn small"
                                                    onClick={() => assign(h, false)}
                                                >
                                                    {COPY.holds.release}
                                                </button>
                                                <PlayerActions
                                                    playerId={h.player.id}
                                                    subject={name(h.player)}
                                                    held
                                                    banned={false}
                                                    restricted={false}
                                                    only={["clear", "warn", "reset", "ban"]}
                                                    onDone={onChange}
                                                />
                                            </>
                                        ) : null}
                                        <a
                                            className="btn small"
                                            href={hrefFor({ page: "player", id: h.player.id })}
                                        >
                                            {COPY.holds.review}
                                        </a>
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </>
    );
}
