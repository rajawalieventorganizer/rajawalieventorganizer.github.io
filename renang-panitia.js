document.addEventListener("DOMContentLoaded", () => {
  "use strict";
  const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
  const db=window.db;
  const state={user:null,assignments:[],meets:[],meetId:null,assignment:null,meet:null,events:[],entries:[],athletes:[],sessions:[],heats:[],lanes:[],results:[],timingRows:[]};
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const msg=(id,value,error=false)=>{const el=$("#"+id);if(el){el.textContent=value||"";el.className="swim-message"+(error?" is-error":" is-success");}};
  const fail=(e)=>e?.message||"Operasi gagal. Periksa koneksi atau izin akun.";
  const run=async p=>{const r=await p;if(r.error)throw r.error;return r.data;};
  const dateLabel=v=>v?new Date(v+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"}):"—";
  const secondsToMs=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?Math.round(n*1000):null;};
  const fmtTime=ms=>{if(ms===null||ms===undefined)return"—";const n=Number(ms),s=Math.floor(n/1000);return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")+"."+String(Math.round((n%1000)/10)).padStart(2,"0");};
  const eventLabel=e=>{if(!e)return"Nomor lomba";const ku=state.events.find(x=>x.id===e.id);return [e.event_code||"Nomor",e.distance_m+" m",({freestyle:"Bebas",breaststroke:"Dada",backstroke:"Punggung",butterfly:"Kupu-kupu",medley:"Ganti"}[e.stroke]||e.stroke),e.sex==="male"?"Putra":e.sex==="female"?"Putri":"Campuran"].join(" · ");};
  const athleteForEntry=entry=>state.athletes.find(a=>a.id===entry?.athlete_id);
  const eventForHeat=heat=>state.events.find(e=>e.id===heat?.event_id);
  const heatLabel=h=>{const e=eventForHeat(h);return (e?.event_code||"Nomor")+" · "+({prelim:"Penyisihan",final:"Final",timed_final:"Timed Final",swim_off:"Swim-off"}[h.round_type]||h.round_type)+" · Heat "+h.heat_number;};
  const permissions=()=>state.assignment||{};
  const allowed=key=>Boolean(permissions()[key]);
  const setOptions=(el,items,label,empty)=>{if(!el)return;const before=el.value;el.innerHTML='<option value="">'+esc(empty||"Pilih")+'</option>'+items.map(x=>'<option value="'+esc(x.id)+'">'+esc(label(x))+'</option>').join("");if(items.some(x=>x.id===before))el.value=before;};
  const makeTable=(headers,rows)=>rows.length?'<table class="swim-table"><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join("")+'</tr></thead><tbody>'+rows.join("")+'</tbody></table>':'<div class="swim-empty">Belum ada data.</div>';

  async function authenticate(){
    if(!db){$("#loginMessage").textContent="Konfigurasi Supabase belum siap.";return;}
    const {data,error}=await db.auth.getUser();if(error)throw error;
    if(!data.user){$("#loginCard").classList.remove("hidden");return;}
    state.user=data.user;
    state.assignments=await run(db.from("swim_committee_members").select("*").eq("user_id",state.user.id).eq("is_active",true),"Memeriksa penugasan");
    if(!state.assignments.length){
      $("#loginMessage").textContent="Akun ini belum mendapatkan penugasan panitia. Hubungi Master Admin.";
      await db.auth.signOut();$("#loginCard").classList.remove("hidden");return;
    }
    const ids=state.assignments.map(x=>x.meet_id);
    state.meets=await run(db.from("swim_meets").select("*").in("id",ids).order("start_date"),"Memuat kejuaraan");
    state.assignments=state.assignments.filter(a=>state.meets.some(m=>m.id===a.meet_id));
    if(!state.assignments.length)throw new Error("Kejuaraan untuk akun ini tidak tersedia.");
    $("#loginCard").classList.add("hidden");$("#committeeApp").classList.remove("hidden");$("#logoutBtn").classList.remove("hidden");
    $("#userLabel").textContent=state.user.email||"Petugas kejuaraan";
    $("#meetPicker").innerHTML=state.meets.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join("");
    state.meetId=state.meets[0].id;$("#meetPicker").value=state.meetId;
    await selectMeet();
  }
  async function selectMeet(){
    state.meet=state.meets.find(x=>x.id===state.meetId);
    state.assignment=state.assignments.find(x=>x.meet_id===state.meetId)||{};
    const showTab=(id,yes)=>{const el=$(id);if(el)el.classList.toggle("hidden",!yes);};
    showTab("#tabRegistration",allowed("can_manage_entries"));
    showTab("#tabHeats",allowed("can_manage_heats"));
    showTab("#tabTimes",allowed("can_record_times"));
    showTab("#tabVerify",allowed("can_verify_results")||allowed("can_approve_results"));
    showTab("#tabPublication",allowed("can_publish_results"));
    if(!allowed("can_manage_entries"))$("#p-registration").classList.add("hidden");
    if(!allowed("can_manage_heats"))$("#p-heats").classList.add("hidden");
    if(!allowed("can_record_times"))$("#p-times").classList.add("hidden");
    if(!allowed("can_verify_results")&&!allowed("can_approve_results"))$("#p-verify").classList.add("hidden");
    if(!allowed("can_publish_results"))$("#p-publication").classList.add("hidden");
    try{await loadData();renderAssignment();}catch(e){alert(fail(e));}
  }
  async function loadData(){
    const mid=state.meetId;
    const qs=await Promise.all([
      db.from("swim_events").select("*").eq("meet_id",mid).order("sort_order"),
      db.from("swim_entries").select("*").eq("meet_id",mid).order("created_at"),
      db.from("swim_athletes").select("*").order("full_name"),
      db.from("swim_sessions").select("*").eq("meet_id",mid).order("session_date"),
      db.from("swim_heats").select("*").eq("meet_id",mid).order("event_id").order("heat_number"),
      db.from("swim_lanes").select("*"),
      db.from("swim_results").select("*").eq("meet_id",mid).order("updated_at",{ascending:false})
    ]);
    const labels=["nomor lomba","pendaftaran","atlet","sesi","heat","lintasan","hasil"];
    qs.forEach((r,i)=>{if(r.error)throw new Error("Gagal memuat "+labels[i]+": "+r.error.message);});
    [state.events,state.entries,state.athletes,state.sessions,state.heats,state.lanes,state.results]=qs.map(r=>r.data||[]);
    renderAll();
  }
  function renderAll(){
    $("#statEvents").textContent=state.events.length;
    $("#statEntries").textContent=state.entries.filter(x=>x.entry_status==="accepted").length;
    $("#statHeats").textContent=state.heats.length;
    $("#statPending").textContent=state.results.filter(x=>!x.verified_at||!x.approved_at).length;
    const activeEvents=state.events.filter(x=>x.is_active);
    setOptions($("#autoEvent"),activeEvents,x=>eventLabel(x),"Pilih nomor lomba");
    setOptions($("#committeeEntryAthlete"),state.athletes,x=>x.full_name+" · "+(x.athlete_code||"tanpa kode"),"Pilih atlet");
    setOptions($("#committeeEntryEvent"),activeEvents,x=>eventLabel(x),"Pilih nomor lomba");
    setOptions($("#manualEvent"),activeEvents,x=>eventLabel(x),"Pilih nomor lomba");
    setOptions($("#finalEvent"),activeEvents.filter(x=>x.race_format==="prelims_finals"),x=>eventLabel(x),"Pilih nomor untuk final");
    setOptions($("#finalSession"),state.sessions,x=>x.session_name+" · "+dateLabel(x.session_date),"Tidak ditentukan");
    setOptions($("#autoSession"),state.sessions,x=>x.session_name+" · "+dateLabel(x.session_date),"Tidak ditentukan");
    setOptions($("#manualSession"),state.sessions,x=>x.session_name+" · "+dateLabel(x.session_date),"Tidak ditentukan");
    setOptions($("#manualLaneHeat"),state.heats,x=>heatLabel(x),"Pilih heat");
    setOptions($("#timeHeat"),state.heats,x=>heatLabel(x),"Pilih heat");
    renderCommitteeEntries();renderHeats();renderResults();renderTimeEntry();
  }
  function renderAssignment(){
    const m=state.meet,a=state.assignment;
    const roles=[];
    if(a.can_manage_entries)roles.push("Pendaftaran");
    if(a.can_manage_heats)roles.push("Heat & lintasan");
    if(a.can_record_times)roles.push("Pencatatan waktu");
    if(a.can_verify_results)roles.push("Verifikasi");
    if(a.can_approve_results)roles.push("Persetujuan");
    if(a.can_publish_results)roles.push("Publikasi");
    if(a.can_view_reports)roles.push("Laporan");
    $("#assignmentInfo").innerHTML=[
      ["Kejuaraan",m?.name],["Lokasi",m?.venue||"Belum diatur"],["Tanggal",dateLabel(m?.start_date)],
      ["Kolam",m?.pool_length_m+" meter"],["Lintasan",m?.lane_count],["Hak akses",roles.join(", ")||"Tidak ada"]
    ].map(x=>'<article class="swim-overview-card"><small>'+esc(x[0])+'</small><b>'+esc(x[1])+'</b></article>').join("");
  }
  function renderCommitteeEntries(){
    const rows=state.entries.map(entry=>{
      const athlete=athleteForEntry(entry),race=state.events.find(x=>x.id===entry.event_id);
      return '<tr><td>'+esc(athlete?.full_name||"—")+'</td><td>'+esc(race?eventLabel(race):"—")+'</td><td>'+esc(fmtTime(entry.seed_time_ms))+'</td><td>'+esc(entry.entry_status)+'</td></tr>';
    });
    $("#committeeEntryTable").innerHTML=makeTable(["Atlet","Nomor Lomba","Waktu Awal","Status"],rows);
  }
  async function addCommitteeEntry(event){
    event.preventDefault();
    if(!allowed("can_manage_entries"))return;
    const athleteId=$("#committeeEntryAthlete").value,eventId=$("#committeeEntryEvent").value;
    const athlete=state.athletes.find(x=>x.id===athleteId),race=state.events.find(x=>x.id===eventId);
    if(!athlete||!race){msg("committeeEntryMessage","Pilih atlet dan nomor lomba.",true);return;}
    if(state.entries.some(x=>x.athlete_id===athleteId&&x.event_id===eventId)){
      msg("committeeEntryMessage","Atlet sudah terdaftar pada nomor ini.",true);return;
    }
    const seconds=$("#committeeEntrySeed").value;
    const seedTime=seconds?secondsToMs(seconds):null;
    if(seconds&&!seedTime){msg("committeeEntryMessage","Waktu awal harus lebih besar dari nol.",true);return;}
    try{
      const {error}=await db.from("swim_entries").insert({
        meet_id:state.meetId,event_id:eventId,athlete_id:athleteId,
        seed_time_ms:seedTime,entry_status:$("#committeeEntryStatus").value
      });
      if(error)throw error;
      msg("committeeEntryMessage","Atlet berhasil didaftarkan. Validasi KU dan jenis kelamin dilakukan oleh database.");
      $("#committeeEntryForm").reset();await loadData();
    }catch(e){msg("committeeEntryMessage",fail(e),true);}
  }

  function renderHeats(){
    const rows=state.heats.map(h=>{
      const lanes=state.lanes.filter(l=>l.heat_id===h.id).sort((a,b)=>a.lane_number-b.lane_number);
      const details=lanes.map(l=>{const a=athleteForEntry(state.entries.find(e=>e.id===l.entry_id));return "L"+l.lane_number+": "+(a?.full_name||"—");}).join("<br>")||"Belum ada atlet";
      return '<tr><td>'+esc(heatLabel(h))+'</td><td>'+esc(h.status)+'</td><td>'+lanes.length+'</td><td><small>'+esc(details).replace(/&lt;br&gt;/g,"<br>")+'</small></td></tr>';
    });
    $("#heatTable").innerHTML=makeTable(["Nomor / Babak","Status","Lintasan Terisi","Penempatan"],rows);
    const available=state.entries.filter(e=>e.entry_status==="accepted");
    setOptions($("#manualLaneEntry"),available,e=>(athleteForEntry(e)?.full_name||"Atlet")+" · "+eventLabel(state.events.find(x=>x.id===e.event_id)),"Pilih entri");
  }
  function laneOrder(count){
    const out=[];
    if(count%2===0){let left=count/2,right=left+1;out.push(left,right);for(let d=1;out.length<count;d++){if(left-d>=1)out.push(left-d);if(right+d<=count)out.push(right+d);}}
    else{const center=Math.ceil(count/2);out.push(center);for(let d=1;out.length<count;d++){if(center-d>=1)out.push(center-d);if(center+d<=count)out.push(center+d);}}
    return out;
  }
  async function ensureScheduleLink(eventId,sessionId){
    if(!sessionId)return;
    const {error}=await db.from("swim_session_events").insert({meet_id:state.meetId,session_id:sessionId,event_id:eventId});
    if(error&&error.code!=="23505")throw error;
  }
  async function makeAutoHeats(event){
    event.preventDefault();msg("autoHeatMessage","");
    if(!allowed("can_manage_heats"))return;
    const eid=$("#autoEvent").value;if(!eid){msg("autoHeatMessage","Pilih nomor lomba.",true);return;}
    const race=state.events.find(x=>x.id===eid);if(!race)return;
    if(state.heats.some(h=>h.event_id===eid)){msg("autoHeatMessage","Nomor ini sudah memiliki heat. Hapus atau koreksi susunan secara manual melalui pengelolaan data sebelum membuat ulang.",true);return;}
    const entries=state.entries.filter(x=>x.event_id===eid&&x.entry_status==="accepted");
    if(!entries.length){msg("autoHeatMessage","Belum ada peserta dengan status diterima.",true);return;}
    const lanes=Number(state.meet.lane_count);
    const sorted=[...entries].sort((a,b)=>{
      const av=a.seed_time_ms??Number.MAX_SAFE_INTEGER,bv=b.seed_time_ms??Number.MAX_SAFE_INTEGER;
      return bv-av;
    });
    const groups=[];for(let i=0;i<sorted.length;i+=lanes)groups.push(sorted.slice(i,i+lanes));
    const created=[];
    try{
      const sessionId=$("#autoSession").value||null;
      const round=race.race_format==="prelims_finals"?"prelim":"timed_final";
      for(let i=0;i<groups.length;i++){
        const h=await run(db.from("swim_heats").insert({meet_id:state.meetId,event_id:eid,session_id:sessionId,round_type:round,heat_number:i+1,status:"scheduled"}).select("id").single(),"Membuat heat");
        created.push(h.id);
        const fastestFirst=[...groups[i]].sort((a,b)=>(a.seed_time_ms??Number.MAX_SAFE_INTEGER)-(b.seed_time_ms??Number.MAX_SAFE_INTEGER));
        const order=laneOrder(lanes);
        const laneRows=fastestFirst.map((entry,index)=>({heat_id:h.id,lane_number:order[index],entry_id:entry.id}));
        const inserted=await db.from("swim_lanes").insert(laneRows);
        if(inserted.error)throw inserted.error;
      }
      await ensureScheduleLink(eid,sessionId);
      msg("autoHeatMessage","Berhasil membuat "+created.length+" heat untuk "+entries.length+" peserta. Heat tercepat berada pada nomor terakhir.");
      await loadData();
    }catch(e){
      if(created.length)await db.from("swim_heats").delete().in("id",created);
      msg("autoHeatMessage",fail(e),true);
    }
  }
  async function createFinalHeat(event){
    event.preventDefault();msg("finalHeatMessage","");
    if(!allowed("can_manage_heats"))return;
    const race=state.events.find(x=>x.id===$("#finalEvent").value);
    if(!race){msg("finalHeatMessage","Pilih nomor perlombaan.",true);return;}
    if(race.race_format!=="prelims_finals"||!race.qualifier_count){msg("finalHeatMessage","Nomor ini tidak menggunakan format penyisihan dan final.",true);return;}
    if(race.qualifier_count>state.meet.lane_count){msg("finalHeatMessage","Jumlah peserta final melebihi jumlah lintasan. Atur peraturan final secara manual.",true);return;}
    if(state.heats.some(h=>h.event_id===race.id&&h.round_type==="final")){msg("finalHeatMessage","Heat final sudah tersedia untuk nomor ini.",true);return;}
    const prelimHeats=state.heats.filter(h=>h.event_id===race.id&&h.round_type==="prelim");
    if(!prelimHeats.length){msg("finalHeatMessage","Heat penyisihan belum tersedia.",true);return;}
    const prelimLanes=state.lanes.filter(l=>prelimHeats.some(h=>h.id===l.heat_id));
    const prelimResults=state.results.filter(r=>prelimHeats.some(h=>h.id===r.heat_id));
    if(!prelimLanes.length||prelimResults.length!==prelimLanes.length){
      msg("finalHeatMessage","Seluruh lintasan penyisihan harus memiliki catatan hasil sebelum final dibuat.",true);return;
    }
    if(prelimResults.some(r=>!r.verified_at||!r.approved_at)){
      msg("finalHeatMessage","Semua hasil penyisihan harus diverifikasi dan disetujui terlebih dahulu.",true);return;
    }
    const candidates=prelimResults.filter(r=>r.result_status==="valid"&&r.time_ms!==null)
      .map(r=>({result:r,lane:state.lanes.find(l=>l.id===r.lane_id)}))
      .filter(x=>x.lane)
      .sort((a,b)=>a.result.time_ms-b.result.time_ms);
    const q=Number(race.qualifier_count);
    if(candidates.length<q){msg("finalHeatMessage","Jumlah peserta dengan hasil valid kurang dari jumlah kuota final.",true);return;}
    if(candidates[q-1].result.time_ms===candidates[q].result.time_ms){
      msg("finalHeatMessage","Terjadi seri pada batas kelolosan final. Tentukan hasil melalui aturan tie-break atau swim-off sebelum membuat final.",true);return;
    }
    if(!confirm("Buat satu heat final berisi "+q+" atlet terbaik berdasarkan hasil penyisihan yang telah disetujui?"))return;
    let createdId=null;
    try{
      const h=await run(db.from("swim_heats").insert({
        meet_id:state.meetId,event_id:race.id,session_id:$("#finalSession").value||null,
        round_type:"final",heat_number:1,status:"scheduled"
      }).select("id").single(),"Membuat heat final");
      createdId=h.id;
      const qualified=candidates.slice(0,q);
      const order=laneOrder(Number(state.meet.lane_count));
      const lanes=qualified.map((x,index)=>({heat_id:h.id,lane_number:order[index],entry_id:x.lane.entry_id}));
      const inserted=await db.from("swim_lanes").insert(lanes);
      if(inserted.error)throw inserted.error;
      await ensureScheduleLink(race.id,$("#finalSession").value||null);
      msg("finalHeatMessage","Heat final berhasil dibuat dari "+q+" peserta terbaik.");
      await loadData();
    }catch(e){
      if(createdId)await db.from("swim_heats").delete().eq("id",createdId);
      msg("finalHeatMessage",fail(e),true);
    }
  }

  async function makeManualHeat(event){
    event.preventDefault();
    if(!allowed("can_manage_heats"))return;
    const eid=$("#manualEvent").value,num=Number($("#manualHeatNo").value),round=$("#manualRound").value;
    if(!eid||!Number.isInteger(num)||num<1){msg("manualHeatMessage","Nomor lomba dan nomor heat wajib valid.",true);return;}
    try{
      const sessionId=$("#manualSession").value||null;
      const h=await run(db.from("swim_heats").insert({meet_id:state.meetId,event_id:eid,session_id:sessionId,
        round_type:round,heat_number:num,status:"scheduled"}).select("id").single(),"Membuat heat manual");
      await ensureScheduleLink(eid,sessionId);
      msg("manualHeatMessage","Heat manual berhasil dibuat. Silakan tempatkan atlet pada lintasan.");
      $("#manualHeatNo").value=String(num+1);await loadData();$("#manualLaneHeat").value=h.id;
    }catch(e){msg("manualHeatMessage",fail(e),true);}
  }
  async function assignManualLane(event){
    event.preventDefault();
    if(!allowed("can_manage_heats"))return;
    const heat=state.heats.find(x=>x.id===$("#manualLaneHeat").value);
    const entry=state.entries.find(x=>x.id===$("#manualLaneEntry").value);
    const lane=Number($("#manualLaneNo").value);
    if(!heat||!entry||!Number.isInteger(lane)||lane<1){msg("manualLaneMessage","Pilih heat, entri atlet, dan lintasan yang valid.",true);return;}
    if(entry.event_id!==heat.event_id){msg("manualLaneMessage","Atlet terdaftar pada nomor lomba yang berbeda.",true);return;}
    if(lane>state.meet.lane_count){msg("manualLaneMessage","Lintasan melebihi jumlah lintasan kolam.",true);return;}
    try{
      const r=await db.from("swim_lanes").insert({heat_id:heat.id,entry_id:entry.id,lane_number:lane});
      if(r.error)throw r.error;
      msg("manualLaneMessage","Atlet berhasil ditempatkan.");await loadData();
    }catch(e){msg("manualLaneMessage",fail(e),true);}
  }
  function parseCsv(text){
    const rows=[];let row=[],field="",quoted=false;
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(quoted){
        if(ch==='"'&&text[i+1]==='"'){field+='"';i++;}
        else if(ch==='"')quoted=false;
        else field+=ch;
      }else if(ch==='"')quoted=true;
      else if(ch===","){row.push(field);field="";}
      else if(ch==="\n"){row.push(field);rows.push(row);row=[];field="";}
      else if(ch!=="\r")field+=ch;
    }
    if(quoted)throw new Error("CSV memiliki tanda kutip yang tidak berpasangan.");
    if(field.length||row.length){row.push(field);rows.push(row);}
    return rows;
  }
  function parseTimingSeconds(value){
    const v=String(value??"").trim();
    if(!v)return null;
    if(/^\d{1,2}:\d{1,2}(?:\.\d+)?$/.test(v)){
      const p=v.split(":");return Number(p[0])*60+Number(p[1]);
    }
    const n=Number(v);return Number.isFinite(n)&&n>0?n:null;
  }
  function normalizeRound(value){
    const v=String(value||"").trim().toLowerCase().replace(/[ -]+/g,"_");
    if(["prelim","penyisihan"].includes(v))return "prelim";
    if(["final","timed_final","swim_off"].includes(v))return v;
    if(v==="timedfinal")return "timed_final";
    if(v==="swimoff")return "swim_off";
    return null;
  }
  async function readTimingCsv(file){
    const raw=parseCsv((await file.text()).replace(/^\uFEFF/,""));
    if(raw.length<2)throw new Error("File CSV belum memiliki baris data.");
    const headers=raw[0].map(x=>String(x).trim().toLowerCase());
    const required=["event_code","round_type","heat_number","lane_number","time_seconds","status"];
    const missing=required.filter(x=>!headers.includes(x));
    if(missing.length)throw new Error("Kolom wajib belum lengkap: "+missing.join(", "));
    const seen=new Set(),parsed=[];
    raw.slice(1).forEach((cells,index)=>{
      if(cells.every(x=>!String(x??"").trim()))return;
      const record={};headers.forEach((h,i)=>record[h]=cells[i]??"");
      const code=String(record.event_code).trim();
      const round=normalizeRound(record.round_type);
      const heatNo=Number(record.heat_number),laneNo=Number(record.lane_number);
      const status=String(record.status||"valid").trim().toUpperCase();
      const seconds=parseTimingSeconds(record.time_seconds);
      const reasons=[];
      if(!code)reasons.push("Kode nomor lomba kosong");
      if(!round)reasons.push("Babak tidak dikenal");
      if(!Number.isInteger(heatNo)||heatNo<1)reasons.push("Nomor heat tidak valid");
      if(!Number.isInteger(laneNo)||laneNo<1)reasons.push("Nomor lintasan tidak valid");
      if(!["VALID","DNS","DNF","DSQ","SCR","EXH"].includes(status))reasons.push("Status hasil tidak dikenal");
      if(status==="VALID"&&!seconds)reasons.push("Waktu valid wajib diisi dalam detik atau MM:SS.CC");
      const race=state.events.find(x=>String(x.event_code||"").toLowerCase()===code.toLowerCase());
      if(!race)reasons.push("Nomor lomba tidak ditemukan");
      const heat=state.heats.find(x=>race&&x.event_id===race.id&&x.round_type===round&&x.heat_number===heatNo);
      if(!heat)reasons.push("Heat tidak ditemukan");
      const lane=state.lanes.find(x=>heat&&x.heat_id===heat.id&&x.lane_number===laneNo);
      if(!lane)reasons.push("Atlet belum ditempatkan pada lintasan ini");
      const existing=state.results.find(x=>lane&&x.lane_id===lane.id);
      if(existing&&(existing.verified_at||existing.approved_at))reasons.push("Hasil sudah diverifikasi/disetujui; batalkan tahap tersebut sebelum koreksi");
      const key=heat&&lane?heat.id+"|"+lane.id:"";
      if(key&&seen.has(key))reasons.push("Baris duplikat untuk heat dan lintasan yang sama");
      if(key)seen.add(key);
      parsed.push({rowNo:index+2,heat_id:heat?.id||null,lane_id:lane?.id||null,event_id:race?.id||null,
        time_ms:status==="VALID"&&seconds?Math.round(seconds*1000):null,result_status:status,
        valid:reasons.length===0,reasons,existing_id:existing?.id||null,
        event_code:code,round_type:round,heat_number:heatNo,lane_number:laneNo});
    });
    state.timingRows=parsed;
    renderTimingPreview();
    $("#timingImportActions").classList.remove("hidden");
  }
  function renderTimingPreview(){
    const valid=state.timingRows.filter(x=>x.valid).length;
    const rows=state.timingRows.map(x=>'<tr><td>'+x.rowNo+'</td><td>'+esc(x.event_code)+'</td><td>'+esc(x.round_type)+'</td><td>'+x.heat_number+'</td><td>'+x.lane_number+'</td><td>'+esc(x.time_ms===null?"—":fmtTime(x.time_ms))+'</td><td><span class="'+(x.valid?"swim-valid":"swim-invalid")+'">'+(x.valid?"Valid":"Bermasalah")+'</span></td><td>'+esc(x.reasons.join("; ")||"Siap disimpan")+'</td></tr>');
    $("#timingImportPreview").innerHTML='<div class="swim-import-summary">Valid: <b>'+valid+'</b> · Bermasalah: <b>'+(state.timingRows.length-valid)+'</b> · Total: <b>'+state.timingRows.length+'</b></div>'+makeTable(["Baris","Nomor","Babak","Heat","Lintasan","Waktu","Validasi","Keterangan"],rows);
    $("#confirmTimingImport").disabled=valid===0;
  }
  async function confirmTimingImport(){
    if(!allowed("can_record_times"))return;
    const valid=state.timingRows.filter(x=>x.valid);
    if(!valid.length)return;
    if(!confirm("Simpan "+valid.length+" hasil valid dari CSV ke database?"))return;
    $("#confirmTimingImport").disabled=true;msg("timingImportMessage","Menyimpan data timing...");
    let saved=0,failed=0;
    for(const item of valid){
      const payload={meet_id:state.meetId,event_id:item.event_id,heat_id:item.heat_id,lane_id:item.lane_id,
        time_ms:item.time_ms,result_status:item.result_status,dsq_reason:null,notes:"Import timing CSV"};
      const result=item.existing_id
        ?await db.from("swim_results").update({time_ms:item.time_ms,result_status:item.result_status,notes:"Import timing CSV"}).eq("id",item.existing_id)
        :await db.from("swim_results").insert(payload);
      if(result.error){failed++;console.error("Import timing gagal baris",item.rowNo,result.error.message);}
      else saved++;
    }
    msg("timingImportMessage","Import selesai. Berhasil: "+saved+"; gagal: "+failed+". Periksa baris gagal sebelum mencoba ulang.",failed>0);
    state.timingRows=[];$("#timingCsvFile").value="";$("#timingImportActions").classList.add("hidden");$("#timingImportPreview").innerHTML="";
    await loadData();
  }

  function renderTimeEntry(){
    const heat=state.heats.find(x=>x.id===$("#timeHeat").value);
    const el=$("#timeEntryArea");
    if(!heat){el.innerHTML='<div class="swim-empty">Pilih heat untuk menampilkan atlet dan lintasan.</div>';$("#saveTimesBtn").disabled=true;return;}
    const lanes=state.lanes.filter(x=>x.heat_id===heat.id).sort((a,b)=>a.lane_number-b.lane_number);
    const rows=lanes.map(l=>{
      const entry=state.entries.find(x=>x.id===l.entry_id),athlete=athleteForEntry(entry),result=state.results.find(x=>x.lane_id===l.id);
      return '<tr><td>'+l.lane_number+'</td><td>'+esc(athlete?.full_name||"Atlet tidak ditemukan")+'</td><td><input aria-label="Waktu dalam detik lintasan '+l.lane_number+'" type="number" min="0" step="0.01" data-time="'+l.id+'" value="'+(result?.time_ms?String(result.time_ms/1000):"")+'" '+((result?.verified_at||result?.approved_at)?'disabled':'')+'></td><td><select aria-label="Status hasil lintasan '+l.lane_number+'" data-status="'+l.id+'" '+((result?.verified_at||result?.approved_at)?'disabled':'')+'>'+["valid","DNS","DNF","DSQ","SCR","EXH"].map(s=>'<option value="'+s+'" '+((result?.result_status||"valid")===s?"selected":"")+'>'+s+'</option>').join("")+'</select></td><td>'+esc(result?.approved_at?"Disetujui":result?.verified_at?"Terverifikasi":"Belum diverifikasi")+'</td></tr>';
    });
    el.innerHTML=makeTable(["Lintasan","Atlet","Waktu (detik)","Status","Tahap"],rows);
    $("#saveTimesBtn").disabled=lanes.length===0;
  }
  async function saveTimes(){
    if(!allowed("can_record_times"))return;
    const heat=state.heats.find(x=>x.id===$("#timeHeat").value);if(!heat)return;
    $("#saveTimesBtn").disabled=true;msg("timeMessage","Menyimpan waktu...");
    try{
      const lanes=state.lanes.filter(x=>x.heat_id===heat.id);
      for(const lane of lanes){
        const existing=state.results.find(x=>x.lane_id===lane.id);
        if(existing?.verified_at||existing?.approved_at)continue;
        const timeValue=$('[data-time="'+lane.id+'"]')?.value||"";
        const status=$('[data-status="'+lane.id+'"]')?.value||"valid";
        const timeMs=timeValue?secondsToMs(timeValue):null;
        if(status==="valid"&&!timeMs)throw new Error("Waktu wajib diisi dan harus lebih dari nol untuk hasil valid pada lintasan "+lane.lane_number+".");
        const payload={meet_id:state.meetId,event_id:heat.event_id,heat_id:heat.id,lane_id:lane.id,time_ms:status==="valid"?timeMs:null,result_status:status,dsq_reason:null,notes:null};
        const r=existing?await db.from("swim_results").update({time_ms:payload.time_ms,result_status:status}).eq("id",existing.id):await db.from("swim_results").insert(payload);
        if(r.error)throw r.error;
      }
      msg("timeMessage","Hasil waktu tersimpan. Lanjutkan ke verifikasi sesuai kewenangan.");
      await loadData();$("#timeHeat").value=heat.id;renderTimeEntry();
    }catch(e){msg("timeMessage",fail(e),true);}
    finally{$("#saveTimesBtn").disabled=false;}
  }
  function renderResults(){
    const rows=state.results.map(r=>{
      const lane=state.lanes.find(x=>x.id===r.lane_id),entry=state.entries.find(x=>x.id===lane?.entry_id),athlete=athleteForEntry(entry),heat=state.heats.find(x=>x.id===r.heat_id);
      let action="";
      if(allowed("can_verify_results")&&!r.verified_at)action+='<button class="swim-mini-btn" data-verify="'+esc(r.id)+'">Verifikasi</button>';
      if(allowed("can_verify_results")&&r.verified_at&&!r.approved_at)action+='<button class="swim-mini-btn swim-mini-muted" data-unverify="'+esc(r.id)+'">Batalkan Verifikasi</button>';
      if(allowed("can_approve_results")&&r.verified_at&&!r.approved_at)action+='<button class="swim-mini-btn" data-approve="'+esc(r.id)+'">Setujui</button>';
      if(allowed("can_approve_results")&&r.approved_at)action+='<button class="swim-mini-btn swim-mini-muted" data-unapprove="'+esc(r.id)+'">Batalkan Persetujuan</button>';
      return '<tr><td>'+esc(athlete?.full_name||"—")+'</td><td>'+esc(heat?heatLabel(heat):"—")+'</td><td>'+(lane?.lane_number||"—")+'</td><td>'+esc(fmtTime(r.time_ms))+'</td><td>'+esc(r.result_status)+'</td><td>'+esc(r.approved_at?"Disetujui":r.verified_at?"Terverifikasi":"Belum diverifikasi")+'</td><td><div class="swim-row-actions">'+action+'</div></td></tr>';
    });
    $("#resultTable").innerHTML=makeTable(["Atlet","Heat","Lintasan","Waktu","Status","Persetujuan","Tindakan"],rows);
  }
  async function updateResultGate(id,action){
    const labels={verify:"Verifikasi hasil ini?",unverify:"Batalkan verifikasi dan buka hasil untuk koreksi?",approve:"Setujui hasil ini?",unapprove:"Batalkan persetujuan hasil ini?"};
    if(!confirm(labels[action]))return;
    const reason=prompt("Catatan tindakan (wajib menjelaskan koreksi bila dibatalkan):","");
    if(reason===null)return;
    if((action==="unverify"||action==="unapprove")&&!reason.trim()){alert("Alasan pembatalan wajib diisi.");return;}
    try{
      const isApproval=action==="approve"||action==="unapprove";
      const fn=isApproval?"swim_approve_result":"swim_verify_result";
      const args=isApproval
        ?{p_result_id:id,p_approved:action==="approve",p_reason:reason}
        :{p_result_id:id,p_verified:action==="verify",p_reason:reason};
      const {error}=await db.rpc(fn,args);
      if(error)throw error;
      await loadData();
    }catch(e){alert(fail(e));}
  }
  async function publication(publish){
    if(!allowed("can_publish_results"))return;
    const reason=$("#publicationReason").value.trim();
    if(!reason&&!confirm("Melanjutkan tanpa alasan?"))return;
    if(!confirm(publish?"Publikasikan semua hasil valid yang sudah disetujui?":"Tarik semua hasil yang sedang dipublikasikan?"))return;
    try{
      const {data,error}=await db.rpc("swim_publish_meet_results",{p_meet_id:state.meetId,p_publish:publish,p_reason:reason||null});
      if(error)throw error;
      msg("publicationMessage",(publish?"Berhasil mempublikasikan ":"Berhasil menarik publikasi ")+Number(data||0)+" hasil.");
      await loadData();
    }catch(e){msg("publicationMessage",fail(e),true);}
  }
  document.addEventListener("click",e=>{
    const v=e.target.closest("[data-verify]");if(v)updateResultGate(v.dataset.verify,"verify");
    const uv=e.target.closest("[data-unverify]");if(uv)updateResultGate(uv.dataset.unverify,"unverify");
    const a=e.target.closest("[data-approve]");if(a)updateResultGate(a.dataset.approve,"approve");
    const ua=e.target.closest("[data-unapprove]");if(ua)updateResultGate(ua.dataset.unapprove,"unapprove");
    const tab=e.target.closest(".swim-tabs button[data-panel]");
    if(tab){$$(".swim-panel").forEach(x=>x.classList.toggle("hidden",x.id!==tab.dataset.panel));$$(".swim-tabs button").forEach(x=>x.classList.toggle("active",x===tab));}
  });
  $("#loginForm").addEventListener("submit",async e=>{
    e.preventDefault();if(!db)return;
    $("#loginMessage").textContent="Memeriksa akun...";
    const {error}=await db.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value});
    if(error){$("#loginMessage").textContent=error.message;return;}
    try{await authenticate();}catch(err){$("#loginMessage").textContent=fail(err);}
  });
  $("#logoutBtn").addEventListener("click",async()=>{await db.auth.signOut();location.reload();});
  $("#meetPicker").addEventListener("change",async e=>{state.meetId=e.target.value;await selectMeet();});
  $("#committeeEntryForm").addEventListener("submit",addCommitteeEntry);
  $("#autoHeatForm").addEventListener("submit",makeAutoHeats);
  $("#manualHeatForm").addEventListener("submit",makeManualHeat);
  $("#finalHeatForm").addEventListener("submit",createFinalHeat);
  $("#manualLaneForm").addEventListener("submit",assignManualLane);
  $("#timeHeat").addEventListener("change",renderTimeEntry);
  $("#saveTimesBtn").addEventListener("click",saveTimes);
  $("#timingCsvFile").addEventListener("change",async e=>{
    const file=e.target.files?.[0];if(!file)return;
    try{await readTimingCsv(file);}catch(err){$("#timingImportPreview").innerHTML='<div class="swim-empty swim-error">'+esc(fail(err))+'</div>';$("#timingImportActions").classList.add("hidden");}
  });
  $("#confirmTimingImport").addEventListener("click",confirmTimingImport);
  $("#publishBtn").addEventListener("click",()=>publication(true));
  $("#withdrawBtn").addEventListener("click",()=>publication(false));
  $("#footerYear").textContent=new Date().getFullYear();
  authenticate().catch(e=>{$("#loginMessage").textContent=fail(e);});
});