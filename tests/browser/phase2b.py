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
import re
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


PROGRAM_ID = '11111111-1111-4111-8111-111111111111'
MBA_ID = '22222222-2222-4222-8222-222222222222'


class Mock:
    """Remembers what the browser asked for and answers like Supabase would."""

    def __init__(self):
        self.calls = []
        self.account_replies = {}
        self.users = {}
        self.profiles = {}
        self.accounts = []  # rows for the admin list
        self.corrections = []
        self.programs = [{'id': PROGRAM_ID, 'name': 'B.Tech Computer Engineering', 'sort': 1, 'is_active': True}, {'id': MBA_ID, 'name': 'MBA', 'sort': 2, 'is_active': True}]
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
        if path == '/rest/v1/programs':
            return reply(self.programs)
        if path == '/rest/v1/rpc/remove_unlisted_account':
            self.calls.append({'kind': 'remove_unlisted', 'body': body})
            return route.fulfill(status=204, headers=CORS)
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


STUDENT = {'user_id': 'u-1', 'account_type': 'student', 'registry_id': 'r-1', 'gr_number': '123456', 'full_name': 'Asha Patel', 'email': 'asha@example.com',
           'phone': '9876543210', 'date_of_birth': '2005-03-04', 'gender': 'female', 'program_name': 'B.Tech Computer Engineering',
           'is_active': True, 'blocked_at': None, 'created_at': '2026-12-01T00:00:00Z'}
GUEST = {**STUDENT, 'user_id': 'g-1', 'account_type': 'guest', 'registry_id': None, 'gr_number': None, 'full_name': 'Ravi Shah', 'email': 'ravi@example.com',
         'program_name': None, 'phone': '+91 98765 43210', 'date_of_birth': '2000-05-06', 'gender': 'male'}
