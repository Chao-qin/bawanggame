
{

  var fgMidletNumber;
  var fgMidletClass;
  var display = document.getElementById("display");
  var splashScreen = document.getElementById("splash-screen");
  display.removeChild(splashScreen);
  splashScreen.style.display = "block";
  function showSplashScreen() {
    display.appendChild(splashScreen);
  }
  function hideSplashScreen() {
    if (splashScreen.parentNode) {
      splashScreen.parentNode.removeChild(splashScreen);
    }
  }
  var downloadDialog = document.getElementById("download-screen");
  display.removeChild(downloadDialog);
  downloadDialog.style.display = "block";
  function showDownloadScreen() {
    display.appendChild(downloadDialog);
  }
  function hideDownloadScreen() {
    if (downloadDialog.parentNode) {
      downloadDialog.parentNode.removeChild(downloadDialog);
    }
  }
  
}

function CloseWebPage() {   
  if (navigator.userAgent.indexOf("MSIE") > 0) {   
      if (navigator.userAgent.indexOf("MSIE 6.0") > 0) {   
          window.opener = null; window.close();   
      }   
      else {   
          window.open('', '_top'); window.top.close();   
      }   
  }   
  else if (navigator.userAgent.indexOf("Firefox") > 0) {   
      window.location.href = 'about:blank ';
      //window.history.go(-2);   
  }   
  else {   
      window.opener = null;    
      window.open('', '_self', '');   
      window.close();   
  }   
}   


function showExitScreen() {
  if (typeof window.__XIAOCHAO_REQUEST_EXIT === "function") {
    window.__XIAOCHAO_REQUEST_EXIT();
    return;
  }
  document.getElementById("exit-screen").style.display = "block";
  myflushAll();
}

function backgroundCheck() {
  var bgServer = MIDP.manifest["Nokia-MIDlet-bg-server"];
  if (!bgServer) {
    showSplashScreen();
    return;
  }
  fgMidletNumber = bgServer == 2 ? 1 : 2;
  fgMidletClass = MIDP.manifest["MIDlet-" + fgMidletNumber].split(",")[2];
  if (MIDlet.shouldStartBackgroundService()) {
    startBackgroundAlarm();
  }
}
var backgroundAlarmStarted = false;
function startBackgroundAlarm() {
  if (!backgroundAlarmStarted) {
    backgroundAlarmStarted = true;
    DumbPipe.close(DumbPipe.open("backgroundCheck", {}));
  }
}
Native["com/nokia/mid/s40/bg/BGUtils.getFGMIDletClass.()Ljava/lang/String;"] = function(addr) {
  return J2ME.newString(fgMidletClass);
};
Native["com/nokia/mid/s40/bg/BGUtils.getFGMIDletNumber.()I"] = function(addr) {
  return fgMidletNumber;
};
MIDP.additionalProperties = {};
Native["com/nokia/mid/s40/bg/BGUtils.launchIEMIDlet.(Ljava/lang/String;Ljava/lang/String;ILjava/lang/String;Ljava/lang/String;)Z"] = function(addr, midletSuiteVendorAddr, midletNameAddr, midletNumber, startupNoteTextAddr, argsAddr) {
  J2ME.fromStringAddr(argsAddr).split(";").splice(1).forEach(function(arg) {
    var elems = arg.split("=");
    MIDP.additionalProperties[elems[0]] = elems[1];
  });
  return 1;
};
