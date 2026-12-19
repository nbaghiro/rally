import type { Audit } from "@rally/contract/admin";

import { COPY } from "./copy.ts";
import { when } from "./format.ts";
import { Empty } from "./kit.tsx";

/** The audit entries for a player, a match or the config, newest first. */
export function AuditTable({ audits, empty }: { audits: Audit[]; empty: string }) {
    if (audits.length === 0) return <Empty>{empty}</Empty>;
    return (
        <table>
            <thead>
                <tr>
                    <th>{COPY.columns.when}</th>
                    <th>{COPY.columns.action}</th>
                    <th>{COPY.columns.reason}</th>
                    <th>{COPY.columns.staff}</th>
                </tr>
            </thead>
            <tbody>
                {audits.map((a, i) => (
                    <tr key={`${a.at}-${i}`}>
                        <td style={{ whiteSpace: "nowrap" }}>{when(a.at)}</td>
                        <td>
                            <span className="mono">{a.action}</span>
                            {dataText(a.data) ? (
                                <div className="muted mono">{dataText(a.data)}</div>
                            ) : null}
                        </td>
                        <td>{a.reason}</td>
                        <td>{a.staff}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function dataText(data: unknown): string {
    if (data === null || data === undefined) return "";
    if (typeof data !== "object") return String(data);
    const entries = Object.entries(data as Record<string, unknown>);
    return entries
        .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
        .join(", ");
}
