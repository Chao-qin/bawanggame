package com.samsung.util;

import com.nokia.mid.ui.DeviceControl;

public final class Vibration {
    private Vibration() {}

    public static boolean isSupported() { return true; }

    /** Seconds, and a strength of 1 (weak) to 5 (strong). */
    public static void start(int duration, int strength) {
        if (duration <= 0) {
            stop();
            return;
        }
        DeviceControl.startVibra(Math.max(1, Math.min(5, strength)) * 20, duration * 1000L);
    }

    public static void stop() { DeviceControl.stopVibra(); }
}
