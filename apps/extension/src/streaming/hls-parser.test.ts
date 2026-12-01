
import { describe, expect, it } from "vitest";
import { parseHLS } from "./hls-parser";

const BASE_URL = "https://example.com/streams/master.m3u8";

describe("parseHLS", () => {
    it("parses a Master Playlist with multiple variants", () => {
        const manifest = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.42001e,mp4a.40.2"
low/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2400000,AVERAGE-BANDWIDTH=2000000,RESOLUTION=1280x720
high/index.m3u8`;

        const result = parseHLS(manifest, BASE_URL);

        expect(result.type).toBe("master");
        expect(result.variants).toHaveLength(2);

        expect(result.variants[0]).toMatchObject({
            uri: "https://example.com/streams/low/index.m3u8",
            bandwidth: 800000,
            resolution: {
                width: 640,
                height: 360
            }
        });

        expect(result.variants[1]).toMatchObject({
            bandwidth: 2400000,
            averageBandwidth: 2000000,
            resolution: {
                width: 1280,
                height: 720
            }
        });
    });

    it("parses a VOD Media Playlist and calculates total duration", () => {
        const manifest = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:10
#EXT-X-MEDIA-SEQUENCE:5
#EXT-X-PLAYLIST-TYPE:VOD
#EXTINF:8.5,First segment
segment-001.ts
#EXTINF:9.5,Second segment
segment-002.ts
#EXT-X-ENDLIST`;

        const result = parseHLS(
            manifest,
            "https://example.com/video/index.m3u8"
        );

        expect(result.type).toBe("media");
        expect(result.isLive).toBe(false);
        expect(result.hasEndList).toBe(true);
        expect(result.playlistType).toBe("VOD");
        expect(result.mediaSequence).toBe(5);
        expect(result.targetDuration).toBe(10);
        expect(result.segments).toHaveLength(2);
        expect(result.totalDuration).toBe(18);

        expect(result.segments[0]).toMatchObject({
            uri: "https://example.com/video/segment-001.ts",
            duration: 8.5,
            title: "First segment"
        });
    });

    it("identifies a Live Media Playlist without ENDLIST", () => {
        const manifest = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-MEDIA-SEQUENCE:100
#EXTINF:6.0,
segment-100.ts
#EXTINF:5.5,
segment-101.ts`;

        const result = parseHLS(
            manifest,
            "https://example.com/live/index.m3u8"
        );

        expect(result.type).toBe("media");
        expect(result.isLive).toBe(true);
        expect(result.hasEndList).toBe(false);
        expect(result.mediaSequence).toBe(100);
        expect(result.segments).toHaveLength(2);
        expect(result.totalDuration).toBe(11.5);
    });

    it("parses audio and subtitle renditions", () => {
        const manifest = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="audio/en.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="en",URI="subs/en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720,AUDIO="audio",SUBTITLES="subs"
video/720p.m3u8`;

        const result = parseHLS(manifest, BASE_URL);

        expect(result.renditions).toHaveLength(2);

        expect(result.renditions[0]).toMatchObject({
            type: "AUDIO",
            groupId: "audio",
            name: "English",
            language: "en",
            isDefault: true,
            autoselect: true,
            uri: "https://example.com/streams/audio/en.m3u8"
        });
        expect(result.renditions[1]!.type).toBe("SUBTITLES");
        expect(result.variants[0]!.audioGroup).toBe("audio");
        expect(result.variants[0]!.subtitlesGroup).toBe("subs");
    });

    it("parses encryption and initialization segment metadata", () => {
        const manifest = `#EXTM3U
#EXT-X-KEY:METHOD=AES-128,URI="keys/key.bin",IV=0x123456
#EXT-X-MAP:URI="init.mp4"
#EXTINF:5.0,
segment-001.m4s
#EXT-X-ENDLIST`;

        const result = parseHLS(
            manifest,
            "https://example.com/encrypted/index.m3u8"
        );

        expect(result.encryption).toMatchObject({
            method: "AES-128",
            uri: "https://example.com/encrypted/keys/key.bin",
            iv: "0x123456"
        });

        expect(result.initializationSegment).toBe(
            "https://example.com/encrypted/init.mp4"
        );
    });

    it("rejects an invalid HLS manifest", () => {
        expect(() => {
            parseHLS(
                "This is not an HLS manifest",
                BASE_URL
            );
        }).toThrow("INVALID_HLS_MANIFEST");
    });
});
