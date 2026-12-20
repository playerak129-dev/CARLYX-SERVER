const state={missions:[],events:[],agents:[],agentCommands:[],page:"overview"};
const titles={overview:"Vue générale",missions:"Missions",new:"Nouvelle mission",execution:"Exécution",integrations:"Intégrations",activity:"Activité",settings:"Paramètres"};
const $=id=>document.getElementById(id);
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3000)}
function escapeHTML(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function api(path,options={}){const headers={"accept":"application/json",...(options.body?{"content-type":"application/json"}:{}),...(options.headers||{})};const response=await fetch(path,{...options,headers,credentials:"same-origin",cache:"no-store"});const data=await response.json().catch(()=>({}));if(!response.ok){const error=new Error(data.message||data.error||"La requête a échoué.");error.status=response.status;throw error}return data}
function go(page){if(!titles[page])return;state.page=page;document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id==="page-"+page));document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===page));$("crumb").textContent=titles[page];window.scrollTo({top:0,behavior:"smooth"})}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.page)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.go)));
function statusLabel(status){return ({created:"À organiser",interviewing:"En clarification",planned:"Planifiée",awaiting_approval:"En attente d'accord",running:"En cours",verifying:"Vérification",completed:"Terminée",paused:"En pause",blocked:"Bloquée",failed:"Échec"})[status]||status}
function missionCard(m){const meta=m.metadata||{};const date=m.createdAt?new Date(m.createdAt).toLocaleDateString("fr-FR"):"—";const status=m.status||"created";const tone=status==="completed"?"green":status==="blocked"||status==="failed"?"amber":"blue";return '<article class="mission"><div class="mission-main"><div class="mission-title">'+escapeHTML(m.goal)+'</div><div class="mission-meta">Créée '+escapeHTML(date)+' · Priorité '+escapeHTML(meta.priority||"Normale")+(meta.deadline?' · Échéance '+escapeHTML(meta.deadline):"")+(m.localOnly?' · Conservée sur cet appareil':"")+'</div></div><span class="tag '+tone+'">'+escapeHTML(m.localOnly?"Brouillon local":statusLabel(status))+'</span></article>'}
function renderMissions(){const q=($("mission-search")?.value||"").toLowerCase();const filter=$("mission-filter")?.value||"all";const rows=state.missions.filter(m=>(m.goal||"").toLowerCase().includes(q)&&(filter==="all"||m.status===filter));$("mission-list").innerHTML=rows.length?rows.map(missionCard).join(""):'<div class="empty">Aucune mission trouvée.</div>';$("recent-list").innerHTML=state.missions.length?state.missions.slice(0,4).map(missionCard).join(""):'<div class="empty">Aucune mission. Créez votre première mission.</div>';$("stat-total").textContent=state.missions.length;$("stat-planning").textContent=state.missions.filter(m=>!["completed","failed"].includes(m.status)).length;$("stat-done").textContent=state.missions.filter(m=>m.status==="completed").length}
function renderActivity(){$("activity-list").innerHTML=state.events.length?state.events.map(event=>'<div class="mission"><div class="mission-main"><div class="mission-title">'+escapeHTML(event.reason||statusLabel(event.toStatus)||event.type)+'</div><div class="mission-meta">'+escapeHTML(event.missionGoal||"Mission")+' · '+escapeHTML(new Date(event.occurredAt).toLocaleString("fr-FR"))+'</div></div><span class="tag">'+escapeHTML(event.actorType||"system")+'</span></div>').join(""):'<div class="empty">Aucun événement enregistré pour le moment.</div>'}
const LOCAL_DRAFTS_KEY="carlyx.local-drafts.v1";
function readLocalDrafts(){try{const value=JSON.parse(localStorage.getItem(LOCAL_DRAFTS_KEY)||"[]");return Array.isArray(value)?value:[]}catch{return[]}}
function saveLocalDrafts(){localStorage.setItem(LOCAL_DRAFTS_KEY,JSON.stringify(state.missions.filter(m=>m.localOnly)))}
function exportLocalDrafts(){const drafts=readLocalDrafts();if(!drafts.length){toast("Aucun brouillon local à exporter.");return}const payload={format:"carlyx-local-drafts",version:1,exportedAt:new Date().toISOString(),drafts};const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="carlyx-brouillons-locaux.json";document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);toast(drafts.length+" brouillon(s) exporté(s).")}
async function importLocalDrafts(file){if(!file)return;if(file.size>2*1024*1024){toast("Fichier trop volumineux (2 Mo maximum).");return}try{const payload=JSON.parse(await file.text());if(payload?.format!=="carlyx-local-drafts"||payload?.version!==1||!Array.isArray(payload.drafts)||payload.drafts.length>1000){toast("Sauvegarde CARLYX invalide ou version inconnue.");return}const current=readLocalDrafts();const ids=new Set(current.map(d=>d.id));const accepted=[];for(const draft of payload.drafts){if(!draft||typeof draft.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(draft.id)||ids.has(draft.id)||typeof draft.goal!=="string"||draft.goal.trim().length<3||draft.goal.length>10000||typeof draft.createdAt!=="string"||!Number.isFinite(Date.parse(draft.createdAt)))continue;const meta=draft.metadata&&typeof draft.metadata==="object"?draft.metadata:{};accepted.push({id:draft.id,goal:draft.goal,status:"created",localOnly:true,createdAt:new Date(draft.createdAt).toISOString(),metadata:{deadline:typeof meta.deadline==="string"&&/^\\d{4}-\\d{2}-\\d{2}$/.test(meta.deadline)?meta.deadline:null,priority:["Basse","Normale","Haute","Critique"].includes(meta.priority)?meta.priority:"Normale",constraints:typeof meta.constraints==="string"?meta.constraints.slice(0,3000):""}});ids.add(draft.id)}if(!accepted.length){toast("Aucun nouveau brouillon valide à importer.");return}if(current.length+accepted.length>1000){toast("Limite atteinte : 1 000 brouillons locaux maximum.");return}localStorage.setItem(LOCAL_DRAFTS_KEY,JSON.stringify([...current,...accepted]));await refreshData();toast(accepted.length+" brouillon(s) restauré(s).")}catch(error){toast("Import impossible : fichier illisible ou stockage indisponible.")}}
async function refreshData(){const [missionData,eventData,system]=await Promise.all([api("/ui/missions?limit=100"),api("/ui/activity"),api("/ui/system")]);try{const [agentData,commandData]=await Promise.all([api("/ui/agents"),api("/ui/agent-commands")]);state.agents=agentData.devices||[];state.agentCommands=commandData.commands||[];}catch{state.agents=[];state.agentCommands=[];}renderAgents();renderAgentCommands();state.events=eventData.events||[];const localDrafts=readLocalDrafts().map(draft=>({...draft,localOnly:true}));const serverMissions=system.database==="connected"?(missionData.items||[]):[];const serverIds=new Set(serverMissions.map(m=>m.id));state.missions=[...localDrafts.filter(d=>!serverIds.has(d.id)),...serverMissions];$("storage-label").textContent=system.database==="connected"?(localDrafts.length?`Neon + ${localDrafts.length} brouillon(s) local(aux)`:"Stockage serveur Neon"):"Brouillons locaux · cet appareil";renderMissions();renderActivity();$("planner-label").textContent=system.plannerConfigured?"Fournisseur de planification configuré":"Planification IA non configurée";$("planner-tag").textContent=system.plannerConfigured?"Disponible":"Non configuré";$("planner-tag").className="tag "+(system.plannerConfigured?"green":"amber")}
async function renderAgents(){
  const devices=state.agents||[];
  const active=devices.filter(d=>!d.revokedAt);
  $("agent-summary").textContent=active.length?active.length+" appareil(s) actif(s)":"Aucun appareil associé";
  $("agent-tag").textContent=active.length?"Connecté(s)":"À associer";
  $("agent-tag").className="tag "+(active.length?"green":"amber");
  $("agent-device-list").innerHTML=devices.length?devices.map(d=>{
    const online=d.lastSeenAt&&Date.now()-Date.parse(d.lastSeenAt)<3*60*1000;
    const status=d.revokedAt?"Révoqué":online?"En ligne":"Hors ligne";
    const tone=d.revokedAt?"amber":online?"green":"blue";
    return '<div class="mission"><div class="mission-main"><div class="mission-title">'+escapeHTML(d.deviceLabel)+'</div><div class="mission-meta">'+escapeHTML(d.platform)+" · Android "+escapeHTML(d.osVersion)+" · Agent "+escapeHTML(d.agentVersion)+" · Dernier signal : "+escapeHTML(d.lastSeenAt?new Date(d.lastSeenAt).toLocaleString("fr-FR"):"Jamais")+'</div></div><span class="tag '+tone+'">'+status+'</span>'+(d.revokedAt?"":'<button class="btn secondary" type="button" data-agent-diagnostics="'+escapeHTML(d.id)+'" style="padding:7px 9px">Diagnostic</button><button class="btn ghost" type="button" data-agent-revoke="'+escapeHTML(d.id)+'" style="padding:7px 9px">Révoquer</button>')+'</div>';
  }).join(""):'<div class="empty">Aucun téléphone associé. Génère un code pour commencer.</div>';
}

