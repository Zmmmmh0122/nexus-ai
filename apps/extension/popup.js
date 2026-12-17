const statusEl = document.getElementById('status');
const detailEl = document.getElementById('status-detail');
const pairBtn = document.getElementById('pair-btn');
const pairCodeEl = document.getElementById('pair-code');
const claimBtn = document.getElementById('claim-btn');
const promptSection = document.getElementById('prompt-section');
const promptSelect = document.getElementById('prompt-select');
const varsBox = document.getElementById('vars-box');
const previewBox = document.getElementById('preview-box');
const insertBtn = document.getElementById('insert-btn');
const observeSection = document.getElementById('observe-section');
const observeBtn = document.getElementById('observe-btn');

let currentPairingId = null;
let sharedPrompts = [];

// Switching to the desktop closes a browser action popup. Keep only the
// short-lived pairing request in session storage, never the claimed token.
function displayPairing(pairing) {
  currentPairingId = pairing.pairing_id;
  pairCodeEl.style.display = 'block';
  pairCodeEl.textContent = pairing.code;
  claimBtn.style.display = 'block';
  detailEl.textContent = '请在桌面端「系统设置」核对并批准此 6 位验证码，再回来完成绑定。';
}

function renderSelectedPromptUI() {
  const p = sharedPrompts.find((item) => item.id === promptSelect.value);
  varsBox.innerHTML = '';
  if (!p) return;
  previewBox.value = p.content;

  for (const v of p.variables || []) {
    const inp = document.createElement('input');
    inp.placeholder = `填写 {{${v}}}...`;
    inp.dataset.varName = v;
    inp.addEventListener('input', updateRenderedPreview);
    varsBox.appendChild(inp);
  }
}

function updateRenderedPreview() {
  const p = sharedPrompts.find((item) => item.id === promptSelect.value);
  if (!p) return;
  let text = p.content;
  const inputs = varsBox.querySelectorAll('input');
  inputs.forEach((inp) => {
    const key = inp.dataset.varName;
    if (inp.value) {
      text = text.split(`{{${key}}}`).join(inp.value);
    }
  });
  previewBox.value = text;
}

function showError(res) {
  if (['NOT_PAIRED', 'PAIRING_REVOKED'].includes(res?.error)) {
    sharedPrompts = [];
    promptSection.hidden = true;
    promptSection.style.display = observeSection.style.display = 'none';
    promptSelect.replaceChildren();
    varsBox.replaceChildren();
    previewBox.value = '';
    pairBtn.style.display = 'block';
    statusEl.textContent = '在线未配对';
    detailEl.textContent = '授权已失效，请重新配对。';
  } else {
    detailEl.textContent = '操作失败。请检查桌面端、模板共享权限和当前网页。';
  }
}

