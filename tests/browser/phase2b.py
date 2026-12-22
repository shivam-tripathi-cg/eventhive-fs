#!/usr/bin/env python3
"""Browser checks for the sign-up / login / profile pages and the admin Users screen.

The real built sites run in Chromium. Supabase and Turnstile are replaced by small fakes, so nothing
touches a real database or sends an email. Run from the repo root:

  pip install playwright && playwright install chromium
  VITE_SUPABASE_URL=https://mock.supabase.test VITE_SUPABASE_ANON_KEY=mock VITE_TURNSTILE_SITE_KEY=mock npm run build
  python3 tests/browser/phase2b.py
"""
import base64
import json
import os
import subprocess
import sys
import time
from urllib.parse import parse_qs, unquote, urlparse

from playwright.sync_api import expect, sync_playwright

MOCK = 'https://mock.supabase.test'
WEB, ADMIN = 'http://localhost:4173', 'http://localhost:4174'
SHOTS = os.environ.get('SHOTS', '/tmp/shots')
os.makedirs(SHOTS, exist_ok=True)
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
    'access-control-expose-headers': '*',
}
TURNSTILE_JS = """
window.__widgets = 0;
window.turnstile = {
  render(el, o) { const n = ++window.__widgets; setTimeout(() => o.callback('tok-' + n), 30); return 'w' + n; },
  remove() {}
};
"""


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b'=').decode()


def make_jwt(uid, aal='aal1'):
    payload = {'sub': uid, 'aud': 'authenticated', 'role': 'authenticated', 'aal': aal, 'exp': int(time.time()) + 3600,
               'amr': [{'method': 'password', 'timestamp': int(time.time())}], 'session_id': 'sess-1'}
    return f"{b64({'alg': 'HS256', 'typ': 'JWT'})}.{b64(payload)}.sig"


def make_session(uid, email, aal='aal1'):
    return {'access_token': make_jwt(uid, aal), 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600,
            'refresh_token': 'refresh-' + uid, 'user': {'id': uid, 'aud': 'authenticated', 'role': 'authenticated', 'email': email,
                                                          'app_metadata': {}, 'user_metadata': {}, 'created_at': '2026-12-01T00:00:00Z'}}


