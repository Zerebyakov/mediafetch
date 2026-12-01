
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import {
    ScanResponseSchema,
    UnifiedMediaSchema,
    HLSAnalyzeResponseSchema,
    type UnifiedMedia,
    type HLSResultContract
} from "@mediafetch/contracts";

import "../src/styles.css";

type PermissionStatus =
    | "checking"
    | "granted"
    | "not-granted"
    | "unsupported";

function Popup() {
    // UI state
    const [loading, setLoading] = useState(false);
    const [networkLoading, setNetworkLoading] = useState(false);

    const [error, setError] = useState<string | null>(null);

    // Active tab
    const [currentTabId, setCurrentTabId] =
        useState<number | null>(null);

    const [currentTabUrl, setCurrentTabUrl] =
        useState<string | null>(null);

    // Permission state
    const [permissionStatus, setPermissionStatus] =
        useState<PermissionStatus>("checking");

    // Unified Media Registry
    const [unifiedMedia, setUnifiedMedia] =
        useState<UnifiedMedia[]>([]);


    // HLS Analysis
    const [hlsLoadingId, setHlsLoadingId] = useState<string | null>(null);

    const [hlsError, setHlsError] = useState<string | null>(null);

    const [hlsResult, setHlsResult] =
        useState<HLSResultContract | null>(null);

    const [hlsResultMediaId, setHlsResultMediaId] =
        useState<string | null>(null);
    // ==========================================
    // LOAD UNIFIED MEDIA
    // ==========================================

    async function loadUnifiedMedia(tabId: number) {
        const key = `media:${tabId}`;

        const stored = await chrome.storage.session.get(key);

        const raw: unknown = stored[key];

        if (!Array.isArray(raw)) {
            setUnifiedMedia([]);
            return;
        }

        const valid: UnifiedMedia[] = [];

        for (const item of raw) {
            const result = UnifiedMediaSchema.safeParse(item);

            if (result.success) {
                valid.push(result.data);
            }
        }

        setUnifiedMedia(valid);
    }


    // ==========================================
    // INITIALIZE ACTIVE TAB
    // ==========================================

    useEffect(() => {
        let mounted = true;

        async function initialize() {
            try {
                const [tab] = await chrome.tabs.query({
                    active: true,
                    lastFocusedWindow: true
                });

                if (!mounted || tab?.id === undefined) {
                    return;
                }

                setCurrentTabId(tab.id);
                setCurrentTabUrl(tab.url ?? null);

                await loadUnifiedMedia(tab.id);

            } catch (err) {
                console.error(
                    "[MediaFetch] Failed to initialize popup:",
                    err
                );

                if (mounted) {
                    setError("INITIALIZATION_FAILED");
                }
            }
        }

        void initialize();

        return () => {
            mounted = false;
        };
    }, []);


    // ==========================================
    // OBSERVE REGISTRY CHANGES
    // ==========================================


    useEffect(() => {
        if (currentTabId === null) {
            return;
        }

        // Capture a stable numeric value.
        const tabId = currentTabId;
        const key = `media:${tabId}`;

        function handleStorageChange(
            changes: Record<string, chrome.storage.StorageChange>,
            areaName: string
        ) {
            if (areaName !== "session") {
                return;
            }

            if (changes[key]) {
                void loadUnifiedMedia(tabId);
            }
        }

        chrome.storage.onChanged.addListener(
            handleStorageChange
        );

        return () => {
            chrome.storage.onChanged.removeListener(
                handleStorageChange
            );
        };
    }, [currentTabId]);



    // ==========================================
    // CHECK NETWORK PERMISSION
    // ==========================================

    useEffect(() => {
        let mounted = true;

        async function checkPermission() {
            if (!currentTabUrl) {
                setPermissionStatus("unsupported");
                return;
            }

            try {
                const pageUrl = new URL(currentTabUrl);

                if (
                    pageUrl.protocol !== "http:" &&
                    pageUrl.protocol !== "https:"
                ) {
                    setPermissionStatus("unsupported");
                    return;
                }

                const granted = await chrome.permissions.contains({
                    origins: [`${pageUrl.origin}/*`]
                });

                if (mounted) {
                    setPermissionStatus(
                        granted ? "granted" : "not-granted"
                    );
                }

            } catch (err) {
                console.error(
                    "[MediaFetch] Permission check failed:",
                    err
                );

                if (mounted) {
                    setPermissionStatus("not-granted");
                }
            }
        }

        void checkPermission();

        return () => {
            mounted = false;
        };
    }, [currentTabUrl]);


    // ==========================================
    // SCAN CURRENT TAB
    // ==========================================

    async function scanCurrentTab() {
        setLoading(true);
        setError(null);

        try {
            const [tab] = await chrome.tabs.query({
                active: true,
                lastFocusedWindow: true
            });

            if (tab?.id === undefined) {
                setError("NO_ACTIVE_TAB");
                return;
            }

            setCurrentTabId(tab.id);
            setCurrentTabUrl(tab.url ?? null);

            const rawResponse: unknown =
                await chrome.runtime.sendMessage({
                    type: "MEDIA.SCAN_ACTIVE_TAB"
                });

            const parsedResponse =
                ScanResponseSchema.safeParse(rawResponse);

            if (!parsedResponse.success) {
                setError("INVALID_SCAN_RESPONSE");
                return;
            }

            const response = parsedResponse.data;

            if (!response.success) {
                setError(
                    response.error ?? "SCAN_FAILED"
                );

                return;
            }

            // Read registry only AFTER background finishes scanning.
            await loadUnifiedMedia(tab.id);

        } catch (err) {
            console.error(
                "[MediaFetch] Scan failed:",
                err
            );

            setError("COMMUNICATION_ERROR");

        } finally {
            setLoading(false);
        }
    }


    // ==========================================
    // ENABLE NETWORK DETECTION
    // ==========================================

    async function enableNetworkDetection() {
        setNetworkLoading(true);
        setError(null);

        try {
            if (!currentTabUrl) {
                setError("NO_ACTIVE_TAB");
                return;
            }

            const pageUrl = new URL(currentTabUrl);

            if (
                pageUrl.protocol !== "http:" &&
                pageUrl.protocol !== "https:"
            ) {
                setError("UNSUPPORTED_PAGE");
                return;
            }

            // Include the active page origin.
            const origins = new Set<string>([
                `${pageUrl.origin}/*`
            ]);

            // Include origins of media already discovered by DOM Scanner.
            for (const item of unifiedMedia) {
                try {
                    const mediaUrl = new URL(item.url);

                    if (
                        mediaUrl.protocol === "http:" ||
                        mediaUrl.protocol === "https:"
                    ) {
                        origins.add(`${mediaUrl.origin}/*`);
                    }
                } catch {
                    // Ignore invalid URLs and Blob URLs.
                }
            }

            const requestedOrigins = Array.from(origins);

            console.info(
                "[MediaFetch] Requesting host permissions:",
                requestedOrigins
            );

            const granted = await chrome.permissions.request({
                origins: requestedOrigins
            });

            if (!granted) {
                setPermissionStatus("not-granted");
                setError("NETWORK_PERMISSION_DENIED");
                return;
            }

            setPermissionStatus("granted");

            console.info(
                "[MediaFetch] Host permissions granted:",
                requestedOrigins
            );

        } catch (err) {
            console.error(
                "[MediaFetch] Permission request failed:",
                err
            );

            setError("NETWORK_PERMISSION_ERROR");

        } finally {
            setNetworkLoading(false);
        }
    }


    async function analyzeHLSMedia(item: UnifiedMedia) {
        if (currentTabId === null) {
            setHlsError("NO_ACTIVE_TAB");
            return;
        }

        if (item.protocol !== "hls") {
            setHlsError("NOT_HLS_MEDIA");
            return;
        }

        setHlsLoadingId(item.id);
        setHlsError(null);
        setHlsResult(null);
        setHlsResultMediaId(null);

        try {
            const manifestUrl = new URL(item.url);

            if (
                manifestUrl.protocol !== "http:" &&
                manifestUrl.protocol !== "https:"
            ) {
                setHlsError("UNSUPPORTED_PROTOCOL");
                return;
            }

            if (manifestUrl.username || manifestUrl.password) {
                setHlsError("URL_CREDENTIALS_NOT_ALLOWED");
                return;
            }

            if (!/\.m3u8$/i.test(manifestUrl.pathname)) {
                setHlsError("INVALID_HLS_URL");
                return;
            }

            // Check whether the manifest origin is already permitted.
            const originPattern = `${manifestUrl.origin}/*`;

            const alreadyGranted = await chrome.permissions.contains({
                origins: [originPattern]
            });

            // Permission request must happen from this user-triggered action.
            if (!alreadyGranted) {
                const granted = await chrome.permissions.request({
                    origins: [originPattern]
                });

                if (!granted) {
                    setHlsError("HOST_PERMISSION_DENIED");
                    return;
                }
            }

            // Send analysis request to Background Service Worker.
            const rawResponse: unknown = await chrome.runtime.sendMessage({
                type: "HLS.ANALYZE",
                tabId: currentTabId,
                url: manifestUrl.href
            });

            const validation =
                HLSAnalyzeResponseSchema.safeParse(rawResponse);

            if (!validation.success) {
                setHlsError("INVALID_HLS_RESPONSE");
                return;
            }

            const response = validation.data;

            if (!response.success || !response.result) {
                setHlsError(response.error ?? "HLS_ANALYSIS_FAILED");
                return;
            }

            setHlsResult(response.result);
            setHlsResultMediaId(item.id);

        } catch (error) {
            console.error(
                "[MediaFetch] HLS analysis failed:",
                error
            );

            setHlsError("HLS_COMMUNICATION_ERROR");

        } finally {
            setHlsLoadingId(null);
        }
    }


    // ==========================================
    // UI HELPERS
    // ==========================================

    function getHost(url: string): string {
        if (url.startsWith("blob:")) {
            return "Blob media";
        }

        try {
            return new URL(url).hostname;
        } catch {
            return "Unknown source";
        }
    }

    function formatDuration(duration: number | null): string {
        if (duration === null) {
            return "Unknown duration";
        }

        const minutes = Math.floor(duration / 60);
        const seconds = Math.floor(duration % 60);

        return `${minutes}:${String(seconds).padStart(2, "0")}`;
    }

    function getPermissionLabel(): string {
        switch (permissionStatus) {
            case "checking":
                return "Checking permission...";

            case "granted":
                return "Page access granted";

            case "unsupported":
                return "Unsupported page";

            default:
                return "Permission required";
        }
    }


    // ==========================================
    // RENDER
    // ==========================================

    return (
        <main className="min-h-420px w-360px bg-[#090B10] p-5 text-white">

            {/* HEADER */}

            <header className="flex items-center justify-between">

                <div>
                    <h1 className="text-xl font-bold tracking-tight">
                        MediaFetch
                    </h1>

                    <p className="mt-1 text-xs text-slate-400">
                        Media Detection & Download Manager
                    </p>
                </div>

                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-lg text-violet-400">
                    ↓
                </div>

            </header>


            {/* CURRENT TAB */}

            <section className="mt-7 rounded-xl border border-slate-800 bg-[#121722] p-4">

                <div className="flex items-center justify-between">

                    <h2 className="text-sm font-semibold">
                        Current tab
                    </h2>

                    <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-400">
                        Active
                    </span>

                </div>


                {/* SCAN BUTTON */}

                <button
                    type="button"
                    onClick={scanCurrentTab}
                    disabled={loading}
                    className="mt-5 w-full rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    {loading ? "Scanning..." : "Scan Current Tab"}
                </button>


                {/* NETWORK PERMISSION */}

                <div className="mt-3 rounded-lg border border-slate-800 bg-[#0B1019] p-3">

                    <div className="flex items-center justify-between">

                        <span className="text-xs font-semibold">
                            Network Detection
                        </span>

                        <span
                            className={`text-[10px] ${permissionStatus === "granted"
                                ? "text-emerald-400"
                                : "text-amber-400"
                                }`}
                        >
                            {getPermissionLabel()}
                        </span>

                    </div>

                    <button
                        type="button"
                        onClick={enableNetworkDetection}
                        disabled={
                            networkLoading ||
                            permissionStatus === "unsupported" ||
                            permissionStatus === "checking"
                        }
                        className="mt-3 w-full rounded-lg border border-violet-500/40 bg-violet-500/10 px-4 py-2.5 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {networkLoading
                            ? "Requesting permission..."
                            : permissionStatus === "granted"
                                ? "Grant Media Domain Access"
                                : "Enable Network Detection"}
                    </button>

                    <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                        Access currently covers the active page origin.
                        External CDN domains may require separate permission.
                    </p>

                </div>


                {/* ERROR */}

                {error && (
                    <div className="mt-4 rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                        Operation failed: {error}
                    </div>
                )}

            </section>


            {/* MEDIA LIBRARY */}

            <section className="mt-4 rounded-xl border border-slate-800 bg-[#121722] p-4">

                <div className="flex items-center justify-between">

                    <h2 className="text-sm font-semibold">
                        Media Library
                    </h2>

                    <span className="text-xs text-violet-400">
                        {unifiedMedia.length} found
                    </span>

                </div>


                {unifiedMedia.length === 0 ? (

                    <div className="py-8 text-center">

                        <div className="text-2xl text-slate-600">
                            ◇
                        </div>

                        <p className="mt-2 text-sm font-medium">
                            No media detected
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                            Scan the current tab to find media.
                        </p>

                    </div>

                ) : (

                    <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">

                        {unifiedMedia.map(item => (

                            <div
                                key={item.id}
                                className="rounded-lg border border-slate-700 bg-[#0B1019] p-3"
                            >

                                <div className="flex items-center justify-between">

                                    <span className="text-sm font-semibold capitalize">
                                        {item.kind}
                                    </span>

                                    <span className="rounded bg-violet-500/10 px-2 py-1 text-[10px] text-violet-400 uppercase">
                                        {item.protocol}
                                    </span>

                                </div>


                                <p className="mt-2 truncate text-xs text-slate-400">
                                    {getHost(item.url)}
                                </p>


                                <div className="mt-3 flex flex-wrap gap-2">

                                    {item.sources.map(source => (

                                        <span
                                            key={source}
                                            className={`rounded px-2 py-1 text-[10px] uppercase ${source === "dom"
                                                ? "bg-blue-500/10 text-blue-400"
                                                : "bg-emerald-500/10 text-emerald-400"
                                                }`}
                                        >
                                            {source}
                                        </span>

                                    ))}

                                    {item.protocol === "hls" && (
                                        <button
                                            type="button"
                                            onClick={() => analyzeHLSMedia(item)}
                                            disabled={hlsLoadingId !== null}
                                            className="mt-3 w-full rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {hlsLoadingId === item.id
                                                ? "Analyzing HLS..."
                                                : "Analyze HLS Manifest"}
                                        </button>
                                    )}
                                </div>
                                <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500">

                                    <span>
                                        {item.width && item.height
                                            ? `${item.width} × ${item.height}`
                                            : "Resolution unknown"}
                                    </span>

                                    <span>
                                        {formatDuration(item.duration)}
                                    </span>

                                    {item.contentLength !== undefined && (
                                        <span>
                                            {(item.contentLength / 1024 / 1024).toFixed(2)} MB
                                        </span>
                                    )}

                                </div>


                                {item.isBlob && (
                                    <p className="mt-2 text-[10px] text-amber-400">
                                        Blob source — not directly downloadable.
                                    </p>
                                )}

                                {item.isLive && (
                                    <p className="mt-2 text-[10px] text-amber-400">
                                        Possible live media.
                                    </p>
                                )}

                            </div>

                        ))}

                    </div>

                )}
                {/* HLS ANALYSIS RESULT */}

                {hlsError && (
                    <section className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 p-4">
                        <h2 className="text-sm font-semibold text-red-400">
                            HLS Analysis Failed
                        </h2>

                        <p className="mt-2 text-xs text-red-300">
                            {hlsError}
                        </p>
                    </section>
                )}

                {hlsResult && (
                    <section className="mt-4 rounded-xl border border-violet-500/30 bg-[#121722] p-4">
                        <div className="flex items-center justify-between">
                            <h2 className="text-sm font-semibold">
                                HLS Analysis Result
                            </h2>

                            <span className="rounded bg-violet-500/10 px-2 py-1 text-[10px] uppercase text-violet-400">
                                {hlsResult.type}
                            </span>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-2">
                            <div className="rounded-lg bg-[#0B1019] p-3">
                                <p className="text-[10px] text-slate-500">
                                    Duration
                                </p>

                                <p className="mt-1 text-sm font-semibold">
                                    {formatDuration(hlsResult.totalDuration)}
                                </p>
                            </div>

                            <div className="rounded-lg bg-[#0B1019] p-3">
                                <p className="text-[10px] text-slate-500">
                                    Stream Type
                                </p>

                                <p className="mt-1 text-sm font-semibold">
                                    {hlsResult.isLive ? "Live" : "VOD"}
                                </p>
                            </div>

                            <div className="rounded-lg bg-[#0B1019] p-3">
                                <p className="text-[10px] text-slate-500">
                                    Variants
                                </p>

                                <p className="mt-1 text-sm font-semibold">
                                    {hlsResult.variants.length}
                                </p>
                            </div>

                            <div className="rounded-lg bg-[#0B1019] p-3">
                                <p className="text-[10px] text-slate-500">
                                    Segments
                                </p>

                                <p className="mt-1 text-sm font-semibold">
                                    {hlsResult.segments.length}
                                </p>
                            </div>
                        </div>

                        {hlsResult.variants.length > 0 && (
                            <div className="mt-4">
                                <h3 className="text-xs font-semibold text-slate-300">
                                    Available Qualities
                                </h3>

                                <div className="mt-2 space-y-2">
                                    {hlsResult.variants.map((variant, index) => (
                                        <div
                                            key={`${variant.uri}-${index}`}
                                            className="rounded-lg bg-[#0B1019] p-3"
                                        >
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-semibold">
                                                    {variant.resolution
                                                        ? `${variant.resolution.width} × ${variant.resolution.height}`
                                                        : `Variant ${index + 1}`}
                                                </span>

                                                <span className="text-[10px] text-slate-400">
                                                    {(variant.bandwidth / 1000).toFixed(0)} kbps
                                                </span>
                                            </div>

                                            {variant.codecs && (
                                                <p className="mt-1 text-[10px] text-slate-500">
                                                    {variant.codecs}
                                                </p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {hlsResult.renditions.length > 0 && (
                            <div className="mt-4">
                                <h3 className="text-xs font-semibold text-slate-300">
                                    Renditions
                                </h3>

                                <div className="mt-2 space-y-2">
                                    {hlsResult.renditions.map((rendition, index) => (
                                        <div
                                            key={`${rendition.groupId}-${rendition.name}-${index}`}
                                            className="rounded-lg bg-[#0B1019] p-3"
                                        >
                                            <p className="text-xs font-semibold">
                                                {rendition.name}
                                            </p>

                                            <p className="mt-1 text-[10px] text-slate-500">
                                                {rendition.type}
                                                {rendition.language
                                                    ? ` · ${rendition.language}`
                                                    : ""}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {hlsResult.encryption && (
                            <div className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                                <p className="text-xs font-semibold text-amber-400">
                                    Encryption Detected
                                </p>

                                <p className="mt-1 text-[10px] text-slate-400">
                                    Method: {hlsResult.encryption.method}
                                </p>

                                {hlsResult.encryption.keyFormat && (
                                    <p className="mt-1 text-[10px] text-slate-400">
                                        Key format: {hlsResult.encryption.keyFormat}
                                    </p>
                                )}
                            </div>
                        )}

                        <p className="mt-4 break-all text-[10px] text-slate-500">
                            Manifest: {hlsResult.manifestUrl}
                        </p>
                    </section>
                )}

            </section>


            {/* FOOTER */}

            <footer className="mt-5 border-t border-slate-800 pt-4">

                <div className="flex items-center justify-between text-xs text-slate-500">

                    <span>MediaFetch v0.1.0</span>

                    <span>Personal Edition</span>

                </div>

            </footer>

        </main>
    );
}


// ==========================================
// REACT ROOT
// ==========================================

const rootElement = document.getElementById("root");

if (!rootElement) {
    throw new Error("Popup root element not found.");
}

createRoot(rootElement).render(
    <React.StrictMode>
        <Popup />
    </React.StrictMode>
);
