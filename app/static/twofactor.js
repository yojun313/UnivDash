// Two-factor authentication (authenticator app codes), enrolled in the browser.
//  - asks once after sign-in whether to turn it on, together with adding a passkey (later / don't ask again
//    are remembered on the server)
//  - Settings › Signed-in devices has the same switch (window.UnivDashTwoFactor.open)
// The secret is created and checked on the server; the QR code is drawn there too, so nothing leaves the site.
(function () {
  'use strict';
  const U = () => window.UnivDash;
  const ui = () => window.UnivDashUI;
  const esc = (value) => U().escapeHtml(String(value ?? ''));
  const ASKED = 'univdash-2fa-asked';

  const status = () => U().api('/api/auth/totp');

  // Enrolment: QR code / key → the user types the 6-digit code the app shows → on.
  async function enroll(onDone) {
    let data;
    try { data = await U().api('/api/auth/totp/setup', { method: 'POST' }); }
    catch (error) { U().toast(error.message, 'error'); return; }
    ui().infoSheet({
      title: t('이중 인증 등록'),
      subtitle: t('인증 앱(Google Authenticator, 1Password, iOS 암호 앱 등)으로 등록한 뒤, 앱에 표시된 6자리 코드를 입력하십시오.'),
      bodyHtml: `<div class="tfa">
          ${data.qr ? `<div class="tfa-qr">${data.qr}</div>` : ''}
          <ol class="cx-steps">
            <li><span>${t('인증 앱에서 QR 코드를 스캔하거나, 아래 설정 키를 직접 입력하십시오.')}</span>
              <code class="tfa-key">${esc(data.secret)}</code>
              <span class="tfa-links"><button type="button" class="ud-set-btn" data-tfa-copy><i class="fas fa-copy"></i> ${t('키 복사')}</button>
              <a class="ud-set-btn" href="${esc(data.uri)}"><i class="fas fa-arrow-up-right-from-square"></i> ${t('이 기기의 인증 앱으로 열기')}</a></span></li>
            <li><span>${t('앱에 표시된 6자리 코드를 입력하십시오.')}</span>
              <form class="cx-code-form" data-tfa-form><input type="text" class="input-glass" inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" placeholder="000000" aria-label="${t('인증 코드')}" required><button type="submit" class="btn-glow">${t('등록')}</button></form></li>
          </ol>
          <p class="cx-note">${t('등록하면 이 브라우저는 로그인 상태를 유지하고, 다른 기기는 모두 로그아웃됩니다. 다음 로그인부터 비밀번호와 함께 코드를 입력해야 합니다.')}</p>
        </div>`,
      onMount(body) {
        body.querySelector('[data-tfa-copy]').addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(data.secret.replace(/\s/g, '')); U().toast(t('설정 키를 복사했습니다.'), 'success'); }
          catch (error) { U().toast(t('복사하지 못했습니다. 키를 직접 선택해 복사하십시오.'), 'error'); }
        });
        const form = body.querySelector('[data-tfa-form]');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('button');
          button.disabled = true;
          try {
            await U().api('/api/auth/totp/enable', { method: 'POST', body: { code: form.querySelector('input').value.replace(/\s/g, '') } });
            ui().closeSheet();
            U().toast(t('이중 인증을 켰습니다. 다음 로그인부터 인증 코드를 입력합니다.'), 'success');
            onDone?.();
          } catch (error) {
            U().toast(error.message, 'error');
            button.disabled = false;
            form.querySelector('input').select();
          }
        });
        setTimeout(() => form.querySelector('input').focus(), 60);
      },
    });
  }

  // Turning it off needs the password and a current code.
  function disable(onDone) {
    ui().formSheet({
      title: t('이중 인증 끄기'),
      subtitle: t('비밀번호와 인증 앱의 현재 코드를 입력하십시오. 끄면 비밀번호만으로 로그인할 수 있게 됩니다.'),
      fields: [
        { name: 'password', label: t('비밀번호'), type: 'password', maxlength: 256, autocomplete: 'current-password' },
        { name: 'code', label: t('인증 코드'), maxlength: 7, placeholder: '000000' },
      ],
      submitLabel: t('끄기'),
      async onSubmit(values) {
        await U().api('/api/auth/totp/disable', { method: 'POST', body: { password: values.password || '', code: String(values.code || '').replace(/\s/g, '') } });
        U().toast(t('이중 인증을 껐습니다.'), 'success');
        onDone?.();
      },
    });
  }

  async function open(onDone) {
    let current;
    try { current = await status(); } catch (error) { U().toast(error.message, 'error'); return; }
    if (current.source === 'env') { U().toast(t('이중 인증이 서버 설정(.env)으로 관리되고 있어 여기서 바꿀 수 없습니다.'), 'info'); return; }
    if (current.enabled) disable(onDone); else enroll(onDone);
  }

  // Adding a passkey asks for the password first, so a borrowed session cannot leave itself a way back in.
  function addPasskey(onDone) {
    const ua = navigator.userAgent;
    const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : t('이 기기');
    ui().formSheet({
      title: t('패스키 추가'),
      subtitle: t('비밀번호를 확인한 뒤, 이 기기(또는 휴대폰 · 보안 키)에 패스키를 만듭니다.'),
      fields: [
        { name: 'name', label: t('이름 (구분용)'), value: device, maxlength: 40 },
        { name: 'password', label: t('비밀번호'), type: 'password', maxlength: 256, autocomplete: 'current-password' },
      ],
      submitLabel: t('계속'),
      async onSubmit(values) {
        await window.UnivDashPasskey.register(values.password || '', (values.name || '').trim());
        U().toast(t('패스키를 등록했습니다. 다음부터 로그인 화면에서 「패스키로 로그인」을 누르면 됩니다.'), 'success');
        setTimeout(() => onDone?.(), 400);   // after this sheet has closed
      },
    });
  }

  // Right after sign-in: offer a passkey and two-factor codes, whichever is not set up yet.
  // After one is done the other is offered again, so both can be set up in one go.
  async function ask(again) {
    if (!again) {
      try { if (sessionStorage.getItem(ASKED)) return; sessionStorage.setItem(ASKED, '1'); } catch (error) { /* storage unavailable: ask on this page only */ }
    }
    let current;
    try { current = await status(); } catch (error) { return; }
    const passkey = current.passkey_prompt && !!window.UnivDashPasskey?.supported();
    const totp = current.prompt;
    if ((!passkey && !totp) || document.getElementById('sheetOverlay')?.hidden === false) return;   // another dialog is open: ask at the next page
    const next = () => ask(true);
    ui().actionSheet({
      title: passkey && totp ? t('패스키나 이중 인증을 등록하시겠습니까?') : passkey ? t('패스키를 등록하시겠습니까?') : t('이중 인증을 등록하시겠습니까?'),
      subtitle: passkey && totp
        ? t('패스키는 비밀번호 없이 지문 · 얼굴 · 기기 잠금으로 로그인하게 해 주고, 이중 인증은 비밀번호가 유출되어도 인증 앱의 코드 없이는 로그인할 수 없게 합니다. 이 대시보드는 터미널에 입력할 수 있으므로 둘 다 등록하기를 권장합니다.')
        : passkey ? t('패스키를 등록하면 비밀번호 없이 지문 · 얼굴 · 기기 잠금으로 로그인할 수 있습니다. 가짜 사이트에서는 동작하지 않아 피싱에도 안전합니다.')
          : t('비밀번호가 유출되어도 인증 앱의 코드 없이는 로그인할 수 없게 됩니다. 이 대시보드는 터미널에 입력할 수 있으므로 등록을 권장합니다.'),
      actions: [
        ...(passkey ? [{ icon: 'fa-fingerprint', label: t('패스키 등록'), desc: t('이 기기 · 휴대폰 · 보안 키에 만듭니다 (비밀번호 확인 후)'), onClick: () => setTimeout(() => addPasskey(next), 250) }] : []),
        ...(totp ? [{ icon: 'fa-shield-halved', label: passkey ? t('이중 인증 등록') : t('지금 등록'), desc: t('인증 앱으로 QR 코드를 스캔합니다 (1분 정도)'), onClick: () => enroll(() => setTimeout(next, 400)) }] : []),
        { icon: 'fa-clock', label: t('나중에'), desc: t('다음 로그인 때 다시 묻습니다'), onClick: () => {} },
        { icon: 'fa-ban', label: t('다시 묻지 않기'), desc: t('설정 › 로그인 · 보안에서 언제든 등록할 수 있습니다'), onClick: () => { U().api('/api/auth/totp/dismiss?all=true', { method: 'POST' }).catch(() => {}); } },
      ],
    });
  }

  window.UnivDashTwoFactor = { open, status };
  if (document.readyState === 'complete') setTimeout(() => ask(), 800);
  else window.addEventListener('load', () => setTimeout(() => ask(), 800));
})();