function renderAgentCommands(){
  const commands=state.agentCommands||[];
  $("agent-command-list").innerHTML=commands.length?commands.map(command=>{
    const labels={queued:"En attente",claimed:"Reçue",succeeded:"Terminée",failed:"Échec",expired:"Expirée"};
    const tone=command.status==="succeeded"?"green":command.status==="failed"||command.status==="expired"?"amber":"blue";
    return '<div class="mission"><div class="mission-main"><div class="mission-title">Diagnostic appareil</div><div class="mission-meta">'+escapeHTML(command.deviceId)+' · '+escapeHTML(new Date(command.createdAt).toLocaleString("fr-FR"))+'</div></div><span class="tag '+tone+'">'+escapeHTML(labels[command.status]||command.status)+'</span></div>';
  }).join(""):'<div class="empty">Aucune commande envoyée.</div>';
}
async function requestAgentDiagnostics(id){
  if(!confirm("Envoyer une demande de diagnostic en lecture seule à cet appareil ?"))return;
  try{
    await api("/ui/agents/"+encodeURIComponent(id)+"/diagnostics",{method:"POST"});
    const result=await api("/ui/agent-commands");
    state.agentCommands=result.commands||[];
    renderAgentCommands();
    toast("Demande de diagnostic mise en file. L'application Android doit rester ouverte.");
  }catch(error){if(error.status===401)showGate("Session expirée.");else toast("Diagnostic impossible : "+error.message)}
}
async function createAgentPairing(){
  const label=$("agent-device-label").value.trim();
  if(!label){toast("Indique un nom pour ton téléphone.");return}
  const button=$("agent-create-pairing"),panel=$("agent-pairing-result");
  button.disabled=true;button.textContent="Génération…";
  try{
    const result=await api("/ui/agents/pairing-challenges",{method:"POST",body:JSON.stringify({deviceLabel:label})});
    panel.style.display="block";
    panel.innerHTML='<b>Code d’association à usage unique</b><div style="font-size:24px;font-weight:900;letter-spacing:.12em;margin:8px 0;overflow-wrap:anywhere">'+escapeHTML(result.code)+'</div><div class="small">Expire le '+escapeHTML(new Date(result.expiresAt).toLocaleString("fr-FR"))+'. Utilise-le dans l’application Android CARLYX. Ce code ne peut être utilisé qu’une seule fois.</div><div class="actions" style="margin-top:10px"><button class="btn secondary" id="agent-copy-code" type="button">Copier le code</button></div>';
    $("agent-copy-code").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(result.code);toast("Code copié.")}catch{toast("Copie non autorisée par le navigateur.")}});
    toast("Code d’association créé. Il expire dans cinq minutes.");
  }catch(error){if(error.status===401)showGate("Session expirée.");else toast("Impossible de créer le code : "+error.message)}
  finally{button.disabled=false;button.textContent="Générer un code d'association"}
}
async function revokeAgent(id){
  if(!confirm("Révoquer l’accès de cet appareil ? Il ne pourra plus envoyer de heartbeat."))return;
  try{await api("/ui/agents/"+encodeURIComponent(id)+"/revoke",{method:"POST"});await refreshData();toast("Accès de l’appareil révoqué.")}
  catch(error){if(error.status===401)showGate("Session expirée.");else toast("Révocation impossible : "+error.message)}
}
async function health(){const [live,ready]=await Promise.all([fetch("/health",{cache:"no-store"}).then(r=>r.ok).catch(()=>false),fetch("/health/ready",{cache:"no-store"}).then(async r=>({ok:r.ok,data:await r.json()})).catch(()=>({ok:false,data:{}}))]);$("stat-services").textContent=(live?1:0)+(ready.ok&&ready.data.status==="ready"?1:0)+"/2";const connected=ready.ok&&ready.data.status==="ready";$("db-label").textContent=connected?"Base de données Neon joignable":"Mode local temporaire";$("db-tag").textContent=connected?"Connectée":"Non configurée";$("db-tag").className="tag "+(connected?"green":"amber")}
function showGate(message=""){$("access-gate").classList.add("open");$("gate-error").textContent=message;$("access-key").focus()}
function hideGate(){$("access-gate").classList.remove("open");$("gate-error").textContent="";$("access-key").value=""}
async function initialize(){try{const session=await api("/ui/session");if(!session.authenticated){showGate();return}hideGate();try{await Promise.all([refreshData(),health()])}catch(error){toast("Session ouverte. Base de données à configurer : "+error.message)}}catch(error){showGate(error.message)}}
$("access-form").addEventListener("submit",async event=>{event.preventDefault();const key=$("access-key").value;const button=event.submitter;button.disabled=true;button.textContent="Vérification…";try{await api("/ui/session",{method:"POST",body:JSON.stringify({accessKey:key})});hideGate();toast("Session sécurisée ouverte.");try{await Promise.all([refreshData(),health()])}catch(error){toast("Session ouverte. Base de données à configurer : "+error.message)}}catch(error){showGate(error.status===401?"Clé incorrecte.":error.message)}finally{button.disabled=false;button.textContent="Déverrouiller CARLYX"}});
$("logout").addEventListener("click",async()=>{try{await api("/ui/session",{method:"DELETE"});state.missions=[];state.events=[];renderMissions();renderActivity();showGate("Session fermée.")}catch(error){toast(error.message)}});
$("mission-form").addEventListener("submit",async event=>{event.preventDefault();const button=event.submitter;button.disabled=true;button.textContent="Enregistrement…";const body={goal:$("goal").value.trim(),deadline:$("deadline").value||undefined,priority:$("priority").value,constraints:$("constraints").value.trim()};try{const ready=await fetch("/health/ready",{cache:"no-store"}).then(r=>r.ok).catch(()=>false);if(ready){await api("/ui/missions",{method:"POST",body:JSON.stringify(body)});toast("Mission enregistrée sur le serveur.")}else{const draft={id:crypto.randomUUID(),goal:body.goal,status:"created",localOnly:true,createdAt:new Date().toISOString(),metadata:{deadline:body.deadline||null,priority:body.priority,constraints:body.constraints}};state.missions.unshift(draft);saveLocalDrafts();toast("Brouillon enregistré sur cet appareil uniquement.")}event.target.reset();await refreshData();go("missions")}catch(error){if(error.status===401)showGate("Votre session a expiré.");else toast(error.message)}finally{button.disabled=false;button.textContent="Enregistrer le brouillon"}});
$("mission-search").addEventListener("input",renderMissions);$("mission-filter").addEventListener("change",renderMissions);
$("export-drafts").addEventListener("click",exportLocalDrafts);$("import-drafts").addEventListener("click",()=>$("draft-import-file").click());$("draft-import-file").addEventListener("change",async event=>{await importLocalDrafts(event.target.files?.[0]);event.target.value="";});
$("agent-create-pairing").addEventListener("click",createAgentPairing);$("agent-refresh").addEventListener("click",async()=>{try{const result=await api("/ui/agents");state.agents=result.devices||[];renderAgents();toast("Liste des appareils actualisée.")}catch(error){toast(error.message)}});$("agent-device-list").addEventListener("click",event=>{const diagnostic=event.target.closest("[data-agent-diagnostics]");if(diagnostic){requestAgentDiagnostics(diagnostic.dataset.agentDiagnostics);return}const button=event.target.closest("[data-agent-revoke]");if(button)revokeAgent(button.dataset.agentRevoke)});
$("refresh-data").addEventListener("click",async()=>{try{await Promise.all([refreshData(),health()]);toast("Données actualisées.")}catch(error){toast(error.message)}});

