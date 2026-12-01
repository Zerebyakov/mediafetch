
export type MediaClassification = {
    kind: "video" | "audio" | "playlist";
    protocol: "direct" | "hls" | "dash";
    extension?: string;
};

const VIDEO_EXTENSIONS = [
    ".mp4",
    ".m4v",
    ".webm",
    ".mov",
    ".mkv",
    ".avi"
];

const AUDIO_EXTENSIONS = [
    ".mp3",
    ".m4a",
    ".aac",
    ".wav",
    ".ogg",
    ".opus",
    ".flac"
];

function getPathname(url: string): string {
    try {
        return new URL(url).pathname.toLowerCase();
    } catch {
        return "";
    }
}

function getExtension(pathname: string): string | undefined {
    const match = pathname.match(/\.([a-z0-9]+)$/i);

    const extension = match?.[1];

    if (!extension) {
        return undefined;
    }

    return `.${extension.toLowerCase()}`;
}

export function classifyMedia(
    url: string,
    mimeType = ""
): MediaClassification | null {

    const pathname = getPathname(url);

    const extension = getExtension(pathname);

    const mime = mimeType
        .split(";")[0]
        ?.trim()
        .toLowerCase() ?? "";

    // HLS
    if (
        extension === ".m3u8" ||
        mime.includes("mpegurl")
    ) {
        return {
            kind: "playlist",
            protocol: "hls",
            extension
        };
    }

    // DASH
    if (
        extension === ".mpd" ||
        mime === "application/dash+xml"
    ) {
        return {
            kind: "playlist",
            protocol: "dash",
            extension
        };
    }

    // Video MIME
    if (mime.startsWith("video/")) {
        return {
            kind: "video",
            protocol: "direct",
            extension
        };
    }

    // Audio MIME
    if (mime.startsWith("audio/")) {
        return {
            kind: "audio",
            protocol: "direct",
            extension
        };
    }

    // Video extension fallback
    if (
        extension &&
        VIDEO_EXTENSIONS.includes(extension)
    ) {
        return {
            kind: "video",
            protocol: "direct",
            extension
        };
    }

    // Audio extension fallback
    if (
        extension &&
        AUDIO_EXTENSIONS.includes(extension)
    ) {
        return {
            kind: "audio",
            protocol: "direct",
            extension
        };
    }

    return null;
}
