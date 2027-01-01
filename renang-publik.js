document.addEventListener("DOMContentLoaded",()=>{
  "use strict";
  const $=s=>document.querySelector(s),$$=s=>Array.from(document.querySelectorAll(s));
  const db=window.db;
  const state={meets:[],meetId:null,schedule:[],participants:[],results:[],medals:[]};
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const dateLabel=v=>v?new Date(v+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"long",year:"numeric"}):"Tanggal belum ditentukan";
  const fmtTime=ms=>{if(ms===null||ms===undefined)return"—";const n=Number(ms),s=Math.floor(n/1000);return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")+"."+String(Math.round((n%1000)/10)).padStart(2,"0");};
  const stroke=v=>({freestyle:"Gaya Bebas",breaststroke:"Gaya Dada",backstroke:"Gaya Punggung",butterfly:"Gaya Kupu-kupu",medley:"Gaya Ganti"}[v]||v);
  const sex=v=>({male:"Putra",female:"Putri",mixed:"Campuran"}[v]||v);
  const medal=v=>({gold:"Emas",silver:"Perak",bronze:"Perunggu"}[v]||v);
  const table=(headers,rows)=>rows.length?'<table class="swim-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.join("")+'</tbody></table>':'<div class="swim-empty">Belum ada informasi yang dipublikasikan.</div>';
  async function loadMeets(){
    if(!db){$("#meetInfo").textContent="Konfigurasi Supabase belum tersedia.";return;}
    const {data,error}=await db.from("swim_public_meets").select("*").order("start_date",{ascending:false});
    if(error)throw error;
    state.meets=data||[];
    const select=$("#publicMeet"),urlMeet=new URLSearchParams(location.search).get("meet");
    select.innerHTML=state.meets.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join("");
    if(!state.meets.length){select.innerHTML='<option value="">Belum ada kejuaraan publik</option>';$("#meetInfo").innerHTML='<div class="swim-empty">Belum ada kejuaraan yang dipublikasikan.</div>';return;}
    const match=state.meets.find(m=>m.slug===urlMeet);
    state.meetId=(match||state.meets[0]).id;select.value=state.meetId;
    await loadMeet();
  }
  async function loadMeet(){
    const meet=state.meets.find(m=>m.id===state.meetId);if(!meet)return;
    $("#publicMeetStatus").textContent=({registration:"Pendaftaran",running:"Berlangsung",completed:"Selesai",archived:"Arsip"}[meet.status]||meet.status);
    $("#meetInfo").innerHTML='<div class="swim-public-info-card"><div><span class="swim-kicker">'+esc(meet.organizer||"PENYELENGGARA")+'</span><h2>'+esc(meet.name)+'</h2><p>'+esc(meet.venue||"Lokasi belum ditentukan")+' · '+esc(meet.city||"")+' '+esc(meet.province||"")+'</p><p>'+esc(dateLabel(meet.start_date))+(meet.end_date?" — "+esc(dateLabel(meet.end_date)):"")+'</p></div><div class="swim-public-info-metrics"><b>'+meet.pool_length_m+' m</b><small>Kolam</small><b>'+meet.lane_count+'</b><small>Lintasan</small></div></div>';
    try{
      const qs=await Promise.all([
        db.from("swim_public_schedule").select("*").eq("meet_id",state.meetId).order("session_date").order("sort_order").order("event_sort_order"),
        db.from("swim_public_participants").select("*").eq("meet_id",state.meetId).order("full_name"),
        db.from("swim_public_results").select("*").eq("meet_id",state.meetId).order("time_ms"),
        db.from("swim_public_medals").select("*").eq("meet_id",state.meetId).order("rank")
      ]);
      const names=["jadwal","peserta","hasil","medali"];
      qs.forEach((r,i)=>{if(r.error)throw new Error("Gagal memuat "+names[i]+": "+r.error.message);});
      [state.schedule,state.participants,state.results,state.medals]=qs.map(x=>x.data||[]);
      render();
    }catch(e){console.error(e);$("#scheduleTable").innerHTML='<div class="swim-empty swim-error">'+esc(e.message)+'</div>';}
  }
  function render(){
    $("#scheduleTable").innerHTML=table(["Tanggal","Sesi","Nomor Lomba","KU","Format"],state.schedule.map(s=>
      '<tr><td>'+esc(dateLabel(s.session_date))+'</td><td><b>'+esc(s.session_name)+'</b><small>'+esc(s.start_time||"Waktu belum diatur")+'</small></td><td>'+esc((s.event_code||"Nomor lomba")+" · "+s.distance_m+" m · "+stroke(s.stroke))+'</td><td>'+esc(s.ku||"—")+'</td><td>'+esc(s.race_format==="prelims_finals"?"Penyisihan + Final":"Timed Final")+'</td></tr>'
    ));
    renderParticipants();renderResults();renderMedals();
  }
  function renderParticipants(){
    const search=$("#participantSearch").value.trim().toLowerCase();
    const rows=state.participants.filter(p=>(p.full_name+" "+(p.club_name||"")+" "+(p.school_name||"")+" "+(p.event_code||"")).toLowerCase().includes(search));
    $("#participantTable").innerHTML=table(["Nama Atlet","Putra / Putri","Klub","Sekolah","KU","Nomor"],rows.map(p=>
      '<tr><td>'+esc(p.full_name)+'</td><td>'+esc(sex(p.sex))+'</td><td>'+esc(p.club_name||"—")+'</td><td>'+esc(p.school_name||"—")+'</td><td>'+esc(p.ku||"—")+'</td><td>'+esc((p.event_code||"")+" · "+p.distance_m+" m")+'</td></tr>'
    ));
  }
  function renderResults(){
    const grouped=new Map();
    state.results.forEach(r=>{const key=r.event_id+"|"+r.round_type;if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(r);});
    const rows=[];
    for(const items of grouped.values()){
      items.sort((a,b)=>Number(a.time_ms)-Number(b.time_ms));
      let last=null,rank=0;
      items.forEach((r,i)=>{if(r.time_ms!==last){rank=i+1;last=r.time_ms;}
        rows.push('<tr><td>'+rank+'</td><td>'+esc(r.event_code||"")+'</td><td>'+esc(r.ku||"")+'</td><td>'+esc(r.round_type==="prelim"?"Penyisihan":r.round_type==="final"?"Final":r.round_type==="timed_final"?"Timed Final":"Swim-off")+'</td><td>'+esc(r.heat_number)+'</td><td>'+esc(r.full_name)+'</td><td>'+esc(r.club_name||"—")+'</td><td>'+esc(fmtTime(r.time_ms))+'</td><td>'+esc(r.lane_number)+'</td></tr>');
      });
    }
    $("#resultTable").innerHTML=table(["Peringkat","Nomor","KU","Babak","Heat","Atlet","Klub","Waktu","Lintasan"],rows);
  }
  function renderMedals(){
    const rows=state.medals.map(m=>'<tr><td>'+esc(medal(m.medal_type))+'</td><td>'+esc(m.event_code||"")+'</td><td>'+esc(m.ku||"")+'</td><td>'+esc(m.full_name)+'</td><td>'+esc(m.club_name||"—")+'</td><td>'+esc(m.school_name||"—")+'</td></tr>');
    const counts={gold:0,silver:0,bronze:0};
    state.medals.forEach(m=>counts[m.medal_type]=(counts[m.medal_type]||0)+1);
    const summary='<div class="swim-medal-summary"><article><b>'+counts.gold+'</b><small>Emas</small></article><article><b>'+counts.silver+'</b><small>Perak</small></article><article><b>'+counts.bronze+'</b><small>Perunggu</small></article></div>';
    $("#medalTable").innerHTML=summary+table(["Medali","Nomor","KU","Atlet","Klub","Sekolah"],rows);
  }
  $$(".swim-tabs button[data-public-panel]").forEach(b=>b.addEventListener("click",()=>{
    $$(".swim-public-panel").forEach(p=>p.classList.toggle("hidden",p.id!==b.dataset.publicPanel));
    $$(".swim-tabs button").forEach(x=>x.classList.toggle("active",x===b));
  }));
  $("#publicMeet").addEventListener("change",async e=>{state.meetId=e.target.value;await loadMeet();});
  $("#participantSearch").addEventListener("input",renderParticipants);
  $("#footerYear").textContent=new Date().getFullYear();
  loadMeets().catch(e=>{$("#meetInfo").innerHTML='<div class="swim-empty swim-error">'+esc(e.message||"Tidak dapat memuat kejuaraan.")+'</div>';});
});