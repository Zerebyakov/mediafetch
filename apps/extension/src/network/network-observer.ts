
import {
    NetworkMediaSchema,
    type NetworkMedia
} from "@mediafetch/contracts";

import {
    registerNetworkMedia
} from "../media/media-registry";

import {
    classifyMedia
} from "../media/media-classifier";

export function registerNetworkObserver(): void {

    chrome.webRequest.onHeadersReceived.addListener(
        details => {

            if (details.tabId < 0) return;

            if (
                details.method !== "GET" &&
                details.method !== "HEAD"
            ) {
                return;
            }

            // Accept successful responses, including 206.
            if (
                details.statusCode < 200 ||
                details.statusCode >= 300
            ) {
                return;
            }

            const headers = details.responseHeaders ?? [];

            const contentType = headers.find(
                header =>
                    header.name.toLowerCase() === "content-type"
            )?.value ?? "";

            const contentLength = headers.find(
                header =>
                    header.name.toLowerCase() === "content-length"
            )?.value;

            const url = details.url;

            if (
                !url.startsWith("http://") &&
                !url.startsWith("https://")
            ) {
                return;
            }

            // Classify before constructing the candidate.
            const classification = classifyMedia(
                url,
                contentType
            );

            if (!classification) return;

            const candidate: NetworkMedia = {
                id: crypto.randomUUID(),

                tabId: details.tabId,

                url,
                initiator: details.initiator,

                kind: classification.kind,
                protocol: classification.protocol,

                mimeType: contentType || undefined,

                contentLength:
                    contentLength && /^\d+$/.test(contentLength)
                        ? Number(contentLength)
                        : undefined,

                statusCode: details.statusCode,
                detectedAt: Date.now(),

                source: "network"
            };

            const validation =
                NetworkMediaSchema.safeParse(candidate);

            if (!validation.success) {
                return;
            }

            void registerNetworkMedia(validation.data).catch(
                error => {
                    console.error(
                        "[MediaFetch] Registry update failed:",
                        error
                    );
                }
            );
        },

        {
            urls: [
                "http://*/*",
                "https://*/*"
            ],

            types: [
                "media",
                "xmlhttprequest",
                "other"
            ]
        },

        ["responseHeaders"]
    );

    console.info(
        "[MediaFetch] Network observer registered."
    );
}
