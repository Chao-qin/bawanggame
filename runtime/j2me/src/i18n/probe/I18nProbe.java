import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Reader;
import javax.microedition.lcdui.Display;
import javax.microedition.lcdui.Form;
import javax.microedition.midlet.MIDlet;

// Test MIDlet for the GBK/GB2312/GB18030 converters and the SAX parser.
// Every check prints one "PROBE <name> ok|FAIL ..." line to the console and to the form.
public class I18nProbe extends MIDlet {
  private Form form;
  private int failures;

  static final String TEXT = "你好，世界ABC";
  static final byte[] TEXT_GBK = hex("c4e3bac3a3accac0bde7414243");

  protected void startApp() {
    form = new Form("I18nProbe");
    Display.getDisplay(this).setCurrent(form);
    new Thread() {
      public void run() {
        runAll();
      }
    }.start();
  }

  protected void pauseApp() {}

  protected void destroyApp(boolean unconditional) {}

  void report(String name, boolean ok, String detail) {
    if (!ok) failures++;
    String line = "PROBE " + name + " " + (ok ? "ok" : "FAIL") + (detail == null ? "" : " " + detail);
    System.out.println(line);
    form.append(line + "\n");
  }

  void runAll() {
    report("encoding", true, System.getProperty("microedition.encoding"));
    String[] names = {"GBK", "GB2312", "gb2312", "GB18030", "gbk"};
    for (int i = 0; i < names.length; i++) {
      checkEncoding(names[i]);
    }
    checkGb18030();
    checkUnmappable();
    checkMalformed();
    checkStreams("GBK");
    checkStreams("GB18030");
    checkUtf();
    XmlProbe.run(this);
    report("done", failures == 0, "failures=" + failures);
  }

  void checkEncoding(String enc) {
    try {
      String s = new String(TEXT_GBK, enc);
      report("new-String-" + enc, TEXT.equals(s), hexOf(s));
    } catch (Throwable t) {
      report("new-String-" + enc, false, t.toString());
    }
    try {
      byte[] b = TEXT.getBytes(enc);
      report("getBytes-" + enc, equal(b, TEXT_GBK), hex(b));
    } catch (Throwable t) {
      report("getBytes-" + enc, false, t.toString());
    }
    try {
      Reader r = new InputStreamReader(new ByteArrayInputStream(TEXT_GBK), enc);
      StringBuffer sb = new StringBuffer();
      int c;
      while ((c = r.read()) != -1) sb.append((char) c);
      r.close();
      report("reader-" + enc, TEXT.equals(sb.toString()), hexOf(sb.toString()));
    } catch (Throwable t) {
      report("reader-" + enc, false, t.toString());
    }
    try {
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      OutputStreamWriter w = new OutputStreamWriter(bos, enc);
      w.write(TEXT.substring(0, 3));
      w.write(TEXT.substring(3));
      w.close();
      report("writer-" + enc, equal(bos.toByteArray(), TEXT_GBK), hex(bos.toByteArray()));
    } catch (Throwable t) {
      report("writer-" + enc, false, t.toString());
    }
  }

  void checkGb18030() {
    // "ก" (U+0E01) and U+1F600 need four-byte sequences.
    String s = "ก😀é";
    byte[] b = hex("8132ce399439fc36a8a6");
    try {
      report("gb18030-encode", equal(s.getBytes("GB18030"), b), hex(s.getBytes("GB18030")));
      report("gb18030-decode", s.equals(new String(b, "GB18030")), hexOf(new String(b, "GB18030")));
    } catch (Throwable t) {
      report("gb18030", false, t.toString());
    }
  }

  void checkUnmappable() {
    try {
      // GBK has no U+0E01 and no U+1F600: each becomes one "?" like the other phoneME writers.
      byte[] b = "aก😀b".getBytes("GBK");
      report("gbk-unmappable", "a??b".equals(new String(b, "GBK")), hex(b));
    } catch (Throwable t) {
      report("gbk-unmappable", false, t.toString());
    }
  }

  void checkMalformed() {
    try {
      // A lead byte at the end and a lead byte followed by a space.
      String s = new String(hex("41c4"), "GBK");
      String t = new String(hex("c42041"), "GBK");
      report("gbk-malformed", "A�".equals(s) && "� A".equals(t), hexOf(s) + "/" + hexOf(t));
    } catch (Throwable t) {
      report("gbk-malformed", false, t.toString());
    }
  }

  // 4000 characters, so sequences straddle the converters' 1024-byte and 512-char buffers; the writer gets one
  // char per call, which splits the surrogate pairs.
  void checkStreams(String enc) {
    try {
      StringBuffer sb = new StringBuffer();
      for (int i = 0; i < 1000; i++) sb.append(TEXT.charAt(i % 5)).append((char) ('a' + i % 26)).append(i % 7 == 0 && enc.equals("GB18030") ? "😀" : "é世");
      String s = sb.toString();
      byte[] bytes = s.getBytes(enc);
      Reader r = new InputStreamReader(new ByteArrayInputStream(bytes), enc);
      char[] part = new char[700];
      StringBuffer read = new StringBuffer();
      int n;
      while ((n = r.read(part, 0, part.length)) > 0) read.append(part, 0, n);
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      OutputStreamWriter w = new OutputStreamWriter(bos, enc);
      for (int i = 0; i < s.length(); i++) w.write(s.charAt(i));
      w.close();
      boolean ok = s.equals(read.toString()) && s.equals(new String(bytes, enc)) && equal(bos.toByteArray(), bytes);
      report("streams-" + enc, ok, s.length() + " chars " + bytes.length + " bytes");
    } catch (Throwable t) {
      report("streams-" + enc, false, t.toString());
    }
  }

  void checkUtf() {
    try {
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      new DataOutputStream(bos).writeUTF(TEXT);
      String s = new DataInputStream(new ByteArrayInputStream(bos.toByteArray())).readUTF();
      report("readUTF", TEXT.equals(s), hexOf(s));
    } catch (Throwable t) {
      report("readUTF", false, t.toString());
    }
    try {
      report("utf-8", TEXT.equals(new String(TEXT.getBytes("UTF-8"), "UTF-8")), null);
    } catch (Throwable t) {
      report("utf-8", false, t.toString());
    }
    try {
      // Default encoding round trip.
      report("default", TEXT.equals(new String(TEXT.getBytes())), hex(TEXT.getBytes()));
    } catch (Throwable t) {
      report("default", false, t.toString());
    }
  }

  static boolean equal(byte[] a, byte[] b) {
    if (a.length != b.length) return false;
    for (int i = 0; i < a.length; i++) if (a[i] != b[i]) return false;
    return true;
  }

  static byte[] hex(String h) {
    byte[] b = new byte[h.length() / 2];
    for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(h.substring(2 * i, 2 * i + 2), 16);
    return b;
  }

  static String hex(byte[] b) {
    StringBuffer sb = new StringBuffer();
    for (int i = 0; i < b.length; i++) {
      sb.append(Integer.toHexString((b[i] & 0xff) | 0x100).substring(1));
    }
    return sb.toString();
  }

  static String hexOf(String s) {
    StringBuffer sb = new StringBuffer();
    for (int i = 0; i < s.length(); i++) {
      if (i > 0) sb.append(',');
      sb.append(Integer.toHexString(s.charAt(i)));
    }
    return sb.toString();
  }
}
