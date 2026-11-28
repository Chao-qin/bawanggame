;var JARStore = function() {
  var DATABASE = "JARStore";
  var VERSION = 2;
  var OBJECT_STORE_OLD = "files";
  var OBJECT_STORE_WITH_UNCOMPRESSED_LEN = "files_v2";
  var KEY_PATH = "jarName";
  var database;
  var jars = [];
  var jad;
  var upgrade = {"0to1":function(database, transaction, next) {
    database.createObjectStore(OBJECT_STORE_OLD, {keyPath:KEY_PATH});
    next();
  }, "1to2":function(database, transaction, next) {
    database.deleteObjectStore(OBJECT_STORE_OLD);
    database.createObjectStore(OBJECT_STORE_WITH_UNCOMPRESSED_LEN, {keyPath:KEY_PATH});
    next();
  }};
  var openDatabase = new Promise(function(resolve, reject) {
    var request = indexedDB.open(DATABASE, VERSION);
    request.onerror = function() {
      console.error("error opening database: " + request.error.name);
      reject(request.error.name);
    };
    request.onupgradeneeded = function(event) {
      var database = request.result;
      var transaction = request.transaction;
      var version = event.oldVersion;
      (function next() {
        if (version < event.newVersion) {
          upgrade[version + "to" + ++version](database, transaction, next);
        }
      })();
    };
    request.onsuccess = function() {
      database = request.result;
      resolve();
    };
  });

  function getjars()
  {
    return jars;
  }

  function getAll() {
    return openDatabase.then(function() {
      return new Promise(function(resolve, reject) {
        var transaction = database.transaction(OBJECT_STORE_WITH_UNCOMPRESSED_LEN, "readonly");
        var objectStore = transaction.objectStore(OBJECT_STORE_WITH_UNCOMPRESSED_LEN);
        var request = objectStore.getAll();
        request.onerror = function() {
          console.error("Error loading " + jarName + ": " + request.error.name);
          reject(request.error.name);
        };
        transaction.oncomplete = function() {
          if (request.result) { 
            resolve(request.result);
          } else {
            resolve(false);
          }
        };
      });
    });
  }

  function addBuiltIn(jarName, jarData,isBuiltIn) {
    if(isBuiltIn==undefined)
    {
      isBuiltIn=true;
    }
    var zip = new ZipFile(jarData, false);
    if(jarName!="java/classes.jar")
    {
      console.log(config)
      var jar = zip.directory;
      mffile = jar['META-INF/MANIFEST.MF'];
      
      mfdata=''
      switch(mffile.compression_method) {
        case 0:
          mfdata= mffile.compressed_data;
		  break;
        case 8:
          mfdata = inflate(mffile.compressed_data, mffile.uncompressed_len);
		  break;
      }
      mfdata=new TextDecoder('utf-8').decode(mfdata);
      console.log(mfdata);
      processJAD(mfdata);
      console.log(MIDP.manifest)
      var a=MIDP.manifest['MIDlet-1'];
      console.log(a)
      a=a.substr(a.lastIndexOf(',')+1).trim()
      config.midletClassName = a;
      console.log("load main class :",config.midletClassName);
    }
    jars.push([jarName, {directory:zip.directory, isBuiltIn:isBuiltIn}]);
  }

  function deleteJar(jarName)
  {
    return openDatabase.then(function() {
      return new Promise(function(resolve, reject) { 
        var transaction = database.transaction(OBJECT_STORE_WITH_UNCOMPRESSED_LEN, "readwrite");
        var objectStore = transaction.objectStore(OBJECT_STORE_WITH_UNCOMPRESSED_LEN);
        var request = objectStore.delete(jarName);
        request.onerror = function() { 
          reject(request.error.name);
        };
        transaction.oncomplete = function() { 
          resolve();
        };
      });
    });
  }

  function installJAR(jarName, jarData, jadData) {
    return openDatabase.then(function() {
      return new Promise(function(resolve, reject) {
        var zip = new ZipFile(jarData, true); 
        var transaction = database.transaction(OBJECT_STORE_WITH_UNCOMPRESSED_LEN, "readwrite");
        var objectStore = transaction.objectStore(OBJECT_STORE_WITH_UNCOMPRESSED_LEN);
        var request = objectStore.put({jarName:jarName, jar:zip.directory, jad:jadData || null});
        request.onerror = function() {
          console.error("Error installing " + jarName + ": " + request.error.name);
          reject(request.error.name);
        };
        transaction.oncomplete = function() {
          jars.push([jarName, {directory:zip.directory, isBuiltIn:false}]);
          jad = jadData;
          resolve();
        };
      });
    });
  }
  function loadJAR(jarName) {
    return openDatabase.then(function() {
      return new Promise(function(resolve, reject) {
        var transaction = database.transaction(OBJECT_STORE_WITH_UNCOMPRESSED_LEN, "readonly");
        var objectStore = transaction.objectStore(OBJECT_STORE_WITH_UNCOMPRESSED_LEN);
        var request = objectStore.get(jarName);
        request.onerror = function() {
          console.error("Error loading " + jarName + ": " + request.error.name);
          reject(request.error.name);
        };
        transaction.oncomplete = function() {
          if (request.result) {
            jars.push([jarName, {directory:request.result.jar, isBuiltIn:false}]);
            if (request.result.jad) {
              jad = request.result.jad;
            }
            resolve(request.result);
          } else {
            resolve(false);
          }
        };
      });
    });
  }

  function getJarFromName(name){
    for(var i=0;i<jars.length;i++){
      if(jars[i][0]==name){
        return jars[i][1];
      }
    }
  }

  function loadFileFromJAR(jarName, fileName, ignoreCase) {
    var jar = getJarFromName(jarName);
    if (!jar) {
      return null;
    }
    var entry = jar.directory[fileName];
    if (!entry && ignoreCase) {
      if (!jar.lowerNames) {
        jar.lowerNames = {};
        for (var name in jar.directory) {
          jar.lowerNames[name.toLowerCase()] = name;
        }
      }
      entry = jar.directory[jar.lowerNames[fileName.toLowerCase()]];
    }
    if (!entry) {
      return null;
    }
    var bytes;
    if (entry.compression_method === 0) {
      bytes = entry.compressed_data;
    } else {
      if (entry.compression_method === 8) {
        bytes = inflate(entry.compressed_data, entry.uncompressed_len);
      } else {
        return null;
      }
    }
    if (!jar.isBuiltIn && fileName.endsWith(".class")) {
      delete jar.directory[fileName];
    }
    return bytes;
  }
  function loadFile(fileName) {
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < jars.length; i++) {
        var data = loadFileFromJAR(jars[i][0], fileName, pass === 1 && !/\.class$/.test(fileName));
        if (data) {
          return data;
        }
      }
    }
  }
  function getJAD() {
    return jad;
  }
  function clear() {
    return openDatabase.then(function() {
      return new Promise(function(resolve, reject) {
        jars=[];
        var transaction = database.transaction(OBJECT_STORE_WITH_UNCOMPRESSED_LEN, "readwrite");
        var objectStore = transaction.objectStore(OBJECT_STORE_WITH_UNCOMPRESSED_LEN);
        var request = objectStore.clear();
        request.onerror = function() {
          console.error("Error clearing: " + request.error.name);
          reject(request.error.name);
        };
        request.onsuccess = function() {
          resolve();
        };
      });
    });
  }
  function deleteDatabase() {
    return new Promise(function(resolve, reject) {
      database = null;
      var request = indexedDB.deleteDatabase(DATABASE);
      request.onsuccess = resolve;
      request.onerror = function() {
        reject(request.error.name);
      };
    });
  }
  return {deleteJar:deleteJar,getjars:getjars,getAll:getAll,addBuiltIn:addBuiltIn, installJAR:installJAR, loadJAR:loadJAR, loadFileFromJAR:loadFileFromJAR, loadFile:loadFile, getJAD:getJAD, clear:clear, deleteDatabase:deleteDatabase};
}();
if (typeof module === "object") {
  module.exports.JARStore = JARStore;
}
