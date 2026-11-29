// The emulator's vibration: the page's channel (gamepad or phone, the player's settings), else the Vibration API.
var GameVibration = {
  start: function(duration, level) {
    if (window.__XIAOCHAO_RUMBLE__) {
      window.__XIAOCHAO_RUMBLE__.start(duration, level);
    } else if (navigator.vibrate) {
      navigator.vibrate(duration);
    }
  },
  stop: function() {
    if (window.__XIAOCHAO_RUMBLE__) {
      window.__XIAOCHAO_RUMBLE__.stop();
    } else if (navigator.vibrate) {
      navigator.vibrate(0);
    }
  }
};
Native["com/nokia/mid/ui/DeviceControl.startVibra.(IJ)V"] = function(addr, freq, longDurationLow, longDurationHigh) {
  var duration = J2ME.longToNumber(longDurationLow, longDurationHigh);
  if (freq < 0 || freq > 100 || duration < 0) {
    throw $.newIllegalArgumentException();
  }
  if (freq === 0 || duration === 0) {
    GameVibration.stop();
  } else {
    GameVibration.start(duration, freq / 100);
  }
};
Native["com/nokia/mid/ui/DeviceControl.stopVibra.()V"] = function(addr) {
  GameVibration.stop();
};