UNLISTED = {**STUDENT, 'user_id': 'u-5', 'registry_id': None, 'gr_number': '555555', 'full_name': 'Priya Shah', 'email': 'priya@example.com', 'program_name': 'MBA',
            'date_of_birth': '2004-02-03'}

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
    pw = 'blue tiger jumps high'

    def fill_passwords(p, a=pw, b=pw):
        p.locator('input[autocomplete="one-time-code"]').fill('123456')
        p.locator('input[autocomplete="new-password"]').nth(0).fill(a)
        p.locator('input[autocomplete="new-password"]').nth(1).fill(b)

    def home():
        m = Mock(); p = new_page(browser, m, WEB)
        p.goto(WEB)
        expect(p.get_by_role('heading', name='EventHive')).to_be_visible()
        expect(p.get_by_text('Every campus event, one hive')).to_be_visible()
        expect(p.get_by_role('link', name='Log in')).to_be_visible()
        expect(p.get_by_text('support@eventhive-su.in')).to_be_visible()
        p.screenshot(path=f'{SHOTS}/web_home.png')
    check('home shows brand, tagline and support email from the database, and a Log in button', home)

    def login_account():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['123456@students.eventhive-su.in'] = {'password': pw, 'id': 'u-1'}
        m.profiles['u-1'] = STUDENT
        m.account_replies['gr-check'] = [(200, {'ok': True, 'status': 'account'})]
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill(' 123456 ')
        p.screenshot(path=f'{SHOTS}/web_login.png')
        ready(p, 'Continue').click()
        expect(p.get_by_text('GR number 123456')).to_be_visible()
        p.get_by_label('Password', exact=True).fill(pw)
        p.screenshot(path=f'{SHOTS}/web_login_password.png')
        p.get_by_role('button', name='Log in').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        check_call = m.account_calls('gr-check')[0]
        assert check_call['gr'] == '123456' and check_call['captcha'].startswith('tok-'), check_call
        assert m.of('token')[0]['body']['email'] == '123456@students.eventhive-su.in'
        p.get_by_role('button', name='Account menu').click()
        expect(p.get_by_text('Asha Patel').first).to_be_visible()
    check('login: GR is checked first, an existing account then asks for the password and opens the profile', login_account)

    def login_on_list():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['123456@students.eventhive-su.in'] = {'password': pw, 'id': 'u-1'}
        m.profiles['u-1'] = STUDENT
        m.account_replies['gr-check'] = [(200, {'ok': True, 'status': 'signup', 'email': 'a***@example.com', 'wait': 60})]
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill('123456')
        ready(p, 'Continue').click()
        expect(p.get_by_text('a***@example.com')).to_be_visible()
        expect(p.get_by_text('Send again in')).to_be_visible()
        # weak and mismatched passwords are stopped in the browser, the server is not called
        fill_passwords(p, 'password1234', 'password1234')
        ready(p, 'Create account').click()
        expect(p.get_by_text('too easy to guess')).to_be_visible()
        fill_passwords(p, pw, pw + 'x')
        ready(p, 'Create account').click()
        expect(p.get_by_text('do not match')).to_be_visible()
        assert not m.account_calls('signup-finish')
        fill_passwords(p)
        ready(p, 'Create account').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        fin = m.account_calls('signup-finish')[0]
        assert fin['gr'] == '123456' and fin['code'] == '123456' and fin['password'] == pw, fin
        assert fin['captcha'] != m.account_calls('gr-check')[0]['captcha'], 'a security token must not be reused'
    check('login: a GR that is on the list but has no account gets a code, then creates the password and is logged in', login_on_list)

    def login_unknown_opens_create_account():
        m = Mock(); p = new_page(browser, m, WEB)
        m.account_replies['gr-check'] = [(200, {'ok': True, 'status': 'unknown'})]
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill('555555')
        ready(p, 'Continue').click()
        expect(p).to_have_url(re.compile(r'/create-account'))
        expect(p.get_by_text('555555 is not on the university list yet')).to_be_visible()
        expect(p.get_by_label('GR number')).to_have_value('555555')
        expect(p.get_by_label('GR number')).to_be_disabled()
        p.screenshot(path=f'{SHOTS}/web_create_account.png', full_page=True)
    check('login: a GR that is not on the list opens the create-account page by itself', login_unknown_opens_create_account)

    def create_account():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['555555@students.eventhive-su.in'] = {'password': pw, 'id': 'u-5'}
        m.profiles['u-5'] = UNLISTED
        p.goto(f'{WEB}/create-account?gr=555555')
        expect(p.get_by_label('Program')).to_be_visible()
        p.get_by_label('Full name').fill('Priya Shah')
        p.get_by_label('Phone number').fill('98765 43210')
        p.get_by_label('Date of birth').fill('2004-02-03')
        expect(p.get_by_text(re.compile(r'Age: \d+ years'))).to_be_visible()
        p.get_by_label('Gender').select_option('female')
        p.get_by_label('Program').select_option(label='MBA')
        # a badly typed email is explained under the field and nothing is sent
        p.get_by_label('Email').fill('priya@example')
        ready(p, 'Send code').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        assert not m.account_calls('new-start')
        # the server can also say the email is not real; then there is no "code sent" message
        m.account_replies['new-start'] = [(200, {'ok': False, 'code': 'invalid_email', 'message': 'This email is not valid. Check the spelling and try again.'}), (200, {'ok': True, 'wait': 60})]
        p.get_by_label('Email').fill('priya@nowhere.invalid')
        ready(p, 'Send code').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        assert p.get_by_text('Check your email').count() == 0
        p.get_by_label('Email').fill('Priya@Example.com')
        ready(p, 'Send code').click()
        expect(p.get_by_text('Check your email')).to_be_visible()
        sent = m.account_calls('new-start')[-1]
        assert sent['gr'] == '555555' and sent['kind'] == 'student' and sent['email'] == 'priya@example.com', sent
        assert sent['programId'] == MBA_ID and sent['dateOfBirth'] == '2004-02-03' and sent['gender'] == 'female', sent
        fill_passwords(p)
        ready(p, 'Create account').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        fin = m.account_calls('new-finish')[0]
        assert fin['code'] == '123456' and fin['password'] == pw and fin['programId'] == MBA_ID, fin
        assert m.of('token')[0]['body']['email'] == '555555@students.eventhive-su.in'
        expect(p.get_by_text('not on the university list yet, so these details are the ones you entered')).to_be_visible()
        expect(p.get_by_text('Department')).to_have_count(0)
    check('create account (GR not on the list): age, gender, program asked; bad email explained; code; logged in; profile says details are self-entered', create_account)

    def create_account_faculty_and_errors():
        m = Mock(); p = new_page(browser, m, WEB)
        p.goto(f'{WEB}/create-account?gr=555555')
        p.get_by_label('I am a').select_option('faculty')
        expect(p.get_by_label('Program')).to_have_count(0)
        p.get_by_label('Full name').fill('Prof Rao')
        p.get_by_label('Email').fill('rao@example.com')
        p.get_by_label('Phone number').fill('98765 43210')
        p.get_by_label('Date of birth').fill('1980-01-01')
        p.get_by_label('Gender').select_option('male')
        m.account_replies['new-start'] = [(200, {'ok': False, 'code': 'listed', 'message': 'This GR number is on the university list. Go back and use the GR number sign-in.'})]
        ready(p, 'Send code').click()
        expect(p.get_by_role('alert')).to_contain_text('on the university list')
        expect(p.get_by_role('link', name='Go to log in')).to_be_visible()
        sent = m.account_calls('new-start')[0]
        assert sent['kind'] == 'faculty' and sent['programId'] == '', sent
        # student without a program is stopped before the server
        p.get_by_label('I am a').select_option('student')
        ready(p, 'Send code').click()
        expect(p.get_by_role('alert')).to_contain_text('Select your program')
        assert len(m.account_calls('new-start')) == 1
        # a missing or wrong GR sends the visitor back to log in
        p.goto(f'{WEB}/create-account?gr=12')
        expect(p.get_by_role('heading', name='Welcome back')).to_be_visible()
    check('create account: faculty need no program, server refusals shown, program required for students, bad GR goes back to login', create_account_faculty_and_errors)

    def login_guest():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['ravi@example.com'] = {'password': pw, 'id': 'g-1'}
        m.profiles['g-1'] = GUEST
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill('Ravi@Example.com')
        p.get_by_role('button', name='Continue').click()
        p.get_by_label('Password', exact=True).fill(pw)
        p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text('Guest account')).to_be_visible()
        assert m.of('token')[0]['body']['email'] == 'ravi@example.com'
        assert not m.account_calls('gr-check'), 'an email needs no GR check'
    check('guest logs in with email (no GR check needed)', login_guest)

    def login_errors():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['123456@students.eventhive-su.in'] = {'password': 'right password here', 'id': 'u-1'}
        m.users['222222@students.eventhive-su.in'] = {'password': 'right password here', 'id': 'u-2', 'banned': True}
        m.users['333333@students.eventhive-su.in'] = {'password': 'right password here', 'id': 'u-3', 'rate_limited': True}
        m.users['admin@example.com'] = {'password': 'right password here', 'id': 'admin-1'}
        m.account_replies['gr-check'] = [(200, {'ok': True, 'status': 'account'})] * 3 + [(200, {'ok': False, 'code': 'inactive', 'message': 'This record is not active. Please contact support.'})]

        def attempt(who, password='right password here'):
            p.goto(f'{WEB}/login')
            p.get_by_label('GR number or email').fill(who)
            ready(p, 'Continue').click()
            return p.get_by_label('Password', exact=True)

        field = attempt('123456'); field.fill('wrong password here'); p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text('incorrect')).to_be_visible()
        field = attempt('222222'); field.fill('right password here'); p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text('has been disabled')).to_be_visible()
        field = attempt('333333'); field.fill('right password here'); p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text('Too many attempts from this network')).to_be_visible()
        p.goto(f'{WEB}/login')
        p.get_by_label('GR number or email').fill('444444')
        ready(p, 'Continue').click()
        expect(p.get_by_text('This record is not active')).to_be_visible()
        p.get_by_label('GR number or email').fill('hello')
        p.get_by_role('button', name='Continue').click()
        expect(p.get_by_text('Enter your 6-digit GR number')).to_be_visible()
        p.get_by_label('GR number or email').fill('ravi@example')
        p.get_by_role('button', name='Continue').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        p.get_by_label('GR number or email').fill('admin@example.com')
        p.get_by_role('button', name='Continue').click()
        p.get_by_label('Password', exact=True).fill('right password here')
        p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text('Admins sign in on the admin site')).to_be_visible()
        assert m.of('logout'), 'a login without a user profile must be signed out again'
    check('login errors: wrong password, disabled, rate limited, inactive record, bad GR, bad email, admin account refused', login_errors)

    def signup_page():
        m = Mock(); p = new_page(browser, m, WEB)
        m.account_replies['gr-check'] = [
            (200, {'ok': True, 'status': 'account'}),
            (429, {'ok': False, 'code': 'too_many', 'message': 'Too many attempts. Please wait a while and try again.'}),
        ]
        p.goto(f'{WEB}/signup')
        p.screenshot(path=f'{SHOTS}/web_signup.png')
        p.get_by_label('GR number').fill('12345')
        ready(p, 'Continue').click()
        expect(p.get_by_text('exactly 6 digits')).to_be_visible()
        assert not m.account_calls()
        p.get_by_label('GR number').fill('123456')
        ready(p, 'Continue').click()
        expect(p.get_by_text('already has an account')).to_be_visible()
        expect(p.get_by_role('link', name='reset your password')).to_be_visible()
        ready(p, 'Continue').click()
        expect(p.get_by_text('Too many attempts')).to_be_visible()
    check('sign-up page: bad GR stopped, existing account pointed to log in / reset, rate limit shown', signup_page)

    def verification():
        m = Mock(); p = new_page(browser, m, WEB)
        p.goto(f'{WEB}/request-verification?gr=777777')
        expect(p.get_by_label('GR number')).to_have_value('777777')
        p.get_by_label('Full name').fill('New Student')
        p.get_by_label('Email').fill('New@Example')
        ready(p, 'Send request').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        assert not m.account_calls()
        p.get_by_label('Email').fill('New@Example.com')
        ready(p, 'Send request').click()
        expect(p.get_by_text('Your request has been sent')).to_be_visible()
        body = m.account_calls('request-verification')[0]
        assert body['gr'] == '777777' and body['email'] == 'new@example.com' and body['fullName'] == 'New Student', body
    check('verification request: GR prefilled from the link, bad email explained, details sent', verification)

    def forgot():
        m = Mock(); p = new_page(browser, m, WEB)
        m.account_replies['reset-start'] = [(200, {'ok': False, 'code': 'invalid_email', 'message': 'This email is not valid. Check the spelling and try again.'}), (200, {'ok': True, 'wait': 60})]
        m.account_replies['reset-finish'] = [(200, {'ok': False, 'code': 'bad_code', 'message': 'That code is not valid. Check it, or request a new one.'}), (200, {'ok': True})]
        p.goto(f'{WEB}/forgot-password')
        p.get_by_label('GR number or email').fill('nobody@nowhere.invalid')
        ready(p, 'Send code').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        assert p.get_by_text('Check your email').count() == 0
        p.get_by_label('GR number or email').fill('123456')
        ready(p, 'Send code').click()
        expect(p.get_by_text('Check your email for the 6-digit code')).to_be_visible()
        assert m.account_calls('reset-start')[1]['identifier'] == '123456'
        p.locator('input[autocomplete="one-time-code"]').fill('654321')
        p.locator('input[autocomplete="new-password"]').nth(0).fill(pw)
        p.locator('input[autocomplete="new-password"]').nth(1).fill(pw)
        ready(p, 'Change password').click()
        expect(p.get_by_text('That code is not valid')).to_be_visible()
        ready(p, 'Change password').click()
        expect(p.get_by_text('Your password has been changed')).to_be_visible()
        assert len(m.account_calls('reset-finish')) == 2
    check('forgot password: bad email explained without a "sent" message, then code, wrong code, success', forgot)

    def guest_signup():
        m = Mock(); p = new_page(browser, m, WEB)
        m.users['ravi@example.com'] = {'password': pw, 'id': 'g-1'}
        m.profiles['g-1'] = GUEST
        p.goto(f'{WEB}/guest-signup')
        p.screenshot(path=f'{SHOTS}/web_guest.png')
        p.get_by_label('Full name').fill('Ravi Shah')
        p.get_by_label('Phone number').fill('abc')
        p.get_by_label('Date of birth').fill('2000-05-06')
        p.get_by_label('Gender').select_option('male')
        p.get_by_label('Email').fill('ravi@b.c')
        ready(p, 'Send code').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        p.get_by_label('Email').fill('Ravi@Example.com')
        ready(p, 'Send code').click()
        expect(p.get_by_text('Enter a valid phone number')).to_be_visible()
        assert not m.account_calls('guest-start')
        m.account_replies['guest-start'] = [(200, {'ok': False, 'code': 'invalid_email', 'message': 'This email is not valid. Check the spelling and try again.'}), (200, {'ok': True, 'wait': 60})]
        p.get_by_label('Phone number').fill('+91 98765 43210')
        ready(p, 'Send code').click()
        expect(p.get_by_text('This email is not valid')).to_be_visible()
        assert p.get_by_text('Check your email').count() == 0
        ready(p, 'Send code').click()
        expect(p.get_by_text('Check your email')).to_be_visible()
        sent = m.account_calls('guest-start')[-1]
        assert sent['email'] == 'ravi@example.com' and sent['dateOfBirth'] == '2000-05-06' and sent['gender'] == 'male', sent
        fill_passwords(p)
        ready(p, 'Create account').click()
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        fin = m.account_calls('guest-finish')[0]
        assert fin['code'] == '123456' and fin['fullName'] == 'Ravi Shah' and fin['password'] == pw, fin
    check('guest sign-up: details checked (bad email, bad phone), no "sent" note for a bad email, code step, account created', guest_signup)

    def profile():
        m = Mock()
        seed = make_session('u-1', '123456@students.eventhive-su.in')
        m.profiles['u-1'] = STUDENT
        m.users['123456@students.eventhive-su.in'] = {'password': 'old password here', 'id': 'u-1'}
        p = new_page(browser, m, WEB, seed=seed)
        p.goto(f'{WEB}/profile')
        expect(p.get_by_role('heading', name='Your profile')).to_be_visible()
        for text in ['Asha Patel', '123456', 'B.Tech Computer Engineering', 'asha@example.com', '4 March 2005', 'Female']:
            expect(p.get_by_text(text, exact=True).first).to_be_visible()
        assert p.locator('dl input, dl textarea, dl select').count() == 0
        expect(p.get_by_text('Department')).to_have_count(0)
        expect(p.get_by_text('details are the ones you entered')).to_have_count(0)
        p.screenshot(path=f'{SHOTS}/web_profile.png', full_page=True)
        cur, new, conf = p.locator('input[autocomplete="current-password"]'), p.locator('input[autocomplete="new-password"]').nth(0), p.locator('input[autocomplete="new-password"]').nth(1)
        cur.fill('wrong current'); new.fill(pw); conf.fill(pw)
        p.get_by_role('button', name='Change password').click()
        expect(p.get_by_text('current password is not correct')).to_be_visible()
        assert not m.of('update_user')
        cur.fill('old password here')
        p.get_by_role('button', name='Change password').click()
        expect(p.get_by_text('Password changed')).to_be_visible()
        assert m.of('update_user')[0]['body']['password'] == pw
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
    check('profile: read-only details without department, password change checks the current one, correction requests', profile)

    def profile_unlisted():
        m = Mock()
        m.profiles['u-5'] = UNLISTED
        p = new_page(browser, m, WEB, seed=make_session('u-5', '555555@students.eventhive-su.in'))
        p.goto(f'{WEB}/profile')
        expect(p.get_by_text('details are the ones you entered')).to_be_visible()
        expect(p.get_by_text('MBA', exact=True)).to_be_visible()
    check('profile of a self-entered account says the details are not from the university list', profile_unlisted)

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
        expect(p.get_by_role('button', name='Continue')).to_be_disabled()
        assert not m.account_calls()
    check('if the security check cannot load, the button stays disabled and a clear message shows', captcha_blocked)

    def mobile():
        m = Mock(); p = new_page(browser, m, WEB, viewport={'width': 390, 'height': 800})
        for path in ['/', '/login', '/signup', '/guest-signup', '/forgot-password', '/request-verification', '/create-account?gr=123456']:
            p.goto(WEB + path)
            p.wait_for_load_state('networkidle')
            width = p.evaluate('document.documentElement.scrollWidth')
            assert width <= 390, f'{path} scrolls sideways ({width}px)'
        p.goto(f'{WEB}/create-account?gr=123456')
        p.screenshot(path=f'{SHOTS}/web_create_account_mobile.png', full_page=True)
        p.get_by_role('button', name='Toggle navigation menu').click()
        expect(p.get_by_role('link', name='Home').last).to_be_visible()
    check('phone width (390px): no sideways scrolling on any page, menu opens', mobile)


