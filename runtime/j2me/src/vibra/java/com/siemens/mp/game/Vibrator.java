package com.siemens.mp.game;

import com.nokia.mid.ui.DeviceControl;

public class Vibrator {
    /** Runs until stopVibrator(); a game that forgets to stop is cut off after a minute. */
    public static void startVibrator() { DeviceControl.startVibra(100, 60000L); }

    public static void stopVibrator() { DeviceControl.stopVibra(); }
}
