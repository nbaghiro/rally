import { type FormEvent, useState } from "react";

import { type AdminConfig, type ConfigChange, mayCall } from "@rally/contract/admin";

import { call } from "./api.ts";
import { AuditTable } from "./audits.tsx";
import { COPY } from "./copy.ts";
import { errorText } from "./format.ts";
import {
    Dialog,
    Empty,
    Field,
    Loaded,
    Page,
    Panel,
    ReasonField,
    Tag,
    reasonValid,
    useLoad,
    useRole,
} from "./kit.tsx";

type Draft =
    | { key: "maintenance"; on: boolean; message: string; until: string }
    | { key: "min_protocol"; version: string }
    | { key: "flag"; name: string; on: boolean };

/** A `datetime-local` value in the browser's zone, as ISO. Empty is no end time. */
export function untilIso(local: string): string | null {
    if (!local.trim()) return null;
    const at = new Date(local);
    return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

function localValue(iso: string | null): string {
    if (!iso) return "";
    const at = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

export function changeFor(draft: Draft, reason: string): ConfigChange | null {
    const r = reason.trim();
    if (!reasonValid(r)) return null;
    if (draft.key === "maintenance") {
        const message = draft.message.trim();
        return {
            key: "maintenance",
            on: draft.on,
            message: message === "" ? null : message,
            until: draft.on ? untilIso(draft.until) : null,
            reason: r,
        };
    }
    if (draft.key === "min_protocol") {
        const version = Number(draft.version);
        return Number.isInteger(version) && version > 0
            ? { key: "min_protocol", version, reason: r }
            : null;
    }
    return { key: "flag", name: draft.name, on: draft.on, reason: r };
}

export function ConfigPage() {
    const role = useRole();
    const config = useLoad(() => call("GET /v1/admin/config"), []);
    if (!mayCall(role, "GET /v1/admin/config")) {
        return <Page title={COPY.config.title}>{<Empty>{COPY.common.notAllowed}</Empty>}</Page>;
    }
    return (
        <Page title={COPY.config.title} intro={COPY.config.intro}>
            <Loaded load={config} rows={6}>
                {(data) => <ConfigBody config={data} reload={config.reload} />}
            </Loaded>
        </Page>
    );
}

function ConfigBody({ config, reload }: { config: AdminConfig; reload: () => void }) {
    const [message, setMessage] = useState(config.maintenance?.message ?? "");
    const [until, setUntil] = useState(localValue(config.maintenance?.until ?? null));
    const [version, setVersion] = useState(String(config.minProtocol));
    const [pending, setPending] = useState<Draft | null>(null);
    const on = config.maintenance !== null;

    return (
        <>
            <div className="grid two">
                <Panel
                    title={COPY.config.maintenance}
                    side={
                        <Tag tone={on ? "you" : "line"}>
                            {on ? COPY.config.maintenanceOn : COPY.config.maintenanceOff}
                        </Tag>
                    }
                >
                    <form
                        className="stack"
                        onSubmit={(event: FormEvent) => {
                            event.preventDefault();
                            setPending({ key: "maintenance", on: !on, message, until });
                        }}
                    >
                        <Field label={COPY.config.message} help={COPY.config.messageHelp}>
                            <textarea
                                name="message"
                                maxLength={280}
                                value={message}
                                onChange={(event) => setMessage(event.target.value)}
                            />
                        </Field>
                        <Field label={COPY.config.until} help={COPY.config.untilHelp}>
                            <input
                                name="until"
                                type="datetime-local"
                                value={until}
                                onChange={(event) => setUntil(event.target.value)}
                            />
                        </Field>
                        <div className="row">
                            <button type="submit" className={on ? "btn" : "btn primary"}>
                                {on ? COPY.config.turnOff : COPY.config.turnOn}
                            </button>
                            {on ? (
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={() =>
                                        setPending({ key: "maintenance", on: true, message, until })
                                    }
                                >
                                    {COPY.config.update}
                                </button>
                            ) : null}
                        </div>
                    </form>
                </Panel>
                <div className="stack">
                    <Panel title={COPY.config.minProtocol}>
                        <form
                            className="row"
                            onSubmit={(event: FormEvent) => {
                                event.preventDefault();
                                setPending({ key: "min_protocol", version });
                            }}
                        >
                            <Field
                                label={COPY.config.minProtocol}
                                help={`${COPY.config.minHelp} ${config.protocol}.`}
                            >
                                <input
                                    name="version"
                                    type="number"
                                    min={1}
                                    max={config.protocol}
                                    value={version}
                                    onChange={(event) => setVersion(event.target.value)}
                                />
                            </Field>
                            <button
                                type="submit"
                                className="btn"
                                disabled={version === String(config.minProtocol)}
                            >
                                {COPY.config.save}
                            </button>
                        </form>
                    </Panel>
                    <Panel title={COPY.config.flags} flush>
                        {config.flags.length === 0 ? (
                            <Empty>{COPY.config.noFlags}</Empty>
                        ) : (
                            <table>
                                <tbody>
                                    {config.flags.map((flag) => (
                                        <tr key={flag.name}>
                                            <td>
                                                <span className="mono">{flag.name}</span>
                                                <div className="muted">{flag.description}</div>
                                            </td>
                                            <td className="n">
                                                <button
                                                    type="button"
                                                    className={
                                                        flag.on ? "btn small primary" : "btn small"
                                                    }
                                                    aria-pressed={flag.on}
                                                    onClick={() =>
                                                        setPending({
                                                            key: "flag",
                                                            name: flag.name,
                                                            on: !flag.on,
                                                        })
                                                    }
                                                >
                                                    {flag.on
                                                        ? COPY.config.maintenanceOn
                                                        : COPY.config.maintenanceOff}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </Panel>
                </div>
            </div>
            <Panel title={COPY.config.history} flush>
                <AuditTable audits={config.history} empty={COPY.config.noHistory} />
            </Panel>
            {pending ? (
                <ConfirmChange
                    draft={pending}
                    onClose={() => setPending(null)}
                    onDone={() => {
                        setPending(null);
                        reload();
                    }}
                />
            ) : null}
        </>
    );
}

function title(draft: Draft): string {
    if (draft.key === "maintenance") {
        return draft.on ? COPY.config.confirmOn : COPY.config.confirmOff;
    }
    if (draft.key === "min_protocol") return `${COPY.config.minProtocol}: ${draft.version}`;
    return `${draft.name}: ${draft.on ? COPY.config.maintenanceOn : COPY.config.maintenanceOff}`;
}

function ConfirmChange(props: { draft: Draft; onClose: () => void; onDone: () => void }) {
    const [reason, setReason] = useState("");
    const [touched, setTouched] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        const body = changeFor(props.draft, reason);
        if (!body || busy) return;
        setBusy(true);
        setError(null);
        try {
            await call("PUT /v1/admin/config", { body });
            props.onDone();
        } catch (e) {
            setError(errorText(e));
            setBusy(false);
        }
    }

    return (
        <Dialog title={title(props.draft)} onClose={props.onClose}>
            <form className="stack" onSubmit={submit} noValidate>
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
                        {busy ? COPY.actions.working : COPY.actions.confirm}
                    </button>
                </div>
            </form>
        </Dialog>
    );
}
