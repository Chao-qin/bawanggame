package com.sun.j2me.jaxp;

import javax.xml.parsers.ParserConfigurationException;
import javax.xml.parsers.SAXParser;
import javax.xml.parsers.SAXParserFactory;
import org.xml.sax.SAXException;
import org.xml.sax.SAXNotRecognizedException;

/** Factory of the non-validating parser. */
public class SAXParserFactoryImpl extends SAXParserFactory {
    static final String NAMESPACES = "http://xml.org/sax/features/namespaces";
    static final String NAMESPACE_PREFIXES = "http://xml.org/sax/features/namespace-prefixes";
    static final String VALIDATION = "http://xml.org/sax/features/validation";

    private boolean namespacePrefixes;

    public SAXParser newSAXParser() throws ParserConfigurationException, SAXException {
        if (isValidating()) {
            throw new ParserConfigurationException("validation is not supported");
        }
        return new SAXParserImpl(isNamespaceAware(), namespacePrefixes);
    }

    public void setFeature(String name, boolean value) throws ParserConfigurationException, SAXNotRecognizedException {
        if (NAMESPACES.equals(name)) {
            setNamespaceAware(value);
        } else if (NAMESPACE_PREFIXES.equals(name)) {
            namespacePrefixes = value;
        } else if (VALIDATION.equals(name)) {
            setValidating(value);
        } else {
            throw new SAXNotRecognizedException(name);
        }
    }

    public boolean getFeature(String name) throws ParserConfigurationException, SAXNotRecognizedException {
        if (NAMESPACES.equals(name)) {
            return isNamespaceAware();
        } else if (NAMESPACE_PREFIXES.equals(name)) {
            return namespacePrefixes;
        } else if (VALIDATION.equals(name)) {
            return isValidating();
        }
        throw new SAXNotRecognizedException(name);
    }
}
