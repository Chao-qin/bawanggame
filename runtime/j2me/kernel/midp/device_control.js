Native["com/nokia/mid/ui/DeviceControl.startVibra.(IJ)V"] = function(addr, freq, longDurationLow, longDurationHigh) {
  navigator.vibrate(0);
  if (freq === 0) {
    return;
  }
  var duration = J2ME.longToNumber(longDurationLow, longDurationHigh);
  if (freq < 0 || freq > 100 || duration < 0) {
    throw new $.newIllegalArgumentException;
  }
  navigator.vibrate(duration);
};
Native["com/nokia/mid/ui/DeviceControl.stopVibra.()V"] = function(addr) {
  navigator.vibrate(0);
};
