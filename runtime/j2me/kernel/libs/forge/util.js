/**
 * Utility functions for web applications.
 *
 * @author Dave Longley
 *
 * Copyright (c) 2010-2014 Digital Bazaar, Inc.
 */
(function() {
  function initModule(forge) {
    var util = forge.util = forge.util || {};
    util.isArrayBuffer = function(x) {
      return typeof ArrayBuffer !== "undefined" && x instanceof ArrayBuffer;
    };
    var _arrayBufferViews = [];
    if (typeof DataView !== "undefined") {
      _arrayBufferViews.push(DataView);
    }
    if (typeof Int8Array !== "undefined") {
      _arrayBufferViews.push(Int8Array);
    }
    if (typeof Uint8Array !== "undefined") {
      _arrayBufferViews.push(Uint8Array);
    }
    if (typeof Uint8ClampedArray !== "undefined") {
      _arrayBufferViews.push(Uint8ClampedArray);
    }
    if (typeof Int16Array !== "undefined") {
      _arrayBufferViews.push(Int16Array);
    }
    if (typeof Uint16Array !== "undefined") {
      _arrayBufferViews.push(Uint16Array);
    }
    if (typeof Int32Array !== "undefined") {
      _arrayBufferViews.push(Int32Array);
    }
    if (typeof Uint32Array !== "undefined") {
      _arrayBufferViews.push(Uint32Array);
    }
    if (typeof Float32Array !== "undefined") {
      _arrayBufferViews.push(Float32Array);
    }
    if (typeof Float64Array !== "undefined") {
      _arrayBufferViews.push(Float64Array);
    }
    util.isArrayBufferView = function(x) {
      for (var i = 0;i < _arrayBufferViews.length;++i) {
        if (x instanceof _arrayBufferViews[i]) {
          return true;
        }
      }
      return false;
    };
    util.ByteBuffer = ByteStringBuffer;
    function ByteStringBuffer(b) {
      this.data = "";
      this.read = 0;
      if (typeof b === "string") {
        this.data = b;
      } else {
        if (util.isArrayBuffer(b) || util.isArrayBufferView(b)) {
          var arr = new Uint8Array(b);
          try {
            this.data = String.fromCharCode.apply(null, arr);
          } catch (e) {
            for (var i = 0;i < arr.length;++i) {
              this.putByte(arr[i]);
            }
          }
        } else {
          if (b instanceof ByteStringBuffer || typeof b === "object" && typeof b.data === "string" && typeof b.read === "number") {
            this.data = b.data;
            this.read = b.read;
          }
        }
      }
    }
    util.ByteStringBuffer = ByteStringBuffer;
    util.ByteStringBuffer.prototype.length = function() {
      return this.data.length - this.read;
    };
    util.ByteStringBuffer.prototype.isEmpty = function() {
      return this.length() <= 0;
    };
    util.ByteStringBuffer.prototype.putByte = function(b) {
      this.data += String.fromCharCode(b);
      return this;
    };
    util.ByteStringBuffer.prototype.fillWithByte = function(b, n) {
      b = String.fromCharCode(b);
      var d = this.data;
      while (n > 0) {
        if (n & 1) {
          d += b;
        }
        n >>>= 1;
        if (n > 0) {
          b += b;
        }
      }
      this.data = d;
      return this;
    };
    util.ByteStringBuffer.prototype.putBytes = function(bytes) {
      this.data += bytes;
      return this;
    };
    util.ByteStringBuffer.prototype.putString = function(str) {
      this.data += util.encodeUtf8(str);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt16 = function(i) {
      this.data += String.fromCharCode(i >> 8 & 255) + String.fromCharCode(i & 255);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt24 = function(i) {
      this.data += String.fromCharCode(i >> 16 & 255) + String.fromCharCode(i >> 8 & 255) + String.fromCharCode(i & 255);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt32 = function(i) {
      this.data += String.fromCharCode(i >> 24 & 255) + String.fromCharCode(i >> 16 & 255) + String.fromCharCode(i >> 8 & 255) + String.fromCharCode(i & 255);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt16Le = function(i) {
      this.data += String.fromCharCode(i & 255) + String.fromCharCode(i >> 8 & 255);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt24Le = function(i) {
      this.data += String.fromCharCode(i & 255) + String.fromCharCode(i >> 8 & 255) + String.fromCharCode(i >> 16 & 255);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt32Le = function(i) {
      this.data += String.fromCharCode(i & 255) + String.fromCharCode(i >> 8 & 255) + String.fromCharCode(i >> 16 & 255) + String.fromCharCode(i >> 24 & 255);
      return this;
    };
    util.ByteStringBuffer.prototype.putInt = function(i, n) {
      do {
        n -= 8;
        this.data += String.fromCharCode(i >> n & 255);
      } while (n > 0);
      return this;
    };
    util.ByteStringBuffer.prototype.putSignedInt = function(i, n) {
      if (i < 0) {
        i += 2 << n - 1;
      }
      return this.putInt(i, n);
    };
    util.ByteStringBuffer.prototype.putBuffer = function(buffer) {
      this.data += buffer.getBytes();
      return this;
    };
    util.ByteStringBuffer.prototype.getByte = function() {
      return this.data.charCodeAt(this.read++);
    };
    util.ByteStringBuffer.prototype.getInt16 = function() {
      var rval = this.data.charCodeAt(this.read) << 8 ^ this.data.charCodeAt(this.read + 1);
      this.read += 2;
      return rval;
    };
    util.ByteStringBuffer.prototype.getInt24 = function() {
      var rval = this.data.charCodeAt(this.read) << 16 ^ this.data.charCodeAt(this.read + 1) << 8 ^ this.data.charCodeAt(this.read + 2);
      this.read += 3;
      return rval;
    };
    util.ByteStringBuffer.prototype.getInt32 = function() {
      var rval = this.data.charCodeAt(this.read) << 24 ^ this.data.charCodeAt(this.read + 1) << 16 ^ this.data.charCodeAt(this.read + 2) << 8 ^ this.data.charCodeAt(this.read + 3);
      this.read += 4;
      return rval;
    };
    util.ByteStringBuffer.prototype.getInt16Le = function() {
      var rval = this.data.charCodeAt(this.read) ^ this.data.charCodeAt(this.read + 1) << 8;
      this.read += 2;
      return rval;
    };
    util.ByteStringBuffer.prototype.getInt24Le = function() {
      var rval = this.data.charCodeAt(this.read) ^ this.data.charCodeAt(this.read + 1) << 8 ^ this.data.charCodeAt(this.read + 2) << 16;
      this.read += 3;
      return rval;
    };
    util.ByteStringBuffer.prototype.getInt32Le = function() {
      var rval = this.data.charCodeAt(this.read) ^ this.data.charCodeAt(this.read + 1) << 8 ^ this.data.charCodeAt(this.read + 2) << 16 ^ this.data.charCodeAt(this.read + 3) << 24;
      this.read += 4;
      return rval;
    };
    util.ByteStringBuffer.prototype.getInt = function(n) {
      var rval = 0;
      do {
        rval = (rval << 8) + this.data.charCodeAt(this.read++);
        n -= 8;
      } while (n > 0);
      return rval;
    };
    util.ByteStringBuffer.prototype.getSignedInt = function(n) {
      var x = this.getInt(n);
      var max = 2 << n - 2;
      if (x >= max) {
        x -= max << 1;
      }
      return x;
    };
    util.ByteStringBuffer.prototype.getBytes = function(count) {
      var rval;
      if (count) {
        count = Math.min(this.length(), count);
        rval = this.data.slice(this.read, this.read + count);
        this.read += count;
      } else {
        if (count === 0) {
          rval = "";
        } else {
          rval = this.read === 0 ? this.data : this.data.slice(this.read);
          this.clear();
        }
      }
      return rval;
    };
    util.ByteStringBuffer.prototype.bytes = function(count) {
      return typeof count === "undefined" ? this.data.slice(this.read) : this.data.slice(this.read, this.read + count);
    };
    util.ByteStringBuffer.prototype.at = function(i) {
      return this.data.charCodeAt(this.read + i);
    };
    util.ByteStringBuffer.prototype.setAt = function(i, b) {
      this.data = this.data.substr(0, this.read + i) + String.fromCharCode(b) + this.data.substr(this.read + i + 1);
      return this;
    };
    util.ByteStringBuffer.prototype.last = function() {
      return this.data.charCodeAt(this.data.length - 1);
    };
    util.ByteStringBuffer.prototype.copy = function() {
      var c = util.createBuffer(this.data);
      c.read = this.read;
      return c;
    };
    util.ByteStringBuffer.prototype.compact = function() {
      if (this.read > 0) {
        this.data = this.data.slice(this.read);
        this.read = 0;
      }
      return this;
    };
    util.ByteStringBuffer.prototype.clear = function() {
      this.data = "";
      this.read = 0;
      return this;
    };
    util.ByteStringBuffer.prototype.truncate = function(count) {
      var len = Math.max(0, this.length() - count);
      this.data = this.data.substr(this.read, len);
      this.read = 0;
      return this;
    };
    util.ByteStringBuffer.prototype.toHex = function() {
      var rval = "";
      for (var i = this.read;i < this.data.length;++i) {
        var b = this.data.charCodeAt(i);
        if (b < 16) {
          rval += "0";
        }
        rval += b.toString(16);
      }
      return rval;
    };
    util.ByteStringBuffer.prototype.toString = function() {
      return util.decodeUtf8(this.bytes());
    };
    util.createBuffer = function(input, encoding) {
      encoding = encoding || "raw";
      if (input !== undefined && encoding === "utf8") {
        input = util.encodeUtf8(input);
      }
      return new util.ByteBuffer(input);
    };
    util.fillString = function(c, n) {
      var s = "";
      while (n > 0) {
        if (n & 1) {
          s += c;
        }
        n >>>= 1;
        if (n > 0) {
          c += c;
        }
      }
      return s;
    };
    util.encodeUtf8 = function(str) {
      return unescape(encodeURIComponent(str));
    };
  }
  var name = "util";
  if (typeof define !== "function") {
    if (typeof module === "object" && module.exports) {
      var nodeJS = true;
      define = function(ids, factory) {
        factory(require, module);
      };
    } else {
      if (typeof forge === "undefined") {
        forge = {};
      }
      return initModule(forge);
    }
  }
  var deps;
  var defineFunc = function(require, module) {
    module.exports = function(forge) {
      var mods = deps.map(function(dep) {
        return require(dep);
      }).concat(initModule);
      forge = forge || {};
      forge.defined = forge.defined || {};
      if (forge.defined[name]) {
        return forge[name];
      }
      forge.defined[name] = true;
      for (var i = 0;i < mods.length;++i) {
        mods[i](forge);
      }
      return forge[name];
    };
  };
  var tmpDefine = define;
  define = function(ids, factory) {
    deps = typeof ids === "string" ? factory.slice(2) : ids.slice(2);
    if (nodeJS) {
      //delete define;
      return tmpDefine.apply(null, Array.prototype.slice.call(arguments, 0));
    }
    define = tmpDefine;
    return define.apply(null, Array.prototype.slice.call(arguments, 0));
  };
  define(["require", "module"], function() {
    defineFunc.apply(null, Array.prototype.slice.call(arguments, 0));
  });
})();
