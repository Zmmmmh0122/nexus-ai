// Nexus AI Manifest V3 Background Service Worker
// Communicates with the local Nexus Native Messaging Host only upon explicit user action.

const NATIVE_HOST_NAME = 'ai.nexus.local_host';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'UNTRUSTED_SENDER' });
    return false;
  }

  if (message.type === 'NEXUS_PING') {
    chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, { action: 'health' }, (response) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      sendResponse({ ok: true, data: response });
    });
    return true;
  }

  if (message.type === 'NEXUS_REQUEST_PAIRING') {
    const browserName = navigator.userAgent.includes('Edg/') ? 'Edge' : 'Chrome';
    chrome.runtime.sendNativeMessage(
      NATIVE_HOST_NAME,
      {
        action: 'request_pairing',
        payload: {
          kind: 'extension',
          name: `Nexus ${browserName} Extension`,
          browser: browserName,
          extension_origin: `chrome-extension://${chrome.runtime.id}`,
        },
      },
      (response) => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        sendResponse({ ok: true, data: response });
      },
    );
    return true;
  }

  return false;
});