async function requestPlannerDraft(){
  const goal=$("goal").value.trim();
  if(goal.length<3){toast("Décris d'abord ton objectif (3 caractères minimum).");$("goal").focus();return}
  const button=$("planner-run");
  const answers={};
  document.querySelectorAll("[data-planner-answer]").forEach(input=>{const value=input.value.trim();if(value)answers[input.dataset.plannerAnswer]=value});
  const context={deadline:$("deadline").value||null,priority:$("priority").value,constraints:$("constraints").value.trim(),clarificationAnswers:answers};
  button.disabled=true;button.textContent="Analyse en cours…";
  const panel=$("planner-result"),body=$("planner-result-body");
  panel.style.display="block";$("planner-result-status").textContent="Analyse";body.textContent="CARLYX analyse l'objectif et prépare une proposition…";
  try{
    const result=await api("/ui/planner/draft",{method:"POST",body:JSON.stringify({goal,context})});
    const draft=result.draft;
    $("planner-result-status").textContent=draft.readyForApproval?"Plan à examiner":"Précisions requises";
    const questions=draft.questions.map(q=>'<div class="field" style="margin:12px 0"><label>'+escapeHTML(q.question)+(q.required?' · obligatoire':' · facultatif')+'</label><p class="small muted">'+escapeHTML(q.reason)+'</p><textarea data-planner-answer="'+escapeHTML(q.id)+'" maxlength="1000" placeholder="Ta réponse…"></textarea></div>').join("");
    const assumptions=draft.assumptions.length?'<h3>Hypothèses</h3><ul>'+draft.assumptions.map(a=>'<li>'+escapeHTML(a)+'</li>').join("")+'</ul>':"";
    const steps='<h3>Étapes proposées</h3><ol>'+draft.steps.map(s=>'<li style="margin:9px 0"><b>'+escapeHTML(s.title)+'</b><div class="small muted">'+escapeHTML(s.description)+'</div><span class="tag '+(s.risk==="sensitive"||s.risk==="irreversible"?"amber":"blue")+'">'+escapeHTML(s.risk)+(s.requiresApproval?" · accord requis":"")+'</span></li>').join("")+'</ol>';
    body.innerHTML='<h3>'+escapeHTML(draft.summary)+'</h3><p>'+escapeHTML(draft.objective)+'</p>'+assumptions+(questions?'<h3>Questions de clarification</h3>'+questions:"")+steps+'<div class="notice">'+(draft.readyForApproval?"Le plan peut être examiné pour validation.":"Réponds aux questions nécessaires, puis demande une nouvelle analyse.")+' Aucun travail externe n’a été exécuté.</div>'+(questions?'<div class="actions" style="margin-top:14px"><button class="btn" id="planner-revise" type="button">Réviser avec mes réponses</button></div>':"");
    const revise=$("planner-revise");if(revise)revise.addEventListener("click",requestPlannerDraft);
  }catch(error){
    $("planner-result-status").textContent="Indisponible";
    body.textContent=error.status===503?"Le moteur de planification n'est pas configuré sur le serveur. Les brouillons restent disponibles.":error.status===401?"La session a expiré. Déverrouille CARLYX à nouveau.":(error.message||"La planification a échoué. Aucun travail externe n'a été exécuté.");
    if(error.status===401)showGate("Votre session a expiré.");
  }finally{button.disabled=false;button.textContent="Analyser et préparer le plan"}
}
$("planner-run").addEventListener("click",requestPlannerDraft);

initialize();