def run_admin(browser):
    print('Admin')
    seed = make_session('admin-1', 'admin@example.com', aal='aal2')
    accounts = [STUDENT, GUEST, UNLISTED, {**STUDENT, 'user_id': 'u-9', 'full_name': 'Blocked Bhavin', 'gr_number': '654321', 'blocked_at': '2026-12-20T00:00:00Z'}]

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
        # self-entered account: chip, Edit (with program), Remove; listed students cannot be removed
        row = p.locator('li', has_text='Priya Shah')
        expect(row.get_by_text('Self-entered details')).to_be_visible()
        assert p.locator('li', has_text='Asha Patel').get_by_role('button', name='Remove').count() == 0
        row.get_by_role('button', name='Edit').click()
        expect(p.get_by_label('Program')).to_have_value('MBA')
        p.get_by_role('button', name='Cancel').click()
        row.get_by_role('button', name='Remove').click()
        expect(p.get_by_role('dialog', name='Remove this account?')).to_be_visible()
        p.get_by_role('button', name='Remove account').click()
        expect(p.get_by_role('dialog')).to_have_count(0)
        assert m.of('remove_unlisted')[0]['body'] == {'p_user_id': 'u-5'}, m.of('remove_unlisted')
        # corrections
        p.get_by_role('tab', name='Correction requests').click()
        expect(p.get_by_text('My phone number changed')).to_be_visible()
        p.get_by_role('button', name='Mark resolved').click()
        assert m.of('resolve')[0]['body'] == {'status': 'resolved'}
    check('Users screen: search, block, unblock, guest edit (email locked, bad phone refused), self-entered accounts (edit, remove), resolve request', users_screen)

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
