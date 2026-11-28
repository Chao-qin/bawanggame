/*
 * Browser check for the vendor APIs (Nokia Sound, Nokia MultipointTouch, Siemens images).
 * Prints "VP <name> <result>" lines to System.out. Not part of classes.jar; build a jar with:
 *   javac -source 8 -target 8 -Xlint:-options -bootclasspath runtime/j2me/java/classes.jar -d <out> VendorProbe.java
 * plus a manifest with MIDlet-1: VendorProbe,,VendorProbe and an icon.png resource.
 * Written for this project, Apache-2.0.
 */
import java.io.IOException;
import java.util.Hashtable;
import java.util.Vector;

import javax.microedition.lcdui.Canvas;
import javax.microedition.lcdui.Display;
import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;
import javax.microedition.midlet.MIDlet;

import com.nokia.mid.sound.Sound;
import com.nokia.mid.sound.SoundListener;
import com.nokia.mid.ui.multipointtouch.MultipointTouch;
import com.nokia.mid.ui.multipointtouch.MultipointTouchListener;

public class VendorProbe extends MIDlet implements SoundListener, MultipointTouchListener {
    private static final byte[] OTT = {
        0x02, 0x4a, 0x3a, 0x51, (byte) 0xd1, (byte) 0x95, (byte) 0xcd, (byte) 0xd0, 0x04, 0x00, 0x1b, 0x20, 0x55, 0x05,
        (byte) 0x90, 0x61, 0x05, 0x60, 0x55, (byte) 0x85, 0x50, 0x54, (byte) 0x85, 0x40, (byte) 0x82, 0x08, 0x49,
        (byte) 0x90, 0x00, 0x00 };

    private final Hashtable events = new Hashtable();
    private final Vector lines = new Vector();
    private ProbeCanvas canvas;

    protected void startApp() {
        canvas = new ProbeCanvas();
        Display.getDisplay(this).setCurrent(canvas);
        new Thread() {
            public void run() {
                runAll();
            }
        }.start();
    }

    protected void pauseApp() {
    }

    protected void destroyApp(boolean unconditional) {
    }

    private void out(String name, String result) {
        String line = "VP " + name + " " + result;
        System.out.println(line);
        lines.addElement(line);
        canvas.repaint();
    }

    public synchronized void soundStateChanged(Sound sound, int event) {
        StringBuffer b = (StringBuffer) events.get(sound);
        if (b == null) {
            events.put(sound, b = new StringBuffer());
        }
        b.append(event);
    }

    private synchronized String eventsOf(Sound s) {
        Object b = events.get(s);
        return b == null ? "" : b.toString();
    }

    private long waitStopped(Sound s, long max) throws InterruptedException {
        long t0 = System.currentTimeMillis();
        Thread.sleep(50);
        while (s.getState() == Sound.SOUND_PLAYING && System.currentTimeMillis() - t0 < max) {
            Thread.sleep(20);
        }
        return System.currentTimeMillis() - t0;
    }

    private static byte[] wav(int samples) {
        byte[] b = new byte[44 + samples];
        String h = "RIFF....WAVEfmt ";
        for (int i = 0; i < 16; i++) {
            b[i] = (byte) h.charAt(i);
        }
        le(b, 4, 36 + samples);
        le(b, 16, 16);
        b[20] = 1; // PCM
        b[22] = 1; // mono
        le(b, 24, 8000);
        le(b, 28, 8000);
        b[32] = 1;
        b[34] = 8;
        String d = "data";
        for (int i = 0; i < 4; i++) {
            b[36 + i] = (byte) d.charAt(i);
        }
        le(b, 40, samples);
        for (int i = 0; i < samples; i++) {
            b[44 + i] = (byte) (128 + ((i / 8) % 2 == 0 ? 60 : -60));
        }
        return b;
    }

    private static void le(byte[] b, int at, int v) {
        b[at] = (byte) v;
        b[at + 1] = (byte) (v >> 8);
        b[at + 2] = (byte) (v >> 16);
        b[at + 3] = (byte) (v >> 24);
    }

    private void runAll() {
        try {
            sound();
        } catch (Throwable t) {
            out("sound", "EXCEPTION " + t);
        }
        try {
            siemens();
        } catch (Throwable t) {
            out("siemens", "EXCEPTION " + t);
        }
        try {
            MultipointTouch mt = MultipointTouch.getInstance();
            mt.addMultipointTouchListener(this);
            mt.addMultipointTouchListener(this);
            out("touch.max", "" + MultipointTouch.getMaxPointers());
            out("touch.ready", "1");
        } catch (Throwable t) {
            out("touch", "EXCEPTION " + t);
        }
    }

    private void sound() throws Exception {
        out("sound.formats", "" + Sound.getSupportedFormats().length + " concurrent=" + Sound.getConcurrentSoundCount(Sound.FORMAT_TONE));
        try {
            new Sound(new byte[] { 1, 2, 3 }, Sound.FORMAT_TONE);
            out("sound.garbage", "accepted");
        } catch (IllegalArgumentException e) {
            out("sound.garbage", "IllegalArgumentException");
        }

        Sound ott = new Sound(OTT, Sound.FORMAT_TONE);
        ott.setSoundListener(this);
        out("sound.ott.state", "" + ott.getState() + " gain=" + ott.getGain());
        ott.setGain(128);
        ott.play(1);
        long ms = waitStopped(ott, 15000);
        out("sound.ott", "events=" + eventsOf(ott) + " ms=" + ms + " state=" + ott.getState() + " gain=" + ott.getGain());

        Sound tone = new Sound(880, 300);
        tone.setSoundListener(this);
        tone.play(2);
        ms = waitStopped(tone, 5000);
        out("sound.tone", "events=" + eventsOf(tone) + " ms=" + ms);

        Sound w = new Sound(wav(4000), Sound.FORMAT_WAV);
        w.setSoundListener(this);
        w.play(1);
        ms = waitStopped(w, 5000);
        out("sound.wav", "events=" + eventsOf(w) + " ms=" + ms);

        Sound a = new Sound(440, 200);
        Sound b = new Sound(660, 200);
        a.setSoundListener(this);
        b.setSoundListener(this);
        a.play(0);
        Thread.sleep(300);
        b.play(0);
        Thread.sleep(300);
        out("sound.concurrent", "a=" + eventsOf(a) + " aState=" + a.getState() + " bState=" + b.getState());
        b.stop();
        b.resume();
        Thread.sleep(100);
        b.release();
        out("sound.stopresume", "b=" + eventsOf(b) + " state=" + b.getState());
        b.play(1);
        out("sound.released.play", "state=" + b.getState());
    }

