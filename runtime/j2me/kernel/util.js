var util = function() {
  var Utf8TextDecoder = new TextDecoder("utf-8");
  function decodeUtf8(array) {
    return Utf8TextDecoder.decode(array);
  }
  var fallibleUtf8Decoder = new TextDecoder("utf-8", {fatal:true});
  function decodeUtf8Array(arr) {
    return fallibleUtf8Decoder.decode(arr);
  }
  var INT_MAX = Math.pow(2, 31) - 1;
  var INT_MIN = -INT_MAX - 1;
  var id = function() {
    var gen = 0;
    return function() {
      return ++gen;
    };
  }();
  function pad(num, len) {
    return "0".repeat(len - num.toString().length) + num;
  }
  function toCodePointArray(str) {
    var chars = [];
    var str = str.slice();
    while (str.length > 0) {
      var ucsChars = String.fromCodePoint(str.codePointAt(0));
      chars.push(ucsChars);
      str = str.substr(ucsChars.length);
    }
    return chars;
  }
  var rgbaBuf = ["rgba(", 0, ",", 0, ",", 0, ",", 0, ")"];
  function rgbaToCSS(r, g, b, a) {
    rgbaBuf[1] = r;
    rgbaBuf[3] = g;
    rgbaBuf[5] = b;
    rgbaBuf[7] = a;
    return rgbaBuf.join("");
  }
  function abgrIntToCSS(pixel) {
    var a = pixel >> 24 & 255;
    var b = pixel >> 16 & 255;
    var g = pixel >> 8 & 255;
    var r = pixel & 255;
    return rgbaToCSS(r, g, b, a / 255);
  }
  function isPrintable(val) {
    return val >= 48 && val <= 57 || val === 32 || val === 13 || val >= 65 && val <= 90 || val >= 96 && val <= 111 || val >= 186 && val <= 192 || val >= 219 && val <= 222;
  }
  return {INT_MAX:INT_MAX, INT_MIN:INT_MIN, decodeUtf8:decodeUtf8, decodeUtf8Array:decodeUtf8Array, id:id, pad:pad, toCodePointArray:toCodePointArray, rgbaToCSS:rgbaToCSS, abgrIntToCSS:abgrIntToCSS, isPrintable:isPrintable};
}();