class Mock:
    """Remembers what the browser asked for and answers like Supabase would."""

    def __init__(self):
        self.calls = []
        self.account_replies = {}
        self.users = {}
        self.profiles = {}
        self.accounts = []  # rows for the admin list
        self.corrections = []
        self.correction_error = None
        self.admin_access = {'is_staff': True, 'role': 'admin', 'is_active': True, 'aal2': True, 'permissions': ['users.manage']}
        self.settings = [
            {'key': 'brand_name', 'value': 'EventHive'}, {'key': 'university_name', 'value': 'Swaminarayan University'},
            {'key': 'tagline', 'value': 'Every campus event, one hive'}, {'key': 'support_email', 'value': 'support@eventhive-su.in'},
        ]

    def of(self, kind):
        return [c for c in self.calls if c['kind'] == kind]

    def account_calls(self, action=None):
        return [c['body'] for c in self.of('account') if action is None or c['body'].get('action') == action]

    def handle(self, route, request):
        url = urlparse(request.url)
        path, q = url.path, parse_qs(url.query)
        if request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=CORS)
        body = request.post_data_json if request.post_data else None
        accept = request.headers.get('accept', '')
        json_headers = {**CORS, 'content-type': 'application/json'}

        def reply(data, status=200):
            route.fulfill(status=status, headers=json_headers, body=json.dumps(data))

        def one_or_many(rows):
            if 'pgrst.object' in accept:
                if len(rows) == 1:
                    return reply(rows[0])
                return reply({'code': 'PGRST116', 'details': 'The result contains 0 rows', 'hint': None, 'message': 'JSON object requested'}, 406)
            return reply(rows)

        if path == '/rest/v1/site_settings':
            return reply(self.settings)
        if path == '/functions/v1/account':
            self.calls.append({'kind': 'account', 'body': body})
            queue = self.account_replies.get(body.get('action'), [])
            status, data = queue.pop(0) if queue else (200, {'ok': True})
            return reply(data, status)
        if path == '/auth/v1/token':
            self.calls.append({'kind': 'token', 'body': body, 'grant': q.get('grant_type')})
            if q.get('grant_type') == ['refresh_token']:
                return reply(make_session('u-refresh', 'x@x.test'))
            user = self.users.get(body.get('email'))
            if user and user.get('rate_limited'):
                return reply({'code': 429, 'error_code': 'over_request_rate_limit', 'msg': 'Request rate limit reached'}, 429)
            if user and user.get('banned') and user['password'] == body.get('password'):
                return reply({'code': 400, 'error_code': 'user_banned', 'msg': 'User is banned'}, 400)
            if not user or user['password'] != body.get('password'):
                return reply({'code': 400, 'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'}, 400)
            return reply(make_session(user['id'], body['email']))
        if path == '/auth/v1/user':
            if request.method == 'PUT':
                self.calls.append({'kind': 'update_user', 'body': body})
                return reply({'id': 'u-1', 'email': 'x@x.test', 'aud': 'authenticated'})
            return reply({'id': 'u-1', 'email': 'x@x.test', 'aud': 'authenticated'})
        if path == '/auth/v1/logout':
            self.calls.append({'kind': 'logout'})
            return route.fulfill(status=204, headers=CORS)
        if path == '/rest/v1/rpc/my_admin_access':
            return reply(self.admin_access)
        if path == '/rest/v1/rpc/set_account_blocked':
            self.calls.append({'kind': 'block', 'body': body})
            return route.fulfill(status=204, headers=CORS)
        if path == '/rest/v1/profiles':
            if request.method == 'PATCH':
                self.calls.append({'kind': 'patch_profile', 'body': body, 'url': request.url})
                return reply([{'user_id': 'g-1'}])
            self.calls.append({'kind': 'get_profiles', 'url': request.url})
            uid = (q.get('user_id') or [''])[0].replace('eq.', '')
            if uid:
                return one_or_many([self.profiles[uid]] if uid in self.profiles else [])
            return reply(self.accounts)
        if path == '/rest/v1/profile_correction_requests':
            if request.method == 'POST':
                if self.correction_error:
                    return reply({'code': 'P0001', 'message': self.correction_error, 'details': None, 'hint': None}, 400)
                self.calls.append({'kind': 'new_correction', 'body': body})
                self.corrections.insert(0, {'id': 'c-new', 'user_id': 'u-1', 'message': body['message'], 'status': 'open', 'created_at': '2026-12-21T10:00:00Z'})
                return route.fulfill(status=201, headers=CORS)
            if request.method == 'PATCH':
                self.calls.append({'kind': 'resolve', 'body': body, 'url': request.url})
                return reply([{'id': 'c-1'}])
            return reply(self.corrections)
        route.fulfill(status=404, headers=json_headers, body=json.dumps({'message': 'not mocked: ' + path}))


STUDENT = {'user_id': 'u-1', 'account_type': 'student', 'gr_number': '123456', 'full_name': 'Asha Patel', 'email': 'asha@example.com',
           'phone': '9876543210', 'date_of_birth': '2005-03-04', 'gender': 'female', 'program_name': 'B.Tech Computer Engineering',
           'department_name': 'Computer Engineering', 'is_active': True, 'blocked_at': None, 'created_at': '2026-12-01T00:00:00Z'}
GUEST = {**STUDENT, 'user_id': 'g-1', 'account_type': 'guest', 'gr_number': None, 'full_name': 'Ravi Shah', 'email': 'ravi@example.com',
         'program_name': None, 'department_name': None, 'phone': '+91 98765 43210', 'date_of_birth': '2000-05-06', 'gender': 'male'}

passed, failed = 0, []


def check(name, fn):
    global passed
    try:
        fn()
        passed += 1
        print(f'  ok   {name}')
    except Exception as e:  # noqa: BLE001 - report every failing check
        failed.append(name)
        print(f'  FAIL {name}\n       {(str(e).splitlines() or [repr(e)])[0][:300]}')


