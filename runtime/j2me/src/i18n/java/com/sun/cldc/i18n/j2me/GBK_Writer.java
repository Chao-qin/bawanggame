package com.sun.cldc.i18n.j2me;

import com.sun.cldc.i18n.StreamWriter;
import java.io.IOException;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.io.Writer;

/**
 * GBK writer (also GB2312). A character GBK cannot represent is written as '?', like the
 * other phoneME writers; GB18030_Writer also writes four-byte sequences.
 */
public class GBK_Writer extends StreamWriter {
    private final boolean fourByte;
    private final char[] chars = new char[512];
    private final byte[] bytes = new byte[chars.length * 4];
    /** A high surrogate held back until its low surrogate arrives. */
    private char pendingHigh;

    /**
     * Encodes chars[off..off+len) into bytes (null only counts). Returns the byte count.
     */
    private static native int encode(char[] chars, int off, int len, boolean fourByte, byte[] bytes);

    public GBK_Writer() {
        this(false);
    }

    GBK_Writer(boolean fourByte) {
        this.fourByte = fourByte;
    }

    public Writer open(OutputStream out, String enc) throws UnsupportedEncodingException {
        pendingHigh = 0;
        return super.open(out, enc);
    }

    public void write(char[] cbuf, int off, int len) throws IOException {
        while (len > 0) {
            int n = 0;
            if (pendingHigh != 0) {
                chars[n++] = pendingHigh;
                pendingHigh = 0;
            }
            int k = Math.min(len, chars.length - n);
            System.arraycopy(cbuf, off, chars, n, k);
            n += k;
            off += k;
            len -= k;
            char last = chars[n - 1];
            if (last >= 0xd800 && last <= 0xdbff) {
                pendingHigh = last;
                n--;
            }
            out.write(bytes, 0, encode(chars, 0, n, fourByte, bytes));
        }
    }

    public void close() throws IOException {
        if (pendingHigh != 0) {
            pendingHigh = 0;
            out.write('?');
        }
        super.close();
    }

    public int sizeOf(char[] array, int offset, int length) {
        return encode(array, offset, length, fourByte, null);
    }
}
