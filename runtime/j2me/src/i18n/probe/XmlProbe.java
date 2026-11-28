import java.io.ByteArrayInputStream;
import javax.xml.parsers.SAXParser;
import javax.xml.parsers.SAXParserFactory;
import org.xml.sax.Attributes;
import org.xml.sax.SAXParseException;
import org.xml.sax.helpers.DefaultHandler;

// SAX checks for I18nProbe: each document's events are recorded as one line and compared.
class XmlProbe extends DefaultHandler {
  private final StringBuffer out = new StringBuffer();

  public void startPrefixMapping(String prefix, String uri) {
    out.append("prefix ").append(prefix).append('=').append(uri).append(';');
  }

  public void startElement(String uri, String localName, String qName, Attributes a) {
    out.append('<').append('{').append(uri).append('}').append(localName);
    for (int i = 0; i < a.getLength(); i++) {
      out.append(' ').append(a.getQName(i)).append('=').append(a.getValue(i));
    }
    out.append('>');
  }

  public void endElement(String uri, String localName, String qName) {
    out.append("</").append(qName).append('>');
  }

  public void characters(char[] ch, int start, int length) {
    out.append(ch, start, length);
  }

  static String parse(byte[] doc, boolean namespaces) {
    XmlProbe h = new XmlProbe();
    try {
      SAXParserFactory f = SAXParserFactory.newInstance();
      f.setNamespaceAware(namespaces);
      SAXParser p = f.newSAXParser();
      p.parse(new ByteArrayInputStream(doc), h);
    } catch (SAXParseException e) {
      h.out.append("error@").append(e.getLineNumber()).append(':').append(e.getColumnNumber());
    } catch (Throwable t) {
      h.out.append(t.toString());
    }
    return h.out.toString();
  }

  static void check(I18nProbe p, String name, byte[] doc, boolean namespaces, String expected) {
    String got = parse(doc, namespaces);
    p.report(name, expected.equals(got), got);
  }

  static void run(I18nProbe p) {
    try {
      check(p, "xml-utf8",
          ("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE g [<!ENTITY e 'x'>]><!-- c -->"
              + "<g a='1 &amp; 2'><?pi x?><t>&lt;&#20320;&#x597D;&gt;</t><c><![CDATA[<b>&]]></c></g>").getBytes("UTF-8"),
          false, "<{}g a=1 & 2><{}t><你好></t><{}c><b>&</c></g>");
      byte[] gbkHead = "<?xml version=\"1.0\" encoding=\"GBK\"?><t n=\"".getBytes("UTF-8");
      byte[] gbkBody = I18nProbe.hex("c4e3bac3223ecac0bde73c2f743e"); // 你好">世界</t>
      byte[] gbk = new byte[gbkHead.length + gbkBody.length];
      System.arraycopy(gbkHead, 0, gbk, 0, gbkHead.length);
      System.arraycopy(gbkBody, 0, gbk, gbkHead.length, gbkBody.length);
      check(p, "xml-gbk", gbk, false, "<{}t n=你好>世界</t>");
      check(p, "xml-ns", "<a:r xmlns:a=\"urn:a\"><c/></a:r>".getBytes("UTF-8"), true,
          "prefix a=urn:a;<{urn:a}r><{}c></c></a:r>");
      check(p, "xml-error", "<a>\n<b></a>".getBytes("UTF-8"), false, "<{}a>\n<{}b>error@2:7");
    } catch (Throwable t) {
      p.report("xml", false, t.toString());
    }
  }
}
