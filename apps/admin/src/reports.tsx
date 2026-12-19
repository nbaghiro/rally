import { type FormEvent, useState } from "react";

import { type AdminReport, type ReportOutcome, mayCall } from "@rally/contract/admin";

import { ApiError, call } from "./api.ts";
import { COPY } from "./copy.ts";
import { errorText, name, when } from "./format.ts";
import {
    Dialog,
    Empty,
    Field,
    Loaded,
    Page,
    ReasonField,
    Tag,
    reasonValid,
    useLoad,
    useRole,
    useStaff,
} from "./kit.tsx";
import { hrefFor } from "./route.ts";

type Status = "open" | "mine" | "closed";

/** The report queue: open reports oldest first, with assignment and closing. */
export function Reports({ status }: { status: Status }) {
    const role = useRole();
    const list = useLoad(() => call("GET /v1/admin/reports", { query: { status } }), [status]);
    if (!mayCall(role, "GET /v1/admin/reports")) {
        return <Page title={COPY.reports.title}>{<Empty>{COPY.common.notAllowed}</Empty>}</Page>;
    }
    return (
        <Page
            title={COPY.reports.title}
            intro={COPY.reports.intro}
            side={
                <nav className="tabs" aria-label={COPY.reports.title}>
                    {(["open", "mine", "closed"] as const).map((s) => (
                        <a
                            key={s}
                            href={hrefFor({ page: "reports", status: s })}
                            aria-current={s === status ? "page" : undefined}
                        >
                            {COPY.reports.tabs[s]}
                        </a>
                    ))}
                </nav>
            }
        >
            <section className="panel">
                <Loaded load={list} rows={6}>
                    {(data) =>
                        data.items.length === 0 ? (
                            <Empty>{COPY.reports.empty[status]}</Empty>
                        ) : (
                            <div className="flush">
                                <ReportRows reports={data.items} onChange={list.reload} />
                            </div>
                        )
                    }
                </Loaded>
            </section>
        </Page>
    );
}

/** Report rows; with `onChange` they carry the take, release and close controls. */
export function ReportRows(props: {
    reports: AdminReport[];
    compact?: boolean;
    onChange?: () => void;
}) {
    const staff = useStaff();
    const [closing, setClosing] = useState<AdminReport | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function assign(report: AdminReport, mine: boolean) {
        setError(null);
        try {
            await call("POST /v1/admin/reports/:id/assign", {
                params: { id: report.id },
                body: { mine },
            });
            props.onChange?.();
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
                        <th>{COPY.columns.when}</th>
                        {props.compact ? null : <th>{COPY.columns.reporter}</th>}
                        <th>{COPY.columns.subject}</th>
                        <th>{COPY.columns.reason}</th>
                        <th>{COPY.columns.note}</th>
                        <th>{COPY.columns.status}</th>
                        {props.onChange ? <th /> : null}
                    </tr>
                </thead>
                <tbody>
                    {props.reports.map((r) => (
                        <tr key={r.id}>
                            <td style={{ whiteSpace: "nowrap" }}>
                                {when(r.at)}
                                {r.matchId ? (
                                    <div>
                                        <a href={hrefFor({ page: "match", id: r.matchId })}>
                                            {COPY.columns.match}
                                        </a>
                                    </div>
                                ) : null}
                            </td>
                            {props.compact ? null : (
                                <td>
                                    <a href={hrefFor({ page: "player", id: r.reporter.id })}>
                                        {name(r.reporter)}
                                    </a>
                                </td>
                            )}
                            <td>
                                <a href={hrefFor({ page: "player", id: r.subject.id })}>
                                    {name(r.subject)}
                                </a>
                            </td>
                            <td>
                                {r.appeal ? (
                                    <Tag tone="ink">{COPY.reports.appeal}</Tag>
                                ) : (
                                    COPY.reports.reasons[r.reason]
                                )}
                            </td>
                            <td style={{ maxWidth: 320 }}>{r.note ?? "–"}</td>
                            <td>
                                <Tag
                                    tone={
                                        r.status === "closed"
                                            ? "line"
                                            : r.status === "assigned"
                                              ? "ink"
                                              : undefined
                                    }
                                >
                                    {COPY.reports.status[r.status]}
                                </Tag>
                                {r.staff ? <div className="muted">{r.staff}</div> : null}
                                {r.outcome ? (
                                    <div className="muted">
                                        {outcomeText(r.outcome)}
                                        {r.closedAt ? `, ${when(r.closedAt)}` : ""}
                                    </div>
                                ) : null}
                            </td>
                            {props.onChange ? (
                                <td>
                                    <div className="row" style={{ justifyContent: "flex-end" }}>
                                        {r.status === "open" ? (
                                            <button
                                                type="button"
                                                className="btn small"
                                                onClick={() => assign(r, true)}
                                            >
                                                {COPY.reports.take}
                                            </button>
                                        ) : null}
                                        {r.status === "assigned" && r.staff === staff.email ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="btn small"
                                                    onClick={() => assign(r, false)}
                                                >
                                                    {COPY.reports.release}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn small primary"
                                                    onClick={() => setClosing(r)}
                                                >
                                                    {COPY.reports.close}
                                                </button>
                                            </>
                                        ) : null}
                                    </div>
                                </td>
                            ) : null}
                        </tr>
                    ))}
                </tbody>
            </table>
            {closing ? (
                <CloseDialog
                    report={closing}
                    onClose={() => setClosing(null)}
                    onDone={() => {
                        setClosing(null);
                        props.onChange?.();
                    }}
                />
            ) : null}
        </>
    );
}

function outcomeText(outcome: string): string {
    return outcome === "upheld" || outcome === "dismissed"
        ? COPY.reports.outcomes[outcome]
        : outcome;
}

function CloseDialog(props: { report: AdminReport; onClose: () => void; onDone: () => void }) {
    const [outcome, setOutcome] = useState<ReportOutcome>("upheld");
    const [reason, setReason] = useState("");
    const [touched, setTouched] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const appeal = props.report.appeal !== null;

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (!reasonValid(reason) || busy) return;
        setBusy(true);
        setError(null);
        try {
            await call("POST /v1/admin/reports/:id/close", {
                params: { id: props.report.id },
                body: { outcome, reason: reason.trim() },
            });
            props.onDone();
        } catch (e) {
            setError(
                appeal && e instanceof ApiError && e.code === "forbidden"
                    ? COPY.reports.appealOwn
                    : errorText(e),
            );
            setBusy(false);
        }
    }

    return (
        <Dialog
            title={appeal ? COPY.reports.closeAppealTitle : COPY.reports.closeTitle}
            onClose={props.onClose}
        >
            <form className="stack" onSubmit={submit} noValidate>
                <p className="muted">
                    {name(props.report.subject)},{" "}
                    {appeal ? COPY.reports.appeal : COPY.reports.reasons[props.report.reason]}
                </p>
                {props.report.note ? <p>{props.report.note}</p> : null}
                <Field
                    label={COPY.reports.outcome}
                    help={appeal ? COPY.reports.appealHelp : COPY.reports.upheldHelp}
                >
                    <select
                        name="outcome"
                        value={outcome}
                        onChange={(event) => setOutcome(event.target.value as ReportOutcome)}
                    >
                        <option value="upheld">{COPY.reports.outcomes.upheld}</option>
                        <option value="dismissed">{COPY.reports.outcomes.dismissed}</option>
                    </select>
                </Field>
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
                    <button type="submit" className="btn primary" disabled={busy}>
                        {busy ? COPY.actions.working : COPY.reports.close}
                    </button>
                </div>
            </form>
        </Dialog>
    );
}
