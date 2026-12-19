import { type FormEvent, useEffect, useState } from "react";

import { type AdminRouteKey, type StaffSelf, mayCall } from "@rally/contract/admin";

import { forgetAccess, signInStandIn } from "./access.ts";
import { ApiError, call } from "./api.ts";
import { ConfigPage } from "./config.tsx";
import { COPY } from "./copy.ts";
import { Health } from "./health.tsx";
import { Holds } from "./holds.tsx";
import { Inspector } from "./inspector.tsx";
import { Field, Mark, StaffContext } from "./kit.tsx";
import { Player, Players } from "./players.tsx";
import { Reports } from "./reports.tsx";
import { type Page, type Route, hrefFor, useRoute } from "./route.ts";
import { SchedulePage } from "./schedule-page.tsx";
import { readStatus } from "./status.ts";

type Gate =
    | { state: "checking" }
    | { state: "down"; message: string }
    | { state: "signIn" }
    | { state: "notStaff" }
    | { state: "ended" }
    | { state: "in"; staff: StaffSelf; standIns: boolean };

/** Works out who is signed in: the API's health first, then `GET /v1/admin/me`. */
async function checkGate(): Promise<Gate> {
    const status = await readStatus();
    if (status.state !== "up") return { state: "down", message: COPY.signIn.apiDown };
    try {
        const staff = await call("GET /v1/admin/me");
        return { state: "in", staff, standIns: status.standIns };
    } catch (error) {
        if (error instanceof ApiError && error.code === "forbidden") return { state: "notStaff" };
        if (error instanceof ApiError && error.code === "unauthorized") {
            return status.standIns ? { state: "signIn" } : { state: "ended" };
        }
        return { state: "down", message: COPY.signIn.apiDown };
    }
}

/** The console: the Access gate, the navigation and the page the URL picks. */
export function Console() {
    const [gate, setGate] = useState<Gate>({ state: "checking" });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let live = true;
        checkGate().then((next) => {
            if (live) setGate(next);
        });
        return () => {
            live = false;
        };
    }, [attempt]);

    const recheck = () => setAttempt((n) => n + 1);

    if (gate.state === "checking") {
        return (
            <div className="signin">
                <p className="muted" role="status">
                    {COPY.signIn.checking}
                </p>
            </div>
        );
    }
    if (gate.state === "signIn") return <SignIn onSignedIn={recheck} />;
    if (gate.state !== "in") {
        const text =
            gate.state === "down"
                ? gate.message
                : gate.state === "notStaff"
                  ? COPY.signIn.notStaff
                  : COPY.signIn.accessEnded;
        return (
            <div className="signin">
                <div className="card">
                    <span className="logo">
                        <Mark />
                        {COPY.product} <small>{COPY.console}</small>
                    </span>
                    <p role="alert">{text}</p>
                    <div className="row">
                        <button
                            type="button"
                            className="btn primary"
                            onClick={() => window.location.reload()}
                        >
                            {COPY.signIn.reload}
                        </button>
                        {gate.state === "notStaff" ? (
                            <button
                                type="button"
                                className="btn"
                                onClick={() => {
                                    forgetAccess();
                                    recheck();
                                }}
                            >
                                {COPY.nav.signOut}
                            </button>
                        ) : null}
                    </div>
                </div>
            </div>
        );
    }
    return (
        <StaffContext.Provider value={gate.staff}>
            <Shell
                staff={gate.staff}
                standIns={gate.standIns}
                onSignOut={() => {
                    forgetAccess();
                    recheck();
                }}
            />
        </StaffContext.Provider>
    );
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
    const [email, setEmail] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!email.trim() || busy) return;
        setBusy(true);
        setError(null);
        const result = await signInStandIn(email);
        setBusy(false);
        if (result.ok) onSignedIn();
        else setError(result.reason === "network" ? COPY.signIn.network : COPY.signIn.refused);
    }

    return (
        <div className="signin">
            <form onSubmit={submit}>
                <span className="logo" style={{ padding: 0 }}>
                    <Mark />
                    {COPY.product} <small>{COPY.console}</small>
                </span>
                <h1>{COPY.signIn.title}</h1>
                <p className="muted">{COPY.signIn.standIn}</p>
                <Field label={COPY.signIn.email} error={error}>
                    <input
                        name="email"
                        type="email"
                        autoComplete="username"
                        required
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoFocus
                    />
                </Field>
                <button type="submit" className="btn primary" disabled={busy}>
                    {busy ? COPY.signIn.working : COPY.signIn.submit}
                </button>
            </form>
        </div>
    );
}

const NAV: { page: Page; route: Route; label: string; needs: AdminRouteKey }[] = [
    {
        page: "players",
        route: { page: "players", q: "" },
        label: COPY.nav.players,
        needs: "GET /v1/admin/players",
    },
    {
        page: "holds",
        route: { page: "holds" },
        label: COPY.nav.holds,
        needs: "GET /v1/admin/holds",
    },
    {
        page: "reports",
        route: { page: "reports", status: "open" },
        label: COPY.nav.reports,
        needs: "GET /v1/admin/reports",
    },
    {
        page: "schedule",
        route: { page: "schedule" },
        label: COPY.nav.schedule,
        needs: "GET /v1/admin/puzzles",
    },
    {
        page: "health",
        route: { page: "health" },
        label: COPY.nav.health,
        needs: "GET /v1/admin/queues",
    },
    {
        page: "config",
        route: { page: "config" },
        label: COPY.nav.config,
        needs: "GET /v1/admin/config",
    },
];

/** Which nav entry a page belongs to: a player and a match sit under Players. */
function section(route: Route): Page {
    return route.page === "player" || route.page === "match" ? "players" : route.page;
}

function Shell(props: { staff: StaffSelf; standIns: boolean; onSignOut: () => void }) {
    const route = useRoute();
    const current = section(route);
    return (
        <div className="shell">
            <aside className="side">
                <a className="logo" href={hrefFor({ page: "players", q: "" })}>
                    <Mark />
                    {COPY.product} <small>{COPY.console}</small>
                </a>
                <nav className="nav" aria-label={COPY.console}>
                    {NAV.filter((item) => mayCall(props.staff.role, item.needs)).map((item) => (
                        <a
                            key={item.page}
                            href={hrefFor(item.route)}
                            aria-current={current === item.page ? "page" : undefined}
                        >
                            {item.label}
                        </a>
                    ))}
                </nav>
                <div className="who">
                    <span className="muted">{COPY.nav.signedInAs}</span>
                    <b>{props.staff.email}</b>
                    <span>{COPY.roles[props.staff.role]}</span>
                    {props.standIns ? <span className="tag line">{COPY.nav.standIns}</span> : null}
                    {props.standIns ? (
                        <button type="button" className="btn small" onClick={props.onSignOut}>
                            {COPY.nav.signOut}
                        </button>
                    ) : null}
                </div>
            </aside>
            <main className="main">
                <Current route={route} />
            </main>
        </div>
    );
}

function Current({ route }: { route: Route }) {
    switch (route.page) {
        case "players":
            return <Players key={route.q} q={route.q} />;
        case "player":
            return <Player id={route.id} />;
        case "match":
            return <Inspector id={route.id} />;
        case "holds":
            return <Holds />;
        case "reports":
            return <Reports status={route.status} />;
        case "schedule":
            return <SchedulePage />;
        case "health":
            return <Health />;
        case "config":
            return <ConfigPage />;
    }
}
