const statusEl = document.getElementById('status');
const detailEl = document.getElementById('status-detail');
const pairBtn = document.getElementById('pair-btn');
const pairCodeEl = document.getElementById('pair-code');

chrome.runtime.sendMessage({ type: 'NEXUS_PING' }, (res) => {
  if (res && res.ok) {
    statusEl.textContent = '已连接';
    statusEl.style.color = '#34d399';
    detailEl.textContent = 'Native Messaging 桥与本地服务通信正常。';
  } else {
    statusEl.textContent = '未连接桥';
    statusEl.style.color = '#fbbf24';
    detailEl.textContent =
      '尚未注册本地 Native Messaging Host 或服务未启动。可在桌面端设置页查看诊断信息。';
  }
});

pairBtn.addEventListener('click', () => {
  pairBtn.disabled = true;
  pairBtn.textContent = '正在请求配对...';
  chrome.runtime.sendMessage({ type: 'NEXUS_REQUEST_PAIRING' }, (res) => {
    pairBtn.disabled = false;
    pairBtn.textContent = '发起桌面端配对';
    if (res && res.ok && res.data && res.data.code) {
      pairCodeEl.style.display = 'block';
      pairCodeEl.textContent = res.data.code;
      detailEl.textContent = '请在 Nexus AI 桌面端「系统设置」核对此 6 位配对码并批准。';
    } else {
      detailEl.textContent = `配对请求未送达：${(res && res.error) || '请先启动本地服务并注册 Native Host'}`;
    }
  });
});
