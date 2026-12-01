
import {
    ScanRequestSchema,
    HLSAnalyzeRequestSchema,
    HLSResultSchema,
    type MediaCandidate,
    type ScanResponse,
    type HLSAnalyzeResponse
} from "@mediafetch/contracts";

import {
    analyzeHLS
} from "../src/streaming/hls-service";

import {
    registerNetworkObserver
} from "../src/network/network-observer";

import {
    registerDOMMedia
} from "../src/media/media-registry";

/**
 * Scanner berjalan di halaman website.
 * Fungsi ini harus mandiri karena akan diserialisasi
 * dan dijalankan melalui chrome.scripting.
 */
function scanPageMedia(): MediaCandidate[] {
    const elements = Array.from(
        document.querySelectorAll("video, audio")
    );

    const candidates: MediaCandidate[] = [];
    const seen = new Set<string>();

    elements.forEach((element, index) => {
        const media = element as HTMLVideoElement | HTMLAudioElement;

        const sources = [
            media.currentSrc,
            media.src,
            ...Array.from(media.querySelectorAll("source"))
                .map((source) => source.src)
        ].filter(Boolean);

        for (const url of sources) {
            if (seen.has(url)) continue;

            seen.add(url);

            const isBlob = url.startsWith("blob:");

            candidates.push({
                id: `${media.tagName.toLowerCase()}-${index}-${candidates.length}`,
                elementType: media.tagName.toLowerCase() as "video" | "audio",
                url,
                mimeType:
                    media.querySelector("source")?.getAttribute("type") ||
                    undefined,

                duration: Number.isFinite(media.duration)
                    ? media.duration
                    : null,

                width: media instanceof HTMLVideoElement
                    ? media.videoWidth
                    : 0,

                height: media instanceof HTMLVideoElement
                    ? media.videoHeight
                    : 0,

                isBlob,

                isLive: media.duration === Infinity
            });
        }
    });

    return candidates;
}

/**
 * Background Service Worker
 */
export default defineBackground(() => {
    console.info("[MediaFetch] Background initialized.");

    registerNetworkObserver();

    chrome.runtime.onInstalled.addListener((details) => {
        console.info(
            "[MediaFetch] Installation event:",
            details.reason
        );
    });

    chrome.runtime.onMessage.addListener(
        (message, sender, sendResponse) => {
            // Only accept messages from this extension.
            if (sender.id !== chrome.runtime.id) {
                return;
            }

            const messageType = (
                message as { type?: unknown } | null
            )?.type;

            /**
             * DOM Scanner request
             */
            if (messageType === "MEDIA.SCAN_ACTIVE_TAB") {
                const validation = ScanRequestSchema.safeParse(message);

                if (!validation.success) {
                    return;
                }

                void handleScanRequest()
                    .then(sendResponse)
                    .catch((error: unknown) => {
                        console.error(
                            "[MediaFetch] Scan failed:",
                            error
                        );

                        sendResponse({
                            success: false,
                            candidates: [],
                            error: "SCAN_FAILED"
                        } satisfies ScanResponse);
                    });

                return true;
            }

            /**
             * HLS Analysis request
             */
            if (messageType === "HLS.ANALYZE") {
                const validation = HLSAnalyzeRequestSchema.safeParse(message);

                if (!validation.success) {
                    sendResponse({
                        success: false,
                        error: "INVALID_REQUEST"
                    } satisfies HLSAnalyzeResponse);

                    return;
                }

                void handleHLSAnalyzeRequest(validation.data)
                    .then(sendResponse)
                    .catch((error: unknown) => {
                        console.error(
                            "[MediaFetch] HLS request failed:",
                            error
                        );

                        sendResponse({
                            success: false,
                            error: "HLS_ANALYSIS_FAILED"
                        } satisfies HLSAnalyzeResponse);
                    });

                return true;
            }
        }
    );
});

/**
 * Handle DOM Scanner request.
 */
async function handleScanRequest(): Promise<ScanResponse> {
    const tabs = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true
    });

    const activeTab = tabs[0];

    if (!activeTab?.id) {
        return {
            success: false,
            candidates: [],
            error: "NO_ACTIVE_TAB"
        };
    }

    const url = activeTab.url ?? "";

    // Browser internal pages cannot be scanned.
    if (
        !url.startsWith("http://") &&
        !url.startsWith("https://")
    ) {
        return {
            success: false,
            candidates: [],
            error: "UNSUPPORTED_PAGE"
        };
    }

    const results = await chrome.scripting.executeScript({
        target: {
            tabId: activeTab.id
        },
        func: scanPageMedia
    });

    const candidates = results[0]?.result ?? [];

    await registerDOMMedia(
        activeTab.id,
        candidates
    );

    return {
        success: true,
        candidates
    };
}

/**
 * Handle HLS manifest analysis request.
 *
 * Permission is checked before analyzeHLS() performs fetch().
 */
async function handleHLSAnalyzeRequest(
    request: {
        type: "HLS.ANALYZE";
        tabId: number;
        url: string;
    }
): Promise<HLSAnalyzeResponse> {
    // 1. Verify that the requested tab exists.
    let tab: chrome.tabs.Tab;

    try {
        tab = await chrome.tabs.get(request.tabId);
    } catch {
        return {
            success: false,
            error: "TAB_NOT_FOUND"
        };
    }

    // 2. Only allow analysis associated with normal web pages.
    const pageUrl = tab.url ?? "";

    if (
        !pageUrl.startsWith("http://") &&
        !pageUrl.startsWith("https://")
    ) {
        return {
            success: false,
            error: "UNSUPPORTED_PAGE"
        };
    }

    // 3. Validate the manifest URL.
    let manifestUrl: URL;

    try {
        manifestUrl = new URL(request.url);
    } catch {
        return {
            success: false,
            error: "INVALID_HLS_URL"
        };
    }

    if (
        manifestUrl.protocol !== "http:" &&
        manifestUrl.protocol !== "https:"
    ) {
        return {
            success: false,
            error: "UNSUPPORTED_PROTOCOL"
        };
    }

    if (manifestUrl.username || manifestUrl.password) {
        return {
            success: false,
            error: "URL_CREDENTIALS_NOT_ALLOWED"
        };
    }

    if (!/\.m3u8$/i.test(manifestUrl.pathname)) {
        return {
            success: false,
            error: "INVALID_HLS_URL"
        };
    }

    // 4. Check host permission before performing fetch().
    const requiredOrigin = `${manifestUrl.origin}/*`;

    let hasPermission: boolean;

    try {
        hasPermission = await chrome.permissions.contains({
            origins: [requiredOrigin]
        });
    } catch (error) {
        console.error(
            "[MediaFetch] Permission check failed:",
            error
        );

        return {
            success: false,
            error: "PERMISSION_CHECK_FAILED"
        };
    }

    if (!hasPermission) {
        return {
            success: false,
            error: "HOST_PERMISSION_REQUIRED"
        };
    }

    // 5. Analyze manifest only after permission is granted.
    const analysis = await analyzeHLS(manifestUrl.href);

    if (!analysis.success) {
        return {
            success: false,
            error: analysis.error
        };
    }

    // 6. Validate parser output against shared contract.
    const resultValidation = HLSResultSchema.safeParse(
        analysis.result
    );

    if (!resultValidation.success) {
        console.error(
            "[MediaFetch] Invalid HLS parser result:",
            resultValidation.error
        );

        return {
            success: false,
            error: "INVALID_HLS_RESULT"
        };
    }

    return {
        success: true,
        result: resultValidation.data
    };
}
