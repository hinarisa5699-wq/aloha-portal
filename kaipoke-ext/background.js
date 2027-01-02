// アロハ業務ポータル カイポケ更新：ポータルの「カイポケから更新」から呼ばれ、カイポケのタブ（裏で開く）で読み取りをして結果を返す
importScripts('inpage.js');

// 部署ごとに読むもの
const OFFICES={
  'ヘルパー':[ {key:'ヘルパー介護', link:'^訪問介護\\/1373205846', hoken:true, kubun:'介護'},
               {key:'ヘルパー支援', link:'^訪問介護\\/13A3200238', hoken:true, kubun:'支援'},
               {key:'ヘルパー障害', link:'^障害者総合支援', hoken:false, kubun:'障害'} ],
  'ナース':   [ {key:'ナース', hnc:true} ],
  'ケアマネ': [ {key:'ケアマネ', link:'^居宅介護支援\\/', hoken:true, kubun:''} ],
  'デイサービス':[ {key:'デイサービス', link:'^通所介護\\/', hoken:true, kubun:''} ]
};

async function createTabRetry(opts){ let last; for(let i=0;i<8;i++){ try{ return await chrome.tabs.create(opts); }catch(e){ last=e; if(!/cannot be edited|dragging/i.test(String(e&&e.message||e))) throw e; await new Promise(r=>setTimeout(r,1500)); } } throw new Error('タブを開けませんでした：'+(last&&last.message||last)); }
// ── カイポケのログイン（v1.6.0）──────────────────────────
// ① ログイン画面のURLを開く：ログイン中ならトップへ自動で戻るので、そのまま読み取りへ
// ② ログイン画面なら、拡張機能の設定に保存したID・パスワードで自動でログインする
// ③ ログインできない・エラー画面になるときは、カイポケのキャッシュ（と古いログイン情報）を消して、もう一度やり直す
// ④ 設定が無い／それでもだめなときは、タブを前に出して手でログインするのを最大5分待つ（v1.4.0と同じ）
const LOGIN_URL='https://r.kaipoke.biz/kaipokebiz/login/COM020102.do';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function isLoginUrl(u){ return /\/login\//i.test(u||''); }
async function waitComplete(tabId,ms){
  const end=Date.now()+(ms||20000);
  while(Date.now()<end){ const t=await chrome.tabs.get(tabId).catch(()=>null); if(!t) return null; if(t.status==='complete') return t; await sleep(400); }
  return chrome.tabs.get(tabId).catch(()=>null);
}
async function getCred(){ try{ const v=await chrome.storage.local.get('kpCred'); const c=v.kpCred; return (c&&c.corp&&c.id&&c.pw)?c:null; }catch(e){ return null; } }
// 画面の中身から、エラー画面かどうかを見る
async function pageState(tabId){
  try{ const [r]=await chrome.scripting.executeScript({target:{tabId},func:()=>{
    const t=(document.body&&document.body.innerText||'').replace(/\s+/g,' ');
    const errEl=[...document.querySelectorAll('.error,.errorMessage,[class*=rror],[class*=alert],.msg,.message')].map(x=>x.innerText.trim()).filter(Boolean).join(' / ').slice(0,200);
    return { hasLoginForm: !!document.getElementById('form:logn_nochklogin'),
      error: /システムエラー|エラーが発生|不正な(操作|画面遷移|アクセス)|有効期限|タイムアウト|もう一度ログイン|再度ログイン|しばらくしてから/.test(t),
      errText: errEl || (t.match(/[^。]*(エラー|不正|有効期限|タイムアウト|正しくありません|誤り|ロック)[^。]*。?/)||[''])[0].slice(0,200) };
  }}); return r&&r.result||{}; }catch(e){ return {}; }
}
async function autoLogin(tabId,cred){
  const [r]=await chrome.scripting.executeScript({target:{tabId},args:[cred],func:(c)=>{
    const set=(id,v)=>{ const e=document.getElementById(id); if(!e) return false; e.focus(); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true; };
    if(!set('form:corporation_id',c.corp)||!set('form:member_login_id',c.id)||!set('form:password',c.pw)) return 'noform';
    const b=document.getElementById('form:logn_nochklogin'); if(!b) return 'nobtn';
    setTimeout(()=>b.click(),50); return 'ok';
  }});
  return r&&r.result;
}
// カイポケだけのキャッシュ・保存データを消す（他のサイトには触らない）
async function clearKaipoke(){
  const origins=['https://r.kaipoke.biz','https://kaipoke.biz','https://www.kaipoke.biz'];
  try{ await chrome.browsingData.remove({origins},{cache:true,cacheStorage:true,cookies:true,localStorage:true,serviceWorkers:true,indexedDB:true}); }
  catch(e){ try{ await chrome.browsingData.remove({origins},{cookies:true,cacheStorage:true,localStorage:true,serviceWorkers:true}); }catch(e2){} }
}
async function openLoginTab(){
  const tab=await createTabRetry({url:LOGIN_URL+'?_='+Date.now(),active:false});
  await waitComplete(tab.id,25000); await sleep(800);
  return tab;
}
async function kaipokeTab(say){
  const cred=await getCred();
  let lastErr='';
  for(let attempt=0;attempt<3;attempt++){
    const tab=await openLoginTab();
    let cur=await chrome.tabs.get(tab.id).catch(()=>null);
    if(!cur) throw new Error('カイポケのタブを開けませんでした');
    let st=await pageState(tab.id);
    if(!isLoginUrl(cur.url)&&!st.error) return tab;                // ログイン中
    if(st.error||(isLoginUrl(cur.url)&&!st.hasLoginForm)){          // 開いただけでエラー画面
      lastErr=st.errText||'カイポケの画面がうまく開きませんでした';
      chrome.tabs.remove(tab.id).catch(()=>{});
      say({type:'progress',text:'カイポケの画面がエラーになったので、カイポケのキャッシュを消してやり直します…'});
      await clearKaipoke(); await sleep(1000); continue;
    }
    if(!cred){ return await waitManualLogin(tab,say,true); }
    say({type:'progress',text:attempt?'カイポケにもう一度自動でログインしています…':'カイポケに自動でログインしています…'});
    const a=await autoLogin(tab.id,cred);
    if(a!=='ok'){ lastErr='ログイン画面の形が変わっていて入力できませんでした'; chrome.tabs.remove(tab.id).catch(()=>{}); await clearKaipoke(); continue; }
    // ログイン後の画面に移るのを待つ（最大40秒）
    const end=Date.now()+40000;
    while(Date.now()<end){ await sleep(1000); cur=await chrome.tabs.get(tab.id).catch(()=>null); if(!cur) break; if(!isLoginUrl(cur.url)&&cur.status==='complete') break; }
    if(!cur) throw new Error('カイポケのタブが閉じられたので、更新をやめました');
    await sleep(800); st=await pageState(tab.id);
    if(!isLoginUrl(cur.url)&&!st.error){ say({type:'progress',text:'カイポケにログインできました。読み取りを始めます…'}); return tab; }
    lastErr=st.errText||'ログインできませんでした';
    chrome.tabs.remove(tab.id).catch(()=>{});
    if(/正しくありません|誤り|一致しません|ロック/.test(lastErr)){
      throw new Error('カイポケに自動でログインできませんでした（'+lastErr+'）。拡張機能「アロハ業務ポータル カイポケ更新」の「詳細」→「拡張機能のオプション」で、法人ID・ユーザーID・パスワードを確かめてください');
    }
    say({type:'progress',text:'ログインできなかったので、カイポケのキャッシュを消してやり直します…'});
    await clearKaipoke(); await sleep(1000);
  }
  // 自動でだめなら、手でログインしてもらう
  say({type:'progress',text:'自動でログインできませんでした（'+lastErr+'）。ログイン画面を開くので、手でログインしてください'});
  const tab=await openLoginTab();
  return await waitManualLogin(tab,say,false);
}
async function waitManualLogin(tab,say,noCred){
  let cur=await chrome.tabs.get(tab.id).catch(()=>null);
  if(noCred) say({type:'progress',text:'カイポケのログイン画面を開きました。1回だけ手でログインしてください（ログインした法人ID・ID・パスワードを覚えて、次からは自動でログインします）'});
  try{ await chrome.tabs.update(tab.id,{active:true}); if(cur&&cur.windowId!=null) await chrome.windows.update(cur.windowId,{focused:true}); }catch(e){}
  const LIMIT=5*60*1000, start=Date.now(); let lastSay=0;
  while(Date.now()-start<LIMIT){
    await sleep(2000);
    cur=await chrome.tabs.get(tab.id).catch(()=>null);
    if(!cur) throw new Error('カイポケのタブが閉じられたので、更新をやめました。もう一度「カイポケから更新」を押してください');
    if(!isLoginUrl(cur.url)&&cur.status==='complete'){
      say({type:'progress',text:'カイポケにログインできました。読み取りを始めます…'});
      await sleep(1500); return tab;
    }
    if(Date.now()-lastSay>=15000){ lastSay=Date.now(); const left=Math.ceil((LIMIT-(Date.now()-start))/60000);
      say({type:'progress',text:`カイポケのログイン画面を開きました。ログインしてください（あと${left}分待ちます。ログインしたら自動で続きます）`}); }
  }
  chrome.tabs.remove(tab.id).catch(()=>{});
  throw new Error('5分たってもカイポケにログインできなかったので、更新をやめました。ログインしてから、もう一度「カイポケから更新」を押してください');
}
async function run(tabId, task){
  const [r]=await chrome.scripting.executeScript({target:{tabId}, func:kpTask, args:[task]});
  if(!r||!r.result) throw new Error('カイポケのタブで実行できませんでした');
  if(r.result.__error) throw new Error(r.result.__error);
  return r.result;
}

chrome.runtime.onConnectExternal.addListener(port=>{
  if(port.name!=='kaipoke-sync') return;
  let alive=true; port.onDisconnect.addListener(()=>{ alive=false; });
  const say=(m)=>{ if(alive) try{ port.postMessage(m); }catch(e){} };
  port.onMessage.addListener(async msg=>{
    if(msg.type==='ping'){ say({type:'pong',version:chrome.runtime.getManifest().version}); return; }
    if(msg.type!=='sync') return;
    let tab=null;
    try{
      tab=await kaipokeTab(say);
      const result={depts:msg.depts, months:msg.months, offices:{}, visits:{}};
      for(const dept of msg.depts){
        for(const o of (OFFICES[dept]||[])){
          say({type:'progress',text:`${o.key}：利用者情報を読み取り中…`});
          const r=await run(tab.id, o.hnc?{kind:'hnc'}:{kind:'office',link:o.link,hoken:o.hoken});
          result.offices[o.key]={dept, kubun:o.kubun||'', users:r.users, hoken:r.hoken};
          say({type:'progress',text:`${o.key}：利用者${r.users.length}名・被保険者証${r.hoken.length}件`});
          if(o.hnc){ say({type:'progress',text:'訪問看護：医療保険・主治医を読み取り中…'}); const x=await run(tab.id,{kind:'hncList'}); result.offices[o.key].iryo=x.rows; say({type:'progress',text:`訪問看護：医療保険 ${x.rows.length}名分`}); }
          if(o.key==='ヘルパー障害'){ say({type:'progress',text:'障害：負担上限月額を読み取り中…'}); const x=await run(tab.id,{kind:'shogaiClaim'}); result.offices[o.key].jogen=x.rows; say({type:'progress',text:`障害：負担上限月額 ${x.rows.length}名分`}); }
        }
      }
      const vk=[]; if(msg.depts.includes('ヘルパー')) vk.push(['houkai','訪問介護のシフト']); if(msg.depts.includes('ナース')) vk.push(['houkan','訪問看護のスケジュール']); if(msg.depts.includes('デイサービス')) vk.push(['day','デイサービスの利用予定']);
      for(const [kind,label] of vk){ result.visits[kind]={};
        for(const ym of msg.months){ say({type:'progress',text:`${label}（${ym}）を読み取り中…`}); const r=await run(tab.id,{kind,ym}); result.visits[kind][ym]=r.visits; say({type:'progress',text:`${label}（${ym}）：${r.visits.length}件`}); } }
      if(msg.depts.includes('ケアマネ')){ result.gaibu={};
        for(const ym of msg.months){ say({type:'progress',text:`ケアマネの利用票（${ym}）：アロハ以外の事業所の予定を読み取り中…（利用者が多いので2〜3分かかります）`});
          const r=await run(tab.id,{kind:'careplan',ym}); if(r.skip){ say({type:'progress',text:`ケアマネの利用票（${ym}）：まだ作られていません`}); continue; }
          result.gaibu[ym]={visits:r.visits,offices:r.offices}; say({type:'progress',text:`ケアマネの利用票（${ym}）：他社の予定 ${r.visits.length}件・関係事業所 ${new Set(r.offices.map(o=>o.user+'|'+o.office)).size}件`}); } }
      say({type:'done',result});
    }catch(e){ say({type:'error',error:String(e&&e.message||e)}); }
    finally{ if(tab&&tab.id) chrome.tabs.remove(tab.id).catch(()=>{}); }
  });
});

// ===== 更新のお願いを受ける（1.7.0・2027/01/02）=====
// ポータルで「更新をお願いする」が押されると、保存サーバーにお願いが残る。前垣がポータルを開いたパソコン（＝お願いを受けるパソコン）だけが、
// 1分ごとに見に来て、あればポータルを裏のタブで開き（?auto=kp&req=）、「カイポケから更新」が終わったら結果をサーバーに返してタブを閉じる
const PORTAL_API='https://script.google.com/macros/s/AKfycbzqLpjhu6GyK_JWsHLI6E_8xlMF8bQLFUbxm3FXe0pvwFozTq2wteiPWkh7vMGPyZNO/exec';
const PORTAL_URL='https://portal.ikeikealoha.com/';
async function gas(action,p){ const r=await fetch(PORTAL_API,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(Object.assign({action},p||{}))}); const j=JSON.parse(await r.text()); if(!j.ok) throw new Error(j.error||'エラー'); return j.data; }
async function devId(){ const v=await chrome.storage.local.get('devId'); if(v.devId) return v.devId; const d='pc-'+Math.random().toString(36).slice(2,10); await chrome.storage.local.set({devId:d}); return d; }
chrome.runtime.onMessageExternal.addListener((m,sender,send)=>{
  if(m&&m.type==='setHost'){ chrome.storage.local.set({kpHost:!!m.on}).then(()=>{ ensureAlarm(); send({ok:true}); }); return true; }
  if(m&&m.type==='getHost'){ chrome.storage.local.get(['kpHost','kpReqLast','kpReqRun']).then(v=>send({host:!!v.kpHost,last:v.kpReqLast||null,run:v.kpReqRun||null})); return true; }
});
function ensureAlarm(){ chrome.alarms.get('kpReq',a=>{ if(!a) chrome.alarms.create('kpReq',{periodInMinutes:1}); }); }
chrome.runtime.onInstalled.addListener(ensureAlarm); chrome.runtime.onStartup.addListener(ensureAlarm); ensureAlarm();
chrome.alarms.onAlarm.addListener(a=>{ if(a.name==='kpReq') checkReq().catch(()=>{}); });
let REQ_BUSY=false;
async function checkReq(){
  if(REQ_BUSY) return;
  const v=await chrome.storage.local.get(['kpHost','kpReqRun']); if(!v.kpHost) return;
  if(v.kpReqRun&&Date.now()-v.kpReqRun.at<25*60000) return;   // いま動いている（作業の途中で拡張機能が眠って起きたときに二重に始めない）
  let q; try{ q=await gas('kpReqPoll',{host:1}); }catch(e){ return; } if(!q||q.state!=='waiting') return;
  let c; try{ c=await gas('kpReqClaim',{id:q.id,dev:await devId()}); }catch(e){ return; } if(!c||!c.ok) return;
  REQ_BUSY=true; await chrome.storage.local.set({kpReqRun:{id:q.id,at:Date.now()}});
  let ok=false,msg='',tab=null;
  try{
    tab=await createTabRetry({url:PORTAL_URL+'?auto=kp&req='+encodeURIComponent(q.id),active:false});
    const end=Date.now()+25*60000;
    while(Date.now()<end){ await sleep(5000); const t=await chrome.tabs.get(tab.id).catch(()=>null);
      if(!t){ msg='ポータルのタブが閉じられたので、更新をやめました'; break; }
      const ti=t.title||''; if(/^KP_DONE/.test(ti)){ ok=true; msg=ti.replace(/^KP_DONE\s*/,''); break; } if(/^KP_ERR/.test(ti)){ msg=ti.replace(/^KP_ERR\s*/,''); break; } }
    if(!ok&&!msg) msg='25分たっても更新が終わりませんでした';
    if(ok) await sleep(20000);   // アロハハウスアプリの取り込みを始める合図を送り終えるまで少し待ってから閉じる
  }catch(e){ msg=String(e&&e.message||e); }
  finally{ if(tab&&tab.id) chrome.tabs.remove(tab.id).catch(()=>{}); }
  try{ await gas('kpReqFinish',{id:q.id,ok,msg:msg.slice(0,300)}); }catch(e){}
  await chrome.storage.local.set({kpReqRun:null,kpReqLast:{at:Date.now(),ok,msg}}); REQ_BUSY=false;
}
