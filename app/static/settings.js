// UnivDash settings window: opens in the center when a [data-app-settings] button is pressed.
// - This-device settings (display, editor, notifications) live in localStorage and apply immediately (UnivDash.settings in common.js).
// - Server settings (maximum upload size, etc.) are saved to /api/settings — they apply equally to every device.
// - Picking an item in the left sidebar (display, files, editor, notifications, server status, upload) shows its settings on the right. Phones use horizontal tabs at the top.
(function () {
  'use strict';
  const U = () => window.UnivDash;
  const esc = (s) => U().escapeHtml(String(s));
  const raw = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* noop */ } },
  };
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const changed = (key) => window.dispatchEvent(new CustomEvent('univdash:settings', { detail: { key } }));

  // This-device settings: [title, description, read, write]
  const SWITCHES = {
    editor: [
      ['auto-save', t('자동 저장'), t('입력을 멈추면 0.8초 뒤 저장합니다.'), () => raw.get('univdash-ex-auto-save', true), (v) => raw.set('univdash-ex-auto-save', v)],
      ['md-split', t('마크다운 실시간 미리보기'), t('편집할 때 오른쪽(휴대폰은 아래)에 렌더링 결과를 바로 보여 줍니다.'), () => raw.get('univdash-ex-md-split', true), (v) => raw.set('univdash-ex-md-split', v)],
      ['md-rendered', t('마크다운 · 노트북 렌더링해서 열기'), t('끄면 파일을 코드로 먼저 보여 줍니다.'), () => raw.get('univdash-ex-md-rendered', true), (v) => raw.set('univdash-ex-md-rendered', v)],
      ['show-env', t('.env 파일 항상 보이기'), t('숨김 파일(. 파일)을 꺼 둬도 파일 탐색기에 .env · .env.local 같은 파일은 보여 줍니다.'), () => raw.get('univdash-ex-show-env', true), (v) => raw.set('univdash-ex-show-env', v)],
      ['wrap', t('긴 줄 줄바꿈'), t('코드 보기와 편집기에서 긴 줄을 화면 폭에 맞춰 접습니다.'), () => raw.get('univdash-ex-wrap', coarse), (v) => raw.set('univdash-ex-wrap', v)],
    ],
    notify: [
      ['notify-desktop', t('시스템 알림 (푸시)'), t('다른 앱 · 다른 화면을 보거나 브라우저를 닫아 둬도, 에이전트 작업이 끝나거나 응답이 필요하면 맥 · 윈도우 · 휴대폰 알림으로 알려 줍니다.'), () => U().settings.get('notify-desktop'), (v) => U().settings.set('notify-desktop', v)],
      ['notify-agents', t('화면 안 알림'), t('대시보드를 보고 있을 때, 다른 창에서 응답이 필요하거나 작업이 끝나면 화면 아래에 알려 줍니다.'), () => U().settings.get('notify-agents'), (v) => U().settings.set('notify-agents', v)],
      ['notify-git', t('Git 푸시 완료 알림'), t('자동 커밋 · 푸시가 끝나면 알려 줍니다. 실패는 항상 알립니다.'), () => U().settings.get('notify-git'), (v) => U().settings.set('notify-git', v)],
      ['haptics', t('진동'), t('버튼을 누르거나 알림이 올 때 짧게 진동합니다 (지원하는 기기만).'), () => U().settings.get('haptics'), (v) => U().settings.set('haptics', v)],
    ],
    monitor: [
      ['show-overview', 'OVERVIEW', t('창 · 에이전트 · 작업 중 · 응답 필요 숫자 카드'), () => U().settings.get('show-overview'), (v) => U().settings.set('show-overview', v)],
      ['sysmon-detail', t('자세히 보기'), t('끄면 한 줄씩 간단히 (막대 · %), 켜면 코어 · 온도 · 용량 · 그래프까지. 사이드바의 자세히/간단히 버튼과 같습니다.'), () => U().settings.get('sysmon-detail'), (v) => U().settings.set('sysmon-detail', v)],
      ['sysmon-cpu', 'CPU', t('사용률 · 코어 수 · 온도 · 부하, 최근 변화 그래프'), () => U().settings.get('sysmon-cpu'), (v) => U().settings.set('sysmon-cpu', v)],
      ['sysmon-gpu', 'GPU', t('GPU 사용률 · VRAM 점유율 · 온도 · 전력 (NVIDIA)'), () => U().settings.get('sysmon-gpu'), (v) => U().settings.set('sysmon-gpu', v)],
      ['sysmon-mem', t('메모리'), t('RAM 사용량 · 스왑'), () => U().settings.get('sysmon-mem'), (v) => U().settings.set('sysmon-mem', v)],
      ['sysmon-disk', t('디스크'), t('디스크마다 사용량 (막대에 마우스를 올리면 자세히)'), () => U().settings.get('sysmon-disk'), (v) => U().settings.set('sysmon-disk', v)],
      ['sysmon-net', t('네트워크'), t('초당 받기 · 보내기 속도'), () => U().settings.get('sysmon-net'), (v) => U().settings.set('sysmon-net', v)],
    ],
  };
  const MONITOR_INTERVALS = [1, 2, 3, 5, 10, 30];
  const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18];
  const UPLOAD_PRESETS = [100, 500, 1024, 5 * 1024, 10 * 1024, 50 * 1024];
  const TABS = [
    { id: 'display', icon: 'fa-display', label: t('화면'), desc: t('테마 · 배치 · 글자 크기') },
    { id: 'editor', icon: 'fa-pen-to-square', label: t('파일 · 편집기'), desc: t('저장 · 미리보기 · 줄바꿈') },
    { id: 'notify', icon: 'fa-bell', label: t('알림'), desc: t('에이전트 · Git · 진동') },
    { id: 'monitor', icon: 'fa-gauge-high', label: t('사이드바'), desc: t('Overview · 서버 상태 (CPU · GPU …)') },
    { id: 'keys', icon: 'fa-keyboard', label: t('단축키'), desc: t('키 바꾸기 · 설정 내보내기 / 불러오기') },
    { id: 'site', icon: 'fa-signature', label: t('사이트'), desc: t('사이트 이름'), server: true },
    { id: 'update', icon: 'fa-rotate', label: t('업데이트'), desc: t('자동 업데이트 · 지금 버전'), server: true },
    { id: 'upload', icon: 'fa-cloud-arrow-up', label: t('업로드 · 파일'), desc: t('최대 크기 · 보관 · 뷰어'), server: true },
    { id: 'devices', icon: 'fa-shield-halved', label: t('로그인 · 보안'), desc: t('패스키 · 이중 인증 · 비밀번호 · 로그인 기기'), server: true },
  ];
  const TAB_KEY = 'univdash-settings-tab';
  let tab = raw.get(TAB_KEY, 'display');
  if (!TABS.some((item) => item.id === tab)) tab = 'display';
  const bytes = (n) => (n >= 1024 ** 4 ? `${(n / 1024 ** 4).toFixed(1)}TB` : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)}GB` : `${Math.round(n / 1024 ** 2)}MB`);
  const TTL_OPTIONS = [[0.5, t('12시간')], [1, t('1일')], [3, t('3일')], [7, t('7일')], [14, t('14일')], [30, t('30일')]];
  const VIEWER_OPTIONS = [1, 2, 5, 10, 20];
  const EDIT_OPTIONS = [5, 10, 20, 50];
  const ZIP_OPTIONS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];

  const mb = (n) => (n >= 1024 && n % 1024 === 0 ? `${n / 1024}GB` : n >= 1024 ? `${(n / 1024).toFixed(1)}GB` : `${n}MB`);
  const switchHtml = (id, title, desc, on) => `
    <div class="ud-set-row">
      <div class="ud-set-text"><p class="ud-set-title">${esc(title)}</p><p class="ud-set-desc">${esc(desc)}</p></div>
      <button type="button" class="pmd-mode-switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(title)}" data-switch="${id}"></button>
    </div>`;
  const selectHtml = (name, options, value) => `<select class="ud-set-select" data-server="${name}">${options.map(([v, label]) => `<option value="${v}" ${Number(v) === Number(value) ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;

  // ── Signed-in devices ─────────────────────────────────────────────────
  let devices = null;     // null: loading · { error } · { sessions: [...] }
  function deviceName(ua) {
    const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
      : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
    const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? t('삼성 인터넷') : /Whale\//.test(ua) ? 'Whale'
      : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
      : /Safari\//.test(ua) ? 'Safari' : /AppleWebKit/.test(ua) ? (os === 'iPhone' || os === 'iPad' ? t('홈 화면 앱') : 'WebKit') : '';
    const icon = os === 'iPhone' || os === 'Android' ? 'fa-mobile-screen' : os === 'iPad' ? 'fa-tablet-screen-button' : 'fa-laptop';
    return { icon, label: [browser, os].filter(Boolean).join(' · ') || t('알 수 없는 기기') };
  }
  const ago = (at) => {
    const s = Math.max(0, Date.now() / 1000 - at);
    return s < 60 ? t('방금') : s < 3600 ? t('{n}분 전', { n: Math.floor(s / 60) }) : s < 86400 ? t('{n}시간 전', { n: Math.floor(s / 3600) }) : t('{n}일 전', { n: Math.floor(s / 86400) });
  };
  const stamp = (at) => new Date(at * 1000).toLocaleString(t.locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  // Sign out (a button that used to sit at the bottom of the sidebar). Always shown, even when the device list fails to load.
  const logoutRow = () => `
    <div class="ud-set-row ud-dev-me">
      <div class="ud-set-text"><p class="ud-set-title">${t('로그아웃')}</p><p class="ud-set-desc">${t('이 브라우저만 로그아웃하거나, 로그인된 모든 기기의 세션을 한 번에 끊습니다.')}</p></div>
      <div class="ud-dev-btns">
        <button type="button" class="ud-set-btn ud-dev-out" data-logout="/logout"><i class="fas fa-right-from-bracket"></i> ${t('로그아웃')}</button>
        <button type="button" class="ud-set-btn ud-dev-out" data-logout="/logout-all"><i class="fas fa-user-slash"></i> ${t('모든 기기')}</button>
      </div>
    </div>`;
  async function logout(all) {
    const ok = await window.UnivDashUI.confirmSheet(all
      ? { title: t('모든 기기에서 로그아웃'), message: t('이 기기를 포함해 로그인된 모든 브라우저 · 홈 화면 앱의 세션을 끊습니다.'), confirmLabel: t('모두 로그아웃'), danger: true }
      : { title: t('로그아웃'), message: t('지금 쓰는 이 브라우저에서 로그아웃하고 로그인 화면으로 갑니다.'), confirmLabel: t('로그아웃'), danger: true });
    if (!ok) return;
    // The server's sign-out takes a form POST (same origin, so it passes the Origin check)
    const form = document.createElement('form');
    form.method = 'post';
    form.action = all ? '/logout-all' : '/logout';
    form.hidden = true;
    document.body.appendChild(form);
    form.submit();
  }
  // Two-factor authentication (twofactor.js does the enrolment). null: loading · { enabled, source }
  let twoFactor = null;
  const twoFactorRow = () => {
    const state = !twoFactor ? t('확인하는 중…') : twoFactor.source === 'env' ? t('켜짐 (서버 설정 .env 로 관리)') : twoFactor.enabled ? t('켜짐') : t('꺼짐');
    const action = !twoFactor || twoFactor.source === 'env' ? '' : `<button type="button" class="ud-set-btn" data-two-factor><i class="fas fa-shield-halved"></i> ${twoFactor.enabled ? t('끄기') : t('등록')}</button>`;
    return `
    <div class="ud-set-row">
      <div class="ud-set-text"><p class="ud-set-title">${t('이중 인증')}<span class="ud-set-badge${twoFactor?.enabled ? ' local' : ''}">${state}</span></p><p class="ud-set-desc">${t('로그인할 때 비밀번호와 함께 인증 앱의 6자리 코드를 입력합니다.')}</p></div>
      ${action}
    </div>`;
  };
  async function loadTwoFactor() {
    try { twoFactor = await window.UnivDashTwoFactor.status(); } catch (error) { twoFactor = null; }
    if (overlay && !overlay.hidden && tab === 'devices') render();
  }
  // Passkeys (passkey.js talks to the browser). null: loading · [{ id, name, created, last_used, here, synced }]
  let passkeyList = null;
  const passkeyRows = () => {
    const can = window.UnivDashPasskey?.supported();
    const rows = (passkeyList || []).map((key) => `
      <div class="ud-set-row ud-dev-row">
        <i class="fas fa-fingerprint ud-dev-icon"></i>
        <div class="ud-set-text">
          <p class="ud-set-title">${esc(key.name)}${key.synced ? `<span class="ud-set-badge">${t('동기화됨')}</span>` : ''}${key.here ? '' : `<span class="ud-set-badge">${t('다른 주소용')}</span>`}</p>
          <p class="ud-set-desc">${t('등록 {when}', { when: stamp(key.created) })} · ${key.last_used ? t('최근 사용 {when}', { when: ago(key.last_used) }) : t('아직 사용 안 함')}</p>
        </div>
        <button type="button" class="ud-set-btn" data-passkey-rename="${esc(key.id)}" data-name="${esc(key.name)}" title="${t('이름 바꾸기')}"><i class="fas fa-pen"></i></button>
        <button type="button" class="ud-set-btn ud-dev-out" data-passkey-remove="${esc(key.id)}" data-name="${esc(key.name)}"><i class="fas fa-trash"></i> ${t('삭제')}</button>
      </div>`).join('');
    return `
    <div class="ud-set-row">
      <div class="ud-set-text"><p class="ud-set-title">${t('패스키')}<span class="ud-set-badge${passkeyList?.length ? ' local' : ''}">${!passkeyList ? t('확인하는 중…') : t('{count}개 등록됨', { count: passkeyList.length })}</span></p>
        <p class="ud-set-desc">${can ? t('비밀번호와 이중 인증 코드 없이, 기기의 지문 · 얼굴 인식 · PIN 으로 로그인합니다. 휴대폰의 패스키로 다른 컴퓨터에서 QR 코드를 스캔해 로그인할 수도 있습니다.') : t('이 브라우저는 패스키를 지원하지 않거나, HTTPS 주소가 아닙니다.')}</p></div>
      ${can ? `<button type="button" class="ud-set-btn" data-passkey-add><i class="fas fa-plus"></i> ${t('패스키 추가')}</button>` : ''}
    </div>${rows}`;
  };
  async function loadPasskeys() {
    try { passkeyList = (await U().api('/api/auth/passkeys')).passkeys; } catch (error) { passkeyList = []; }
    if (overlay && !overlay.hidden && tab === 'devices') render();
  }
  // Adding a passkey asks for the password first, so a borrowed session cannot leave itself a way back in.
  function addPasskey() {
    window.UnivDashUI.formSheet({
      title: t('패스키 추가'),
      subtitle: t('비밀번호를 확인한 뒤, 이 기기(또는 휴대폰 · 보안 키)에 패스키를 만듭니다.'),
      fields: [
        { name: 'name', label: t('이름 (구분용)'), value: defaultPasskeyName(), maxlength: 40 },
        { name: 'password', label: t('비밀번호'), type: 'password', maxlength: 256, autocomplete: 'current-password' },
      ],
      submitLabel: t('계속'),
      async onSubmit(values) {
        await window.UnivDashPasskey.register(values.password || '', (values.name || '').trim());
        U().toast(t('패스키를 등록했습니다. 다음부터 로그인 화면에서 「패스키로 로그인」을 누르면 됩니다.'), 'success');
        loadPasskeys();
      },
    });
  }
  const defaultPasskeyName = () => deviceName(navigator.userAgent).label;
  function renamePasskey(button) {
    window.UnivDashUI.formSheet({
      title: t('패스키 이름 바꾸기'),
      fields: [{ name: 'name', label: t('이름 (구분용)'), value: button.dataset.name || '', maxlength: 40 }],
      submitLabel: t('저장'),
      async onSubmit(values) {
        await U().api(`/api/auth/passkeys/${encodeURIComponent(button.dataset.passkeyRename)}`, { method: 'PATCH', body: { name: (values.name || '').trim() || button.dataset.name } });
        loadPasskeys();
      },
    });
  }
  async function removePasskey(button) {
    const ok = await window.UnivDashUI.confirmSheet({
      title: t('패스키 삭제'),
      message: t('{name} 패스키를 삭제합니다. 이 패스키로는 더 이상 로그인할 수 없습니다. 기기에 저장된 패스키 자체는 기기의 암호 설정에서 따로 지워야 합니다.', { name: button.dataset.name || '' }),
      confirmLabel: t('삭제'), danger: true,
    });
    if (!ok) return;
    try { await U().api(`/api/auth/passkeys/${encodeURIComponent(button.dataset.passkeyRemove)}`, { method: 'DELETE' }); U().toast(t('패스키를 삭제했습니다.'), 'success'); }
    catch (error) { U().toast(error.message, 'error'); }
    loadPasskeys();
  }
  // Password: changed here, stored as a hash on the server. Other devices are signed out.
  const passwordRow = () => `
    <div class="ud-set-row">
      <div class="ud-set-text"><p class="ud-set-title">${t('비밀번호')}</p><p class="ud-set-desc">${t('로그인 비밀번호를 바꿉니다. 바꾸면 다른 기기는 모두 로그아웃됩니다.')}</p></div>
      <button type="button" class="ud-set-btn" data-password-change><i class="fas fa-key"></i> ${t('비밀번호 변경')}</button>
    </div>`;
  function changePassword() {
    window.UnivDashUI.formSheet({
      title: t('비밀번호 변경'),
      subtitle: t('12자 이상으로 정하십시오. 바꾸면 이 브라우저는 로그인 상태를 유지하고, 다른 기기는 모두 로그아웃됩니다.'),
      fields: [
        { name: 'current', label: t('현재 비밀번호'), type: 'password', maxlength: 256, autocomplete: 'current-password' },
        { name: 'next', label: t('새 비밀번호'), type: 'password', maxlength: 256, autocomplete: 'new-password' },
        { name: 'again', label: t('새 비밀번호 확인'), type: 'password', maxlength: 256, autocomplete: 'new-password' },
        ...(twoFactor?.enabled ? [{ name: 'code', label: t('인증 코드'), maxlength: 7, placeholder: '000000' }] : []),
      ],
      submitLabel: t('변경'),
      async onSubmit(values) {
        if ((values.next || '') !== (values.again || '')) throw new Error(t('새 비밀번호 두 개가 서로 다릅니다.'));
        await U().api('/api/auth/password', { method: 'POST', body: { current: values.current || '', new: values.next || '', code: String(values.code || '').replace(/\s/g, '') } });
        U().toast(t('비밀번호를 변경했습니다.'), 'success');
        loadDevices();
      },
    });
  }
  const devicesSection = () => passkeyRows() + twoFactorRow() + passwordRow() + logoutRow() + deviceList();
  function deviceList() {
    if (!devices) return `<p class="ud-set-note"><i class="fas fa-circle-notch fa-spin"></i> ${t('로그인된 기기를 불러오는 중…')}</p>`;
    if (devices.error) return `<p class="ud-set-note">${esc(devices.error)}</p><button type="button" class="ud-set-btn" data-devices-reload><i class="fas fa-rotate"></i> ${t('다시 불러오기')}</button>`;
    const others = devices.sessions.filter((d) => !d.current).length;
    return `
      <p class="ud-set-note">${t('지금 로그인돼 있는 브라우저 · 홈 화면 앱입니다. 모르는 기기가 있으면 로그아웃하고 비밀번호를 바꿔 주십시오.')}</p>
      ${devices.sessions.map((d) => {
        const { icon, label } = deviceName(d.ua);
        const ip = d.last_ip && d.last_ip !== d.ip ? t('{last} (로그인 {ip})', { last: d.last_ip, ip: d.ip || '?' }) : d.ip || '?';
        return `
        <div class="ud-set-row ud-dev-row">
          <i class="fas ${icon} ud-dev-icon"></i>
          <div class="ud-set-text">
            <p class="ud-set-title">${esc(label)}${d.current ? `<span class="ud-set-badge local">${t('이 기기')}</span>` : ''}</p>
            <p class="ud-set-desc">${t('IP {ip} · 최근 사용 {seen} · 로그인 {login}', { ip: esc(ip), seen: d.current ? t('지금') : ago(d.seen), login: stamp(d.created) })}</p>
            <p class="ud-set-desc ud-dev-ua" title="${esc(d.ua)}">${esc(d.ua || t('브라우저 정보 없음'))}</p>
          </div>
          <button type="button" class="ud-set-btn ud-dev-out" data-device-out="${esc(d.id)}" data-current="${d.current ? 1 : 0}"><i class="fas fa-right-from-bracket"></i> ${t('로그아웃')}</button>
        </div>`;
      }).join('')}
      <div class="ud-dev-tools">
        <button type="button" class="ud-set-btn" data-devices-reload><i class="fas fa-rotate"></i> ${t('새로 고침')}</button>
        <button type="button" class="ud-set-btn ud-dev-out" data-devices-others ${others ? '' : 'disabled'}><i class="fas fa-user-slash"></i> ${others ? t('다른 기기 모두 로그아웃 ({count})', { count: others }) : t('다른 기기 모두 로그아웃')}</button>
      </div>`;
  }
  async function loadDevices() {
    try {
      devices = await U().api('/api/auth/sessions');
    } catch (error) {
      devices = { error: error.message };
    }
    if (overlay && !overlay.hidden && tab === 'devices') render();
  }
  async function deviceOut(button) {
    const current = button.dataset.current === '1';
    const all = button.matches('[data-devices-others]');
    const ok = await window.UnivDashUI.confirmSheet({
      title: all ? t('다른 기기 모두 로그아웃') : current ? t('이 기기에서 로그아웃') : t('이 기기 로그아웃'),
      message: all ? t('이 기기를 뺀 나머지 브라우저 · 홈 화면 앱의 세션을 모두 끊습니다.') : current ? t('지금 쓰는 이 브라우저에서 로그아웃하고 로그인 화면으로 갑니다.') : t('이 기기는 바로 로그아웃되고, 다시 쓰려면 로그인해야 합니다.'),
      confirmLabel: t('로그아웃'),
      danger: true,
    });
    if (!ok) return;
    button.disabled = true;
    try {
      if (all) {
        const result = await U().api('/api/auth/sessions/revoke-others', { method: 'POST' });
        U().toast(t('{count}개 기기를 로그아웃했습니다.', { count: result.count }), 'success');
      } else {
        const result = await U().api(`/api/auth/sessions/${encodeURIComponent(button.dataset.deviceOut)}`, { method: 'DELETE' });
        if (result.current) { location.href = '/login'; return; }
        U().toast(t('로그아웃했습니다.'), 'success');
      }
    } catch (error) {
      U().toast(error.message, 'error');
    }
    loadDevices();
  }

  let overlay = null;
  let server = null;      // { settings, defaults, limits }
  let lastFocus = null;

  function section(id) {
    const s = server?.settings;
    if (id === 'display') {
      const swapped = document.documentElement.classList.contains('ws-swapped');
      const font = Number(U().settings.get('editor-font')) || 13;
      return `
        <div class="ud-set-row">
          <div class="ud-set-text"><p class="ud-set-title">${t('테마')}</p><p class="ud-set-desc">${t('배경 스타일과 다크 · 라이트 모드')}</p></div>
          <button type="button" class="ud-set-btn" data-open-theme><i class="fas fa-palette"></i> ${t('테마 설정')}</button>
        </div>
        <div class="ud-set-row">
          <div class="ud-set-text"><p class="ud-set-title">${t('언어')}</p><p class="ud-set-desc">${t('화면에 표시할 언어를 선택합니다.')}</p></div>
          <div class="ud-set-seg" role="group" aria-label="${t('언어')}">
            ${Object.entries(t.languages || {}).map(([code, name]) => `<button type="button" data-lang="${esc(code)}" lang="${esc(code)}" class="${code === t.lang ? 'on' : ''}">${esc(name)}</button>`).join('')}
          </div>
        </div>
        <div class="ud-set-row">
          <div class="ud-set-text"><p class="ud-set-title">${t('Workspace 배치')}</p><p class="ud-set-desc">${t('파일 탐색기와 에이전트 목록의 좌우 위치 (데스크톱)')}</p></div>
          <div class="ud-set-seg" role="group" aria-label="${t('Workspace 배치')}">
            <button type="button" data-layout="files-left" class="${swapped ? 'on' : ''}">${t('파일 왼쪽')}</button>
            <button type="button" data-layout="files-right" class="${swapped ? '' : 'on'}">${t('파일 오른쪽')}</button>
          </div>
        </div>
        <div class="ud-set-row">
          <div class="ud-set-text"><p class="ud-set-title">${t('편집기 글자 크기')}</p><p class="ud-set-desc">${t('파일 편집기의 글자 크기입니다.')}</p></div>
          <div class="ud-set-stepper">
            <button type="button" data-font="-1" aria-label="${t('작게')}"><i class="fas fa-minus"></i></button>
            <span>${font}px</span>
            <button type="button" data-font="1" aria-label="${t('크게')}"><i class="fas fa-plus"></i></button>
          </div>
        </div>`;
    }
    if (id === 'monitor') {
      const every = Number(U().settings.get('sysmon-interval')) || 2;
      return `
        <p class="ud-set-note">${t('왼쪽 사이드바에 보일 항목입니다. 서버 상태(CPU · GPU · 메모리 · 디스크 · 네트워크)는 실시간으로 바뀌고, 모두 끄면 숨깁니다.')}</p>
        <div class="ud-set-row">
          <div class="ud-set-text"><p class="ud-set-title">${t('업데이트 주기')}</p><p class="ud-set-desc">${t('짧을수록 자주 새로 고칩니다. 탭이 안 보이거나 사이드바를 접으면 멈춥니다.')}</p></div>
          <div class="ud-set-seg" role="group" aria-label="${t('업데이트 주기')}">
            ${MONITOR_INTERVALS.map((n) => `<button type="button" data-interval="${n}" class="${n === every ? 'on' : ''}">${t('{n}초', { n })}</button>`).join('')}
          </div>
        </div>
        ${SWITCHES.monitor.map(([key, title, desc, read]) => switchHtml(key, title, desc, read())).join('')}`;
    }
    if (id === 'notify') {
      return `${SWITCHES.notify.map(([key, title, desc, read]) => switchHtml(key, title, desc, read())).join('')}
        <div class="ud-set-row">
          <div class="ud-set-text"><p class="ud-set-title">${t('이 기기 푸시 상태')}</p><p class="ud-set-desc" data-push-status>${t('확인하는 중…')}</p></div>
          <button type="button" class="ud-set-btn" data-push-test><i class="fas fa-bell"></i> ${t('테스트 알림')}</button>
        </div>`;
    }
    if (id === 'keys') return keysSection();
    if (id === 'devices') return devicesSection();
    if (id === 'editor') return SWITCHES[id].map(([key, title, desc, read]) => switchHtml(key, title, desc, read())).join('');
    if (!server) return `<p class="ud-set-note"><i class="fas fa-circle-notch fa-spin"></i> ${t('서버 설정을 불러오는 중…')}</p>`;
    if (id === 'site') {
      return `
      <div class="ud-set-row ud-set-col">
        <div class="ud-set-text"><p class="ud-set-title">${t('사이트 이름')}</p><p class="ud-set-desc">${t('UnivDash 대신 보일 이름입니다. 왼쪽 위 제목 · 브라우저 탭 · 로그인 화면 · 홈 화면 앱 · 알림에 쓰입니다. 비워 두면 기본 이름으로 돌아갑니다.')}</p></div>
        <div class="ud-set-number">
          <input type="text" value="${esc(s.site_name)}" maxlength="${server.limits.site_name || 40}" placeholder="${esc(server.defaults.site_name || 'UnivDash')}" data-server-text="site_name" autocomplete="off" spellcheck="false" aria-label="${t('사이트 이름')}" style="width: min(100%, 22rem)">
          <button type="button" class="ud-set-btn" data-site-save>${t('저장')}</button>
        </div>
      </div>`;
    }
    if (id === 'update') return updateSection();
    const limit = server.limits.upload_max_mb;
    const gb = s.upload_max_mb >= 1024 && s.upload_max_mb % 1024 === 0;
    return `
      <div class="ud-set-row ud-set-col">
        <div class="ud-set-text"><p class="ud-set-title">${t('업로드 최대 파일 크기')}</p><p class="ud-set-desc">${t('프롬프트 첨부와 파일 탐색기 업로드에서 한 파일당 최대 크기입니다. 큰 파일은 나눠서 올라갑니다.')}${server.disk_free != null ? ` ${t('서버 디스크 남은 공간 <b>{free}</b>.', { free: bytes(server.disk_free) })}` : ''}</p></div>
        <div class="ud-set-upload">
          <div class="ud-set-chips">${UPLOAD_PRESETS.filter((n) => n <= limit).map((n) => `<button type="button" data-upload="${n}" class="${n === s.upload_max_mb ? 'on' : ''}">${mb(n)}</button>`).join('')}</div>
          <div class="ud-set-number">
            <input type="number" inputmode="decimal" min="1" step="any" value="${gb ? s.upload_max_mb / 1024 : s.upload_max_mb}" data-upload-input aria-label="${t('업로드 최대 크기')}">
            <select data-upload-unit aria-label="${t('단위')}"><option value="MB" ${gb ? '' : 'selected'}>MB</option><option value="GB" ${gb ? 'selected' : ''}>GB</option></select>
          </div>
        </div>
      </div>
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('첨부 파일 보관 기간')}</p><p class="ud-set-desc">${t('프롬프트에 첨부한 원본을 서버에 두는 기간입니다. 지나면 자동으로 지웁니다.')}</p></div>
        ${selectHtml('upload_ttl_days', TTL_OPTIONS, s.upload_ttl_days)}
      </div>
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('뷰어에서 열 텍스트 최대 크기')}</p><p class="ud-set-desc">${t('이보다 큰 텍스트 파일은 앞부분만 보여 주고 편집할 수 없습니다.')}</p></div>
        ${selectHtml('viewer_max_mb', VIEWER_OPTIONS.map((n) => [n, `${n}MB`]), s.viewer_max_mb)}
      </div>
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('편집기 저장 최대 크기')}</p><p class="ud-set-desc">${t('편집기에서 저장할 수 있는 파일 크기입니다.')}</p></div>
        ${selectHtml('edit_max_mb', EDIT_OPTIONS.map((n) => [n, `${n}MB`]), s.edit_max_mb)}
      </div>
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('폴더 다운로드 · 공유 최대 크기')}</p><p class="ud-set-desc">${t('폴더를 내려받거나 링크로 공유할 때 묶을 수 있는 폴더 크기(압축 전)입니다. 압축 파일을 서버 디스크에 먼저 만들기 때문에 한도가 있습니다.')}${server.disk_free != null ? ` ${t('서버 디스크 남은 공간 <b>{free}</b>.', { free: bytes(server.disk_free) })}` : ''}</p></div>
        ${selectHtml('zip_max_gb', [...new Set([...ZIP_OPTIONS, s.zip_max_gb])].sort((a, b) => a - b).map((n) => [n, n >= 1024 ? `${n / 1024}TB` : `${n}GB`]), s.zip_max_gb)}
      </div>`;
  }

  // ── Shortcuts (keys.js) · settings export / import ────────────────────
  const K = () => window.UnivDashKeys;
  let keyQuery = '';
  let recording = null;        // { id, mode: 'edit' | 'add', strokes: [] }
  let importing = null;        // content read from the chosen file (before confirmation)
  // This-device settings to export (localStorage keys). Shortcuts go separately under keybindings.
  const EXPORT_KEYS = () => [
    ...Object.keys(U().settings.defaults).map((key) => `univdash-set-${key}`),
    ...SWITCHES.editor.map(([key]) => `univdash-ex-${key}`),
    'univdash-theme', 'univdash-theme-style', 'univdash-ws-swapped', 'univdash-lite',
  ];
  const kbd = (binding) => K().label(binding).map((stroke) => `<kbd>${esc(stroke)}</kbd>`).join('<i class="ud-kb-then">,</i>');
  const searchText = (action) => [action.label, action.id, K().SCOPES[action.scope], ...K().keysOf(action.id).flatMap((b) => [b, K().label(b).join(' ')])].join(' ').toLowerCase();

  function keyRow(action) {
    const keys = K().keysOf(action.id);
    const modified = !K().isDefault(action.id);
    const rec = recording?.id === action.id ? recording : null;
    let binds;
    if (rec) {
      const binding = rec.strokes.join(' ');
      const clash = binding ? K().conflicts(action.id, binding) : [];
      binds = `<div class="ud-keys-rec" role="status" aria-live="polite">
          ${binding ? `<span class="ud-kb">${kbd(binding)}</span>` : `<span class="ud-keys-wait">${t('원하는 키를 누르십시오…')}</span>`}
          <small>${binding ? (clash.length ? t('⚠ {names} 와(과) 겹칩니다', { names: esc(clash.map((a) => a.label).join(', ')) }) : t('두 번째 키를 이어 누를 수도 있습니다')) : rec.mode === 'add' ? t('키 추가 · Enter 저장 · Esc 취소') : t('키 바꾸기 · Enter 저장 · Esc 취소')}</small>
          <span class="ud-keys-rec-btns"><button type="button" class="ud-set-btn" data-key-save ${binding ? '' : 'disabled'}>${t('저장')}</button><button type="button" class="ud-set-btn" data-key-cancel>${t('취소')}</button></span>
        </div>`;
    } else {
      binds = keys.length
        ? keys.map((b) => `<span class="ud-kb">${kbd(b)}<button type="button" data-key-remove="${esc(b)}" aria-label="${t('{key} 지우기', { key: esc(K().label(b).join(' ')) })}" title="${t('이 키 지우기')}">&times;</button></span>`).join('')
        : '<span class="ud-keys-none">—</span>';
    }
    return `<div class="ud-keys-row${modified ? ' modified' : ''}${rec ? ' recording' : ''}" data-key-id="${esc(action.id)}">
        <div class="ud-keys-name"><span>${esc(action.label)}</span>${modified ? `<em>${t('사용자')}</em>` : ''}</div>
        <div class="ud-keys-binds">${binds}</div>
        <div class="ud-keys-acts">
          <button type="button" data-key-edit title="${t('키 바꾸기')}" aria-label="${t('{name} 키 바꾸기', { name: esc(action.label) })}"><i class="fas fa-pen"></i></button>
          <button type="button" data-key-add title="${t('키 추가')}" aria-label="${t('{name} 키 추가', { name: esc(action.label) })}"><i class="fas fa-plus"></i></button>
          <button type="button" data-key-reset title="${t('기본값으로')}" aria-label="${t('{name} 기본값으로', { name: esc(action.label) })}" ${modified ? '' : 'disabled'}><i class="fas fa-rotate-left"></i></button>
        </div>
      </div>`;
  }
  function keyList() {
    const words = keyQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const groups = Object.entries(K().SCOPES).map(([scope, title]) => {
      const rows = K().actions.filter((a) => a.scope === scope && words.every((w) => searchText(a).includes(w)));
      return rows.length ? `<h5 class="ud-keys-scope">${esc(title)}<span>${rows.length}</span></h5>${rows.map(keyRow).join('')}` : '';
    }).join('');
    return groups || `<p class="ud-set-note">${t('찾는 명령이 없습니다.')}</p>`;
  }
  function importPanel() {
    if (!importing) return '';
    const date = importing.exported_at ? new Date(importing.exported_at) : null;
    return `<div class="ud-keys-import">
        <p><b>${esc(importing.name)}</b>${date && !Number.isNaN(date.getTime()) ? ` · ${t('{date} 에 내보냄', { date: esc(date.toLocaleString()) })}` : ''}</p>
        <p>${importing.settingCount
          ? t('단축키 {keys}개 · 이 기기 설정 {settings}개를 불러와 지금 값을 덮어씁니다. 적용하려고 화면을 새로 고칩니다.', { keys: importing.keyCount, settings: importing.settingCount })
          : t('단축키 {keys}개 · 이 기기 설정 {settings}개를 불러와 지금 값을 덮어씁니다.', { keys: importing.keyCount, settings: importing.settingCount })}</p>
        <div><button type="button" class="ud-set-btn primary" data-import-apply>${t('불러오기')}</button><button type="button" class="ud-set-btn" data-import-cancel>${t('취소')}</button></div>
      </div>`;
  }
  function keysSection() {
    if (!K()) return `<p class="ud-set-note">${t('단축키 모듈을 불러오지 못했습니다.')}</p>`;
    return `
      <div class="ud-keys-top">
        <label class="ud-keys-search"><i class="fas fa-magnifying-glass"></i><input type="search" data-keys-search value="${esc(keyQuery)}" placeholder="${t('명령 · 키 검색 (예: 사이드바, ctrl+b)')}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${t('단축키 검색')}"></label>
        <div class="ud-keys-tools">
          <button type="button" class="ud-set-btn" data-keys-export title="${t('단축키와 이 기기 설정을 JSON 파일로 저장')}"><i class="fas fa-file-export"></i> ${t('내보내기')}</button>
          <button type="button" class="ud-set-btn" data-keys-import title="${t('내보낸 JSON 파일로 한 번에 설정')}"><i class="fas fa-file-import"></i> ${t('불러오기')}</button>
          <button type="button" class="ud-set-btn" data-keys-reset-all title="${t('모든 단축키를 기본값으로')}"><i class="fas fa-rotate-left"></i> ${t('모두 기본값')}</button>
          <input type="file" accept="application/json,.json" data-keys-file hidden>
        </div>
      </div>
      <div data-import-panel>${importPanel()}</div>
      <p class="ud-set-note ud-keys-help">${t('✎ 를 누르거나 줄을 두 번 누른 뒤 원하는 키를 누르고 <kbd>Enter</kbd>. 두 키를 이어 누르는 조합(예: <kbd>G</kbd><i class="ud-kb-then">,</i><kbd>W</kbd>)도 됩니다. 글자 키 단축키는 입력칸에 쓰는 중이거나 터미널에 직접 입력할 때는 동작하지 않습니다. 내보내기 파일에는 화면 · 편집기 · 알림 · 사이드바 설정과 테마도 함께 담깁니다.')}</p>
      <div class="ud-keys-list" data-keys-list>${keyList()}</div>`;
  }
  function refreshKeys() {
    const listEl = overlay?.querySelector('[data-keys-list]');
    if (!listEl) return;
    listEl.innerHTML = keyList();
    overlay.querySelector('[data-import-panel]').innerHTML = importPanel();
    overlay.querySelector('.ud-keys-row.recording')?.scrollIntoView({ block: 'nearest' });
  }

  function startRecording(id, mode) {
    if (!recording) K().pause();
    recording = { id, mode, strokes: [] };
    refreshKeys();
  }
  function stopRecording(saveIt) {
    if (!recording) return;
    const { id, mode, strokes } = recording;
    recording = null;
    K().resume();
    if (saveIt && strokes.length) {
      const binding = strokes.join(' ');
      const clash = K().conflicts(id, binding);
      K().setKeys(id, mode === 'add' ? [...K().keysOf(id), binding] : [binding]);
      U().toast(clash.length ? t('저장했습니다. {names} 와(과) 키가 겹칩니다.', { names: clash.map((a) => a.label).join(', ') }) : t('단축키를 저장했습니다.'), clash.length ? 'error' : 'success', clash.length ? 5000 : 1600);
    }
    refreshKeys();
  }
  // While recording, every key is intercepted (ahead of the settings window's Esc-to-close, etc.)
  window.addEventListener('keydown', (event) => {
    if (!recording) return;
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) { stopRecording(false); return; }
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && recording.strokes.length) { stopRecording(true); return; }
    const stroke = K().strokeOf(event);
    if (!stroke) return;
    recording.strokes = recording.strokes.length >= 2 ? [stroke] : [...recording.strokes, stroke];
    refreshKeys();
  }, true);

  // The stored value, or the default currently in effect when there is none (so the importing device ends up identical)
  function currentSetting(key) {
    try { const value = localStorage.getItem(key); if (value !== null) return value; } catch (e) { /* noop */ }
    if (key.startsWith('univdash-set-')) return JSON.stringify(U().settings.get(key.slice('univdash-set-'.length)));
    const editor = SWITCHES.editor.find(([id]) => `univdash-ex-${id}` === key);
    if (editor) return JSON.stringify(editor[3]());
    if (key === 'univdash-theme') return window.UnivDashTheme?.current() || null;
    if (key === 'univdash-theme-style') return document.documentElement.getAttribute('data-ui-theme') || 'default';
    if (key === 'univdash-ws-swapped') return JSON.stringify(document.documentElement.classList.contains('ws-swapped'));
    if (key === 'univdash-lite') return document.documentElement.hasAttribute('data-ui-lite') ? '1' : '0';
    return null;
  }
  function exportSettings() {
    const settings = {};
    for (const key of EXPORT_KEYS()) {
      const value = currentSetting(key);
      if (value !== null && value !== undefined) settings[key] = value;
    }
    const data = { app: 'univdash', kind: 'settings', version: 1, exported_at: new Date().toISOString(), keybindings: K().overrides(), settings };
    const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.href = url;
    a.download = `univdash-settings-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    U().toast(t('내보냈습니다 · 바꾼 단축키 {keys}개 · 설정 {settings}개', { keys: Object.keys(data.keybindings).length, settings: Object.keys(settings).length }), 'success', 2600);
  }
  // Validate values to import: known keys only, values short strings only (themes only the fixed values)
  function validSetting(key, value) {
    if (typeof value !== 'string' || value.length > 2000) return false;
    if (key === 'univdash-theme') return value === 'light' || value === 'dark';
    if (key === 'univdash-theme-style') return /^[a-z]{1,20}$/.test(value);
    try { const parsed = JSON.parse(value); return parsed === null || ['boolean', 'number', 'string'].includes(typeof parsed); } catch (e) { return false; }
  }
  async function readImport(file) {
    if (!file) return;
    if (file.size > 1024 * 1024) { U().toast(t('파일이 너무 큽니다 (1MB 이하).'), 'error'); return; }
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { U().toast(t('JSON 파일이 아닙니다.'), 'error'); return; }
    if (!data || typeof data !== 'object' || data.app !== 'univdash') { U().toast(t('UnivDash 에서 내보낸 설정 파일이 아닙니다.'), 'error'); return; }
    const allowed = new Set(EXPORT_KEYS());
    const keybindings = data.keybindings && typeof data.keybindings === 'object' && !Array.isArray(data.keybindings) ? data.keybindings : null;
    const settings = Object.fromEntries(Object.entries(data.settings && typeof data.settings === 'object' ? data.settings : {})
      .filter(([key, value]) => allowed.has(key) && validSetting(key, value)));
    if (!keybindings && !Object.keys(settings).length) { U().toast(t('불러올 단축키나 설정이 없습니다.'), 'error'); return; }
    importing = { name: file.name, exported_at: data.exported_at, keybindings, settings, keyCount: keybindings ? Object.keys(keybindings).length : 0, settingCount: Object.keys(settings).length };
    refreshKeys();
  }
  function applyImport() {
    if (!importing) return;
    const { keybindings, settings, settingCount } = importing;
    importing = null;
    const result = keybindings ? K().replaceAll(keybindings) : { applied: 0, skipped: 0 };
    for (const [key, value] of Object.entries(settings)) {
      try { localStorage.setItem(key, value); } catch (e) { /* noop */ }
    }
    U().toast(result.skipped
      ? t('불러왔습니다 · 단축키 {keys}개 (모르는 항목 {skipped}개는 건너뜀) · 설정 {settings}개', { keys: result.applied, skipped: result.skipped, settings: settingCount })
      : t('불러왔습니다 · 단축키 {keys}개 · 설정 {settings}개', { keys: result.applied, settings: settingCount }), 'success', 3000);
    if (settingCount) setTimeout(() => location.reload(), 900);
    else refreshKeys();
  }

  function onKeysClick(event) {
    if (event.target.closest('[data-keys-export]')) { exportSettings(); return true; }
    if (event.target.closest('[data-keys-import]')) { overlay.querySelector('[data-keys-file]').click(); return true; }
    if (event.target.closest('[data-keys-reset-all]')) {
      if (window.confirm(t('모든 단축키를 기본값으로 되돌리시겠습니까?'))) { K().resetAll(); U().toast(t('모든 단축키를 기본값으로 되돌렸습니다.'), 'success', 1800); }
      return true;
    }
    if (event.target.closest('[data-import-apply]')) { applyImport(); return true; }
    if (event.target.closest('[data-import-cancel]')) { importing = null; refreshKeys(); return true; }
    if (event.target.closest('[data-key-save]')) { stopRecording(true); return true; }
    if (event.target.closest('[data-key-cancel]')) { stopRecording(false); return true; }
    const row = event.target.closest('[data-key-id]');
    if (!row) return false;
    const id = row.dataset.keyId;
    const remove = event.target.closest('[data-key-remove]');
    if (remove) { K().setKeys(id, K().keysOf(id).filter((k) => k !== remove.dataset.keyRemove)); return true; }
    if (event.target.closest('[data-key-edit]')) { startRecording(id, 'edit'); return true; }
    if (event.target.closest('[data-key-add]')) { startRecording(id, 'add'); return true; }
    if (event.target.closest('[data-key-reset]')) { K().reset(id); return true; }
    return true;
  }

  function render() {
    if (!overlay) return;
    const current = TABS.find((item) => item.id === tab);
    overlay.querySelector('.ud-settings-modal').classList.toggle('wide', tab === 'keys');
    if (tab !== 'keys' && recording) { recording = null; K()?.resume(); }
    overlay.querySelectorAll('[data-tab]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    overlay.querySelector('.ud-set-pane-title').innerHTML = `<i class="fas ${current.icon}"></i> ${esc(current.label)}${current.server ? `<span class="ud-set-badge">${t('서버 · 모든 기기')}</span>` : `<span class="ud-set-badge local">${t('이 기기')}</span>`}`;
    const scroller = overlay.querySelector('.ud-set-body');
    const same = scroller.dataset.shown === tab;
    const top = scroller.scrollTop;
    scroller.dataset.shown = tab;
    scroller.innerHTML = section(tab);
    scroller.scrollTop = same ? top : 0;
    if (tab === 'notify') showPush();
  }
  // This device's web push status (push.js)
  function showPush(promise) {
    const el = overlay?.querySelector('[data-push-status]');
    if (!el) return;
    const push = window.UnivDashPush;
    (promise || push?.status() || Promise.resolve({ text: t('알림 모듈을 불러오지 못했습니다.') }))
      .then((info) => { const now = overlay?.querySelector('[data-push-status]'); if (now) { now.textContent = info.text; now.dataset.state = info.state || ''; } })
      .catch((error) => { const now = overlay?.querySelector('[data-push-status]'); if (now) now.textContent = error.message; });
  }
  function selectTab(id) {
    if (!TABS.some((item) => item.id === id)) return;
    tab = id;
    raw.set(TAB_KEY, id);
    if (id === 'devices') { loadDevices(); loadTwoFactor(); loadPasskeys(); }
    if (id === 'update') loadUpdate();
    render();
    overlay.querySelector('.ud-set-tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  let saveSeq = 0;
  // A new site name shows at once on this page (other open pages get it when they load again)
  function applySiteName() {
    const name = server?.settings?.site_name;
    const meta = document.querySelector('meta[name="application-name"]');
    if (!name || !meta || meta.content === name) return;
    const old = meta.content;
    meta.content = name;
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
    document.querySelectorAll('[data-site-name]').forEach((el) => { el.textContent = name; });
    if (document.title.endsWith(old)) document.title = document.title.slice(0, -old.length) + name;
  }
  // ── Update tab: UnivDash's own version · automatic update ──
  const UPDATE_HOURS = [1 / 6, 0.5, 1, 3, 6, 12, 24, 72, 168];   // 10 min · 30 min · hours · days
  let update = null;        // /api/update
  let updateBusy = false;
  const hoursLabel = (h) => (h < 1 ? t('{n}분', { n: Math.round(h * 60) }) : h % 24 === 0 ? t('{n}일', { n: h / 24 }) : t('{n}시간', { n: h }));
  const updateStamp = (seconds) => (seconds ? new Date(seconds * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
  function updateResult() {
    if (!update) return t('확인하는 중…');
    if (update.restarting) return t('새 버전을 받았습니다. 서버를 다시 시작하는 중입니다…');
    if (update.restart_needed) return t('새 버전을 받았습니다. 서버를 다시 시작하면 적용됩니다.');
    if (!update.checked) return t('아직 확인한 적이 없습니다.');
    const at = updateStamp(update.checked);
    if (update.result === 'current') return t('최신 버전입니다. ({time} 확인)', { time: at });
    if (update.result === 'updated') return t('{from} → {to} 로 업데이트했습니다. ({time})', { from: update.previous, to: update.current, time: at });
    return `${update.message || t('확인하지 못했습니다.')} (${at})`;
  }
  function updateSection() {
    const s = server.settings;
    const v = update?.version || {};
    const versionText = !update ? t('확인하는 중…') : v.commit
      ? `${v.commit}${v.branch ? ` · ${v.branch}` : ''}${v.date ? ` · ${new Date(v.date).toLocaleDateString([], { dateStyle: 'medium' })}` : ''}`
      : t('git 으로 받은 설치가 아닙니다');
    const hours = UPDATE_HOURS.includes(s.auto_update_hours) ? UPDATE_HOURS : [...UPDATE_HOURS, s.auto_update_hours].sort((a, b) => a - b);
    const bad = update && !update.restart_needed && (update.result === 'failed' || update.result === 'skipped');
    return `
      <p class="ud-set-note">${t('UnivDash 가 받아 온 저장소를 주기적으로 확인해, 새 버전이 있으면 받아서(필요한 모듈 설치 포함) 서버를 다시 시작합니다. 다시 시작하는 몇 초 동안 화면이 잠깐 끊기고, 실행 중인 에이전트(tmux)는 영향을 받지 않습니다.')}</p>
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('지금 버전')}</p><p class="ud-set-desc">${esc(versionText)}${v.subject ? `<br>${esc(v.subject)}` : ''}</p></div>
        <button type="button" class="ud-set-btn" data-update-now${updateBusy || update?.restarting || (update && !update.supported) ? ' disabled' : ''}><i class="fas fa-rotate${updateBusy ? ' fa-spin' : ''}"></i> ${t('지금 확인 · 업데이트')}</button>
      </div>
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('마지막 확인')}</p><p class="ud-set-desc"${bad ? ' style="color:#fbbf24"' : ''}>${esc(updateResult())}</p></div>
      </div>
      ${switchHtml('server:auto_update', t('자동 업데이트'), t('정해 둔 주기마다 새 버전을 확인해 자동으로 업데이트합니다. 폴더에 커밋하지 않은 변경이 있으면 건드리지 않습니다.'), !!s.auto_update)}
      <div class="ud-set-row">
        <div class="ud-set-text"><p class="ud-set-title">${t('확인 주기')}</p><p class="ud-set-desc">${t('새 버전이 있는지 확인하는 간격입니다.')}</p></div>
        <div class="ud-set-seg" role="group" aria-label="${t('확인 주기')}">
          ${hours.map((h) => `<button type="button" data-update-hours="${h}" class="${h === s.auto_update_hours ? 'on' : ''}">${hoursLabel(h)}</button>`).join('')}
        </div>
      </div>`;
  }
  let updateTimer = null;
  async function loadUpdate() {
    try { update = await U().api('/api/update'); } catch { /* shown as "checking" until the next try */ }
    if (overlay && !overlay.hidden && tab === 'update') render();
    // while the server restarts the answer changes by itself: keep asking until it is back with the new version
    clearTimeout(updateTimer);
    if (update?.restarting && overlay && !overlay.hidden) updateTimer = setTimeout(loadUpdate, 3000);
  }
  async function updateNow() {
    if (updateBusy) return;
    updateBusy = true; render();
    try {
      update = await U().api('/api/update/check', { method: 'POST' });
      if (update.restarting) U().toast(t('새 버전을 받았습니다. 서버를 다시 시작합니다.'), 'success', 4000);
      else if (update.result === 'current') U().toast(t('이미 최신 버전입니다.'), 'success', 2500);
      else if (update.result !== 'updated') U().toast(update.message || t('확인하지 못했습니다.'), 'warn', 6000);
    } catch (error) { U().toast(error.message, 'error'); }
    updateBusy = false;
    if (update?.restarting) { clearTimeout(updateTimer); updateTimer = setTimeout(loadUpdate, 6000); }
    render();
  }

  async function saveServer(changes) {
    const seq = ++saveSeq;
    try {
      const data = await U().api('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) });
      if (seq !== saveSeq) return;
      server = data;
      render();
      U().toast(t('설정을 저장했습니다.'), 'success', 1800);
    } catch (error) {
      U().toast(error.message, 'error');
      render();
    }
  }
  // Interface language: the server sets the cookie, then the page reloads in the chosen language.
  let languageBusy = false;
  async function setLanguage(lang) {
    if (languageBusy || !lang || lang === t.lang) return;
    languageBusy = true;
    try {
      await U().api('/api/settings/language', { method: 'PUT', body: { lang } });
      location.reload();
    } catch (error) {
      languageBusy = false;
      U().toast(error.message, 'error');
    }
  }

  function onClick(event) {
    if (event.target === overlay || event.target.closest('[data-close]')) { close(); return; }
    const tabBtn = event.target.closest('[data-tab]');
    if (tabBtn) { selectTab(tabBtn.dataset.tab); return; }
    if (tab === 'keys' && event.target.closest('.ud-set-body') && onKeysClick(event)) return;
    if (event.target.closest('[data-two-factor]')) { window.UnivDashTwoFactor.open(loadTwoFactor); return; }
    if (event.target.closest('[data-passkey-add]')) { addPasskey(); return; }
    const pkRename = event.target.closest('[data-passkey-rename]');
    if (pkRename) { renamePasskey(pkRename); return; }
    const pkRemove = event.target.closest('[data-passkey-remove]');
    if (pkRemove) { removePasskey(pkRemove); return; }
    if (event.target.closest('[data-password-change]')) { changePassword(); return; }
    const bye = event.target.closest('[data-logout]');
    if (bye) { logout(bye.dataset.logout === '/logout-all'); return; }
    const out = event.target.closest('[data-device-out], [data-devices-others]');
    if (out) { deviceOut(out); return; }
    if (event.target.closest('[data-devices-reload]')) { devices = null; render(); loadDevices(); return; }
    const sw = event.target.closest('[data-switch]');
    if (sw) {
      if (sw.dataset.switch.startsWith('server:')) {
        // a server setting (saved on the server, not in this browser)
        const name = sw.dataset.switch.slice(7);
        if (server) saveServer({ [name]: !server.settings[name] });
        return;
      }
      const all = Object.values(SWITCHES).flat();
      const item = all.find(([id]) => id === sw.dataset.switch);
      if (!item) return;
      const next = !item[3]();
      item[4](next);
      if (SWITCHES.editor.includes(item)) changed(item[0]);
      sw.classList.toggle('on', next);
      sw.setAttribute('aria-checked', String(next));
      if (item[0] === 'haptics' && next) U().haptic(10);
      // The permission request must happen inside this click for the browser to ask
      if (item[0] === 'notify-desktop' && window.UnivDashPush) showPush(window.UnivDashPush.sync({ ask: next }));
      return;
    }
    if (event.target.closest('[data-push-test]')) {
      const push = window.UnivDashPush;
      if (!push) return;
      if (!U().settings.get('notify-desktop')) {
        U().settings.set('notify-desktop', true);
        render();
      }
      const test = push.test();
      showPush(test.then(() => push.status()));
      test.then(() => U().toast(t('테스트 알림을 보냈습니다. 안 보이면 OS 알림 설정에서 브라우저 알림이 켜져 있는지 확인해 주십시오.'), 'success', 6000))
        .catch((error) => U().toast(error.message, 'error'));
      return;
    }
    const language = event.target.closest('[data-lang]');
    if (language) { setLanguage(language.dataset.lang); return; }
    const layout = event.target.closest('[data-layout]');
    if (layout) {
      const swapped = layout.dataset.layout === 'files-left';
      document.documentElement.classList.toggle('ws-swapped', swapped);
      raw.set('univdash-ws-swapped', swapped);
      window.dispatchEvent(new Event('resize'));   // refit the terminal size
      render();
      return;
    }
    const every = event.target.closest('[data-interval]');
    if (every) { U().settings.set('sysmon-interval', Number(every.dataset.interval)); render(); return; }
    const font = event.target.closest('[data-font]');
    if (font) {
      const now = Number(U().settings.get('editor-font')) || 13;
      const index = FONT_SIZES.indexOf(now);
      const next = FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, (index < 0 ? 2 : index) + Number(font.dataset.font)))];
      U().settings.set('editor-font', next);
      render();
      return;
    }
    if (event.target.closest('[data-update-now]')) { updateNow(); return; }
    const updateHours = event.target.closest('[data-update-hours]');
    if (updateHours && server) { saveServer({ auto_update_hours: Number(updateHours.dataset.updateHours) }); return; }
    const upload = event.target.closest('[data-upload]');
    if (upload) { saveServer({ upload_max_mb: Number(upload.dataset.upload) }); return; }
    if (event.target.closest('[data-open-theme]')) {
      close();
      document.querySelector('[data-theme-settings]')?.click();
    }
  }

  function onChange(event) {
    if (!server) return;
    if (event.target.closest('[data-upload-input], [data-upload-unit]')) {
      const box = event.target.closest('.ud-set-number');
      const amount = Number(box.querySelector('[data-upload-input]').value);
      const unit = box.querySelector('[data-upload-unit]').value;
      const value = Math.round(amount * (unit === 'GB' ? 1024 : 1));
      const limit = server.limits.upload_max_mb;
      if (!Number.isFinite(amount) || value < 1 || value > limit) {
        U().toast(t('1MB ~ {max} 사이로 넣어 주십시오.', { max: mb(limit) }), 'error');
        render();
        return;
      }
      if (value !== server.settings.upload_max_mb) saveServer({ upload_max_mb: value });
      return;
    }
    const textField = event.target.closest('[data-server-text]');
    if (textField) {
      // Enter · leaving the field · the Save button (which takes the focus away) all end up here
      const value = textField.value.trim().replace(/\s+/g, ' ');
      if (value !== server.settings[textField.dataset.serverText]) saveServer({ [textField.dataset.serverText]: value }).then(applySiteName);
      return;
    }
    const field = event.target.closest('[data-server]');
    if (!field) return;
    const name = field.dataset.server;
    const value = Number(field.value);
    if (value === server.settings[name]) return;
    saveServer({ [name]: value });
  }

  function build() {
    overlay = document.createElement('div');
    overlay.className = 'ud-settings-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="ud-settings-modal" role="dialog" aria-modal="true" aria-labelledby="udSettingsTitle">
        <nav class="ud-set-nav" aria-label="${t('설정 항목')}">
          <h3 id="udSettingsTitle"><i class="fas fa-gear"></i> ${t('설정')}</h3>
          <div class="ud-set-tabs" role="tablist">
            ${TABS.map((item) => `<button type="button" role="tab" data-tab="${item.id}"><i class="fas ${item.icon}"></i><span><b>${esc(item.label)}</b><small>${esc(item.desc)}</small></span></button>`).join('')}
          </div>
        </nav>
        <div class="ud-set-pane">
          <div class="ud-set-head">
            <h4 class="ud-set-pane-title"></h4>
            <button type="button" class="pmd-theme-close" data-close aria-label="${t('닫기')}">&times;</button>
          </div>
          <div class="ud-set-body" role="tabpanel"></div>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', onClick);
    overlay.addEventListener('change', (event) => {
      if (event.target.matches('[data-keys-file]')) { readImport(event.target.files?.[0]); event.target.value = ''; return; }
      onChange(event);
    });
    overlay.addEventListener('input', (event) => {
      if (!event.target.matches('[data-keys-search]')) return;
      keyQuery = event.target.value;
      overlay.querySelector('[data-keys-list]').innerHTML = keyList();
    });
    overlay.addEventListener('dblclick', (event) => {
      const row = event.target.closest('.ud-keys-row');
      if (row && !event.target.closest('button')) startRecording(row.dataset.keyId, 'edit');
    });
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); event.target.blur(); }
      const tabBtn = event.target.closest?.('[data-tab]');
      if (tabBtn && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        const i = TABS.findIndex((item) => item.id === tab) + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1);
        selectTab(TABS[(i + TABS.length) % TABS.length].id);
        overlay.querySelector(`[data-tab="${tab}"]`).focus();
      }
    });
  }

  async function open(tabId) {
    if (!overlay) build();
    if (tabId && TABS.some((item) => item.id === tabId)) { tab = tabId; raw.set(TAB_KEY, tabId); }
    lastFocus = document.activeElement;
    // Phone: when opened from the sidebar, close the sidebar
    if (!window.matchMedia('(min-width: 768px)').matches) document.getElementById('closeSidebarBtn')?.click();
    overlay.hidden = false;
    document.body.classList.add('ud-settings-open');
    render();
    overlay.querySelector('.ud-set-body').scrollTop = 0;
    if (!coarse) overlay.querySelector('[data-close]').focus({ preventScroll: true });
    overlay.querySelector('.ud-set-tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    try {
      server = await U().api('/api/settings');
    } catch (error) {
      U().toast(error.message, 'error');
    }
    if (!overlay.hidden) render();
    if (tab === 'devices') { loadDevices(); loadTwoFactor(); loadPasskeys(); }
    if (tab === 'update') loadUpdate();
  }
  function close() {
    if (!overlay || overlay.hidden) return;
    if (recording) { recording = null; K()?.resume(); }
    importing = null;
    overlay.hidden = true;
    document.body.classList.remove('ud-settings-open');
    lastFocus?.focus?.({ preventScroll: true });
  }

  function init() {
    document.addEventListener('click', (event) => {
      if (event.target.closest('[data-app-settings]')) { event.preventDefault(); open(); }
    });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && overlay && !overlay.hidden) { event.preventDefault(); close(); }
    });
    // Values changed in another tab are reflected in the open window too
    window.addEventListener('univdash:settings', () => { if (overlay && !overlay.hidden) render(); });
    window.addEventListener('univdash:keybindings', () => { if (overlay && !overlay.hidden && tab === 'keys' && !recording) refreshKeys(); });
    window.UnivDashKeys?.register('app.settings', () => { open(); });
    window.UnivDashKeys?.register('app.logout', () => { logout(false); });
    window.UnivDashKeys?.register('app.keybindings', () => { open('keys'); });
    window.UnivDashSettings = { open, close };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
