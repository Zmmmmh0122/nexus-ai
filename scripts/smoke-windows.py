'''Windows-only, optional end-to-end test. Requires the Python playwright package.'''
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright


def available_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def verify(page, root):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(12000)
    page.locator("main h1").wait_for()
    assert page.evaluate("typeof window.require === 'undefined' && !!window.nexus")
    session = page.evaluate("window.nexus.getSession()")
    assert session["health"]["app_version"] == "1.0.0"
    assert session["health"]["sqlite_wal"]
    assert page.evaluate("window.nexus.getSession()")["health"]["connected_ws_clients"] > 0
    for title in ["智枢总览", "用量分析", "智能体中心", "模型中心", "提示词库", "工作空间", "自动化中心", "系统设置"]:
        page.locator("aside").get_by_text(title, exact=True).click()
        page.locator("main h1").wait_for()
        print(title, page.locator("main h1").inner_text())
    config = page.evaluate("window.nexus.exportData()")
    assert config["format_version"] == 1 and config["settings"]["theme"] == "dark"
    page.get_by_text("晴空浅色", exact=True).click()
    page.locator('html:not(.dark)').wait_for(state='attached')
    sample = root / "restore.json"
    sample.write_text(json.dumps(config), encoding="utf8")
    page.locator("#configuration-file").set_input_files(sample)
    page.get_by_text("确认导入", exact=True).click()
    page.get_by_text("恢复完成。", exact=False).wait_for()
    page.locator('html.dark').wait_for(state='attached')
    page.get_by_text("清理历史记录", exact=True).click()
    page.get_by_text("取消", exact=True).click()
    assert not page.locator("dialog").is_visible()
    page.get_by_text("清理历史记录", exact=True).click()
    page.get_by_text("确认清理", exact=True).click()
    page.get_by_text("已清理 0 条已读通知", exact=False).wait_for()
    page.get_by_text("创建 SQLite 在线备份", exact=True).click()
    page.get_by_text("SQLite 在线备份已创建", exact=False).wait_for()
    backup = next((root / "data" / "backups").glob("*.sqlite"))
    assert backup.stat().st_size > 0
    assert not errors, errors
    print("PASS: sandbox, authenticated WebSocket, 8 views, restore, cleanup, backup", backup.stat().st_size)


def verify_bridge(page, executable, env):
    host = executable.parent / "resources/browser/NexusHost.exe"
    if not host.exists():
        assert executable.name.endswith("-Portable.exe")
        return
    origin = "chrome-extension://" + "a" * 32 + "/"

    def send(action, **options):
        body = json.dumps(dict(action=action, **options)).encode()
        with subprocess.Popen([str(host), origin], env=env, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW) as child:
            timeout = threading.Timer(12, child.kill)
            timeout.start()
            try:
                child.stdin.write(len(body).to_bytes(4, "little") + body)
                child.stdin.flush()
                size = int.from_bytes(child.stdout.read(4), "little")
                assert 0 < size < 1024 * 1024, (action, size)
                return json.loads(child.stdout.read(size))
            finally:
                child.stdin.close()
                child.wait(timeout=10)
                timeout.cancel()

    assert send("health")["paired"] is False
    pairing = send("request_pairing", payload=dict(kind="extension", name="Nexus Smoke", extension_origin=origin))
    page.get_by_text(pairing["code"], exact=True).wait_for()
    page.get_by_text("批准", exact=True).click()
    page.get_by_text("撤销", exact=True).wait_for()
    claimed = send("claim_pairing", pairing_id=pairing["pairing_id"])
    assert claimed["status"] == "approved" and "token" not in claimed
    assert send("health", browser="edge")["paired"] is False
    assert send("list_prompts", browser="edge")["error"] == "NOT_PAIRED"
    templates = send("list_prompts")["items"]
    assert templates and all(p["shared_with_extension"] for p in templates)
    page.get_by_text("撤销", exact=True).click()
    page.get_by_text("revoked", exact=True).wait_for()
    assert send("render_prompt", prompt_id=templates[0]["id"])["error"] == "PAIRING_REVOKED"
    assert send("health")["paired"] is False
    assert send("list_prompts")["error"] == "NOT_PAIRED"
    print("PASS: native framing, six-digit pairing, DPAPI, shared prompts, revocation")


def run(executable):
    with tempfile.TemporaryDirectory(prefix="nexus-ui-") as folder, sync_playwright() as playwright:
        root = Path(folder)
        port = available_port()
        env = os.environ.copy()
        for key in list(env):
            if key.startswith(("NEXUS_", "ELECTRON_")):
                env.pop(key)
        env.update(NEXUS_AI_DATA_DIR=str(root / "data"), NEXUS_AUTO_DISCOVER_LOCAL="0",
                   NEXUS_SERVICE_PORT=str(available_port()),
                   PATH=os.environ["SystemRoot"] + r"\System32;" + os.environ["SystemRoot"] + r"\System32\WindowsPowerShell\v1.0",
                   LOCALAPPDATA=str(root / "local"), APPDATA=str(root / "roaming"))
        url = f"http://127.0.0.1:{port}"
        proc = subprocess.Popen([str(executable), "--user-data-dir=" + str(root / "profile"),
                                 "--remote-debugging-address=127.0.0.1", f"--remote-debugging-port={port}"],
                                cwd=root, env=env, creationflags=subprocess.CREATE_NO_WINDOW)
        page = None
        try:
            for _ in range(240):
                try:
                    with urllib.request.urlopen(url + "/json/list", timeout=1) as response:
                        if any(t["type"] == "page" and "index.html" in t["url"] for t in json.load(response)):
                            break
                except OSError:
                    pass
                if proc.poll() is not None:
                    raise RuntimeError(f"Desktop exited early ({proc.returncode})")
                time.sleep(0.25)
            else:
                raise TimeoutError("Desktop did not open")
            browser = playwright.chromium.connect_over_cdp(url)
            page = next(p for p in browser.contexts[0].pages if "index.html" in p.url)
            verify(page, root)
            verify_bridge(page, executable, env)
        finally:
            if page and not page.is_closed():
                page.close()
            try:
                proc.wait(timeout=12)
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], check=False)
                proc.wait(timeout=5)
            discovery = root / "data/runtime/service-discovery.json"
            for _ in range(40):
                if not discovery.exists():
                    break
                time.sleep(0.1)
            assert not discovery.exists(), "Service did not shut down cleanly"


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve())
