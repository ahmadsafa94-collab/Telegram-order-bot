// 🌐 Login providers on the website (slices P + G, 1–2 Dec 2026). Served only by the website: _web_page_html puts it in
// <head>, before index.html's own script, whose webDrawAuth() / webRoute() call wlAuthHtml / wlAuthWire / wlRoute.
// The Telegram Mini App never loads it. "Continue with Google" only when WEB.login_google (WEB_LOGIN_GOOGLE on the
// shop, with the client configured): our own button (Google's branding: white, the four-colour G, "Continue with
// Google"); the page only navigates to Google and back, nothing of Google's is loaded here. The account sheet shows
// the ways to log in, with connect / disconnect where it is safe (the server enforces the same rules). Texts from the
// server are set with textContent.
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
  failed:'Google sign-in didn\'t work. Please try again, or use your email.'
};
let wlPending=null;   // {code,email}: a Google sign-in waiting for the account's password
function wlOn(){ return !!(WEB&&WEB.login_google); }
function wlMethods(){ return (WEB_ME&&WEB_ME.methods)||null; }
function wlGoogleBtn(id,label){ return '<button type="button" class="wl-google" id="'+id+'">'+WL_G+'<span>'+label+'</span></button>'; }
function wlAuthHtml(view,h){
  if((view==='login'||view==='register')&&wlOn()){
    const top=wlGoogleBtn('wlGoogle','Continue with Google')+'<div class="wl-or"><span>or with your email</span></div>';
    const m=h.match(/^<div class="web-note"[^>]*><\/div>/);
    h=m?m[0]+top+h.slice(m[0].length):top+h;
    h+='<div class="wl-fine">By continuing you agree to our handling of your data: <a href="#privacy" class="wl-a">Privacy</a>.</div>';
  }else if(view==='account'&&WEB_SESSION){
    const at=h.indexOf('<div id="webAuthMsg"');
    if(at>=0) h=h.slice(0,at)+wlMethodsHtml()+h.slice(at);
  }else if(view==='oauthpw'){
    h='<div class="wl-p">You already have an account with <strong id="wlPwEmail"></strong>. Enter its password once to connect Google; after that, "Continue with Google" logs you in.</div>'
      +webField('wlPw','Password','password','current-password')
      +'<div id="webAuthMsg" class="t-meta" style="min-height:18px;margin:8px 2px"></div><button class="btn" id="wlPwGo">Connect Google and log in</button>'
      +'<div style="font-size:13px;margin-top:12px">'+webLink('forgot','Forgot your password?')+'</div>';
  }else if(view==='privacy'){
    h=wlPrivacyHtml();
  }
  return h;
}
function wlMethodsHtml(){
  const m=wlMethods(); if(!m) return '';
  let r='<div class="sl" style="margin-top:2px">Ways to log in</div><div class="wl-box">';
  r+='<div class="wl-row"><span class="wl-i">✉️</span><span class="wl-t"><b>Email and password</b><span id="wlEmailTx"></span></span>'
    +(m.password?'<span class="wl-ok">On</span>':(m.email?'<button type="button" class="wl-mini" id="wlSetPw">Set a password</button>':''))+'</div>';
  if(m.google||wlOn()){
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
  const g=document.getElementById('wlGoogle'); if(g) g.onclick=()=>wlStart('login');
  if(view==='account'){
    const m=wlMethods()||{};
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
  }else if(view==='privacy'){
    document.getElementById('webAuthTitle').textContent='Privacy';
  }
}
async function wlRefreshMe(){ const d=await webApi('GET','me'); if(d&&d.ok){ WEB_ME=d; } }
async function wlStart(intent,password){
  if(intent==='link'&&wlMethods()&&wlMethods().password&&!password){ webMsg('Enter your password to connect Google.'); return; }
  try{ webSaveCart(); }catch(e){}
  const body={provider:'google',intent}; if(password) body.password=password;
  const d=await webApi('POST','oauth_start',body);
  if(d.ok&&typeof d.url==='string'&&/^https:\/\//.test(d.url)){ location.href=d.url; return; }
  webMsg(d.error||'Please try again.');
}
async function wlFinish(code,password){
  const body={code}; if(password) body.password=password;
  const d=await webApi('POST','oauth_finish',body);
  if(d.ok&&d.tok){ wlPending=null; return webLoggedIn(d); }
  if(d.ok&&d.linked){ wlPending=null; await wlRefreshMe(); return webOpenAuth('account',d.message||''); }
  if(d.need_password){ wlPending={code,email:d.email||''}; if(webAuthView==='oauthpw'&&password) return webMsg(d.error); return webOpenAuth('oauthpw'); }
  if(webAuthView==='oauthpw'&&wlPending&&(d._status===403||d._status===429)) return webMsg(d.error||'Please try again.');
  wlPending=null; webOpenAuth('login',d.error||WL_ERRORS.failed);
}
function wlRoute(hsh){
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
