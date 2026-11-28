"""Run against a fresh build. Requires the Python Playwright package and browsers."""
import argparse
import functools
import json
import shutil
import subprocess
import sys
import tempfile
import threading
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/school/quizflow/"
WIDTHS = [320, 375, 390, 430, 768, 1440]


class Site(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith(PREFIX):
            self.send_error(404)
            return
        self.path = "/" + self.path[len(PREFIX):]
        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # The browser cancelled this request during navigation.

    def log_message(self, *_):
        pass


@contextmanager
def serve(directory):
    handler = functools.partial(Site, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}{PREFIX}"
        finally:
            server.shutdown()
            thread.join()


def context(browser, engine, width):
    height = 900 if width >= 768 else 844
    # WinCairo scales the host viewport by the Windows display DPI. Calibrate
    # against actual CSS pixels and enable touch independently of that port's
    # fixed-layout mobile emulation. Chromium uses mobile emulation directly.
    windows_webkit = engine == "webkit" and sys.platform == "win32"
    ctx = browser.new_context(viewport={"width": width, "height": height},
                              is_mobile=width <= 430 and not windows_webkit,
                              has_touch=width <= 430, reduced_motion="reduce", locale="ru-RU")
    if windows_webkit:
        probe = ctx.new_page()
        ratio = width / probe.evaluate("visualViewport.width")
        probe.close()
        ctx.on("page", lambda page: page.set_viewport_size(
            {"width": round(width * ratio), "height": round(height * ratio)}))
    return ctx


def layout(page, width):
    actual = page.evaluate("""() => {
      const root = document.documentElement;
      const nodes = [...document.querySelectorAll('a,button,select,input,summary')];
      const targets = nodes.filter(e => !e.disabled && !e.matches('.skip') && e.checkVisibility?.() !== false)
        .map(e => e.closest('label') || e).filter(e => e.getClientRects().length);
      const small = [], overlaps = [];
      function clipped(e,r) {
        let top=r.top, bottom=r.bottom, left=r.left, right=r.right;
        for (let p=e.parentElement; p; p=p.parentElement) {
          if (!/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflow)) continue;
          const a=p.getBoundingClientRect();
          top=Math.max(top,a.top); bottom=Math.min(bottom,a.bottom);
          left=Math.max(left,a.left); right=Math.min(right,a.right);
        }
        return {top,bottom,left,right};
      }
      const boxes = [...new Set(targets)].map(e => [e, e.getBoundingClientRect()]).filter(([,r]) => r.width && r.height);
      for (let i = 0; i < boxes.length; i++) {
        const [a,r] = boxes[i];
        if (r.width < 43.5 || r.height < 43.5) small.push([a.textContent.trim().slice(0,36), r.width, r.height]);
        const ar=clipped(a,r);
        for (const [b,s] of boxes.slice(i+1)) {
          if (a.contains(b) || b.contains(a) || !!a.closest('dialog') !== !!b.closest('dialog')) continue;
          const br=clipped(b,s);
          if (Math.min(ar.right,br.right)-Math.max(ar.left,br.left)>2 && Math.min(ar.bottom,br.bottom)-Math.max(ar.top,br.top)>2)
            overlaps.push([a.textContent.trim().slice(0,24),b.textContent.trim().slice(0,24)]);
        }
      }
      return {width:root.clientWidth, scroll:root.scrollWidth, small, overlaps};
    }""")
    assert abs(actual["width"] - width) <= 1, (width, actual)
    assert actual["scroll"] <= actual["width"] + 1, (width, actual)
    assert not actual["small"] and not actual["overlaps"], (width, actual)


def visit_nav(page, name):
    if page.locator("#menu").is_visible():
        page.locator("#menu").click()
    page.get_by_role("link", name=name, exact=True).filter(visible=True).click()
    expect(page.locator("main h1")).to_have_text("Библиотека тестов" if name == "Библиотека" else name)


def state(page):
    return page.evaluate("""() => JSON.parse(localStorage.getItem(
      Object.keys(localStorage).find(k => k.endsWith(':attempt:python-basics'))))""")


def run_viewport(browser, engine, width, url, catalog):
    ctx = context(browser, engine, width)
    errors, requests = [], []
    try:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.on("response", lambda res: errors.append(f"{res.status} {res.url}") if res.status >= 400 else None)
        page.on("request", lambda req: requests.append(urlsplit(req.url).path))
        page.goto(url, wait_until="networkidle")
        expect(page.locator("html")).to_have_attribute("lang", "kk")
        page.get_by_role("button", name="РУС", exact=True).click()
        expect(page.locator(".quiz-card")).to_have_count(len(catalog))
        if width <= 430:
            # WinCairo touch coordinates do not account for host display scaling.
            press = "click" if engine == "webkit" and sys.platform == "win32" else "tap"
            getattr(page.locator("#menu"), press)()
            drawer = page.locator(".menu-dialog[open]")
            expect(drawer.locator(".side-progress")).to_be_visible()
            box = drawer.bounding_box()
            assert abs(box["x"]) <= 1 and box["width"] < width
            getattr(drawer.locator(".dialog-head button"), press)()
            expect(drawer).to_have_count(0)
        assert not any("/data/" in path for path in requests)
        assert not any(path.endswith("/player.js") for path in requests)
        assert all(path.startswith(PREFIX) for path in requests)
        layout(page, width)
        expect(page.locator(".page-intro > p")).to_have_count(0)
        expect(page.locator(".featured .feature-desc")).to_contain_text(catalog[0]["description"])
        page.keyboard.press("/")
        search = page.get_by_role("searchbox")
        expect(search).to_be_focused()
        search.fill("grammar")
        expect(page.locator(".quiz-card h3")).to_have_text("English Grammar")
        search.fill("nothing-to-find")
        page.get_by_role("button", name="Сбросить фильтры").click()
        page.locator("[aria-controls=catalog-subjects]").click()
        page.get_by_role("button", name="Математика", exact=True).click()
        expect(page.locator(".quiz-card h3")).to_have_text("Алгебра и уравнения")
        page.get_by_role("button", name="Физика", exact=True).click()
        expect(page.locator(".quiz-card h3")).to_have_text("Основы механики")
        page.get_by_role("button", name="Все предметы").click()
        page.locator(".quiz-card").first.locator(".bookmark").click()
        visit_nav(page, "Избранное")
        expect(page.locator(".quiz-card h3")).to_have_text("Основы Python")
        visit_nav(page, "Библиотека")
        page.get_by_role("link", name="Начать тест", exact=True).click()
        expect(page.locator(".question")).to_have_count(1)
        expect(page.get_by_role("button", name="Назад", exact=True)).to_be_disabled()
        assert len([path for path in requests if "/data/" in path]) == 1
        layout(page, width)
        page.get_by_role("radio", name="input()", exact=True).check()
        page.get_by_role("radio", name="print()", exact=True).check()
        page.get_by_role("button", name="ҚАЗ", exact=True).click()
        expect(page.get_by_role("radio", name="print()", exact=True)).to_be_checked()
        layout(page, width)
        page.get_by_role("button", name="РУС", exact=True).click()
        page.get_by_role("button", name="Далее", exact=True).click()
        page.get_by_role("checkbox", name="True", exact=True).check()
        page.get_by_role("checkbox", name="False", exact=True).check()
        page.get_by_role("checkbox", name="False", exact=True).uncheck()
        expect(page.locator(".progress-line strong")).to_have_text("2 из 12")
        page.get_by_role("button", name="Scroll", exact=True).click()
        expect(page.locator(".question")).to_have_count(12)
        expect(page.get_by_role("radio", name="print()", exact=True)).to_be_checked()
        page.reload()
        expect(page.locator(".question")).to_have_count(12)
        requests_after_reload = len([path for path in requests if "/data/" in path])
        expect(page.get_by_role("checkbox", name="True", exact=True).first).to_be_checked()
        page.get_by_role("button", name="Focus", exact=True).click()
        expect(page.locator(".question")).to_have_count(1)
        if not page.locator(".numbers").is_visible():
            page.locator(".navigator summary").click()
        page.get_by_role("button", name="Вопрос 3, без ответа", exact=True).click()
        page.get_by_role("button", name="Далее", exact=True).click()
        assert "skipped" in page.locator(".number").nth(2).get_attribute("class")
        page.get_by_role("button", name="Назад", exact=True).click()
        expect(page.locator(".current-count")).to_have_text("Вопрос 3 из 12")
        page.get_by_role("button", name="Завершить тест", exact=True).click()
        expect(page.get_by_role("dialog")).to_contain_text("10 вопросов")
        page.get_by_role("button", name="Вернуться к тесту").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        page.get_by_role("button", name="Завершить тест", exact=True).click()
        page.get_by_role("dialog").get_by_role("button", name="Завершить", exact=True).click()
        expect(page.locator(".score-ring")).to_have_text("8%")
        assert page.locator(".result-numbers strong").all_text_contents()[:3] == ["1","1","10"]
        assert state(page)["elapsed"] > 0
        page.get_by_role("button", name="ҚАЗ", exact=True).click()
        expect(page.locator(".review-head h2")).to_have_text("Жауаптарды талдау")
        page.get_by_role("button", name="РУС", exact=True).click()
        layout(page, width)
        expect(page.locator(".review-card")).to_have_count(11)
        page.get_by_role("button", name="Все ответы").click()
        expect(page.locator(".review-card")).to_have_count(12)
        expect(page.locator(".correct-line").first).to_contain_text("print()")
        page.get_by_role("button", name="Повторить ошибки").click()
        expect(page.locator(".current-count")).to_have_text("Вопрос 1 из 11")
        assert "output" not in state(page)["order"]
        page.get_by_role("button", name="Завершить тест", exact=True).click()
        page.get_by_role("dialog").get_by_role("button", name="Завершить", exact=True).click()
        page.get_by_role("button", name="Пройти заново").click()
        expect(page.locator(".progress-line strong")).to_have_text("0 из 12")
        assert len([path for path in requests if "/data/" in path]) == requests_after_reload
        visit_nav(page, "Мой прогресс")
        expect(page.locator(".quiz-card .card-action")).to_have_text("Продолжить")
        assert not errors, errors
    finally:
        ctx.close()


def extra_cases(browser, engine, url, catalog, directory):
    ctx = context(browser, engine, 390)
    try:
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(url, wait_until="networkidle")
        expect(page.locator("html")).to_have_attribute("lang", "kk")
        page.get_by_role("button", name="РУС", exact=True).click()
        page.locator("#menu").click()
        page.get_by_role("button", name="Настройки", exact=True).click()
        page.get_by_role("checkbox", name="Перемешивать вопросы").check()
        page.get_by_role("checkbox", name="Перемешивать варианты").check()
        page.get_by_role("button", name="Сохранить").click()
        # Fix randomness in this isolated context to make the shuffle assertion deterministic.
        page.evaluate("Math.random = () => 0")
        page.get_by_role("link", name="Начать тест", exact=True).click()
        page.locator(".answer").first.click()
        a = state(page)
        assert a["order"][0] != "output" and a["options"]["output"] != [0,1,2,3]
        page.reload()
        expect(page.locator(".question")).to_have_count(1)
        restored = state(page)
        assert all(a[k] == restored[k] for k in ("order", "options", "answers", "current", "mode"))

        old = next(e for e in catalog if e["id"] == "python-basics")
        updated = {**old, "revision": "b" * 20}
        updated["url"] = f"data/{old['id']}.{updated['revision']}.json"
        data = json.loads((directory / old["url"]).read_text(encoding="utf-8"))
        data["revision"] = updated["revision"]
        data["questions"][0]["text"] = "<b>Новый текст</b>"
        page.route("**/catalog.json", lambda route: route.fulfill(json=[updated]))
        page.route("**/" + updated["url"], lambda route: route.fulfill(json=data))
        page.reload()
        expect(page.get_by_role("heading", name="Тест обновлён")).to_be_visible()
        page.get_by_role("button", name="Начать заново").click()
        expect(page.locator(".progress-line strong")).to_have_text("0 из 12")
        page.get_by_role("button", name="Scroll", exact=True).click()
        expect(page.get_by_text("<b>Новый текст</b>", exact=True)).to_be_visible()
        expect(page.locator(".question-text b")).to_have_count(0)
        page.goto(url + "#/absent")
        page.get_by_role("link", name="В библиотеку", exact=True).click()
        page.reload()
        page.route("**/" + updated["url"], lambda route: route.fulfill(status=503))
        page.locator(".hero-btn").click()
        expect(page.get_by_text("Не удалось загрузить тест", exact=True)).to_be_visible()
        page.unroute("**/" + updated["url"])
        page.route("**/" + updated["url"], lambda route: route.fulfill(json=data))
        page.get_by_role("button", name="Повторить", exact=True).click()
        expect(page.locator(".question")).to_have_count(12)
        assert not errors, errors
    finally:
        ctx.close()

    ctx = context(browser, engine, 375)
    try:
        ctx.add_init_script("""Object.defineProperty(window, 'localStorage', {
          get() { throw new DOMException('disabled','SecurityError'); }
        });""")
        page = ctx.new_page()
        page.route("**/catalog.json", lambda route: route.fulfill(status=503))
        page.goto(url)
        page.get_by_role("button", name="РУС", exact=True).click()
        expect(page.get_by_text("Не удалось загрузить библиотеку", exact=True)).to_be_visible()
        page.unroute("**/catalog.json")
        page.route("**/catalog.json", lambda route: route.fulfill(json=[]))
        page.get_by_role("button", name="Повторить", exact=True).click()
        expect(page.get_by_text("Библиотека пока пуста", exact=True)).to_be_visible()
        page.unroute("**/catalog.json")
        page.reload()
        page.get_by_role("button", name="РУС", exact=True).click()
        expect(page.locator("#device")).to_have_text("Сохранение недоступно")
        page.locator(".hero-btn").click()
        page.locator(".answer").first.click()
        visit_nav(page, "Библиотека")
        page.locator(".hero-btn").click()
        expect(page.locator(".progress-line strong")).to_have_text("1 из 12")
    finally:
        ctx.close()


def links_and_new_file(browser, engine, url, catalog):
    ctx = context(browser, engine, 768)
    try:
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("response", lambda res: errors.append(res.url) if res.status >= 400 else None)
        page.goto(url, wait_until="networkidle")
        expect(page.locator("html")).to_have_attribute("lang", "kk")
        page.get_by_role("button", name="РУС", exact=True).click()
        for entry in catalog:
            href = "#/test/" + entry["id"]
            title = page.locator(f'.title-link[href="{href}"]')
            expect(page.locator(f'.card-action[href="{href}"]')).to_have_count(1)
            title.click()
            expect(page.locator("main h1")).to_have_text(entry["title"])
            expect(page.locator(".number")).to_have_count(entry["count"])
            page.locator(".return-link").click()
            expect(page.locator(".quiz-card")).to_have_count(len(catalog))
        assert not errors, errors
    finally:
        ctx.close()

    with tempfile.TemporaryDirectory(prefix="quizflow-publish-") as folder:
        root = Path(folder)
        shutil.copytree(ROOT / "web", root / "web")
        shutil.copytree(ROOT / "scripts", root / "scripts")
        sources = root / "tests" / "new" / "nested"
        sources.mkdir(parents=True)
        command = ["node", "scripts/build.mjs"]
        subprocess.run(command, cwd=root, check=True, capture_output=True)
        with serve(root / "dist") as fixture:
            ctx = context(browser, engine, 320)
            try:
                page = ctx.new_page()
                page.goto(fixture)
                page.get_by_role("button", name="РУС", exact=True).click()
                expect(page.get_by_text("Библиотека пока пуста", exact=True)).to_be_visible()
                text = ("@title: Цвета\n@subject: Новый предмет\n@translation-group: colors\n@exam-date: 2026-12-15\n"
                        "@language: ru\n@version: 1\n---\n? Выберите синий\n+ Синий\n- Красный\n"
                        "? Выберите два цвета\n+ Белый\n- Круглый\n+ Зелёный\n")
                (sources / "цвета.quiz.txt").write_bytes(b"\xef\xbb\xbf" + text.replace("\n", "\r\n").encode())
                subprocess.run(command, cwd=root, check=True, capture_output=True)
                page.reload()
                expect(page.locator(".quiz-card h3")).to_have_text("Цвета")
                expect(page.locator(".card-meta")).to_contain_text("2 вопроса")
                expect(page.locator(".card-desc, .feature-desc, .page-intro > p")).to_have_count(0)
                expect(page.locator(".exam-info")).to_have_count(2)
                expect(page.locator(".exam-info time, .quiz-card .subject-label")).to_have_count(0)
                page.locator("[aria-controls=catalog-subjects]").click()
                page.get_by_role("button", name="Новый предмет").click()
                page.locator(".card-action").click()
                page.get_by_role("radio", name="Синий").check()
                page.get_by_role("button", name="Далее", exact=True).click()
                page.get_by_role("checkbox", name="Белый").check()
                page.get_by_role("checkbox", name="Зелёный").check()
                page.get_by_role("button", name="Завершить", exact=True).click()
                expect(page.locator(".score-ring")).to_have_text("100%")
                expect(page.get_by_role("button", name="Повторить ошибки")).to_have_count(0)
                (sources / "broken.quiz.txt").write_text("@title: Broken\n???", encoding="utf-8")
                bad = subprocess.run(command, cwd=root, capture_output=True, encoding="utf-8")
                assert bad.returncode != 0 and "broken.quiz.txt:2:" in bad.stderr, bad.stderr
                page.reload()
                expect(page.locator(".score-ring")).to_have_text("100%")
                (sources / "broken.quiz.txt").unlink()
                kazakh = ("@id: colors-kk\n@title: Түстер\n@subject: Түстер\n@description: Авторлық сипаттама\n"
                          "@translation-group: colors\n@exam-date: 2026-12-15\n@language: kk\n@version: 1\n"
                          "---\n? Түсті таңдаңыз\n+ Көк\n- Дөңгелек")
                (sources / "kk.quiz.txt").write_text(kazakh, encoding="utf-8")
                subprocess.run(command, cwd=root, check=True, capture_output=True)
                page.goto(fixture)
                expect(page.locator(".quiz-card")).to_have_count(1)
                expect(page.locator(".quiz-card h3")).to_have_text("Цвета")
                page.get_by_role("button", name="ҚАЗ", exact=True).click()
                expect(page.locator(".quiz-card h3")).to_have_text("Түстер")
                expect(page.locator(".card-desc")).to_have_text("Авторлық сипаттама")
                page.get_by_role("button", name="РУС", exact=True).click()
                page.locator(".version-control").select_option("colors-kk")
                page.locator(".card-action").click()
                expect(page.locator(".question-text")).to_have_text("Түсті таңдаңыз")
            finally:
                ctx.close()


@contextmanager
def browser_fixture():
    with tempfile.TemporaryDirectory(prefix="quizflow-browser-") as folder:
        root = Path(folder)
        for name in ("scripts", "web"):
            shutil.copytree(ROOT / name, root / name)
        shutil.copytree(ROOT / "checks" / "fixtures", root / "tests")
        subprocess.run(["node", "scripts/build.mjs"], cwd=root, check=True)
        yield root / "dist"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", choices=["chromium","webkit","both"], default="both")
    args = parser.parse_args()
    names = ["chromium","webkit"] if args.engine == "both" else [args.engine]
    with browser_fixture() as directory, serve(directory) as url, sync_playwright() as p:
        catalog = json.loads((directory / "catalog.json").read_text(encoding="utf-8"))
        for name in names:
            browser = getattr(p, name).launch()
            try:
                for width in WIDTHS:
                    run_viewport(browser, name, width, url, catalog)
                    print(f"{name} {width} px - OK", flush=True)
                extra_cases(browser, name, url, catalog, directory)
                print(f"{name} - shuffle, update, network, storage - OK", flush=True)
                links_and_new_file(browser, name, url, catalog)
                print(f"{name} - all catalog links, new file and failed build - OK", flush=True)
            finally:
                browser.close()


if __name__ == "__main__":
    main()
