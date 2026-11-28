/*
 * Nokia Multipoint Touch API over the browser's pointer events (natives in compat-vendor.js).
 * Pointer ids are 0 .. getMaxPointers() - 1; coordinates are the ones Canvas.pointerPressed gets.
 * Unknown ids report POINTER_RELEASED at (0, 0). Written for this project, Apache-2.0.
 */
package com.nokia.mid.ui.multipointtouch;

import java.util.Vector;

public class MultipointTouch {
    public static final int POINTER_PRESSED = 0x1;
    public static final int POINTER_RELEASED = 0x2;
    public static final int POINTER_DRAGGED = 0x3;

    private static MultipointTouch instance;

    private final Vector listeners = new Vector();
    private Thread dispatcher;

    private MultipointTouch() {
    }

    public static synchronized MultipointTouch getInstance() {
        if (instance == null) {
            nStart();
            instance = new MultipointTouch();
        }
        return instance;
    }

    public static native int getMaxPointers();

    public static native int getState(int pointerId);

    public static native int getX(int pointerId);

    public static native int getY(int pointerId);

    public synchronized void addMultipointTouchListener(MultipointTouchListener listener) {
        if (listener == null || listeners.contains(listener)) {
            return;
        }
        listeners.addElement(listener);
        if (dispatcher == null) {
            dispatcher = new Thread() {
                public void run() {
                    dispatch();
                }
            };
            dispatcher.start();
        }
    }

    public synchronized void removeMultipointTouchListener(MultipointTouchListener listener) {
        listeners.removeElement(listener);
    }

    private void dispatch() {
        while (true) {
            nWait();
            int[] ids = nTake();
            if (ids.length == 0) {
                continue;
            }
            MultipointTouchListener[] targets;
            synchronized (this) {
                targets = new MultipointTouchListener[listeners.size()];
                listeners.copyInto(targets);
            }
            for (int i = 0; i < targets.length; i++) {
                try {
                    targets[i].pointersChanged(ids);
                } catch (RuntimeException e) {
                    e.printStackTrace();
                }
            }
        }
    }

    private static native void nStart();

    private static native int nWait();

    private static native int[] nTake();
}
