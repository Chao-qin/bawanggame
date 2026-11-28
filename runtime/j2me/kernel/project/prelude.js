// Project-only (no upstream counterpart): globals and shims the rest of the runtime expects.

var isLoadJarFinished = false;
var myflushAll=undefined;
var mytitle="";
var gamesca=1;
var lcdWidth=240;
var lcdHeight=320;
var debugString=0;
document.getElementById("keypad").className = "keypad-" + config.keypad;
var midimode=2;
window.AudioContext = window.AudioContext || window.webkitAudioContext
if(!window.AudioContext)
{
  window.AudioContext = function(){

  };
} 