    private void siemens() throws IOException {
        Image bw = com.siemens.mp.ui.Image.createImageFromBitmap(new byte[] { (byte) 0xa0, (byte) 0x80 }, 4, 2);
        out("siemens.bitmap", hex(bw, 0, 0) + "," + hex(bw, 1, 0) + "," + hex(bw, 2, 0) + "," + hex(bw, 3, 0) + "," + hex(bw, 0, 1) + "," + hex(bw, 1, 1));

        Image tr = com.siemens.mp.ui.Image.createTransparentImageFromBitmap(new byte[] { 0x1b }, 4, 1);
        out("siemens.bitmap2", hex(tr, 0, 0) + "," + hex(tr, 1, 0) + "," + hex(tr, 2, 0) + "," + hex(tr, 3, 0));

        Image rgb = com.siemens.mp.ui.Image.createRGBImage(new byte[] { (byte) 0xe0, (byte) 0xc0, 0x1c, 0x03 }, 2, 2, com.siemens.mp.ui.Image.COLOR_BMP_8BIT);
        out("siemens.rgb8", hex(rgb, 0, 0) + "," + hex(rgb, 1, 0) + "," + hex(rgb, 0, 1) + "," + hex(rgb, 1, 1));

        com.siemens.mp.lcdui.Image.mirrorImageHorizontally(rgb);
        out("siemens.mirrorH", hex(rgb, 0, 0) + "," + hex(rgb, 1, 0) + "," + hex(rgb, 0, 1) + "," + hex(rgb, 1, 1));
        com.siemens.mp.lcdui.Image.mirrorImageVertically(rgb);
        out("siemens.mirrorV", hex(rgb, 0, 0) + "," + hex(rgb, 1, 0) + "," + hex(rgb, 0, 1) + "," + hex(rgb, 1, 1));

        com.siemens.mp.lcdui.Image.setPixelColor(rgb, 0, 0, 0x00000000);
        com.siemens.mp.lcdui.Image.setPixelColor(rgb, 1, 1, 0xff123456);
        out("siemens.setPixel", hex(rgb, 0, 0) + "," + hex(rgb, 1, 1));
        try {
            com.siemens.mp.lcdui.Image.getPixelColor(rgb, 2, 0);
            out("siemens.bounds", "none");
        } catch (IllegalArgumentException e) {
            out("siemens.bounds", "IllegalArgumentException");
        }

        Image f = com.siemens.mp.lcdui.Image.createImageFromFile("icon.png", 10, 20);
        Image g = com.siemens.mp.lcdui.Image.createImageFromFile("/icon.png", false);
        out("siemens.file", f.getWidth() + "x" + f.getHeight() + " " + g.getWidth() + "x" + g.getHeight());
        com.siemens.mp.ui.Image si = new com.siemens.mp.ui.Image(new byte[] { 0x55 }, 4, 1, true);
        out("siemens.uiImage", si.getWidth() + "x" + si.getHeight() + " native=" + com.siemens.mp.ui.Image.getNativeImage(g).getWidth());
        try {
            com.siemens.mp.lcdui.Image.writeBmpToFile(g, "a.bmp");
            out("siemens.writeBmp", "ok");
        } catch (IOException e) {
            out("siemens.writeBmp", "IOException");
        }
    }

    private static String hex(Image img, int x, int y) {
        return Integer.toHexString(com.siemens.mp.lcdui.Image.getPixelColor(img, x, y));
    }

    public void pointersChanged(int[] ids) {
        StringBuffer b = new StringBuffer();
        for (int i = 0; i < ids.length; i++) {
            int id = ids[i];
            b.append(id).append(':').append(MultipointTouch.getState(id)).append('@')
                .append(MultipointTouch.getX(id)).append(',').append(MultipointTouch.getY(id)).append(' ');
        }
        out("touch.changed", b.toString().trim());
    }

    class ProbeCanvas extends Canvas {
        ProbeCanvas() {
            setFullScreenMode(true);
        }

        protected void paint(Graphics g) {
            g.setColor(0xffffff);
            g.fillRect(0, 0, getWidth(), getHeight());
            g.setColor(0);
            int start = Math.max(0, lines.size() - getHeight() / 12);
            for (int i = start; i < lines.size(); i++) {
                g.drawString((String) lines.elementAt(i), 2, (i - start) * 12, Graphics.TOP | Graphics.LEFT);
            }
        }

        protected void pointerPressed(int x, int y) {
            out("canvas.pressed", x + "," + y);
        }

        protected void pointerDragged(int x, int y) {
            out("canvas.dragged", x + "," + y);
        }

        protected void pointerReleased(int x, int y) {
            out("canvas.released", x + "," + y);
        }
    }
}
