const NATIVE_HOST_NAME = 'ai.nexus.local_host';

const browser = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';

function callNative(payload, sendResponse) {
  chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, { ...payload, browser }, (response) => {
    if (chrome.runtime.lastError) {
      sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      return;
    }
    if (!response || response.error || (response.code && response.request_id)) {
      sendResponse({ ok: false, error: response?.error || response?.code || 'NO_RESPONSE' });
      return;
    }
    sendResponse({ ok: true, data: response });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'UNTRUSTED_SENDER' });
    return false;
  }

  if (message.type === 'NEXUS_PING') {
    callNative({ action: 'health' }, sendResponse);
    return true;
  }

  if (message.type === 'NEXUS_REQUEST_PAIRING') {
    const browserName = browser === 'edge' ? 'Edge' : 'Chrome';
    callNative(
      {
        action: 'request_pairing',
        payload: {
          kind: 'extension',
          name: `Nexus ${browserName} Extension`,
          browser: browserName,
          extension_origin: `chrome-extension://${chrome.runtime.id}`,
        },
      },
      sendResponse,
    );
    return true;
  }

  if (message.type === 'NEXUS_CLAIM_PAIRING') {
    callNative({ action: 'claim_pairing', pairing_id: message.pairing_id }, sendResponse);
    return true;
  }

  if (message.type === 'NEXUS_LIST_PROMPTS') {
    callNative({ action: 'list_prompts' }, sendResponse);
    return true;
  }

  if (message.type === 'NEXUS_RENDER_PROMPT') {
    callNative({ action: 'render_prompt', prompt_id: message.prompt_id, values: message.values }, sendResponse);
    return true;
  }

  if (message.type === 'NEXUS_SUBMIT_OBSERVATION') {
    callNative({ action: 'submit_observation', payload: message.payload }, sendResponse);
    return true;
  }

  return false;
});
