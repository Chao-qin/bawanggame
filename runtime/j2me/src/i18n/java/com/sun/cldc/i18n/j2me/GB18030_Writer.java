package com.sun.cldc.i18n.j2me;

/** GBK plus four-byte sequences for every other character. */
public class GB18030_Writer extends GBK_Writer {
    public GB18030_Writer() {
        super(true);
    }
}
