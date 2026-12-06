// 🌐 Help & support, two self-service rows (owner, 6 Dec 2026). Website only: _web_page_html puts this file in <head>
// after web_theme.*; the Telegram Mini App never loads it. It hooks webThemeInit (index.html's webInit calls it), so
// neither index.html nor web_theme.js changes.
//  1. 🆘 "My UpToDate is not working": pick the subscription (or type the username), a screenshot (required) and a note
//     → POST /api/web/ticket?mode=utd: a ticket of its own category, handed to @Utdreg_bot where the admin renews the
//     account or writes back; the answer comes like any ticket answer (Messages + email / Telegram).
//  2. "I can't log in to iMD": quick fixes (the password links, update the app) and how to get the app on each device.
// Every text from the server or the customer goes in with textContent; links only https, new tab, rel=noopener.

// ── the iMD texts (the owner changes wording here; the links come from the server: _web_imd_help in bot.py) ──
const WEB_HELP_IMD={
  title:'Quick fixes',
  intro:'Most login problems are fixed in a minute:',
  forgot:'Reset your password here',
  change:'…or change it here',
  update:'Make sure the app is updated, then try again.',
  howBtn:'How to download / update the app on my device',
  devicesQ:'Which device do you use?',
  devices:[['windows','Windows'],['android','Android'],['ios','iOS (iPhone / iPad)'],['macos','macOS']],
  android:{steps:['Open the link below on your Android phone or tablet: it downloads the latest iMD app.',
                  'Open the downloaded file and install it (allow installing from this source if Android asks).',
                  'Open iMD and log in.'], link:['android','Download / update the iMD app for Android']},
  windows:{steps:['Download and install the BlueStacks Android emulator from its official site.',
                  'Open BlueStacks.',
                  'Inside BlueStacks, download the iMD Android app from the link below and install (or update) it.',
                  'Open iMD inside BlueStacks and log in.'], link:['bluestacks','Download BlueStacks (official site)'],
           link2:['android','iMD app for Android (open it inside BlueStacks)']},
  macos:{steps:['There is no iMD app on the App Store.','It can be installed on a Mac outside the App Store (sideloaded): download it with the button below and follow the steps on that page.'],
         link:['mac','Download / update the iMD app for Mac']},
  ios:{steps:['There is no iMD app on the App Store, and no app can be used on iPhone or iPad.',
              'Use the web version instead, in Safari or any browser:'], link:['web','imdweb.org'], plain:true},   // shown as it is (owner, 6 Dec 2026)
  webTip:'You can also use iMD in your browser: ',
  still:'Still not working?',
  ticket:'Open a ticket',
  contact:'Contact us on '
};
function whLink(url,label,cls){
  const u=String(url||'');
  if(!/^https:\/\/[^\s"'<>]+$/.test(u)) return null;   // https only
  const a=document.createElement('a'); a.href=u; a.target='_blank'; a.rel='noopener noreferrer'; a.className=cls||'wh-link'; a.textContent=label;
  return a;
}
function whImdUrls(){ return (typeof WEB!=='undefined'&&WEB&&WEB.imd_help)||{}; }
function whDevice(){
  const ua=navigator.userAgent||'';
  if(/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1)) return 'ios';
  if(/Android/.test(ua)) return 'android';
  if(/Windows/.test(ua)) return 'windows';
  if(/Macintosh|Mac OS X/.test(ua)) return 'macos';
  return 'windows';
}

// ── the sheet both use ──
function whSheet(){
  let o=document.getElementById('whOverlay');
  if(!o){
    o=wtEl('<div class="overlay" id="whOverlay"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="whTitle">'
      +'<div class="sheet-handle"></div><button type="button" class="wh-x" aria-label="Close">×</button><div class="sheet-title" id="whTitle"></div><div id="whBody" class="wt-del-body"></div></div></div>');
    o.addEventListener('click',e=>{ if(e.target===o) whClose(); });
    o.querySelector('.wh-x').onclick=whClose;
    document.body.appendChild(o);
  }
  return o;
}
function whOpen(title){ const o=whSheet(); document.getElementById('whTitle').textContent=title; const b=document.getElementById('whBody'); b.textContent=''; b.scrollTop=0; o.classList.add('on'); return b; }
function whClose(){ const o=document.getElementById('whOverlay'); if(o) o.classList.remove('on'); }
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ const o=document.getElementById('whOverlay'); if(o&&o.classList.contains('on')) whClose(); } });
function whEl(tag,cls,text){ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=String(text); return e; }
function whBtn(text,cls,fn){ const b=whEl('button',cls||'btn',text); b.type='button'; b.onclick=fn; return b; }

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
let whUtd=null;
// Step 1 is always the choice (owner, 6 Dec 2026): bought on this website → pick it from the list; bought in Telegram →
// the UpToDate username, and the password only if the customer changed it. Then the screenshot (required) and a note.
async function whUtdForm(did){
  const body=whOpen('My UpToDate is not working');
  body.appendChild(whEl('div','t-meta wh-loading','Loading…'));
  const d=await webApi('GET','ticket?mode=utd');
  body.textContent='';
  if(!d.ok){ body.appendChild(whEl('p','wt-tk-err',d.error||'Could not open the form. Please try again.')); return; }
  const subs=d.subscriptions||[];
  whUtd={source:'',did:null,photo:'',reading:null,telegram:!!d.telegram};
  body.appendChild(whEl('p','wh-lead','Send us a screenshot of what you see. Our admins will review it and you will be notified.'));
  body.appendChild(whEl('div','wt-card-sec','Where did you buy it?'));
  const src=whEl('div','wh-src'); src.setAttribute('role','radiogroup'); body.appendChild(src);
  const webPane=whEl('div','wh-pane wh-pane-web'), tgPane=whEl('div','wh-pane wh-pane-tg'); webPane.hidden=tgPane.hidden=true;
  body.appendChild(webPane); body.appendChild(tgPane);
  const pick=k=>{ whUtd.source=k; src.querySelectorAll('button').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.src===k)));
    webPane.hidden=k!=='web'; tgPane.hidden=k!=='telegram'; };
  [['web','I bought it on this website'],['telegram','I bought it on Telegram']].forEach(([k,label])=>{
    const b=whBtn(label,'wt-tk-opt wh-src-opt',()=>pick(k)); b.dataset.src=k; b.setAttribute('role','radio'); b.setAttribute('aria-checked','false'); src.appendChild(b); });
  // bought on this website: their delivered UpToDate subscriptions
  if(subs.length){
    webPane.appendChild(whEl('div','wt-card-sec','Which subscription?'));
    const opts=whEl('div','wt-tk-opts wh-subs'); opts.setAttribute('role','radiogroup'); webPane.appendChild(opts);
    subs.forEach(s=>{
      const o=whEl('button','wt-tk-opt wh-sub'); o.type='button'; o.setAttribute('role','radio'); o.dataset.did=String(+s.delivery_id);
      const lg=wtEl(wtLogo(String(s.item_id||'up_'),'UpToDate',36)); lg.classList.add('wh-sub-logo'); o.appendChild(lg);
      const t=whEl('span','wh-sub-t'); t.appendChild(whEl('b',null,s.title||'UpToDate'));
      const day=(typeof wtDay==='function'&&wtDay(s.date))||'';
      t.appendChild(whEl('span','wh-sub-meta',[s.order_id?'Order #'+(+s.order_id):'',day,s.username?'Username: '+s.username:''].filter(Boolean).join(' · ')));
      if(s.open) t.appendChild(whEl('span','wh-sub-open','We’re already looking at this one'));
      o.appendChild(t);
      o.onclick=()=>{ whUtd.did=+s.delivery_id; opts.querySelectorAll('.wh-sub').forEach(x=>x.setAttribute('aria-checked',String(x===o))); };
      o.setAttribute('aria-checked','false'); opts.appendChild(o);
    });
    if(subs.length===1) opts.firstChild.click();
  }else{
    const none=whEl('p','wt-tk-help wh-none','We couldn’t find an UpToDate subscription bought on this website with this account. If you bought it on Telegram, choose “I bought it on Telegram”.');
    webPane.appendChild(none);
  }
  if(did){ const o=webPane.querySelector('.wh-sub[data-did="'+(+did)+'"]'); if(o){ pick('web'); o.click(); } }
  // bought on Telegram: username (required), password only if they changed it
  tgPane.appendChild(wtEl('<label class="wt-card-sec" for="whUser">Your UpToDate username</label>'));
  const userIn=whEl('input','wt-tk-msg wh-user'); userIn.id='whUser'; userIn.maxLength=100; userIn.autocomplete='off'; userIn.autocapitalize='none'; userIn.spellcheck=false;
  userIn.placeholder='The username you log in with'; tgPane.appendChild(userIn);
  tgPane.appendChild(wtEl('<label class="wt-card-sec" for="whPass">Password (optional)</label>'));
  const passIn=whEl('input','wt-tk-msg wh-pass'); passIn.id='whPass'; passIn.type='password'; passIn.maxLength=100; passIn.autocomplete='off';
  tgPane.appendChild(passIn);
  tgPane.appendChild(whEl('p','wh-hint','Only if you changed it yourself; leave empty if you still use the password we gave you.'));
  // the rest
  body.appendChild(whEl('div','wt-card-sec','Screenshot of the problem (required)'));
  const pl=wtEl('<label class="wt-tk-file wh-file"><input type="file" accept="image/jpeg,image/png,image/webp" id="whFile"><span>Choose a screenshot</span></label>'); body.appendChild(pl);
  const fi=pl.querySelector('input');
  fi.onchange=()=>{ const f=fi.files&&fi.files[0]; whUtd.photo=''; pl.querySelector('span').textContent=f?f.name:'Choose a screenshot';
    if(!f){ whUtd.reading=null; return; }
    whUtd.reading=new Promise(res=>{ const r=new FileReader(); r.onload=()=>{ whUtd.photo=String(r.result||'').split(',')[1]||''; res(); }; r.onerror=()=>res(); r.readAsDataURL(f); }); };
  body.appendChild(wtEl('<label class="wt-card-sec" for="whNote">Anything to add? (optional)</label>'));
  const ta=whEl('textarea','wt-tk-msg'); ta.id='whNote'; ta.maxLength=2000; ta.rows=3; ta.placeholder='What happens when you try to use it'; body.appendChild(ta);
  const err=whEl('p','wt-tk-err'); err.setAttribute('role','alert'); body.appendChild(err);
  const send=whBtn('Send to our admins','btn wt-tk-send wh-send',null); body.appendChild(send);
  send.onclick=async()=>{
    err.textContent='';
    if(whUtd.reading) await whUtd.reading;
    if(!whUtd.source){ err.textContent='Choose where you bought your UpToDate subscription.'; return; }
    if(whUtd.source==='web'&&!whUtd.did){ err.textContent=subs.length?'Choose your UpToDate subscription.':'No UpToDate subscription was bought on this website with this account. Choose “I bought it on Telegram”.'; return; }
    if(whUtd.source==='telegram'&&!userIn.value.trim()){ err.textContent='Type your UpToDate username.'; return; }
    if(!whUtd.photo){ err.textContent='Please add a screenshot of the problem.'; return; }
    send.disabled=true; send.textContent='Sending…';
    const payload={source:whUtd.source,note:ta.value.trim(),photo:whUtd.photo};
    if(whUtd.source==='web') payload.delivery_id=whUtd.did; else { payload.username=userIn.value.trim(); if(passIn.value) payload.password=passIn.value; }
    const r=await webApi('POST','ticket?mode=utd',payload);
    send.disabled=false; send.textContent='Send to our admins';
    if(!r.ok){ err.textContent=r.error||'Could not send it. Please try again.'; return; }
    passIn.value=''; body.textContent='';
    body.appendChild(whEl('div','wt-tk-done wh-done',r.text||'Thanks — our admins will review it and you will be notified.'));
    body.appendChild(whBtn('My tickets','btn',()=>{ whClose(); openTickets(); }));
    body.appendChild(whBtn('Close','btn sec wt-card-close',whClose));
  };
  body.appendChild(whBtn('Cancel','btn sec wt-card-close',whClose));
}

