/*
 * Nokia UI API sound, played through the runtime's audio (natives in compat-vendor.js).
 * Written for this project, Apache-2.0.
 */
package com.nokia.mid.sound;

public class Sound {
    public static final int FORMAT_TONE = 1;
    public static final int FORMAT_WAV = 5;
    public static final int SOUND_PLAYING = 0;
    public static final int SOUND_STOPPED = 1;
    public static final int SOUND_UNINITIALIZED = 3;

    private int state = SOUND_UNINITIALIZED;
    private int gain = -1;
    private int loop;
    private int playId;
    private boolean started;
    private SoundListener soundListener;

    public Sound(byte[] data, int type) {
        init(data, type);
    }

    public Sound(int freq, long duration) {
        init(freq, duration);
    }

    public void init(int freq, long duration) {
        if (freq < 0 || duration <= 0) {
            throw new IllegalArgumentException();
        }
        release();
        // The tone becomes one MIDI note of |duration| ticks; MIDI delta times stop at 2^28 - 1.
        nInitTone(freq, duration > Integer.MAX_VALUE >> 4 ? Integer.MAX_VALUE >> 4 : (int) duration);
        initialized();
    }

    public void init(byte[] data, int type) {
        if (data == null) {
            throw new NullPointerException();
        }
        if (type != FORMAT_TONE && type != FORMAT_WAV) {
            throw new IllegalArgumentException();
        }
        release();
        if (!nInitData(data, type)) {
            throw new IllegalArgumentException();
        }
        initialized();
    }

    private synchronized void initialized() {
        started = false;
        state = SOUND_STOPPED;
        if (gain >= 0) {
            nSetGain(gain);
        }
    }

    public int getState() {
        return state;
    }

    public void play(int loop) {
        if (loop < 0) {
            throw new IllegalArgumentException();
        }
        boolean wasPlaying;
        final int id;
        synchronized (this) {
            if (state == SOUND_UNINITIALIZED) {
                return;
            }
            wasPlaying = state == SOUND_PLAYING;
            this.loop = loop > 255 ? 255 : loop;
            id = playId = nPlay(this.loop);
            started = true;
            state = SOUND_PLAYING;
        }
        if (wasPlaying) {
            notifyListener(SOUND_STOPPED);
        }
        notifyListener(SOUND_PLAYING);
        new Thread() {
            public void run() {
                nWaitEnd(id);
                boolean ended = false;
                synchronized (Sound.this) {
                    if (playId == id && state == SOUND_PLAYING) {
                        state = SOUND_STOPPED;
                        ended = true;
                    }
                }
                if (ended) {
                    notifyListener(SOUND_STOPPED);
                }
            }
        }.start();
    }

    public void stop() {
        synchronized (this) {
            if (state != SOUND_PLAYING) {
                return;
            }
            state = SOUND_STOPPED;
            nStop();
        }
        notifyListener(SOUND_STOPPED);
    }

    /** Restarts from the beginning, which the Nokia UI API allows when resuming is not supported. */
    public void resume() {
        int loop;
        synchronized (this) {
            if (state != SOUND_STOPPED || !started) {
                return;
            }
            loop = this.loop;
        }
        play(loop);
    }

    public void release() {
        synchronized (this) {
            if (state == SOUND_UNINITIALIZED) {
                return;
            }
            state = SOUND_UNINITIALIZED;
            nRelease();
        }
        notifyListener(SOUND_UNINITIALIZED);
    }

    public void setGain(int gain) {
        this.gain = gain < 0 ? 0 : gain > 255 ? 255 : gain;
        nSetGain(this.gain);
    }

    public int getGain() {
        return gain;
    }

    public static int getConcurrentSoundCount(int type) {
        if (type != FORMAT_TONE && type != FORMAT_WAV) {
            throw new IllegalArgumentException();
        }
        return 1;
    }

    public static int[] getSupportedFormats() {
        return new int[] { FORMAT_TONE, FORMAT_WAV };
    }

    public void setSoundListener(SoundListener listener) {
        soundListener = listener;
    }

    private void notifyListener(int event) {
        SoundListener listener = soundListener;
        if (listener != null) {
            listener.soundStateChanged(this, event);
        }
    }

    private native boolean nInitData(byte[] data, int type);

    private native void nInitTone(int freq, int ms);

    private native int nPlay(int loop);

    private native void nStop();

    private native void nRelease();

    private native void nSetGain(int gain);

    private native int nWaitEnd(int playId);
}
