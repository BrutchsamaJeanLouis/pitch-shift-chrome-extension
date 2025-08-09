var _audioCtx = null;
var _jungle = null;
var _previousPlaybackRate = 1;
var _previousPitch = 0;

var transpose = false;

let videoConnected = false;

function getAudioContext() {
  if (!_audioCtx) {
    _audioCtx = new AudioContext();
    // Crucial for autoplay policy: Resume context on user gesture
    document.body.addEventListener('click', () => {
      if (_audioCtx && _audioCtx.state === 'suspended') {
        _audioCtx.resume().then(() => {
          console.log('AudioContext resumed successfully');
        }).catch(e => {
          console.error('Failed to resume AudioContext:', e);
        });
      }
    }, { once: true }); // Use { once: true } to only attach the listener once
  }
  return _audioCtx;
}

function getJungle() {
  if (!_jungle) {
    const audioCtx = getAudioContext();
    _jungle = new Jungle(audioCtx);
    _jungle.output.connect(audioCtx.destination);
  }
  return _jungle;
}

const outputNodeMap = new Map();

function getOutputNode(video) {
  let outputNode = outputNodeMap.get(video);

  if (outputNode === undefined) {
    const audioCtx = getAudioContext();
    // It's good practice to ensure the context is running before creating nodes
    // Though resume() will handle initial suspension, trying to create nodes
    // on a suspended context generally works, but it's good for clarity.
    outputNode = {
      outputNode: audioCtx.createMediaElementSource(video),
      destinationConnected: false,
      pitchShifterConnected: false,
    };
    outputNodeMap.set(video, outputNode);
  }

  return outputNode;
}

function connectVideo(video) {
  const nodeData = getOutputNode(video);
  const audioCtx = getAudioContext(); // Ensure context is ready to use

  // Attempt to resume AudioContext just before connecting/playing,
  // in case the initial click listener wasn't triggered directly.
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().then(() => {
      console.log('AudioContext resumed from connectVideo');
      _performConnection(video, nodeData);
    }).catch(e => {
      console.error('Failed to resume AudioContext from connectVideo:', e);
    });
  } else {
    _performConnection(video, nodeData);
  }
}

// Helper function to encapsulate connection logic after AudioContext is resumed
function _performConnection(video, nodeData) {
  const audioCtx = getAudioContext();
  const outputNode = nodeData.outputNode;
  const jungle = getJungle();

  if (!nodeData.pitchShifterConnected) {
    outputNode.connect(jungle.input);
    nodeData.pitchShifterConnected = true;
  }

  if (nodeData.destinationConnected) {
    outputNode.disconnect(audioCtx.destination);
    nodeData.destinationConnected = false;
  }

  jungle.setPitchOffset(_previousPitch, transpose);
  video.playbackRate = _previousPlaybackRate;
  videoConnected = true;
}


function disconnectVideo(video) {
  const audioCtx = getAudioContext();
  
  var jungle = getJungle();

  const nodeData = getOutputNode(video);

  const outputNode = nodeData.outputNode;

  if (nodeData.pitchShifterConnected) {
    outputNode.disconnect(jungle.input);
    nodeData.pitchShifterConnected = false;
  }

  if (!nodeData.destinationConnected) {
    outputNode.connect(audioCtx.destination);
    nodeData.destinationConnected = true;
  }

  video.playbackRate = 1;
}


const videoListeners = new Map();

function disconnectAllVideos() {
  outputNodeMap.forEach((_nodeData, video) => {
    disconnectVideo(video);
  });

  videoListeners.forEach((listener, video) => {
    video.removeEventListener('playing', listener);
  });
  videoConnected = false;
  // Clean up AudioContext if no videos are connected and it's not needed
  if (_audioCtx && _audioCtx.state !== 'closed') {
    _audioCtx.close().then(() => {
        console.log('AudioContext closed.');
        _audioCtx = null;
        _jungle = null; // Also clear Jungle instance as it's tied to the context
    }).catch(e => {
        console.error('Failed to close AudioContext:', e);
    });
  }
}

_observer = null;

/**
 * @param {HTMLVideoElement} newVideoEl
 */
const changeVideo = (newVideoEl) => {
  connectVideo(newVideoEl)
}


/**
 * @param {HTMLVideoElement} video
 */