// ── 2. I can't log in to iMD ──
function whImdStart(){
  const u=whImdUrls(), T=WEB_HELP_IMD, body=whOpen(T.title);
  body.appendChild(whEl('p','wh-lead',T.intro));
  const ol=whEl('ol','wh-steps wh-fixes');
  const li1=whEl('li'); const a1=whLink(u.forgot,T.forgot,'wh-link wh-forgot'), a2=whLink(u.change,T.change,'wh-link wh-change');
  if(a1) li1.appendChild(a1); if(a2){ li1.appendChild(document.createElement('br')); li1.appendChild(a2); }
  ol.appendChild(li1); ol.appendChild(whEl('li',null,T.update)); body.appendChild(ol);
  body.appendChild(whBtn(T.howBtn,'btn wh-how',()=>whImdDevice(whDevice())));
  body.appendChild(whEl('div','wt-card-sec wh-still',T.still));
  whStillRow(body);
  body.appendChild(whBtn('Close','btn sec wt-card-close',whClose));
}
async function whStillRow(body){
  const box=whEl('div','wh-still-row'); body.appendChild(box);
  const contact=()=>{ const t=(WEB&&WEB.telegram)||'', w=(WEB&&WEB.whatsapp)||'';
    box.appendChild(whEl('span',null,WEB_HELP_IMD.contact));
    const wa=w?whLink('https://wa.me/'+encodeURIComponent(w),'WhatsApp'):null, tg=whLink(t,'Telegram');
    if(wa) box.appendChild(wa); if(wa&&tg) box.appendChild(whEl('span',null,' or ')); if(tg) box.appendChild(tg); };
  if(typeof WEB_SESSION==='undefined'||!WEB_SESSION||!webVerified()){ contact(); return; }
  const d=await webApi('GET','orders');
  const imd=((d&&d.delivered)||[]).find(x=>/^imd_/.test(String(x.item_id||'')));
  if(!imd){ contact(); return; }
  box.appendChild(whBtn(WEB_HELP_IMD.ticket,'btn wh-ticket',()=>{ whClose(); wtOpenTicket(imd.delivery_id); }));
}
function whImdDevice(dev){
  const u=whImdUrls(), T=WEB_HELP_IMD, body=whOpen(T.howBtn);
  body.appendChild(whEl('div','wt-card-sec',T.devicesQ));
  const tabs=whEl('div','wh-devs'); tabs.setAttribute('role','tablist'); body.appendChild(tabs);
  const pane=whEl('div','wh-dev-pane'); pane.setAttribute('role','tabpanel'); body.appendChild(pane);
  const show=k=>{
    tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.dev===k)));
    pane.textContent=''; pane.dataset.dev=k;
    const c=T[k], ol=whEl('ol','wh-steps');
    c.steps.forEach(s=>ol.appendChild(whEl('li',null,s))); pane.appendChild(ol);
    let main=whLink(u[c.link[0]],c.link[1],c.plain?'wh-link wh-web':'btn wh-dl');
    if(!main&&k==='macos') main=whLink(u.guide,'iMD installation guide','btn wh-dl');   // no Mac download link in the code yet
    if(main) pane.appendChild(main);
    if(c.link2){ const l2=whLink(u[c.link2[0]],c.link2[1],'wh-link wh-dl2'); if(l2) pane.appendChild(l2); }
    if(k!=='ios'){ const tip=whEl('p','wh-tip',T.webTip); const w=whLink(u.web,'imdweb.org','wh-link wh-web'); if(w) tip.appendChild(w); pane.appendChild(tip); }
  };
  T.devices.forEach(([k,label])=>{ const b=whBtn(label,'wh-dev',()=>show(k)); b.dataset.dev=k; b.setAttribute('role','tab'); tabs.appendChild(b); });
  show(dev);
  body.appendChild(whBtn('Back','btn sec wt-card-close',whImdStart));
}

