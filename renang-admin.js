document.addEventListener("DOMContentLoaded", () => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => Array.from(root.querySelectorAll(selector));
  const db = window.db;
  const state = {
    user:null, meetId:null, meets:[], clubs:[], schools:[], athletes:[],
    groups:[], events:[], sessions:[], sessionEvents:[], entries:[], committees:[],
    importRows:[], importFileName:"", importBatchId:null
  };
  const text = value => String(value ?? "");
  const esc = value => text(value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  const dateLabel = value => value ? new Date(value+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"}) : "—";
  const fmtTime = ms => {
    if (ms === null || ms === undefined || ms === "") return "—";
    const n=Number(ms); if (!Number.isFinite(n)) return "—";
    const sec=Math.floor(n/1000), cent=Math.round((n%1000)/10);
    return Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")+"."+String(cent).padStart(2,"0");
  };
  const secondsToMs = value => {
    if (value === "" || value === null || value === undefined) return null;
    const n=Number(value); return Number.isFinite(n) && n>0 ? Math.round(n*1000) : null;
  };
  const message = (id, value, isError=false) => {
    const el=$("#"+id); if (!el) return;
    el.textContent=value || ""; el.className="swim-message"+(isError?" is-error":" is-success");
  };
  const fail = (error, label="Operasi gagal") => {
    console.error(label,error);
    return (error && error.message) ? error.message : label+". Periksa koneksi atau kebijakan akses Supabase.";
  };
  const run = async (promise, label) => {
    const result=await promise;
    if (result.error) throw new Error(fail(result.error,label));
    return result.data;
  };
  const currentMeet = () => state.meets.find(m=>m.id===state.meetId) || null;
  const meetId = () => state.meetId;
  const strokeLabel = v => ({freestyle:"Bebas",breaststroke:"Dada",backstroke:"Punggung",butterfly:"Kupu-kupu",medley:"Ganti"}[v] || v);
  const sexLabel = v => ({male:"Putra",female:"Putri",mixed:"Campuran"}[v] || v);
  const groupLabel = id => (state.groups.find(x=>x.id===id)||{}).label || "KU belum dipilih";
  const eventLabel = id => {
    const e=state.events.find(x=>x.id===id);
    return e ? [groupLabel(e.age_group_id),e.distance_m+" m",strokeLabel(e.stroke),sexLabel(e.sex)].join(" · ") : "Nomor tidak ditemukan";
  };
  const setOptions = (select, items, placeholder, labelFn, keep=true) => {
    if(!select) return;
    const previous=keep?select.value:"";
    select.innerHTML='<option value="">'+esc(placeholder)+'</option>'+items.map(item=>'<option value="'+esc(item.id)+'">'+esc(labelFn(item))+'</option>').join("");
    if(previous && items.some(x=>x.id===previous)) select.value=previous;
  };
  const makeTable = (headers, rows) => {
    if(!rows.length) return '<div class="swim-empty">Belum ada data.</div>';
    return '<table class="swim-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+
      rows.join("")+'</tbody></table>';
  };
  const rowActions = (kind,id,allowDeactivate=false) =>
    '<div class="swim-row-actions"><button type="button" class="swim-mini-btn" data-edit="'+esc(kind)+'" data-id="'+esc(id)+'">Edit</button>'+
    (allowDeactivate?'<button type="button" class="swim-mini-btn swim-mini-muted" data-toggle="'+esc(kind)+'" data-id="'+esc(id)+'">Nonaktifkan</button>':'')+'</div>';
  const logAction = async (action, entity, entityId, details={}) => {
    if(!state.meetId) return;
    const {error}=await db.from("swim_audit_logs").insert({
      meet_id:state.meetId,actor_id:state.user?.id,action,entity_type:entity,
      entity_id:String(entityId ?? ""),details
    });
    if(error) console.warn("Audit log tidak tersimpan:",error.message);
  };
  const confirmAction = messageText => window.confirm(messageText);
  const formValue = id => $("#"+id)?.value.trim() || "";
  const checked = id => Boolean($("#"+id)?.checked);
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  async function authenticate() {
    if(!db){ $("#loginMessage").textContent="Konfigurasi Supabase belum siap. Periksa supabase-config.js."; return; }
    const {data,error}=await db.auth.getUser();
    if(error) throw error;
    if(!data.user){ $("#loginCard").classList.remove("hidden"); $("#adminApp").classList.add("hidden"); return; }
    const membership=await db.from("organizer_admins").select("user_id").eq("user_id",data.user.id).maybeSingle();
    if(membership.error || !membership.data){
      await db.auth.signOut();
      $("#loginMessage").textContent="Akun ini belum terdaftar sebagai Master Admin Rajawali.";
      $("#loginCard").classList.remove("hidden"); return;
    }
    state.user=data.user;
    $("#loginCard").classList.add("hidden"); $("#adminApp").classList.remove("hidden");
    $("#logoutBtn").classList.remove("hidden");
    await loadMeets();
  }

  async function loadMeets() {
    state.meets=await run(db.from("swim_meets").select("*").order("created_at",{ascending:false}),"Memuat kejuaraan");
    const select=$("#activeMeet");
    const previous=state.meetId;
    select.innerHTML=state.meets.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+' · '+esc(m.status)+'</option>').join("");
    state.meetId=state.meets.some(m=>m.id===previous)?previous:(state.meets[0]?.id||null);
    select.value=state.meetId||"";
    renderMeetTable();
    if(state.meetId) await loadMeetData();
    else renderNoMeet();
  }

  function renderNoMeet(){
    ["clubTable","schoolTable","athleteTable","kuTable","eventTable","sessionTable","entryTable","committeeTable","auditTable"].forEach(id=>{
      const el=$("#"+id); if(el) el.innerHTML='<div class="swim-empty">Buat atau pilih kejuaraan terlebih dahulu.</div>';
    });
    ["statOrganizations","statAthletes","statEvents","statEntries"].forEach(id=>$("#"+id).textContent="0");
    $("#overviewContent").innerHTML='<div class="swim-empty">Belum ada kejuaraan. Buka menu Kejuaraan untuk membuat kejuaraan pertama.</div>';
    refreshOptions();
  }

  async function loadMeetData() {
    if(!state.meetId){renderNoMeet();return;}
    const mid=state.meetId;
    const queries=await Promise.all([
      db.from("swim_clubs").select("*").order("name"),
      db.from("swim_schools").select("*").order("name"),
      db.from("swim_athletes").select("*").order("full_name"),
      db.from("swim_age_groups").select("*").eq("meet_id",mid).order("sort_order"),
      db.from("swim_events").select("*").eq("meet_id",mid).order("sort_order"),
      db.from("swim_sessions").select("*").eq("meet_id",mid).order("session_date"),
      db.from("swim_session_events").select("*").eq("meet_id",mid).order("sort_order"),
      db.from("swim_entries").select("*").eq("meet_id",mid).order("created_at",{ascending:false}),
      db.from("swim_committee_members").select("*").eq("meet_id",mid).order("created_at"),
      db.from("swim_audit_logs").select("*").eq("meet_id",mid).order("created_at",{ascending:false}).limit(100)
    ]);
    const names=["klub","sekolah","atlet","KU","nomor lomba","sesi","hubungan sesi","pendaftaran","panitia","audit log"];
    queries.forEach((r,i)=>{if(r.error) throw new Error("Gagal memuat "+names[i]+": "+r.error.message);});
    [state.clubs,state.schools,state.athletes,state.groups,state.events,state.sessions,state.sessionEvents,state.entries,state.committees,state.audit]=queries.map(r=>r.data||[]);
    renderAll();
  }

  function renderAll(){
    renderMeetTable(); renderOrganizations(); renderAthletes(); renderGroups(); renderEvents();
    renderSessions(); renderEntries(); renderCommittees(); renderAudit(); renderOverview(); refreshOptions();
    $("#statOrganizations").textContent=state.clubs.length+state.schools.length;
    $("#statAthletes").textContent=state.athletes.length;
    $("#statEvents").textContent=state.events.length;
    $("#statEntries").textContent=state.entries.length;
  }
  function refreshOptions(){
    setOptions($("#athleteClub"),state.clubs,"— Tidak ada —",x=>x.name);
    setOptions($("#athleteSchool"),state.schools,"— Tidak ada —",x=>x.name);
    setOptions($("#eventKu"),state.groups.filter(x=>x.is_active),"Pilih KU",x=>x.label+(x.sex?" · "+sexLabel(x.sex):""));
    setOptions($("#entryAthlete"),state.athletes.filter(x=>x.is_active),"Pilih atlet",x=>x.full_name+" · "+(x.athlete_code||"tanpa kode"));
    setOptions($("#entryEvent"),state.events.filter(x=>x.is_active),"Pilih nomor lomba",x=>eventLabel(x.id));
    setOptions($("#linkSession"),state.sessions,"Pilih sesi",x=>x.session_name+" · "+dateLabel(x.session_date));
    setOptions($("#linkEvent"),state.events.filter(x=>x.is_active),"Pilih nomor lomba",x=>eventLabel(x.id));
  }
  function renderOverview(){
    const meet=currentMeet();
    $("#overviewContent").innerHTML=meet?[
      ["Nama Kejuaraan",meet.name],["Lokasi",meet.venue||"Belum diatur"],
      ["Kolam",meet.pool_length_m+" meter"],["Lintasan",meet.lane_count],
      ["Tanggal Acuan KU",dateLabel(meet.age_reference_date)],["Status",meet.status]
    ].map(x=>'<article class="swim-overview-card"><small>'+esc(x[0])+'</small><b>'+esc(x[1])+'</b></article>').join(""):'<div class="swim-empty">Belum ada kejuaraan.</div>';
  }
  function renderMeetTable(){
    $("#meetTable").innerHTML=makeTable(["Kejuaraan","Tanggal","Kolam","Lintasan","Status","Aksi"],state.meets.map(m=>
      '<tr><td><b>'+esc(m.name)+'</b><small>'+esc(m.slug)+'</small></td><td>'+esc(dateLabel(m.start_date))+'</td><td>'+m.pool_length_m+' m</td><td>'+m.lane_count+'</td><td><span class="swim-status">'+esc(m.status)+'</span></td><td>'+rowActions("meet",m.id)+'</td></tr>'
    ));
  }
  function renderOrganizations(){
    $("#clubTable").innerHTML=makeTable(["Nama Klub","Kota","Pelatih","Aksi"],state.clubs.map(x=>
      '<tr><td>'+esc(x.name)+'</td><td>'+esc(x.city||"—")+'</td><td>'+esc(x.coach_name||"—")+'</td><td>'+rowActions("club",x.id)+'</td></tr>'
    ));
    $("#schoolTable").innerHTML=makeTable(["Nama Sekolah","Kota","Kontak","Aksi"],state.schools.map(x=>
      '<tr><td>'+esc(x.name)+'</td><td>'+esc(x.city||"—")+'</td><td>'+esc(x.contact_name||"—")+'</td><td>'+rowActions("school",x.id)+'</td></tr>'
    ));
  }
  function renderAthletes(){
    const search=formValue("athleteSearch").toLowerCase();
    const rows=state.athletes.filter(a=>(a.full_name+" "+(a.athlete_code||"")).toLowerCase().includes(search));
    $("#athleteCount").textContent=rows.length+" atlet";
    $("#athleteTable").innerHTML=makeTable(["Kode","Nama Atlet","JK","Tanggal Lahir","Klub / Sekolah","Status","Aksi"],rows.map(a=>{
      const club=state.clubs.find(x=>x.id===a.club_id)?.name||"—";
      const school=state.schools.find(x=>x.id===a.school_id)?.name||"—";
      return '<tr><td>'+esc(a.athlete_code||"—")+'</td><td><b>'+esc(a.full_name)+'</b></td><td>'+esc(sexLabel(a.sex))+'</td><td>'+esc(dateLabel(a.birth_date))+'</td><td>'+esc(club)+'<small>'+esc(school)+'</small></td><td>'+ (a.is_active?"Aktif":"Nonaktif")+'</td><td>'+rowActions("athlete",a.id,true)+'</td></tr>';
    }));
  }
  function renderGroups(){
    $("#kuTable").innerHTML=makeTable(["Nama KU","Rentang Usia","Jenis Kelamin","Urutan","Status","Aksi"],state.groups.map(g=>
      '<tr><td><b>'+esc(g.label)+'</b></td><td>'+g.min_age+'–'+g.max_age+' tahun</td><td>'+esc(g.sex?sexLabel(g.sex):"Putra & Putri")+'</td><td>'+g.sort_order+'</td><td>'+ (g.is_active?"Aktif":"Nonaktif")+'</td><td>'+rowActions("ku",g.id,true)+'</td></tr>'
    ));
  }
  function renderEvents(){
    $("#eventTable").innerHTML=makeTable(["Nomor","KU","Jarak / Gaya","Peserta","Format","Aksi"],state.events.map(e=>
      '<tr><td><b>'+esc(e.event_code||"Tanpa kode")+'</b></td><td>'+esc(groupLabel(e.age_group_id))+'</td><td>'+e.distance_m+' m · '+esc(strokeLabel(e.stroke))+'</td><td>'+esc(sexLabel(e.sex))+(e.is_relay?" · Estafet":"")+'</td><td>'+ (e.race_format==="prelims_finals"?"Penyisihan + Final":"Timed Final")+'</td><td>'+rowActions("event",e.id,true)+'</td></tr>'
    ));
  }
  function renderSessions(){
    const rows=state.sessions.map(s=>{
      const linked=state.sessionEvents.filter(x=>x.session_id===s.id).map(x=>eventLabel(x.event_id)).join("<br>")||"Belum ada nomor lomba";
      return '<tr><td><b>'+esc(s.session_name)+'</b><small>'+esc(linked).replace(/&lt;br&gt;/g,"<br>")+'</small></td><td>'+esc(dateLabel(s.session_date))+'</td><td>'+esc(s.start_time||"—")+'</td><td>'+esc(s.warmup_start||"—")+'</td><td>'+rowActions("session",s.id)+'</td></tr>';
    });
    $("#sessionTable").innerHTML=makeTable(["Sesi / Nomor Lomba","Tanggal","Mulai","Pemanasan","Aksi"],rows);
  }
  function renderEntries(){
    const search=formValue("entrySearch").toLowerCase();
    const athleteById=new Map(state.athletes.map(a=>[a.id,a]));
    const rows=state.entries.filter(e=>{
      const a=athleteById.get(e.athlete_id);
      return ((a?.full_name||"")+" "+eventLabel(e.event_id)).toLowerCase().includes(search);
    });
    $("#entryTable").innerHTML=makeTable(["Atlet","Nomor Lomba","Waktu Awal","Status"],rows.map(e=>{
      const a=athleteById.get(e.athlete_id);
      return '<tr><td>'+esc(a?.full_name||"Atlet tidak ditemukan")+'</td><td>'+esc(eventLabel(e.event_id))+'</td><td>'+esc(fmtTime(e.seed_time_ms))+'</td><td>'+esc(e.entry_status)+'</td></tr>';
    }));
  }
  function renderCommittees(){
    $("#committeeTable").innerHTML=makeTable(["Petugas","Jabatan","Hak Akses","Status"],state.committees.map(c=>{
      const permissions=[];
      if(c.can_manage_entries)permissions.push("Pendaftaran"); if(c.can_manage_heats)permissions.push("Heat");
      if(c.can_record_times)permissions.push("Catat waktu"); if(c.can_verify_results)permissions.push("Verifikasi");
      if(c.can_approve_results)permissions.push("Persetujuan"); if(c.can_publish_results)permissions.push("Publikasi");
      if(c.can_view_reports)permissions.push("Laporan");
      return '<tr><td>'+esc(c.display_name||c.user_id)+'<small>'+esc(c.user_id)+'</small></td><td>'+esc(c.role_label)+'</td><td>'+esc(permissions.join(", ")||"Tidak ada")+'</td><td>'+(c.is_active?"Aktif":"Nonaktif")+'</td></tr>';
    }));
  }
  function renderAudit(){
    const rows=state.audit||[];
    $("#auditTable").innerHTML=makeTable(["Waktu","Pengguna","Aksi","Objek","Detail"],rows.map(x=>
      '<tr><td>'+esc(new Date(x.created_at).toLocaleString("id-ID"))+'</td><td>'+esc(x.actor_id||"—")+'</td><td>'+esc(x.action)+'</td><td>'+esc(x.entity_type)+" / "+esc(x.entity_id||"—")+'</td><td>'+esc(JSON.stringify(x.details||{}))+'</td></tr>'
    ));
  }

  async function saveMeet(event){
    event.preventDefault();
    const payload={
      name:formValue("meetName"),slug:formValue("meetSlug"),organizer:formValue("meetOrganizer")||null,
      venue:formValue("meetVenue")||null,address:formValue("meetAddress")||null,city:formValue("meetCity")||null,
      province:formValue("meetProvince")||null,start_date:formValue("meetStart")||null,end_date:formValue("meetEnd")||null,
      pool_length_m:Number(formValue("meetPool")),lane_count:Number(formValue("meetLanes")),
      age_reference_date:formValue("meetAgeDate")||null,status:formValue("meetStatus"),
      is_public:checked("meetPublic"),public_participant_list:checked("meetPublicParticipants")
    };
    if(!payload.name||!payload.slug||!/^[a-z0-9-]+$/.test(payload.slug)){message("meetMessage","Nama dan slug wajib diisi. Slug hanya boleh huruf kecil, angka, dan tanda hubung.",true);return;}
    if(payload.start_date&&payload.end_date&&payload.end_date<payload.start_date){message("meetMessage","Tanggal selesai tidak boleh sebelum tanggal mulai.",true);return;}
    try{
      let result;
      if(formValue("meetId")) result=await db.from("swim_meets").update(payload).eq("id",formValue("meetId")).select("id").single();
      else {payload.created_by=state.user.id;result=await db.from("swim_meets").insert(payload).select("id").single();}
      if(result.error)throw result.error;
      message("meetMessage","Kejuaraan berhasil disimpan.");
      $("#meetForm").reset();$("#meetId").value="";
      await loadMeets();state.meetId=result.data.id;$("#activeMeet").value=state.meetId;await loadMeetData();
    }catch(e){message("meetMessage",fail(e,"Menyimpan kejuaraan"),true);}
  }
  function editMeet(id){
    const m=state.meets.find(x=>x.id===id);if(!m)return;
    state.meetId=m.id;$("#activeMeet").value=m.id;
    $("#meetId").value=m.id;$("#meetName").value=m.name;$("#meetSlug").value=m.slug;
    $("#meetOrganizer").value=m.organizer||"";$("#meetVenue").value=m.venue||"";
    $("#meetAddress").value=m.address||"";$("#meetCity").value=m.city||"";$("#meetProvince").value=m.province||"";
    $("#meetStart").value=m.start_date||"";$("#meetEnd").value=m.end_date||"";
    $("#meetPool").value=m.pool_length_m;$("#meetLanes").value=m.lane_count;
    $("#meetAgeDate").value=m.age_reference_date||"";$("#meetStatus").value=m.status;
    $("#meetPublic").checked=m.is_public;$("#meetPublicParticipants").checked=m.public_participant_list;
    showPanel("panel-meets");window.scrollTo({top:0,behavior:"smooth"});
  }
  const clearMeet=()=>{$("#meetForm").reset();$("#meetId").value="";$("#meetProvince").value="Sumatera Utara";$("#meetLanes").value="8";$("#meetPool").value="50";};
  async function saveOrganization(kind,event){
    event.preventDefault();
    const isClub=kind==="club";
    const idField=isClub?"clubId":"schoolId";
    const payload=isClub?{
      name:formValue("clubName"),address:formValue("clubAddress")||null,city:formValue("clubCity")||null,
      province:formValue("clubProvince")||null,coach_name:formValue("clubCoach")||null,
      contact_name:formValue("clubContact")||null,contact_phone:formValue("clubPhone")||null
    }:{
      name:formValue("schoolName"),address:formValue("schoolAddress")||null,city:formValue("schoolCity")||null,
      province:formValue("schoolProvince")||null,contact_name:formValue("schoolContact")||null,contact_phone:formValue("schoolPhone")||null
    };
    try{
      const table=isClub?"swim_clubs":"swim_schools", existing=$("#"+idField).value;
      const result=existing?await db.from(table).update(payload).eq("id",existing):await db.from(table).insert(payload);
      if(result.error)throw result.error;
      $("#"+(isClub?"clubForm":"schoolForm")).reset();$("#"+idField).value="";
      message(isClub?"clubMessage":"schoolMessage","Data berhasil disimpan.");
      await loadMeetData();
    }catch(e){message(isClub?"clubMessage":"schoolMessage",fail(e,"Menyimpan institusi"),true);}
  }
  async function saveAthlete(event){
    event.preventDefault();
    const payload={athlete_code:formValue("athleteCode")||null,full_name:formValue("athleteName"),
      sex:formValue("athleteSex"),birth_date:formValue("athleteDob"),
      club_id:formValue("athleteClub")||null,school_id:formValue("athleteSchool")||null,
      coach_name:formValue("athleteCoach")||null,admin_notes:formValue("athleteNotes")||null};
    if(payload.birth_date>new Date().toISOString().slice(0,10)){message("athleteMessage","Tanggal lahir tidak boleh di masa depan.",true);return;}
    try{
      const aid=formValue("athleteId");
      const result=aid?await db.from("swim_athletes").update(payload).eq("id",aid):await db.from("swim_athletes").insert(payload);
      if(result.error)throw result.error;
      $("#athleteForm").reset();$("#athleteId").value="";message("athleteMessage","Data atlet berhasil disimpan.");
      await loadMeetData();
    }catch(e){message("athleteMessage",fail(e,"Menyimpan atlet"),true);}
  }
  async function saveGroup(event){
    event.preventDefault();
    const min=Number(formValue("kuMin")),max=Number(formValue("kuMax"));
    if(min>max){message("kuMessage","Usia minimum tidak boleh melebihi usia maksimum.",true);return;}
    const payload={meet_id:meetId(),label:formValue("kuLabel"),min_age:min,max_age:max,sex:formValue("kuSex")||null,
      sort_order:Number(formValue("kuOrder")||0),is_active:checked("kuActive")};
    try{
      const gid=formValue("kuId");
      const r=gid?await db.from("swim_age_groups").update(payload).eq("id",gid):await db.from("swim_age_groups").insert(payload);
      if(r.error)throw r.error;
      $("#kuForm").reset();$("#kuId").value="";$("#kuActive").checked=true;
      message("kuMessage","Data KU berhasil disimpan.");await loadMeetData();
    }catch(e){message("kuMessage",fail(e,"Menyimpan KU"),true);}
  }
  async function saveEvent(event){
    event.preventDefault();
    const format=formValue("eventFormat"),qual=Number(formValue("eventQualifiers")||0);
    if(!formValue("eventKu")){message("eventMessage","Pilih KU terlebih dahulu.",true);return;}
    if(format==="prelims_finals"&&qual<1){message("eventMessage","Jumlah peserta lolos final wajib diisi untuk format penyisihan dan final.",true);return;}
    const payload={meet_id:meetId(),age_group_id:formValue("eventKu"),event_code:formValue("eventCode")||null,
      stroke:formValue("eventStroke"),distance_m:Number(formValue("eventDistance")),sex:formValue("eventSex"),
      is_relay:checked("eventRelay"),race_format:format,qualifier_count:format==="prelims_finals"?qual:null,
      is_active:checked("eventActive")};
    try{
      const eid=formValue("eventId");
      const r=eid?await db.from("swim_events").update(payload).eq("id",eid):await db.from("swim_events").insert(payload);
      if(r.error)throw r.error;
      $("#eventForm").reset();$("#eventId").value="";$("#eventActive").checked=true;
      message("eventMessage","Nomor perlombaan berhasil disimpan.");await loadMeetData();
    }catch(e){message("eventMessage",fail(e,"Menyimpan nomor lomba"),true);}
  }
  async function saveSession(event){
    event.preventDefault();
    const payload={meet_id:meetId(),session_name:formValue("sessionName"),session_date:formValue("sessionDate"),
      start_time:formValue("sessionStart")||null,warmup_start:formValue("sessionWarmup")||null,notes:formValue("sessionNotes")||null};
    try{
      const sid=formValue("sessionId");
      const r=sid?await db.from("swim_sessions").update(payload).eq("id",sid):await db.from("swim_sessions").insert(payload);
      if(r.error)throw r.error;
      $("#sessionForm").reset();$("#sessionId").value="";message("sessionMessage","Sesi berhasil disimpan.");await loadMeetData();
    }catch(e){message("sessionMessage",fail(e,"Menyimpan sesi"),true);}
  }
  async function linkEventToSession(event){
    event.preventDefault();
    const session_id=formValue("linkSession"),event_id=formValue("linkEvent");
    if(!session_id||!event_id){message("linkMessage","Pilih sesi dan nomor perlombaan.",true);return;}
    try{
      const exists=state.sessionEvents.some(x=>x.session_id===session_id&&x.event_id===event_id);
      if(exists)throw new Error("Nomor tersebut sudah terhubung ke sesi ini.");
      const r=await db.from("swim_session_events").insert({meet_id:meetId(),session_id,event_id});
      if(r.error)throw r.error;
      message("linkMessage","Nomor lomba berhasil dihubungkan ke sesi.");await loadMeetData();
    }catch(e){message("linkMessage",fail(e,"Menghubungkan nomor ke sesi"),true);}
  }
  async function saveEntry(event){
    event.preventDefault();
    const athlete_id=formValue("entryAthlete"),event_id=formValue("entryEvent"),seed=secondsToMs(formValue("entrySeed"));
    if(!athlete_id||!event_id){message("entryMessage","Pilih atlet dan nomor perlombaan.",true);return;}
    if(state.entries.some(x=>x.athlete_id===athlete_id&&x.event_id===event_id)){message("entryMessage","Atlet sudah terdaftar pada nomor lomba ini.",true);return;}
    const a=state.athletes.find(x=>x.id===athlete_id),e=state.events.find(x=>x.id===event_id),g=state.groups.find(x=>x.id===e?.age_group_id);
    if(a&&e&&g){
      const age=ageAt(a.birth_date,currentMeet()?.age_reference_date);
      if(age===null||age<g.min_age||age>g.max_age){message("entryMessage","Atlet tidak memenuhi rentang usia KU ini berdasarkan tanggal acuan kejuaraan.",true);return;}
      if(g.sex&&g.sex!==a.sex){message("entryMessage","Jenis kelamin atlet tidak sesuai dengan pengaturan KU.",true);return;}
      if(e.sex!=="mixed"&&e.sex!==a.sex){message("entryMessage","Jenis kelamin atlet tidak sesuai dengan nomor perlombaan.",true);return;}
    }
    try{
      const r=await db.from("swim_entries").insert({meet_id:meetId(),event_id,athlete_id,seed_time_ms:seed,entry_status:formValue("entryStatus")});
      if(r.error)throw r.error;
      $("#entryForm").reset();message("entryMessage","Entri pendaftaran berhasil ditambahkan.");await loadMeetData();
    }catch(e){message("entryMessage",fail(e,"Menyimpan pendaftaran"),true);}
  }
  function ageAt(birth,reference){
    if(!birth||!reference)return null;
    const b=new Date(birth+"T00:00:00Z"),r=new Date(reference+"T00:00:00Z");
    let age=r.getUTCFullYear()-b.getUTCFullYear();
    if(r.getUTCMonth()<b.getUTCMonth()||(r.getUTCMonth()===b.getUTCMonth()&&r.getUTCDate()<b.getUTCDate()))age--;
    return age>=0?age:null;
  }

  function downloadTemplate(){
    if(!window.XLSX){message("importMessage","Library Excel belum termuat. Periksa koneksi internet.",true);return;}
    const rows=[
      ["athlete_code","full_name","sex","birth_date","club","school","event_code","seed_time"],
      ["ATL-001","Nama Atlet Contoh","male","2012-05-12","Nama Klub yang sudah terdaftar","Nama Sekolah (opsional)","KU-I-50-FS-P",35.42]
    ];
    const ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=[{wch:16},{wch:28},{wch:12},{wch:14},{wch:28},{wch:28},{wch:20},{wch:14}];
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Pendaftaran");
    XLSX.writeFile(wb,"Template-Pendaftaran-Renang-REO.xlsx");
  }
  function normalSex(value){
    const v=text(value).toLowerCase().trim();
    if(["male","putra","l","laki-laki","pria"].includes(v))return "male";
    if(["female","putri","p","perempuan","wanita"].includes(v))return "female";
    return null;
  }
  function normalizeDate(value){
    if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,10);
    if(typeof value==="number"&&window.XLSX?.SSF?.parse_date_code){
      const d=XLSX.SSF.parse_date_code(value);if(d)return [d.y,String(d.m).padStart(2,"0"),String(d.d).padStart(2,"0")].join("-");
    }
    const v=text(value).trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;
    const m=v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if(m)return m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");
    return "";
  }
  function normalizeImportRow(row,index){
    const byCode=new Map(state.events.map(e=>[text(e.event_code).toLowerCase(),e]));
    const clubsByName=new Map(state.clubs.map(x=>[x.name.toLowerCase(),x]));
    const schoolsByName=new Map(state.schools.map(x=>[x.name.toLowerCase(),x]));
    const athleteCode=text(row.athlete_code).trim(),name=text(row.full_name).trim();
    const sex=normalSex(row.sex),dob=normalizeDate(row.birth_date),event=byCode.get(text(row.event_code).trim().toLowerCase());
    const clubName=text(row.club).trim(),schoolName=text(row.school).trim();
    const club=clubName?clubsByName.get(clubName.toLowerCase()):null;
    const school=schoolName?schoolsByName.get(schoolName.toLowerCase()):null;
    const reasons=[];
    if(!athleteCode)reasons.push("Kode atlet wajib diisi");
    if(!name)reasons.push("Nama atlet wajib diisi");
    if(!sex)reasons.push("Jenis kelamin harus male/female atau Putra/Putri");
    if(!dob)reasons.push("Tanggal lahir harus YYYY-MM-DD");
    if(!event)reasons.push("Kode nomor lomba tidak ditemukan");
    if(clubName&&!club)reasons.push("Nama klub belum terdaftar");
    if(schoolName&&!school)reasons.push("Nama sekolah belum terdaftar");
    if(dob&&dob>new Date().toISOString().slice(0,10))reasons.push("Tanggal lahir di masa depan");
    if(event&&sex&&dob){
      const g=state.groups.find(x=>x.id===event.age_group_id),age=ageAt(dob,currentMeet()?.age_reference_date);
      if(!currentMeet()?.age_reference_date)reasons.push("Tanggal acuan KU belum diatur");
      else if(age===null||!g||age<g.min_age||age>g.max_age)reasons.push("Usia tidak memenuhi rentang KU");
      if(g?.sex&&g.sex!==sex)reasons.push("Jenis kelamin tidak sesuai KU");
      if(event.sex!=="mixed"&&event.sex!==sex)reasons.push("Jenis kelamin tidak sesuai nomor lomba");
    }
    const seed=row.seed_time===""||row.seed_time===undefined?null:Number(row.seed_time);
    if(seed!==null&&(!Number.isFinite(seed)||seed<=0))reasons.push("Catatan waktu awal tidak valid");
    const existing=state.athletes.find(a=>a.athlete_code&&a.athlete_code.toLowerCase()===athleteCode.toLowerCase());
    if(existing&&(existing.full_name.toLowerCase()!==name.toLowerCase()||existing.sex!==sex||existing.birth_date!==dob))reasons.push("Kode atlet sudah ada, tetapi nama/JK/tanggal lahir berbeda");
    if(existing&&club&&existing.club_id&&existing.club_id!==club.id)reasons.push("Klub berbeda dari data atlet yang sudah tersimpan");
    if(existing&&school&&existing.school_id&&existing.school_id!==school.id)reasons.push("Sekolah berbeda dari data atlet yang sudah tersimpan");
    const eventDup=state.entries.some(e=>existing&&e.athlete_id===existing.id&&event&&e.event_id===event.id);
    if(eventDup)reasons.push("Atlet sudah terdaftar pada nomor ini");
    return {rowNo:index+2,athlete_code:athleteCode,full_name:name,sex,birth_date:dob,event_id:event?.id||null,event_code:text(row.event_code).trim(),
      club_id:club?.id||existing?.club_id||null,school_id:school?.id||existing?.school_id||null,
      coach_name:"",seed_time_ms:seed?Math.round(seed*1000):null,existing_athlete_id:existing?.id||null,
      valid:reasons.length===0,reasons};
  }
  async function readExcel(file){
    if(!window.XLSX)throw new Error("Library Excel belum termuat.");
    const buffer=await file.arrayBuffer(),wb=XLSX.read(buffer,{type:"array",cellDates:true});
    const sheet=wb.Sheets[wb.SheetNames[0]];
    if(!sheet)throw new Error("Sheet Excel kosong.");
    const raw=XLSX.utils.sheet_to_json(sheet,{defval:"",raw:true});
    if(!raw.length)throw new Error("Tidak ada baris data pada file.");
    const required=["athlete_code","full_name","sex","birth_date","event_code"];
    const keys=Object.keys(raw[0]).map(k=>k.trim().toLowerCase());
    const missing=required.filter(k=>!keys.includes(k));
    if(missing.length)throw new Error("Kolom wajib tidak ditemukan: "+missing.join(", "));
    const seen=new Set();
    state.importRows=raw.map((r,i)=>{
      const normalized={};Object.keys(r).forEach(k=>normalized[k.trim().toLowerCase()]=r[k]);
      const item=normalizeImportRow(normalized,i);
      const pair=item.athlete_code.toLowerCase()+"|"+item.event_id;
      if(seen.has(pair)){item.valid=false;item.reasons.push("Baris duplikat dalam file");}
      seen.add(pair);
      return item;
    });
    state.importFileName=file.name;
    renderImportPreview();
    $("#importActions").classList.remove("hidden");
  }
  function renderImportPreview(){
    const good=state.importRows.filter(x=>x.valid).length;
    const rows=state.importRows.map(x=>'<tr><td>'+x.rowNo+'</td><td>'+esc(x.athlete_code)+'</td><td>'+esc(x.full_name)+'</td><td>'+esc(x.event_code)+'</td><td><span class="'+(x.valid?"swim-valid":"swim-invalid")+'">'+(x.valid?"Valid":"Perlu koreksi")+'</span></td><td>'+esc(x.reasons.join("; ")||"Siap diimpor")+'</td></tr>');
    $("#importPreview").innerHTML='<div class="swim-import-summary">Valid: <b>'+good+'</b> · Bermasalah: <b>'+(state.importRows.length-good)+'</b> · Total: <b>'+state.importRows.length+'</b></div>'+makeTable(["Baris","Kode","Nama","Nomor Lomba","Validasi","Keterangan"],rows);
    $("#confirmImport").disabled=good===0;
    $("#confirmImport").textContent="Konfirmasi Import "+good+" Baris Valid";
  }
  async function confirmImport(){
    const valid=state.importRows.filter(x=>x.valid);
    if(!valid.length)return;
    if(!confirmAction("Import "+valid.length+" baris valid ke database kejuaraan ini? Data atlet yang sudah ada tidak akan ditimpa."))return;
    $("#confirmImport").disabled=true;message("importMessage","Sedang mengimpor data...");
    let batch;
    try{
      batch=await run(db.from("swim_import_batches").insert({
        meet_id:meetId(),file_name:state.importFileName,total_rows:state.importRows.length,
        imported_rows:0,rejected_rows:state.importRows.length-valid.length,status:"validated",uploaded_by:state.user.id
      }).select("id").single(),"Mencatat batch import");
      state.importBatchId=batch.id;
      let imported=0,rejected=0;
      const athleteCache=new Map();
      for(const item of valid){
        try{
          let athleteId=item.existing_athlete_id || athleteCache.get(item.athlete_code.toLowerCase());
          if(!athleteId){
            const athlete=await run(db.from("swim_athletes").insert({
              athlete_code:item.athlete_code,full_name:item.full_name,sex:item.sex,birth_date:item.birth_date,
              club_id:item.club_id,school_id:item.school_id,is_active:true
            }).select("id").single(),"Menyimpan atlet import");
            athleteId=athlete.id;
          }else if(item.existing_athlete_id){
            const existing=state.athletes.find(a=>a.id===athleteId);
            const fill={};
            if(existing&&!existing.club_id&&item.club_id)fill.club_id=item.club_id;
            if(existing&&!existing.school_id&&item.school_id)fill.school_id=item.school_id;
            if(Object.keys(fill).length){
              const updated=await db.from("swim_athletes").update(fill).eq("id",athleteId);
              if(updated.error)throw updated.error;
            }
          }
          athleteCache.set(item.athlete_code.toLowerCase(),athleteId);
          const entry=await db.from("swim_entries").insert({
            meet_id:meetId(),event_id:item.event_id,athlete_id:athleteId,
            seed_time_ms:item.seed_time_ms,entry_status:"accepted",registration_batch_id:batch.id
          });
          if(entry.error)throw entry.error;
          imported++;
        }catch(err){rejected++;console.warn("Baris import gagal",item.rowNo,err.message);}
      }
      const totalRejected=rejected+(state.importRows.length-valid.length);
      const finalStatus=totalRejected===0?"imported":(imported>0?"partial":"failed");
      const upd=await db.from("swim_import_batches").update({imported_rows:imported,rejected_rows:totalRejected,status:finalStatus}).eq("id",batch.id);
      if(upd.error)console.warn("Status batch tidak terbarui",upd.error.message);
      await logAction("import_entries","swim_import_batches",batch.id,{imported,rejected:totalRejected,file:state.importFileName});
      message("importMessage","Import selesai. Berhasil: "+imported+"; gagal/perlu koreksi: "+totalRejected+". Periksa ulang baris yang gagal sebelum mengimpor ulang.");
      state.importRows=[];$("#excelFile").value="";$("#importActions").classList.add("hidden");$("#importPreview").innerHTML="";
      await loadMeetData();
    }catch(e){message("importMessage",fail(e,"Import Excel"),true);$("#confirmImport").disabled=false;}
  }

  async function saveCommittee(event){
    event.preventDefault();
    const userId=formValue("committeeUser");
    if(!uuidPattern.test(userId)){message("committeeMessage","Format UUID pengguna tidak valid.",true);return;}
    const payload={meet_id:meetId(),user_id:userId,display_name:formValue("committeeName")||null,
      role_label:formValue("committeeRole")||"Petugas",
      can_manage_entries:checked("permEntries"),can_manage_heats:checked("permHeats"),
      can_record_times:checked("permRecord"),can_verify_results:checked("permVerify"),
      can_approve_results:checked("permApprove"),can_publish_results:checked("permPublish"),
      can_view_reports:checked("permReports"),is_active:true};
    if(!payload.can_manage_entries&&!payload.can_manage_heats&&!payload.can_record_times&&
       !payload.can_verify_results&&!payload.can_approve_results&&!payload.can_publish_results&&!payload.can_view_reports) {
      message("committeeMessage","Aktifkan minimal satu hak akses.",true);return;
    }
    try{
      const r=await db.from("swim_committee_members").upsert(payload,{onConflict:"meet_id,user_id"});
      if(r.error)throw r.error;
      message("committeeMessage","Penugasan panitia berhasil disimpan.");
      $("#committeeForm").reset();await loadMeetData();
    }catch(e){message("committeeMessage",fail(e,"Menetapkan panitia"),true);}
  }

  function editRecord(kind,id){
    const find=(arr)=>arr.find(x=>x.id===id);
    const data={meet:find(state.meets),club:find(state.clubs),school:find(state.schools),athlete:find(state.athletes),
      ku:find(state.groups),event:find(state.events),session:find(state.sessions)}[kind];
    if(!data)return;
    const set=(id,value)=>{const el=$("#"+id);if(el)el.value=value??"";};
    if(kind==="meet"){editMeet(id);return;}
    if(kind==="club"){set("clubId",id);set("clubName",data.name);set("clubAddress",data.address);set("clubCity",data.city);set("clubProvince",data.province);set("clubCoach",data.coach_name);set("clubContact",data.contact_name);set("clubPhone",data.contact_phone);showPanel("panel-organizations");}
    if(kind==="school"){set("schoolId",id);set("schoolName",data.name);set("schoolAddress",data.address);set("schoolCity",data.city);set("schoolProvince",data.province);set("schoolContact",data.contact_name);set("schoolPhone",data.contact_phone);showPanel("panel-organizations");}
    if(kind==="athlete"){set("athleteId",id);set("athleteCode",data.athlete_code);set("athleteName",data.full_name);set("athleteSex",data.sex);set("athleteDob",data.birth_date);set("athleteClub",data.club_id);set("athleteSchool",data.school_id);set("athleteCoach",data.coach_name);set("athleteNotes",data.admin_notes);showPanel("panel-athletes");}
    if(kind==="ku"){set("kuId",id);set("kuLabel",data.label);set("kuMin",data.min_age);set("kuMax",data.max_age);set("kuSex",data.sex);set("kuOrder",data.sort_order);$("#kuActive").checked=data.is_active;showPanel("panel-ku");}
    if(kind==="event"){set("eventId",id);set("eventKu",data.age_group_id);set("eventCode",data.event_code);set("eventStroke",data.stroke);set("eventDistance",data.distance_m);set("eventSex",data.sex);set("eventFormat",data.race_format);set("eventQualifiers",data.qualifier_count);$("#eventRelay").checked=data.is_relay;$("#eventActive").checked=data.is_active;showPanel("panel-events");}
    if(kind==="session"){set("sessionId",id);set("sessionName",data.session_name);set("sessionDate",data.session_date);set("sessionStart",data.start_time);set("sessionWarmup",data.warmup_start);set("sessionNotes",data.notes);showPanel("panel-sessions");}
    window.scrollTo({top:0,behavior:"smooth"});
  }
  async function toggleRecord(kind,id){
    const map={athlete:["swim_athletes",state.athletes],ku:["swim_age_groups",state.groups],event:["swim_events",state.events]};
    const item=map[kind]?.[1].find(x=>x.id===id);if(!item)return;
    const next=!item.is_active;
    if(!confirmAction((next?"Aktifkan ":"Nonaktifkan ")+(item.full_name||item.label||item.event_code||"data ini")+"?"))return;
    const {error}=await db.from(map[kind][0]).update({is_active:next}).eq("id",id);
    if(error){alert(fail(error,"Mengubah status"));return;}
    await logAction(next?"activate":"deactivate",map[kind][0],id,{is_active:next});
    await loadMeetData();
  }

  function showPanel(id){
    $$(".swim-panel").forEach(p=>p.classList.toggle("hidden",p.id!==id));
    $$(".swim-tabs button").forEach(b=>b.classList.toggle("active",b.dataset.panel===id));
  }
  $$(".swim-tabs button").forEach(b=>b.addEventListener("click",()=>showPanel(b.dataset.panel)));
  document.addEventListener("click",event=>{
    const edit=event.target.closest("[data-edit]");
    if(edit)editRecord(edit.dataset.edit,edit.dataset.id);
    const toggle=event.target.closest("[data-toggle]");
    if(toggle)toggleRecord(toggle.dataset.toggle,toggle.dataset.id);
  });
  $("#loginForm").addEventListener("submit",async e=>{
    e.preventDefault();if(!db){$("#loginMessage").textContent="Supabase belum siap.";return;}
    $("#loginMessage").textContent="Memeriksa akun...";
    const {error}=await db.auth.signInWithPassword({email:formValue("loginEmail"),password:$("#loginPassword").value});
    if(error){$("#loginMessage").textContent=error.message;return;}
    try{await authenticate();}catch(err){$("#loginMessage").textContent=fail(err,"Login");}
  });
  $("#logoutBtn").addEventListener("click",async()=>{await db.auth.signOut();location.reload();});
  $("#activeMeet").addEventListener("change",async e=>{state.meetId=e.target.value||null;try{await loadMeetData();}catch(err){alert(fail(err,"Memuat kejuaraan"));}});
  $("#meetForm").addEventListener("submit",saveMeet);$("#meetReset").addEventListener("click",clearMeet);
  $("#meetName").addEventListener("input",()=>{if(!formValue("meetId"))$("#meetSlug").value=formValue("meetName").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");});
  $("#clubForm").addEventListener("submit",e=>saveOrganization("club",e));
  $("#schoolForm").addEventListener("submit",e=>saveOrganization("school",e));
  $("#athleteForm").addEventListener("submit",saveAthlete);$("#athleteReset").addEventListener("click",()=>{$("#athleteForm").reset();$("#athleteId").value="";});
  $("#athleteSearch").addEventListener("input",renderAthletes);
  $("#kuForm").addEventListener("submit",saveGroup);$("#kuReset").addEventListener("click",()=>{$("#kuForm").reset();$("#kuId").value="";$("#kuActive").checked=true;});
  $("#eventForm").addEventListener("submit",saveEvent);$("#eventReset").addEventListener("click",()=>{$("#eventForm").reset();$("#eventId").value="";$("#eventActive").checked=true;});
  $("#sessionForm").addEventListener("submit",saveSession);
  $("#sessionEventForm").addEventListener("submit",linkEventToSession);
  $("#entryForm").addEventListener("submit",saveEntry);$("#entrySearch").addEventListener("input",renderEntries);
  $("#downloadTemplate").addEventListener("click",downloadTemplate);
  $("#excelFile").addEventListener("change",async e=>{
    const file=e.target.files?.[0];if(!file)return;
    $("#importPreview").innerHTML='<div class="swim-empty">Membaca file dan memeriksa baris...</div>';
    try{await readExcel(file);}catch(err){$("#importPreview").innerHTML='<div class="swim-empty swim-error">'+esc(fail(err,"Membaca Excel"))+'</div>';$("#importActions").classList.add("hidden");}
  });
  $("#confirmImport").addEventListener("click",confirmImport);
  $("#committeeForm").addEventListener("submit",saveCommittee);
  $("#footerYear").textContent=new Date().getFullYear();

  authenticate().catch(err=>{$("#loginMessage").textContent=fail(err,"Memeriksa sesi");});
});