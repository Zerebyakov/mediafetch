
import { z } from "zod";

export const ScanRequestSchema = z.object({
    type: z.literal("MEDIA.SCAN_ACTIVE_TAB")
});

export const MediaCandidateSchema = z.object({
    id: z.string(),
    elementType: z.enum(["video", "audio"]),
    url: z.string(),
    mimeType: z.string().optional(),

    duration: z.number().nullable(),
    width: z.number(),
    height: z.number(),

    isBlob: z.boolean(),
    isLive: z.boolean()
});

export const ScanResponseSchema = z.object({
    success: z.boolean(),
    candidates: z.array(MediaCandidateSchema),
    error: z.string().optional()
});

export type ScanRequest = z.infer<
    typeof ScanRequestSchema
>;

export type MediaCandidate = z.infer<
    typeof MediaCandidateSchema
>;

export type ScanResponse = z.infer<
    typeof ScanResponseSchema
>;


export const NetworkMediaSchema = z.object({
    id: z.string(),
    tabId: z.number(),

    url: z.string(),
    initiator: z.string().optional(),

    kind: z.enum(["video", "audio", "playlist"]),
    protocol: z.enum(["direct", "hls", "dash"]),

    mimeType: z.string().optional(),
    contentLength: z.number().optional(),

    statusCode: z.number(),
    detectedAt: z.number(),

    source: z.literal("network")
});

export type NetworkMedia = z.infer<
    typeof NetworkMediaSchema
>;


export const UnifiedMediaSchema = z.object({
    id: z.string(),
    tabId: z.number(),

    url: z.string(),

    kind: z.enum([
        "video",
        "audio",
        "playlist"
    ]),

    protocol: z.enum([
        "direct",
        "hls",
        "dash"
    ]),

    mimeType: z.string().optional(),

    contentLength: z.number().optional(),

    width: z.number(),
    height: z.number(),

    duration: z.number().nullable(),

    isBlob: z.boolean(),
    isLive: z.boolean(),

    sources: z.array(
        z.enum(["dom", "network"])
    ),

    firstSeenAt: z.number(),
    lastSeenAt: z.number()
});

export type UnifiedMedia = z.infer<
    typeof UnifiedMediaSchema
>;


export const HLSAnalyzeRequestSchema = z.object({
    type: z.literal("HLS.ANALYZE"),
    tabId: z.number().int().nonnegative(),
    url: z.string().url()
});

export type HLSAnalyzeRequest = z.infer<
    typeof HLSAnalyzeRequestSchema
>;

export const HLSVariantSchema = z.object({
    uri: z.string(),
    bandwidth: z.number(),
    averageBandwidth: z.number().optional(),
    resolution: z.object({
        width: z.number(),
        height: z.number()
    }).optional(),
    codecs: z.string().optional(),
    frameRate: z.number().optional(),
    audioGroup: z.string().optional(),
    subtitlesGroup: z.string().optional()
});

export const HLSSegmentSchema = z.object({
    uri: z.string(),
    duration: z.number(),
    title: z.string().optional(),
    byteRange: z.string().optional(),
    discontinuity: z.boolean(),
    programDateTime: z.string().optional()
});

export const HLSRenditionSchema = z.object({
    type: z.string(),
    groupId: z.string(),
    name: z.string(),
    uri: z.string().optional(),
    language: z.string().optional(),
    isDefault: z.boolean(),
    autoselect: z.boolean()
});

export const HLSKeyInfoSchema = z.object({
    method: z.string(),
    uri: z.string().optional(),
    iv: z.string().optional(),
    keyFormat: z.string().optional()
});

export const HLSResultSchema = z.object({
    type: z.enum(["master", "media"]),
    manifestUrl: z.string(),
    variants: z.array(HLSVariantSchema),
    renditions: z.array(HLSRenditionSchema),
    segments: z.array(HLSSegmentSchema),
    targetDuration: z.number().optional(),
    mediaSequence: z.number(),
    playlistType: z.enum(["VOD", "EVENT"]).optional(),
    isLive: z.boolean(),
    hasEndList: z.boolean(),
    encryption: HLSKeyInfoSchema.optional(),
    initializationSegment: z.string().optional(),
    totalDuration: z.number()
});

export type HLSResultContract = z.infer<
    typeof HLSResultSchema
>;

export const HLSAnalyzeResponseSchema = z.object({
    success: z.boolean(),
    result: HLSResultSchema.optional(),
    error: z.string().optional()
});

export type HLSAnalyzeResponse = z.infer<
    typeof HLSAnalyzeResponseSchema
>;

