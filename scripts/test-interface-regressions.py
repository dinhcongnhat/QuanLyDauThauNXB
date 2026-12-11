#!/usr/bin/env python3
"""Exercise actual menu links, legacy dates, and contractor previews in QA."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def authenticate(page, base, session):
    page.goto(base + '/login')
    page.evaluate('''session => {
      localStorage.setItem('token', session.access_token);
      localStorage.setItem('user', JSON.stringify(session.user));
    }''', session)


def check_navigation(page, base, routes, screenshots):
    page.goto(base + '/dashboard')
    for group, label, route in routes:
        link = page.get_by_role('link', name=label, exact=True)
        if group and not link.count():
            page.get_by_role('button', name=group).click()
        link.first.click()
        page.wait_for_url('**' + route)
        expect(page.locator('main h1').first).to_be_visible()
        sizes = page.locator('main').evaluate('''main => [...new Set(
          [...main.querySelectorAll('*')]
            .filter(e => e.getClientRects().length && [...e.childNodes].some(n =>
              n.nodeType === 3 && n.textContent.trim()))
            .map(e => getComputedStyle(e).fontSize)
        )]''')
        assert set(sizes) <= {'14px', '16px', '22px'}, (route, sizes)
        page.screenshot(path=screenshots / (route.split('/')[-1] + '.png'))
        print('PASS menu and font sizes', route, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', required=True)
    parser.add_argument('--session', type=Path, required=True)
    parser.add_argument('--operator-session', type=Path, help='Non-admin equipment workflow session')
    parser.add_argument('--bid-session', type=Path)
    parser.add_argument('--bid-title', default='TEST_BID_WON')
    parser.add_argument('--equipment-project', help='QA project with an approved budget and annex')
    parser.add_argument('--payment', help='QA payment that has an attached DOCX')
    parser.add_argument('--screenshots', type=Path, required=True)
    args = parser.parse_args()
    if (args.equipment_project or args.payment) and not args.operator_session:
        parser.error('--equipment-project and --payment require --operator-session')
    args.screenshots.mkdir(parents=True, exist_ok=True)
    admin_routes = [
        (None, 'Quản lý người dùng', '/dashboard/quan-ly/nguoi-dung'),
        (None, 'Quản lý phân quyền', '/dashboard/quan-ly/phan-quyen'),
        (None, 'Thư viện văn bản', '/dashboard/admin/thu-vien-van-ban'),
    ]
    operator_routes = [
        ('Thầu thiết bị', 'Lựa chọn nhà thầu', '/dashboard/lua-chon-nha-thau'),
        ('Thầu thiết bị', 'Thanh toán', '/dashboard/thanh-toan'),
        (None, 'Kho văn bản', '/dashboard/kho-van-ban'),
    ]
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={'width': 1280, 'height': 800})
        problems = []
        page.on('pageerror', lambda error: problems.append(str(error)))
        authenticate(page, args.base, json.loads(args.session.read_text()))
        check_navigation(page, args.base, admin_routes, args.screenshots)

        page.goto(args.base + '/dashboard/quan-ly/nguoi-dung')
        search = page.get_by_role('searchbox', name='Tìm người dùng')
        with page.expect_response(lambda response: '/api/users?' in response.url and 'q=khong-co-uid-qa' in response.url):
            search.fill('khong-co-uid-qa')
        expect(page.get_by_text('Không tìm thấy người dùng nào')).to_be_visible()
        assert not problems, problems
        print('PASS managed users server-side search', flush=True)

        search.clear()
        for column in ('Phòng ban', 'Chức vụ', 'Vai trò', 'Phê duyệt', 'Ngày tạo'):
            expect(page.get_by_role('columnheader', name=column, exact=True)).to_be_visible()
        actions = page.get_by_role('button', name='Thao tác với', exact=False).first
        name = actions.get_attribute('aria-label').removeprefix('Thao tác với ')
        actions.focus()
        page.keyboard.press('Enter')
        panel = page.locator('[popover]:popover-open')
        expect(panel.get_by_role('button', name='Chi tiết', exact=True)).to_be_visible()
        expect(panel.get_by_role('button', name='Sửa', exact=True)).to_be_visible()
        expect(panel.get_by_role('button', name='Đổi mật khẩu', exact=True)).to_be_visible()
        page.screenshot(path=args.screenshots / 'nguoi-dung-thao-tac.png')
        page.keyboard.press('Escape')
        expect(panel).to_have_count(0)
        actions.click()
        panel.get_by_role('button', name='Chi tiết', exact=True).click()
        expect(panel).to_have_count(0)
        expect(page.get_by_role('heading', name=name, exact=True)).to_be_visible()
        print('PASS restored user columns and keyboard-accessible actions', flush=True)

        page.set_viewport_size({'width': 390, 'height': 844})
        page.goto(args.base + '/dashboard/quan-ly/phan-quyen')
        expect(page.get_by_role('searchbox', name='Tìm người dùng')).to_be_visible()
        assert page.locator('main').evaluate('main => main.scrollWidth <= main.clientWidth + 1')
        page.screenshot(path=args.screenshots / 'phan-quyen-mobile.png')
        print('PASS narrow screen permissions layout', flush=True)

        if args.operator_session:
            page = browser.new_page(viewport={'width': 1280, 'height': 800})
            page.on('pageerror', lambda error: problems.append(str(error)))
            authenticate(page, args.base, json.loads(args.operator_session.read_text()))
            check_navigation(page, args.base, operator_routes, args.screenshots)
            dates = [
                {'id': 'legacy', 'data': {'tenDuAn': 'Ngày cũ', 'ngayBanHanh': '18/11/2026'}},
                {'id': 'invalid', 'data': {'tenDuAn': 'Ngày không hợp lệ', 'ngayBanHanh': '31/02/2026'}},
            ]
            page.route('**/api/contractor-selection/approved-qd*', lambda route: route.fulfill(json=dates))
            page.goto(args.base + '/dashboard/lua-chon-nha-thau')
            expect(page.get_by_text('18/11/2026', exact=False)).to_be_visible()
            expect(page.get_by_text('Ngày không hợp lệ', exact=True)).to_be_visible()
            assert not problems, problems
            print('PASS LCNT with legacy and invalid dates', flush=True)

        if args.equipment_project:
            page.set_viewport_size({'width': 1280, 'height': 800})
            page.goto(args.base + '/dashboard/mua-sam/thiet-bi/du-toan?project=' + args.equipment_project)
            row = page.get_by_role('row').filter(has_text='Quyết định phê duyệt dự toán').first
            menu = row.get_by_role('button', name='Thao tác với', exact=False)
            expect(menu).to_be_visible()
            expect(row.get_by_role('button')).to_have_count(1)
            menu.press('Enter')
            panel = page.locator('[popover]:popover-open')
            expect(panel.get_by_role('button', name='Tải bộ hồ sơ', exact=True)).to_be_visible()
            page.screenshot(path=args.screenshots / 'du-toan-thao-tac.png')
            page.keyboard.press('Escape')
            expect(panel).to_have_count(0)
            menu.click()
            downloads = []
            watch_download = lambda item: downloads.append(item)
            page.on('download', watch_download)
            panel.get_by_role('button', name='Xem phụ lục', exact=True).click()
            annex = page.get_by_role('dialog', name='Xem phụ lục khái toán')
            expect(annex.get_by_role('img', name='Phụ lục khái toán, trang 1')).to_be_visible(timeout=25000)
            page.screenshot(path=args.screenshots / 'phu-luc-khai-toan.png')
            assert not downloads
            page.remove_listener('download', watch_download)
            annex.get_by_role('button', name='Đóng', exact=True).click()
            menu.click()
            with page.expect_download() as saved:
                panel.get_by_role('button', name='Tải DOCX', exact=True).click()
            assert saved.value.path().stat().st_size > 0
            print('PASS budget menu, inline PDF annex and separate DOCX download', flush=True)

        if args.payment:
            page.set_viewport_size({'width': 1280, 'height': 800})
            page.goto(args.base + '/dashboard/thanh-toan/' + args.payment)
            page.wait_for_load_state('networkidle')
            downloads = []
            page.on('download', lambda download: downloads.append(download))
            page.get_by_role('button', name='Bảng tiến độ cung cấp', exact=False).first.click()
            page.get_by_role('button', name='Xem', exact=True).first.click()
            dialog = page.get_by_role('dialog', name='Xem trước tài liệu')
            expect(dialog.locator('iframe')).to_be_visible()
            expect(dialog.get_by_text('Đang mở tài liệu Word…')).to_be_hidden(timeout=60_000)
            expect(dialog.locator('iframe').content_frame.locator('#id_viewer')).to_be_attached(timeout=25_000)
            assert not downloads
            print('PASS payment DOCX preview, zero downloads', flush=True)

        if args.bid_session:
            page = browser.new_page()
            downloads = []
            page.on('download', lambda item: downloads.append(item))
            authenticate(page, args.base, json.loads(args.bid_session.read_text()))
            page.goto(args.base + '/dashboard/nha-thau/tham-du-dau-thau')
            expect(page.get_by_role('link', name='Tham dự đấu thầu', exact=True)).to_be_visible()
            page.get_by_text(args.bid_title, exact=True).first.click()
            page.get_by_role('button', name='Hồ sơ dự thầu (đính kèm)', exact=False).click()
            page.get_by_role('button', name='Xem trước', exact=True).first.click()
            dialog = page.get_by_role('dialog', name='Xem trước tài liệu')
            expect(dialog).to_be_visible()
            expect(dialog.get_by_text('Đang mở tài liệu Word…')).to_be_hidden(timeout=60_000)
            editor = dialog.locator('iframe')
            expect(editor).to_be_visible()
            expect(editor.content_frame.locator('#id_viewer')).to_be_attached(timeout=25_000)
            assert not downloads
            print('PASS contractor attachment opens real Office viewer, zero downloads', flush=True)
        browser.close()


if __name__ == '__main__':
    main()
