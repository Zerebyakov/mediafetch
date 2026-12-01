
import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeHLS } from "./hls-service";

const VALID_MANIFEST = `#EXTM3U
#EXTINF:6.0,
segment-001.ts
#EXTINF:6.0,
segment-002.ts
#EXT-X-ENDLIST
`;

function mockFetchResponse(
    body: string,
    options: {
        status?: number;
        contentType?: string;
        contentLength?: string;
    } = {},
) {
    const headers = new Headers();

    if (options.contentType) {
        headers.set("content-type", options.contentType);
    }

    if (options.contentLength) {
        headers.set("content-length", options.contentLength);
    }

    const response = new Response(body, {
        status: options.status ?? 200,
        headers,
    });

    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);

    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("analyzeHLS", () => {
    it("should successfully analyze a valid HLS manifest", async () => {
        mockFetchResponse(VALID_MANIFEST, {
            contentType: "application/vnd.apple.mpegurl",
        });

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result.success).toBe(true);

        if (result.success) {
            expect(result.result.segments).toHaveLength(2);
            expect(result.result.totalDuration).toBe(12);
            expect(result.result.isLive).toBe(false);
        }
    });

    it("should reject unsupported protocols", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const result = await analyzeHLS(
            "ftp://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "UNSUPPORTED_PROTOCOL",
        });

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("should reject URLs containing credentials", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const result = await analyzeHLS(
            "https://user:password@example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "URL_CREDENTIALS_NOT_ALLOWED",
        });

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("should reject URLs that are not HLS manifests", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const result = await analyzeHLS(
            "https://example.com/video.mp4",
        );

        expect(result).toEqual({
            success: false,
            error: "INVALID_HLS_URL",
        });

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("should return an error when the server responds with HTTP error", async () => {
        mockFetchResponse("", {
            status: 404,
        });

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "HTTP_404",
        });
    });

    it("should reject unsupported content types", async () => {
        mockFetchResponse(VALID_MANIFEST, {
            contentType: "application/json",
        });

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "UNSUPPORTED_CONTENT_TYPE",
        });
    });

    it("should reject manifests exceeding the content-length limit", async () => {
        mockFetchResponse(VALID_MANIFEST, {
            contentLength: String(3 * 1024 * 1024),
        });

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "MANIFEST_TOO_LARGE",
        });
    });

    it("should reject manifests exceeding the actual body size limit", async () => {
        const oversizedManifest =
            `#EXTM3U\n${"A".repeat(2 * 1024 * 1024 + 1)}`;

        mockFetchResponse(oversizedManifest);

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "MANIFEST_TOO_LARGE",
        });
    });

    it("should reject invalid HLS manifest content", async () => {
        mockFetchResponse("This is not an HLS manifest");

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "INVALID_HLS_MANIFEST",
        });
    });

    it("should handle network errors", async () => {
        const fetchMock = vi.fn().mockRejectedValue(
            new Error("Network unavailable"),
        );

        vi.stubGlobal("fetch", fetchMock);

        const result = await analyzeHLS(
            "https://example.com/stream/index.m3u8",
        );

        expect(result).toEqual({
            success: false,
            error: "HLS_FETCH_FAILED",
        });
    });
});
