
export type HLSVariant = {
    uri: string;
    bandwidth: number;
    averageBandwidth?: number;
    resolution?: {
        width: number;
        height: number;
    };
    codecs?: string;
    frameRate?: number;
    audioGroup?: string;
    subtitlesGroup?: string;
};

export type HLSSegment = {
    uri: string;
    duration: number;
    title?: string;
    byteRange?: string;
    discontinuity: boolean;
    programDateTime?: string;
};

export type HLSRendition = {
    type: string;
    groupId: string;
    name: string;
    uri?: string;
    language?: string;
    isDefault: boolean;
    autoselect: boolean;
};

export type HLSKeyInfo = {
    method: string;
    uri?: string;
    iv?: string;
    keyFormat?: string;
};

export type HLSResult = {
    type: "master" | "media";
    manifestUrl: string;
    variants: HLSVariant[];
    renditions: HLSRendition[];
    segments: HLSSegment[];
    targetDuration?: number;
    mediaSequence: number;
    playlistType?: "VOD" | "EVENT";
    isLive: boolean;
    hasEndList: boolean;
    encryption?: HLSKeyInfo;
    initializationSegment?: string;
    totalDuration: number;
};

function resolveUrl(uri: string, baseUrl: string): string {
    return new URL(uri, baseUrl).href;
}

function parseAttributes(input: string): Record<string, string> {
    const result: Record<string, string> = {};

    const regex = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/gi;

    for (const match of input.matchAll(regex)) {
        const key = match[1];
        const value = match[2];

        if (key && value !== undefined) {
            result[key] = value.replace(/^"|"$/g, "");
        }
    }

    return result;
}

function optionalNumber(value?: string): number | undefined {
    if (value === undefined) return undefined;

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : undefined;
}

function parseResolution(value?: string) {
    if (!value) return undefined;

    const match = value.match(/^(\d+)x(\d+)$/i);

    if (!match) return undefined;

    return {
        width: Number(match[1]),
        height: Number(match[2])
    };
}

