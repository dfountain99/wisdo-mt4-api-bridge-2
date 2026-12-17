(()=>{'use strict';
const mount=()=>{
 const macro=document.getElementById('macroText');if(!macro)return;
 const panel=document.createElement('section');panel.setAttribute('aria-label','Official economic sources');
 const heading=document.createElement('h3');heading.textContent='Official economic headlines';
 const description=document.createElement('p');description.textContent='Federal Reserve monetary policy and BLS releases. Publication timestamps are not live gold signals.';
 const button=document.createElement('button');button.type='button';button.textContent='Refresh official sources';
 const status=document.createElement('p');status.setAttribute('role','status');status.textContent='Not retrieved yet.';
 const list=document.createElement('ul');panel.append(heading,description,button,status,list);macro.after(panel);
 let busy=false;
 async function refresh(){
  if(busy)return;busy=true;button.disabled=true;status.textContent='Retrieving official sources…';list.replaceChildren();
  try{
   const response=await fetch('/api/wisdo/campaign-mentor/gold-feed',{credentials:'same-origin',cache:'no-store'});if(!response.ok)throw Error(response.status===401?'Sign in required.':'Source service unavailable.');
   const data=await response.json();if(!data.ok||!Array.isArray(data.items)||!Array.isArray(data.sources))throw Error('Invalid feed response.');
   status.textContent='Checked '+new Date(data.checkedAt).toLocaleString()+' · '+data.sources.map(s=>s.name+': '+s.status).join(' · ');
   for(const item of data.items.slice(0,24)){
    let url;try{url=new URL(item.url);}catch{continue;}if(url.protocol!=='https:'||!['www.federalreserve.gov','www.bls.gov'].includes(url.hostname)||url.username||url.password||url.port)continue;
    const li=document.createElement('li'),a=document.createElement('a'),meta=document.createElement('small');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=item.headline;meta.textContent=' — '+item.source+' · '+new Date(item.publishedAt).toLocaleString();li.append(a,meta);list.append(li);
   }
  }catch(error){status.textContent=error.message;}finally{busy=false;button.disabled=false;}
 }
 button.addEventListener('click',refresh);refresh();
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();