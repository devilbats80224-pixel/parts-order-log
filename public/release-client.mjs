const versionPattern=/^[0-9a-f]{64}$/;
export function mountReleaseClient(){
 const version=/^\/_build\/([0-9a-f]{64})\//.exec(new URL(import.meta.url).pathname)?.[1];
 if(!version)return {current:()=>true,check:async()=>true}; // legacy direct asset/local fallback
 const panel=document.querySelector('#release-notice'), label=panel.querySelector('[role="status"]');
 const reopen=panel.querySelector('a'),reload=panel.querySelector('button');
 document.querySelector('#shown-release').textContent='網頁版本 '+version.slice(0,10);
 document.documentElement.dataset.webRelease=version;
 let verifiedAt=0, latest=null, inflight=null;
 const hasDraft=()=>!!document.querySelector('.cell-form, #editor[open], #orders-draft:not([hidden]), #parts-draft:not([hidden]), .grid-controls');
 const dialogNotice=(message,link)=>{
  const dialog=document.querySelector('#editor[open]');
  if(!dialog)return;
  let notice=dialog.querySelector('[data-dialog-release-notice]');
  if(!notice){
   notice=document.createElement('section');notice.className='notice release-notice';
   notice.dataset.dialogReleaseNotice='';notice.setAttribute('aria-label','網頁版本');
   const explanation=document.createElement('p');explanation.setAttribute('role','status');
   const target=document.createElement('a');target.target='_blank';target.rel='noopener noreferrer';
   target.textContent='在新分頁開新版';
   notice.append(explanation,target);dialog.querySelector('.dialog-head').after(notice);
  }
  notice.querySelector('p').textContent=message;
  const target=notice.querySelector('a');target.hidden=!link;
  if(link)target.href=link;
 };
 document.querySelector('#editor').addEventListener('close',()=>document.querySelector('[data-dialog-release-notice]')?.remove());
 const show=(other)=>{
  latest=other;
  const draft=hasDraft();
  panel.hidden=false;
  panel.dataset.releaseState='outdated';
  label.textContent=draft?'網頁有新版。這個分頁的草稿會保留；請用新版分頁繼續，不要把這個分頁關掉。':
   '網頁有新版。重新載入後，即可用新版繼續編輯。';
  const target=new URL(location.pathname,location.origin);
  target.searchParams.set('v',other);
  reopen.href=target.href;reopen.hidden=false;
  reload.hidden=draft;
  // A native modal makes the background announcement inert; mirror it
  // inside the existing dialog without touching the user's pending form.
  dialogNotice(label.textContent,target.href);
 };
 reload.onclick=()=>{
  if(hasDraft()){show(latest);return;}
  location.reload();
 };
 const current=()=>latest===null&&Date.now()-verifiedAt<2500&&verifiedAt>0;
 const check=({force=false}={})=>{
  if(latest){show(latest);return Promise.resolve(false);}
  if(!force&&current())return Promise.resolve(true);
  if(inflight)return inflight;
  inflight=(async()=>{
   try{
    const response=await fetch('/_release.json',{cache:'no-store',credentials:'omit',redirect:'error'});
    if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('release');
    const report=await response.json();
    if(typeof report?.version!=='string'||!versionPattern.test(report.version))throw Error('release');
    if(report.version!==version){show(report.version);return false;}
    verifiedAt=Date.now();
    panel.hidden=true;
    document.querySelector('[data-dialog-release-notice]')?.remove();
    return true;
   }catch{
    verifiedAt=0;
    panel.hidden=false;panel.dataset.releaseState='unavailable';
    label.textContent='暫時無法確認網頁版本，草稿已留在這個分頁。請確認網路後再試。';
    reopen.hidden=true;reload.hidden=true;dialogNotice(label.textContent,null);return false;
   }finally{inflight=null;}
  })();
  return inflight;
 };
 const detect=()=>{void check({force:true});};
 addEventListener('pageshow',detect);
 addEventListener('focus',detect);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')detect();});
 detect();
 return {current, check};
}