function loadSharedPrompts() {
  chrome.runtime.sendMessage({ type: 'NEXUS_LIST_PROMPTS' }, (res) => {
    if (res && res.ok && res.data && Array.isArray(res.data.items)) {
      sharedPrompts = res.data.items;
      promptSection.hidden = false;
      promptSection.style.display = 'block';
      if (observeSection) observeSection.style.display = 'block';
      pairBtn.style.display = 'none';
      promptSelect.innerHTML = '';
      sharedPrompts.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.shortcut ? p.shortcut + ' · ' : ''}${p.title} (v${p.latest_version})`;
        promptSelect.appendChild(opt);
      });
      renderSelectedPromptUI();
    } else showError(res);
  });
}

promptSelect.addEventListener('change', renderSelectedPromptUI);

chrome.runtime.sendMessage({ type: 'NEXUS_PING' }, (res) => {
  if (res && res.ok && res.data?.status === 'healthy') {
    statusEl.textContent = res.data.paired ? '已配对' : '在线未配对';
    statusEl.style.color = '#34d399';
    detailEl.textContent = res.data.paired
      ? '已连接本地智枢服务，仅读取您明确共享的提示词模板。'
      : '请点击下方按钮与桌面端配对。';
    if (res.data.paired) {
      loadSharedPrompts();
    } else {
      chrome.storage.session.get('pendingPairing').then(({ pendingPairing }) => {
        if (pendingPairing && Date.parse(pendingPairing.expires_at) > Date.now()) displayPairing(pendingPairing);
      });
    }
  } else {
    statusEl.textContent = '未连接桥';
    statusEl.style.color = '#fbbf24';
    detailEl.textContent = '尚未注册 Native Messaging Host 或本地服务未启动。';
  }
});

pairBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'NEXUS_REQUEST_PAIRING' }, (res) => {
    if (res && res.ok && res.data && res.data.code) {
      const { pairing_id, code, expires_at } = res.data;
      const pendingPairing = { pairing_id, code, expires_at };
      void chrome.storage.session.set({ pendingPairing });
      displayPairing(pendingPairing);
    } else showError(res);
  });
});

claimBtn.addEventListener('click', () => {
  if (!currentPairingId) return;
  chrome.runtime.sendMessage({ type: 'NEXUS_CLAIM_PAIRING', pairing_id: currentPairingId }, (res) => {
    if (res && res.ok && res.data && res.data.status === 'approved' && res.data.client_id) {
      void chrome.storage.session.remove('pendingPairing');
      pairCodeEl.style.display = 'none';
      claimBtn.style.display = 'none';
      statusEl.textContent = '已配对';
      detailEl.textContent = '已连接桌面端，仅显示共享模板。';
      loadSharedPrompts();
    } else {
      detailEl.textContent = '尚未检测到批准，请先在桌面端点击批准。';
    }
  });
});

insertBtn.addEventListener('click', async () => {
  const p = sharedPrompts.find((item) => item.id === promptSelect.value);
  if (!p) return;
  const values = {};
  varsBox.querySelectorAll('input').forEach((inp) => {
    values[inp.dataset.varName] = inp.value;
  });

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return showError();
    const res = await chrome.runtime.sendMessage({ type: 'NEXUS_RENDER_PROMPT', prompt_id: p.id, values });
    if (!res?.ok || typeof res.data?.rendered !== 'string') return showError(res);
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [res.data.rendered],
      func: (text) => {
        const el = [...document.querySelectorAll('textarea:not(:disabled):not(:read-only), [contenteditable="true"]')]
          .find((item) => item.getClientRects().length && getComputedStyle(item).visibility === 'visible');
        if (!el) return false;
        el.focus();
        if (el instanceof HTMLTextAreaElement) {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
        } else {
          el.textContent = text;
        }
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        return true;
      },
    });
    detailEl.textContent = result ? '已插入输入框，未发送。' : '当前页面未找到可编辑的聊天输入框。';
  } catch {
    showError();
  }
});

observeBtn.addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith('https://')) return showError();
    const origin = new URL(tab.url).origin;
    const [{ result: percent }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const matches = [...document.body.innerText.matchAll(/(?<![\d.-])(\d{1,3}(?:\.\d+)?)\s*%/g)];
        if (matches.length !== 1 || Number(matches[0][1]) > 100) return null;
        return Number(matches[0][1]);
      },
    });
    if (percent === null) {
      detailEl.textContent = '页面未显示唯一有效的百分比，未同步。';
      return;
    }
    if (!confirm(origin + ' 显示的 ' + percent + '% 是否为已用额度？若为剩余额度或其他数据，请取消。')) return;
    const res = await chrome.runtime.sendMessage({
      type: 'NEXUS_SUBMIT_OBSERVATION',
      payload: { page_url: origin, percent_used: percent },
    });
    if (!res?.ok || res.data?.measurement !== 'observed') return showError(res);
    detailEl.textContent = '已同步可见额度：已用 ' + percent + '%（网页观测值）';
  } catch {
    showError();
  }
});
