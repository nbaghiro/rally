/**
 * The seeded random source every generator draws from. It uses only 32-bit integer arithmetic
 * and exact float divisions, so Node, workerd and Hermes produce the same stream for a seed.
 */

/** Seeds are non-negative safe integers, so they fit the `bigint` column and a JS number. */
export const MAX_SEED = Number.MAX_SAFE_INTEGER;

export function isSeed(value: number): boolean {
    return Number.isSafeInteger(value) && value >= 0;
}

export type Random = {
    /** The next raw 32-bit unsigned value. */
    next(): number;
    /** A float in [0, 1). */
    float(): number;
    /** An integer from `min` to `max`, both included. */
    int(min: number, max: number): number;
    /** True with probability `p`. */
    chance(p: number): boolean;
    pick<T>(items: readonly T[]): T;
    /** Picks an index with probability proportional to its weight. */
    weighted(weights: readonly number[]): number;
};

const TWO_32 = 4294967296;

/** sfc32, seeded from the 53-bit seed's two halves and warmed up before use. */
export function createRandom(seed: number): Random {
    if (!isSeed(seed)) throw new Error(`Seed must be a non-negative safe integer, got ${seed}`);
    let a = (seed % TWO_32) >>> 0;
    let b = Math.floor(seed / TWO_32) >>> 0;
    let c = 0x9e3779b9;
    let d = 1;

    function next(): number {
        const t = (((a + b) >>> 0) + d) >>> 0;
        d = (d + 1) >>> 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) >>> 0;
        c = ((c << 21) | (c >>> 11)) >>> 0;
        c = (c + t) >>> 0;
        return t;
    }

    for (let i = 0; i < 16; i++) next();

    function float(): number {
        return next() / TWO_32;
    }

    function int(min: number, max: number): number {
        if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
            throw new Error(`Bad range ${min} to ${max}`);
        }
        return min + Math.floor(float() * (max - min + 1));
    }

    function pick<T>(items: readonly T[]): T {
        if (items.length === 0) throw new Error("Cannot pick from an empty list");
        return items[int(0, items.length - 1)] as T;
    }

    function weighted(weights: readonly number[]): number {
        const total = weights.reduce((sum, w) => sum + w, 0);
        if (!(total > 0)) throw new Error("Weights must add up to more than zero");
        let roll = float() * total;
        for (let i = 0; i < weights.length; i++) {
            roll -= weights[i] as number;
            if (roll < 0) return i;
        }
        return weights.length - 1;
    }

    return { next, float, int, chance: (p) => float() < p, pick, weighted };
}

/** cyrb53: a fast 53-bit string hash, used to turn dates and labels into seeds. */
export function seedFromText(text: string): number {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 2097152 * (h2 >>> 0) + (h1 >>> 0);
}

/** A child seed for one part of a match, such as a Reach round or a Recall replay. */
export function deriveSeed(seed: number, ...parts: readonly (number | string)[]): number {
    return seedFromText(`${seed}:${parts.join(":")}`);
}
