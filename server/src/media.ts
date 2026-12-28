import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";

// ============================================================
// OPENING AUDIO CACHE
//
// The first time an opening is needed, its audio is extracted once
// (128 kbps MP3, about 1.5 MB) into data/audio. Every clip after that
// is cut from the local file, so the CDN is only contacted once per
// opening and random start points cost nothing.
// ============================================================

export type Clip = { buffer: Buffer; type: string };

const here = path.dirname(fileURLToPath(import.meta.url));

const audioDir =
    process.env.AUDIO_CACHE_DIR ?? path.resolve(here, "../../data/audio");

const MAX_CACHE_BYTES =
    (Number(process.env.AUDIO_CACHE_MAX_MB) || 2000) * 1024 * 1024;

// 128 kbps constant bitrate = 16000 bytes per second.
const BYTES_PER_SECOND = 16000;

// Anything smaller than this is certainly a broken extraction.
const MIN_VALID_BYTES = 20_000;

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function audioFileFor(url: string): string {
    const hash = createHash("sha1").update(url).digest("hex").slice(0, 20);

    return path.join(audioDir, `${hash}.mp3`);
}

// ------------------------------------------------------------
// Extract the whole audio track once
// ------------------------------------------------------------

async function extractAudio(url: string, file: string): Promise<void> {
    fs.mkdirSync(audioDir, { recursive: true });

    const temporary = `${file}.tmp`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5 * 60 * 1000);

    try {
        const response = await fetch(url, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: controller.signal
        });

        if (!response.ok || !response.body) {
            throw new Error(`Source HTTP ${response.status}`);
        }

        const expected = Number(response.headers.get("content-length")) || 0;

        await new Promise<void>((resolve, reject) => {
            const ffmpeg = spawn("ffmpeg", [
                "-v", "error",
                "-y",
                "-i", "pipe:0",
                "-vn",
                "-c:a", "libmp3lame",
                "-b:a", "128k",
                "-f", "mp3",
                temporary
            ]);

            let stderr = "";
            let received = 0;

            controller.signal.addEventListener("abort", () =>
                ffmpeg.kill("SIGKILL")
            );

            ffmpeg.stderr.on("data", chunk => { stderr += chunk; });
            ffmpeg.stdin.on("error", () => {});
            ffmpeg.on("error", reject);

            ffmpeg.on("close", code => {
                if (code !== 0) {
                    reject(new Error(`ffmpeg exited with ${code}: ${stderr.slice(0, 300)}`));
                } else if (expected && received < expected) {
                    // The download ended early: never cache a truncated opening.
                    reject(new Error(`Download cut short (${received}/${expected} bytes)`));
                } else {
                    resolve();
                }
            });

            const source = Readable.fromWeb(response.body as any);

            source.on("data", chunk => { received += chunk.length; });
            source.on("error", () => ffmpeg.kill("SIGKILL"));
            source.pipe(ffmpeg.stdin);
        });

        if (fs.statSync(temporary).size < MIN_VALID_BYTES) {
            throw new Error("Extracted audio is too small");
        }

        fs.renameSync(temporary, file);

    } catch (e) {
        fs.rmSync(temporary, { force: true });
        throw e;
    } finally {
        clearTimeout(timeout);
    }
}

// ------------------------------------------------------------
// Cut a clip from the cached file (fast, no re-encoding)
// ------------------------------------------------------------

