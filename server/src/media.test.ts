import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// These tests use a real ffmpeg and are skipped when it is not installed.
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("opening audio cache", () => {
    let dir: string;
    let server: Server;
    let url: string;
    let hits = 0;

    let fetchMedia: typeof import("./media.js").fetchMedia;
    let pruneAudioCache: typeof import("./media.js").pruneAudioCache;

    const cachedFiles = () =>
        fs.existsSync(path.join(dir, "audio"))
            ? fs.readdirSync(path.join(dir, "audio"))
            : [];

    beforeAll(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "blindtest-"));
        process.env.AUDIO_CACHE_DIR = path.join(dir, "audio");

        // A 20 second "opening": tiny video plus a sine wave.
        const source = path.join(dir, "source.mkv");

        execFileSync("ffmpeg", [
            "-v", "error",
            "-f", "lavfi", "-i", "testsrc=duration=20:size=160x120:rate=5",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=20",
            "-c:v", "mpeg4",
            "-c:a", "libmp3lame",
            "-f", "matroska",
            source
        ]);

        const size = fs.statSync(source).size;

        server = createServer((_req, res) => {
            hits++;
            res.writeHead(200, {
                "Content-Type": "video/x-matroska",
                "Content-Length": size
            });
            fs.createReadStream(source).pipe(res);
        });

        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));

        url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/opening.mkv`;

        // Imported after the environment variable is set.
        ({ fetchMedia, pruneAudioCache } = await import("./media.js"));
    }, 60_000);

    afterAll(async () => {
        await new Promise(resolve => server?.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it("downloads an opening once and cuts a clip of the right length", async () => {
        const clip = await fetchMedia(url, 2, false);

        // 128 kbps = 16000 bytes per second
        expect(clip.type).toBe("audio/mpeg");
        expect(clip.buffer.length).toBeGreaterThan(26_000);
        expect(clip.buffer.length).toBeLessThan(38_000);

        expect(hits).toBe(1);
        expect(cachedFiles().filter(f => f.endsWith(".mp3"))).toHaveLength(1);
        expect(cachedFiles().filter(f => f.endsWith(".tmp"))).toHaveLength(0);
    }, 30_000);

    it("produces a clip that starts on an MP3 frame", async () => {
        const { buffer } = await fetchMedia(url, 1, false);

        expect(buffer[0]).toBe(0xff);
        expect(buffer[1] & 0xe0).toBe(0xe0);
    });

    it("serves later clips from the cache without contacting the source", async () => {
        await fetchMedia(url, 3, true);
        await fetchMedia(url, 3, false);

        expect(hits).toBe(1);
    });

    it("keeps random starts inside the track", async () => {
        for (let i = 0; i < 6; i++) {
            const { buffer } = await fetchMedia(url, 10, true);

            // A 10 s clip of a 20 s track must always be complete.
            expect(buffer.length).toBeGreaterThan(140_000);
            expect(buffer.length).toBeLessThan(175_000);
        }
    }, 30_000);

    it("clamps a fixed start that is past the end", async () => {
        const { buffer } = await fetchMedia(url, 5, false, 999);

        expect(buffer.length).toBeGreaterThan(70_000);
        expect(buffer.length).toBeLessThan(90_000);
    });

    it("removes the oldest files when the cache is too big", () => {
        expect(cachedFiles().length).toBeGreaterThan(0);

        pruneAudioCache(0);

        expect(cachedFiles().filter(f => f.endsWith(".mp3"))).toHaveLength(0);
    });
});
