var DumbPipe = {recipients:{}, nextPipeID:0, open:function(type, message, recipient) {
  var pipeID = this.nextPipeID++;
  this.send({command:"open", type:type, pipeID:pipeID, message:message});
  this.recipients[pipeID] = recipient;
  var sender = function(message) {
    var envelope = {command:"message", pipeID:pipeID, message:message};
    this.send(envelope);
  }.bind(this);
  sender.pipeID = pipeID;
  return sender;
}, close:function(sender) {
  delete this.recipients[sender.pipeID];
  this.send({command:"close", pipeID:sender.pipeID});
}, sendQueue:[], isRunningSendQueue:false, send:function(envelope) {
  this.sendQueue.push(envelope);
  if (!this.isRunningSendQueue) {
    this.isRunningSendQueue = true;
    window.nextTickBeforeEvents(this.runSendQueue.bind(this));
  }
}, runSendQueue:function() {
  this.sendQueue.shift();
  //alert(JSON.stringify(this.sendQueue.shift()));
  if (this.sendQueue.length > 0) {
    window.nextTickBeforeEvents(this.runSendQueue.bind(this));
  } else {
    this.isRunningSendQueue = false;
  }
}, receiveMessage:function(event) {
  var envelope = event.data;
  if (typeof envelope !== "object" || !("pipeID" in envelope)) {
    return;
  }
  if (this.recipients[envelope.pipeID]) {
    try {
      this.recipients[envelope.pipeID](envelope.message);
    } catch (ex) {
      console.error(ex + "\n" + ex.stack);
    }
  } else {
    console.warn("nonexistent pipe " + envelope.pipeID + " received message " + JSON.stringify(envelope.message));
  }
}};
window.addEventListener("message", DumbPipe.receiveMessage.bind(DumbPipe), false);
if (window.parent !== window) {
  alert = function(message) {
    window.parent.DumbPipe.handleEvent({detail:{promptType:"alert", message:message}});
  };
  prompt = function(message) {
    var event = {detail:{promptType:"prompt", message:message, unblock:function() {
    }}};
    window.parent.DumbPipe.handleEvent(event);
    return event.detail.returnValue;
  };
}
