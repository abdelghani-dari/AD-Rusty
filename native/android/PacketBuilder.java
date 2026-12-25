package com.adrusty.companion;

import org.json.JSONObject;

import java.io.Serializable;
import java.nio.charset.StandardCharsets;

public final class PacketBuilder {
    public static final int HEADER_SIZE = 20;
    public static final byte FLAG_SYSTEM_PLAYBACK = 0;
    public static final byte FLAG_MICROPHONE = 1;
    private static final byte[] MAGIC = new byte[]{ 0x52, 0x46, 0x41, 0x31 }; // "RFA1"

    private PacketBuilder() {}

    public static final class PairingConfig implements Serializable {
        private static final long serialVersionUID = 1L;

        public final String ip;
        public final int port;
        public final String token;
        public final int sampleRate;
        public final int channels;

        public PairingConfig(String ip, int port, String token, int sampleRate, int channels) {
            this.ip = ip;
            this.port = port;
            this.token = token;
            this.sampleRate = sampleRate;
            this.channels = channels;
        }

        public static PairingConfig fromQrJson(String raw) {
            if (raw == null || raw.trim().isEmpty()) {
                return null;
            }
            try {
                JSONObject obj = new JSONObject(raw);
                String ip = obj.getString("ip").trim();
                int port = obj.getInt("port");
                String token = obj.getString("token");
                int sr = obj.optInt("sr", 48000);
                int ch = Math.max(1, Math.min(2, obj.optInt("ch", 2)));
                if (ip.isEmpty() || port < 1 || port > 65535 || token.isEmpty() || sr != 48000) {
                    return null;
                }
                return new PairingConfig(ip, port, token, sr, ch);
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    public static int fnv1a32(String token) {
        int hash = 0x811c9dc5;
        byte[] bytes = token.getBytes(StandardCharsets.UTF_8);
        for (byte b : bytes) {
            hash ^= (b & 0xFF);
            hash *= 0x01000193;
        }
        return hash;
    }

    public static void writeHeader(
            byte[] packetBuf,
            int tokenHash,
            int seq,
            int timestampUs,
            int channels,
            byte flags,
            int payloadBytes
    ) {
        packetBuf[0] = MAGIC[0];
        packetBuf[1] = MAGIC[1];
        packetBuf[2] = MAGIC[2];
        packetBuf[3] = MAGIC[3];
        writeIntBE(packetBuf, 4, tokenHash);
        writeIntBE(packetBuf, 8, seq);
        writeIntBE(packetBuf, 12, timestampUs);
        packetBuf[16] = (byte) channels;
        packetBuf[17] = flags;
        packetBuf[18] = (byte) ((payloadBytes >>> 8) & 0xFF);
        packetBuf[19] = (byte) (payloadBytes & 0xFF);
    }

    private static void writeIntBE(byte[] buf, int offset, int value) {
        buf[offset] = (byte) ((value >>> 24) & 0xFF);
        buf[offset + 1] = (byte) ((value >>> 16) & 0xFF);
        buf[offset + 2] = (byte) ((value >>> 8) & 0xFF);
        buf[offset + 3] = (byte) (value & 0xFF);
    }
}
