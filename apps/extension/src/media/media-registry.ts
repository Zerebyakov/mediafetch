
import {
    UnifiedMediaSchema,
    type UnifiedMedia,
    type MediaCandidate,
    type NetworkMedia
} from "@mediafetch/contracts";

import { classifyMedia } from "./media-classifier";

const STORAGE_PREFIX = "media:";
// Serialize Registry operations per tab to prevent
// concurrent storage updates from overwriting each other.
const registryQueues = new Map<number, Promise<void>>();

async function withTabQueue<T>(
    tabId: number,
    operation: () => Promise<T>
): Promise<T> {
    const previous = registryQueues.get(tabId) ?? Promise.resolve();

    let release!: () => void;

    const current = new Promise<void>((resolve) => {
        release = resolve;
    });

    registryQueues.set(tabId, current);

    await previous;

    try {
        return await operation();
    } finally {
        release();

        if (registryQueues.get(tabId) === current) {
            registryQueues.delete(tabId);
        }
    }
}

function createMediaId(tabId: number, url: string): string {
    return `${tabId}:${url}`;
}


function mapDOMCandidate(
    tabId: number,
    candidate: MediaCandidate
): UnifiedMedia | null {

    const classification = classifyMedia(
        candidate.url,
        candidate.mimeType
    );

    // Preserve Blob media even when its URL
    // cannot be classified by extension or MIME.
    if (!classification && !candidate.isBlob) {
        return null;
    }

    const kind =
        classification?.kind ?? candidate.elementType;

    const protocol =
        classification?.protocol ?? "direct";

    const now = Date.now();

    return {
        id: createMediaId(tabId, candidate.url),
        tabId,
        url: candidate.url,

        kind,
        protocol,

        mimeType: candidate.mimeType,

        width: candidate.width,
        height: candidate.height,

        duration: candidate.duration,

        isBlob: candidate.isBlob,
        isLive: candidate.isLive,

        sources: ["dom"],

        firstSeenAt: now,
        lastSeenAt: now
    };
}

function mapNetworkCandidate(
    candidate: NetworkMedia
): UnifiedMedia | null {

    const classification = classifyMedia(
        candidate.url,
        candidate.mimeType
    );

    // Unknown network resources are not media candidates.
    if (!classification) return null;

    const now = candidate.detectedAt;

    return {
        id: createMediaId(candidate.tabId, candidate.url),
        tabId: candidate.tabId,
        url: candidate.url,

        kind: classification.kind,
        protocol: classification.protocol,

        mimeType: candidate.mimeType,
        contentLength: candidate.contentLength,

        width: 0,
        height: 0,

        duration: null,

        isBlob: false,
        isLive: false,

        sources: ["network"],

        firstSeenAt: now,
        lastSeenAt: now
    };
}

async function readRegistry(
    tabId: number
): Promise<UnifiedMedia[]> {

    const key = `${STORAGE_PREFIX}${tabId}`;

    const stored = await chrome.storage.session.get(key);

    const raw: unknown = stored[key];

    if (!Array.isArray(raw)) return [];

    const valid: UnifiedMedia[] = [];

    for (const item of raw) {
        const result = UnifiedMediaSchema.safeParse(item);

        if (result.success) {
            valid.push(result.data);
        }
    }

    return valid;
}

async function writeRegistry(
    tabId: number,
    items: UnifiedMedia[]
): Promise<void> {

    const key = `${STORAGE_PREFIX}${tabId}`;

    await chrome.storage.session.set({
        [key]: items
    });
}


async function upsert(
    incoming: UnifiedMedia
): Promise<void> {
    await withTabQueue(incoming.tabId, async () => {
        const existing = await readRegistry(incoming.tabId);

        const index = existing.findIndex(
            item => item.url === incoming.url
        );

        const previous =
            index >= 0 ? existing[index] : undefined;

        if (previous) {
            const merged: UnifiedMedia = {
                ...previous,
                ...incoming,

                // Preserve previously detected metadata.
                mimeType: incoming.mimeType ?? previous.mimeType,

                width: incoming.width || previous.width,
                height: incoming.height || previous.height,

                duration:
                    incoming.duration ?? previous.duration,

                contentLength:
                    incoming.contentLength ?? previous.contentLength,

                isBlob: incoming.isBlob || previous.isBlob,
                isLive: incoming.isLive || previous.isLive,

                sources: [
                    ...new Set([
                        ...previous.sources,
                        ...incoming.sources
                    ])
                ],

                firstSeenAt: previous.firstSeenAt,
                lastSeenAt: Date.now()
            };

            existing[index] = merged;
        } else {
            existing.push(incoming);
        }

        const limited = existing.slice(-200);

        await writeRegistry(incoming.tabId, limited);
    });
}


export async function registerDOMMedia(
    tabId: number,
    candidates: MediaCandidate[]
): Promise<void> {

    for (const candidate of candidates) {
        const mapped = mapDOMCandidate(tabId, candidate);

        if (mapped) {
            await upsert(mapped);
        }
    }
}

export async function registerNetworkMedia(
    candidate: NetworkMedia
): Promise<void> {

    const mapped = mapNetworkCandidate(candidate);

    if (!mapped) {
        return;
    }

    await upsert(mapped);
}

export async function getMediaRegistry(
    tabId: number
): Promise<UnifiedMedia[]> {

    return readRegistry(tabId);
}

export async function clearMediaRegistry(
    tabId: number
): Promise<void> {
    await withTabQueue(tabId, async () => {
        const key = `${STORAGE_PREFIX}${tabId}`;

        await chrome.storage.session.remove(key);
    });
}
