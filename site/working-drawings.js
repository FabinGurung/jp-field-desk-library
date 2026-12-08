"use strict";
(async function(){
  const select=document.getElementById("wd-project"),list=document.getElementById("wd-list"),status=document.getElementById("wd-status");
  function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
  function safePDF(row){try{const u=new URL(row.url);return row.group==="working-drawings"&&row.format==="PDF"&&u.protocol==="https:"&&u.hostname==="drive.google.com"&&/^\/file\/d\/[A-Za-z0-9_-]{15,100}\/view$/.test(u.pathname)&&!u.search&&!u.hash;}catch{return false;}}
  try{
    const response=await fetch("./catalog.json",{cache:"no-cache"});if(!response.ok)throw Error("Catalogue unavailable");
    const data=await response.json();if(data.schema_version!=="2.0.0"||!Array.isArray(data.resources))throw Error("Invalid catalogue");
    const map=new Map();
    for(const r of data.resources.filter(safePDF)){if(!map.has(r.project_id))map.set(r.project_id,{name:r.project,company:r.company,rows:new Map()});map.get(r.project_id).rows.set(r.url,r);}
    for(const [id,p] of map){const o=node("option",p.name);o.value=id;select.append(o);}
    function render(){list.replaceChildren();let count=0;for(const [id,p] of map){if(select.value&&select.value!==id)continue;const section=node("section");section.className="wd-card";section.append(node("h2",p.name),node("p",p.company));const ul=node("ul");for(const r of p.rows.values()){const li=node("li"),a=node("a",r.title);a.href=r.url;a.target="_blank";a.rel="noopener noreferrer";li.append(a,node("small",r.approval==="UNVERIFIED_AS_CURRENT_ISSUE"?"Review / HOLD — construction release unverified":r.approval||"Release status unrecorded"),node("small",r.access==="DRIVE_PERMISSION_REQUIRED"?"Drive permission required":"Reviewed link"));ul.append(li);count++;}section.append(ul);list.append(section);}status.textContent=count+" reviewed PDF links · "+(data.verified_on_npt||"publication time unrecorded");if(!count)list.append(node("p","No admitted working drawing links for this selection."));}
    select.addEventListener("change",render);render();
  }catch{status.textContent="The verified catalogue could not be loaded. No drawing status inferred.";list.replaceChildren();}
})();
