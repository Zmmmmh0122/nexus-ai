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

function loadSharedPrompts() {
  chrome.runtime.sendMessage({ type: 'NEXUS_LIST_PROMPTS' }, (res) => {
    if (res && res.ok && res.data && Array.isArray(res.data.items)) {
      sharedPrompts = res.data.items;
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
    }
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
    }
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

  chrome.runtime.sendMessage({ type: 'NEXUS_RENDER_PROMPT', prompt_id: p.id, values }, async (res) => {
    const textToInsert = (res && res.ok && res.data && res.data.rendered) || previewBox.value;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return;

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [textToInsert],
      func: (text) => {
        const el =
          document.querySelector('textarea') ||
          document.querySelector('[contenteditable="true"]');
        if (!el) {
          alert('当前页面未找到可插入的聊天输入框');
          return;
        }
        el.focus();
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          el.value = text;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          el.textContent = text;
          el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        }
      },
    });
  });
});

if (observeBtn) {
  observeBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url) return;

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const visibleText = document.body ? document.body.innerText : '';
        const pctMatch = visibleText.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
        return {
          title: document.title,
          percent: pctMatch ? Math.min(100, Number(pctMatch[1])) : null,
        };
      },
    });

    const extracted = results && results[0] && results[0].result;
    if (!extracted || extracted.percent === null) {
      detailEl.textContent = '当前页面未找到可见的百分比额度数字。';
      return;
    }

    chrome.runtime.sendMessage(
      {
        type: 'NEXUS_SUBMIT_OBSERVATION',
        payload: {
          page_url: tab.url,
          quota_scope: extracted.title.slice(0, 60) || '网页可见额度',
          percent_used: extracted.percent,
        },
      },
      (res) => {
        if (res && res.ok) {
          detailEl.textContent = `已同步可见额度：已用 ${extracted.percent}%（标记为网页观测值）`;
        }
      },
    );
  });
}
