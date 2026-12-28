const entryHash=location.hash;
if(entryHash.startsWith('#invite=')||entryHash.startsWith('#owner='))history.replaceState(null,'',location.pathname+location.search);
function node(tag,txt,attrs={}){
 const e=document.createElement(tag);
 if(txt)e.textContent=txt;
 for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
 return e;
}
const button=(text)=>node('button',text,{type:'button'});
const heading=()=>document.querySelector('header .mast');
function banner(txt){
 const pane=node('section','',{class:'wrap','aria-label':'工作區存取'});
 pane.append(node('p',txt,{role:'status',class:'notice'}));
 document.querySelector('main').before(pane);
 return pane;
}
async function request(path,body){
 const r=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(path==='access'&&r.status===404)return {mode:'local'};
 const out=await r.json().catch(()=>null);
 if(!r.ok||!out)throw Error(out?.error||'暫時無法讀取共用工作區。');
 return out;
}
function gate(){
 document.querySelector('main').hidden=true;
 document.getElementById('new-top').hidden=true;
}
function unGate(){
 document.querySelector('main').hidden=false;
 document.getElementById('new-top').hidden=false;
}
function enterForm(pane){
 const form=node('form','',{class:'form-grid'});
 const label=node('label','管理者通行碼');
 const code=node('input','',{type:'password',autocomplete:'off',required:'',maxlength:'43'});
 const submit=button('管理者進入');submit.type='submit';
 label.append(code);form.append(label,submit);pane.append(form);
 form.onsubmit=async e=>{
  e.preventDefault();submit.disabled=true;
  try{await request('enter',{mode:'owner',code:code.value.trim()});code.value='';location.reload();}
  catch(err){pane.querySelector('[role="status"]').textContent=err.message;}
  finally{submit.disabled=false;}
 };
}
function invitePanel(){
 const dialog=node('dialog','',{'aria-label':'管理邀請'});
 const top=node('div','',{class:'dialog-head'});const close=button('關閉');
 top.append(node('h2','管理邀請'),close);close.onclick=()=>dialog.close();
 const form=node('form'),label=node('label','邀請對象備註');
 const val=node('input','',{maxlength:'80',required:'',placeholder:'例如：夜班值班同仁'});
 const submit=button('建立單次邀請');submit.type='submit';label.append(val);form.append(label,submit);
 const status=node('p','',{role:'status',class:'hint'});
 const result=node('div','',{hidden:''});const link=node('input','',{readonly:'','aria-label':'新邀請連結'}),copy=button('複製邀請連結');
 result.append(link,copy);
 copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(link.value);status.textContent='已複製邀請連結。';}
  catch{link.focus();link.select();status.textContent='已選取連結，請手動複製。';}
 };
 const list=node('div');
 const reload=async()=>{
  const {invites}=await request('invites');list.replaceChildren();
  for(const i of invites){
   const row=node('div','',{class:'item item-foot'});
   const active=i.revoked_at?'已撤銷':i.used_at?'已啟用':Date.parse(i.expires_at)>Date.now()?'等候開啟':'連結已到期';
   row.append(node('span',i.label+' · '+active));
   if(!i.revoked_at){
    const revoke=button('撤銷');
    revoke.onclick=async()=>{
     if(!confirm('確定撤銷這個邀請？由它進入的瀏覽器將不能繼續讀寫。'))return;
     revoke.disabled=true;
     try{await request('revoke',{id:i.id});await reload();status.textContent='已撤銷。';}
     catch(e){status.textContent=e.message;revoke.disabled=false;}
    };row.append(revoke);
   }
   list.append(row);
  }
 };
 form.onsubmit=async e=>{
  e.preventDefault();submit.disabled=true;link.value='';result.hidden=true;
  try{
   const {url}=await request('invite',{label:val.value});
   link.value=url;result.hidden=false;val.value='';status.textContent='連結只顯示這一次。請只交給要邀請的人。';await reload();
  }catch(e){status.textContent=e.message;}
  finally{submit.disabled=false;}
 };
 dialog.append(top,node('p','連結可開啟一次，14 天內有效。啟用後可使用 90 天，管理者可隨時停止存取。',{class:'hint'}),form,status,result,list);
 document.body.append(dialog);
 const open=button('管理邀請');heading().append(open);
 open.onclick=()=>{dialog.showModal();reload().catch(e=>{status.textContent=e.message;});};
 dialog.onclose=()=>{link.value='';result.hidden=true;};
}
export async function sharingGate(){
 gate();
 try{
  let who=await request('access');
  if(who.mode==='local'){document.documentElement.dataset.partsRole='local';unGate();return true;}
  if(who.mode!=='shared')throw Error('無法確認工作區存取狀態。');
  document.querySelector('.kicker').textContent='設備維護工具 ｜ 私有共用';
  if(entryHash.startsWith('#invite=')){
   try{
    if(who.role==='owner')throw Error('你已用管理者身分登入。請用另一個瀏覽器開啟成員邀請。');
    await request('enter',{mode:'invite',code:entryHash.slice(8)});who=await request('access');
   }catch(e){const p=banner(e.message);if(!who.role){enterForm(p);return false;}}
  }
  if(entryHash.startsWith('#owner=')&&!who.role){
   try{await request('enter',{mode:'owner',code:entryHash.slice(7)});who=await request('access');}
   catch(e){enterForm(banner(e.message));return false;}
  }
  if(!who.role){enterForm(banner('這是私有工作區。成員請從自己的邀請連結進入。'));return false;}
  heading().classList.add('shared-mast');
  if(who.role==='owner')invitePanel();
  const logout=button('登出');heading().append(logout);logout.onclick=()=>request('logout',{}).then(()=>location.reload()).catch(e=>banner(e.message));
  document.documentElement.dataset.partsRole=who.role;
  for(const id of ['field-button','part-field-button','orders-restore','orders-trash','parts-restore'])document.getElementById(id).hidden=who.role!=='owner';
  unGate();return true;
 }catch(e){banner(e.message);return false;}
}
