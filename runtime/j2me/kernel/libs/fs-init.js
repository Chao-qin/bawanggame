var initialDirs = ["/MemoryCard", "/Persistent", "/Phone", "/Phone/_my_downloads", "/Phone/_my_pictures", "/Phone/_my_videos", "/Phone/_my_recordings", "/Private"];
//var initialFiles = [{sourcePath:"certs/_main.ks", targetPath:"/_main.ks"}];
var initialFiles = [];
var initFS = (new Promise(function(resolve, reject) {
  fs.init(resolve);
})).then(function() {
  if (typeof config !== "undefined" && config.main === "com.ibm.tck.client.TestRunner") {
    initialDirs.push("/tcktestdir");
  }
  initialDirs.forEach(function(dir) {
    fs.mkdir(dir);
  });
}).then(function() {
  var filePromises = [];
  if (typeof config !== "undefined" && config.midletClassName == "RunTestsMIDlet") {
    //initialFiles.push({sourcePath:"certs/_test.ks", targetPath:"/_test.ks"});
  }
  initialFiles.forEach(function(file) {
    filePromises.push(new Promise(function(resolve, reject) {
      if (fs.exists(file.targetPath)) {
        resolve();
      } else {
        load(APP_BASE_DIR + file.sourcePath, "blob").then(function(data) {
          fs.create(file.targetPath, data);
          resolve();
        });
      }
    }));
  });
  return Promise.all(filePromises);
});
