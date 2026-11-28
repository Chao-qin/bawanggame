package com.sun.j2me.jaxp;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.io.UnsupportedEncodingException;
import java.util.Vector;
import org.xml.sax.InputSource;
import org.xml.sax.Locator;
import org.xml.sax.SAXException;
import org.xml.sax.SAXParseException;
import org.xml.sax.helpers.DefaultHandler;

/**
 * Small non-validating XML parser behind SAXParserImpl.
 *
 * Bytes are decoded with the encoding of the InputSource, else of the byte order mark or the XML
 * declaration, else UTF-8; any encoding the platform has a reader for works (UTF-8, UTF-16, GBK,
 * GB2312, ...), and an unsupported one falls back to UTF-8. The DOCTYPE (with its internal subset),
 * comments and processing instructions are skipped. The five predefined entities and character
 * references are expanded; other entity references are reported through skippedEntity in content and
 * kept as written in attribute values, and an '&' that does not start a reference stays text.
 * Without namespace processing localName is the qName (the specification allows the empty string;
 * some games read localName).
 */
final class XmlParser implements Locator {
    private static final String XML_NS = "http://www.w3.org/XML/1998/namespace";

    static final class Element {
        String qName;
        String uri;
        String localName;
        int prefixes;
    }

    private final DefaultHandler handler;
    private final boolean namespaces;
    private final boolean namespacePrefixes;
    private final AttributesImpl attributes = new AttributesImpl();
    private final StringBuffer text = new StringBuffer();
    private final StringBuffer scratch = new StringBuffer();
    private final StringBuffer entity = new StringBuffer();
    private char[] textChars = new char[256];
    /** Open elements, innermost last. */
    private final Vector open = new Vector();
    /** In-scope namespace declarations: prefix, uri, prefix, uri, ... innermost last. */
    private final Vector bindings = new Vector();

    private Reader in;
    private final char[] buf = new char[1024];
    private int pos;
    private int len;
    private int back = -1;
    private int line = 1;
    private int column;
    private String publicId;
    private String systemId;
    private boolean rootSeen;

    XmlParser(DefaultHandler handler, boolean namespaces, boolean namespacePrefixes) {
        this.handler = handler;
        this.namespaces = namespaces;
        this.namespacePrefixes = namespacePrefixes;
    }

    void parse(InputSource source) throws SAXException, IOException {
        publicId = source.getPublicId();
        systemId = source.getSystemId();
        in = source.getCharacterStream();
        if (in == null) {
            InputStream bytes = source.getByteStream();
            if (bytes == null) {
                throw new SAXException("InputSource has no character or byte stream");
            }
            in = openReader(bytes, source.getEncoding());
        }
        handler.setDocumentLocator(this);
        handler.startDocument();
        int c = next();
        if (c == 0xfeff) {
            c = next();
        }
        for (; c >= 0; c = next()) {
            if (c == '<') {
                markup();
            } else if (c == '&' && !open.isEmpty()) {
                reference(text, false);
            } else {
                text.append((char) c);
            }
        }
        flushText();
        if (!open.isEmpty()) {
            fatal("element <" + ((Element) open.lastElement()).qName + "> is not closed");
        }
        if (!rootSeen) {
            fatal("no root element");
        }
        handler.endDocument();
    }

    // Locator

    public String getPublicId() {
        return publicId;
    }

    public String getSystemId() {
        return systemId;
    }

    public int getLineNumber() {
        return line;
    }

    public int getColumnNumber() {
        return column;
    }

    // Input

    private int read() throws IOException {
        if (pos == len) {
            len = in.read(buf, 0, buf.length);
            pos = 0;
            if (len <= 0) {
                len = 0;
                return -1;
            }
        }
        return buf[pos++];
    }

    /** Next character with line ends normalized to '\n', or -1 at the end. */
    private int next() throws IOException {
        int c;
        if (back >= 0) {
            c = back;
            back = -1;
        } else {
            c = read();
            if (c == '\r') {
                c = read();
                if (c != '\n' && c >= 0) {
                    pos--;
                }
                c = '\n';
            }
        }
        if (c == '\n') {
            line++;
            column = 0;
        } else if (c >= 0) {
            column++;
        }
        return c;
    }