export function parseHLS(
    manifestText: string,
    manifestUrl: string
): HLSResult {
    const lines = manifestText
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

    if (lines[0] !== "#EXTM3U") {
        throw new Error("INVALID_HLS_MANIFEST");
    }

    const variants: HLSVariant[] = [];
    const renditions: HLSRendition[] = [];
    const segments: HLSSegment[] = [];

    let pendingVariant: Record<string, string> | null = null;
    let pendingDuration: number | null = null;
    let pendingTitle: string | undefined;
    let pendingByteRange: string | undefined;
    let pendingDiscontinuity = false;
    let pendingProgramDateTime: string | undefined;

    let targetDuration: number | undefined;
    let mediaSequence = 0;
    let playlistType: "VOD" | "EVENT" | undefined;
    let hasEndList = false;
    let encryption: HLSKeyInfo | undefined;
    let initializationSegment: string | undefined;

    for (const line of lines.slice(1)) {
        if (line.startsWith("#EXT-X-STREAM-INF:")) {
            pendingVariant = parseAttributes(
                line.slice("#EXT-X-STREAM-INF:".length)
            );
            continue;
        }

        if (line.startsWith("#EXT-X-I-FRAME-STREAM-INF:")) {
            const attrs = parseAttributes(
                line.slice("#EXT-X-I-FRAME-STREAM-INF:".length)
            );

            if (attrs.URI) {
                variants.push({
                    uri: resolveUrl(attrs.URI, manifestUrl),
                    bandwidth: optionalNumber(attrs.BANDWIDTH) ?? 0,
                    resolution: parseResolution(attrs.RESOLUTION),
                    codecs: attrs.CODECS
                });
            }

            continue;
        }

        if (line.startsWith("#EXT-X-MEDIA:")) {
            const attrs = parseAttributes(
                line.slice("#EXT-X-MEDIA:".length)
            );

            if (attrs.TYPE && attrs["GROUP-ID"] && attrs.NAME) {
                renditions.push({
                    type: attrs.TYPE,
                    groupId: attrs["GROUP-ID"],
                    name: attrs.NAME,
                    uri: attrs.URI
                        ? resolveUrl(attrs.URI, manifestUrl)
                        : undefined,
                    language: attrs.LANGUAGE,
                    isDefault: attrs.DEFAULT === "YES",
                    autoselect: attrs.AUTOSELECT === "YES"
                });
            }

            continue;
        }

        if (line.startsWith("#EXTINF:")) {
            const value = line.slice("#EXTINF:".length);
            const separator = value.indexOf(",");

            pendingDuration = Number(
                separator >= 0 ? value.slice(0, separator) : value
            );

            if (!Number.isFinite(pendingDuration)) {
                pendingDuration = null;
            }

            pendingTitle = separator >= 0
                ? value.slice(separator + 1)
                : undefined;

            continue;
        }

        if (line.startsWith("#EXT-X-TARGETDURATION:")) {
            targetDuration = optionalNumber(
                line.slice("#EXT-X-TARGETDURATION:".length)
            );
            continue;
        }

        if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
            mediaSequence = optionalNumber(
                line.slice("#EXT-X-MEDIA-SEQUENCE:".length)
            ) ?? 0;
            continue;
        }

        if (line.startsWith("#EXT-X-PLAYLIST-TYPE:")) {
            const value = line.slice("#EXT-X-PLAYLIST-TYPE:".length);

            if (value === "VOD" || value === "EVENT") {
                playlistType = value;
            }

            continue;
        }

        if (line.startsWith("#EXT-X-BYTERANGE:")) {
            pendingByteRange = line.slice(
                "#EXT-X-BYTERANGE:".length
            );
            continue;
        }

        if (line === "#EXT-X-DISCONTINUITY") {
            pendingDiscontinuity = true;
            continue;
        }

        if (line.startsWith("#EXT-X-PROGRAM-DATE-TIME:")) {
            pendingProgramDateTime = line.slice(
                "#EXT-X-PROGRAM-DATE-TIME:".length
            );
            continue;
        }

        if (line.startsWith("#EXT-X-KEY:")) {
            const attrs = parseAttributes(
                line.slice("#EXT-X-KEY:".length)
            );

            encryption = {
                method: attrs.METHOD ?? "UNKNOWN",
                uri: attrs.URI
                    ? resolveUrl(attrs.URI, manifestUrl)
                    : undefined,
                iv: attrs.IV,
                keyFormat: attrs.KEYFORMAT
            };

            if (encryption.method === "NONE") {
                encryption = undefined;
            }

            continue;
        }

        if (line.startsWith("#EXT-X-MAP:")) {
            const attrs = parseAttributes(
                line.slice("#EXT-X-MAP:".length)
            );

            initializationSegment = attrs.URI
                ? resolveUrl(attrs.URI, manifestUrl)
                : undefined;

            continue;
        }

        if (line === "#EXT-X-ENDLIST") {
            hasEndList = true;
            continue;
        }

        if (line.startsWith("#")) {
            continue;
        }

        // A URI following EXT-X-STREAM-INF is a variant.
        if (pendingVariant) {
            variants.push({
                uri: resolveUrl(line, manifestUrl),
                bandwidth: optionalNumber(
                    pendingVariant.BANDWIDTH
                ) ?? 0,
                averageBandwidth: optionalNumber(
                    pendingVariant["AVERAGE-BANDWIDTH"]
                ),
                resolution: parseResolution(
                    pendingVariant.RESOLUTION
                ),
                codecs: pendingVariant.CODECS,
                frameRate: optionalNumber(
                    pendingVariant["FRAME-RATE"]
                ),
                audioGroup: pendingVariant.AUDIO,
                subtitlesGroup: pendingVariant.SUBTITLES
            });

            pendingVariant = null;
            continue;
        }

        // A URI following EXTINF is a media segment.
        if (pendingDuration !== null) {
            segments.push({
                uri: resolveUrl(line, manifestUrl),
                duration: pendingDuration,
                title: pendingTitle,
                byteRange: pendingByteRange,
                discontinuity: pendingDiscontinuity,
                programDateTime: pendingProgramDateTime
            });

            pendingDuration = null;
            pendingTitle = undefined;
            pendingByteRange = undefined;
            pendingDiscontinuity = false;
            pendingProgramDateTime = undefined;
        }
    }

    const isMaster = variants.length > 0;

    return {
        type: isMaster ? "master" : "media",
        manifestUrl,
        variants,
        renditions,
        segments,
        targetDuration,
        mediaSequence,
        playlistType,
        isLive: !isMaster && !hasEndList,
        hasEndList,
        encryption,
        initializationSegment,
        totalDuration: segments.reduce(
            (total, segment) => total + segment.duration,
            0
        )
    };
}
