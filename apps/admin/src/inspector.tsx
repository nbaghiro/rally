import { useMemo, useState } from "react";

import {
    type InspectedSeat,
    type MatchFile,
    type SeatSignals,
    mayAct,
} from "@rally/contract/admin";

import { ActionDialog } from "./actions.tsx";
import { call } from "./api.ts";
import { AuditTable } from "./audits.tsx";
import { COPY } from "./copy.ts";
import { change, decimal, ms, name, rating, result, when } from "./format.ts";
import { Empty, Facts, Loaded, Page, Panel, Tag, useLoad, useRole } from "./kit.tsx";
import { type ReplayItem, type SeatCell, replay, timeline } from "./replay.ts";
import { hrefFor } from "./route.ts";

/** The match inspector: both answer logs against the floors, signals, the keystroke timeline and
 * the replay rebuilt from the seed. */
export function Inspector({ id }: { id: string }) {
    const file = useLoad(() => call("GET /v1/admin/matches/:id", { params: { id } }), [id]);
    return (
        <Page
            title={COPY.match.title}
            intro={<span className="mono">{id}</span>}
            side={
                <button type="button" className="btn small" onClick={() => history.back()}>
                    {COPY.match.back}
                </button>
            }
        >
            <Loaded load={file} rows={10}>
                {(data) => <MatchBody match={data} reload={file.reload} />}
            </Loaded>
        </Page>
    );
}

function seatName(seat: InspectedSeat): string {
    return name(seat.player, seat.ghost);
}

function MatchBody({ match, reload }: { match: MatchFile; reload: () => void }) {
    const role = useRole();
    const [voiding, setVoiding] = useState(false);
    const rebuilt = useMemo(() => replay(match), [match]);
    const scores = rebuilt.items.length
        ? match.seats.map(
              (s) =>
                  rebuilt.items.filter(
                      (i) => i.cells[s.seat]?.ms !== null && i.cells[s.seat]?.ms !== undefined,
                  ).length,
          )
        : match.seats.map(() => null);
    const length = Date.parse(match.endedAt) - Date.parse(match.startedAt);
    return (
        <>
            <div className="seats" role="list">
                {match.seats.map((seat, i) => (
                    <div
                        key={seat.seat}
                        role="listitem"
                        className={i === 0 ? "seat first" : "seat other"}
                    >
                        <span className="name">
                            {seat.player ? (
                                <a href={hrefFor({ page: "player", id: seat.player.id })}>
                                    {seatName(seat)}
                                </a>
                            ) : (
                                seatName(seat)
                            )}
                        </span>
                        <span className="score">{scores[i] ?? "–"}</span>
                        <span className="meta">
                            {result(seat.result)} · {rating(seat.rating)} {COPY.match.ratingTo}{" "}
                            {rating(seat.ratingAfter)} ({change(seat.rating, seat.ratingAfter)})
                        </span>
                        <span className="row">
                            {seat.held ? <Tag>{COPY.match.held}</Tag> : null}
                            {seat.attested === false ? <Tag>{COPY.match.notAttested}</Tag> : null}
                        </span>
                    </div>
                ))}
            </div>
            {match.ending === "void" ? <p className="notice">{COPY.match.voided}</p> : null}
            <div className="grid two">
                <Panel
                    title={COPY.match.facts}
                    side={
                        mayAct(role, "void") && match.ending !== "void" ? (
                            <button
                                type="button"
                                className="btn small danger"
                                onClick={() => setVoiding(true)}
                            >
                                {COPY.match.voidMatch}
                            </button>
                        ) : null
                    }
                >
                    <Facts
                        items={[
                            [
                                COPY.columns.mode,
                                `${COPY.modes[match.mode]}, ${match.rated ? COPY.match.rated : COPY.match.unrated}`,
                            ],
                            [COPY.columns.kind, COPY.kinds[match.kind]],
                            [COPY.columns.ending, COPY.endings[match.ending]],
                            [COPY.match.started, when(match.startedAt)],
                            [COPY.match.duration, ms(length)],
                            [COPY.match.seed, <span className="mono">{match.seed}</span>],
                            [COPY.match.generator, String(match.generator)],
                            [COPY.match.band, String(match.band)],
                            [COPY.match.colo, match.colo ?? "–"],
                            ...(match.room
                                ? ([[COPY.match.room, match.room]] as [string, string][])
                                : []),
                        ]}
                    />
                </Panel>
                <Panel title={COPY.match.signals} flush>
                    <SignalTable seats={match.seats} />
                </Panel>
            </div>
            <Panel title={COPY.match.replay} flush>
                <p className="body muted">{COPY.match.replayIntro}</p>
                {rebuilt.error ? (
                    <p className="notice bad" role="alert">
                        {COPY.match.replayFailed} {rebuilt.error}
                    </p>
                ) : (
                    <ReplayTable match={match} items={rebuilt.items} />
                )}
            </Panel>
            <Panel title={COPY.match.timeline} flush>
                {match.log ? <Timeline match={match} /> : <Empty>{COPY.match.noLog}</Empty>}
            </Panel>
            {match.log ? (
                <Panel title={COPY.match.events} flush>
                    <LogTable match={match} />
                </Panel>
            ) : null}
            <Panel title={COPY.match.audits} flush>
                <AuditTable audits={match.audits} empty={COPY.player.noAudits} />
            </Panel>
            {voiding ? (
                <ActionDialog
                    type="void"
                    target={{ matchId: match.id }}
                    subject={`${COPY.modes[match.mode]}, ${when(match.endedAt)}`}
                    onClose={() => setVoiding(false)}
                    onDone={() => {
                        setVoiding(false);
                        reload();
                    }}
                />
            ) : null}
        </>
    );
}

