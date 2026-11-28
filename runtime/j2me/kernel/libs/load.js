function load(file, responseType) {
  // The React host starts the big downloads (java/classes.jar) before the runtime scripts run, so they overlap the
  // script downloads instead of starting after them. A failed prefetch falls back to a normal request, which then
  // reports the error.
  var prefetched = window.__XIAOCHAO_PREFETCH__ && window.__XIAOCHAO_PREFETCH__[file];
  if (prefetched && responseType === "arraybuffer") {
    delete window.__XIAOCHAO_PREFETCH__[file];
    return prefetched.catch(function() {
      return requestFile(file, responseType);
    });
  }
  return requestFile(file, responseType);
}
function requestFile(file, responseType) {
  var progressBar = document.getElementById('download-bar');
  return new Promise(function(resolve, reject) {
    var xhr = new XMLHttpRequest({mozSystem:true});
    xhr.addEventListener("progress", function(event) {
      if (event.lengthComputable && progressBar) {
          var percentage = Math.round((event.loaded * 100) / event.total); 
          progressBar.value = percentage; 
      }
    }, false);
    xhr.open("GET", file, true);
    xhr.responseType = responseType;
    xhr.onload = function() {
      if (xhr.status && (xhr.status < 200 || xhr.status > 299)) {
        reject(new Error(file + ": HTTP " + xhr.status));
        return;
      }
      resolve(xhr.response);
    };
    xhr.onerror = function() {
      reject(new Error(file + ": network error"));
    };
    xhr.send(null);
  });
}
function loadWithProgress(file, responseType, successCb, failureCb, progressCb, length) {
  var xhr = new XMLHttpRequest({mozSystem:true});
  xhr.open("GET", file, true);
  xhr.responseType = responseType;
  if (progressCb) {
    xhr.onprogress = function(e) {
      if (e.lengthComputable) {
        progressCb(e.loaded / e.total * 100);
      } else {
        if (length) {
          progressCb(e.loaded / length * 100);
        }
      }
    };
  }
  xhr.onload = function() {
    if (xhr.status === 200) {
      successCb(xhr.response);
    } else {
      failureCb();
    }
  };
  xhr.onerror = function(event) {
    failureCb();
  };
  xhr.send(null);
}
function loadScript(path) {
  return new Promise(function(resolve, reject) {
    var element = document.createElement("script");
    element.setAttribute("type", "text/javascript");
    element.setAttribute("src", path);
    document.getElementsByTagName("head")[0].appendChild(element);
    element.onload = resolve;
  });
}
