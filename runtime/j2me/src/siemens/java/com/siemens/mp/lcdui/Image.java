/*
 * Siemens MP API com.siemens.mp.lcdui.Image. Written for this project, Apache-2.0.
 */
package com.siemens.mp.lcdui;

import java.io.IOException;
import java.io.InputStream;

public class Image extends com.siemens.mp.ui.Image {

    /** Not available in this runtime: there is no phone file system to export to. */
    public static void writeBmpToFile(javax.microedition.lcdui.Image image, String filename) throws IOException {
        throw new IOException("writeBmpToFile is not supported");
    }

    /** Loads a PNG/JPG/GIF/BMP from the jar or, failing that, from file:///; optionally stretched to the screen. */
    public static javax.microedition.lcdui.Image createImageFromFile(String filename, boolean ScaleToFullScreen) throws IOException {
        javax.microedition.lcdui.Image img = load(filename);
        if (!ScaleToFullScreen) {
            return img;
        }
        Screen screen = new Screen();
        return scale(img, screen.getWidth(), screen.getHeight());
    }

    /** Width or height 0 keeps that dimension. */
    public static javax.microedition.lcdui.Image createImageFromFile(String filename, int ScaleToWidth, int ScaleToHeight) throws IOException {
        javax.microedition.lcdui.Image img = load(filename);
        if (ScaleToWidth <= 0 && ScaleToHeight <= 0) {
            return img;
        }
        return scale(img, ScaleToWidth > 0 ? ScaleToWidth : img.getWidth(), ScaleToHeight > 0 ? ScaleToHeight : img.getHeight());
    }

    /** Returns 0xAARRGGBB. */
    public static int getPixelColor(javax.microedition.lcdui.Image image, int x, int y) throws IllegalArgumentException {
        check(image, x, y);
        int[] px = new int[1];
        image.getRGB(px, 0, 1, x, y, 1, 1);
        return px[0];
    }

    /** color is 0xAARRGGBB; alpha 0x00 makes the pixel transparent. Immutable images are changed too. */
    public static void setPixelColor(javax.microedition.lcdui.Image image, int x, int y, int color) throws IllegalArgumentException {
        check(image, x, y);
        nSetPixel(image, x, y, color);
    }

    private static void check(javax.microedition.lcdui.Image image, int x, int y) {
        if (x < 0 || y < 0 || x >= image.getWidth() || y >= image.getHeight()) {
            throw new IllegalArgumentException();
        }
    }

    private static javax.microedition.lcdui.Image load(String filename) throws IOException {
        String path = filename.replace('\\', '/');
        InputStream in = Image.class.getResourceAsStream(path.startsWith("/") ? path : "/" + path);
        if (in == null) {
            while (path.startsWith("/")) {
                path = path.substring(1);
            }
            in = javax.microedition.io.Connector.openInputStream("file:///" + path);
        }
        try {
            return javax.microedition.lcdui.Image.createImage(in);
        } finally {
            in.close();
        }
    }

    private static native void nSetPixel(javax.microedition.lcdui.Image image, int x, int y, int color);
}
