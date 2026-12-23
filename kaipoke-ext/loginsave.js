// カイポケのログイン画面で手でログインしたとき、法人ID・ユーザーID・パスワードを
// この拡張機能の中（このPCのChromeだけ）に覚えて、次から自動ログインに使う（v1.6.1）
(function(){
  function save(){
    try{
      const g=id=>{ const e=document.getElementById(id); return e?String(e.value||''):''; };
      const c={corp:g('form:corporation_id').trim(), id:g('form:member_login_id').trim(), pw:g('form:password'), at:new Date().toLocaleString('ja-JP'), from:'login'};
      if(c.corp&&c.id&&c.pw) chrome.storage.local.set({kpCred:c});
    }catch(e){}
  }
  document.addEventListener('click',e=>{ const b=e.target&&e.target.closest&&e.target.closest('#form\\:logn_nochklogin'); if(b) save(); },true);
  document.addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target&&/^form:/.test(e.target.id||'')) save(); },true);
})();
