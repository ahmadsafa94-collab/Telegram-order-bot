// 🌐 Help & support, two self-service rows (owner, 6 Dec 2026). Website only: _web_page_html puts this file in <head>
// after web_theme.*; the Telegram Mini App never loads it. It hooks webThemeInit (index.html's webInit calls it), so
// neither index.html nor web_theme.js changes.
//  1. 🆘 "My UpToDate is not working": pick the subscription (or type the username), a screenshot (required) and a note
//     → POST /api/web/ticket?mode=utd: a ticket of its own category, handed to @Utdreg_bot where the admin renews the
//     account or writes back; the answer comes like any ticket answer (Messages + email / Telegram).
//  2. "I can't log in to iMD": quick fixes (the password links, update the app) and how to get the app on each device.
// Every text from the server or the customer goes in with textContent; links only https, new tab, rel=noopener.

// The texts, the sheet, both forms and the two rows moved to index.html on 10 Dec 2026, shared with the Telegram Mini
// App's Support tab (owner: "add the tabs of the website as well"): WEB_HELP_IMD, whSheet/whOpen/whClose, whUtdForm,
// whImdStart, whImdDevice, whStillRow, whBuildRows. What stays here is the website's own: the login step, My tickets, the
// #utd-problem / #imd-login links.

// ── 1. 🆘 My UpToDate is not working ──
const WH_NEXT_KEY='medic_help_next';
// did: from a delivered card's "My UpToDate is not working" link (web_theme.js): that subscription comes chosen
function whUtdStart(did){
  did=(typeof did==='number'&&did>0)?did:0;
  if(typeof WEB_SESSION==='undefined'||!WEB_SESSION){
    try{ sessionStorage.setItem(WH_NEXT_KEY,'utd'); }catch(e){}
    webOpenAuth('login','Log in to tell us about your UpToDate. We’ll continue right after.'); return;
  }
  if(!webVerified()){ webOpenAuth('account','Confirm your email address first: open the link we emailed you.'); return; }
  whUtdForm(did);
}
// My tickets on the website: an open 🆘 ticket can already carry our message (the admin writes without resolving it).
// index.html's openTickets shows an answer only on a resolved ticket, so the website draws the list itself; the same
// look and texts (the Mini App keeps its own: the server gives an open ticket an answer only for these reports).
function whOpenTickets(){
  document.getElementById('ticketsOverlay').classList.add('on');
  const el=document.getElementById('ticketsContent'); el.innerHTML=loadingHtml;
  apiGet('/api/my_tickets').then(data=>{
    const list=data.tickets||[];
    if(!list.length){ el.innerHTML='<div class="empty-sheet"><div class="eico">🎫</div>You have no tickets.<div style="font-size:12px;margin-top:6px">To open one, use the 🎫 button on a subscription or on an order in Pending Orders.</div></div>'; return; }
    const open=list.filter(t=>!t.resolved).length;
    el.innerHTML='<div class="t-meta" style="margin:0 0 10px">'+open+' open · '+(list.length-open)+' resolved</div>'+list.map(t=>
      '<div class="t-card"><div class="t-top"><div class="t-title">'+escHtml(t.title)+' <span style="color:var(--hint);font-weight:400">#'+t.id+'</span></div>'+
      '<span class="t-pill '+(t.resolved?'ok':'open')+'">'+(t.resolved?'✅ Resolved':'🟡 Open')+'</span></div>'+
      '<div class="t-meta">Opened '+escHtml(t.date)+(t.resolved&&t.resolved_date?' · Resolved '+escHtml(t.resolved_date):'')+'</div>'+
      (t.message?'<div class="t-body">'+escHtml(t.message)+'</div>':'')+
      (t.answer?'<div class="t-answer"><b>'+(t.resolved?'Our answer':'Our message')+'</b><br>'+escHtml(t.answer)+'</div>':'')+
      '</div>').join('');
  }).catch(e=>{ el.innerHTML=failHtml(e); });
}
function webHelpInit(){
  if(typeof ADMIN_EDIT==='undefined'||!ADMIN_EDIT) window.openTickets=whOpenTickets;
  whBuildRows();
  let next=''; try{ next=sessionStorage.getItem(WH_NEXT_KEY)||''; sessionStorage.removeItem(WH_NEXT_KEY); }catch(e){}
  if(next==='utd'&&typeof WEB_SESSION!=='undefined'&&WEB_SESSION){ try{ switchTab('contact'); }catch(e){} whUtdStart(); }
  const hash=()=>{ if(location.hash==='#utd-problem'||location.hash==='#imd-login'){ const h=location.hash; try{ history.replaceState(null,'',location.pathname); }catch(e){}
    try{ switchTab('contact'); }catch(e){} if(h==='#utd-problem') whUtdStart(); else whImdStart(); } };
  window.addEventListener('hashchange',hash); setTimeout(hash,0);
}
// after design D is built (webThemeInit draws the Help page's header); the Mini App never loads this file
(function(){ const f=window.webThemeInit;
  window.webThemeInit=function(){ const r=typeof f==='function'?f.apply(this,arguments):undefined; try{ webHelpInit(); }catch(e){ console.error(e); } return r; }; })();
