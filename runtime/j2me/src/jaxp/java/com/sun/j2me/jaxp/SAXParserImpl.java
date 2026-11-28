package com.sun.j2me.jaxp;

import java.io.IOException;
import javax.xml.parsers.SAXParser;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

class SAXParserImpl extends SAXParser {
    private final boolean namespaces;
    private final boolean namespacePrefixes;

    SAXParserImpl(boolean namespaces, boolean namespacePrefixes) {
        this.namespaces = namespaces;
        this.namespacePrefixes = namespacePrefixes;
    }

    public void parse(InputSource is, DefaultHandler dh) throws SAXException, IOException {
        if (is == null) {
            throw new IllegalArgumentException("InputSource cannot be null");
        }
        new XmlParser(dh == null ? new DefaultHandler() : dh, namespaces, namespacePrefixes).parse(is);
    }

    public boolean isNamespaceAware() {
        return namespaces;
    }

    public boolean isValidating() {
        return false;
    }
}
