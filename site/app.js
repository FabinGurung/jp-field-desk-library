"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const make = (tag, value, cls) => {
    const el = document.createElement(tag);
    if (value !== null && value !== undefined) el.textContent = value;
    if (cls) el.className = cls;
    return el;
  };
  const text = (parent, tag, value, cls) => { const child = make(tag, value, cls); parent.append(child); return child; };
  const safeDrive = url => /^https:\/\/drive\.google\.com\/(?:file\/d\/[A-Za-z0-9_-]+\/view|drive\/folders\/[A-Za-z0-9_-]+)$/.test(url || "");
  const state = { data: null, packets:{documents:[]}, selectedItem:null, initialFamily:"", company: "", project: "", selected: "", query: "", facets: {}, facetsProject: "", fileView: "gallery" };
  const railObservers=[];
  const params = new URLSearchParams(location.search);
  state.company = params.get("company") || "";
  state.project = params.get("project") || "";
  state.initialFamily=params.get("category")||"";

  function syncURL() {
    const u = new URL(location.href);
    for (const key of ["company", "project"]) u.searchParams.delete(key);
    if (state.company) u.searchParams.set("company", state.company);
    if (state.project) u.searchParams.set("project", state.project);
    history.replaceState(null, "", u);
  }
  function setLocation(company = "", project = "") {
    state.company = company;
    state.project = project;
    state.selected = ""; state.selectedItem=null; state.initialFamily="";
    state.query = "";
    state.facets = {};
    state.facetsProject = "";
    $("library-search").value = "";
    syncURL();
    render();
    $("main").scrollIntoView({behavior: "auto", block: "start"});
  }
  function detail(r) {
    const root = $("record-detail");
    root.replaceChildren();
    if (!r) {
      text(root, "p", "Select a file to see its type, original name and Google Drive link.", "soft");
      return;
    }
    text(root, "h3", r.title);
    const actions = make("nav",null,"detail-actions");
    actions.setAttribute("aria-label","Selected source actions");
    if(safeDrive(r.url)) { const link=text(actions,"a","Open original in Google Drive ↗","source-button"); link.href=r.url; link.target="_blank"; link.rel="noopener noreferrer"; }
    if(r.format==="PDF"&&safeDrive(r.url)&&r.url.includes("/file/d/")){const preview=text(actions,"button","Preview PDF");preview.type="button";preview.addEventListener("click",()=>{if(root.querySelector("iframe"))return;const f=make("iframe");f.title="Permission-controlled PDF preview: "+r.title;f.src=r.url.replace(/\/view$/,"/preview");f.className="source-preview";root.append(f);});}
    root.append(actions);
    const fields = [
      ["Project", r.project],
      ["File group", (state.data.groups.find(g => g.key === r.group) || {}).label || "Other files"],
      ["File category", r.document_slot || "Other files"],
      ["Drawing discipline", r.discipline || "Not specified"],
      ["Format", r.format],
      ["Original filename", r.original_filename || "Not supplied"],
      ["Revision status", "Check the title block or original file before construction"],
      ["Recorded issue status", humanLabel("approval", r.approval) || "Status unrecorded"],
      ["Access", r.access === "PUBLIC_LINK" ? "Open with existing Google Drive access" : "Google Drive permission required"],
      ["Files are stored in", "Google Drive"]
    ];
    for (const [label, value] of fields) {
      text(root, "h4", label);
      text(root, "p", value);
    }
    if(r.records){text(root,"h4","Registered source roles & editions");for(const row of r.records){text(root,"p",[row.title,editionLabel(row),row.discipline,row.revision_note,humanLabel("approval",row.approval)].filter(Boolean).join(" · "));}}

  }
  function nav() {
    const root = $("company-nav"); root.replaceChildren();
    const choices = [{key: "", name: "All companies", project_count: state.data.projects.length}, ...state.data.companies];
    for (const c of choices) {
      const btn = make("button", null, "company-btn");
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(c.key === state.company));
      text(btn, "strong", c.name);
      text(btn, "span", c.project_count + (c.project_count === 1 ? " project" : " projects"));
      btn.addEventListener("click", () => setLocation(c.key));
      root.append(btn);
    }
  }
  function crumbs() {
    const root = $("breadcrumbs"); root.replaceChildren();
    const step = (name, company, project) => {
      const btn = text(root, "button", name);
      btn.type = "button";
      btn.addEventListener("click", () => setLocation(company, project));
    };
    step("All companies", "", "");
    const c = state.data.companies.find(x => x.key === state.company);
    if (c) {
      text(root, "span", " / ");
      step(c.name, c.key, "");
    }
    if (state.project) {
      const p = state.data.projects.find(x => x.project_id === state.project);
      if (p) { text(root, "span", " / "); text(root, "span", p.name); }
    }
  }
  const matches = (...values) => values.some(value => String(value || "").toLocaleLowerCase().includes(state.query));
  const orderedProjects = company => state.data.projects.filter(p => p.company_key === company);
  const groupLabel = group => state.data.groups.find(g => g.key === group)?.label || group;
  const filterFields = [
    ["discipline", "Discipline"],
    ["format", "Format"],
    ["revision_note", "Revision note"],
    ["approval", "Approval"]
  ];
  const humanLabel = (field, value) => {
    if (field === "revision_note") {
      const labels = {
        REQUIRES_DISCIPLINE_AND_REVISION_CLASSIFICATION: "Classification and revision need review",
        NOT_VERIFIED_AS_APPROVED_CONSTRUCTION_DRAWING: "Drawing approval / revision not verified",
        "Issue/revision not independently certified": "Issue / revision not certified"
      };
      return labels[value] || value;
    }
    if (field === "approval") {
      if (value === "UNVERIFIED_AS_CURRENT_ISSUE") return "Current issue not verified";
      if (value === "APPROVED_FOR_CONSTRUCTION") return "Marked approved for construction in the register";
    }
    return value;
  };
  const facetsMatch = resource => filterFields.every(([field]) =>
    !state.facets[field] || state.facets[field] === (resource[field] || ""));
  function populateFacets(project) {
    for (const [field] of filterFields) {
      const select = $("facet-" + (field === "revision_note" ? "revision" : field));
      const options = [...new Set(originals(state.data.projects.find(p=>p.project_id===project)).flatMap(r=>r.records)
        .map(r => r[field] || "")
        .filter(Boolean))].sort((a,b)=>a.localeCompare(b));
      select.replaceChildren();
      const initial = make("option", "All " + (field === "revision_note" ? "revision notes" : field === "approval" ? "issue statuses" : field === "format" ? "formats" : "disciplines"));
      initial.value = "";
      select.append(initial);
      for (const option of options) {
        const o = make("option", humanLabel(field, option));
        o.value = option;
        select.append(o);
      }
      select.value = state.facets[field] || "";
    }
  }

  function introCards() {
    const root = $("workspace"); root.replaceChildren();
    const top = make("div", null, "section-top");
    const left = make("div");
    text(left, "p", "01 / CHOOSE AN ORGANIZATION", "eyebrow");
    text(left, "h2", "Companies & source owners");
    text(left, "p", "Choose a company to browse projects. Unassigned entries are surfaced for correction.");
    top.append(left); root.append(top);
    const grid = make("div", null, "company-grid");
    const shown = state.data.companies.filter(c => matches(
      c.name, ...orderedProjects(c.key).flatMap(p => [
        p.name, p.project_id, ...state.data.resources.filter(r => r.project_id === p.project_id).map(r => r.title)
      ])
    ));
    for (const c of shown) {
      const btn = make("button", null, "company-card");
      btn.type = "button";
      text(btn, "strong", c.name);
      text(btn, "small", c.project_count + " projects · " + c.resource_count + " references · " + c.document_count + " packet files");
      text(btn, "em", c.status === "NEEDS_OWNER_CONFIRMATION" ? "Company needs owner confirmation" : "Browse projects");
      btn.addEventListener("click", () => setLocation(c.key));
      grid.append(btn);
    }
    root.append(shown.length ? grid : text(make("div"), "p", "No organization matches the search.", "empty"));
  }
  function companyProjects() {
    const root = $("workspace"); root.replaceChildren();
    const c = state.data.companies.find(x => x.key === state.company);
    if (!c) return introCards();
    const top = make("div", null, "section-top");
    const left = make("div");
    text(left, "p", "02 / CHOOSE A PROJECT", "eyebrow");
    text(left, "h2", c.name);
    text(left, "p", c.project_count + " projects · " + c.resource_count + " references · " + c.document_count + " packet files");
    if (c.status === "NEEDS_OWNER_CONFIRMATION") text(left, "p", "Company name is not present in the packet source. Owner confirmation is required.", "review");
    top.append(left); root.append(top);
    const grid = make("div", null, "project-grid");
    const shown = orderedProjects(c.key).filter(p => matches(
      p.name, p.project_id, p.company_project_code, ...state.data.resources.filter(r => r.project_id === p.project_id).map(r => r.title)
    ));
    for (const p of shown) {
      const btn = make("button", null, "project-card");
      btn.type = "button";
      text(btn, "strong", p.name);
      text(btn, "small", "Browse available files");
      text(btn, "small", p.resource_count + " resource links · " + p.document_count + " packet documents");
      btn.addEventListener("click", () => setLocation(c.key, p.project_id));
      grid.append(btn);
    }
    root.append(shown.length ? grid : text(make("div"), "p", "No projects match the search.", "empty"));
  }

  // One original URL per project, with all registered roles retained.
  const families = [
    ["working-drawings","Working Drawings",["working-drawing-pdf"]],
    ["architecture","Architectural drawings",["architectural-pdf","architectural-dwg","architectural-other"]],
    ["structure","Structural drawings",["structural-pdf","structural-dwg","structural-other"]],
    ["combined","Combined discipline drawings",["combined-drawings"]],
    ["services","MEP & sanitary",["mep"]],
    ["contracts","Contracts & agreements",["agreements"]],
    ["materials","Materials & workmanship",["materials"]],
    ["estimates","Estimates & calculations",["estimates"]],
    ["models","3D models & analysis",["etabs-e2k","etabs-edb","sketchup-skp","other-models"]],
    ["reports","Reports & supporting documents",["geotechnical","other-reports"]],
    ["folders","Original folders",["project-source-folders"]],
    ["other","Other references",["other-references"]]
  ];
  const slotLabels={"working-drawing-pdf":"Site-facing PDF drawings","architectural-pdf":"Architectural drawings · PDF","architectural-dwg":"Architectural drawings · DWG","architectural-other":"Other architectural files","structural-pdf":"Structural drawings · PDF","structural-dwg":"Structural drawings · DWG","structural-other":"Other structural files","combined-drawings":"Combined or unclassified drawings","mep":"MEP / sanitary","agreements":"Agreements and editable contract sources","materials":"Material schedules","estimates":"Cost estimates / BOQ / calculations","etabs-e2k":"ETABS · E2K","etabs-edb":"ETABS · EDB","sketchup-skp":"SketchUp · SKP","other-models":"Other models","geotechnical":"Geotechnical / soil reports","other-reports":"Other reports","project-source-folders":"Original source folders","other-references":"Other files"};
  function packetResource(d,p){
    return {id:d.document_id,project_id:p.project_id,project:p.name,group:"project-packets",document_slot:({A:"Construction agreement",B:"Drawing packet",C:"Materials schedule"})[d.role]||"Client document",discipline:({A:"Contract documentation",B:"Drawing documentation",C:"Materials & workmanship"})[d.role]||"Client document",format:"PDF",title:d.title,url:d.drive_url,approval:d.approval,revision_note:d.version,access:d.access,original_filename:"",packet:true,role:d.role,language:d.language,version:d.version,pages:d.pages};
  }
  function originals(p){
    const map=new Map();
    const rows=[...state.data.resources.filter(r=>r.project_id===p.project_id),...state.packets.documents.filter(d=>d.project_id===p.project_id).map(d=>packetResource(d,p))];
    for(const r of rows){
      if(!safeDrive(r.url))continue;
      if(!map.has(r.url))map.set(r.url,{...r,records:[]});
      map.get(r.url).records.push(r);
    }
    return [...map.values()].map(item=>{
      const rec=item.records, roles=rec.filter(r=>r.packet), fmt=String(item.format).toUpperCase(), desc=rec.map(r=>[r.document_slot,r.discipline,r.title].join(" ")).join(" ").toLowerCase();
      const hasArch=/architect|architecture/.test(desc),hasStr=/structur/.test(desc),hasMep=/mep|sanitary|septic/.test(desc), drawing=rec.some(r=>r.group==="drawings"||r.role==="B");
      let family="other",slot="other-references";
      if(rec.some(r=>r.group==="working-drawings")){family="working-drawings";slot="working-drawing-pdf";}
      else if(fmt==="FOLDER"){family="folders";slot="project-source-folders";}
      else if(roles.some(r=>r.role==="A")||/construction agreement|contract documentation|latex|agreement/.test(desc)){family="contracts";slot="agreements";}
      else if(roles.some(r=>r.role==="C")||/materials and workmanship|material schedule/.test(desc)){family="materials";slot="materials";}
      else if(["E2K","EDB","SKP","IFC"].includes(fmt)||rec.some(r=>r.group==="models")){family="models";slot=({E2K:"etabs-e2k",EDB:"etabs-edb",SKP:"sketchup-skp"})[fmt]||"other-models";}
      else if(rec.some(r=>r.group==="calculations")||/estimate|boq|calculation/.test(desc)){family="estimates";slot="estimates";}
      else if(drawing){
        if((hasArch&&hasStr)||(hasMep&&(hasArch||hasStr))||(!hasArch&&!hasStr&&!hasMep)){family="combined";slot="combined-drawings";}
        else if(hasArch){family="architecture";slot=fmt==="PDF"?"architectural-pdf":fmt==="DWG"||fmt==="DXF"?"architectural-dwg":"architectural-other";}
        else if(hasStr){family="structure";slot=fmt==="PDF"?"structural-pdf":fmt==="DWG"||fmt==="DXF"?"structural-dwg":"structural-other";}
        else{family="services";slot="mep";}
      }else if(hasMep){family="services";slot="mep";}
      else if(rec.some(r=>r.group==="reports")){family="reports";slot=/geotech|soil/.test(desc)?"geotechnical":"other-reports";}
      const label=roles.find(r=>r.role==="B"&&r.language==="source")?.title||item.title;
      return {...item,family,slot,title:label};
    });
  }
  const itemMatches=item=>item.records.some(r=>facetsMatch(r)&&matches(r.title,r.original_filename,r.document_slot,r.format,r.discipline,r.revision_note,r.approval,r.language,r.role,item.family));
  function chooseFile(item){
    state.selected=item.id; state.selectedItem=item;detail(item);
    document.querySelectorAll(".resource-line").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.record===item.id)));
    if(window.matchMedia("(max-width:700px)").matches)$("east").scrollIntoView({block:"start",behavior:"auto"});
  }
  function editionLabel(r){return [r.role?"Packet "+r.role:"",r.language==="ne"?"नेपाली":r.language==="en"?"English":r.language==="source"?"Original":"",r.version,r.pages?r.pages+" pages":""].filter(Boolean).join(" · ");}
  function addActions(parent,item,cls="file-open"){
    const a=text(parent,"a","Open original ↗",cls);a.href=item.url;a.target="_blank";a.rel="noopener noreferrer";a.setAttribute("aria-label","Open original in Google Drive: "+item.title);
  }
  function railFor(family,label,items){
    const shell=make("section",null,"category-carousel");shell.id="files-"+family;shell.dataset.family=family;
    shell.setAttribute("aria-label",label+" carousel");
    const header=make("div",null,"category-head");text(header,"h3",label);text(header,"span",items.length+" "+(items.length===1?"original":"originals"));shell.append(header);
    const stage=make("div",null,"gallery-stage"),rail=make("div",null,"gallery-rail");rail.tabIndex=0;rail.setAttribute("aria-label",label+" — swipe or use arrow keys");stage.append(rail);shell.append(stage);
    const cards=[];
    for(const item of items){
      const cell=make("div",null,"gallery-cell"),tile=make("article",null,"file-tile");tile.dataset.format=item.format||"FILE";tile.dataset.original=item.url;cell.append(tile);rail.append(cell);cards.push(cell);
      text(tile,"span",item.format||"FILE","file-icon");text(tile,"span",label,"file-category");text(tile,"h4",item.title);
      const editions=item.records.map(editionLabel).filter(Boolean);if(editions.length)text(tile,"small",[...new Set(editions)].join(" / "));
      if(item.records.length>1)text(tile,"small",item.records.length+" registered roles · one original");
      if(item.original_filename&&item.original_filename!==item.title)text(tile,"small",item.original_filename);
      const statuses=[...new Set(item.records.map(r=>humanLabel("approval",r.approval)||"Issue status not recorded"))];text(tile,"div",statuses.join(" · "),"file-warning");
      text(tile,"small",item.records.some(r=>r.access==="DRIVE_PERMISSION_REQUIRED")?"Drive permission required":"Open with existing Drive access");
      const act=make("div",null,"file-actions");addActions(act,item);const btn=text(act,"button","Details");btn.type="button";btn.addEventListener("click",()=>chooseFile(item));tile.append(act);
    }
    const foot=make("div",null,"gallery-foot"),status=text(foot,"span","1 / "+cards.length,"gallery-counter"),track=make("div",null,"gallery-progress"),fill=make("span");track.append(fill);foot.append(track);
    const arrows=make("div",null,"gallery-arrows"),prev=text(arrows,"button","←"),next=text(arrows,"button","→");prev.type=next.type="button";prev.setAttribute("aria-label","Previous "+label+" file");next.setAttribute("aria-label","Next "+label+" file");foot.append(arrows);shell.append(foot);
    let active=0,target=null,frame=0,settle=0,drag=null;const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function measure(){
      frame=0;if(!rail.isConnected||rail.clientWidth===0)return;
      const center=rail.scrollLeft+rail.clientWidth/2;let nearest=Infinity;
      cards.forEach((cell,i)=>{const dx=cell.offsetLeft+cell.offsetWidth/2-center,ratio=Math.max(-1,Math.min(1,dx/(cell.offsetWidth+12)));const tile=cell.firstElementChild;tile.style.setProperty("--tilt",reduced?"0deg":(-ratio*39)+"deg");tile.style.setProperty("--scale",reduced?"1":String(1-Math.abs(ratio)*.13));tile.style.setProperty("--lift",reduced?"0px":(-Math.abs(ratio)*12)+"px");if(Math.abs(dx)<nearest){nearest=Math.abs(dx);active=i;}});
      cards.forEach((c,i)=>c.firstElementChild.dataset.active=String(i===active));status.textContent=(active+1)+" / "+cards.length;fill.style.width=((active+1)/cards.length*100)+"%";prev.disabled=(target??active)===0;next.disabled=(target??active)===cards.length-1;
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(measure);}
    function move(i,behavior){i=Math.max(0,Math.min(cards.length-1,i));target=i;rail.scrollTo({left:cards[i].offsetLeft+cards[i].offsetWidth/2-rail.clientWidth/2,behavior:behavior||(reduced?"instant":"smooth")});schedule();}
    function scroll(){schedule();clearTimeout(settle);settle=setTimeout(()=>{target=null;schedule();},160);}
    prev.addEventListener("click",()=>move((target??active)-1));next.addEventListener("click",()=>move((target??active)+1));rail.addEventListener("scroll",scroll,{passive:true});
    rail.addEventListener("keydown",e=>{if(e.target!==rail)return;const keys={ArrowLeft:(target??active)-1,ArrowRight:(target??active)+1,Home:0,End:cards.length-1};if(e.key in keys){e.preventDefault();move(keys[e.key]);}});
    rail.addEventListener("pointerdown",e=>{if(e.pointerType!=="mouse"||e.button!==0||e.target.closest("a,button"))return;drag={id:e.pointerId,x:e.clientX,left:rail.scrollLeft,last:e.clientX,time:performance.now(),v:0};target=null;rail.setPointerCapture(e.pointerId);rail.classList.add("is-dragging");});
    rail.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;const t=performance.now();drag.v=(drag.last-e.clientX)/Math.max(1,t-drag.time);drag.last=e.clientX;drag.time=t;rail.scrollLeft=drag.left+drag.x-e.clientX;schedule();});
    function release(e){if(!drag||drag.id!==e.pointerId)return;const v=performance.now()-drag.time<100?drag.v:0;const projected=rail.scrollLeft+Math.max(-rail.clientWidth,Math.min(rail.clientWidth,v*180));drag=null;rail.classList.remove("is-dragging");const center=projected+rail.clientWidth/2;const i=cards.reduce((best,c,j)=>Math.abs(c.offsetLeft+c.offsetWidth/2-center)<Math.abs(cards[best].offsetLeft+cards[best].offsetWidth/2-center)?j:best,0);move(i);}
    rail.addEventListener("pointerup",release);rail.addEventListener("pointercancel",release);rail.addEventListener("focusin",e=>{const i=cards.findIndex(c=>c.contains(e.target));if(i>=0&&i!==active)move(i);});
    const observer=new ResizeObserver(schedule);observer.observe(rail);railObservers.push(observer);shell.refreshGallery=schedule;shell.focusOriginal=url=>{const i=items.findIndex(item=>item.url===url);if(i>=0)move(i,"instant");};schedule();
    return shell;
  }
  function projectResources(){
    const root=$("workspace");root.replaceChildren();const p=state.data.projects.find(x=>x.project_id===state.project&&x.company_key===state.company);if(!p){setLocation();return;}
    const all=originals(p),visible=all.filter(itemMatches);
    const header=make("div",null,"section-top"),left=make("div");text(left,"p","PROJECT WORKSPACE","eyebrow");text(left,"h2",p.name);text(left,"p",all.length+" distinct originals · "+(p.resource_count+p.document_count)+" register references");header.append(left);const back=text(header,"button","All company projects","utility-btn");back.addEventListener("click",()=>setLocation(state.company));root.append(header);
    if(p.company_assignment==="NEEDS_OWNER_CONFIRMATION")text(root,"p","Company assignment requires source-owner confirmation.","review");
    const intro=make("div",null,"matrix-intro");const intake=text(intro,"a","Project intake journal ↗","detail-project-link");intake.href="./intake.html?project="+encodeURIComponent(p.project_id);root.append(intro);
    if(p.project_id.startsWith("JPENT-ASTAM-")){const a=text(intro,"a","Astam feasibility research ↗","detail-project-link");a.href="./feasibility/";}
    const shell=make("section",null,"gallery-shell"),head=make("div",null,"gallery-head"),title=make("div");text(title,"h3","Project file library");text(title,"p","Separate carousels by document type. One original per card.");head.append(title);
    const switches=make("div",null,"gallery-switch"),galleryBtn=text(switches,"button","Curved gallery"),listBtn=text(switches,"button","Full list");galleryBtn.type=listBtn.type="button";head.append(switches);shell.append(head);
    const nav=make("nav",null,"category-jump");nav.setAttribute("aria-label","File categories");shell.append(nav);
    const rails=make("div",null,"category-rails"),stack=make("div",null,"group-stack");shell.append(rails,stack);
    for(const [key,label,slots] of families){
      const group=visible.filter(x=>x.family===key);
      if(group.length){const jump=text(nav,"button",label+" · "+group.length);jump.type="button";jump.dataset.family=key;jump.addEventListener("click",()=>{const target=document.getElementById((state.fileView==="gallery"?"files-":"list-")+key);target?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});});rails.append(railFor(key,label,group));}
      const details=make("details",null,"resource-group");details.id="list-"+key;details.open=group.length>0;details.dataset.group=key;const summary=text(details,"summary",label);text(summary,"small",group.length?" · "+group.length+" originals":" · Not registered");
      const body=make("div",null,"resource-items slots");
      for(const slot of slots){
        const entries=group.filter(x=>x.slot===slot),section=make("details",null,"resource-slot");section.dataset.slot=slot;section.open=entries.length>0;const h=text(section,"summary",slotLabels[slot]);text(h,"small",entries.length?" · "+entries.length:" · Not registered");const contents=make("div",null,"slot-contents");
        for(const item of entries){const row=make("div",null,"resource-entry"),btn=text(row,"button",null,"resource-line");text(btn,"strong",item.title);btn.type="button";btn.dataset.record=item.id;btn.setAttribute("aria-pressed",String(state.selected===item.id));const editions=item.records.map(editionLabel).filter(Boolean);if(editions.length)text(btn,"span",[...new Set(editions)].join(" / "));text(btn,"span",item.format+" · "+(humanLabel("approval",item.approval)||"Status unrecorded"));btn.addEventListener("click",()=>chooseFile(item));addActions(row,item,"resource-open");contents.append(row);}
        if(!entries.length)text(contents,"p","No "+slotLabels[slot].toLowerCase()+" registered or matching the filters.","slot-empty");section.append(contents);body.append(section);
      }details.append(body);stack.append(details);
    }
    if(!visible.length)text(rails,"p","No registered originals match these filters.","gallery-empty");
    function view(mode){state.fileView=mode;rails.hidden=mode!=="gallery";stack.hidden=mode==="gallery";galleryBtn.setAttribute("aria-pressed",String(mode==="gallery"));listBtn.setAttribute("aria-pressed",String(mode==="list"));if(mode==="gallery")for(const r of rails.children)r.refreshGallery?.();}
    galleryBtn.addEventListener("click",()=>view("gallery"));listBtn.addEventListener("click",()=>view("list"));view(state.fileView);root.append(shell);
    $("facet-count").textContent=visible.length+" of "+all.length+" distinct originals match · full list shows empty categories";
    const siblings=orderedProjects(state.company),at=siblings.findIndex(x=>x.project_id===p.project_id);const pager=make("nav",null,"page-trail project-pager");pager.setAttribute("aria-label","Previous and next projects");
    for(const [position,label] of [[at-1,"← Previous: "],[at+1,"Next: "]]){const item=siblings[position];if(item){const link=text(pager,"a",label+item.name);link.href="./?project="+encodeURIComponent(item.project_id);}}root.append(pager);
    if(state.initialFamily){const requested=state.initialFamily;state.initialFamily="";const role=({contracts:"A",combined:"B",materials:"C"})[requested],lang=params.get("lang");const item=visible.find(x=>x.records.some(r=>r.role===role&&r.language===lang))||visible.find(x=>x.records.some(r=>r.role===role))||visible.find(x=>x.family===requested);requestAnimationFrame(()=>{if(!item)return;const el=document.getElementById("files-"+item.family);el?.scrollIntoView({block:"start"});el?.focusOriginal?.(item.url);});}
  }
  function render() {
    if (!state.data) return;
    railObservers.splice(0).forEach(o=>o.disconnect());
    if (!state.company && state.project) {
      const fromLink = state.data.projects.find(p => p.project_id === state.project);
      if (fromLink) state.company = fromLink.company_key;
    }
    if (!state.data.companies.some(c => c.key === state.company)) {
      state.company = ""; state.project = "";
    }
    const current = state.data.projects.find(p => p.project_id === state.project);
    if (!current || current.company_key !== state.company) state.project = "";
    const showingProject = Boolean(state.project);
    $("facet-panel").hidden = !showingProject;
    if (showingProject && state.facetsProject !== state.project) {
      state.facets = {};
      state.facetsProject = state.project;
      populateFacets(state.project);
    }
    syncURL(); nav(); crumbs();
    if (!state.company) introCards();
    else if (!state.project) companyProjects();
    else projectResources();
    if (state.selected) {
      const selected = state.selectedItem || state.data.resources.find(r => r.id === state.selected);
      detail(selected || null);
    } else detail(null);
  }
  $("library-search").addEventListener("input", value => {
    state.query = value.target.value.trim().toLocaleLowerCase();
    render();
  });
  $("clear-search").addEventListener("click", () => {
    $("library-search").value = ""; state.query = ""; render(); $("library-search").focus();
  });
  for (const [field] of filterFields) {
    const select = $("facet-" + (field === "revision_note" ? "revision" : field));
    select.addEventListener("change", () => {
      state.facets[field] = select.value;
      render();
    });
  }
  $("clear-facets").addEventListener("click", () => {
    state.facets = {};
    if (state.project) populateFacets(state.project);
    render();
  });
  const load=path=>fetch(path,{cache:"no-store"}).then(response=>{if(!response.ok)throw Error("Unable to load "+path);return response.json();});
  Promise.all([load("./catalog.json"),load("./document-packets.json")]).then(([data,packets])=>{

    if (data.schema_version !== "2.0.0" || !Array.isArray(data.companies) ||
        !Array.isArray(data.projects) || !Array.isArray(data.resources) || !Array.isArray(data.groups)) {
      throw Error("Unrecognized catalogue version");
    }
    if (data.resources.some(r => !safeDrive(r.url))) throw Error("Invalid Drive source route");
    if(packets.schema_version!=="1.0.0"||!Array.isArray(packets.documents)||packets.documents.some(d=>!safeDrive(d.drive_url)))throw Error("Invalid client document registry");
    state.packets=packets;state.data = data;
    $("metric-companies").textContent = String(data.companies.length);
    $("metric-projects").textContent = String(data.projects.length);
    $("metric-records").textContent = String(data.resources.length + data.projects.reduce((n,p) => n+p.document_count, 0));
    $("site-status").textContent = "Published from the reviewed owner register · " + data.verified_on_npt +
      " · Source file approvals remain independent";
    render();
  }).catch(error => {
    $("site-status").textContent = "Directory unavailable: " + error.message;
    $("workspace").replaceChildren(text(make("div"), "p", "The reviewed index cannot be loaded. No source approval should be inferred.", "empty"));
  });
})();
