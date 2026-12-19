import { type FormEvent, useState } from "react";

import { type AdminAction, type AdminActionType, mayAct } from "@rally/contract/admin";
import { MODES, type Mode } from "@rally/rules/modes";

import { call } from "./api.ts";
import { COPY } from "./copy.ts";
import { errorText } from "./format.ts";
import { Dialog, Field, ReasonField, reasonValid, useRole } from "./kit.tsx";

// Staff actions. Each one opens a dialog that needs a reason, then posts to /v1/admin/actions,
// where the Worker makes the change and writes the audit entry in the same batch.

export const PLAYER_ACTIONS: readonly Exclude<AdminActionType, "void">[] = [
    "warn",
    "rename",
    "hold",
    "clear",
    "ban",
    "unban",
    "restrict",
    "unrestrict",
    "reset",
    "refund",
    "grant",
];

type Target = { playerId: string } | { matchId: string };

/** Builds the request body from the dialog's fields, or null while something is missing. */
export function actionBody(
    type: AdminActionType,
    target: Target,
    fields: { reason: string; days: string; mode: Mode; since: string },
): AdminAction | null {
    const reason = fields.reason.trim();
    if (!reasonValid(reason)) return null;
    if (type === "void")
        return "matchId" in target ? { type, matchId: target.matchId, reason } : null;
    if (!("playerId" in target)) return null;
    const playerId = target.playerId;
    const days = fields.days.trim() === "" ? null : Number(fields.days);
    if (days !== null && (!Number.isInteger(days) || days < 1)) return null;
    switch (type) {
        case "ban":
        case "restrict":
            return { type, playerId, reason, days };
        case "grant":
            return days === null ? null : { type, playerId, reason, days };
        case "reset":
            return { type, playerId, reason, mode: fields.mode };
        case "refund": {
            const since = Date.parse(fields.since);
            return Number.isNaN(since)
                ? null
                : { type, playerId, reason, since: new Date(since).toISOString() };
        }
        default:
            return { type, playerId, reason };
    }
}

function daysAgo(days: number): string {
    return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

export function ActionDialog(props: {
    type: AdminActionType;
    target: Target;
    subject: string;
    onClose: () => void;
    onDone: () => void;
}) {
    const [reason, setReason] = useState("");
    const [days, setDays] = useState(props.type === "grant" ? "30" : "");
    const [mode, setMode] = useState<Mode>("sprint");
    const [since, setSince] = useState(daysAgo(30));
    const [touched, setTouched] = useState(false);
    const [state, setState] = useState<{ busy: boolean; error: string | null }>({
        busy: false,
        error: null,
    });
    const type = props.type;
    const body = actionBody(type, props.target, { reason, days, mode, since });

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (!body || state.busy) return;
        setState({ busy: true, error: null });
        try {
            await call("POST /v1/admin/actions", { body });
            props.onDone();
        } catch (error) {
            setState({ busy: false, error: errorText(error) });
        }
    }

    return (
        <Dialog title={`${COPY.actions.labels[type]}: ${props.subject}`} onClose={props.onClose}>
            <form className="stack" onSubmit={submit} noValidate>
                <p className="muted">{COPY.actions.help[type]}</p>
                {type === "ban" || type === "restrict" || type === "grant" ? (
                    <Field label={COPY.actions.days}>
                        <input
                            name="days"
                            type="number"
                            min={1}
                            max={type === "grant" ? 366 : 365}
                            inputMode="numeric"
                            value={days}
                            onChange={(event) => setDays(event.target.value)}
                        />
                    </Field>
                ) : null}
                {type === "reset" ? (
                    <Field label={COPY.actions.mode}>
                        <select
                            name="mode"
                            value={mode}
                            onChange={(event) => setMode(event.target.value as Mode)}
                        >
                            {MODES.map((m) => (
                                <option key={m} value={m}>
                                    {COPY.modes[m]}
                                </option>
                            ))}
                        </select>
                    </Field>
                ) : null}
                {type === "refund" ? (
                    <Field label={COPY.actions.since}>
                        <input
                            name="since"
                            type="date"
                            value={since}
                            onChange={(event) => setSince(event.target.value)}
                        />
                    </Field>
                ) : null}
                <ReasonField value={reason} onChange={setReason} touched={touched} />
                {state.error ? (
                    <p className="notice bad" role="alert">
                        {state.error}
                    </p>
                ) : null}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn" onClick={props.onClose}>
                        {COPY.common.cancel}
                    </button>
                    <button
                        type="submit"
                        className={type === "ban" || type === "void" ? "btn danger" : "btn primary"}
                        disabled={state.busy}
                    >
                        {state.busy ? COPY.actions.working : COPY.actions.labels[type]}
                    </button>
                </div>
            </form>
        </Dialog>
    );
}

/** The actions the signed-in role may take on a player, as buttons that open the dialog. */
export function PlayerActions(props: {
    playerId: string;
    subject: string;
    held: boolean;
    banned: boolean;
    restricted: boolean;
    /** Limits the buttons, as in the fair-play queue's row. */
    only?: readonly AdminActionType[];
    onDone: () => void;
}) {
    const role = useRole();
    const [open, setOpen] = useState<AdminActionType | null>(null);
    const shown = PLAYER_ACTIONS.filter((type) => {
        if (!mayAct(role, type)) return false;
        if (props.only && !props.only.includes(type)) return false;
        if (type === "hold") return !props.held;
        if (type === "clear") return props.held;
        if (type === "ban") return !props.banned;
        if (type === "unban") return props.banned;
        if (type === "restrict") return !props.restricted;
        if (type === "unrestrict") return props.restricted;
        return true;
    });
    if (shown.length === 0) return null;
    return (
        <>
            <div className="row">
                {shown.map((type) => (
                    <button
                        key={type}
                        type="button"
                        className={type === "ban" ? "btn small danger" : "btn small"}
                        onClick={() => setOpen(type)}
                    >
                        {COPY.actions.labels[type]}
                    </button>
                ))}
            </div>
            {open ? (
                <ActionDialog
                    type={open}
                    target={{ playerId: props.playerId }}
                    subject={props.subject}
                    onClose={() => setOpen(null)}
                    onDone={() => {
                        setOpen(null);
                        props.onDone();
                    }}
                />
            ) : null}
        </>
    );
}