def new_page(browser, mock, base, viewport=None, seed=None, block_turnstile=False):
    ctx = browser.new_context(viewport=viewport or {'width': 1280, 'height': 900})
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://localhost') else r.abort())
    ctx.route(f'{MOCK}/**', mock.handle)
    if block_turnstile:
        ctx.route('https://challenges.cloudflare.com/**', lambda r: r.abort())
    else:
        ctx.route('https://challenges.cloudflare.com/**', lambda r: r.fulfill(status=200, content_type='application/javascript', body=TURNSTILE_JS))
    if seed:
        # Seed the saved login once per tab, so logging out really logs out.
        ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ sessionStorage.setItem('seeded', '1'); localStorage.setItem('sb-mock-auth-token', {json.dumps(json.dumps(seed))}); }}")
    page = ctx.new_page()
    page.set_default_timeout(8000)
    return page


def ready(page, name):
    btn = page.get_by_role('button', name=name)
    expect(btn).to_be_enabled()
    return btn


def run_web(browser):
    print('Website')

    def home():
        m = Mock(); p = new_page(browser, m, WEB)
        p.goto(WEB)
        expect(p.get_by_role('heading', name='EventHive')).to_be_visible()
        expect(p.get_by_text('Every campus event, one hive')).to_be_visible()
        expect(p.get_by_role('link', name='Log in')).to_be_visible()
        expect(p.get_by_text('support@eventhive-su.in')).to_be_visible()
        p.screenshot(path=f'{SHOTS}/web_home.png')
    check('home shows brand, tagline and support email from the database, and a Log in button', home)

    def student_signup():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['123456@students.eventhive-su.in'] = {'password': 'blue tiger jumps high', 'id': 'u-1'}
        m.profiles['u-1'] = STUDENT
        m.account_replies['signup-start'] = [(200, {'ok': True, 'email': 'a***@example.com', 'wait': 60})]
        p.goto(f'{WEB}/signup')
        p.get_by_label('GR number').fill('123 456')
        p.screenshot(path=f'{SHOTS}/web_signup.png')
        ready(p, 'Send code').click()
        expect(p.get_by_text('a***@example.com')).to_be_visible()
        expect(p.get_by_text('Send again in')).to_be_visible()
        start = m.account_calls('signup-start')[0]
        assert start['gr'] == '123456' and start['captcha'].startswith('tok-'), start
        # weak password is stopped in the browser, the server is not called
        p.locator('input[autocomplete="one-time-code"]').fill('123456')
        p.locator('input[autocomplete="new-password"]').nth(0).fill('password1234')
        p.locator('input[autocomplete="new-password"]').nth(1).fill('password1234')
        ready(p, 'Create account').click()
        expect(p.get_by_text('too easy to guess')).to_be_visible()
        assert not m.account_calls('signup-finish')
        # mismatch
        p.locator('input[autocomplete="new-password"]').nth(0).fill('blue tiger jumps high')
        p.locator('input[autocomplete="new-password"]').nth(1).fill('blue tiger jumps higher')
        ready(p, 'Create account').click()
        expect(p.get_by_text('do not match')).to_be_visible()
        assert not m.account_calls('signup-finish')
        # good
        p.locator('input[autocomplete="new-password"]').nth(1).fill('blue tiger jumps high')
        ready(p, 'Create account').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        fin = m.account_calls('signup-finish')[0]
        assert fin['gr'] == '123456' and fin['code'] == '123456' and fin['password'] == 'blue tiger jumps high' and fin['captcha'].startswith('tok-')
        assert fin['captcha'] != start['captcha'], 'a security token must not be reused'
        assert m.of('token')[0]['body']['email'] == '123456@students.eventhive-su.in'
        expect(p.get_by_text('Asha Patel').first).to_be_visible()
    check('student sign-up: code step, weak and mismatched passwords stopped, then account created and logged in', student_signup)

    def signup_errors():
        m = Mock(); p = new_page(browser, m, WEB)
        m.account_replies['signup-start'] = [
            (200, {'ok': False, 'code': 'not_found', 'message': 'This GR number is not in the university list yet.'}),
            (200, {'ok': False, 'code': 'claimed', 'message': 'An account already exists.'}),
            (429, {'ok': False, 'code': 'too_many', 'message': 'Too many attempts. Please wait a while and try again.'}),
        ]
        p.goto(f'{WEB}/signup')
        p.get_by_label('GR number').fill('999999')
        ready(p, 'Send code').click()
        expect(p.get_by_text('not in the university list')).to_be_visible()
        link = p.get_by_role('link', name='Ask the university to add you')
        assert '999999' in unquote(link.get_attribute('href')), link.get_attribute('href')
        ready(p, 'Send code').click()
        expect(p.get_by_role('link', name='reset your password')).to_be_visible()
        ready(p, 'Send code').click()
        expect(p.get_by_text('Too many attempts')).to_be_visible()
        p.get_by_label('GR number').fill('12345')
        ready(p, 'Send code').click()
        expect(p.get_by_text('exactly 6 digits')).to_be_visible()
    check('sign-up errors: not listed (with link), already registered, rate limited, bad GR', signup_errors)

    def verification():
        m = Mock(); p = new_page(browser, m, WEB)
        p.goto(f'{WEB}/request-verification?gr=777777')
        expect(p.get_by_label('GR number')).to_have_value('777777')
        p.get_by_label('Full name').fill('New Student')
        p.get_by_label('Email').fill('New@Example.com')
        ready(p, 'Send request').click()
        expect(p.get_by_text('Your request has been sent')).to_be_visible()
        body = m.account_calls('request-verification')[0]
        assert body['gr'] == '777777' and body['email'] == 'new@example.com' and body['fullName'] == 'New Student', body
    check('verification request: GR prefilled from the link, details sent', verification)

    def login_ok():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['123456@students.eventhive-su.in'] = {'password': 'blue tiger jumps high', 'id': 'u-1'}
        m.profiles['u-1'] = STUDENT
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill(' 123456 ')
        p.get_by_label('Password', exact=True).fill('blue tiger jumps high')
        p.screenshot(path=f'{SHOTS}/web_login.png')
        p.get_by_role('button', name='Log in').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        assert m.of('token')[0]['body']['email'] == '123456@students.eventhive-su.in'
        p.get_by_role('button', name='Account menu').click()
        expect(p.get_by_text('Asha Patel').first).to_be_visible()
    check('login with GR number uses the internal address and opens the profile', login_ok)

    def login_guest():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['ravi@example.com'] = {'password': 'blue tiger jumps high', 'id': 'g-1'}
        m.profiles['g-1'] = GUEST
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill('Ravi@Example.com')
        p.get_by_label('Password', exact=True).fill('blue tiger jumps high')
        p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text('Guest account')).to_be_visible()
        assert m.of('token')[0]['body']['email'] == 'ravi@example.com'
    check('guest logs in with email', login_guest)

    def login_errors():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['123456@students.eventhive-su.in'] = {'password': 'right password here', 'id': 'u-1'}
        m.users['222222@students.eventhive-su.in'] = {'password': 'right password here', 'id': 'u-2', 'banned': True}
        m.users['333333@students.eventhive-su.in'] = {'password': 'right password here', 'id': 'u-3', 'rate_limited': True}
        m.users['admin@example.com'] = {'password': 'right password here', 'id': 'admin-1'}
        p.goto(f'{WEB}/login')
        field, pw, go = p.get_by_label('GR number or email'), p.get_by_label('Password', exact=True), p.get_by_role('button', name='Log in')
        field.fill('123456'); pw.fill('wrong password here'); go.click()
        expect(p.get_by_text('incorrect')).to_be_visible()
        field.fill('222222'); pw.fill('right password here'); go.click()
        expect(p.get_by_text('has been disabled')).to_be_visible()
        field.fill('333333'); go.click()
        expect(p.get_by_text('Too many attempts from this network')).to_be_visible()
        field.fill('hello'); go.click()
        expect(p.get_by_text('Enter your 6-digit GR number')).to_be_visible()
        field.fill('admin@example.com'); go.click()
        expect(p.get_by_text('Admins sign in on the admin site')).to_be_visible()
        assert m.of('logout'), 'a login without a user profile must be signed out again'
        expect(p.get_by_role('heading', name='Welcome back')).to_be_visible()
    check('login errors: wrong password, disabled, rate limited, bad input, admin account refused', login_errors)

    def forgot():
        m = Mock(); p = new_page(browser, m, WEB)
        m.account_replies['reset-finish'] = [(200, {'ok': False, 'code': 'bad_code', 'message': 'That code is not valid. Check it, or request a new one.'}), (200, {'ok': True})]
        p.goto(f'{WEB}/forgot-password')
        p.get_by_label('GR number or email').fill('123456')
        ready(p, 'Send code').click()
        expect(p.get_by_text('If an account exists')).to_be_visible()
        assert m.account_calls('reset-start')[0]['identifier'] == '123456'
        p.locator('input[autocomplete="one-time-code"]').fill('654321')
        p.locator('input[autocomplete="new-password"]').nth(0).fill('blue tiger jumps high')
        p.locator('input[autocomplete="new-password"]').nth(1).fill('blue tiger jumps high')
        ready(p, 'Change password').click()
        expect(p.get_by_text('That code is not valid')).to_be_visible()
        ready(p, 'Change password').click()
        expect(p.get_by_text('Your password has been changed')).to_be_visible()
        expect(p.get_by_role('link', name='Log in').first).to_be_visible()
        assert len(m.account_calls('reset-finish')) == 2
    check('forgot password: code, wrong code message, then success', forgot)

    def guest_signup():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['ravi@example.com'] = {'password': 'blue tiger jumps high', 'id': 'g-1'}
        m.profiles['g-1'] = GUEST
        p.goto(f'{WEB}/guest-signup')
        p.screenshot(path=f'{SHOTS}/web_guest.png')
        p.get_by_label('Full name').fill('Ravi Shah')
        p.get_by_label('Email').fill('Ravi@Example.com')
        p.get_by_label('Phone number').fill('abc')
        p.get_by_label('Date of birth').fill('2000-05-06')
        p.get_by_label('Gender').select_option('male')
        ready(p, 'Send code').click()
        expect(p.get_by_text('Enter a valid phone number')).to_be_visible()
        assert not m.account_calls('guest-start')
        p.get_by_label('Phone number').fill('+91 98765 43210')
        ready(p, 'Send code').click()
        expect(p.get_by_text('a 6-digit code is on its way')).to_be_visible()
        sent = m.account_calls('guest-start')[0]
        assert sent['email'] == 'ravi@example.com' and sent['dateOfBirth'] == '2000-05-06' and sent['gender'] == 'male', sent
        p.locator('input[autocomplete="one-time-code"]').fill('111111')
        p.locator('input[autocomplete="new-password"]').nth(0).fill('blue tiger jumps high')
        p.locator('input[autocomplete="new-password"]').nth(1).fill('blue tiger jumps high')
        ready(p, 'Create account').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        fin = m.account_calls('guest-finish')[0]
        assert fin['code'] == '111111' and fin['fullName'] == 'Ravi Shah' and fin['password'] == 'blue tiger jumps high', fin
    check('guest sign-up: details checked, code step, account created', guest_signup)

    def profile():
        m = Mock()
        seed = make_session('u-1', '123456@students.eventhive-su.in')
        m.profiles['u-1'] = STUDENT
        m.users['123456@students.eventhive-su.in'] = {'password': 'old password here', 'id': 'u-1'}
        p = new_page(browser, m, WEB, seed=seed)
        p.goto(f'{WEB}/profile')
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        for text in ['Asha Patel', '123456', 'B.Tech Computer Engineering', 'Computer Engineering', 'asha@example.com', '4 March 2005', 'Female']:
            expect(p.get_by_text(text, exact=True).first).to_be_visible()
        # the details are plain text, not form fields
        assert p.locator('dl input, dl textarea, dl select').count() == 0
        p.screenshot(path=f'{SHOTS}/web_profile.png', full_page=True)
        # password change: current password is checked first
        cur, new, conf = p.locator('input[autocomplete="current-password"]'), p.locator('input[autocomplete="new-password"]').nth(0), p.locator('input[autocomplete="new-password"]').nth(1)
        cur.fill('wrong current'); new.fill('blue tiger jumps high'); conf.fill('blue tiger jumps high')
        p.get_by_role('button', name='Change password').click()
        expect(p.get_by_text('current password is not correct')).to_be_visible()
        assert not m.of('update_user')
        cur.fill('old password here')
        p.get_by_role('button', name='Change password').click()
        expect(p.get_by_text('Password changed')).to_be_visible()
        assert m.of('update_user')[0]['body']['password'] == 'blue tiger jumps high'
        # correction request
        box = p.get_by_label('What should be corrected?')
        box.fill('abc')
        p.get_by_role('button', name='Send request').click()
        expect(p.get_by_text('at least 5 characters')).to_be_visible()
        box.fill('My date of birth should be 5 March 2005')
        p.get_by_role('button', name='Send request').click()
        expect(p.get_by_text('My date of birth should be 5 March 2005')).to_be_visible()
        expect(p.get_by_text('Waiting')).to_be_visible()
        assert m.of('new_correction')[0]['body'] == {'message': 'My date of birth should be 5 March 2005'}
        m.correction_error = 'You already have 3 open requests. Please wait for the admin to reply.'
        box.fill('One more correction please')
        p.get_by_role('button', name='Send request').click()
        expect(p.get_by_text('You already have 3 open requests')).to_be_visible()
    check('profile: read-only details, password change checks the current one, correction requests', profile)

    def logout_and_guard():
        m = Mock()
        m.profiles['u-1'] = STUDENT
        p = new_page(browser, m, WEB, seed=make_session('u-1', '123456@students.eventhive-su.in'))
        p.goto(WEB)
        p.get_by_role('button', name='Account menu').click()
        p.get_by_role('button', name='Log out').click()
        expect(p.get_by_role('link', name='Log in')).to_be_visible()
        assert m.of('logout')
        p.goto(f'{WEB}/profile')
        expect(p.get_by_role('heading', name='Welcome back')).to_be_visible()
    check('log out works, and /profile sends a logged-out visitor to the login page', logout_and_guard)

    def captcha_blocked():
        m = Mock(); p = new_page(browser, m, WEB, block_turnstile=True)
        p.goto(f'{WEB}/signup')
        p.get_by_label('GR number').fill('123456')
        expect(p.get_by_text('security check could not load')).to_be_visible()
        expect(p.get_by_role('button', name='Send code')).to_be_disabled()
        assert not m.account_calls()
    check('if the security check cannot load, the button stays disabled and a clear message shows', captcha_blocked)

    def mobile():
        m = Mock(); p = new_page(browser, m, WEB, viewport={'width': 390, 'height': 800})
        for path in ['/', '/login', '/signup', '/guest-signup', '/forgot-password', '/request-verification']:
            p.goto(WEB + path)
            p.wait_for_load_state('networkidle')
            width = p.evaluate('document.documentElement.scrollWidth')
            assert width <= 390, f'{path} scrolls sideways ({width}px)'
        p.goto(f'{WEB}/signup')
        p.screenshot(path=f'{SHOTS}/web_signup_mobile.png', full_page=True)
        p.get_by_role('button', name='Toggle navigation menu').click()
        expect(p.get_by_role('link', name='Home').last).to_be_visible()
    check('phone width (390px): no sideways scrolling on any page, menu opens', mobile)


