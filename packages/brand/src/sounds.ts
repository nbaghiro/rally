/**
 * Rally's sounds, synthesised so they have one source and no licence to track. Each is a few
 * short tones with a fast attack and decay, quiet enough to sit under a duel. `pnpm brand` writes
 * them to apps/app/assets/sounds as 16-bit mono WAV.
 */

export const SAMPLE_RATE = 22_050;

type Tone = {
    /** Hz at the start and end of the tone; equal for a steady pitch. */
    from: number;
    to: number;
    /** Start and length in milliseconds. */
    at: number;
    ms: number;
    gain: number;
    wave: "sine" | "triangle" | "square";
};

function tone(
    from: number,
    at: number,
    ms: number,
    gain: number,
    wave: Tone["wave"] = "sine",
    to = from,
): Tone {
    return { from, to, at, ms, gain, wave };
}

export const SOUNDS = {
    /** A keypad press: a short, dry tick. */
    key: [tone(1900, 0, 14, 0.18, "triangle")],
    /** A correct answer: two rising notes. */
    correct: [tone(880, 0, 60, 0.32), tone(1320, 55, 90, 0.32)],
    /** A wrong answer: a low buzz. */
    wrong: [tone(196, 0, 150, 0.22, "square", 160)],
    /** Each count of the 3, 2, 1 before a duel. */
    count: [tone(660, 0, 90, 0.3, "triangle")],
    /** The duel starts. */
    go: [tone(990, 0, 180, 0.34, "triangle")],
    /** A match is found. */
    found: [tone(523, 0, 70, 0.28), tone(659, 60, 70, 0.28), tone(784, 120, 120, 0.3)],
    /** The result screen after a win. */
    win: [tone(659, 0, 90, 0.3), tone(784, 85, 90, 0.3), tone(1047, 170, 220, 0.32)],
    /** The result screen after a loss or a draw. */
    lose: [tone(523, 0, 120, 0.26, "triangle"), tone(392, 110, 220, 0.26, "triangle")],
} as const satisfies Record<string, readonly Tone[]>;

export type SoundName = keyof typeof SOUNDS;

export const SOUND_NAMES = Object.keys(SOUNDS) as SoundName[];

function sample(wave: Tone["wave"], phase: number): number {
    const cycle = phase - Math.floor(phase);
    if (wave === "square") return cycle < 0.5 ? 1 : -1;
    if (wave === "triangle") return 1 - 4 * Math.abs(cycle - 0.5);
    return Math.sin(2 * Math.PI * cycle);
}

/** The sound as mono samples between -1 and 1. */
export function samples(name: SoundName): Float32Array {
    const tones: readonly Tone[] = SOUNDS[name];
    const end = Math.max(...tones.map((t) => t.at + t.ms));
    const out = new Float32Array(Math.ceil((end / 1000) * SAMPLE_RATE));
    for (const t of tones) {
        const start = Math.floor((t.at / 1000) * SAMPLE_RATE);
        const length = Math.floor((t.ms / 1000) * SAMPLE_RATE);
        const attack = Math.max(1, Math.floor(0.004 * SAMPLE_RATE));
        let phase = 0;
        for (let i = 0; i < length && start + i < out.length; i++) {
            const progress = i / length;
            const hz = t.from + (t.to - t.from) * progress;
            phase += hz / SAMPLE_RATE;
            const envelope = Math.min(1, i / attack) * Math.pow(1 - progress, 2);
            out[start + i] = (out[start + i] ?? 0) + sample(t.wave, phase) * t.gain * envelope;
        }
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] ?? 0));
    return out;
}

/** The sound as a 16-bit mono PCM WAV file. */
export function wav(name: SoundName): Uint8Array {
    const data = samples(name);
    const bytes = new Uint8Array(44 + data.length * 2);
    const view = new DataView(bytes.buffer);
    const ascii = (at: number, text: string) => {
        for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
    };
    ascii(0, "RIFF");
    view.setUint32(4, 36 + data.length * 2, true);
    ascii(8, "WAVE");
    ascii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i++) {
        view.setInt16(44 + i * 2, Math.round((data[i] ?? 0) * 32_767), true);
    }
    return bytes;
}
