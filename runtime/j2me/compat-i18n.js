// Natives of the GBK / GB2312 / GB18030 converters in com.sun.cldc.i18n.j2me (src/i18n/java).
// Decoding is the browser's gb18030 TextDecoder (the WHATWG "gbk" label decodes the same way). The encoder
// tables are built from that decoder on first use, so no code table ships with the page.
var CompatI18n = (function () {
  var decoder = null;
  var twoByte = null;   // UTF-16 unit -> lead << 8 | trail
  var fourByte = null;  // BMP unit -> GB18030 four-byte pointer + 1

  function decode(bytes) {
    return (decoder || (decoder = new TextDecoder("gb18030"))).decode(bytes);
  }

  // Every two-byte sequence in pointer order decodes to exactly one BMP unit; the first sequence wins.
  function twoByteTable() {
    if (twoByte) return twoByte;
    var seq = new Uint8Array(126 * 190 * 2), n = 0;
    for (var lead = 0x81; lead <= 0xfe; lead++) {
      for (var trail = 0x40; trail <= 0xfe; trail++) {
        if (trail === 0x7f) continue;
        seq[n++] = lead;
        seq[n++] = trail;
      }
    }
    var text = decode(seq);
    twoByte = new Uint16Array(0x10000);
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c !== 0xfffd && !twoByte[c]) twoByte[c] = seq[2 * i] << 8 | seq[2 * i + 1];
    }
    return twoByte;
  }

  // Four-byte pointers 0..39419 cover the rest of the BMP.
  function fourByteTable() {
    if (fourByte) return fourByte;
    var seq = new Uint8Array(39420 * 4);
    for (var p = 0; p < 39420; p++) put4(seq, 4 * p, p);
    var text = decode(seq);
    fourByte = new Uint16Array(0x10000);
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (!fourByte[c]) fourByte[c] = i + 1;
    }
    return fourByte;
  }

  function put4(dst, at, pointer) {
    dst[at] = 0x81 + (pointer / 12600 | 0);
    dst[at + 1] = 0x30 + (pointer / 1260 | 0) % 10;
    dst[at + 2] = 0x81 + (pointer / 10 | 0) % 126;
    dst[at + 3] = 0x30 + pointer % 10;
  }

  // End of the last complete sequence in bytes[0..len): one byte below 0x81 or 0xFF, lead + 0x30..0x39 + two
  // bytes, or lead + one byte.
  function completeEnd(bytes, len) {
    var i = 0;
    while (i < len) {
      var b = bytes[i];
      if (b < 0x81 || b === 0xff) {
        i++;
      } else if (i + 1 >= len) {
        break;
      } else if (bytes[i + 1] >= 0x30 && bytes[i + 1] <= 0x39) {
        if (i + 3 >= len) break;
        i += 4;
      } else {
        i += 2;
      }
    }
    return i;
  }

  // Decodes bytes[0..len) into chars; see GBK_Reader.decode.
  function decodeChunk(bytes, len, eof, chars) {
    var end = eof ? len : completeEnd(bytes, len);
    var text = decode(bytes.slice(0, end));
    for (var i = 0; i < text.length; i++) chars[i] = text.charCodeAt(i);
    bytes.copyWithin(0, end, len);
    return text.length << 2 | len - end;
  }

  // Encodes chars[off..off+len); dst null only counts. Unmappable code points and lone surrogates become '?'.
  function encode(chars, off, len, four, dst) {
    var two = twoByteTable(), fourTab = four ? fourByteTable() : null, n = 0, end = off + len;
    for (var i = off; i < end; i++) {
      var c = chars[i], v;
      if (c < 0x80) {
        if (dst) dst[n] = c;
        n++;
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < end && chars[i + 1] >= 0xdc00 && chars[i + 1] <= 0xdfff) {
        if (four) {
          if (dst) put4(dst, n, 189000 + (c - 0xd800 << 10) + (chars[i + 1] - 0xdc00));
          n += 4;
        } else {
          if (dst) dst[n] = 0x3f;
          n++;
        }
        i++;
      } else if (c === 0x20ac && !four) {
        // GBK writes the euro sign as the single byte 0x80 (WHATWG gbk encoder, Java's GBK).
        if (dst) dst[n] = 0x80;
        n++;
      } else if ((v = two[c])) {
        if (dst) {
          dst[n] = v >> 8;
          dst[n + 1] = v & 0xff;
        }
        n += 2;
      } else if (fourTab && (c < 0xd800 || c > 0xdfff) && (v = fourTab[c])) {
        if (dst) put4(dst, n, v - 1);
        n += 4;
      } else {
        if (dst) dst[n] = 0x3f;
        n++;
      }
    }
    return n;
  }

  return { decode: decode, decodeChunk: decodeChunk, encode: encode };
})();

if (typeof Native !== "undefined") {
  (function () {
    function bytesOf(addr) {
      var a = J2ME.getArrayFromAddr(addr);
      return new Uint8Array(a.buffer, a.byteOffset, a.length);
    }
    var P = "com/sun/cldc/i18n/j2me/";
    Native[P + "GBK_Reader.decode.([BIZ[C)I"] = function (addr, bytesAddr, len, eof, charsAddr) {
      return CompatI18n.decodeChunk(bytesOf(bytesAddr), len, !!eof, J2ME.getArrayFromAddr(charsAddr));
    };
    Native[P + "GBK_Reader.count.([BII)I"] = function (addr, bytesAddr, off, len) {
      return CompatI18n.decode(bytesOf(bytesAddr).slice(off, off + len)).length;
    };
    Native[P + "GBK_Writer.encode.([CIIZ[B)I"] = function (addr, charsAddr, off, len, four, bytesAddr) {
      var dst = bytesAddr ? bytesOf(bytesAddr) : null;
      return CompatI18n.encode(J2ME.getArrayFromAddr(charsAddr), off, len, !!four, dst);
    };
  })();
}
