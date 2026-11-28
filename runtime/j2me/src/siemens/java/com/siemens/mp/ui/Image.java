/*
 * Siemens image helpers over javax.microedition.lcdui.Image, following the Siemens MP API
 * signatures. Bitmaps are read MSB first, each row starting on a byte boundary.
 * Written for this project, Apache-2.0.
 */
package com.siemens.mp.ui;

import java.io.IOException;
import java.util.Hashtable;

import javax.microedition.lcdui.Canvas;
import javax.microedition.lcdui.Graphics;

import com.siemens.mp.misc.NativeMem;

public class Image extends NativeMem {
    public static final int COLOR_BMP_8BIT = 5;

    private static final int BLACK = 0xff000000;
    private static final int WHITE = 0xffffffff;
    private static final Hashtable natives = new Hashtable();

    private javax.microedition.lcdui.Image image;

    protected Image() {
    }

    public Image(int imageWidth, int imageHeight) {
        image = javax.microedition.lcdui.Image.createImage(imageWidth, imageHeight);
    }

    public Image(Image image) {
        this.image = javax.microedition.lcdui.Image.createImage(image.image);
    }

    public Image(byte[] bytes, int imageWidth, int imageHeight) {
        image = createImageFromBitmap(bytes, imageWidth, imageHeight);
    }

    public Image(byte[] bytes, int imageWidth, int imageHeight, boolean transparent) {
        image = fromBitmap2(bytes, imageWidth, imageHeight, transparent);
    }

    public Image(String name, boolean doScale) throws IOException {
        image = doScale ? createImageWithScaling(name) : createImageWithoutScaling(name);
    }

    public Image(byte[] imageData) {
        image = javax.microedition.lcdui.Image.createImage(imageData, 0, imageData.length);
    }

    public Image(byte[] bytes, int imageWidth, int imageHeight, int BitmapType) throws IOException {
        image = createRGBImage(bytes, imageWidth, imageHeight, BitmapType);
    }

    public int getHeight() {
        return image == null ? 0 : image.getHeight();
    }

    public int getWidth() {
        return image == null ? 0 : image.getWidth();
    }

    /** Loads a resource image and shrinks it, keeping its aspect ratio, when it is larger than the screen. */
    public static javax.microedition.lcdui.Image createImageWithScaling(String name) throws IOException {
        javax.microedition.lcdui.Image img = javax.microedition.lcdui.Image.createImage(name);
        Canvas screen = new Screen();
        int w = img.getWidth(), h = img.getHeight();
        int sw = screen.getWidth(), sh = screen.getHeight();
        if (w <= sw && h <= sh) {
            return img;
        }
        if (w * sh > h * sw) {
            return scale(img, sw, Math.max(1, h * sw / w));
        }
        return scale(img, Math.max(1, w * sh / h), sh);
    }

    public static javax.microedition.lcdui.Image createImageWithoutScaling(String name) throws IOException {
        return javax.microedition.lcdui.Image.createImage(name);
    }

    /** 1 bit per pixel: 1 = black, 0 = white. */
    public static javax.microedition.lcdui.Image createImageFromBitmap(byte[] imageData, int imageWidth, int imageHeight) {
        int stride = (imageWidth + 7) / 8;
        int[] argb = new int[imageWidth * imageHeight];
        for (int y = 0; y < imageHeight; y++) {
            for (int x = 0; x < imageWidth; x++) {
                int bit = imageData[y * stride + (x >> 3)] >> (7 - (x & 7)) & 1;
                argb[y * imageWidth + x] = bit != 0 ? BLACK : WHITE;
            }
        }
        return javax.microedition.lcdui.Image.createRGBImage(argb, imageWidth, imageHeight, false);
    }

    /** COLOR_BMP_8BIT: one byte RRRGGGBB per pixel, 0xC0 is transparent. */
    public static javax.microedition.lcdui.Image createRGBImage(byte[] imageData, int imageWidth, int imageHeight, int BitmapType)
            throws ArrayIndexOutOfBoundsException, IOException {
        if (BitmapType != COLOR_BMP_8BIT) {
            throw new IOException("unsupported bitmap type " + BitmapType);
        }
        int n = imageWidth * imageHeight;
        if (imageData.length < n) {
            throw new ArrayIndexOutOfBoundsException();
        }
        int[] argb = new int[n];
        for (int i = 0; i < n; i++) {
            int c = imageData[i] & 0xff;
            if (c != 0xc0) {
                int r = (c >> 5) * 255 / 7, g = (c >> 2 & 7) * 255 / 7, b = (c & 3) * 255 / 3;
                argb[i] = 0xff000000 | r << 16 | g << 8 | b;
            }
        }
        return javax.microedition.lcdui.Image.createRGBImage(argb, imageWidth, imageHeight, true);
    }

    /** 2 bits per pixel: 00 = transparent, 01 = white, 10 and 11 = black. */
    public static javax.microedition.lcdui.Image createTransparentImageFromBitmap(byte[] bytes, int width, int height) {
        return fromBitmap2(bytes, width, height, true);
    }

    private static javax.microedition.lcdui.Image fromBitmap2(byte[] bytes, int width, int height, boolean transparent) {
        if (width <= 0 || height <= 0) {
            throw new IllegalArgumentException();
        }
        int stride = (width * 2 + 7) / 8;
        int[] argb = new int[width * height];
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int v = bytes[y * stride + (x >> 2)] >> (6 - 2 * (x & 3)) & 3;
                argb[y * width + x] = v >= 2 ? BLACK : v == 1 || !transparent ? WHITE : 0;
            }
        }
        return javax.microedition.lcdui.Image.createRGBImage(argb, width, height, true);
    }

    /**
     * Mirrors horizontally: left and right swap, as Sprite.TRANS_MIRROR does and as J2ME-Loader/JL-Mod implement this
     * call (games use it to turn sprites around). The javadoc's "at its horizontal axis" wording reads the other way,
     * but no game has been seen to rely on that.
     */
    public static void mirrorImageHorizontally(javax.microedition.lcdui.Image image) {
        nMirror(image, false);
    }

    /** Mirrors vertically: top and bottom swap. */
    public static void mirrorImageVertically(javax.microedition.lcdui.Image image) {
        nMirror(image, true);
    }

    protected static void setNativeImage(javax.microedition.lcdui.Image img, Image simg) {
        if (simg == null) {
            natives.remove(img);
        } else {
            natives.put(img, simg);
        }
    }

    public static Image getNativeImage(javax.microedition.lcdui.Image img) {
        Image simg = (Image) natives.get(img);
        if (simg == null) {
            simg = new Image();
            simg.image = img;
        }
        return simg;
    }

    /** Nearest-neighbour resize. */
    protected static javax.microedition.lcdui.Image scale(javax.microedition.lcdui.Image img, int w, int h) {
        int sw = img.getWidth(), sh = img.getHeight();
        if (sw == w && sh == h) {
            return img;
        }
        int[] src = new int[sw * sh];
        img.getRGB(src, 0, sw, 0, 0, sw, sh);
        int[] dst = new int[w * h];
        for (int y = 0; y < h; y++) {
            int row = y * sh / h * sw;
            for (int x = 0; x < w; x++) {
                dst[y * w + x] = src[row + x * sw / w];
            }
        }
        return javax.microedition.lcdui.Image.createRGBImage(dst, w, h, true);
    }

    /** Screen size source for the scaling helpers. */
    protected static class Screen extends Canvas {
        public Screen() {
        }

        protected void paint(Graphics g) {
        }
    }

    private static native void nMirror(javax.microedition.lcdui.Image image, boolean horizontalAxis);
}