    private void unread(int c) {
        if (c < 0) {
            return;
        }
        back = c;
        if (c == '\n') {
            line--;
        } else {
            column--;
        }
    }

    private int skipSpace() throws IOException {
        int c;
        do {
            c = next();
        } while (c == ' ' || c == '\t' || c == '\n');
        return c;
    }

    private void expect(String s) throws SAXException, IOException {
        for (int i = 0; i < s.length(); i++) {
            if (next() != s.charAt(i)) {
                fatal("expected \"" + s + "\"");
            }
        }
    }

    /** Appends everything up to end to out and consumes end. */
    private void readPast(String end, StringBuffer out) throws SAXException, IOException {
        int n = end.length();
        char last = end.charAt(n - 1);
        int start = out.length();
        int c;
        while ((c = next()) >= 0) {
            out.append((char) c);
            int length = out.length();
            if (c == last && length - start >= n && endsWith(out, end)) {
                out.setLength(length - n);
                return;
            }
        }
        fatal("missing \"" + end + "\"");
    }

    private static boolean endsWith(StringBuffer sb, String end) {
        int from = sb.length() - end.length();
        for (int i = 0; i < end.length(); i++) {
            if (sb.charAt(from + i) != end.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    // Markup

    private void markup() throws SAXException, IOException {
        flushText();
        int c = next();
        if (c == '?') {
            scratch.setLength(0);
            readPast("?>", scratch);
            String pi = scratch.toString();
            int i = 0;
            while (i < pi.length() && pi.charAt(i) > ' ') {
                i++;
            }
            String target = pi.substring(0, i);
            // The XML declaration <?xml ...?> is not a processing instruction.
            if (target.length() > 0 && !target.equalsIgnoreCase("xml")) {
                handler.processingInstruction(target, pi.substring(i).trim());
            }
        } else if (c == '!') {
            c = next();
            if (c == '-') {
                expect("-");
                scratch.setLength(0);
                readPast("-->", scratch);
            } else if (c == '[') {
                expect("CDATA[");
                readPast("]]>", text);
            } else if (c == 'D') {
                expect("OCTYPE");
                doctype();
            } else {
                fatal("unknown markup declaration");
            }
        } else if (c == '/') {
            endTag();
        } else {
            startTag(c);
        }
    }

    private void doctype() throws SAXException, IOException {
        int depth = 0;
        int quote = 0;
        int c;
        while ((c = next()) >= 0) {
            if (quote != 0) {
                if (c == quote) {
                    quote = 0;
                }
            } else if (c == '"' || c == '\'') {
                quote = c;
            } else if (c == '[') {
                depth++;
            } else if (c == ']') {
                depth--;
            } else if (c == '>' && depth <= 0) {
                return;
            }
        }
        fatal("DOCTYPE is not closed");
    }

    private static boolean isNameChar(int c) {
        return c > ' ' && c != '<' && c != '>' && c != '/' && c != '=' && c != '"' && c != '\'' && c != '&';
    }

    private String name(int c) throws SAXException, IOException {
        if (!isNameChar(c)) {
            fatal("expected a name");
        }
        scratch.setLength(0);
        do {
            scratch.append((char) c);
            c = next();
        } while (isNameChar(c));
        unread(c);
        return scratch.toString();
    }

    private String attributeValue(int quote) throws SAXException, IOException {
        scratch.setLength(0);
        int c;
        while ((c = next()) != quote) {
            if (c < 0) {
                fatal("attribute value is not closed");
            } else if (c == '&') {
                reference(scratch, true);
            } else {
                scratch.append(c == '\n' || c == '\t' ? ' ' : (char) c);
            }
        }
        return scratch.toString();
    }

    /** Reads a reference after '&' and appends its text to out. */
    private void reference(StringBuffer out, boolean inAttribute) throws SAXException, IOException {
        entity.setLength(0);
        int c;
        while ((c = next()) != ';') {
            if (c <= ' ' || c == '<' || c == '&' || c == '"' || c == '\'' || entity.length() == 32) {
                out.append('&').append(entity);
                unread(c);
                return;
            }
            entity.append((char) c);
        }
        String name = entity.toString();
        if (name.length() > 1 && name.charAt(0) == '#') {
            int code = -1;
            try {
                code = name.charAt(1) == 'x' ? Integer.parseInt(name.substring(2), 16) : Integer.parseInt(name.substring(1));
            } catch (NumberFormatException e) {
            }
            if (code < 0 || code > 0x10ffff) {
                fatal("bad character reference &" + name + ";");
            }
            if (code > 0xffff) {
                code -= 0x10000;
                out.append((char) (0xd800 + (code >> 10))).append((char) (0xdc00 + (code & 0x3ff)));
            } else {
                out.append((char) code);
            }
        } else if (name.equals("lt")) {
            out.append('<');
        } else if (name.equals("gt")) {
            out.append('>');
        } else if (name.equals("amp")) {
            out.append('&');
        } else if (name.equals("quot")) {
            out.append('"');
        } else if (name.equals("apos")) {
            out.append('\'');
        } else if (inAttribute) {
            out.append('&').append(name).append(';');
        } else {
            flushText();
            handler.skippedEntity(name);
        }
    }

    private void startTag(int first) throws SAXException, IOException {
        String qName = name(first);
        attributes.clear();
        boolean empty = false;
        while (true) {
            int c = skipSpace();
            if (c == '>') {
                break;
            }
            if (c == '/') {
                if (next() != '>') {
                    fatal("expected '>' after '/'");
                }
                empty = true;
                break;
            }
            if (c < 0) {
                fatal("start tag <" + qName + "> is not closed");
            }
            String attribute = name(c);
            if (skipSpace() != '=') {
                fatal("expected '=' after attribute " + attribute);
            }
            int quote = skipSpace();
            if (quote != '"' && quote != '\'') {
                fatal("value of attribute " + attribute + " is not quoted");
            }
            attributes.add("", attribute, attribute, attributeValue(quote));
        }
        rootSeen = true;
        Element e = new Element();
        e.qName = qName;
        e.uri = "";
        e.localName = qName;
        if (namespaces) {
            for (int i = 0; i < attributes.getLength(); i++) {
                String q = attributes.getQName(i);
                if (q.equals("xmlns") || q.startsWith("xmlns:")) {
                    String prefix = q.length() == 5 ? "" : q.substring(6);
                    bindings.addElement(prefix);
                    bindings.addElement(attributes.getValue(i));
                    e.prefixes++;
                    handler.startPrefixMapping(prefix, attributes.getValue(i));
                    if (!namespacePrefixes) {
                        attributes.remove(i--);
                    }
                }
            }
            for (int i = 0; i < attributes.getLength(); i++) {
                String q = attributes.getQName(i);
                int colon = q.indexOf(':');
                if (colon > 0 && !q.startsWith("xmlns:")) {
                    attributes.setName(i, uri(q.substring(0, colon)), q.substring(colon + 1));
                }
            }
            int colon = qName.indexOf(':');
            e.uri = uri(colon > 0 ? qName.substring(0, colon) : "");
            e.localName = qName.substring(colon + 1);
        }
        open.addElement(e);
        handler.startElement(e.uri, e.localName, qName, attributes);
        if (empty) {
            endElement();
        }
    }

    /** Namespace bound to prefix; "" when unbound. */
    private String uri(String prefix) {
        for (int i = bindings.size() - 2; i >= 0; i -= 2) {
            if (prefix.equals(bindings.elementAt(i))) {
                return (String) bindings.elementAt(i + 1);
            }
        }
        return prefix.equals("xml") ? XML_NS : "";
    }

    private void endTag() throws SAXException, IOException {
        String qName = name(next());
        if (skipSpace() != '>') {
            fatal("end tag </" + qName + "> is not closed");
        }
        if (open.isEmpty() || !((Element) open.lastElement()).qName.equals(qName)) {
            fatal("end tag </" + qName + "> does not match the open element");
        }
        endElement();
    }

    private void endElement() throws SAXException {
        Element e = (Element) open.lastElement();
        open.removeElementAt(open.size() - 1);
        handler.endElement(e.uri, e.localName, e.qName);
        for (int i = 0; i < e.prefixes; i++) {
            int top = bindings.size() - 2;
            String prefix = (String) bindings.elementAt(top);
            bindings.setSize(top);
            handler.endPrefixMapping(prefix);
        }
    }

    /** Reports the pending text; text outside the root element is dropped. */
    private void flushText() throws SAXException {
        int n = text.length();
        if (n == 0) {
            return;
        }
        if (!open.isEmpty()) {
            if (textChars.length < n) {
                textChars = new char[n];
            }
            text.getChars(0, n, textChars, 0);
            handler.characters(textChars, 0, n);
        }
        text.setLength(0);
    }

    private void fatal(String message) throws SAXException {
        SAXParseException e = new SAXParseException(message, this);
        handler.fatalError(e);
        throw e;
    }

    // Encoding

    private static Reader openReader(InputStream bytes, String encoding) throws IOException {
        byte[] head = new byte[256];
        int n = 0;
        int start = 0;
        String detected = null;
        while (n < 4) {
            int r = bytes.read(head, n, 4 - n);
            if (r < 0) {
                break;
            }
            n += r;
        }
        int b0 = n > 0 ? head[0] & 0xff : -1;
        int b1 = n > 1 ? head[1] & 0xff : -1;
        if (b0 == 0xef && b1 == 0xbb && n > 2 && (head[2] & 0xff) == 0xbf) {
            start = 3;
            detected = "UTF-8";
        } else if (b0 == 0xfe && b1 == 0xff) {
            start = 2;
            detected = "UTF-16BE";
        } else if (b0 == 0xff && b1 == 0xfe) {
            start = 2;
            detected = "UTF-16LE";
        } else if (n == 4 && b0 == '<' && b1 == '?' && head[2] == 'x' && head[3] == 'm') {
            int c;
            while (n < head.length && head[n - 1] != '>' && (c = bytes.read()) >= 0) {
                head[n++] = (byte) c;
            }
            detected = declaredEncoding(new String(head, 0, n, "ISO8859_1"));
        }
        String name = encoding != null ? encoding : detected != null ? detected : "UTF-8";
        InputStream stream = new HeadInputStream(head, start, n, bytes);
        try {
            return new InputStreamReader(stream, name);
        } catch (UnsupportedEncodingException e) {
            return new InputStreamReader(stream, "UTF-8");
        }
    }

    private static String declaredEncoding(String declaration) {
        int i = declaration.indexOf("encoding");
        if (i < 0 || (i = declaration.indexOf('=', i)) < 0) {
            return null;
        }
        do {
            i++;
        } while (i < declaration.length() && declaration.charAt(i) <= ' ');
        if (i >= declaration.length()) {
            return null;
        }
        char quote = declaration.charAt(i);
        int end = declaration.indexOf(quote, i + 1);
        return (quote == '"' || quote == '\'') && end > i ? declaration.substring(i + 1, end) : null;
    }

    /** head[pos..end) followed by the rest of the stream. */
    private static final class HeadInputStream extends InputStream {
        private final byte[] head;
        private int pos;
        private final int end;
        private final InputStream rest;

        HeadInputStream(byte[] head, int pos, int end, InputStream rest) {
            this.head = head;
            this.pos = pos;
            this.end = end;
            this.rest = rest;
        }

        public int read() throws IOException {
            return pos < end ? head[pos++] & 0xff : rest.read();
        }

        public int read(byte[] b, int off, int len) throws IOException {
            if (pos < end) {
                int k = Math.min(len, end - pos);
                System.arraycopy(head, pos, b, off, k);
                pos += k;
                return k;
            }
            return rest.read(b, off, len);
        }

        public int available() throws IOException {
            return end - pos + rest.available();
        }

        public void close() throws IOException {
            rest.close();
        }
    }
}
