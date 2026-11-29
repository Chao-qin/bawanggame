package com.motorola.multimedia;

import com.nokia.mid.ui.DeviceControl;
import java.util.Timer;
import java.util.TimerTask;

public class Vibrator extends TimerTask {
    public static final int MAX_VIBRATE_TIME = 300000;
    public static final int MIN_PAUSE_TIME = 2000;
    public static final int VIBRATE_SILENT = 0;
    public static final int VIBRATE_SHORT = 1;
    public static final int VIBRATE_LONG = 2;
    public static final int VIBRATE_2SHORT = 3;
    public static final int VIBRATE_SHORT_LONG = 4;
    public static final int VIBRATE_PULSE = 5;

    private static Timer timer;
    private static int tone = VIBRATE_LONG;
    private final int onTime;

    private Vibrator(int onTime) { this.onTime = onTime; }

    public void run() { pulse(onTime); }

    public static synchronized void vibrateFor(int timeOn) {
        cancel0();
        pulse(timeOn);
    }

    public static void vibratePeriodically(int timeOnOff) { vibratePeriodically(timeOnOff, timeOnOff); }

    public static synchronized void vibratePeriodically(int timeOn, int timeOff) {
        cancel0();
        if (timeOn <= 0) return;
        timer = new Timer();
        timer.schedule(new Vibrator(timeOn), 0L, (long) Math.min(timeOn, MAX_VIBRATE_TIME) + Math.max(0, timeOff));
    }

    public static synchronized void vibratorOff() { cancel0(); }

    public static synchronized void vibratorOn() {
        cancel0();
        if (tone == VIBRATE_SILENT) return;
        pulse(tone == VIBRATE_LONG || tone == VIBRATE_SHORT_LONG ? 1000 : 250);
    }

    public static synchronized void setVibrateTone(int vibrateTone) { tone = vibrateTone; }

    private static void pulse(int time) {
        if (time > 0) DeviceControl.startVibra(100, (long) Math.min(time, MAX_VIBRATE_TIME));
    }

    private static void cancel0() {
        if (timer != null) timer.cancel();
        timer = null;
        DeviceControl.stopVibra();
    }
}
