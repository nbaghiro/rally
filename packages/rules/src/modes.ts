/** The rated modes in v1, in the order the lobby shows them. */
export const MODES = ["sprint", "reach", "recall"] as const;

export type Mode = (typeof MODES)[number];

export function isMode(value: string): value is Mode {
    return (MODES as readonly string[]).includes(value);
}
