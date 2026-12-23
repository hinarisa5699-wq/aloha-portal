const $=id=>document.getElementById(id);
chrome.storage.local.get('kpCred',v=>{ const c=v.kpCred||{}; $('corp').value=c.corp||''; $('id').value=c.id||''; $('pw').value=c.pw||''; if(c.corp) $('msg').textContent='保存済みです（'+(c.at||'')+'）'; });
$('show').onchange=()=>{ $('pw').type=$('show').checked?'text':'password'; };
$('save').onclick=()=>{
  const c={corp:$('corp').value.trim(), id:$('id').value.trim(), pw:$('pw').value, at:new Date().toLocaleString('ja-JP')};
  if(!c.corp||!c.id||!c.pw){ $('msg').style.color='#c00'; $('msg').textContent='法人ID・ユーザーID・パスワードを全部入れてください'; return; }
  chrome.storage.local.set({kpCred:c},()=>{ $('msg').style.color='#0b7a6e'; $('msg').textContent='保存しました。次から「カイポケから更新」で自動でログインします'; });
};
$('del').onclick=()=>{ chrome.storage.local.remove('kpCred',()=>{ $('corp').value=$('id').value=$('pw').value=''; $('msg').style.color='#0b7a6e'; $('msg').textContent='消しました'; }); };