function cutClip(file: string, seconds: number, start: number): Promise<Clip> {
    return new Promise((resolve, reject) => {
        const ffmpeg = spawn("ffmpeg", [
            "-v", "error",
            "-ss", start.toFixed(3),
            "-i", file,
            "-t", String(seconds),
            "-vn",
            "-c:a", "copy",
            "-map_metadata", "-1",
            "-id3v2_version", "0",
            "-write_xing", "0",
            "-f", "mp3",
            "pipe:1"
        ]);

        const chunks: Buffer[] = [];
        let stderr = "";

        const timeout = setTimeout(() => ffmpeg.kill("SIGKILL"), 30_000);

        ffmpeg.stdout.on("data", chunk => chunks.push(chunk));
        ffmpeg.stderr.on("data", chunk => { stderr += chunk; });

        ffmpeg.on("error", error => {
            clearTimeout(timeout);
            reject(error);
        });

        ffmpeg.on("close", code => {
            clearTimeout(timeout);

            if (code === 0 && chunks.length > 0) {
                resolve({ buffer: Buffer.concat(chunks), type: "audio/mpeg" });
            } else {
                reject(new Error(`ffmpeg cut failed (${code}): ${stderr.slice(0, 300)}`));
            }
        });
    });
}

// ------------------------------------------------------------
// Keep the cache under its size limit (oldest files go first)
// ------------------------------------------------------------

export function pruneAudioCache(maxBytes: number = MAX_CACHE_BYTES): void {
    try {
        if (!fs.existsSync(audioDir)) return;

        const files: { file: string; size: number; time: number }[] = [];

        for (const name of fs.readdirSync(audioDir)) {
            const file = path.join(audioDir, name);

            // Leftovers of an interrupted extraction.
            if (name.endsWith(".tmp")) {
                fs.rmSync(file, { force: true });
                continue;
            }

            if (!name.endsWith(".mp3")) continue;

            const stat = fs.statSync(file);

            files.push({ file, size: stat.size, time: stat.mtimeMs });
        }

        let total = files.reduce((sum, f) => sum + f.size, 0);

        files.sort((a, b) => a.time - b.time);

        let removed = 0;

        for (const f of files) {
            if (total <= maxBytes) break;

            fs.rmSync(f.file, { force: true });
            total -= f.size;
            removed++;
        }

        console.log(
            `[Audio] Cache: ${files.length - removed} openings, ` +
                `${Math.round(total / 1024 / 1024)} MB` +
                (removed ? ` (removed ${removed} old ones)` : "")
        );
    } catch (e) {
        console.error("[Audio] Could not prune the cache:", e);
    }
}

// ------------------------------------------------------------
// Public API
// ------------------------------------------------------------

// Only downloads are serialized, so the CDN never sees parallel requests.
// Cutting from files that are already cached is not limited.
let downloadChain: Promise<unknown> = Promise.resolve();

function limited<T>(job: () => Promise<T>): Promise<T> {
    const run = downloadChain.then(job, job);
    downloadChain = run.catch(() => {});
    return run;
}

export async function fetchMedia(
    url: string,
    seconds: number,
    randomStart: boolean,
    fixedStart = 0
): Promise<Clip> {
    const file = audioFileFor(url);

    if (!fs.existsSync(file)) {
        await limited(async () => {
            // Another job may have cached it while this one was waiting.
            if (fs.existsSync(file)) return;

            let lastError: unknown;

            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    await extractAudio(url, file);

                    console.log(`[Audio] Cached ${path.basename(file)} <- ${url}`);

                    pruneAudioCache();
                    return;
                } catch (e) {
                    lastError = e;

                    console.warn(
                        `[Audio] Attempt ${attempt}/3 failed for ${url}: ` +
                            String(e).slice(0, 300)
                    );

                    await sleep(1500 * attempt);
                }
            }

            throw lastError;
        });
    }

    // Mark as recently used so pruning removes the stalest files first.
    const now = new Date();
    fs.utimesSync(file, now, now);

    const length = fs.statSync(file).size / BYTES_PER_SECOND;
    const latest = Math.max(0, length - seconds);

    const start = randomStart
        ? Math.random() * latest
        : Math.min(fixedStart, latest);

    console.log(`[Media] Clip ${seconds}s from ${start.toFixed(1)}s of ${length.toFixed(0)}s`);

    return cutClip(file, seconds, start);
}