const SIGNALS: (keyof SeatSignals)[] = [
    "belowFloor",
    "fastFirstKeys",
    "rhythm",
    "flatness",
    "jump",
    "clockGap",
];

function signalValue(key: keyof SeatSignals, signals: SeatSignals): string {
    const value = signals[key];
    if (value === null) return "–";
    if (key === "clockGap") return ms(value);
    if (key === "belowFloor" || key === "fastFirstKeys") return String(value);
    return decimal(value);
}

function SignalTable({ seats }: { seats: InspectedSeat[] }) {
    return (
        <table>
            <thead>
                <tr>
                    <th />
                    {seats.map((s) => (
                        <th key={s.seat} className="n">
                            {seatName(s)}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td>{COPY.columns.suspicion}</td>
                    {seats.map((s) => (
                        <td key={s.seat} className="n">
                            <b>{decimal(s.suspicion)}</b>
                        </td>
                    ))}
                </tr>
                {SIGNALS.map((key) => (
                    <tr key={key}>
                        <td>{COPY.match.signalNames[key]}</td>
                        {seats.map((s) => (
                            <td key={s.seat} className="n">
                                {s.signals ? signalValue(key, s.signals) : "–"}
                            </td>
                        ))}
                    </tr>
                ))}
                <tr>
                    <td>{COPY.match.attested}</td>
                    {seats.map((s) => (
                        <td key={s.seat} className="n">
                            {s.attested === null
                                ? "–"
                                : s.attested
                                  ? COPY.common.yes
                                  : COPY.common.no}
                        </td>
                    ))}
                </tr>
            </tbody>
        </table>
    );
}

function TimeBar({ cell, floor, scale }: { cell: SeatCell; floor: number | null; scale: number }) {
    if (cell.ms === null) return null;
    const width = Math.min(100, (cell.ms / scale) * 100);
    return (
        <div className="bar" aria-hidden="true">
            <i className={cell.belowFloor ? "fast" : undefined} style={{ width: `${width}%` }} />
            {floor !== null ? (
                <span
                    className="floor"
                    style={{ left: `${Math.min(100, (floor / scale) * 100)}%` }}
                />
            ) : null}
        </div>
    );
}

function CellView({ cell, floor, scale }: { cell: SeatCell; floor: number | null; scale: number }) {
    if (!cell.reached) return <span className="muted">{COPY.match.notReached}</span>;
    return (
        <div style={{ display: "grid", gap: 3 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
                <span className="num">
                    {cell.ms === null ? COPY.match.missed : ms(cell.ms)}
                    {cell.wrong > 0 ? ` · ${COPY.match.wrong} ${cell.wrong}` : ""}
                </span>
                {cell.value !== null ? (
                    <span className="muted num">
                        {COPY.match.typed} {cell.value}
                    </span>
                ) : null}
            </div>
            <TimeBar cell={cell} floor={floor} scale={scale} />
            <div className="muted num" style={{ fontSize: 11.5 }}>
                {cell.clientMs !== null ? `${COPY.match.client} ${ms(cell.clientMs)}` : ""}
                {cell.firstKey !== null ? ` · ${COPY.match.firstKey} ${ms(cell.firstKey)}` : ""}
            </div>
            {cell.belowFloor ? <span className="cell-flag">{COPY.match.belowFloor}</span> : null}
            {cell.fastFirstKey ? (
                <span className="cell-flag">{COPY.match.fastFirstKey}</span>
            ) : null}
        </div>
    );
}

function ReplayTable({ match, items }: { match: MatchFile; items: ReplayItem[] }) {
    const scale = Math.max(
        1,
        ...items.flatMap((i) => i.cells.map((c) => c.ms ?? 0)),
        ...items.map((i) => i.floor ?? 0),
    );
    return (
        <table>
            <thead>
                <tr>
                    <th className="n">#</th>
                    <th>{COPY.match.question}</th>
                    <th className="n">{COPY.match.answer}</th>
                    <th className="n">{COPY.match.floor}</th>
                    {match.seats.map((s) => (
                        <th key={s.seat} style={{ minWidth: 180 }}>
                            {seatName(s)}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {items.map((item) => (
                    <tr key={item.idx}>
                        <td className="n muted">{item.idx + 1}</td>
                        <td>
                            <div className="disp" style={{ fontSize: 18 }}>
                                {item.prompt}
                            </div>
                            <div className="muted mono">{item.label}</div>
                            {item.notes.map((note) => (
                                <div key={note} className="muted" style={{ fontSize: 12 }}>
                                    {note}
                                </div>
                            ))}
                        </td>
                        <td className="n disp">{item.answer}</td>
                        <td className="n">{ms(item.floor)}</td>
                        {item.cells.map((cell) => (
                            <td key={cell.seat}>
                                <CellView cell={cell} floor={item.floor} scale={scale} />
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function Timeline({ match }: { match: MatchFile }) {
    const marks = useMemo(() => timeline(match), [match]);
    const end = Math.max(1, ...marks.map((m) => m.at));
    const pxPerMs = Math.max(0.01, Math.min(0.12, 1600 / end));
    const width = Math.ceil(end * pxPerMs) + 40;
    return (
        <>
            <p className="body muted">{COPY.match.timelineIntro}</p>
            <div className="tracks">
                {match.seats.map((seat, i) => (
                    <div
                        key={seat.seat}
                        className="track"
                        style={{ width }}
                        aria-label={seatName(seat)}
                    >
                        <span className="label">{seatName(seat)}</span>
                        {marks
                            .filter((m) => m.seat === seat.seat)
                            .map((m, k) => {
                                const x = 20 + m.at * pxPerMs;
                                if (m.kind === "event") {
                                    return (
                                        <span
                                            key={k}
                                            className="ev"
                                            style={{ left: x }}
                                            title={`${ms(m.at)} ${m.label}`}
                                        />
                                    );
                                }
                                return (
                                    <span key={k}>
                                        {m.keys.map((offset, j) => (
                                            <span
                                                key={j}
                                                className="key"
                                                style={{ left: x - offset * pxPerMs }}
                                            />
                                        ))}
                                        <span
                                            className={
                                                m.kind === "miss"
                                                    ? "tick miss"
                                                    : i === 0
                                                      ? "tick you"
                                                      : "tick"
                                            }
                                            style={{ left: x }}
                                            title={`${COPY.match.question} ${m.label}, ${ms(m.at)}`}
                                        />
                                    </span>
                                );
                            })}
                    </div>
                ))}
            </div>
        </>
    );
}

function median(values: number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function LogTable({ match }: { match: MatchFile }) {
    const log = match.log;
    if (!log) return null;
    const start = log.startAt ?? Date.parse(match.startedAt);
    return (
        <>
            <table>
                <thead>
                    <tr>
                        <th />
                        <th className="n">{COPY.match.rtt}</th>
                        <th className="n">{COPY.match.away}</th>
                        <th className="n">{COPY.match.violations}</th>
                    </tr>
                </thead>
                <tbody>
                    {log.seats.map((s) => {
                        const seat = match.seats.find((x) => x.seat === s.seat);
                        return (
                            <tr key={s.seat}>
                                <td>
                                    {seat ? seatName(seat) : `${COPY.match.seat} ${s.seat + 1}`}
                                </td>
                                <td className="n">{ms(median(s.rtts))}</td>
                                <td className="n">{ms(s.awayMs)}</td>
                                <td className="n">{s.violations}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {log.events.length > 0 ? (
                <table>
                    <thead>
                        <tr>
                            <th className="n">{COPY.columns.when}</th>
                            <th>{COPY.match.seat}</th>
                            <th>{COPY.columns.type}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {log.events.map((e, i) => {
                            const seat = match.seats.find((x) => x.seat === e.seat);
                            return (
                                <tr key={i}>
                                    <td className="n">{ms(e.at - start)}</td>
                                    <td>{seat ? seatName(seat) : "–"}</td>
                                    <td className="mono">
                                        {e.kind}
                                        {e.detail === undefined
                                            ? ""
                                            : `: ${typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail)}`}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            ) : null}
        </>
    );
}
