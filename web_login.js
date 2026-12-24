// 🌐 Login providers on the website (slices P + G, 1–2 Dec 2026). Served only by the website: _web_page_html puts it in
// <head>, before index.html's own script, whose webDrawAuth() / webRoute() call wlAuthHtml / wlAuthWire / wlRoute.
// The Telegram Mini App never loads it. "Continue with Google" only when WEB.login_google (WEB_LOGIN_GOOGLE on the
// shop, with the client configured): our own button (Google's branding: white, the four-colour G, "Continue with
// Google"); the page only navigates to Google and back, nothing of Google's is loaded here. The account sheet shows
// the ways to log in, with connect / disconnect where it is safe (the server enforces the same rules). Texts from the
// server are set with textContent.
// Slice T (1–2 Dec 2026, behind WEB.login_telegram = WEB_LOGIN_TELEGRAM): "Log in with Telegram" (Telegram's own login
// page and back, like Google), the Telegram customer's account rows (Telegram connected, "press Start" card with a
// re-check, credits balance, the "also email me when an order is ready" switch: no details in it, owner 6 Dec 2026), Telegram error texts (#login_error=tg_…).
const WL_G='<svg class="wl-g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const WL_ERRORS={
  cancelled:'Google sign-in was cancelled.',
  expired:'That sign-in took too long or was opened in another browser. Please try again.',
  unavailable:'Google could not be reached just now. Please try again, or use your email.',
  unverified:'Google hasn\'t confirmed this email address. Please use your email and password.',
  invite:'New accounts are by invitation only for now.',
  closed:'New accounts can\'t be created right now. Please try again later.',
  blocked:'This account is blocked. Please contact us on WhatsApp.',
  taken:'That Google account (or this email\'s account) is already connected to another Google account here.',
  busy:'Too many attempts. Please wait a while and try again.',
  invalid:'Google sign-in could not be checked. Please try again.',
  failed:'Google sign-in didn\'t work. Please try again, or use your email.',
  tg_cancelled:'Telegram login was cancelled.',
  tg_expired:'That login took too long or was opened in another browser. Please try again.',
  tg_unavailable:'Telegram could not be reached just now. Please try again, or use your email.',
  tg_invalid:'Telegram login could not be checked. Please try again.',
  tg_failed:'Telegram login didn\'t work. Please try again, or use your email.',
  tg_busy:'Too many attempts. Please wait a while and try again.',
  tg_admin:'The admin account can\'t be used on the website.',
  tg_coworker:'Coworker accounts order in the Telegram bot.',
  tg_invite:'The website is by invitation only for now.',
  tg_closed:'New accounts can\'t be created right now. Please try again later.',
  tg_blocked:'This account is blocked. Please contact us on WhatsApp.',
  tg_start:'Telegram login isn\'t ready yet. Please use email or Google for now, or try again later.',
  tg_username:'Telegram login isn\'t ready yet. Please use email or Google for now, or try again later.',
  tg_unconfirmed:'Telegram login isn\'t available right now. Please use your email, or order in @MedicAccounts_bot.'
};
const WL_TG='<svg class="wl-tgi" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#fff"/><path fill="#2AABEE" d="M5.4 11.8l11.6-4.5c.54-.2 1 .13.83.94l-1.98 9.3c-.15.66-.54.82-1.1.51l-3-2.22-1.45 1.4c-.16.16-.3.3-.6.3l.21-3.05 5.56-5.02c.24-.21-.05-.33-.38-.12l-6.87 4.33-2.96-.92c-.64-.2-.66-.64.14-.95z"/></svg>';
function wlTgOn(){ return !!(WEB&&WEB.login_telegram); }
function wlTg(){ return (WEB_ME&&WEB_ME.telegram)||null; }
let wlPending=null;   // {code,email}: a Google sign-in waiting for the account's password
function wlOn(){ return !!(WEB&&WEB.login_google); }
function wlMethods(){ return (WEB_ME&&WEB_ME.methods)||null; }
function wlGoogleBtn(id,label){ return '<button type="button" class="wl-google" id="'+id+'">'+WL_G+'<span>'+label+'</span></button>'; }
// Log in and Create an account side by side (owner, 24 Dec 2026): new customers used to land on "Log in" with only a small
// link to an account of their own.
function wlTabs(view){
  const t=(v,l)=>'<button type="button" class="wl-tab'+(v===view?' on':'')+'" data-wl="'+v+'" aria-pressed="'+(v===view)+'">'+l+'</button>';
  return '<div class="wl-tabs" role="group" aria-label="Log in or create an account">'+t('login','Log in')+t('register','Create an account')+'</div>';
}
function wlAuthHtml(view,h){
  if(view==='login'||view==='register'){
    const m=h.match(/^<div class="web-note"[^>]*><\/div>/), at=m?m[0].length:0;
    h=h.slice(0,at)+wlTabs(view)+h.slice(at);
  }
  if((view==='login'||view==='register')&&(wlOn()||wlTgOn())){
    const tgb=wlTgOn()?'<button type="button" class="wl-tg" id="wlTelegram">'+WL_TG+'<span>Log in with Telegram</span></button>'
      +'<div class="wl-fine" style="margin:2px 2px 8px">Already buy from us on Telegram? Log in with it to see your orders here. Opens Telegram\'s login page; if it doesn\'t load, come back and use '+(wlOn()?'email or Google':'your email')+'.</div>':'';
    const top=tgb+(wlOn()?wlGoogleBtn('wlGoogle','Continue with Google'):'')+'<div class="wl-or"><span>or with your email</span></div>';
    const at=h.indexOf(wlTabs(view))+wlTabs(view).length;
    h=h.slice(0,at)+top+h.slice(at);
    h+='<div class="wl-fine">By continuing you agree to our handling of your data: <a href="#privacy" class="wl-a">Privacy</a>.</div>';
  }else if(view==='account'&&WEB_SESSION){
    if(wlTg()){   // a Telegram customer: no inbox here (their messages are in Telegram), confirmed by Telegram itself
      h=h.replace(/<button class="btn sec" id="waInbox"[^>]*>[^<]*<\/button>/,'')
         .replace('✅ Email confirmed','✅ Logged in with Telegram');
    }
    const at=h.indexOf('<div id="webAuthMsg"');
    if(at>=0) h=h.slice(0,at)+wlTgHtml()+wlMethodsHtml()+h.slice(at);
  }else if(view==='oauthpw'){
    h='<div class="wl-p">You already have an account with <strong id="wlPwEmail"></strong>. Enter its password once to connect Google; after that, "Continue with Google" logs you in.</div>'
      +webField('wlPw','Password','password','current-password')
      +'<div id="webAuthMsg" class="t-meta" style="min-height:18px;margin:8px 2px"></div><button class="btn" id="wlPwGo">Connect Google and log in</button>'
      +'<div style="font-size:13px;margin-top:12px">'+webLink('forgot','Forgot your password?')+'</div>';
  }else if(view==='tgopen'){   // the Mini App's "Open the website" link, or a Telegram login that came back in another browser: never logged in silently (it may have been sent by someone else)
    const lg=!!(wlPending&&wlPending.via==='login');
    h='<div class="wl-p">'+(lg?'Log in as the Telegram account':'Open the website as the Telegram account')+' <strong id="wlTgWho"></strong>?</div>'
      +(lg?'<div class="wl-card">Telegram brought you back in a different browser from the one you started in. Continue only if <b>you</b> just pressed "Log in with Telegram" on this site. If someone sent you this link, press Cancel: you would be ordering inside <b>their</b> account.</div>'
          :'<div class="wl-card">Continue only if <b>you</b> just pressed "Open the website" in our Telegram shop. If someone sent you this link, press Cancel: you would be ordering inside <b>their</b> account.</div>')
      +(WEB_SESSION?'<div class="wl-fine" style="margin:0 2px 10px">You are logged in here already; continuing switches this browser to the Telegram account.</div>':'')
      +'<div id="webAuthMsg" class="t-meta" style="min-height:18px;margin:8px 2px"></div><button class="btn" id="wlTgGo" style="margin-bottom:8px">Continue</button><button class="btn sec" id="wlTgNo">Cancel</button>';
  }else if(view==='privacy'){
    h=wlPrivacyHtml();
  }
  return h;
}
function wlTgHtml(){
  const t=wlTg(); if(!t) return '';
  let r='';
  if(!t.reachable) r+='<div class="wl-card" id="wlStartCard"><b>One step before you order</b><div class="wl-p" style="margin:4px 0 8px">Open <a class="wl-a" href="https://t.me/MedicAccounts_bot" target="_blank" rel="noopener">@MedicAccounts_bot</a> on Telegram and press <b>Start</b>, so we can deliver your orders there.</div>'
    +'<button type="button" class="btn" id="wlRecheck">I\'ve pressed Start</button></div>';
  r+='<div class="wl-p" id="wlCredits" style="margin:0 2px 10px"></div>';
  if(t.email_ok) r+='<label class="wl-row wl-switch"><input type="checkbox" id="wlNotify"'+(t.notify_email?' checked':'')+'><span class="wl-t"><b>Also email me when an order is ready</b><span>Deliveries always come to you on Telegram and under My subscriptions; the email only says it is ready.</span></span></label>';
  return r;
}
function wlMethodsHtml(){
  const m=wlMethods(); if(!m) return '';
  let r='<div class="sl" style="margin-top:2px">Ways to log in</div><div class="wl-box">';
  if(m.telegram) r+='<div class="wl-row"><span class="wl-i">'+WL_TG+'</span><span class="wl-t"><b>Telegram</b><span id="wlTgTx"></span></span><span class="wl-ok">Connected</span></div>';
  if(m.email||!m.telegram) r+='<div class="wl-row"><span class="wl-i">✉️</span><span class="wl-t"><b>Email and password</b><span id="wlEmailTx"></span></span>'
    +(m.password?'<span class="wl-ok">On</span>':(m.email?'<button type="button" class="wl-mini" id="wlSetPw">Set a password</button>':''))+'</div>';
  if(m.google||(wlOn()&&!m.telegram)){
    r+='<div class="wl-row"><span class="wl-i">'+WL_G+'</span><span class="wl-t"><b>Google</b><span id="wlGoogleTx"></span></span>'
      +(m.google?(m.password||m.telegram?'<button type="button" class="wl-mini" id="wlUnlink">Disconnect</button>':'<span class="wl-ok">On</span>')
        :'<button type="button" class="wl-mini" id="wlLink">Connect</button>')+'</div>';
    if(!m.google&&m.password) r+='<div id="wlLinkPw" style="display:none">'+webField('wlLinkPass','Your password, to connect Google','password','current-password')
      +'<button class="btn" id="wlLinkGo" style="margin-top:8px">Continue with Google</button></div>';
    if(m.google&&!m.password&&!m.telegram) r+='<div class="wl-fine" style="margin-top:6px">To disconnect Google, set a password first.</div>';
  }
  return r+'</div>';
}
function wlAuthWire(view,b){
  b.querySelectorAll('.wl-tab').forEach(t=>t.onclick=()=>{   // the other one: the note and a typed email stay
    if(t.dataset.wl===view) return;
    const em=(document.getElementById('waEmail')||{}).value||'';
    webOpenAuth(t.dataset.wl,webAuthNote);
    const e=document.getElementById('waEmail'); if(e&&em) e.value=em;
    const on=document.querySelector('#webAuthBody .wl-tab.on'); if(on) on.focus();
  });
  const g=document.getElementById('wlGoogle'); if(g) g.onclick=()=>wlStart('login');
  const tb=document.getElementById('wlTelegram'); if(tb) tb.onclick=()=>wlStart('login',null,'telegram');
  if(view==='account'){
    const m=wlMethods()||{}, t=wlTg();
    if(m.telegram){
      const tt=document.getElementById('wlTgTx'); if(tt) tt.textContent=m.telegram.username?'@'+m.telegram.username:'Your Telegram account';
      const me=document.getElementById('waMe'); if(me&&!me.textContent) me.textContent=m.telegram.username?'@'+m.telegram.username+' (Telegram)':'your Telegram account';
    }
    if(t){
      const cr=document.getElementById('wlCredits'); if(cr) cr.textContent=(+t.credits>0)?('Your credits: '+(+t.credits)+'. Use them in the Telegram shop (@MedicAccounts_bot).'):'';
      const rc=document.getElementById('wlRecheck'); if(rc) rc.onclick=async()=>{ rc.disabled=true; const d=await webApi('POST','tg_recheck',{}); rc.disabled=false;
        if(d.ok&&d.reachable){ await wlRefreshMe(); webAuthNote=d.message||''; webDrawAuth(); } else webMsg(d.message||d.error||'Please try again.'); };
      const nt=document.getElementById('wlNotify'); if(nt) nt.onchange=async()=>{ nt.disabled=true; const d=await webApi('POST','notify_email',{on:nt.checked}); nt.disabled=false;
        if(d.ok){ if(WEB_ME&&WEB_ME.telegram) WEB_ME.telegram.notify_email=!!d.notify_email; webMsg(d.message||'',true); } else { nt.checked=!nt.checked; webMsg(d.error||'Please try again.'); } };
    }
    const et=document.getElementById('wlEmailTx'); if(et) et.textContent=m.email?(m.password?m.email:m.email+' · no password yet'):'Not set';
    const gt=document.getElementById('wlGoogleTx'); if(gt) gt.textContent=m.google?('Connected'+(m.google.email?' · '+m.google.email:'')):'Not connected';
    const sp=document.getElementById('wlSetPw'); if(sp) sp.onclick=async()=>{ sp.disabled=true; const d=await webApi('POST','forgot',{email:m.email}); sp.disabled=false;
      webMsg(d.ok?'We emailed you a link to set your password. Check your inbox (and spam folder).':(d.error||'Please try again.'),d.ok); };
    const ln=document.getElementById('wlLink'); if(ln) ln.onclick=()=>{ if(m.password){ const box=document.getElementById('wlLinkPw'); if(box){ box.style.display='block'; const i=document.getElementById('wlLinkPass'); if(i) i.focus(); } } else wlStart('link'); };
    const lg=document.getElementById('wlLinkGo'); if(lg) lg.onclick=()=>wlStart('link',webVal('wlLinkPass'));
    const lp=document.getElementById('wlLinkPass'); if(lp) lp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); lg.click(); } });
    const un=document.getElementById('wlUnlink'); if(un) un.onclick=async()=>{
      if(!confirm('Disconnect Google from your account? You will log in with your email and password.')) return;
      un.disabled=true; const d=await webApi('POST','unlink',{provider:'google'}); un.disabled=false;
      if(d.ok){ await wlRefreshMe(); webAuthNote=d.message||''; webDrawAuth(); } else webMsg(d.error||'Please try again.');
    };
  }else if(view==='oauthpw'){
    document.getElementById('webAuthTitle').textContent='Connect Google';
    const e=document.getElementById('wlPwEmail'); if(e) e.textContent=(wlPending&&wlPending.email)||'this email';
    const go=document.getElementById('wlPwGo'), pw=document.getElementById('wlPw');
    if(go) go.onclick=async()=>{ if(!wlPending){ webOpenAuth('login',WL_ERRORS.expired); return; } go.disabled=true; await wlFinish(wlPending.code,webVal('wlPw')); go.disabled=false; };
    if(pw) pw.addEventListener('keydown',ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); go.click(); } });
  }else if(view==='tgopen'){
    document.getElementById('webAuthTitle').textContent=(wlPending&&wlPending.via==='login')?'Log in with Telegram':'Open the website';
    const w=document.getElementById('wlTgWho'); if(w) w.textContent=(wlPending&&wlPending.tg)||'from our Telegram shop';
    const go=document.getElementById('wlTgGo'), no=document.getElementById('wlTgNo');
    if(go) go.onclick=async()=>{ if(!wlPending){ webOpenAuth('login',WL_ERRORS.expired); return; } go.disabled=true; await wlFinish(wlPending.code,null,true); go.disabled=false; };
    if(no) no.onclick=()=>{ wlPending=null; webCloseAuth(); };
  }else if(view==='privacy'){
    document.getElementById('webAuthTitle').textContent='Privacy';
  }
}
async function wlRefreshMe(){ const d=await webApi('GET','me'); if(d&&d.ok){ WEB_ME=d; } }
async function wlStart(intent,password,provider){
  if(intent==='link'&&wlMethods()&&wlMethods().password&&!password){ webMsg('Enter your password to connect Google.'); return; }
  try{ webSaveCart(); }catch(e){}
  const body={provider:provider||'google',intent}; if(password) body.password=password;
  const d=await webApi('POST','oauth_start',body);
  if(d.ok&&typeof d.url==='string'&&/^https:\/\//.test(d.url)){ location.href=d.url; return; }
  webMsg(d.error||'Please try again.');
}
async function wlFinish(code,password,confirm){
  const body={code}; if(password) body.password=password; if(confirm) body.confirm=true;
  const d=await webApi('POST','oauth_finish',body);
  if(d.ok&&d.tok){ wlPending=null; return webLoggedIn(d); }
  if(d.ok&&d.linked){ wlPending=null; await wlRefreshMe(); return webOpenAuth('account',d.message||''); }
  if(d.confirm_telegram&&!confirm){ wlPending={code,tg:d.telegram||'',via:d.via||''}; return webOpenAuth('tgopen'); }
  if(d.need_password){ wlPending={code,email:d.email||''}; if(webAuthView==='oauthpw'&&password) return webMsg(d.error); return webOpenAuth('oauthpw'); }
  if(webAuthView==='oauthpw'&&wlPending&&(d._status===403||d._status===429)) return webMsg(d.error||'Please try again.');
  wlPending=null; webOpenAuth('login',d.error||WL_ERRORS.failed);
}
function wlRoute(hsh){
  let note=''; try{ note=sessionStorage.getItem('medic_web_note')||''; sessionStorage.removeItem('medic_web_note'); }catch(e){}
  if(note&&!hsh&&WEB_SESSION){ webOpenAuth('account',note); return true; }   // e.g. "Google sign-in was disconnected" after a reset
  let m=hsh.match(/^#oauth=([A-Za-z0-9_-]{43})$/);
  if(m){ wlFinish(m[1]); return true; }
  m=hsh.match(/^#login_error=([a-z_]{1,20})$/);
  if(m){ webOpenAuth('login',WL_ERRORS[m[1]]||WL_ERRORS.failed);   // shown as a warning box, not a plain line (1 Dec 2026)
    const n=document.querySelector('#webAuthBody .web-note'); if(n) n.classList.add('wl-warn'); return true; }
  if(hsh==='#privacy'){ webOpenAuth('privacy'); return true; }
  return false;
}
function wlPrivacyHtml(){
  const p=t=>'<p class="wl-p">'+t+'</p>';
  return '<div class="wl-priv">'
    +p('<b>Medic Accounts (medicaccounts.app)</b> sells subscriptions to medical resources. This page says what we keep about you and why.')
    +p('<b>What we keep.</b> Your email address and, if you give them, your name and WhatsApp number; a password stored only as a one-way hash; your orders, payment receipts, the account details you send us for an order, the logins we deliver, and the messages you send us. If you sign in with Google we receive only your Google account\'s id and email address (nothing else from your Google account).')
    +p('<b>Why.</b> To run your account, take and deliver your orders, check payments, and answer you. Order and delivery emails are sent by our email provider. We don\'t sell your data or use it for advertising.')
    +p('<b>How long.</b> As long as you have an account and as the law requires for sales records. Log-in sessions end after 30 days without use.')
    +p('<b>Your choices.</b> You can disconnect Google under My account, and ask us to see, correct or delete your data on WhatsApp or Telegram (links under Contact).')
    +p('Last updated: 2 December 2026.')
    +'</div><button class="btn sec" onclick="webCloseAuth()">Close</button>';
}
// ── Show-password eye (owner, 7 Dec 2026). Every password field of the website's account sheet (log in, sign up, reset,
// confirm email, change password, the Google-connect password) and of the checkout's account details (#detForms, and the
// "details still needed" form) gets an eye button inside its right edge: type password ↔ text, the caret and value
// kept, autocomplete untouched. Back to hidden when its sheet or page closes and when a form's action button (.btn) is
// pressed: Log in, Change password, Continue to Payment … (Enter too: it clicks that button). The field is marked data-pw, so the checkout's saved copy (web_theme.js
// wtSecret) skips it even while it is shown as text. Website only: the Mini App never loads this file.
const WL_EYE_ON='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const WL_EYE_OFF='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M2 2l20 20"/></svg>';
const WL_EYE_IN='#webAuthOverlay,#detForms,#webDetOverlay';
function wlEyeSet(inp,show){
  const b=inp.parentNode&&inp.parentNode.querySelector('.wl-eye'); if(!b) return;
  const s=inp.selectionStart, e=inp.selectionEnd, dir=inp.selectionDirection;
  inp.type=show?'text':'password';
  const put=()=>{ try{ if(s!=null) inp.setSelectionRange(s,e,dir||'none'); }catch(_){} };
  put(); if(document.activeElement===inp&&window.requestAnimationFrame) requestAnimationFrame(put);   // Chromium resets it after the switch
  b.setAttribute('aria-pressed',show?'true':'false');
  b.setAttribute('aria-label',show?'Hide password':'Show password');
  b.innerHTML=show?WL_EYE_OFF:WL_EYE_ON;
}
function wlEyeAdd(inp){
  if(inp.hasAttribute('data-wl-eye')||!inp.parentNode) return;
  inp.setAttribute('data-wl-eye','1'); inp.setAttribute('data-pw','1'); inp.classList.add('wl-pwin');
  const box=document.createElement('span'); box.className='wl-pwbox';
  inp.parentNode.insertBefore(box,inp); box.appendChild(inp);
  const b=document.createElement('button'); b.type='button'; b.className='wl-eye';
  b.setAttribute('aria-label','Show password'); b.setAttribute('aria-pressed','false');
  if(inp.id) b.setAttribute('aria-controls',inp.id);
  b.innerHTML=WL_EYE_ON;
  b.addEventListener('mousedown',e=>e.preventDefault());   // a tap keeps the focus (and the caret) in the field
  b.addEventListener('click',e=>{ e.preventDefault(); wlEyeSet(inp,inp.type==='password'); });
  box.appendChild(b);
}
function wlEyeHide(root){ (root||document).querySelectorAll('input[data-wl-eye]').forEach(i=>{ if(i.type!=='password') wlEyeSet(i,false); }); }
function wlEyeScan(root){
  if(!root||!root.querySelectorAll) return;
  const all=root.matches&&root.matches('input[type=password]')?[root]:[...root.querySelectorAll('input[type=password]')];
  all.forEach(i=>{ if(i.closest(WL_EYE_IN)) wlEyeAdd(i); });
}
if(window.__WEB__&&window.MutationObserver){
  new MutationObserver(ms=>ms.forEach(m=>{
    if(m.type==='childList') m.addedNodes.forEach(n=>{ if(n.nodeType===1) wlEyeScan(n); });
    else if(m.target.classList&&(m.target.classList.contains('overlay')||m.target.classList.contains('page'))&&!m.target.classList.contains('on')) wlEyeHide(m.target);
  })).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  document.addEventListener('click',e=>{ if(e.target&&e.target.closest&&e.target.closest('button.btn')) wlEyeHide(); },true);   // a form's action button
  document.addEventListener('DOMContentLoaded',()=>wlEyeScan(document.body));
}
