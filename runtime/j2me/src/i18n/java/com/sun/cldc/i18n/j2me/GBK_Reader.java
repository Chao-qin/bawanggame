package com.sun.cldc.i18n.j2me;

import com.sun.cldc.i18n.StreamReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.Reader;
import java.io.UnsupportedEncodingException;

/**
 * GBK reader. GB2312 and GB18030 share it: GBK is a superset of GB2312, and the decoder
 * (compat-i18n.js, the browser's gb18030 TextDecoder) also reads GB18030 four-byte sequences.
 * Malformed bytes become U+FFFD.
 */
public class GBK_Reader extends StreamReader {
    private final byte[] bytes = new byte[1024];
    private final char[] chars = new char[bytes.length];
    /** Bytes of an incomplete sequence kept at the start of bytes (at most 3). */
    private int carry;
    private int charPos;
    private int charEnd;
    private boolean eof;

    /**
     * Decodes bytes[0..len) into chars. Unless eof, an incomplete sequence at the end is
     * moved to the start of bytes. Returns (chars decoded << 2) | bytes kept.
     */
    private static native int decode(byte[] bytes, int len, boolean eof, char[] chars);

    /** Number of chars bytes[off..off+len) decodes to. */
    private static native int count(byte[] bytes, int off, int len);

    public Reader open(InputStream in, String enc) throws UnsupportedEncodingException {
        carry = 0;
        charPos = 0;
        charEnd = 0;
        eof = false;
        return super.open(in, enc);
    }

    public int read(char[] cbuf, int off, int len) throws IOException {
        int n = 0;
        while (n < len) {
            if (charPos == charEnd) {
                // Fill the whole request when input is at hand (Helper.byteToCharArray reads once),
                // but once something was read, block only to finish a started sequence.
                if (eof || (n > 0 && carry == 0 && in.available() <= 0)) {
                    break;
                }
                int r = in.read(bytes, carry, bytes.length - carry);
                if (r < 0) {
                    eof = true;
                    r = 0;
                }
                int packed = decode(bytes, carry + r, eof, chars);
                charPos = 0;
                charEnd = packed >> 2;
                carry = packed & 3;
                continue;
            }
            int k = Math.min(len - n, charEnd - charPos);
            System.arraycopy(chars, charPos, cbuf, off + n, k);
            charPos += k;
            n += k;
        }
        return n == 0 && len > 0 ? -1 : n;
    }

    public boolean ready() {
        return charPos < charEnd || super.ready();
    }

    public boolean markSupported() {
        return false;
    }

    public void mark(int readAheadLimit) throws IOException {
        throw new IOException("mark not supported");
    }

    public void reset() throws IOException {
        throw new IOException("reset not supported");
    }

    public int sizeOf(byte[] array, int offset, int length) {
        return count(array, offset, length);
    }
}
