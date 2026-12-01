
import { parseHLS } from "./hls-parser";

import type { HLSResult } from "./hls-parser";

export type HLSServiceResult =
    | {
        success: true;
        result: HLSResult;
    }
    | {
        success: false;
        error: string;
    };

export async function analyzeHLS(
    url: string
): Promise<HLSServiceResult> {
    try {
        const parsedUrl = new URL(url);

        if (
            parsedUrl.protocol !== "http:" &&
            parsedUrl.protocol !== "https:"
        ) {
            return {
                success: false,
                error: "UNSUPPORTED_PROTOCOL"
            };
        }

        if (parsedUrl.username || parsedUrl.password) {
            return {
                success: false,
                error: "URL_CREDENTIALS_NOT_ALLOWED"
            };
        }

        if (!/\.m3u8$/i.test(parsedUrl.pathname)) {
            return {
                success: false,
                error: "INVALID_HLS_URL"
            };
        }

        const response = await fetch(parsedUrl.href, {
            method: "GET",
            headers: {
                Accept: "application/vnd.apple.mpegurl, application/x-mpegURL, text/plain"
            },
            cache: "no-store",
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.timeout(15000)
        });

        if (!response.ok) {
            return {
                success: false,
                error: `HTTP_${response.status}`
            };
        }

        const contentType =
            response.headers.get("content-type") ?? "";

        if (
            contentType &&
            !contentType.includes("mpegurl") &&
            !contentType.includes("text/plain") &&
            !contentType.includes("octet-stream")
        ) {
            return {
                success: false,
                error: "UNSUPPORTED_CONTENT_TYPE"
            };
        }

        const contentLength = Number(
            response.headers.get("content-length")
        );

        if (
            Number.isFinite(contentLength) &&
            contentLength > 2 * 1024 * 1024
        ) {
            return {
                success: false,
                error: "MANIFEST_TOO_LARGE"
            };
        }

        const manifestText = await response.text();

        if (
            new TextEncoder().encode(manifestText).byteLength >
            2 * 1024 * 1024
        ) {
            return {
                success: false,
                error: "MANIFEST_TOO_LARGE"
            };
        }

        const result = parseHLS(
            manifestText,
            response.url || parsedUrl.href
        );

        return {
            success: true,
            result
        };

    } catch (error) {
        console.error(
            "[MediaFetch] HLS analysis failed:",
            error
        );

        return {
            success: false,
            error:
                error instanceof Error &&
                error.message === "INVALID_HLS_MANIFEST"
                    ? "INVALID_HLS_MANIFEST"
                    : "HLS_FETCH_FAILED"
        };
    }
}
