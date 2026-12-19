import { type FormEvent, useMemo, useState } from "react";

import { mayCall } from "@rally/contract/admin";

import { call } from "./api.ts";
import { COPY } from "./copy.ts";
import { day, errorText } from "./format.ts";
import {
    Dialog,
    Empty,
    Loaded,
    Page,
    ReasonField,
    Tag,
    reasonValid,
    useLoad,
    useRole,
} from "./kit.tsx";
import { type DayRow, type PuzzleFacts, alternatives, dayRows } from "./schedule.ts";

/** The daily schedule: the next 60 days with shortest solutions, previews and swaps. */
export function SchedulePage() {
    const role = useRole();
    const schedule = useLoad(() => call("GET /v1/admin/puzzles", { query: { days: 60 } }), []);
    const [preview, setPreview] = useState<DayRow | null>(null);
    const [swapping, setSwapping] = useState<DayRow | null>(null);
    const rows = useMemo(
        () =>
            schedule.state === "ready" ? dayRows(schedule.data.days, schedule.data.launchDay) : [],
        [schedule],
    );
    if (!mayCall(role, "GET /v1/admin/puzzles")) {
        return <Page title={COPY.schedule.title}>{<Empty>{COPY.common.notAllowed}</Empty>}</Page>;
    }
    return (
        <Page title={COPY.schedule.title} intro={COPY.schedule.intro}>
            <section className="panel">
                <Loaded load={schedule} rows={10}>
                    {(data) => (
                        <div className="flush">
                            <table>
                                <thead>
                                    <tr>
                                        <th className="n">{COPY.schedule.number}</th>
                                        <th>{COPY.schedule.day}</th>
                                        <th>{COPY.schedule.puzzle}</th>
                                        <th className="n">{COPY.schedule.steps}</th>
                                        <th className="n">{COPY.schedule.difficulty}</th>
                                        <th>{COPY.schedule.solution}</th>
                                        <th className="n">{COPY.schedule.plays}</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((row) => (
                                        <tr key={row.day}>
                                            <td className="n disp">{row.number}</td>
                                            <td style={{ whiteSpace: "nowrap" }}>
                                                {day(row.day)}
                                                {row.day === data.today ? (
                                                    <div>
                                                        <Tag tone="you">{COPY.schedule.today}</Tag>
                                                    </div>
                                                ) : null}
                                                {!row.scheduled ? (
                                                    <div title={COPY.schedule.generatedHelp}>
                                                        <Tag tone="line">
                                                            {COPY.schedule.generated}
                                                        </Tag>
                                                    </div>
                                                ) : null}
                                            </td>
                                            <td>
                                                <PuzzleLine facts={row.facts} />
                                                {!row.facts.valid ? (
                                                    <div className="cell-flag">
                                                        {COPY.schedule.invalid}
                                                    </div>
                                                ) : null}
                                            </td>
                                            <td className="n">{row.facts.steps ?? "–"}</td>
                                            <td className="n">{row.facts.difficulty ?? "–"}</td>
                                            <td className="mono">
                                                {row.facts.solution.join(", ")}
                                            </td>
                                            <td className="n">{row.plays}</td>
                                            <td>
                                                <div
                                                    className="row"
                                                    style={{
                                                        justifyContent: "flex-end",
                                                        flexWrap: "nowrap",
                                                    }}
                                                >
                                                    <button
                                                        type="button"
                                                        className="btn small"
                                                        onClick={() => setPreview(row)}
                                                    >
                                                        {COPY.schedule.preview}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn small"
                                                        disabled={row.plays > 0}
                                                        title={
                                                            row.plays > 0
                                                                ? COPY.schedule.played
                                                                : undefined
                                                        }
                                                        onClick={() => setSwapping(row)}
                                                    >
                                                        {COPY.schedule.swap}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Loaded>
            </section>
            {preview ? (
                <Dialog
                    title={`${COPY.product} Daily ${preview.number}, ${day(preview.day)}`}
                    onClose={() => setPreview(null)}
                >
                    <Preview facts={preview.facts} />
                    <ol className="mono" style={{ paddingLeft: 18 }}>
                        {preview.facts.solution.map((step) => (
                            <li key={step}>{step}</li>
                        ))}
                    </ol>
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                        <button type="button" className="btn" onClick={() => setPreview(null)}>
                            {COPY.schedule.close}
                        </button>
                    </div>
                </Dialog>
            ) : null}
            {swapping ? (
                <SwapDialog
                    row={swapping}
                    onClose={() => setSwapping(null)}
                    onDone={() => {
                        setSwapping(null);
                        schedule.reload();
                    }}
                />
            ) : null}
        </Page>
    );
}

function PuzzleLine({ facts }: { facts: PuzzleFacts }) {
    return (
        <div className="row" style={{ flexWrap: "nowrap" }}>
            <span className="tiles" aria-label={facts.tiles.join(", ")}>
                {facts.tiles.map((t, i) => (
                    <span key={i}>{t}</span>
                ))}
            </span>
            <span className="muted">{COPY.schedule.reach}</span>
            <span className="target">{facts.target}</span>
        </div>
    );
}

/** The puzzle as players see it: the target above the tiles. */
function Preview({ facts }: { facts: PuzzleFacts }) {
    return (
        <div className="preview">
            <span className="muted">{COPY.schedule.reach}</span>
            <span className="target">{facts.target}</span>
            <span className="tiles">
                {facts.tiles.map((t, i) => (
                    <span key={i}>{t}</span>
                ))}
            </span>
        </div>
    );
}

function SwapDialog(props: { row: DayRow; onClose: () => void; onDone: () => void }) {
    const choices = useMemo(() => alternatives(props.row.day, props.row), [props.row]);
    const [picked, setPicked] = useState(0);
    const [reason, setReason] = useState("");
    const [touched, setTouched] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const choice = choices[picked];

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (!choice || !reasonValid(reason) || busy) return;
        setBusy(true);
        setError(null);
        try {
            await call("PUT /v1/admin/puzzles/:day", {
                params: { day: props.row.day },
                body: {
                    tiles: choice.tiles,
                    target: choice.target,
                    generator: choice.generator,
                    reason: reason.trim(),
                },
            });
            props.onDone();
        } catch (e) {
            setError(errorText(e));
            setBusy(false);
        }
    }

    return (
        <Dialog title={`${COPY.schedule.swapTitle} ${day(props.row.day)}`} onClose={props.onClose}>
            <form className="stack" onSubmit={submit} noValidate>
                <p className="muted">{COPY.schedule.swapHelp}</p>
                <div className="choices">
                    <div className="choice" style={{ cursor: "default" }}>
                        <Tag tone="line">{COPY.schedule.current}</Tag>
                        <PuzzleLine facts={props.row.facts} />
                        <span className="muted num">{props.row.facts.difficulty ?? "–"}</span>
                    </div>
                    {choices.map((c, i) => (
                        <button
                            key={`${c.target}-${c.tiles.join(",")}`}
                            type="button"
                            className="choice"
                            aria-pressed={i === picked}
                            onClick={() => setPicked(i)}
                        >
                            <span className="num muted">{i + 1}</span>
                            <PuzzleLine facts={c} />
                            <span className="muted num" title={COPY.schedule.difficulty}>
                                {c.difficulty ?? "–"}
                            </span>
                        </button>
                    ))}
                </div>
                {choice ? (
                    <>
                        <Preview facts={choice} />
                        <p className="mono muted">{choice.solution.join(", ")}</p>
                    </>
                ) : null}
                <ReasonField value={reason} onChange={setReason} touched={touched} />
                {error ? (
                    <p className="notice bad" role="alert">
                        {error}
                    </p>
                ) : null}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn" onClick={props.onClose}>
                        {COPY.common.cancel}
                    </button>
                    <button type="submit" className="btn primary" disabled={busy || !choice}>
                        {busy ? COPY.actions.working : COPY.schedule.swap}
                    </button>
                </div>
            </form>
        </Dialog>
    );
}
