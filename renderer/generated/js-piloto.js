
/* ============================================================
   NODO · BASE PILOTO OPERATIVO · JS FINAL
   Limpieza/consolidación visual sin tocar motor.
   ============================================================ */
(function(){
  const VERSION="BASE_PILOTO_OPERATIVO_2026_06";
  // El cartel "NODO · PILOTO OPERATIVO" se sacó. Ocupaba la esquina de abajo a la izquierda de
  // forma permanente para no decirle nada al operador: no es un estado, no cambia, no se puede
  // accionar. Ese lugar ahora lo usa la tira de proceso, que sí dice qué está haciendo la app.
  // Acá se recorría la página entera cada 3 segundos para cambiar "landing" por "portal". Esos textos ya no
  // existen en NODO, y la recorrida trababa la pantalla en las PCs lentas (26/12).
  function safePanelHealth(){
    const checks={
      version:VERSION,
      timestamp:new Date().toISOString(),
      hasSupabase:!!window.supabaseClient,
      hasOperador:!!window.operador,
      hasManualMotor:typeof window.ejecutarOperacionManual==="function" || typeof window.ejecutarOperacion==="function",
      hasHistorialRender:typeof window.renderHistorial==="function",
      hasPortalUpdate:typeof window.actualizarSolicitudPortal==="function",
      hasChatRender:typeof window.renderChatListStep2==="function" || typeof window.cargarChats==="function",
      hasCRM:typeof window.cargarJugadores==="function",
      hasMacros:typeof window.toggleMacrosPanel==="function" || typeof window.nodoMacroRapida==="function"
    };
    window.NODO_PILOTO_HEALTH=checks;
    return checks;
  }
  function exposeDiagnostics(){
    window.nodoDiagnosticoPiloto=function(){
      const h=safePanelHealth();
      console.table(h);
      try{if(typeof toast==="function")toast("Diagnóstico piloto enviado a consola","green")}catch(_e){}
      return h;
    };
    window.nodoChecklistPiloto=function(){
      const h=safePanelHealth();
      const ok=[
        ["Historial",h.hasHistorialRender],
        ["Solicitudes portal",h.hasPortalUpdate],
        ["Chat",h.hasChatRender],
        ["Macros",h.hasMacros],
        ["CRM",h.hasCRM]
      ];
      console.table(ok.map(x=>({modulo:x[0],ok:x[1]})));
      return ok;
    };
  }
  function stabilizeChatBadges(){
    try{
      const stat=document.getElementById("statChats");
      const sub=stat?.parentElement?.querySelector(".stat-sub");
      if(sub && /landing/i.test(sub.textContent))sub.textContent="Consultas portal";
    }catch(_e){}
  }
  function installMacroButtonIfMissing(){
    try{
      if(typeof window.toggleMacrosPanel!=="function")return;
      const compose=document.querySelector("#viewChat .chat-compose");
      if(!compose)return;
      if(document.getElementById("nodoMacroVisibleBar"))return;
      const bar=document.createElement("div");
      bar.id="nodoMacroVisibleBar";
      const btn=document.createElement("button");
      btn.id="nodoMacroBtnVisible";
      btn.type="button";
      btn.className="mini-btn gray";
      btn.textContent="📋 Respuestas rápidas";
      btn.onclick=(ev)=>window.toggleMacrosPanel(ev);
      bar.appendChild(btn);
      compose.insertBefore(bar,compose.firstChild);
    }catch(_e){}
  }
  function initPiloto(){
    exposeDiagnostics();
    safePanelHealth();
    stabilizeChatBadges();
    installMacroButtonIfMissing();
  }
  setTimeout(initPiloto,700);
  setInterval(function(){
    if(window.nodoSeVe && !window.nodoSeVe(document.getElementById("appView"))) return;
    stabilizeChatBadges();
    installMacroButtonIfMissing();
  },3000);
})();
