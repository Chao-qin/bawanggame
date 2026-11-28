;

if (!Map.prototype.clear) {
  Map.prototype.clear = function() {

    for (var i = 0; i < this.length; i++) {  
      this.delete(this[i][0]);  
    }
  };
}
if (!Map.prototype.forEach) {
  Map.prototype.forEach = function(callback, thisArg) {
    for (var i = 0; i < this.length; i++) {  
      var keyVal=this[i];
      callback.call(thisArg || null, keyVal[1], keyVal[0], this);
    }
  };
}
