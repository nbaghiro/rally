import {
    type ReactNode,
    createContext,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";

import type { StaffRole, StaffSelf } from "@rally/contract/admin";
import { MARK } from "@rally/brand/mark";

import { COPY } from "./copy.ts";
import { errorText } from "./format.ts";

// The console's building blocks. Pages are made from these and the classes in console.css.

export const StaffContext = createContext<StaffSelf>({ email: "", role: "support" });

export function useStaff(): StaffSelf {
    return useContext(StaffContext);
}

export function useRole(): StaffRole {
    return useStaff().role;
}

export type Load<T> =
    { state: "loading" } | { state: "ready"; data: T } | { state: "error"; error: unknown };

/** Loads on mount and when `deps` change; `reload` runs it again and keeps the old data meanwhile. */
export function useLoad<T>(
    load: () => Promise<T>,
    deps: readonly unknown[],
    every?: number,
): Load<T> & { reload: () => void } {
    const [value, setValue] = useState<Load<T>>({ state: "loading" });
    const [tick, setTick] = useState(0);
    const loader = useRef(load);
    useLayoutEffect(() => {
        loader.current = load;
    });
    const reload = useCallback(() => setTick((t) => t + 1), []);
    const lastTick = useRef(tick);

    useEffect(() => {
        let live = true;
        // A reload keeps the old data on screen; new inputs (another player) start from loading.
        if (lastTick.current === tick) setValue({ state: "loading" });
        lastTick.current = tick;
        loader.current().then(
            (data) => live && setValue({ state: "ready", data }),
            (error: unknown) => live && setValue({ state: "error", error }),
        );
        return () => {
            live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [...deps, tick]);

    useEffect(() => {
        if (!every) return;
        const id = setInterval(reload, every);
        return () => clearInterval(id);
    }, [every, reload]);

    return { ...value, reload };
}

export function Mark({ size = 26 }: { size?: number }) {
    return (
        <svg
            viewBox={`0 0 ${MARK.width} ${MARK.height}`}
            width={size}
            height={(size * MARK.height) / MARK.width}
            aria-hidden="true"
        >
            <path d={MARK.them} fill="var(--ink)" />
            <path d={MARK.you} fill="var(--you)" />
        </svg>
    );
}

export function Page(props: {
    title: string;
    intro?: ReactNode;
    side?: ReactNode;
    children: ReactNode;
}) {
    return (
        <>
            <div className="head">
                <div>
                    <h1>{props.title}</h1>
                    {props.intro ? <p>{props.intro}</p> : null}
                </div>
                {props.side ? <div className="row">{props.side}</div> : null}
            </div>
            <div className="stack">{props.children}</div>
        </>
    );
}

export function Panel(props: {
    title: ReactNode;
    side?: ReactNode;
    flush?: boolean;
    children: ReactNode;
}) {
    return (
        <section className="panel">
            <header>
                <h2>{props.title}</h2>
                {props.side ? <div className="row">{props.side}</div> : null}
            </header>
            <div className={props.flush ? "flush" : "body"}>{props.children}</div>
        </section>
    );
}

export function Facts(props: { items: [string, ReactNode][] }) {
    return (
        <dl className="facts">
            {props.items.map(([term, value]) => (
                <div key={term} style={{ display: "contents" }}>
                    <dt>{term}</dt>
                    <dd>{value}</dd>
                </div>
            ))}
        </dl>
    );
}

export function Tag(props: {
    tone?: "you" | "ink" | "line" | "hatch" | undefined;
    children: ReactNode;
}) {
    const tone = props.tone === "hatch" ? "tag hatch" : props.tone ? `tag ${props.tone}` : "tag";
    return <span className={tone}>{props.children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
    return <p className="empty">{children}</p>;
}

export function Skeleton({ rows = 3 }: { rows?: number | undefined }) {
    return (
        <div className="body stack" aria-busy="true" aria-label={COPY.common.loading}>
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="skeleton" style={{ width: `${90 - i * 15}%` }} />
            ))}
        </div>
    );
}

export function Failure(props: { error: unknown; retry?: () => void }) {
    return (
        <div className="notice bad row" role="alert" style={{ justifyContent: "space-between" }}>
            <span>{errorText(props.error)}</span>
            {props.retry ? (
                <button type="button" className="btn small" onClick={props.retry}>
                    {COPY.common.retry}
                </button>
            ) : null}
        </div>
    );
}

/** Renders the loaded data, a skeleton while loading, or the error with a retry. */
export function Loaded<T>(props: {
    load: Load<T> & { reload: () => void };
    rows?: number;
    children: (data: T) => ReactNode;
}) {
    if (props.load.state === "loading") return <Skeleton rows={props.rows} />;
    if (props.load.state === "error") {
        return <Failure error={props.load.error} retry={props.load.reload} />;
    }
    return <>{props.children(props.load.data)}</>;
}

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const onClose = useRef(props.onClose);
    useLayoutEffect(() => {
        onClose.current = props.onClose;
    });
    useEffect(() => {
        const close = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose.current();
        };
        window.addEventListener("keydown", close);
        ref.current?.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
        return () => window.removeEventListener("keydown", close);
    }, []);
    return (
        <div
            className="scrim"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) props.onClose();
            }}
        >
            <div
                className="dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="dialog-title"
                ref={ref}
            >
                <h2 id="dialog-title">{props.title}</h2>
                {props.children}
            </div>
        </div>
    );
}

export function Field(props: {
    label: string;
    help?: ReactNode;
    error?: string | null;
    children: ReactNode;
}) {
    return (
        <label className="field">
            {props.label}
            {props.children}
            {props.error ? <small className="error">{props.error}</small> : null}
            {props.help && !props.error ? <small>{props.help}</small> : null}
        </label>
    );
}

/** The reason box every action needs; `valid` is true once it meets the contract's minimum. */
export function reasonValid(reason: string): boolean {
    return reason.trim().length >= 3;
}

export function ReasonField(props: {
    value: string;
    onChange: (value: string) => void;
    touched: boolean;
}) {
    const error = props.touched && !reasonValid(props.value) ? COPY.actions.reasonShort : null;
    return (
        <Field label={COPY.actions.reason} help={COPY.actions.reasonHelp} error={error}>
            <textarea
                name="reason"
                required
                maxLength={500}
                value={props.value}
                onChange={(event) => props.onChange(event.target.value)}
            />
        </Field>
    );
}