const isVideoPlaying = video => !!(video.currentTime > 0 && !video.paused && !video.ended && video.readyState > 2);


/**
 * @param {HTMLVideoElement} listenVideoEl
 */

const listenForPlay = (listenVideoEl) => {
  const listener = videoListeners.get(listenVideoEl);
  if (listener === undefined) {
    const listenerCallback = () => {
      changeVideo(listenVideoEl);
    };
    listenVideoEl.addEventListener('playing', listenerCallback);
    videoListeners.set(listenVideoEl, listenerCallback);
  }

  if (isVideoPlaying(listenVideoEl)) {
    changeVideo(listenVideoEl);
  }
}

function initVideoObservers() {
  // Ensure we don't attach multiple observers if called multiple times
  if (_observer) {
    _observer.disconnect();
  }

  _observer = new MutationObserver(function(mutations) {
    mutations.forEach(function(mutation) {
      if (mutation.addedNodes !== undefined && mutation.addedNodes !== null) {
        for (var i = 0; i < mutation.addedNodes.length; ++i) {
          var newVideoEl = mutation.addedNodes[i];
          // Dom has changed so try and get the video element again.
          if (!(newVideoEl instanceof HTMLVideoElement)) {
            if (newVideoEl.querySelectorAll !== undefined) {
              newVideoEl.querySelectorAll('video').forEach((v) => {
                listenForPlay(v);
              });
            }
            // Important: if it's not a video element itself, we've processed its children.
            // No need to return here, continue checking other added nodes in the mutation.
          } else {
            listenForPlay(newVideoEl);
          }
        }
      }
    });
  });

  var observerConfig = {
    childList: true,
    subtree: true,
  };

  var targetNode = document.body;
  _observer.observe(targetNode, observerConfig);

  // Try get the video element.
  document.querySelectorAll('video').forEach((v) => {
    if (v instanceof HTMLVideoElement) {
      listenForPlay(v);
    }
  });
}

// Listen for messages from the extension's background script or popup
chrome.runtime.onMessage.addListener(function(request, _sender, sendResponse) {
  console.log('Message received in content script:', request); // CRITICAL: See what messages arrive
  // if (request.pitch !== undefined && request.pitch !== null) {
  //   _previousPitch = request.pitch;
  //   console.log('Pitch received and setting:', request.pitch); // Confirm pitch value is read
  //   if (videoConnected) { // Ensure video is connected before trying to apply
  //       getJungle().setPitchOffset(request.pitch, transpose);
  //   }
  // }
  
  // Always return true for asynchronous responses
  let handled = false; 

  if (request.type === 'get') {
    response = {};
    response.playbackRate = _previousPlaybackRate;
    response.pitch = _previousPitch;
    response.enabled = videoConnected;
    response.transpose = transpose;
    sendResponse(response);
    handled = true;
  }

  if (request.enabled !== undefined && request.enabled !== null) {
    if (request.enabled) {
      initVideoObservers();
      // Resume AudioContext when extension is enabled, if it's suspended
      const audioCtx = getAudioContext();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().then(() => {
          console.log('AudioContext resumed due to extension enable');
        }).catch(e => {
          console.error('Failed to resume AudioContext on enable:', e);
        });
      }
    } else if (!request.enabled && videoConnected) {
      if (_observer !== undefined && _observer !== null) {
        _observer.disconnect();
        _observer = null;
      }
      disconnectAllVideos();
    }
    handled = true;
  }

  if (request.transpose !== undefined && request.transpose !== null) {
    transpose = request.transpose;
    // Apply pitch offset immediately if connected
    if (videoConnected) {
        getJungle().setPitchOffset(_previousPitch, transpose);
    }
    handled = true;
  }

  if (request.pitch !== undefined && request.pitch !== null) {
    _previousPitch = request.pitch;
    // Apply pitch offset immediately if connected
    if (videoConnected) {
        getJungle().setPitchOffset(request.pitch, transpose);
    }
    handled = true;
  }

  if (request.playbackRate !== undefined && request.playbackRate !== null) {
    _previousPlaybackRate = request.playbackRate;
    outputNodeMap.forEach((_nodeData, video) => {
      video.playbackRate = request.playbackRate;
    });
    handled = true;
  }

  // If you send an asynchronous response, you *must* return true from the listener.
  // Otherwise, Chrome will assume you're not sending a response and close the message channel.
  return handled; 
});