def run_admin(browser):
    print('Admin')
    seed = make_session('admin-1', 'admin@example.com', aal='aal2')
    accounts = [STUDENT, GUEST, {**STUDENT, 'user_id': 'u-9', 'full_name': 'Blocked Bhavin', 'gr_number': '654321', 'blocked_at': '2026-12-20T00:00:00Z'}]

    def users_screen():
        m = Mock(); m.accounts = accounts
        m.corrections = [{'id': 'c-1', 'user_id': 'g-1', 'message': 'My phone number changed', 'status': 'open', 'created_at': '2026-12-21T09:00:00Z'}]
        p = new_page(browser, m, ADMIN, seed=seed)
        p.goto(f'{ADMIN}/users')
        expect(p.get_by_role('heading', name='Users')).to_be_visible()
        expect(p.get_by_text('Asha Patel')).to_be_visible()
        expect(p.get_by_text('Blocked', exact=True)).to_be_visible()
        p.screenshot(path=f'{SHOTS}/admin_users.png')
        # search
        p.get_by_label('Search accounts').fill('asha')
        p.wait_for_timeout(700)
        assert any('asha' in c['url'] for c in m.of('get_profiles')), 'search term was not sent'
        p.get_by_label('Search accounts').fill('')
        # block
        row = p.locator('li', has_text='Asha Patel')
        row.get_by_role('button', name='Block').click()
        expect(p.get_by_role('dialog', name='Block this account?')).to_be_visible()
        p.get_by_role('button', name='Block account').click()
        expect(p.get_by_role('dialog')).to_have_count(0)
        assert m.of('block')[0]['body'] == {'p_user_id': 'u-1', 'p_blocked': True}, m.of('block')
        # unblock
        p.locator('li', has_text='Blocked Bhavin').get_by_role('button', name='Unblock').click()
        p.get_by_role('button', name='Unblock account').click()
        expect(p.get_by_role('dialog')).to_have_count(0)
        assert m.of('block')[1]['body'] == {'p_user_id': 'u-9', 'p_blocked': False}
        # students have no Edit button, guests do
        assert p.locator('li', has_text='Asha Patel').get_by_role('button', name='Edit').count() == 0
        p.locator('li', has_text='Ravi Shah').get_by_role('button', name='Edit').click()
        expect(p.get_by_label('Email')).to_be_disabled()
        p.get_by_label('Phone number').fill('12')
        p.get_by_role('button', name='Save').click()
        expect(p.get_by_text('Enter a valid phone number')).to_be_visible()
        assert not m.of('patch_profile')
        p.get_by_label('Phone number').fill('+91 99999 88888')
        p.get_by_label('Full name').fill('Ravi K Shah')
        p.get_by_role('button', name='Save').click()
        expect(p.get_by_role('dialog')).to_have_count(0)
        patch = m.of('patch_profile')[0]['body']
        assert patch['full_name'] == 'Ravi K Shah' and patch['phone'] == '+91 99999 88888' and 'email' not in patch and 'is_active' not in patch, patch
        # corrections
        p.get_by_role('tab', name='Correction requests').click()
        expect(p.get_by_text('My phone number changed')).to_be_visible()
        p.get_by_role('button', name='Mark resolved').click()
        assert m.of('resolve')[0]['body'] == {'status': 'resolved'}
    check('Users screen: search, block, unblock, guest edit (email locked, bad phone refused), resolve request', users_screen)

    def block_denied():
        m = Mock(); m.accounts = accounts
        p = new_page(browser, m, ADMIN, seed=seed)
        orig = m.handle

        def deny(route, request):
            if request.url.endswith('/rpc/set_account_blocked'):
                return route.fulfill(status=400, headers={**CORS, 'content-type': 'application/json'}, body=json.dumps({'code': 'P0001', 'message': 'Admin accounts are managed by the super admin.'}))
            return orig(route, request)
        p.context.route(f'{MOCK}/**', deny)
        p.goto(f'{ADMIN}/users')
        p.locator('li', has_text='Asha Patel').get_by_role('button', name='Block').click()
        p.get_by_role('button', name='Block account').click()
        expect(p.get_by_text('managed by the super admin')).to_be_visible()
    check('a refusal from the database is shown in plain words and the dialog stays open', block_denied)

    def no_permission():
        m = Mock(); m.admin_access = {**m.admin_access, 'permissions': ['students.manage']}
        p = new_page(browser, m, ADMIN, seed=seed)
        p.goto(f'{ADMIN}/')
        expect(p.get_by_role('link', name='Students')).to_be_visible()
        assert p.get_by_role('link', name='Users').count() == 0
        p.goto(f'{ADMIN}/users')
        expect(p.get_by_text('do not have permission to manage user accounts')).to_be_visible()
        assert not m.of('get_profiles'), 'no data should be requested without the permission'
    check('without the users permission: no menu item, no data requested, clear message', no_permission)


def main():
    servers = [subprocess.Popen(['npx', 'vite', 'preview', '--port', port, '--strictPort'], cwd=os.path.join(ROOT, 'apps', app), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
               for app, port in [('web', '4173'), ('admin', '4174')]]
    try:
        time.sleep(4)
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            run_web(browser)
            run_admin(browser)
            browser.close()
    finally:
        for s in servers:
            s.terminate()
    print(f'\n{passed} passed, {len(failed)} failed')
    if failed:
        print('Failed:', *failed, sep='\n  - ')
        sys.exit(1)


if __name__ == '__main__':
    main()
