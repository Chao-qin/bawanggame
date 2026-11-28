package org.xml.sax;

public class SAXParseException extends SAXException {
    private String publicId;
    private String systemId;
    private int lineNumber;
    private int columnNumber;

    public SAXParseException(String message, Locator locator) {
        this(message, locator, null);
    }

    public SAXParseException(String message, Locator locator, Exception e) {
        super(message, e);
        if (locator != null) {
            publicId = locator.getPublicId();
            systemId = locator.getSystemId();
            lineNumber = locator.getLineNumber();
            columnNumber = locator.getColumnNumber();
        } else {
            lineNumber = -1;
            columnNumber = -1;
        }
    }

    public SAXParseException(String message, String publicId, String systemId, int lineNumber, int columnNumber) {
        this(message, publicId, systemId, lineNumber, columnNumber, null);
    }

    public SAXParseException(String message, String publicId, String systemId, int lineNumber, int columnNumber,
            Exception e) {
        super(message, e);
        this.publicId = publicId;
        this.systemId = systemId;
        this.lineNumber = lineNumber;
        this.columnNumber = columnNumber;
    }

    public String getPublicId() {
        return publicId;
    }

    public String getSystemId() {
        return systemId;
    }

    public int getLineNumber() {
        return lineNumber;
    }

    public int getColumnNumber() {
        return columnNumber;
    }
}
