// The server clock. In development with the stand-ins on, a dev route can move it forward or back
// so date-bound behaviour (pair limits, cooldowns, days, jobs) can be tried without waiting. The
// offset lives in the isolate, which locally holds the Worker and its objects together. Alarms
// are set in real time, so times computed on the moved clock go through `realTime` first.

let offset = 0;

export function now(): number {
    return Date.now() + offset;
}

export function clockOffset(): number {
    return offset;
}

/** Only the dev route calls this, and only with the stand-ins on. */
export function setClockOffset(ms: number): void {
    offset = Math.trunc(ms);
}

/** A time on the server clock as the real time an alarm needs. */
export function realTime(at: number): number {
    return at - offset;
}

export function iso(at: number = now()): string {
    return new Date(at).toISOString();
}