// ── the two rows on Help & support, above "My tickets" ──
function whBuildRows(){
  const pc=document.getElementById('pContact'); if(!pc||document.getElementById('whUtdRow')) return;
  const logo=(id,name)=>{ const s=whEl('span','ci-i wh-logo'); const src=(typeof LOGOS!=='undefined'&&LOGOS[id])||''; if(src){ const i=document.createElement('img'); i.src=src; i.alt=''; i.width=32; i.height=32; s.appendChild(i); } else s.textContent=name; return s; };
  const row=(id,logoId,emoji,title,sub,fn)=>{
    const b=whEl('button','contact-row wh-row'); b.type='button'; b.id=id;
    b.appendChild(logo(logoId,emoji));
    const t=whEl('span','ci-t'); t.appendChild(whEl('div','ci-n',title)); t.appendChild(whEl('div','ci-s',sub)); b.appendChild(t);
    b.appendChild(whEl('span','ci-c','›')); b.onclick=fn; return b;
  };
  const utd=row('whUtdRow','uptodate','🆘','My UpToDate is not working','Send a screenshot; our admins check it',whUtdStart);
  utd.classList.add('wh-prominent');
  const imd=row('whImdRow','imd','🔑','I can’t log in to iMD','Quick fixes and app downloads',whImdStart);
  const tk=[...pc.querySelectorAll('.contact-row')].find(r=>/openTickets\(\)/.test(r.getAttribute('onclick')||''));
  if(tk){ tk.parentNode.insertBefore(utd,tk); tk.parentNode.insertBefore(imd,tk); }
  else{ const h=pc.querySelector('.wt-acct'); pc.insertBefore(imd,h?h.nextSibling:pc.firstChild); pc.insertBefore(utd,imd); }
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
