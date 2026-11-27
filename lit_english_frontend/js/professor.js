/* ==========================================================================
   LIT English — professor.js
   Painel do professor. Por enquanto cobre:
     - Alunos: GET /admin/students, PATCH approve/revoke
     - Flashcards: GET/POST/PUT/DELETE /flashcards
   ========================================================================== */

const contentArea = document.getElementById("content-area");
const professorNameEl = document.getElementById("professor-name");
const toastEl = document.getElementById("toast");

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

function formatDate(isoString) {
  try {
    return new Date(isoString).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "America/Sao_Paulo",
    });
  } catch (err) {
    return "";
  }
}

function formatDateTime(isoString) {
  try {
    return new Date(isoString).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Sao_Paulo",
    });
  } catch (err) {
    return "";
  }
}

function formatBrazilDate(dateKey) {
  try {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return dt.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone: "America/Sao_Paulo",
    });
  } catch (err) {
    return dateKey;
  }
}

function formatReviewStatus(item) {
  if (item.is_due || !item.next_review) return "A revisar";
  const next = new Date(item.next_review);
  const days = Math.max(1, Math.ceil((next - new Date()) / (1000 * 60 * 60 * 24)));
  const unit = days === 1 ? "dia" : "dias";
  return `Em ${days} ${unit} · ${formatDateTime(item.next_review)}`;
}

// ---------------------------------------------------------------------------
// Navegação entre seções
// ---------------------------------------------------------------------------

const sectionRenderers = {
  qa: renderQA,
  exercicios: renderExercicios,
  flashcards: renderFlashcards,
  textos: renderTextos,
  configuracoes: renderConfiguracoes,
};

document.querySelectorAll(".nav-item[data-section]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item[data-section]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    contentArea.classList.remove("qa-page");
    sectionRenderers[btn.dataset.section]();
  });
});

document.querySelectorAll(".nav-item[data-feature]").forEach((btn) => {
  btn.addEventListener("click", () => {
    showToast(`"${btn.dataset.feature}" ainda está em construção. Em breve por aqui!`);
  });
});

document.getElementById("logout-btn").addEventListener("click", () => {
  Auth.logout();
});

// ---------------------------------------------------------------------------
// Estados utilitários (loading / vazio / erro)
// ---------------------------------------------------------------------------

function renderLoading() {
  contentArea.innerHTML = '<div class="skeleton">Carregando...</div>';
}

function renderSectionHeader({ title, subtitle, actionLabel, onAction }) {
  const header = document.createElement("header");
  header.className = "section-header";

  const left = document.createElement("div");
  const h1 = document.createElement("h1");
  h1.textContent = title;
  left.appendChild(h1);
  const p = document.createElement("p");
  p.textContent = subtitle;
  left.appendChild(p);
  header.appendChild(left);

  if (actionLabel) {
    const btn = document.createElement("button");
    btn.className = "btn btn-primary btn-sm";
    btn.innerHTML = `${Icons.plus}<span>${actionLabel}</span>`;
    btn.addEventListener("click", onAction);
    header.appendChild(btn);
  }

  return header;
}

function renderStateBox(container, { icon, title, text, actionLabel, onAction }) {
  const box = document.createElement("div");
  box.className = "state-box";

  const iconWrap = document.createElement("div");
  iconWrap.className = "state-icon";
  iconWrap.innerHTML = icon;
  box.appendChild(iconWrap);

  const h2 = document.createElement("h2");
  h2.textContent = title;
  box.appendChild(h2);

  const p = document.createElement("p");
  p.textContent = text;
  box.appendChild(p);

  if (actionLabel) {
    const btn = document.createElement("button");
    btn.className = "btn btn-outline";
    btn.style.marginTop = "6px";
    btn.textContent = actionLabel;
    btn.addEventListener("click", onAction);
    box.appendChild(btn);
  }

  container.appendChild(box);
}


// ---------------------------------------------------------------------------
// Alunos
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// AI Analytics & Cost Monitoring
// Dados reais vindos do backend. O navegador nunca chama Azure Cost Management.
// ---------------------------------------------------------------------------

function analyticsMoney(value, currency = "BRL") {
  const amount = Number(value || 0);
  return amount.toLocaleString("pt-BR", { style: "currency", currency });
}

function analyticsIcon(kind) {
  const icons = {
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    api: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9h8M8 13h5"/><path d="M20 11.5A7.5 7.5 0 0 0 12.5 4H7a4 4 0 0 0-4 4v6a4 4 0 0 0 4 4h2l3 3v-3h.5A7.5 7.5 0 0 0 20 11.5Z"/></svg>',
    cost: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15 8.5c-.8-.7-1.7-1-3-1-1.5 0-2.5.8-2.5 1.8 0 2.7 5.5 1.2 5.5 4 0 1.1-1.1 2-3 2-1.3 0-2.4-.4-3.2-1.1M12 5.5v13"/></svg>',
    latency: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4.5 13h6L11 22l8.5-11H13l0-9Z"/></svg>',
    tokens: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="7.5" ry="3"/><path d="M4.5 5v7c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V5"/><path d="M4.5 12v7c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-7"/></svg>',
  };
  return icons[kind] || icons.api;
}

function analyticsLineSvg(series, labels) {
  const W=560,H=220,left=38,right=8,top=10,bottom=28;
  const iw=W-left-right, ih=H-top-bottom;
  const values=[...(series.stt||[]),...(series.llm||[]),...(series.tts||[]),...(series.total||[])].filter(Number.isFinite);
  const max=Math.max(2, ...(values.length ? values : [0]));
  const x=i=>left+(i*Math.max(1,iw/(Math.max(1,labels.length-1))));
  const y=v=>top+(max-v)*ih/max;
  const path=values=>values.map((v,i)=>`${i?'L':'M'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const colors=["#18151a","#6f1428","#7c787d","#c8c5c8"];
  const keys=["stt","llm","tts","total"];
  let svg=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Latência média por componente">`;
  for(let i=0;i<=4;i++){const v=max*i/4;svg+=`<line x1="${left}" y1="${y(v)}" x2="${W-right}" y2="${y(v)}" stroke="#eceaec" stroke-width="1"/><text x="${left-7}" y="${y(v)+3}" text-anchor="end" font-size="9" fill="#817b82">${v.toFixed(1)} s</text>`;}
  labels.forEach((lab,i)=>{if(i%Math.max(1,Math.ceil(labels.length/6))===0||i===labels.length-1)svg+=`<text x="${x(i)}" y="${H-8}" text-anchor="middle" font-size="8.5" fill="#817b82">${lab}</text>`;});
  keys.forEach((key,i)=>{if((series[key]||[]).length)svg+=`<path d="${path(series[key])}" fill="none" stroke="${colors[i]}" stroke-width="${key==='total'?2.4:2}" stroke-linecap="round" stroke-linejoin="round"/>`;});
  return svg+'</svg>';
}

function analyticsPercentileBars(data,labelSuffix=" s") {
  const entries=Object.entries(data||{});
  const max=Math.max(0.1,...entries.map(([,v])=>Number(v)||0));
  return `<div style="height:100%;display:flex;align-items:flex-end;justify-content:space-around;gap:10px;padding:4px 8px 18px;border-bottom:1px solid #dddadd;">${entries.map(([k,v])=>{const n=Number(v)||0;return `<div style="height:100%;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;position:relative;"><div style="position:absolute;bottom:${18+(n/max)*156}px;font-size:9px;color:#3d353c;">${n.toFixed(1).replace('.',',')}${labelSuffix}</div><div style="width:54px;max-width:75%;height:${Math.max(8,(n/max)*156)}px;background:#7c142a;border-radius:3px 3px 0 0;"></div><div style="font-size:9px;color:#777178;margin-top:6px;">${k.toUpperCase()}</div></div>`}).join('')}</div>`;
}

function analyticsApiBars(data) {
  const keys=["stt","llm","tts","other"], colors=["#171419","#6f1428","#aaa7ab","#c9c4c8"];
  const max=Math.max(1,...(data.labels||[]).map((_,i)=>keys.reduce((s,k)=>s+(data[k]?.[i]||0),0)));
  return `<div class="analytics-bars">${(data.labels||[]).map((lab,i)=>{const total=keys.reduce((s,k)=>s+(data[k]?.[i]||0),0);return `<div class="analytics-bar-group"><div class="analytics-bar-stack" style="height:${(total/max)*178}px;">${keys.map((k,j)=>`<div class="analytics-bar-segment" style="height:${total?((data[k]?.[i]||0)/total)*100:0}%;background:${colors[j]}"></div>`).join('')}</div><span class="analytics-bar-label">${i%3===0||i===(data.labels.length-1)?lab:""}</span></div>`}).join('')}</div>`;
}

function analyticsTokenBars(data) {
  const entries=Object.entries(data||{}), max=Math.max(1,...entries.map(([,v])=>Number(v)||0));
  return `<div class="analytics-token-bars">${entries.map(([k,v])=>{const n=Number(v)||0;return `<div style="height:100%;flex:1;display:flex;align-items:flex-end;justify-content:center;position:relative;"><div class="analytics-token-bar" style="height:${Math.max(12,(n/max)*175)}px;"><span>${Math.round(n).toLocaleString('pt-BR')}</span></div><div class="analytics-token-label">${k.toUpperCase()}</div></div>`}).join('')}</div>`;
}

function analyticsKpi(label,value,icon,change) {
  const c=Number(change)||0;
  const arrow=c>0?'↑':c<0?'↓':'—';
  return `<div class="analytics-kpi"><div class="analytics-kpi-icon">${analyticsIcon(icon)}</div><div class="analytics-kpi-label">${label}</div><div class="analytics-kpi-value">${value}</div><div class="analytics-kpi-change"><strong>${arrow} ${Math.abs(c).toLocaleString('pt-BR')}%</strong> vs. período anterior</div></div>`;
}

function analyticsDonut(data,total,currency) {
  const tones={burgundy:'#7a1028',black:'#171419',gray:'#aaa7ab',pale:'#d3ced2'};
  let offset=0;const radius=70,circumference=2*Math.PI*radius;
  const circles=(data||[]).map(item=>{const len=circumference*(item.share/100);const el=`<circle cx="92" cy="92" r="${radius}" fill="none" stroke="${tones[item.tone]||tones.gray}" stroke-width="30" stroke-dasharray="${len} ${circumference-len}" stroke-dashoffset="${-circumference*(offset/100)}"></circle>`;offset+=item.share;return el;}).join('');
  return `<div class="analytics-donut"><svg viewBox="0 0 184 184">${circles}</svg><div class="analytics-donut-center"><div class="analytics-donut-total">${analyticsMoney(total,currency)}</div><div class="analytics-donut-caption">custo total</div></div></div>`;
}

async function getAnalyticsData() {
  const today=new Date();
  const start=new Date(today.getFullYear(),today.getMonth(),1);
  const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return await apiFetch(`/analytics/overview?start=${iso(start)}&end=${iso(today)}`);
}

async function renderAnalyticsDashboard(container) {
  container.innerHTML='';
  let data;
  try { data=await getAnalyticsData(); }
  catch(err){ container.innerHTML=`<div class="analytics-card" style="padding:28px"><h2>AI Analytics &amp; Cost Monitoring</h2><p class="card-desc">Não foi possível carregar os dados reais agora.</p><p style="color:#7a1028;margin-top:10px">${err.message||'Erro ao consultar analytics.'}</p></div>`; return; }
  const currency=data.currency||'BRL';
  const p=data.percentiles||{p50:0,p90:0,p95:0,p99:0};
  const perf=[
    ['Latência total',p,data.percentiles],
  ];
  const rows=[
    ['Latência total',p.p50,p.p90,p.p95,p.p99],
    ['STT (Azure)',data.sttPercentiles.p50,data.sttPercentiles.p90,data.sttPercentiles.p95,data.sttPercentiles.p99],
    ['LLM (Groq)',data.llmPercentiles.p50,data.llmPercentiles.p90,data.llmPercentiles.p95,data.llmPercentiles.p99],
    ['TTS (Azure)',data.ttsPercentiles.p50,data.ttsPercentiles.p90,data.ttsPercentiles.p95,data.ttsPercentiles.p99],
  ];
  const fmtS=v=>`${Number(v||0).toFixed(1).replace('.',',')} s`;
  const dateText=new Date(data.start+'T12:00:00').toLocaleDateString('pt-BR')+' - '+new Date(data.end+'T12:00:00').toLocaleDateString('pt-BR');
  const dashboard=document.createElement('div');dashboard.className='analytics-dashboard';
  dashboard.innerHTML=`
    <div class="analytics-topbar"><div class="analytics-title-wrap"><h1>AI Analytics &amp; Cost Monitoring</h1><p>Visão geral da performance, custos e uso da plataforma</p></div><div class="analytics-topbar-actions"><button class="analytics-date" type="button" title="Período analisado"><span class="date-left">${Icons.calendar||analyticsIcon('api')}<span>${dateText}</span></span><span>⌄</span></button><button class="analytics-sync-btn" type="button" data-role="sync-costs">Sincronizar custos agora</button></div></div>
    <div class="analytics-sync-status" data-role="sync-status" hidden></div>
    <div class="analytics-kpis">
      ${analyticsKpi('Alunos ativos',(data.activeStudents||0).toLocaleString('pt-BR'),'users',data.changes?.activeStudents)}
      ${analyticsKpi('API calls',(data.apiCalls||0).toLocaleString('pt-BR'),'api',data.changes?.apiCalls)}
      ${analyticsKpi('Custo total',analyticsMoney(data.totalCost,currency),'cost',data.changes?.totalCost)}
      ${analyticsKpi('Latência média (total)',fmtS(data.avgLatency),'latency',data.changes?.avgLatency)}
      ${analyticsKpi('Tokens utilizados',Number(data.tokens||0).toLocaleString('pt-BR'),'tokens',data.changes?.tokens)}
    </div>
    <div class="analytics-grid three">
      <section class="analytics-card"><h2>Custo por serviço</h2><p class="card-desc">Distribuição do custo total por serviço</p><div class="analytics-donut-wrap">${analyticsDonut(data.costServices,data.totalCost,currency)}<div class="analytics-cost-list">${(data.costServices||[]).map(item=>`<div class="analytics-cost-row"><span class="dot" style="background:${({burgundy:'#7a1028',black:'#171419',gray:'#aaa7ab',pale:'#d3ced2'})[item.tone]||'#aaa7ab'}"></span><span class="analytics-cost-name">${item.name}</span><span class="analytics-cost-value">${analyticsMoney(item.value,currency)}</span><span class="analytics-cost-share">${Number(item.share||0).toFixed(1).replace('.',',')}%</span></div>`).join('')}</div></div></section>
      <section class="analytics-card"><h2>Latência média por componente</h2><p class="card-desc">Tempo médio de resposta em cada etapa do fluxo</p><div class="analytics-legend"><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#171419"></i>STT (Azure)</span><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#6f1428"></i>LLM (Groq)</span><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#7c787d"></i>TTS (Azure)</span><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#c8c5c8"></i>Total</span></div><div class="analytics-chart">${analyticsLineSvg(data.latencySeries||{},data.latencySeries?.labels||[])}</div></section>
      <section class="analytics-card"><h2>Distribuição da latência (total)</h2><p class="card-desc">Tempo de resposta completo por turno</p><div class="analytics-chart">${analyticsPercentileBars(p)}</div></section>
    </div>
    <div class="analytics-grid second">
      <section class="analytics-card"><h2>API calls por serviço</h2><p class="card-desc">Volume de requisições no período</p><div class="analytics-legend"><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#171419"></i>STT (Azure)</span><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#6f1428"></i>LLM (Groq)</span><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#aaa7ab"></i>TTS (Azure)</span><span class="analytics-legend-item"><i class="analytics-legend-dot" style="background:#c9c4c8"></i>Outros</span></div>${analyticsApiBars(data.dailyCalls||{labels:[]})}</section>
      <section class="analytics-card"><h2>Tokens por resposta</h2><p class="card-desc">Distribuição de tokens gerados (saída)</p>${analyticsTokenBars(data.tokenPercentiles||{})}</section>
      <section class="analytics-card"><h2>Resumo de performance</h2><table class="analytics-table"><thead><tr><th>Métrica</th><th>P50</th><th>P90</th><th>P95</th><th>P99</th></tr></thead><tbody>${rows.map(row=>`<tr>${row.map((cell,i)=>`<td>${i?fmtS(cell):cell}</td>`).join('')}</tr>`).join('')}</tbody></table></section>
    </div>`;
  container.appendChild(dashboard);

  const syncBtn = dashboard.querySelector('[data-role="sync-costs"]');
  const syncStatus = dashboard.querySelector('[data-role="sync-status"]');
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      const originalLabel = syncBtn.textContent;
      syncBtn.textContent = 'Sincronizando...';
      syncStatus.hidden = false;
      syncStatus.className = 'analytics-sync-status';
      syncStatus.textContent = 'Consultando custos reais no Azure Cost Management...';
      try {
        const result = await apiFetch('/analytics/costs/sync', { method: 'POST' });
        syncStatus.className = 'analytics-sync-status is-ok';
        syncStatus.textContent = `Sincronizado: ${result.rows ?? 0} registro(s) de custo atualizados (${result.start} a ${result.end}).`;
        await renderAnalyticsDashboard(container);
        return;
      } catch (err) {
        syncStatus.className = 'analytics-sync-status is-error';
        syncStatus.textContent = err.message || 'Falha ao sincronizar custos com o Azure.';
      } finally {
        syncBtn.disabled = false;
        syncBtn.textContent = originalLabel;
      }
    });
  }
}

async function renderConfiguracoes() {
  let students;
  try {
    students = await apiFetch("/admin/students");
  } catch (err) {
    showToast(err.message || "Não foi possível carregar os alunos.");
    return;
  }

  contentArea.innerHTML = "";
  // Analytics fica deliberadamente dentro de Configurações nesta primeira fase.
  // Depois pode ser promovido para uma seção própria da navegação sem alterar
  // os componentes do dashboard.
  const analyticsWrap = document.createElement("div");
  analyticsWrap.style.marginBottom = "28px";
  await renderAnalyticsDashboard(analyticsWrap);
  contentArea.appendChild(analyticsWrap);

  const analyticsDivider = document.createElement("div");
  analyticsDivider.className = "analytics-section-divider";
  contentArea.appendChild(analyticsDivider);

  // Códigos de cadastro: geração automática, uso único e validade de 7 dias.
  const codesSection = document.createElement("section");
  codesSection.className = "settings-subsection";
  codesSection.style.marginBottom = "28px";
  const codesTitle = document.createElement("h2");
  codesTitle.textContent = "Códigos de cadastro";
  codesSection.appendChild(codesTitle);
  const codesDescription = document.createElement("p");
  codesDescription.className = "secondary";
  codesDescription.textContent = "Gere códigos de 5 caracteres para novos alunos. Cada código expira em 7 dias e só pode ser usado uma vez.";
  codesSection.appendChild(codesDescription);
  const generateCodeBtn = document.createElement("button");
  generateCodeBtn.className = "btn btn-primary btn-sm";
  generateCodeBtn.textContent = "Gerar código";
  codesSection.appendChild(generateCodeBtn);
  const codeList = document.createElement("div");
  codeList.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:14px;max-width:560px;";
  codesSection.appendChild(codeList);
  generateCodeBtn.addEventListener("click", async () => {
    generateCodeBtn.disabled = true;
    try {
      const result = await apiFetch("/admin/registration-codes", { method: "POST" });
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(result.code).catch(() => {});
      showToast("Código gerado e copiado.");
      await loadCodes();
    } catch (err) { showToast(err.message || "Não foi possível gerar o código."); }
    finally { generateCodeBtn.disabled = false; }
  });
  async function loadCodes() {
    try {
      const rows = await apiFetch("/admin/registration-codes");
      codeList.innerHTML = "";
      if (!rows.length) { codeList.textContent = "Nenhum código disponível no momento."; return; }
      rows.forEach((item) => {
        const line = document.createElement("div");
        line.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--border-color, #e5e5e5);border-radius:10px;";
        const left = document.createElement("div");
        left.style.cssText = "display:flex;align-items:center;gap:10px;min-width:0;";
        const code = document.createElement("strong");
        code.textContent = "•••••";
        code.style.cssText = "font-size:15px;letter-spacing:2px;min-width:64px;";
        code.dataset.realCode = item.code || "";
        code.dataset.revealed = "false";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "btn btn-secondary btn-sm";
        toggle.style.cssText = "padding:5px 8px;min-width:34px;line-height:1;";
        toggle.setAttribute("aria-label", "Mostrar código");
        toggle.title = "Mostrar código";
        toggle.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        toggle.addEventListener("click", () => {
          const reveal = code.dataset.revealed !== "true";
          code.textContent = reveal ? (code.dataset.realCode || "Indisponível") : "•••••";
          code.dataset.revealed = reveal ? "true" : "false";
          toggle.setAttribute("aria-label", reveal ? "Ocultar código" : "Mostrar código");
          toggle.title = reveal ? "Ocultar código" : "Mostrar código";
        });
        left.append(code, toggle);
        const details = document.createElement("span");
        details.className = "secondary";
        details.style.cssText = "font-size:13px;text-align:right;";
        details.textContent = `Código ${item.id} · Disponível · expira em ${formatDate(item.expires_at)}`;
        line.append(left, details);
        codeList.appendChild(line);
      });
    } catch (err) { codeList.textContent = "Não foi possível carregar os códigos."; }
  }
  await loadCodes();
  contentArea.appendChild(codesSection);

  const settingsHeading = document.createElement("h2");
  settingsHeading.className = "analytics-settings-heading";
  settingsHeading.textContent = "Gerenciamento de alunos";
  contentArea.appendChild(settingsHeading);

  const subsection = document.createElement("div");
  subsection.className = "settings-subsection";

  const subHeader = document.createElement("div");
  subHeader.className = "settings-subheader";
  const subTitle = document.createElement("h2");
  subTitle.textContent = "Alunos";
  subHeader.appendChild(subTitle);
  const subText = document.createElement("p");
  subText.textContent = "Aprove ou bloqueie o acesso dos seus alunos.";
  subHeader.appendChild(subText);
  subsection.appendChild(subHeader);

  if (students.length === 0) {
    renderStateBox(subsection, {
      icon: Icons.users,
      title: "Nenhum aluno cadastrado ainda",
      text: "Quando um aluno se cadastrar, ele aparece aqui para você aprovar o acesso.",
    });
    contentArea.appendChild(subsection);
    await renderLevelTestLeads(contentArea);
    await renderSiteLeads(contentArea);
    return;
  }

  const list = document.createElement("div");
  list.className = "list";

  students.forEach((student) => {
    const row = document.createElement("div");
    row.className = "list-row";

    const info = document.createElement("div");
    info.className = "info";
    const primary = document.createElement("p");
    primary.className = "primary";
    primary.textContent = student.name;
    info.appendChild(primary);
    const secondary = document.createElement("p");
    secondary.className = "secondary";
    secondary.textContent = student.email;
    info.appendChild(secondary);
    if (student.whatsapp) {
      const whatsEl = document.createElement("p");
      whatsEl.className = "secondary";
      whatsEl.style.cssText = "display:flex;align-items:center;gap:4px;margin-top:2px;";
      whatsEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>${student.whatsapp}`;
      info.appendChild(whatsEl);
    }
    row.appendChild(info);

    const meta = document.createElement("div");
    meta.className = "meta";

    const badge = document.createElement("span");
    if (student.is_approved) {
      badge.className = "badge badge-success";
      badge.innerHTML = `${Icons.checkSmall}<span>Aprovado</span>`;
    } else {
      badge.className = "badge badge-warning";
      badge.innerHTML = `${Icons.clock}<span>Pendente</span>`;
    }
    meta.appendChild(badge);

    const date = document.createElement("span");
    date.className = "date";
    date.textContent = formatDate(student.created_at);
    meta.appendChild(date);

    const detailsBtn = document.createElement("button");
    detailsBtn.className = "btn btn-outline btn-sm";
    detailsBtn.textContent = "Ver detalhes";
    detailsBtn.addEventListener("click", () => openStudentDetailsModal(student));
    meta.appendChild(detailsBtn);

    const actionBtn = document.createElement("button");
    if (student.is_approved) {
      actionBtn.className = "btn btn-outline btn-sm";
      actionBtn.textContent = "Bloquear";
      actionBtn.addEventListener("click", () => setStudentApproval(student.id, false, actionBtn));
    } else {
      actionBtn.className = "btn btn-primary btn-sm";
      actionBtn.textContent = "Aprovar";
      actionBtn.addEventListener("click", () => setStudentApproval(student.id, true, actionBtn));
    }
    meta.appendChild(actionBtn);

    if (student.is_approved) {
      const deleteBtn = document.createElement("button");
      deleteBtn.className = "btn btn-outline btn-sm";
      deleteBtn.style.cssText = "color:#861E19;border-color:#861E19;";
      deleteBtn.textContent = "Excluir";
      deleteBtn.addEventListener("click", () => deleteStudent(student.id, student.name));
      meta.appendChild(deleteBtn);
    }

    row.appendChild(meta);
    list.appendChild(row);
  });

  subsection.appendChild(list);
  contentArea.appendChild(subsection);

  await renderLevelTestLeads(contentArea);
  await renderSiteLeads(contentArea);
}

// ---------------------------------------------------------------------------
// Leads do Teste de Nivelamento (lit_english_teste_ingles)
// Só aparece aqui quem terminou o teste E deixou o WhatsApp — é isso que
// interessa comercialmente (potencial aluno a converter).
// ---------------------------------------------------------------------------

async function renderLevelTestLeads(container) {
  // ── Contagem total de testes feitos (todo mundo, não só quem deixou WhatsApp) ──
  const countSubsection = document.createElement("div");
  countSubsection.className = "settings-subsection";
  const countHeader = document.createElement("div");
  countHeader.className = "settings-subheader";
  const countTitle = document.createElement("h2");
  countTitle.textContent = "Testes de Nivelamento Realizados";
  countHeader.appendChild(countTitle);
  countSubsection.appendChild(countHeader);

  const countBox = document.createElement("div");
  countBox.className = "list-row";
  const countNumber = document.createElement("p");
  countNumber.className = "primary";
  countNumber.style.fontSize = "28px";
  countNumber.style.fontWeight = "800";
  countNumber.textContent = "—";
  countBox.appendChild(countNumber);
  countSubsection.appendChild(countBox);
  container.appendChild(countSubsection);

  try {
    const countData = await apiFetch("/level-test/count");
    countNumber.textContent = countData.total;
  } catch (err) {
    countNumber.textContent = "—";
  }

  // ── Leads (quem deixou WhatsApp) ──
  const subsection = document.createElement("div");
  subsection.className = "settings-subsection";

  const subHeader = document.createElement("div");
  subHeader.className = "settings-subheader";
  const subTitle = document.createElement("h2");
  subTitle.textContent = "Leads — Teste de Nivelamento";
  subHeader.appendChild(subTitle);
  const subText = document.createElement("p");
  subText.textContent = "Pessoas que terminaram o teste de inglês público e deixaram o WhatsApp.";
  subHeader.appendChild(subText);
  subsection.appendChild(subHeader);

  let leads;
  try {
    leads = await apiFetch("/level-test/leads");
  } catch (err) {
    renderStateBox(subsection, {
      icon: Icons.users,
      title: "Não foi possível carregar os leads",
      text: err.message || "Tente novamente em instantes.",
    });
    container.appendChild(subsection);
    return;
  }

  if (leads.length === 0) {
    renderStateBox(subsection, {
      icon: Icons.users,
      title: "Nenhum lead ainda",
      text: "Quando alguém terminar o teste de inglês e deixar o WhatsApp, aparece aqui.",
    });
    container.appendChild(subsection);
    return;
  }

  const list = document.createElement("div");
  list.className = "list";

  leads.forEach((lead) => {
    const row = document.createElement("div");
    row.className = "list-row";

    const info = document.createElement("div");
    info.className = "info";

    const primary = document.createElement("p");
    primary.className = "primary";
    primary.textContent = lead.nome;
    info.appendChild(primary);

    const whatsEl = document.createElement("p");
    whatsEl.className = "secondary";
    whatsEl.style.cssText = "display:flex;align-items:center;gap:4px;margin-top:2px;";
    whatsEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>${lead.whatsapp}`;
    info.appendChild(whatsEl);

    const interesses = [];
    if (lead.quer_aula_experimental) interesses.push("aula experimental");
    if (lead.quer_analise_plano) interesses.push("análise e plano de estudos");
    if (interesses.length > 0) {
      const interesseEl = document.createElement("p");
      interesseEl.className = "secondary";
      interesseEl.style.marginTop = "2px";
      interesseEl.textContent = `Quer: ${interesses.join(" · ")}`;
      info.appendChild(interesseEl);
    }

    row.appendChild(info);

    const meta = document.createElement("div");
    meta.className = "meta";

    const badge = document.createElement("span");
    badge.className = "badge badge-success";
    badge.innerHTML = `<span>${lead.nivel_estimado} · ${lead.porcentagem}%</span>`;
    meta.appendChild(badge);

    const date = document.createElement("span");
    date.className = "date";
    date.textContent = formatDateTime(lead.created_at);
    meta.appendChild(date);

    const detailsBtn = document.createElement("button");
    detailsBtn.className = "btn btn-outline btn-sm";
    detailsBtn.textContent = "Ver mais";
    detailsBtn.addEventListener("click", () => openLevelTestDetailsModal(lead));
    meta.appendChild(detailsBtn);

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn btn-outline btn-sm";
    deleteBtn.style.cssText = "color:#861E19;border-color:#861E19;";
    deleteBtn.textContent = "Apagar";
    deleteBtn.addEventListener("click", () => deleteLead(lead.id, lead.nome, container));
    meta.appendChild(deleteBtn);

    row.appendChild(meta);
    list.appendChild(row);
  });

  subsection.appendChild(list);
  container.appendChild(subsection);
}

async function deleteLead(leadId, leadName, container) {
  const ok = window.confirm(`Apagar o lead "${leadName}"? Essa ação não pode ser desfeita.`);
  if (!ok) return;

  try {
    await apiFetch(`/level-test/${leadId}`, { method: "DELETE" });
    showToast("Lead apagado.");
    container.querySelectorAll(".settings-subsection").forEach((el, idx) => {
      // Remove só as subseções de contagem/leads (mantém "Alunos", a primeira)
      if (idx >= 1) el.remove();
    });
    await renderLevelTestLeads(container);
    await renderSiteLeads(container);
  } catch (err) {
    showToast(err.message || "Não foi possível apagar o lead.");
  }
}

// ── Modal "Ver mais": questão a questão do teste de nivelamento ─────────────
// Mostra, para cada uma das questões, o nível, o assunto, o enunciado, se o
// aluno acertou ou errou e o que ele escolheu/digitou (comparado com a
// resposta correta).

function openLevelTestDetailsModal(lead) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div");
  modal.className = "modal modal-xl";

  const mHeader = document.createElement("div");
  mHeader.className = "modal-header";
  const mTitle = document.createElement("h2");
  mTitle.textContent = lead.nome;
  mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button");
  closeBtn.className = "icon-btn";
  closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove());
  mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const subtitle = document.createElement("p");
  subtitle.className = "secondary";
  subtitle.style.cssText = "margin:-10px 0 16px;";
  subtitle.textContent =
    `${lead.nivel_estimado} · ${lead.acertos}/${lead.total_questoes} acertos (${lead.porcentagem}%) · ${formatDateTime(lead.created_at)}`;
  modal.appendChild(subtitle);

  const body = document.createElement("div");
  body.className = "modal-scroll-body";

  const detalhes = lead.respostas_detalhadas || [];
  if (detalhes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "secondary";
    empty.textContent = "Esse resultado não tem o detalhe questão a questão salvo (teste feito antes desse recurso).";
    body.appendChild(empty);
  } else {
    const list = document.createElement("div");
    list.className = "level-test-questions";

    detalhes.forEach((q) => {
      const card = document.createElement("div");
      card.className = `level-test-question ${q.is_correct ? "is-correct" : "is-wrong"}`;

      const head = document.createElement("div");
      head.className = "q-head";

      const number = document.createElement("span");
      number.className = "q-number";
      number.textContent = `Q${q.number ?? q.id} · ${q.level || ""}`;
      head.appendChild(number);

      if (q.subject) {
        const subject = document.createElement("span");
        subject.className = "q-subject";
        subject.textContent = q.subject;
        head.appendChild(subject);
      }

      const result = document.createElement("span");
      result.className = "q-result";
      result.innerHTML = q.is_correct
        ? `${Icons.checkSmall} Acertou`
        : `${Icons.banSmall} Errou`;
      result.style.cssText = "display:inline-flex;align-items:center;gap:4px;";
      result.querySelector("svg").style.cssText = "width:14px;height:14px;";
      head.appendChild(result);

      card.appendChild(head);

      const text = document.createElement("p");
      text.className = "q-text";
      text.textContent = q.question_en || q.question_pt || "";
      card.appendChild(text);

      const answers = document.createElement("div");
      answers.className = "q-answers";

      const givenAnswer =
        q.chosen_text || (q.student_answer != null && q.student_answer !== "" ? q.student_answer : "(em branco)");
      const rightAnswer = q.correct_text || q.reference_answer || "—";

      const givenCol = document.createElement("div");
      const givenLabel = document.createElement("p");
      givenLabel.className = "q-answer-label";
      givenLabel.textContent = "O que o aluno respondeu";
      const givenValue = document.createElement("p");
      givenValue.className = "q-answer-value";
      givenValue.textContent = givenAnswer;
      givenCol.appendChild(givenLabel);
      givenCol.appendChild(givenValue);
      answers.appendChild(givenCol);

      const correctCol = document.createElement("div");
      const correctLabel = document.createElement("p");
      correctLabel.className = "q-answer-label";
      correctLabel.textContent = "Resposta correta";
      const correctValue = document.createElement("p");
      correctValue.className = "q-answer-value";
      correctValue.textContent = rightAnswer;
      correctCol.appendChild(correctLabel);
      correctCol.appendChild(correctValue);
      answers.appendChild(correctCol);

      card.appendChild(answers);
      list.appendChild(card);
    });

    body.appendChild(list);
  }

  modal.appendChild(body);

  const actions = document.createElement("div");
  actions.className = "modal-actions";
  const closeActionBtn = document.createElement("button");
  closeActionBtn.className = "btn btn-outline";
  closeActionBtn.textContent = "Fechar";
  closeActionBtn.addEventListener("click", () => overlay.remove());
  actions.appendChild(closeActionBtn);
  modal.appendChild(actions);

  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

// ---------------------------------------------------------------------------
// Leads do Site (lit_english_frontend/index.html)
// Reúne os dois pontos de captura da landing page pública:
//   - botão "Comece Agora"      -> modal "Agendar Aula Experimental"
//   - seção "Entre em Contato"  -> formulário de contato
// ---------------------------------------------------------------------------

const SITE_LEAD_SOURCE_LABELS = {
  comece_agora: "Comece Agora",
  contato: "Entre em Contato",
};

async function renderSiteLeads(container) {
  const subsection = document.createElement("div");
  subsection.className = "settings-subsection";

  const subHeader = document.createElement("div");
  subHeader.className = "settings-subheader";
  const subTitle = document.createElement("h2");
  subTitle.textContent = "Leads do Site";
  subHeader.appendChild(subTitle);
  const subText = document.createElement("p");
  subText.textContent = 'Pessoas que clicaram em "Comece Agora" ou preencheram o formulário "Entre em Contato" no site.';
  subHeader.appendChild(subText);
  subsection.appendChild(subHeader);

  let leads;
  try {
    leads = await apiFetch("/site-leads");
  } catch (err) {
    renderStateBox(subsection, {
      icon: Icons.users,
      title: "Não foi possível carregar os leads",
      text: err.message || "Tente novamente em instantes.",
    });
    container.appendChild(subsection);
    return;
  }

  if (leads.length === 0) {
    renderStateBox(subsection, {
      icon: Icons.users,
      title: "Nenhum lead ainda",
      text: 'Quando alguém clicar em "Comece Agora" ou enviar o formulário de contato no site, aparece aqui.',
    });
    container.appendChild(subsection);
    return;
  }

  const list = document.createElement("div");
  list.className = "list";

  leads.forEach((lead) => {
    const row = document.createElement("div");
    row.className = "list-row";

    const info = document.createElement("div");
    info.className = "info";

    const primary = document.createElement("p");
    primary.className = "primary";
    primary.textContent = lead.nome;
    info.appendChild(primary);

    if (lead.whatsapp) {
      const whatsEl = document.createElement("p");
      whatsEl.className = "secondary";
      whatsEl.style.cssText = "display:flex;align-items:center;gap:4px;margin-top:2px;";
      whatsEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>${lead.whatsapp}`;
      info.appendChild(whatsEl);
    }

    const detailParts = [];
    if (lead.objetivo) detailParts.push(`Objetivo: ${lead.objetivo}`);
    if (lead.nivel) detailParts.push(`Nível: ${lead.nivel}`);
    if (detailParts.length > 0) {
      const detailEl = document.createElement("p");
      detailEl.className = "secondary";
      detailEl.style.marginTop = "2px";
      detailEl.textContent = detailParts.join(" · ");
      info.appendChild(detailEl);
    }

    if (lead.mensagem) {
      const msgEl = document.createElement("p");
      msgEl.className = "secondary";
      msgEl.style.marginTop = "2px";
      msgEl.textContent = `"${lead.mensagem}"`;
      info.appendChild(msgEl);
    }

    row.appendChild(info);

    const meta = document.createElement("div");
    meta.className = "meta";

    const badge = document.createElement("span");
    badge.className = "badge badge-success";
    badge.innerHTML = `<span>${SITE_LEAD_SOURCE_LABELS[lead.source] || lead.source}</span>`;
    meta.appendChild(badge);

    const date = document.createElement("span");
    date.className = "date";
    date.textContent = formatDateTime(lead.created_at);
    meta.appendChild(date);

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn btn-outline btn-sm";
    deleteBtn.style.cssText = "color:#861E19;border-color:#861E19;";
    deleteBtn.textContent = "Apagar";
    deleteBtn.addEventListener("click", () => deleteSiteLead(lead.id, lead.nome, container));
    meta.appendChild(deleteBtn);

    row.appendChild(meta);
    list.appendChild(row);
  });

  subsection.appendChild(list);
  container.appendChild(subsection);
}

async function deleteSiteLead(leadId, leadName, container) {
  const ok = window.confirm(`Apagar o lead "${leadName}"? Essa ação não pode ser desfeita.`);
  if (!ok) return;

  try {
    await apiFetch(`/site-leads/${leadId}`, { method: "DELETE" });
    showToast("Lead apagado.");
    container.querySelectorAll(".settings-subsection").forEach((el, idx) => {
      // Remove só as subseções de contagem/leads (mantém "Alunos", a primeira)
      if (idx >= 1) el.remove();
    });
    await renderLevelTestLeads(container);
    await renderSiteLeads(container);
  } catch (err) {
    showToast(err.message || "Não foi possível apagar o lead.");
  }
}

async function setStudentApproval(studentId, approve, btn) {
  btn.disabled = true;
  const path = `/admin/students/${studentId}/${approve ? "approve" : "revoke"}`;
  try {
    await apiFetch(path, { method: "PATCH" });
    showToast(approve ? "Aluno aprovado." : "Acesso bloqueado.");
    renderConfiguracoes();
  } catch (err) {
    showToast(err.message || "Não foi possível atualizar o aluno.");
    btn.disabled = false;
  }
}

async function deleteStudent(studentId, studentName) {
  const ok = window.confirm(
    `Excluir permanentemente o aluno "${studentName}"?\n\nTodos os dados dele (exercícios, flashcards, submissões) serão removidos.`
  );
  if (!ok) return;

  try {
    await apiFetch(`/admin/students/${studentId}`, { method: "DELETE" });
    showToast("Aluno excluído.");
    renderConfiguracoes();
  } catch (err) {
    showToast(err.message || "Não foi possível excluir o aluno.");
  }
}

// ── Modal detalhes do aluno ───────────────────────────────────────────────────

function buildDetailStat(label, valueHtml) {
  const stat = document.createElement("div");
  stat.className = "student-details-stat";
  const labelEl = document.createElement("p");
  labelEl.className = "label";
  labelEl.textContent = label;
  const valueEl = document.createElement("p");
  valueEl.className = "value";
  valueEl.innerHTML = valueHtml;
  stat.appendChild(labelEl);
  stat.appendChild(valueEl);
  return stat;
}

async function openStudentDetailsModal(student) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div");
  modal.className = "modal modal-lg";

  const mHeader = document.createElement("div");
  mHeader.className = "modal-header";
  const mTitle = document.createElement("h2");
  mTitle.textContent = student.name;
  mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button");
  closeBtn.className = "icon-btn";
  closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove());
  mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const subtitle = document.createElement("p");
  subtitle.className = "secondary";
  subtitle.style.cssText = "margin:-10px 0 16px;";
  subtitle.textContent = student.email;
  modal.appendChild(subtitle);

  const body = document.createElement("div");
  body.textContent = "Carregando...";
  modal.appendChild(body);

  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  try {
    const details = await apiFetch(`/admin/students/${student.id}/details`);
    const m = details.metrics;
    const performancePercent = m.performance_max
      ? Math.round((m.performance_points / m.performance_max) * 100)
      : 0;

    body.innerHTML = "";
    const grid = document.createElement("div");
    grid.className = "student-details-grid";

    grid.appendChild(buildDetailStat("Exercícios respondidos hoje", `${m.exercises_today} <span>/ ${m.exercises_today_target}</span>`));
    grid.appendChild(buildDetailStat("Exercícios respondidos (total)", `${m.exercises_total}`));
    grid.appendChild(buildDetailStat("Taxa de acerto", `${m.accuracy_rate}<span>%</span>`));
    grid.appendChild(buildDetailStat("Eficiência (performance)", `${performancePercent}<span>%</span>`));
    grid.appendChild(buildDetailStat("Tempo de texto", `${m.reading_minutes} <span>min</span>`));
    grid.appendChild(buildDetailStat("Flashcards revisados", `${m.flashcards_reviewed}`));
    grid.appendChild(buildDetailStat("LIT Points", `${m.lit_points.toLocaleString("pt-BR")}`));

    body.appendChild(grid);
  } catch (err) {
    body.textContent = err.message || "Não foi possível carregar os detalhes deste aluno.";
  }

  const actions = document.createElement("div");
  actions.className = "modal-actions";
  const closeActionBtn = document.createElement("button");
  closeActionBtn.className = "btn btn-outline";
  closeActionBtn.textContent = "Fechar";
  closeActionBtn.addEventListener("click", () => overlay.remove());
  actions.appendChild(closeActionBtn);
  modal.appendChild(actions);
}

// ---------------------------------------------------------------------------
// Flashcards
// ---------------------------------------------------------------------------

async function renderFlashcards() {
  renderLoading();

  let allStudents;
  try {
    // Só alunos do curso normal (access_type=padrao) — Flashcards ainda são
    // só em inglês, então aluno de "Acesso Especial" (ex.: italiano) não
    // pode aparecer nessa lista.
    allStudents = await apiFetch("/admin/students?access_type=padrao");
  } catch (err) {
    showToast(err.message || "Não foi possível carregar os alunos.");
    return;
  }
  const approvedStudents = allStudents.filter((s) => s.is_approved);

  contentArea.innerHTML = "";

  const header = renderSectionHeader({
    title: "Flashcards",
    subtitle: "Crie e gerencie o vocabulário disponível para revisão.",
  });

  // Tab bar — mesmo padrão usado em Exercícios
  const tabBar = document.createElement("div");
  tabBar.className = "tab-bar";
  tabBar.style.cssText = "display:flex;gap:8px;margin-bottom:20px;";
  const tabCards = document.createElement("button");
  tabCards.className = "btn btn-primary btn-sm";
  tabCards.textContent = "Flashcards";
  const tabHistorico = document.createElement("button");
  tabHistorico.className = "btn btn-outline btn-sm";
  tabHistorico.textContent = "Histórico";
  tabBar.appendChild(tabCards);
  tabBar.appendChild(tabHistorico);

  const cardsView = document.createElement("div");
  const historicoView = document.createElement("div");
  historicoView.hidden = true;

  function activateTab(activeBtn, activeView) {
    [tabCards, tabHistorico].forEach((b) => (b.className = "btn btn-outline btn-sm"));
    activeBtn.className = "btn btn-primary btn-sm";
    [cardsView, historicoView].forEach((v) => (v.hidden = true));
    activeView.hidden = false;
  }

  tabCards.addEventListener("click", () => activateTab(tabCards, cardsView));
  tabHistorico.addEventListener("click", () => {
    activateTab(tabHistorico, historicoView);
    loadFlashcardHistorico(historicoView, approvedStudents);
  });

  contentArea.appendChild(header);
  contentArea.appendChild(tabBar);
  contentArea.appendChild(cardsView);
  contentArea.appendChild(historicoView);

  await buildFlashcardsMainView(cardsView, approvedStudents);
}

async function buildFlashcardsMainView(container, approvedStudents) {
  container.innerHTML = '<div class="skeleton">Carregando flashcards...</div>';

  let cards;
  try {
    cards = await apiFetch("/flashcards");
  } catch (err) {
    container.innerHTML = "";
    showToast(err.message || "Não foi possível carregar os flashcards.");
    return;
  }

  container.innerHTML = "";

  const actionHeader = document.createElement("div");
  actionHeader.style.cssText = "display:flex;justify-content:flex-end;margin-bottom:12px;";
  const newDeckBtn = document.createElement("button");
  newDeckBtn.className = "btn btn-primary btn-sm";
  newDeckBtn.innerHTML = `${Icons.plus}<span>Novo Flashcard</span>`;
  newDeckBtn.addEventListener("click", () =>
    openFlashcardDeckModal(approvedStudents, () => renderFlashcards())
  );
  actionHeader.appendChild(newDeckBtn);
  container.appendChild(actionHeader);

  if (cards.length === 0) {
    renderStateBox(container, {
      icon: Icons.library,
      title: "Nenhum flashcard cadastrado ainda",
      text: "Crie o primeiro flashcard para que seus alunos possam começar a revisar.",
      actionLabel: "Novo Flashcard",
      onAction: () => openFlashcardDeckModal(approvedStudents, () => renderFlashcards()),
    });
  } else {
    // A lista de todos os flashcards fica só no Vocabulário do aluno
    // (abaixo) e no Histórico: editar e excluir cards é feito por lá.
    renderStateBox(container, {
      icon: Icons.library,
      title: "Flashcards em uso",
      text: "Para ver, editar ou excluir os flashcards já enviados, escolha o aluno em \"Vocabulário do aluno\" abaixo, ou veja a aba \"Histórico\".",
      actionLabel: "Novo Flashcard",
      onAction: () => openFlashcardDeckModal(approvedStudents, () => renderFlashcards()),
    });
  }

  renderStudentVocabularySection(container, approvedStudents);
}

// ---------------------------------------------------------------------------
// Vocabulário do aluno (status de revisão SM-2)
// ---------------------------------------------------------------------------

function renderStudentVocabularySection(container, approvedStudents) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "margin-top:36px;";

  const headerRow = document.createElement("div");
  headerRow.style.cssText = "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;";

  const titleBox = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = "Vocabulário do aluno";
  title.style.cssText = "font-size:16px;margin-bottom:4px;";
  titleBox.appendChild(title);

  const subtitle = document.createElement("p");
  subtitle.style.cssText = "font-size:13px;color:#666;margin-bottom:14px;";
  subtitle.textContent = "Veja as palavras enviadas a um aluno e quando serão revisadas.";
  titleBox.appendChild(subtitle);
  headerRow.appendChild(titleBox);

  const selectModeBtn = document.createElement("button");
  selectModeBtn.className = "btn btn-outline btn-sm";
  selectModeBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
  selectModeBtn.textContent = "Selecionar";
  headerRow.appendChild(selectModeBtn);
  wrap.appendChild(headerRow);

  const pickerRow = document.createElement("div");
  pickerRow.style.cssText = "display:flex;align-items:center;gap:12px;margin-bottom:16px;";
  const pickerLabel = document.createElement("label");
  pickerLabel.textContent = "Aluno:";
  pickerLabel.style.cssText = "font-weight:600;font-size:14px;";
  const select = document.createElement("select");
  select.style.cssText = "min-width:200px;";

  if (approvedStudents.length === 0) {
    const opt = document.createElement("option");
    opt.textContent = "Nenhum aluno aprovado";
    opt.disabled = true;
    select.appendChild(opt);
  } else {
    approvedStudents.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.name;
      select.appendChild(opt);
    });
  }
  pickerRow.appendChild(pickerLabel);
  pickerRow.appendChild(select);
  wrap.appendChild(pickerRow);

  // Barra de ação exibida no modo de seleção (some quando não há nada selecionado).
  const selectionBar = document.createElement("div");
  selectionBar.style.cssText = "display:none;align-items:center;gap:12px;margin-bottom:14px;";
  const selectionCount = document.createElement("span");
  selectionCount.style.cssText = "font-size:13px;color:#666;";
  const resendSelectedBtn = document.createElement("button");
  resendSelectedBtn.className = "btn btn-primary btn-sm";
  resendSelectedBtn.textContent = "Reenviar selecionados";
  resendSelectedBtn.disabled = true;
  selectionBar.appendChild(selectionCount);
  selectionBar.appendChild(resendSelectedBtn);
  wrap.appendChild(selectionBar);

  const vocabBox = document.createElement("div");
  wrap.appendChild(vocabBox);
  container.appendChild(wrap);

  if (approvedStudents.length === 0) {
    vocabBox.innerHTML = '<p style="color:#666;font-size:14px;">Nenhum aluno aprovado ainda.</p>';
    return;
  }

  // Estado de seleção: mantido aqui fora, por aluno selecionado no picker.
  const vocabState = { selectMode: false, selectedIds: new Set() };

  const updateSelectionBar = () => {
    const count = vocabState.selectedIds.size;
    selectionBar.style.display = vocabState.selectMode ? "flex" : "none";
    selectionCount.textContent = count === 0 ? "Nenhum flashcard selecionado" : `${count} flashcard${count === 1 ? "" : "s"} selecionado${count === 1 ? "" : "s"}`;
    resendSelectedBtn.disabled = count === 0;
  };

  selectModeBtn.addEventListener("click", () => {
    vocabState.selectMode = !vocabState.selectMode;
    vocabState.selectedIds.clear();
    selectModeBtn.textContent = vocabState.selectMode ? "Cancelar seleção" : "Selecionar";
    updateSelectionBar();
    loadStudentVocabulary(vocabBox, select.value, approvedStudents, vocabState, updateSelectionBar);
  });

  resendSelectedBtn.addEventListener("click", () => {
    if (vocabState.selectedIds.size === 0) return;
    openFlashcardResendModal(Array.from(vocabState.selectedIds), approvedStudents, select.value, () => {
      vocabState.selectMode = false;
      vocabState.selectedIds.clear();
      selectModeBtn.textContent = "Selecionar";
      updateSelectionBar();
      loadStudentVocabulary(vocabBox, select.value, approvedStudents, vocabState, updateSelectionBar);
    });
  });

  select.addEventListener("change", () => {
    vocabState.selectedIds.clear();
    updateSelectionBar();
    loadStudentVocabulary(vocabBox, select.value, approvedStudents, vocabState, updateSelectionBar);
  });

  updateSelectionBar();
  loadStudentVocabulary(vocabBox, select.value, approvedStudents, vocabState, updateSelectionBar);
}

async function loadStudentVocabulary(container, studentId, approvedStudents, vocabState, updateSelectionBar) {
  container.innerHTML = '<div class="skeleton">Carregando vocabulário...</div>';
  try {
    const items = await apiFetch(`/flashcards/vocabulary/${studentId}`);
    container.innerHTML = "";

    if (!items || items.length === 0) {
      container.innerHTML = '<p style="color:#666;font-size:14px;">Nenhum flashcard enviado para este aluno ainda.</p>';
      return;
    }

    const list = document.createElement("div");
    list.className = "list";

    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "list-row";

      if (vocabState && vocabState.selectMode) {
        const checkboxWrap = document.createElement("div");
        checkboxWrap.style.cssText = "display:flex;align-items:center;margin-right:10px;";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = vocabState.selectedIds.has(item.flashcard_id);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) vocabState.selectedIds.add(item.flashcard_id);
          else vocabState.selectedIds.delete(item.flashcard_id);
          updateSelectionBar();
        });
        checkboxWrap.appendChild(checkbox);
        row.appendChild(checkboxWrap);
      }

      const info = document.createElement("div");
      info.className = "info";
      const primary = document.createElement("p");
      primary.className = "primary";
      primary.textContent = item.front;
      info.appendChild(primary);
      const secondary = document.createElement("p");
      secondary.className = "secondary";
      secondary.textContent = item.back;
      info.appendChild(secondary);
      row.appendChild(info);

      const meta = document.createElement("div");
      meta.className = "meta";
      const status = document.createElement("span");
      status.className = `badge ${item.is_due ? "badge-warning" : "badge-success"}`;
      status.textContent = formatReviewStatus(item);
      meta.appendChild(status);

      if (!vocabState || !vocabState.selectMode) {
        const actions = document.createElement("div");
        actions.className = "row-actions";

        const editBtn = document.createElement("button");
        editBtn.className = "icon-btn";
        editBtn.title = "Editar";
        editBtn.innerHTML = Icons.edit;
        editBtn.addEventListener("click", async () => {
          // Pega o flashcard completo (com a lista de alunos atribuídos)
          // pra pré-preencher o modal de edição.
          let fullCard;
          try {
            const allCards = await apiFetch("/flashcards");
            fullCard = allCards.find((c) => c.id === item.flashcard_id);
          } catch (err) {
            showToast(err.message || "Não foi possível carregar o flashcard.");
            return;
          }
          if (!fullCard) {
            showToast("Flashcard não encontrado.");
            return;
          }
          openFlashcardModal(fullCard, approvedStudents, () =>
            loadStudentVocabulary(container, studentId, approvedStudents, vocabState, updateSelectionBar)
          );
        });
        actions.appendChild(editBtn);

        const deleteBtn = document.createElement("button");
        deleteBtn.className = "icon-btn danger";
        deleteBtn.title = "Excluir";
        deleteBtn.innerHTML = Icons.trash;
        deleteBtn.addEventListener("click", () =>
          deleteFlashcard(item.flashcard_id, () =>
            loadStudentVocabulary(container, studentId, approvedStudents, vocabState, updateSelectionBar)
          )
        );
        actions.appendChild(deleteBtn);

        meta.appendChild(actions);
      }

      row.appendChild(meta);

      list.appendChild(row);
    });

    container.appendChild(list);
  } catch (err) {
    container.innerHTML = `<p style="color:#861E19;font-size:14px;">Erro: ${err.message}</p>`;
  }
}

// ── Modal reenviar flashcards selecionados ─────────────────────────────────

function openFlashcardResendModal(flashcardIds, approvedStudents, currentStudentId, onDone) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div"); modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle = document.createElement("h2"); mTitle.textContent = "Reenviar flashcards"; mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove());
  mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const p = document.createElement("p"); p.style.cssText = "margin-bottom:12px;font-size:14px;color:#555;";
  p.innerHTML = `Reenviar <strong>${flashcardIds.length} flashcard${flashcardIds.length === 1 ? "" : "s"}</strong> para:`;
  modal.appendChild(p);

  const studentsBox = document.createElement("div");
  studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:200px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-bottom:12px;";
  const checkboxes = [];
  approvedStudents.forEach((s) => {
    const lbl = document.createElement("label");
    lbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = s.id;
    cb.checked = String(s.id) === String(currentStudentId);
    lbl.appendChild(cb);
    const sp = document.createElement("span"); sp.textContent = s.name; lbl.appendChild(sp);
    if (String(s.id) === String(currentStudentId)) {
      const curTag = document.createElement("span");
      curTag.style.cssText = "font-size:11px;color:#888;";
      curTag.textContent = "(já recebeu)";
      lbl.appendChild(curTag);
    }
    studentsBox.appendChild(lbl);
    checkboxes.push(cb);
  });
  modal.appendChild(studentsBox);

  const selAllBtn = document.createElement("button");
  selAllBtn.className = "btn btn-outline btn-sm"; selAllBtn.style.marginBottom = "16px"; selAllBtn.textContent = "Selecionar todos";
  selAllBtn.addEventListener("click", () => {
    const allChecked = checkboxes.every((c) => c.checked);
    checkboxes.forEach((c) => (c.checked = !allChecked));
    selAllBtn.textContent = allChecked ? "Selecionar todos" : "Desmarcar todos";
  });
  modal.appendChild(selAllBtn);

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;"; errBox.hidden = true;
  modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar";
  cancelBtn.addEventListener("click", () => overlay.remove());
  const confirmBtn = document.createElement("button"); confirmBtn.className = "btn btn-primary"; confirmBtn.textContent = "Reenviar";

  confirmBtn.addEventListener("click", async () => {
    errBox.hidden = true;
    const selectedIds = checkboxes.filter((c) => c.checked).map((c) => parseInt(c.value));
    if (selectedIds.length === 0) { errBox.textContent = "Selecione ao menos um aluno."; errBox.hidden = false; return; }
    confirmBtn.disabled = true; confirmBtn.textContent = "Reenviando...";
    try {
      await apiFetch("/flashcards/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flashcard_ids: flashcardIds, student_ids: selectedIds }),
      });
      overlay.remove();
      const names = approvedStudents.filter((s) => selectedIds.includes(s.id)).map((s) => s.name).join(", ");
      showToast(`Flashcards reenviados para: ${names}`);
      if (onDone) onDone();
    } catch (err) {
      errBox.textContent = err.message || "Erro ao reenviar."; errBox.hidden = false;
      confirmBtn.disabled = false; confirmBtn.textContent = "Reenviar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(confirmBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

function openFlashcardModal(existingCard, approvedStudents, onSaved) {
  const isEdit = !!existingCard;
  const handleSaved = onSaved || renderFlashcards;

  if (!approvedStudents || approvedStudents.length === 0) {
    showToast("Nenhum aluno aprovado para enviar flashcards.");
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });

  const modal = document.createElement("div");
  modal.className = "modal";

  const header = document.createElement("div");
  header.className = "modal-header";
  const h2 = document.createElement("h2");
  h2.textContent = isEdit ? "Editar Flashcard" : "Novo Flashcard";
  header.appendChild(h2);
  const closeBtn = document.createElement("button");
  closeBtn.className = "icon-btn";
  closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove());
  header.appendChild(closeBtn);
  modal.appendChild(header);

  const form = document.createElement("form");

  const existingStudentIds = new Set((existingCard?.students || []).map((s) => s.id));

  const studentsField = document.createElement("div");
  studentsField.className = "field";
  studentsField.innerHTML = '<label>Enviar para</label>';
  const studentsBox = document.createElement("div");
  studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:160px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-top:6px;";
  const studentCheckboxes = [];
  approvedStudents.forEach((s) => {
    const label = document.createElement("label");
    label.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = s.id;
    checkbox.checked = isEdit ? existingStudentIds.has(s.id) : false;
    label.appendChild(checkbox);
    const span = document.createElement("span");
    span.textContent = s.name;
    label.appendChild(span);
    studentsBox.appendChild(label);
    studentCheckboxes.push(checkbox);
  });
  studentsField.appendChild(studentsBox);
  form.appendChild(studentsField);

  const frontField = document.createElement("div");
  frontField.className = "field";
  frontField.innerHTML = '<label for="card-front">Frase em inglês</label>';
  const frontInput = document.createElement("input");
  frontInput.type = "text";
  frontInput.id = "card-front";
  frontInput.required = true;
  frontInput.placeholder = "Ex: Did they go?";
  frontInput.value = existingCard ? existingCard.front : "";
  frontField.appendChild(frontInput);
  form.appendChild(frontField);

  const backField = document.createElement("div");
  backField.className = "field";
  backField.innerHTML = '<label for="card-back">Tradução em português</label>';
  const backInput = document.createElement("input");
  backInput.type = "text";
  backInput.id = "card-back";
  backInput.required = true;
  backInput.placeholder = "Ex: Eles foram?";
  backInput.value = existingCard ? existingCard.back : "";
  backField.appendChild(backInput);
  form.appendChild(backField);

  const errorBox = document.createElement("p");
  errorBox.className = "form-error";
  errorBox.hidden = true;
  form.appendChild(errorBox);

  const actions = document.createElement("div");
  actions.className = "modal-actions";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn-outline";
  cancelBtn.textContent = "Cancelar";
  cancelBtn.addEventListener("click", () => overlay.remove());
  actions.appendChild(cancelBtn);

  const saveBtn = document.createElement("button");
  saveBtn.type = "submit";
  saveBtn.className = "btn btn-primary";
  saveBtn.textContent = isEdit ? "Salvar" : "Criar";
  actions.appendChild(saveBtn);

  form.appendChild(actions);
  modal.appendChild(form);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  frontInput.focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;

    const student_ids = studentCheckboxes
      .filter((c) => c.checked)
      .map((c) => parseInt(c.value));

    if (student_ids.length === 0) {
      errorBox.textContent = "Selecione ao menos um aluno.";
      errorBox.hidden = false;
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = "Salvando...";

    const payload = { front: frontInput.value.trim(), back: backInput.value.trim(), student_ids };

    try {
      if (isEdit) {
        await apiFetch(`/flashcards/${existingCard.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        showToast("Flashcard atualizado.");
      } else {
        await apiFetch("/flashcards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        showToast("Flashcard criado.");
      }
      overlay.remove();
      handleSaved();
    } catch (err) {
      errorBox.textContent = err.message || "Não foi possível salvar o flashcard.";
      errorBox.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? "Salvar" : "Criar";
    }
  });
}

async function deleteFlashcard(id, onDeleted) {
  const ok = window.confirm("Excluir este flashcard? Essa ação não pode ser desfeita.");
  if (!ok) return;

  try {
    await apiFetch(`/flashcards/${id}`, { method: "DELETE" });
    showToast("Flashcard excluído.");
    (onDeleted || renderFlashcards)();
  } catch (err) {
    showToast(err.message || "Não foi possível excluir o flashcard.");
  }
}

// ── Modal criar deck de flashcards (vários cards de uma vez) ────────────────
// Permite dar um título ao deck (ex: "Infinitivo x Gerúndio"), adicionar
// quantos cartões quiser ("adicionar mais") e enviar tudo de uma vez para
// os alunos selecionados. O deck vira um bloco no Histórico.

function openFlashcardDeckModal(approvedStudents, onDone) {
  if (!approvedStudents || approvedStudents.length === 0) {
    showToast("Nenhum aluno aprovado para enviar flashcards.");
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div");
  modal.className = "modal";

  const header = document.createElement("div");
  header.className = "modal-header";
  const h2 = document.createElement("h2");
  h2.textContent = "Novo Flashcard";
  header.appendChild(h2);
  const closeBtn = document.createElement("button");
  closeBtn.className = "icon-btn";
  closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove());
  header.appendChild(closeBtn);
  modal.appendChild(header);

  const form = document.createElement("form");

  // Título do deck
  const nameField = document.createElement("div");
  nameField.className = "field";
  nameField.style.marginBottom = "12px";
  nameField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Título do deck</label>';
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.required = true;
  nameInput.placeholder = "Ex: Infinitivo x Gerúndio";
  nameInput.style.cssText = "width:100%;margin-top:4px;";
  nameField.appendChild(nameInput);
  form.appendChild(nameField);

  // Alunos
  const studentsField = document.createElement("div");
  studentsField.className = "field";
  studentsField.style.marginBottom = "12px";
  studentsField.innerHTML = '<label>Enviar para</label>';
  const studentsBox = document.createElement("div");
  studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:150px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-top:6px;";
  const studentCheckboxes = [];
  approvedStudents.forEach((s) => {
    const label = document.createElement("label");
    label.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = s.id;
    label.appendChild(checkbox);
    const span = document.createElement("span");
    span.textContent = s.name;
    label.appendChild(span);
    studentsBox.appendChild(label);
    studentCheckboxes.push(checkbox);
  });
  studentsField.appendChild(studentsBox);
  const selAllBtn = document.createElement("button");
  selAllBtn.type = "button";
  selAllBtn.className = "btn btn-outline btn-sm";
  selAllBtn.style.cssText = "margin-top:8px;";
  selAllBtn.textContent = "Selecionar todos";
  selAllBtn.addEventListener("click", () => {
    const allChecked = studentCheckboxes.every((c) => c.checked);
    studentCheckboxes.forEach((c) => (c.checked = !allChecked));
    selAllBtn.textContent = allChecked ? "Selecionar todos" : "Desmarcar todos";
  });
  studentsField.appendChild(selAllBtn);
  form.appendChild(studentsField);

  // Cartões (front/back), dinâmico
  const cardsField = document.createElement("div");
  cardsField.style.marginBottom = "8px";
  const cardsLabel = document.createElement("label");
  cardsLabel.style.cssText = "font-size:13px;font-weight:600;color:#444;display:block;margin-bottom:6px;";
  cardsLabel.textContent = "Cartões";
  cardsField.appendChild(cardsLabel);
  const cardsList = document.createElement("div");
  cardsList.style.cssText = "display:flex;flex-direction:column;gap:8px;";
  cardsField.appendChild(cardsList);
  form.appendChild(cardsField);

  const rows = [];

  function addCardRow(front = "", back = "") {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;gap:8px;";
    const frontInput = document.createElement("input");
    frontInput.type = "text";
    frontInput.placeholder = "Frase em inglês";
    frontInput.value = front;
    frontInput.style.flex = "1";
    const backInput = document.createElement("input");
    backInput.type = "text";
    backInput.placeholder = "Tradução em português";
    backInput.value = back;
    backInput.style.flex = "1";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn";
    removeBtn.title = "Remover cartão";
    removeBtn.innerHTML = Icons.x;
    removeBtn.addEventListener("click", () => {
      if (rows.length <= 1) return; // sempre mantém pelo menos 1 cartão
      const idx = rows.indexOf(entry);
      if (idx !== -1) rows.splice(idx, 1);
      row.remove();
    });
    row.appendChild(frontInput);
    row.appendChild(backInput);
    row.appendChild(removeBtn);
    cardsList.appendChild(row);
    const entry = { frontInput, backInput };
    rows.push(entry);
  }

  addCardRow();

  const addRowBtn = document.createElement("button");
  addRowBtn.type = "button";
  addRowBtn.className = "btn btn-outline btn-sm";
  addRowBtn.style.cssText = "margin-top:10px;";
  addRowBtn.innerHTML = `${Icons.plus}<span>Adicionar mais um cartão</span>`;
  addRowBtn.addEventListener("click", () => addCardRow());
  form.appendChild(addRowBtn);

  const errorBox = document.createElement("p");
  errorBox.className = "form-error";
  errorBox.style.marginTop = "12px";
  errorBox.hidden = true;
  form.appendChild(errorBox);

  const actions = document.createElement("div");
  actions.className = "modal-actions";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn-outline";
  cancelBtn.textContent = "Cancelar";
  cancelBtn.addEventListener("click", () => overlay.remove());
  actions.appendChild(cancelBtn);
  const saveBtn = document.createElement("button");
  saveBtn.type = "submit";
  saveBtn.className = "btn btn-primary";
  saveBtn.textContent = "Criar e enviar";
  actions.appendChild(saveBtn);
  form.appendChild(actions);

  modal.appendChild(form);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  nameInput.focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;

    const name = nameInput.value.trim();
    if (!name) { errorBox.textContent = "Informe o título do deck."; errorBox.hidden = false; return; }

    const student_ids = studentCheckboxes.filter((c) => c.checked).map((c) => parseInt(c.value));
    if (student_ids.length === 0) { errorBox.textContent = "Selecione ao menos um aluno."; errorBox.hidden = false; return; }

    const cards = rows.map((r) => ({ front: r.frontInput.value.trim(), back: r.backInput.value.trim() }));
    if (cards.some((c) => !c.front || !c.back)) {
      errorBox.textContent = "Preencha a frase em inglês e a tradução de todos os cartões.";
      errorBox.hidden = false;
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = "Enviando...";

    try {
      await apiFetch("/flashcards/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, cards, student_ids }),
      });
      showToast(`Deck "${name}" criado e enviado.`);
      overlay.remove();
      (onDone || renderFlashcards)();
    } catch (err) {
      errorBox.textContent = err.message || "Não foi possível salvar o deck.";
      errorBox.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = "Criar e enviar";
    }
  });
}

// ── Histórico de decks de flashcards ─────────────────────────────────────────

async function loadFlashcardHistorico(container, approvedStudents) {
  container.innerHTML = '<div class="skeleton">Carregando histórico...</div>';

  let batches = [];
  try { batches = await apiFetch("/flashcards/batches"); }
  catch (err) { container.innerHTML = `<p style="color:#861E19;">Erro: ${err.message}</p>`; return; }

  container.innerHTML = "";

  if (batches.length === 0) {
    container.innerHTML = '<p style="color:#666;font-size:14px;padding:20px 0;">Nenhum deck enviado ainda.</p>';
    return;
  }

  const subtitle = document.createElement("p");
  subtitle.style.cssText = "font-size:13px;color:#666;margin-bottom:16px;";
  subtitle.textContent = "Cada bloco representa um deck de flashcards enviado de uma vez, com os alunos que o receberam. Você pode renomear, reenviar ou excluir o bloco, além de editar ou excluir cada flashcard.";
  container.appendChild(subtitle);

  const list = document.createElement("div");
  list.style.cssText = "display:flex;flex-direction:column;gap:14px;";

  batches.forEach((batch) => {
    const card = document.createElement("div");
    card.className = "card";
    card.style.cssText = "padding:18px 20px;";

    // ── Cabeçalho do bloco ────────────────────────────────────────────────
    const topRow = document.createElement("div");
    topRow.style.cssText = "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:10px;";

    const leftCol = document.createElement("div");
    leftCol.style.cssText = "display:flex;flex-direction:column;gap:4px;flex:1;min-width:0;";

    const nameRow = document.createElement("div");
    nameRow.style.cssText = "display:flex;align-items:center;gap:8px;";
    const nameSpan = document.createElement("strong");
    nameSpan.style.cssText = "font-size:15px;color:#1a1a1a;";
    nameSpan.textContent = batch.batch_name;
    const editNameBtn = document.createElement("button");
    editNameBtn.className = "icon-btn";
    editNameBtn.title = "Renomear deck";
    editNameBtn.innerHTML = Icons.edit;
    editNameBtn.addEventListener("click", () => openFlashcardBatchRenameModal(batch, nameSpan));
    nameRow.appendChild(nameSpan);
    nameRow.appendChild(editNameBtn);
    leftCol.appendChild(nameRow);

    const dateEl = document.createElement("span");
    dateEl.style.cssText = "font-size:12px;color:#888;";
    const d = new Date(batch.sent_at);
    dateEl.textContent = `Enviado em ${d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}`;
    leftCol.appendChild(dateEl);

    const studentsEl = document.createElement("span");
    studentsEl.style.cssText = "font-size:12px;color:#555;";
    studentsEl.textContent = "Para: " + (batch.students.length > 0 ? batch.students.map((s) => s.name).join(", ") : "—");
    leftCol.appendChild(studentsEl);

    topRow.appendChild(leftCol);

    const btnGroup = document.createElement("div");
    btnGroup.style.cssText = "display:flex;gap:8px;flex-shrink:0;";

    const resendBtn = document.createElement("button");
    resendBtn.className = "btn btn-outline btn-sm";
    resendBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
    resendBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:5px;"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9l20-7z"/></svg>Reenviar`;
    resendBtn.addEventListener("click", () => openFlashcardBatchResendModal(batch, approvedStudents));
    btnGroup.appendChild(resendBtn);

    const deleteBatchBtn = document.createElement("button");
    deleteBatchBtn.className = "icon-btn danger";
    deleteBatchBtn.title = "Excluir deck do histórico";
    deleteBatchBtn.innerHTML = Icons.trash;
    deleteBatchBtn.addEventListener("click", async () => {
      if (!window.confirm(`Excluir o deck "${batch.batch_name}" do histórico?\n\nOs flashcards já enviados continuam disponíveis para os alunos — apenas o registro do histórico é removido.`)) return;
      try {
        await apiFetch(`/flashcards/batches/${batch.batch_id}`, { method: "DELETE" });
        showToast("Deck excluído do histórico.");
        card.style.transition = "opacity 0.2s";
        card.style.opacity = "0";
        setTimeout(() => {
          card.remove();
          if (list.children.length === 0) {
            container.innerHTML = '<p style="color:#666;font-size:14px;padding:20px 0;">Nenhum deck enviado ainda.</p>';
          }
        }, 200);
      } catch (err) {
        showToast(err.message || "Erro ao excluir deck.");
      }
    });
    btnGroup.appendChild(deleteBatchBtn);

    topRow.appendChild(btnGroup);
    card.appendChild(topRow);

    const divider = document.createElement("div");
    divider.style.cssText = "height:1px;background:#f0f0f0;margin-bottom:10px;";
    card.appendChild(divider);

    // ── Lista de flashcards do deck ─────────────────────────────────────────
    const cardList = document.createElement("div");
    cardList.style.cssText = "display:flex;flex-direction:column;gap:6px;";

    batch.cards.forEach((fc) => {
      const fcRow = document.createElement("div");
      fcRow.style.cssText = "display:flex;align-items:center;gap:10px;padding:8px 12px;background:#fafafa;border-radius:8px;border:1px solid #f0f0f0;";

      const typeIcon = document.createElement("span");
      typeIcon.style.cssText = "display:flex;align-items:center;flex-shrink:0;";
      typeIcon.innerHTML = Icons.library.replace('<svg ', '<svg style="width:14px;height:14px;flex-shrink:0;stroke:#861E19;" ');
      fcRow.appendChild(typeIcon);

      const textWrap = document.createElement("div");
      textWrap.style.cssText = "display:flex;flex-direction:column;gap:1px;flex:1;min-width:0;";
      const fcFront = document.createElement("span");
      fcFront.style.cssText = "font-size:13px;font-weight:700;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      fcFront.textContent = fc.front;
      fcFront.title = fc.front;
      const fcBack = document.createElement("span");
      fcBack.style.cssText = "font-size:12px;color:#666;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      fcBack.textContent = fc.back;
      fcBack.title = fc.back;
      textWrap.appendChild(fcFront);
      textWrap.appendChild(fcBack);
      fcRow.appendChild(textWrap);

      const fcActions = document.createElement("div");
      fcActions.style.cssText = "display:flex;gap:4px;flex-shrink:0;";

      const editBtn = document.createElement("button");
      editBtn.className = "icon-btn";
      editBtn.title = "Editar flashcard";
      editBtn.innerHTML = Icons.edit;
      editBtn.addEventListener("click", async () => {
        let fullCard;
        try {
          const allCards = await apiFetch("/flashcards");
          fullCard = allCards.find((c) => c.id === fc.id);
        } catch (err) {
          showToast(err.message || "Não foi possível carregar o flashcard.");
          return;
        }
        if (!fullCard) { showToast("Flashcard não encontrado."); return; }
        openFlashcardModal(fullCard, approvedStudents, () => {
          fc.front = fullCard.front; fc.back = fullCard.back;
          loadFlashcardHistorico(container, approvedStudents);
        });
      });
      fcActions.appendChild(editBtn);

      const deleteBtn = document.createElement("button");
      deleteBtn.className = "icon-btn danger";
      deleteBtn.title = "Excluir flashcard";
      deleteBtn.innerHTML = Icons.trash;
      deleteBtn.addEventListener("click", async () => {
        if (!window.confirm(`Excluir o flashcard "${fc.front}" definitivamente?\n\nIsso remove o flashcard e todo o progresso de revisão relacionado a ele.`)) return;
        try {
          await apiFetch(`/flashcards/${fc.id}`, { method: "DELETE" });
          showToast("Flashcard excluído.");
          fcRow.style.transition = "opacity 0.2s";
          fcRow.style.opacity = "0";
          setTimeout(() => fcRow.remove(), 200);
        } catch (err) {
          showToast(err.message || "Erro ao excluir flashcard.");
        }
      });
      fcActions.appendChild(deleteBtn);

      fcRow.appendChild(fcActions);
      cardList.appendChild(fcRow);
    });

    card.appendChild(cardList);
    list.appendChild(card);
  });

  container.appendChild(list);
}

// ── Modal renomear deck ──────────────────────────────────────────────────────

function openFlashcardBatchRenameModal(batch, nameSpan) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div"); modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle = document.createElement("h2"); mTitle.textContent = "Renomear deck"; mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x; closeBtn.addEventListener("click", () => overlay.remove()); mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const field = document.createElement("div"); field.className = "field";
  field.innerHTML = '<label>Novo nome</label>';
  const nameInput = document.createElement("input"); nameInput.type = "text"; nameInput.value = batch.batch_name; nameInput.style.cssText = "width:100%;margin-top:6px;";
  field.appendChild(nameInput); modal.appendChild(field);

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;margin-top:8px;"; errBox.hidden = true; modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar"; cancelBtn.addEventListener("click", () => overlay.remove());
  const saveBtn = document.createElement("button"); saveBtn.className = "btn btn-primary"; saveBtn.textContent = "Salvar";

  saveBtn.addEventListener("click", async () => {
    const newName = nameInput.value.trim();
    if (!newName) { errBox.textContent = "Informe um nome."; errBox.hidden = false; return; }
    saveBtn.disabled = true; saveBtn.textContent = "Salvando...";
    try {
      await apiFetch(`/flashcards/batches/${batch.batch_id}/rename`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: newName }) });
      batch.batch_name = newName;
      nameSpan.textContent = newName;
      overlay.remove();
      showToast("Deck renomeado.");
    } catch (err) {
      errBox.textContent = err.message || "Erro ao renomear."; errBox.hidden = false;
      saveBtn.disabled = false; saveBtn.textContent = "Salvar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(saveBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  nameInput.focus(); nameInput.select();
}

// ── Modal reenviar deck ──────────────────────────────────────────────────────

function openFlashcardBatchResendModal(batch, approvedStudents) {
  if (!approvedStudents || approvedStudents.length === 0) {
    showToast("Nenhum aluno aprovado encontrado.");
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div"); modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle = document.createElement("h2"); mTitle.textContent = "Reenviar flashcards"; mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x; closeBtn.addEventListener("click", () => overlay.remove()); mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const p = document.createElement("p"); p.style.cssText = "margin-bottom:12px;font-size:14px;color:#555;";
  p.innerHTML = `Reenviar <strong>${batch.cards.length} flashcard(s)</strong> do deck <em>"${batch.batch_name}"</em> para:`;
  modal.appendChild(p);

  const studentsBox = document.createElement("div");
  studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:200px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-bottom:12px;";
  const checkboxes = [];
  const prevStudentIds = new Set(batch.students.map((s) => s.id));
  approvedStudents.forEach((s) => {
    const lbl = document.createElement("label");
    lbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.value = s.id;
    lbl.appendChild(cb);
    const sp = document.createElement("span"); sp.textContent = s.name; lbl.appendChild(sp);
    if (prevStudentIds.has(s.id)) {
      const prevTag = document.createElement("span");
      prevTag.style.cssText = "font-size:11px;color:#888;";
      prevTag.textContent = "(já recebeu)";
      lbl.appendChild(prevTag);
    }
    studentsBox.appendChild(lbl);
    checkboxes.push(cb);
  });
  modal.appendChild(studentsBox);

  const selAllBtn = document.createElement("button");
  selAllBtn.className = "btn btn-outline btn-sm"; selAllBtn.style.marginBottom = "16px"; selAllBtn.textContent = "Selecionar todos";
  selAllBtn.addEventListener("click", () => {
    const allChecked = checkboxes.every((c) => c.checked);
    checkboxes.forEach((c) => (c.checked = !allChecked));
    selAllBtn.textContent = allChecked ? "Selecionar todos" : "Desmarcar todos";
  });
  modal.appendChild(selAllBtn);

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;"; errBox.hidden = true; modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar"; cancelBtn.addEventListener("click", () => overlay.remove());
  const confirmBtn = document.createElement("button"); confirmBtn.className = "btn btn-primary"; confirmBtn.textContent = "Reenviar";

  confirmBtn.addEventListener("click", async () => {
    errBox.hidden = true;
    const selectedIds = checkboxes.filter((c) => c.checked).map((c) => parseInt(c.value));
    if (selectedIds.length === 0) { errBox.textContent = "Selecione ao menos um aluno."; errBox.hidden = false; return; }
    confirmBtn.disabled = true; confirmBtn.textContent = "Reenviando...";
    try {
      await apiFetch(`/flashcards/batches/${batch.batch_id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_ids: selectedIds }),
      });
      overlay.remove();
      const names = approvedStudents.filter((s) => selectedIds.includes(s.id)).map((s) => s.name).join(", ");
      showToast(`Flashcards reenviados para: ${names}`);
    } catch (err) {
      errBox.textContent = err.message || "Erro ao reenviar."; errBox.hidden = false;
      confirmBtn.disabled = false; confirmBtn.textContent = "Reenviar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(confirmBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

// ---------------------------------------------------------------------------
// Read and Listen (textos)
// ---------------------------------------------------------------------------

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

function excerptOf(text, maxLen = 110) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen).trimEnd() + "…";
}

async function renderTextos() {
  renderLoading();

  let texts, allStudents;
  try {
    // Só alunos do curso normal — mesmos motivos do renderFlashcards() acima.
    [texts, allStudents] = await Promise.all([
      apiFetch("/texts"),
      apiFetch("/admin/students?access_type=padrao"),
    ]);
  } catch (err) {
    showToast(err.message || "Não foi possível carregar os textos.");
    return;
  }
  const approvedStudents = allStudents.filter((s) => s.is_approved);

  contentArea.innerHTML = "";
  contentArea.appendChild(
    renderSectionHeader({
      title: "Read and Listen",
      subtitle: "Crie textos em inglês para seus alunos lerem e ouvirem.",
      actionLabel: "Novo Texto",
      onAction: () => openTextoModal(null, approvedStudents),
    })
  );

  if (texts.length === 0) {
    renderStateBox(contentArea, {
      icon: Icons.bookOpen,
      title: "Nenhum texto cadastrado ainda",
      text: "Crie o primeiro texto para que seus alunos possam praticar leitura e escuta.",
      actionLabel: "Novo Texto",
      onAction: () => openTextoModal(null, approvedStudents),
    });
    return;
  }

  const list = document.createElement("div");
  list.className = "list";

  texts.forEach((text) => {
    const row = document.createElement("div");
    row.className = "list-row";

    const info = document.createElement("div");
    info.className = "info";
    const primary = document.createElement("p");
    primary.className = "primary";
    primary.textContent = text.title;
    info.appendChild(primary);
    const secondary = document.createElement("p");
    secondary.className = "secondary";
    secondary.textContent = excerptOf(text.content);
    info.appendChild(secondary);
    row.appendChild(info);

    const meta = document.createElement("div");
    meta.className = "meta";

    const levelBadge = document.createElement("span");
    levelBadge.className = "level-badge";
    levelBadge.textContent = text.level;
    meta.appendChild(levelBadge);

    const date = document.createElement("span");
    date.className = "date";
    date.textContent = formatDate(text.created_at);
    meta.appendChild(date);

    const actions = document.createElement("div");
    actions.className = "row-actions";

    const editBtn = document.createElement("button");
    editBtn.className = "icon-btn";
    editBtn.title = "Editar";
    editBtn.innerHTML = Icons.edit;
    editBtn.addEventListener("click", () => openTextoModal(text, approvedStudents));
    actions.appendChild(editBtn);

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "icon-btn danger";
    deleteBtn.title = "Excluir";
    deleteBtn.innerHTML = Icons.trash;
    deleteBtn.addEventListener("click", () => deleteTexto(text.id));
    actions.appendChild(deleteBtn);

    meta.appendChild(actions);
    row.appendChild(meta);
    list.appendChild(row);
  });

  contentArea.appendChild(list);
}

function openTextoModal(existingText, approvedStudents = []) {
  const isEdit = !!existingText;

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });

  const modal = document.createElement("div");
  modal.className = "modal";

  const header = document.createElement("div");
  header.className = "modal-header";
  const h2 = document.createElement("h2");
  h2.textContent = isEdit ? "Editar Texto" : "Novo Texto";
  header.appendChild(h2);
  const closeBtn = document.createElement("button");
  closeBtn.className = "icon-btn";
  closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove());
  header.appendChild(closeBtn);
  modal.appendChild(header);

  const form = document.createElement("form");

  const titleField = document.createElement("div");
  titleField.className = "field";
  titleField.innerHTML = '<label for="text-title">Título</label>';
  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.id = "text-title";
  titleInput.required = true;
  titleInput.placeholder = "Ex: A Day at the Park";
  titleInput.value = existingText ? existingText.title : "";
  titleField.appendChild(titleInput);
  form.appendChild(titleField);

  const levelField = document.createElement("div");
  levelField.className = "field";
  levelField.innerHTML = '<label for="text-level">Nível</label>';
  const levelSelect = document.createElement("select");
  levelSelect.id = "text-level";
  levelSelect.required = true;
  CEFR_LEVELS.forEach((lvl) => {
    const opt = document.createElement("option");
    opt.value = lvl;
    opt.textContent = lvl;
    levelSelect.appendChild(opt);
  });
  levelSelect.value = existingText ? existingText.level : "A1";
  levelField.appendChild(levelSelect);
  form.appendChild(levelField);

  const contentField = document.createElement("div");
  contentField.className = "field";
  contentField.innerHTML = '<label for="text-content">Texto em inglês</label>';
  const contentInput = document.createElement("textarea");
  contentInput.id = "text-content";
  contentInput.required = true;
  contentInput.rows = 6;
  contentInput.placeholder = "Cole ou digite o texto em inglês aqui...";
  contentInput.value = existingText ? existingText.content : "";
  contentField.appendChild(contentInput);
  form.appendChild(contentField);


  // ---------- Alunos (multi-select) ----------
  const studentsField = document.createElement("div");
  studentsField.className = "field";
  studentsField.innerHTML = "<label>Enviar para</label>";

  if (approvedStudents.length === 0) {
    const noStudents = document.createElement("p");
    noStudents.style.cssText = "font-size:13px;color:var(--text-secondary);margin-top:4px;";
    noStudents.textContent = "Nenhum aluno aprovado ainda.";
    studentsField.appendChild(noStudents);
  } else {
    const studentsBox = document.createElement("div");
    studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:160px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-top:6px;";

    const existingStudentIds = new Set((existingText?.students || []).map((s) => s.id));

    approvedStudents.forEach((student) => {
      const label = document.createElement("label");
      label.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = student.id;
      checkbox.checked = existingStudentIds.has(student.id);
      label.appendChild(checkbox);
      label.appendChild(document.createTextNode(student.name));
      studentsBox.appendChild(label);
    });

    studentsField.appendChild(studentsBox);
  }
  form.appendChild(studentsField);

  const errorBox = document.createElement("p");
  errorBox.className = "form-error";
  errorBox.hidden = true;
  form.appendChild(errorBox);

  const actions = document.createElement("div");
  actions.className = "modal-actions";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn-outline";
  cancelBtn.textContent = "Cancelar";
  cancelBtn.addEventListener("click", () => overlay.remove());
  actions.appendChild(cancelBtn);

  const saveBtn = document.createElement("button");
  saveBtn.type = "submit";
  saveBtn.className = "btn btn-primary";
  saveBtn.textContent = isEdit ? "Salvar" : "Criar";
  actions.appendChild(saveBtn);

  form.appendChild(actions);
  modal.appendChild(form);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  titleInput.focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Salvando...";

    const checkedIds = approvedStudents.length > 0
      ? Array.from(studentsField.querySelectorAll("input[type=checkbox]:checked")).map((cb) => Number(cb.value))
      : [];

    const payload = {
      title: titleInput.value.trim(),
      level: levelSelect.value,
      content: contentInput.value.trim(),
      translation: null,
      student_ids: checkedIds,
    };

    try {
      if (isEdit) {
        await apiFetch(`/texts/${existingText.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        showToast("Texto atualizado.");
      } else {
        await apiFetch("/texts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        showToast("Texto criado.");
      }
      overlay.remove();
      renderTextos();
    } catch (err) {
      errorBox.textContent = err.message || "Não foi possível salvar o texto.";
      errorBox.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? "Salvar" : "Criar";
    }
  });
}

async function deleteTexto(id) {
  const ok = window.confirm("Excluir este texto? Essa ação não pode ser desfeita.");
  if (!ok) return;

  try {
    await apiFetch(`/texts/${id}`, { method: "DELETE" });
    showToast("Texto excluído.");
    renderTextos();
  } catch (err) {
    showToast(err.message || "Não foi possível excluir o texto.");
  }
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------

async function init() {
  if (!Auth.isLoggedIn()) {
    window.location.href = "login.html";
    return;
  }

  let user;
  try {
    user = await fetchCurrentUser();
  } catch (err) {
    Auth.clear();
    window.location.href = "login.html";
    return;
  }

  if (user.role !== "professor") {
    window.location.href = "revisar.html";
    return;
  }

  professorNameEl.textContent = user.name;
  renderFlashcards();
}

init();

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// EXERCÍCIOS
// ---------------------------------------------------------------------------

// Exercícios pendentes criados nesta sessão (aguardando envio ao aluno)
let pendingExercises = [];

async function renderExercicios() {
  contentArea.innerHTML = "";

  // Header
  const header = renderSectionHeader({
    title: "Exercises",
    subtitle: "Crie exercícios de preencher a lacuna e escolha de palavras.",
  });

  // Tab bar
  const tabBar = document.createElement("div");
  tabBar.className = "tab-bar";
  tabBar.style.cssText = "display:flex;gap:8px;margin-bottom:20px;";
  const tabEx     = document.createElement("button");
  tabEx.className  = "btn btn-primary btn-sm";
  tabEx.textContent = "Adicionar exercícios";
  const tabSub    = document.createElement("button");
  tabSub.className = "btn btn-outline btn-sm";
  tabSub.textContent = "Submissões";
  const tabAlunos = document.createElement("button");
  tabAlunos.className = "btn btn-outline btn-sm";
  tabAlunos.textContent = "Exercícios dos Alunos";
  const tabHistorico = document.createElement("button");
  tabHistorico.className = "btn btn-outline btn-sm";
  tabHistorico.textContent = "Histórico";
  tabBar.appendChild(tabEx);
  tabBar.appendChild(tabSub);
  tabBar.appendChild(tabAlunos);
  tabBar.appendChild(tabHistorico);

  const exView        = document.createElement("div");
  const subView       = document.createElement("div");
  subView.hidden      = true;
  const alunosView    = document.createElement("div");
  alunosView.hidden   = true;
  const historicoView = document.createElement("div");
  historicoView.hidden = true;

  function activateTab(activeBtn, activeView) {
    [tabEx, tabSub, tabAlunos, tabHistorico].forEach(b => b.className = "btn btn-outline btn-sm");
    activeBtn.className = "btn btn-primary btn-sm";
    [exView, subView, alunosView, historicoView].forEach(v => v.hidden = true);
    activeView.hidden = false;
  }

  tabEx.addEventListener("click",        () => activateTab(tabEx, exView));
  tabSub.addEventListener("click",       () => { activateTab(tabSub, subView);     loadSubmissoes(subView); });
  tabAlunos.addEventListener("click",    () => { activateTab(tabAlunos, alunosView); loadStudentExerciseProgress(alunosView); });
  tabHistorico.addEventListener("click", () => { activateTab(tabHistorico, historicoView); loadHistorico(historicoView); });

  contentArea.appendChild(header);
  contentArea.appendChild(tabBar);
  contentArea.appendChild(exView);
  contentArea.appendChild(subView);
  contentArea.appendChild(alunosView);
  contentArea.appendChild(historicoView);

  buildExerciciosView(exView);
}

function buildExerciciosView(container) {
  // ---- Form card ----
  const formCard = document.createElement("div");
  formCard.className = "card";
  formCard.style.cssText = "padding:24px;margin-bottom:20px;";

  const formTitle = document.createElement("h3");
  formTitle.textContent = "Adicionar exercícios";
  formTitle.style.marginBottom = "16px";
  formCard.appendChild(formTitle);

  // ---- Seletor de grupo de exercícios (grupos do Histórico) ----
  const groupRow = document.createElement("div");
  groupRow.style.cssText = "margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid var(--border);";
  const groupLabel = document.createElement("label");
  groupLabel.style.cssText = "font-size:13px;font-weight:600;color:#444;display:block;margin-bottom:4px;";
  groupLabel.textContent = "Grupo de exercícios";
  const groupSelect = document.createElement("select");
  groupSelect.style.cssText = "width:100%;";
  groupSelect.innerHTML = '<option value="">Novo grupo (enviar direto para alunos)</option>';
  const groupHint = document.createElement("p");
  groupHint.style.cssText = "font-size:12px;color:#888;margin:6px 0 0;";
  groupHint.textContent = "Escolha um grupo do Histórico para adicionar os exercícios a ele. Depois é só reenviar o grupo para outros alunos.";
  groupRow.appendChild(groupLabel); groupRow.appendChild(groupSelect); groupRow.appendChild(groupHint);
  formCard.appendChild(groupRow);

  // batch_id mais recente de cada nome de grupo
  let groupsByName = new Map();
  apiFetch("/exercises/batches").then(batches => {
    groupsByName = new Map();
    batches.forEach(b => { if (!groupsByName.has(b.batch_name)) groupsByName.set(b.batch_name, b); }); // lista já vem do mais recente
    groupsByName.forEach((b, name) => {
      const opt = document.createElement("option");
      opt.value = String(b.batch_id);
      opt.textContent = `${name} (${b.exercises.length} exercício${b.exercises.length === 1 ? "" : "s"})`;
      groupSelect.appendChild(opt);
    });
    if (selectedGroupId) groupSelect.value = String(selectedGroupId);
    if (groupSelect.value !== String(selectedGroupId || "")) selectedGroupId = null;
    renderPendingList();
  }).catch(() => { /* sem histórico: segue só com "Novo grupo" */ });

  let selectedGroupId = null;
  function selectedGroupName() {
    const opt = groupSelect.options[groupSelect.selectedIndex];
    return opt && groupSelect.value ? opt.textContent.replace(/ \(\d+ exercícios?\)$/, "") : "";
  }
  groupSelect.addEventListener("change", () => {
    selectedGroupId = groupSelect.value ? parseInt(groupSelect.value) : null;
    // sugere o nome do grupo como título (ex.: 01-verbs) se o campo estiver vazio
    if (selectedGroupId && !titleInput.value.trim()) titleInput.value = selectedGroupName();
    renderPendingList();
  });

  // Type selector
  const typeRow = document.createElement("div");
  typeRow.style.cssText = "display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap;";
  const typeFill  = document.createElement("button");
  typeFill.className  = "btn btn-primary btn-sm";
  typeFill.textContent = "Preencher lacuna";
  const typeWord  = document.createElement("button");
  typeWord.className  = "btn btn-outline btn-sm";
  typeWord.textContent = "Listening (TTS)";
  const typeSpeak = document.createElement("button");
  typeSpeak.className = "btn btn-outline btn-sm";
  typeSpeak.textContent = "Falar (Whisper)";
  const typeTranslate = document.createElement("button");
  typeTranslate.className = "btn btn-outline btn-sm";
  typeTranslate.textContent = "Traduzir (PT → EN)";
  typeRow.appendChild(typeFill);
  typeRow.appendChild(typeWord);
  typeRow.appendChild(typeSpeak);
  typeRow.appendChild(typeTranslate);
  formCard.appendChild(typeRow);

  let currentType = "fill_blank";
  function setActiveTypeButton(btn) {
    [typeFill, typeWord, typeSpeak, typeTranslate].forEach(b => {
      b.className = b === btn ? "btn btn-primary btn-sm" : "btn btn-outline btn-sm";
    });
  }
  typeFill.addEventListener("click",  () => { currentType = "fill_blank";  setActiveTypeButton(typeFill);      fillFields.hidden = false; wordFields.hidden = true;  speakFields.hidden = true;  translateFields.hidden = true; });
  typeWord.addEventListener("click",  () => { currentType = "word_choice"; setActiveTypeButton(typeWord);      fillFields.hidden = true;  wordFields.hidden = false; speakFields.hidden = true;  translateFields.hidden = true; });
  typeSpeak.addEventListener("click", () => { currentType = "speaking";    setActiveTypeButton(typeSpeak);     fillFields.hidden = true;  wordFields.hidden = true;  speakFields.hidden = false; translateFields.hidden = true; });
  typeTranslate.addEventListener("click", () => { currentType = "translate"; setActiveTypeButton(typeTranslate); fillFields.hidden = true; wordFields.hidden = true; speakFields.hidden = true; translateFields.hidden = false; });

  // Title field
  const titleField = document.createElement("div");
  titleField.className = "field";
  titleField.style.marginBottom = "12px";
  titleField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Título</label>';
  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.placeholder = "Ex: Past simple #1";
  titleInput.style.cssText = "width:100%;margin-top:4px;";
  titleField.appendChild(titleInput);
  formCard.appendChild(titleField);

  // ---- Fill blank fields ----
  const fillFields = document.createElement("div");
  const sentenceRow = document.createElement("div");
  sentenceRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:6px;";
  const part1Input  = document.createElement("input"); part1Input.type = "text"; part1Input.placeholder = "Frase (parte 1)"; part1Input.style.flex = "1";
  const blankInput  = document.createElement("input"); blankInput.type = "text"; blankInput.placeholder = "resposta"; blankInput.autocomplete = "off";
  blankInput.title = "Esta é a lacuna: digite aqui a resposta correta.";
  blankInput.style.cssText = "width:110px;flex:0 0 110px;text-align:center;border:2px solid #861E19;border-radius:8px;color:#861E19;font-weight:700;background:#fff5f5;";
  const part2Input  = document.createElement("input"); part2Input.type = "text"; part2Input.placeholder = "Resto da frase"; part2Input.style.flex = "1";
  sentenceRow.appendChild(part1Input); sentenceRow.appendChild(blankInput); sentenceRow.appendChild(part2Input);
  fillFields.appendChild(sentenceRow);
  const blankHint = document.createElement("p");
  blankHint.style.cssText = "font-size:12px;color:#888;margin:0 0 12px;";
  blankHint.textContent = "O campo em vermelho é a lacuna: o que você digitar nele é a resposta correta do exercício.";
  fillFields.appendChild(blankHint);
  const fillTrans = document.createElement("div"); fillTrans.style.marginBottom = "12px";
  fillTrans.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Tradução (dica para o aluno — opcional)</label>';
  const fillTransInput = document.createElement("input"); fillTransInput.type = "text"; fillTransInput.placeholder = "Ex: ontem eu ___ na academia"; fillTransInput.style.cssText = "width:100%;margin-top:4px;";
  fillTrans.appendChild(fillTransInput); fillFields.appendChild(fillTrans);
  formCard.appendChild(fillFields);

  // ---- Listening (TTS) fields ----
  const wordFields = document.createElement("div"); wordFields.hidden = true;
  const wordSentence = document.createElement("div"); wordSentence.style.marginBottom = "12px";
  wordSentence.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Frase em inglês (o aluno vai escutar)</label>';
  const wordSentenceInput = document.createElement("input"); wordSentenceInput.type = "text"; wordSentenceInput.placeholder = "Ex: She goes to work every day."; wordSentenceInput.style.cssText = "width:100%;margin-top:4px;";
  wordSentence.appendChild(wordSentenceInput);
  const playTestBtn = document.createElement("button"); playTestBtn.type = "button"; playTestBtn.className = "icon-btn"; playTestBtn.title = "Ouvir"; playTestBtn.style.cssText = "margin-top:6px;"; playTestBtn.innerHTML = Icons.volume || "🔊";
  playTestBtn.addEventListener("click", async () => {
    const text = wordSentenceInput.value.trim(); if (!text) return;
    try { const blob = await apiFetchBlob(`/tts/speak?text=${encodeURIComponent(text)}`); new Audio(URL.createObjectURL(blob)).play(); } catch { showToast("Erro ao gerar áudio."); }
  });
  wordSentence.appendChild(playTestBtn); wordFields.appendChild(wordSentence);
  const wordAns = document.createElement("div"); wordAns.style.marginBottom = "12px";
  formCard.appendChild(wordFields);

  // ---- Speaking (Whisper) fields ----
  const speakFields = document.createElement("div"); speakFields.hidden = true;
  const speakPt = document.createElement("div"); speakPt.style.marginBottom = "12px";
  speakPt.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Frase em português (o aluno vai ler)</label>';
  const speakPtInput = document.createElement("input"); speakPtInput.type = "text"; speakPtInput.placeholder = "Ex: Eu gostaria de viajar para o exterior um dia."; speakPtInput.style.cssText = "width:100%;margin-top:4px;";
  speakPt.appendChild(speakPtInput); speakFields.appendChild(speakPt);
  const speakEn = document.createElement("div"); speakEn.style.marginBottom = "12px";
  speakEn.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Tradução em inglês (o aluno vai falar isso)</label>';
  const speakEnInput = document.createElement("input"); speakEnInput.type = "text"; speakEnInput.placeholder = "Ex: I would like to travel abroad someday."; speakEnInput.style.cssText = "width:100%;margin-top:4px;";
  speakEn.appendChild(speakEnInput); speakFields.appendChild(speakEn);
  const speakHint = document.createElement("p"); speakHint.style.cssText = "font-size:12px;color:#888;margin:0 0 4px;";
  speakHint.textContent = "O aluno vai ler a frase em português e falar a frase em inglês no microfone. O Whisper transcreve a fala e compara com a tradução em inglês.";
  speakFields.appendChild(speakHint);
  formCard.appendChild(speakFields);

  // ---- Translate (PT → EN, corrigido pela IA) fields ----
  const translateFields = document.createElement("div"); translateFields.hidden = true;
  const translatePt = document.createElement("div"); translatePt.style.marginBottom = "12px";
  translatePt.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Frase em português (o aluno vai traduzir)</label>';
  const translatePtInput = document.createElement("input"); translatePtInput.type = "text"; translatePtInput.placeholder = "Ex: Eu preciso terminar meu trabalho até amanhã."; translatePtInput.style.cssText = "width:100%;margin-top:4px;";
  translatePt.appendChild(translatePtInput); translateFields.appendChild(translatePt);
  const translateEn = document.createElement("div"); translateEn.style.marginBottom = "12px";
  translateEn.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Resposta esperada em inglês</label>';
  const translateEnInput = document.createElement("input"); translateEnInput.type = "text"; translateEnInput.placeholder = "Ex: I need to finish my work by tomorrow."; translateEnInput.style.cssText = "width:100%;margin-top:4px;";
  translateEn.appendChild(translateEnInput); translateFields.appendChild(translateEn);
  const translateTip = document.createElement("div"); translateTip.style.marginBottom = "12px";
  translateTip.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Dica para o aluno (opcional)</label>';
  const translateTipInput = document.createElement("input"); translateTipInput.type = "text"; translateTipInput.placeholder = "Ex: Use o sufixo one."; translateTipInput.style.cssText = "width:100%;margin-top:4px;";
  translateTip.appendChild(translateTipInput); translateFields.appendChild(translateTip);
  const translateHint = document.createElement("p"); translateHint.style.cssText = "font-size:12px;color:#888;margin:0 0 4px;";
  translateHint.textContent = "O aluno vai ler a frase em português e digitar a tradução em inglês. A resposta é corrigida pela IA, que aceita paráfrases e sinônimos com o mesmo sentido.";
  translateFields.appendChild(translateHint);
  formCard.appendChild(translateFields);

  const errorBox = document.createElement("p");
  errorBox.style.cssText = "color:#861E19;font-size:13px;";
  errorBox.hidden = true;
  formCard.appendChild(errorBox);

  const addBtn = document.createElement("button");
  addBtn.className = "btn btn-primary";
  addBtn.innerHTML = `${Icons.plus}<span>Adicionar exercício</span>`;
  addBtn.addEventListener("click", async () => {
    errorBox.hidden = true;
    const title = titleInput.value.trim();
    if (!title) { errorBox.textContent = "Informe o título."; errorBox.hidden = false; return; }

    let payload;
    if (currentType === "fill_blank") {
      const p1 = part1Input.value.trim(), p2 = part2Input.value.trim(), ans = blankInput.value.trim();
      if (!ans) { errorBox.textContent = "Preencha a lacuna em vermelho com a resposta correta."; errorBox.hidden = false; blankInput.focus(); return; }
      payload = { title, type: "fill_blank", part1: p1, part2: p2, prompt: `${p1} ___ ${p2}`.trim(), correct_answer: ans, translation: fillTransInput.value.trim() || null, word_choices: null };
    } else if (currentType === "word_choice") {
      const sentence = wordSentenceInput.value.trim();
      if (!sentence) { errorBox.textContent = "Informe a frase em inglês."; errorBox.hidden = false; return; }
      payload = { title, type: "word_choice", part1: null, part2: null, prompt: sentence, correct_answer: sentence, translation: null, word_choices: null };
    } else if (currentType === "speaking") {
      const pt = speakPtInput.value.trim(), en = speakEnInput.value.trim();
      if (!pt) { errorBox.textContent = "Informe a frase em português."; errorBox.hidden = false; return; }
      if (!en) { errorBox.textContent = "Informe a tradução em inglês."; errorBox.hidden = false; return; }
      payload = { title, type: "speaking", part1: null, part2: null, prompt: pt, correct_answer: en, translation: null, word_choices: null };
    } else {
      const pt = translatePtInput.value.trim(), en = translateEnInput.value.trim();
      if (!pt) { errorBox.textContent = "Informe a frase em português."; errorBox.hidden = false; return; }
      if (!en) { errorBox.textContent = "Informe a resposta esperada em inglês."; errorBox.hidden = false; return; }
      payload = { title, type: "translate", part1: null, part2: null, prompt: pt, correct_answer: en, translation: null, word_choices: null, tip: translateTipInput.value.trim() || null };
    }

    addBtn.disabled = true; addBtn.textContent = "Adicionando...";
    try {
      const ex = await apiFetch("/exercises", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      pendingExercises.push(ex);
      titleInput.value = ""; part1Input.value = ""; part2Input.value = ""; blankInput.value = ""; fillTransInput.value = ""; wordSentenceInput.value = ""; speakPtInput.value = ""; speakEnInput.value = ""; translatePtInput.value = ""; translateEnInput.value = ""; translateTipInput.value = "";
      showToast("Exercício adicionado à lista.");
      renderPendingList();
    } catch (err) {
      errorBox.textContent = err.message || "Erro ao criar exercício."; errorBox.hidden = false;
    } finally {
      addBtn.disabled = false; addBtn.innerHTML = `${Icons.plus}<span>Adicionar exercício</span>`;
    }
  });
  formCard.appendChild(addBtn);
  container.appendChild(formCard);

  // ---- Pending list + send ----
  const pendingSection = document.createElement("div");
  container.appendChild(pendingSection);

  function renderPendingList() {
    pendingSection.innerHTML = "";
    if (pendingExercises.length === 0) return;

    const pendingTitle = document.createElement("h3");
    pendingTitle.textContent = `Exercícios para enviar (${pendingExercises.length})`;
    pendingTitle.style.marginBottom = "12px";
    pendingSection.appendChild(pendingTitle);

    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-bottom:16px;";

    pendingExercises.forEach((ex, idx) => {
      const row = document.createElement("div");
      row.className = "card";
      row.style.cssText = "padding:12px 16px;display:flex;justify-content:space-between;align-items:center;";
      const info = document.createElement("div");
      const label = document.createElement("strong"); label.textContent = ex.title;
      const sub = document.createElement("span"); sub.style.cssText = "font-size:13px;color:#666;margin-left:8px;";
      if (ex.type === "fill_blank")      sub.textContent = `${ex.part1 || ""} ___ ${ex.part2 || ""} → ${ex.correct_answer}`;
      else if (ex.type === "speaking")   sub.textContent = `🎤 "${ex.prompt}" → ${ex.correct_answer}`;
      else if (ex.type === "translate")  sub.textContent = `🌐 "${ex.prompt}" → ${ex.correct_answer}`;
      else                               sub.textContent = `🔊 "${ex.prompt}" → ${ex.correct_answer}`;
      info.appendChild(label); info.appendChild(sub);
      const removeBtn = document.createElement("button"); removeBtn.className = "icon-btn"; removeBtn.innerHTML = Icons.trash; removeBtn.title = "Remover da lista";
      removeBtn.addEventListener("click", () => { pendingExercises.splice(idx, 1); renderPendingList(); });
      row.appendChild(info); row.appendChild(removeBtn);
      list.appendChild(row);
    });
    pendingSection.appendChild(list);

    if (selectedGroupId) {
      const groupBtn = document.createElement("button");
      groupBtn.className = "btn btn-primary";
      groupBtn.innerHTML = `${Icons.plus}<span>Adicionar ao grupo "${selectedGroupName()}"</span>`;
      groupBtn.style.marginTop = "4px";
      groupBtn.addEventListener("click", async () => {
        groupBtn.disabled = true; groupBtn.textContent = "Salvando...";
        try {
          const res = await apiFetch(`/exercises/batches/${selectedGroupId}/add-exercises`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ exercise_ids: pendingExercises.map(e => e.id) }),
          });
          pendingExercises = [];
          showToast(`${res.added} exercício(s) adicionado(s) ao grupo "${res.batch_name}". Veja no Histórico.`);
          renderExercicios();
        } catch (err) {
          showToast(err.message || "Erro ao adicionar ao grupo.");
          groupBtn.disabled = false; groupBtn.innerHTML = `${Icons.plus}<span>Adicionar ao grupo "${selectedGroupName()}"</span>`;
        }
      });
      pendingSection.appendChild(groupBtn);
      return;
    }

    const sendBtn = document.createElement("button");
    sendBtn.className = "btn btn-primary";
    sendBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9l20-7z"/></svg><span>Enviar para aluno(s)</span>`;
    sendBtn.style.marginTop = "4px";
    sendBtn.addEventListener("click", () => openSendModal());
    pendingSection.appendChild(sendBtn);
  }

  renderPendingList();
}

// ── Modal de envio (multi-aluno) ──────────────────────────────────────────────

async function openSendModal(overrideExerciseIds = null) {
  let students = [];
  try {
    students = await apiFetch("/admin/students");
    students = students.filter(s => s.is_approved);
  } catch (err) { showToast("Erro ao carregar alunos."); return; }
  if (students.length === 0) { showToast("Nenhum aluno aprovado encontrado."); return; }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div");
  modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle  = document.createElement("h2");
  const exCount = overrideExerciseIds ? overrideExerciseIds.length : pendingExercises.length;
  mTitle.textContent = "Enviar exercícios";
  mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x;
  closeBtn.addEventListener("click", () => overlay.remove()); mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const p = document.createElement("p");
  p.style.cssText = "margin-bottom:14px;font-size:14px;color:#555;";
  p.textContent = `Enviar ${exCount} exercício(s) para:`;
  modal.appendChild(p);

  // Checkboxes de alunos
  const studentsBox = document.createElement("div");
  studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:200px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-bottom:16px;";
  const checkboxes = [];
  students.forEach(s => {
    const lbl = document.createElement("label");
    lbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.value = s.id;
    lbl.appendChild(cb);
    const sp = document.createElement("span"); sp.textContent = s.name; lbl.appendChild(sp);
    studentsBox.appendChild(lbl);
    checkboxes.push(cb);
  });
  modal.appendChild(studentsBox);

  // Selecionar todos
  const selectAllRow = document.createElement("div");
  selectAllRow.style.cssText = "margin-bottom:16px;";
  const selectAllBtn = document.createElement("button");
  selectAllBtn.className = "btn btn-outline btn-sm";
  selectAllBtn.textContent = "Selecionar todos";
  selectAllBtn.addEventListener("click", () => {
    const allChecked = checkboxes.every(c => c.checked);
    checkboxes.forEach(c => c.checked = !allChecked);
    selectAllBtn.textContent = allChecked ? "Selecionar todos" : "Desmarcar todos";
  });
  selectAllRow.appendChild(selectAllBtn);
  modal.appendChild(selectAllRow);

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;"; errBox.hidden = true;
  modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar"; cancelBtn.addEventListener("click", () => overlay.remove());
  const confirmBtn = document.createElement("button"); confirmBtn.className = "btn btn-primary"; confirmBtn.textContent = "Enviar";

  confirmBtn.addEventListener("click", async () => {
    errBox.hidden = true;
    const selectedIds = checkboxes.filter(c => c.checked).map(c => parseInt(c.value));
    if (selectedIds.length === 0) { errBox.textContent = "Selecione ao menos um aluno."; errBox.hidden = false; return; }

    confirmBtn.disabled = true; confirmBtn.textContent = "Enviando...";
    try {
      const exerciseIds = overrideExerciseIds || pendingExercises.map(e => e.id);
      await apiFetch("/exercises/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exercise_ids: exerciseIds, student_ids: selectedIds }),
      });
      if (!overrideExerciseIds) pendingExercises = [];
      overlay.remove();
      const names = students.filter(s => selectedIds.includes(s.id)).map(s => s.name).join(", ");
      showToast(`Exercícios enviados para: ${names}`);
      renderExercicios();
    } catch (err) {
      errBox.textContent = err.message || "Erro ao enviar."; errBox.hidden = false;
      confirmBtn.disabled = false; confirmBtn.textContent = "Enviar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(confirmBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

// ── Histórico de lotes ─────────────────────────────────────────────────────────

async function loadHistorico(container) {
  container.innerHTML = '<div class="skeleton">Carregando histórico...</div>';

  let batches = [];
  try { batches = await apiFetch("/exercises/batches"); }
  catch (err) { container.innerHTML = `<p style="color:#861E19;">Erro: ${err.message}</p>`; return; }

  container.innerHTML = "";

  if (batches.length === 0) {
    container.innerHTML = '<p style="color:#666;font-size:14px;padding:20px 0;">Nenhum lote enviado ainda.</p>';
    return;
  }

  const subtitle = document.createElement("p");
  subtitle.style.cssText = "font-size:13px;color:#666;margin-bottom:16px;";
  subtitle.textContent = "Cada bloco representa um grupo de exercícios enviados de uma vez, com os alunos que o receberam. Você pode renomear, reenviar ou excluir o bloco, além de editar ou excluir cada exercício.";
  container.appendChild(subtitle);

  const list = document.createElement("div");
  list.style.cssText = "display:flex;flex-direction:column;gap:14px;";

  batches.forEach(batch => {
    const card = document.createElement("div");
    card.className = "card";
    card.style.cssText = "padding:18px 20px;";

    // ── Cabeçalho do bloco ────────────────────────────────────────────────
    const topRow = document.createElement("div");
    topRow.style.cssText = "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:10px;";

    const leftCol = document.createElement("div");
    leftCol.style.cssText = "display:flex;flex-direction:column;gap:4px;flex:1;min-width:0;";

    // Nome editável inline
    const nameRow = document.createElement("div");
    nameRow.style.cssText = "display:flex;align-items:center;gap:8px;";

    const nameSpan = document.createElement("strong");
    nameSpan.style.cssText = "font-size:15px;color:#1a1a1a;";
    nameSpan.textContent = batch.batch_name;

    const editNameBtn = document.createElement("button");
    editNameBtn.className = "icon-btn";
    editNameBtn.title = "Renomear bloco";
    editNameBtn.innerHTML = Icons.edit;
    editNameBtn.addEventListener("click", () => openRenameModal(batch, nameSpan));

    nameRow.appendChild(nameSpan);
    nameRow.appendChild(editNameBtn);
    leftCol.appendChild(nameRow);

    // Data de envio
    const dateEl = document.createElement("span");
    dateEl.style.cssText = "font-size:12px;color:#888;";
    const d = new Date(batch.sent_at);
    dateEl.textContent = `Enviado em ${d.toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", timeZone:"America/Sao_Paulo" })}`;
    leftCol.appendChild(dateEl);

    // Alunos — todos os alunos que receberam este bloco, em um único lugar
    const studentsEl = document.createElement("span");
    studentsEl.style.cssText = "font-size:12px;color:#555;";
    studentsEl.textContent = "Para: " + (batch.students.length > 0 ? batch.students.map(s => s.name).join(", ") : "—");
    leftCol.appendChild(studentsEl);

    topRow.appendChild(leftCol);

    // Botões: reenviar + excluir bloco
    const btnGroup = document.createElement("div");
    btnGroup.style.cssText = "display:flex;gap:8px;flex-shrink:0;";

    const resendBtn = document.createElement("button");
    resendBtn.className = "btn btn-outline btn-sm";
    resendBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
    resendBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:5px;"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9l20-7z"/></svg>Reenviar`;
    resendBtn.addEventListener("click", () => openResendModal(batch));
    btnGroup.appendChild(resendBtn);

    const deleteBatchBtn = document.createElement("button");
    deleteBatchBtn.className = "icon-btn danger";
    deleteBatchBtn.title = "Excluir bloco do histórico";
    deleteBatchBtn.innerHTML = Icons.trash;
    deleteBatchBtn.addEventListener("click", async () => {
      if (!window.confirm(`Excluir o bloco "${batch.batch_name}" do histórico?\n\nOs exercícios já enviados continuam disponíveis para os alunos — apenas o registro do histórico é removido.`)) return;
      try {
        await apiFetch(`/exercises/batches/${batch.batch_id}`, { method: "DELETE" });
        showToast("Bloco excluído do histórico.");
        card.style.transition = "opacity 0.2s";
        card.style.opacity = "0";
        setTimeout(() => {
          card.remove();
          if (list.children.length === 0) {
            container.innerHTML = '<p style="color:#666;font-size:14px;padding:20px 0;">Nenhum lote enviado ainda.</p>';
          }
        }, 200);
      } catch (err) {
        showToast(err.message || "Erro ao excluir bloco.");
      }
    });
    btnGroup.appendChild(deleteBatchBtn);

    topRow.appendChild(btnGroup);
    card.appendChild(topRow);

    // Divisor
    const divider = document.createElement("div");
    divider.style.cssText = "height:1px;background:#f0f0f0;margin-bottom:10px;";
    card.appendChild(divider);

    // ── Lista de exercícios do lote ───────────────────────────────────────
    const exList = document.createElement("div");
    exList.style.cssText = "display:flex;flex-direction:column;gap:6px;";

    batch.exercises.forEach(ex => {
      const exRow = document.createElement("div");
      exRow.style.cssText = "display:flex;align-items:center;gap:10px;padding:8px 12px;background:#fafafa;border-radius:8px;border:1px solid #f0f0f0;";

      const typeIcon = document.createElement("span");
      typeIcon.style.cssText = "display:flex;align-items:center;flex-shrink:0;";
      const style = 'width:14px;height:14px;flex-shrink:0;stroke:#861E19;';
      if (ex.type === "word_choice")       typeIcon.innerHTML = Icons.headphones.replace('<svg ', `<svg style="${style}" `);
      else if (ex.type === "speaking")     typeIcon.innerHTML = Icons.mic.replace('<svg ', `<svg style="${style}" `);
      else if (ex.type === "translate")    typeIcon.innerHTML = Icons.translate.replace('<svg ', `<svg style="${style}" `);
      else                                 typeIcon.innerHTML = Icons.edit.replace('<svg ', `<svg style="${style}" `);
      exRow.appendChild(typeIcon);

      const textWrap = document.createElement("div");
      textWrap.style.cssText = "display:flex;flex-direction:column;gap:1px;flex:1;min-width:0;";

      const exTitle = document.createElement("span");
      exTitle.style.cssText = "font-size:12px;font-weight:700;color:#861E19;text-transform:uppercase;letter-spacing:.4px;";
      exTitle.textContent = ex.title;

      const exPrompt = document.createElement("span");
      exPrompt.style.cssText = "font-size:13px;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      exPrompt.textContent = ex.prompt;
      exPrompt.title = ex.prompt;

      textWrap.appendChild(exTitle);
      textWrap.appendChild(exPrompt);
      exRow.appendChild(textWrap);

      // Ações por exercício: editar e excluir
      const exActions = document.createElement("div");
      exActions.style.cssText = "display:flex;gap:4px;flex-shrink:0;";

      const editExBtn = document.createElement("button");
      editExBtn.className = "icon-btn";
      editExBtn.title = "Editar exercício";
      editExBtn.innerHTML = Icons.edit;
      editExBtn.addEventListener("click", () => openEditExerciseModal(ex, { exTitle, exPrompt }));
      exActions.appendChild(editExBtn);

      const deleteExBtn = document.createElement("button");
      deleteExBtn.className = "icon-btn danger";
      deleteExBtn.title = "Excluir exercício";
      deleteExBtn.innerHTML = Icons.trash;
      deleteExBtn.addEventListener("click", async () => {
        if (!window.confirm(`Excluir o exercício "${ex.title}" definitivamente?\n\nIsso remove o exercício e todo o histórico de submissões relacionado a ele.`)) return;
        try {
          await apiFetch(`/exercises/${ex.id}`, { method: "DELETE" });
          showToast("Exercício excluído.");
          exRow.style.transition = "opacity 0.2s";
          exRow.style.opacity = "0";
          setTimeout(() => exRow.remove(), 200);
        } catch (err) {
          showToast(err.message || "Erro ao excluir exercício.");
        }
      });
      exActions.appendChild(deleteExBtn);

      exRow.appendChild(exActions);
      exList.appendChild(exRow);
    });

    card.appendChild(exList);
    list.appendChild(card);
  });

  container.appendChild(list);
}

// ── Modal editar exercício (a partir do Histórico) ───────────────────────────

function openEditExerciseModal(ex, refsToUpdate) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div"); modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle  = document.createElement("h2"); mTitle.textContent = "Editar exercício"; mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x; closeBtn.addEventListener("click", () => overlay.remove()); mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const titleField = document.createElement("div"); titleField.className = "field"; titleField.style.marginBottom = "12px";
  titleField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Título</label>';
  const titleInput = document.createElement("input"); titleInput.type = "text"; titleInput.value = ex.title; titleInput.style.cssText = "width:100%;margin-top:4px;";
  titleField.appendChild(titleInput); modal.appendChild(titleField);

  let fieldsWrap;

  if (ex.type === "fill_blank") {
    fieldsWrap = document.createElement("div");
    const sentenceRow = document.createElement("div");
    sentenceRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:6px;";
    const part1Input  = document.createElement("input"); part1Input.type = "text"; part1Input.value = ex.part1 || ""; part1Input.placeholder = "Frase (parte 1)"; part1Input.style.flex = "1";
    const blankInput  = document.createElement("input"); blankInput.type = "text"; blankInput.value = ex.correct_answer || ""; blankInput.placeholder = "resposta"; blankInput.autocomplete = "off";
    blankInput.style.cssText = "width:110px;flex:0 0 110px;text-align:center;border:2px solid #861E19;border-radius:8px;color:#861E19;font-weight:700;background:#fff5f5;";
    const part2Input  = document.createElement("input"); part2Input.type = "text"; part2Input.value = ex.part2 || ""; part2Input.placeholder = "Resto da frase"; part2Input.style.flex = "1";
    sentenceRow.appendChild(part1Input); sentenceRow.appendChild(blankInput); sentenceRow.appendChild(part2Input);
    fieldsWrap.appendChild(sentenceRow);
    const blankHint = document.createElement("p");
    blankHint.style.cssText = "font-size:12px;color:#888;margin:0 0 12px;";
    blankHint.textContent = "O campo em vermelho é a lacuna: o que você digitar nele é a resposta correta do exercício.";
    fieldsWrap.appendChild(blankHint);
    const transField = document.createElement("div"); transField.style.marginBottom = "12px";
    transField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Tradução (dica — opcional)</label>';
    const transInput = document.createElement("input"); transInput.type = "text"; transInput.value = ex.translation || ""; transInput.style.cssText = "width:100%;margin-top:4px;";
    transField.appendChild(transInput); fieldsWrap.appendChild(transField);
    modal.appendChild(fieldsWrap);

    fieldsWrap._collect = () => ({
      title: titleInput.value.trim(),
      part1: part1Input.value.trim(),
      part2: part2Input.value.trim(),
      prompt: `${part1Input.value.trim()} ___ ${part2Input.value.trim()}`.trim(),
      correct_answer: blankInput.value.trim(),
      translation: transInput.value.trim() || null,
    });
  } else if (ex.type === "word_choice") {
    fieldsWrap = document.createElement("div");
    const sField = document.createElement("div"); sField.style.marginBottom = "12px";
    sField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Frase em inglês (o aluno escuta)</label>';
    const sInput = document.createElement("input"); sInput.type = "text"; sInput.value = ex.prompt || ""; sInput.style.cssText = "width:100%;margin-top:4px;";
    sField.appendChild(sInput); fieldsWrap.appendChild(sField);
    modal.appendChild(fieldsWrap);

    fieldsWrap._collect = () => ({
      title: titleInput.value.trim(),
      prompt: sInput.value.trim(),
      correct_answer: sInput.value.trim(),
    });
  } else if (ex.type === "speaking") {
    fieldsWrap = document.createElement("div");
    const ptField = document.createElement("div"); ptField.style.marginBottom = "12px";
    ptField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Frase em português (o aluno lê)</label>';
    const ptInput = document.createElement("input"); ptInput.type = "text"; ptInput.value = ex.prompt || ""; ptInput.style.cssText = "width:100%;margin-top:4px;";
    ptField.appendChild(ptInput); fieldsWrap.appendChild(ptField);
    const enField = document.createElement("div"); enField.style.marginBottom = "12px";
    enField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Tradução em inglês (o aluno fala)</label>';
    const enInput = document.createElement("input"); enInput.type = "text"; enInput.value = ex.correct_answer || ""; enInput.style.cssText = "width:100%;margin-top:4px;";
    enField.appendChild(enInput); fieldsWrap.appendChild(enField);
    modal.appendChild(fieldsWrap);

    fieldsWrap._collect = () => ({
      title: titleInput.value.trim(),
      prompt: ptInput.value.trim(),
      correct_answer: enInput.value.trim(),
    });
  } else {
    // translate
    fieldsWrap = document.createElement("div");
    const ptField = document.createElement("div"); ptField.style.marginBottom = "12px";
    ptField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Frase em português (o aluno traduz)</label>';
    const ptInput = document.createElement("input"); ptInput.type = "text"; ptInput.value = ex.prompt || ""; ptInput.style.cssText = "width:100%;margin-top:4px;";
    ptField.appendChild(ptInput); fieldsWrap.appendChild(ptField);
    const enField = document.createElement("div"); enField.style.marginBottom = "12px";
    enField.innerHTML = '<label style="font-size:13px;font-weight:600;color:#444;">Resposta esperada em inglês</label>';
    const enInput = document.createElement("input"); enInput.type = "text"; enInput.value = ex.correct_answer || ""; enInput.style.cssText = "width:100%;margin-top:4px;";
    enField.appendChild(enInput); fieldsWrap.appendChild(enField);
    modal.appendChild(fieldsWrap);

    fieldsWrap._collect = () => ({
      title: titleInput.value.trim(),
      prompt: ptInput.value.trim(),
      correct_answer: enInput.value.trim(),
    });
  }

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;margin-top:4px;"; errBox.hidden = true; modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar"; cancelBtn.addEventListener("click", () => overlay.remove());
  const saveBtn   = document.createElement("button"); saveBtn.className = "btn btn-primary"; saveBtn.textContent = "Salvar";

  saveBtn.addEventListener("click", async () => {
    errBox.hidden = true;
    const payload = fieldsWrap._collect();
    if (!payload.title) { errBox.textContent = "Informe o título."; errBox.hidden = false; return; }
    if (ex.type === "fill_blank" && !payload.correct_answer) { errBox.textContent = "Preencha a lacuna (resposta correta)."; errBox.hidden = false; return; }
    if (ex.type !== "fill_blank" && !payload.prompt) { errBox.textContent = "Preencha a frase."; errBox.hidden = false; return; }

    saveBtn.disabled = true; saveBtn.textContent = "Salvando...";
    try {
      const updated = await apiFetch(`/exercises/${ex.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      // Atualiza o objeto local do batch e a UI sem precisar recarregar tudo
      Object.assign(ex, updated);
      if (refsToUpdate) {
        if (refsToUpdate.exTitle) refsToUpdate.exTitle.textContent = updated.title;
        if (refsToUpdate.exPrompt) { refsToUpdate.exPrompt.textContent = updated.prompt; refsToUpdate.exPrompt.title = updated.prompt; }
      }
      overlay.remove();
      showToast("Exercício atualizado.");
    } catch (err) {
      errBox.textContent = err.message || "Erro ao salvar."; errBox.hidden = false;
      saveBtn.disabled = false; saveBtn.textContent = "Salvar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(saveBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  titleInput.focus();
}

// ── Modal renomear lote ───────────────────────────────────────────────────────

function openRenameModal(batch, nameSpan) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div"); modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle  = document.createElement("h2"); mTitle.textContent = "Renomear bloco"; mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x; closeBtn.addEventListener("click", () => overlay.remove()); mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const field = document.createElement("div"); field.className = "field";
  field.innerHTML = '<label>Novo nome</label>';
  const nameInput = document.createElement("input"); nameInput.type = "text"; nameInput.value = batch.batch_name; nameInput.style.cssText = "width:100%;margin-top:6px;";
  field.appendChild(nameInput); modal.appendChild(field);

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;margin-top:8px;"; errBox.hidden = true; modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar"; cancelBtn.addEventListener("click", () => overlay.remove());
  const saveBtn   = document.createElement("button"); saveBtn.className = "btn btn-primary"; saveBtn.textContent = "Salvar";

  saveBtn.addEventListener("click", async () => {
    const newName = nameInput.value.trim();
    if (!newName) { errBox.textContent = "Informe um nome."; errBox.hidden = false; return; }
    saveBtn.disabled = true; saveBtn.textContent = "Salvando...";
    try {
      await apiFetch(`/exercises/batches/${batch.batch_id}/rename`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: newName }) });
      batch.batch_name = newName;
      nameSpan.textContent = newName;
      overlay.remove();
      showToast("Bloco renomeado.");
    } catch (err) {
      errBox.textContent = err.message || "Erro ao renomear."; errBox.hidden = false;
      saveBtn.disabled = false; saveBtn.textContent = "Salvar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(saveBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  nameInput.focus(); nameInput.select();
}

// ── Modal reenviar lote ───────────────────────────────────────────────────────

async function openResendModal(batch) {
  let students = [];
  try {
    students = await apiFetch("/admin/students");
    students = students.filter(s => s.is_approved);
  } catch (err) { showToast("Erro ao carregar alunos."); return; }
  if (students.length === 0) { showToast("Nenhum aluno aprovado encontrado."); return; }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });

  const modal = document.createElement("div"); modal.className = "modal";

  const mHeader = document.createElement("div"); mHeader.className = "modal-header";
  const mTitle  = document.createElement("h2"); mTitle.textContent = "Reenviar exercícios"; mHeader.appendChild(mTitle);
  const closeBtn = document.createElement("button"); closeBtn.className = "icon-btn"; closeBtn.innerHTML = Icons.x; closeBtn.addEventListener("click", () => overlay.remove()); mHeader.appendChild(closeBtn);
  modal.appendChild(mHeader);

  const p = document.createElement("p"); p.style.cssText = "margin-bottom:12px;font-size:14px;color:#555;";
  p.innerHTML = `Reenviar <strong>${batch.exercises.length} exercício(s)</strong> do bloco <em>"${batch.batch_name}"</em> para:`;
  modal.appendChild(p);

  const studentsBox = document.createElement("div");
  studentsBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:200px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-bottom:12px;";
  const checkboxes = [];
  const prevStudentIds = new Set(batch.students.map(s => s.id));
  students.forEach(s => {
    const lbl = document.createElement("label");
    lbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.value = s.id;
    lbl.appendChild(cb);
    const sp = document.createElement("span"); sp.textContent = s.name; lbl.appendChild(sp);
    if (prevStudentIds.has(s.id)) {
      const prevTag = document.createElement("span");
      prevTag.style.cssText = "font-size:11px;color:#888;";
      prevTag.textContent = "(já recebeu)";
      lbl.appendChild(prevTag);
    }
    studentsBox.appendChild(lbl);
    checkboxes.push(cb);
  });
  modal.appendChild(studentsBox);

  // Selecionar todos
  const selAllBtn = document.createElement("button");
  selAllBtn.className = "btn btn-outline btn-sm"; selAllBtn.style.marginBottom = "16px"; selAllBtn.textContent = "Selecionar todos";
  selAllBtn.addEventListener("click", () => {
    const allChecked = checkboxes.every(c => c.checked);
    checkboxes.forEach(c => c.checked = !allChecked);
    selAllBtn.textContent = allChecked ? "Selecionar todos" : "Desmarcar todos";
  });
  modal.appendChild(selAllBtn);

  const errBox = document.createElement("p"); errBox.style.cssText = "color:#861E19;font-size:13px;"; errBox.hidden = true; modal.appendChild(errBox);

  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancelBtn = document.createElement("button"); cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "Cancelar"; cancelBtn.addEventListener("click", () => overlay.remove());
  const confirmBtn = document.createElement("button"); confirmBtn.className = "btn btn-primary"; confirmBtn.textContent = "Reenviar";

  confirmBtn.addEventListener("click", async () => {
    errBox.hidden = true;
    const selectedIds = checkboxes.filter(c => c.checked).map(c => parseInt(c.value));
    if (selectedIds.length === 0) { errBox.textContent = "Selecione ao menos um aluno."; errBox.hidden = false; return; }
    confirmBtn.disabled = true; confirmBtn.textContent = "Reenviando...";
    try {
      await apiFetch(`/exercises/batches/${batch.batch_id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_ids: selectedIds }),
      });
      overlay.remove();
      const names = students.filter(s => selectedIds.includes(s.id)).map(s => s.name).join(", ");
      showToast(`Exercícios reenviados para: ${names}`);
    } catch (err) {
      errBox.textContent = err.message || "Erro ao reenviar."; errBox.hidden = false;
      confirmBtn.disabled = false; confirmBtn.textContent = "Reenviar";
    }
  });

  actions.appendChild(cancelBtn); actions.appendChild(confirmBtn);
  modal.appendChild(actions);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

// Exercícios dos Alunos — status de revisão espaçada (professor)
// ---------------------------------------------------------------------------

async function loadStudentExerciseProgress(container) {
  container.innerHTML = '<div class="skeleton">Carregando alunos...</div>';

  let students = [];
  try {
    const all = await apiFetch("/admin/students");
    students = all.filter((s) => s.is_approved);
  } catch (err) {
    container.innerHTML = `<p style="color:#861E19;font-size:14px;">Erro ao carregar alunos: ${err.message}</p>`;
    return;
  }

  container.innerHTML = "";

  const wrap = document.createElement("div");

  const subtitle = document.createElement("p");
  subtitle.style.cssText = "font-size:13px;color:#666;margin-bottom:16px;";
  subtitle.textContent = "Veja quando cada exercício voltará a aparecer para o aluno, com base na revisão espaçada.";
  wrap.appendChild(subtitle);

  if (students.length === 0) {
    wrap.innerHTML += '<p style="color:#666;font-size:14px;">Nenhum aluno aprovado ainda.</p>';
    container.appendChild(wrap);
    return;
  }

  // Student picker
  const pickerRow = document.createElement("div");
  pickerRow.style.cssText = "display:flex;align-items:center;gap:12px;margin-bottom:20px;";
  const pickerLabel = document.createElement("label");
  pickerLabel.textContent = "Aluno:";
  pickerLabel.style.cssText = "font-weight:600;font-size:14px;white-space:nowrap;";
  const select = document.createElement("select");
  select.style.cssText = "min-width:200px;";
  students.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = s.name;
    select.appendChild(opt);
  });
  pickerRow.appendChild(pickerLabel);
  pickerRow.appendChild(select);
  wrap.appendChild(pickerRow);

  const progressBox = document.createElement("div");
  wrap.appendChild(progressBox);
  container.appendChild(wrap);

  select.addEventListener("change", () => renderExerciseProgressList(progressBox, select.value));
  renderExerciseProgressList(progressBox, select.value);
}

async function deleteStudentExercise(studentId, exerciseId, title, container) {
  const ok = window.confirm(
    `Excluir o exercício "${title || "(sem título)"}" deste aluno? Ele deixará de aparecer para o aluno. Essa ação não pode ser desfeita.`
  );
  if (!ok) return;

  try {
    await apiFetch(`/exercises/student-progress/${studentId}/${exerciseId}`, { method: "DELETE" });
    showToast("Exercício removido do aluno.");
    renderExerciseProgressList(container, studentId);
  } catch (err) {
    showToast(err.message || "Não foi possível excluir o exercício.");
  }
}

async function renderExerciseProgressList(container, studentId) {
  container.innerHTML = '<div class="skeleton">Carregando exercícios...</div>';

  let items = [];
  try {
    items = await apiFetch(`/exercises/student-progress/${studentId}`);
  } catch (err) {
    container.innerHTML = `<p style="color:#861E19;font-size:14px;">Erro: ${err.message}</p>`;
    return;
  }

  container.innerHTML = "";

  if (!items || items.length === 0) {
    container.innerHTML = '<p style="color:#666;font-size:14px;">Nenhum exercício atribuído a este aluno ainda.</p>';
    return;
  }

  const typeLabel = (t) => {
    if (t === "fill_blank") return "Fill the Blank";
    if (t === "word_choice") return "Listen & Type";
    if (t === "speaking") return "Speak It";
    if (t === "translate") return "Translate";
    return t;
  };

  const statusLabel = (item) => {
    if (!item.last_reviewed) return "Nunca respondido";
    if (item.is_due) return "Disponível agora";
    return `Disponível em ${formatDate(item.next_review)}`;
  };

  const streakLabel = (n) => {
    if (n === 0) return "0 acertos";
    return `${n} acerto${n === 1 ? "" : "s"} consecutivo${n === 1 ? "" : "s"}`;
  };

  const list = document.createElement("div");
  list.style.cssText = "display:flex;flex-direction:column;gap:10px;";

  items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "card";
    card.style.cssText = "padding:14px 18px;display:flex;flex-direction:column;gap:6px;";

    // Top row: title + type badge + status badge
    const topRow = document.createElement("div");
    topRow.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;";

    const title = document.createElement("span");
    title.style.cssText = "font-weight:700;font-size:15px;color:#1a1a1a;flex:1;min-width:120px;";
    title.textContent = item.title || "(sem título)";

    const typeBadge = document.createElement("span");
    typeBadge.style.cssText = "font-size:11px;font-weight:600;color:var(--primary);border:1px solid var(--primary);border-radius:20px;padding:2px 10px;white-space:nowrap;";
    typeBadge.textContent = typeLabel(item.exercise_type);

    const statusBadge = document.createElement("span");
    const isDue = item.is_due;
    statusBadge.className = `badge ${isDue ? "badge-warning" : "badge-success"}`;
    statusBadge.textContent = statusLabel(item);

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "icon-btn danger";
    deleteBtn.title = "Excluir este exercício deste aluno";
    deleteBtn.innerHTML = Icons.trash;
    deleteBtn.style.flexShrink = "0";
    deleteBtn.addEventListener("click", () =>
      deleteStudentExercise(studentId, item.exercise_id, item.title, container)
    );

    topRow.appendChild(title);
    topRow.appendChild(typeBadge);
    topRow.appendChild(statusBadge);
    topRow.appendChild(deleteBtn);
    card.appendChild(topRow);

    // Prompt
    const prompt = document.createElement("div");
    prompt.style.cssText = "font-size:13px;color:#444;";
    prompt.textContent = item.prompt;
    card.appendChild(prompt);

    // Meta row
    const metaRow = document.createElement("div");
    metaRow.style.cssText = "display:flex;flex-wrap:wrap;gap:18px;font-size:12px;color:#666;margin-top:2px;";

    const addMeta = (label, value) => {
      const span = document.createElement("span");
      span.innerHTML = `<strong style="color:#444;">${label}:</strong> ${value}`;
      metaRow.appendChild(span);
    };

    addMeta("Acertos consecutivos", streakLabel(item.correct_streak));

    if (item.last_answer !== null && item.last_answer !== undefined) {
      addMeta("Última resposta", `"${item.last_answer}"`);
    } else {
      addMeta("Última resposta", "—");
    }

    if (item.last_reviewed) {
      addMeta("Última revisão", formatDate(item.last_reviewed));
    } else {
      addMeta("Última revisão", "—");
    }

    addMeta("Próxima aparição", item.next_review ? formatDate(item.next_review) : "Imediata");

    card.appendChild(metaRow);
    list.appendChild(card);
  });

  container.appendChild(list);
}

// ---------------------------------------------------------------------------
// Submissões — helpers
// ---------------------------------------------------------------------------

function submissionTypeLabel(type) {
  if (type === "fill_blank")  return "Fill the Blank";
  if (type === "word_choice") return "Listen & Speak";
  if (type === "speaking")    return "Speak It";
  if (type === "translate")   return "Translate";
  return type;
}

function submissionTypeIcon(type) {
  // All icons rendered in the brand red (#861E19)
  const style = 'width:15px;height:15px;flex-shrink:0;stroke:#861E19;';
  if (type === "word_choice") {
    return Icons.headphones.replace('<svg ', `<svg style="${style}" `);
  }
  if (type === "speaking") {
    return Icons.mic.replace('<svg ', `<svg style="${style}" `);
  }
  if (type === "translate") {
    return Icons.translate.replace('<svg ', `<svg style="${style}" `);
  }
  // fill_blank (default)
  return Icons.edit.replace('<svg ', `<svg style="${style}" `);
}

function submissionStatusIcon(isCorrect) {
  if (isCorrect) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="#1a7c3e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px;flex-shrink:0;"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="#c0392b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px;flex-shrink:0;"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
}

// ---------------------------------------------------------------------------
// Submissões — renderização principal
// ---------------------------------------------------------------------------

async function loadSubmissoes(container) {
  container.innerHTML = '<div class="skeleton">Carregando submissões...</div>';
  try {
    const days = await apiFetch("/exercises/submissions");
    container.innerHTML = "";

    if (!days || days.length === 0) {
      container.innerHTML = '<p style="color:#666;padding:20px;">Nenhuma submissão ainda.</p>';
      return;
    }

    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:14px;";

    days.forEach((day) => {
      const card = document.createElement("div");
      card.className = "card";
      card.style.cssText = "padding:18px 20px;";

      // ── Header ──────────────────────────────────────────────────────────
      const header = document.createElement("div");
      header.style.cssText = "display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;";

      const headerLeft = document.createElement("div");
      headerLeft.style.cssText = "display:flex;flex-direction:column;gap:3px;";

      const studentName = document.createElement("span");
      studentName.style.cssText = "font-size:15px;font-weight:700;color:#1a1a1a;";
      studentName.textContent = day.student_name;

      const exerciseCount = document.createElement("span");
      exerciseCount.style.cssText = "font-size:12px;color:#666;";
      const unit = day.total === 1 ? "exercício enviado" : "exercícios enviados";
      exerciseCount.textContent = `${day.total} ${unit}`;

      headerLeft.appendChild(studentName);
      headerLeft.appendChild(exerciseCount);

      const dateLabel = document.createElement("span");
      dateLabel.style.cssText = "font-size:12px;color:#861E19;font-weight:600;white-space:nowrap;margin-top:2px;";
      // Format as dd/mm/yyyy
      const [y, m, d] = day.date.split("-");
      dateLabel.textContent = `${d}/${m}/${y}`;

      header.appendChild(headerLeft);
      header.appendChild(dateLabel);
      card.appendChild(header);

      // ── Divider ──────────────────────────────────────────────────────────
      const divider = document.createElement("div");
      divider.style.cssText = "height:1px;background:#f0f0f0;margin-bottom:12px;";
      card.appendChild(divider);

      // ── Exercise list ─────────────────────────────────────────────────────
      const itemsWrap = document.createElement("div");
      itemsWrap.style.cssText = "display:flex;flex-direction:column;gap:8px;";

      day.submissions.forEach((s) => {
        const item = document.createElement("div");
        item.style.cssText = "display:flex;align-items:center;gap:10px;padding:9px 12px;background:#fafafa;border-radius:8px;border:1px solid #f0f0f0;";

        // Exercise type icon (red)
        const typeIconWrap = document.createElement("span");
        typeIconWrap.style.cssText = "display:flex;align-items:center;flex-shrink:0;";
        typeIconWrap.innerHTML = submissionTypeIcon(s.exercise_type);
        item.appendChild(typeIconWrap);

        // Type label + prompt
        const textWrap = document.createElement("div");
        textWrap.style.cssText = "display:flex;flex-direction:column;gap:1px;flex:1;min-width:0;";

        const typeLabel = document.createElement("span");
        typeLabel.style.cssText = "font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#861E19;line-height:1.2;";
        typeLabel.textContent = submissionTypeLabel(s.exercise_type);

        const promptText = document.createElement("span");
        promptText.style.cssText = "font-size:13px;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
        promptText.textContent = s.exercise_prompt || s.exercise_title;
        promptText.title = s.exercise_prompt || s.exercise_title;

        textWrap.appendChild(typeLabel);
        textWrap.appendChild(promptText);
        item.appendChild(textWrap);

        // Status badge
        const statusWrap = document.createElement("div");
        statusWrap.style.cssText = "display:flex;align-items:center;gap:5px;flex-shrink:0;";

        const statusIcon = document.createElement("span");
        statusIcon.style.cssText = "display:flex;align-items:center;";
        statusIcon.innerHTML = submissionStatusIcon(s.is_correct);

        const statusText = document.createElement("span");
        statusText.style.cssText = `font-size:12px;font-weight:700;${s.is_correct ? "color:#1a7c3e;" : "color:#c0392b;"}`;
        statusText.textContent = s.is_correct ? "Acertou" : "Errou";

        statusWrap.appendChild(statusIcon);
        statusWrap.appendChild(statusText);
        item.appendChild(statusWrap);

        itemsWrap.appendChild(item);
      });

      card.appendChild(itemsWrap);

      // ── OK button ────────────────────────────────────────────────────────
      const okRow = document.createElement("div");
      okRow.style.cssText = "display:flex;justify-content:flex-end;margin-top:14px;";
      const okBtn = document.createElement("button");
      okBtn.className = "btn btn-outline btn-sm";
      okBtn.style.cssText = "font-size:12px;padding:5px 18px;color:#1a7c3e;border-color:#1a7c3e;";
      okBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span style="margin-left:5px;">OK — Visualizado</span>`;
      okBtn.title = "Marcar como visualizado e remover da lista";
      okBtn.addEventListener("click", async () => {
        okBtn.disabled = true;
        okBtn.innerHTML = `<span>Salvando...</span>`;
        try {
          await apiFetch("/exercises/submissions/dismiss", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ student_id: day.student_id, date: day.date }),
          });
          card.style.transition = "opacity 0.25s";
          card.style.opacity = "0";
          setTimeout(() => card.remove(), 260);
        } catch (err) {
          showToast(err.message || "Erro ao marcar como visualizado.");
          okBtn.disabled = false;
          okBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span style="margin-left:5px;">OK — Visualizado</span>`;
        }
      });
      okRow.appendChild(okBtn);
      card.appendChild(okRow);

      list.appendChild(card);
    });

    container.appendChild(list);
  } catch (err) {
    container.innerHTML = `<p style="color:#861E19;">Erro: ${err.message}</p>`;
  }
}

// ---------------------------------------------------------------------------
// QA
// ---------------------------------------------------------------------------

let qaCurrentQuestion = null; // { question_id, question }
let qaStudents = [];

async function renderQA() {
  contentArea.innerHTML = "";
  contentArea.classList.add("qa-page");

  const header = renderSectionHeader({
    title: "QA",
    subtitle: "Gere uma pergunta aleatória, responda em inglês e salve no vocabulário."
  });
  contentArea.appendChild(header);

  // Load approved students
  try {
    const all = await apiFetch("/admin/students");
    qaStudents = all.filter((s) => s.is_approved);
  } catch { qaStudents = []; }

  // ---- Question card ----
  const qCard = document.createElement("div");
  qCard.className = "card qa-card";
  qCard.style.padding = "32px";
  contentArea.appendChild(qCard);

  // ---- "Mostrar banco de perguntas" toggle ----
  const bankToggleWrap = document.createElement("div");
  bankToggleWrap.className = "qa-bank-toggle";
  const bankToggleBtn = document.createElement("button");
  bankToggleBtn.className = "btn btn-primary";
  bankToggleBtn.textContent = "Mostrar banco de perguntas";
  bankToggleWrap.appendChild(bankToggleBtn);
  contentArea.appendChild(bankToggleWrap);

  // ---- Banco de perguntas (escondido até o professor clicar no botão) ----
  const bankSection = document.createElement("div");
  bankSection.className = "qa-bank";
  bankSection.hidden = true;
  contentArea.appendChild(bankSection);

  let bankLoaded = false;
  bankToggleBtn.addEventListener("click", () => {
    bankSection.hidden = !bankSection.hidden;
    bankToggleBtn.textContent = bankSection.hidden
      ? "Mostrar banco de perguntas"
      : "Ocultar banco de perguntas";
    if (!bankSection.hidden && !bankLoaded) {
      bankLoaded = true;
      renderQuestionBank(bankSection);
    }
  });

  // Load first question
  loadNextQuestion(qCard);

  function buildQuestionUI(q) {
    qCard.innerHTML = "";

    const qLabel = document.createElement("div");
    qLabel.className = "qa-label";
    qLabel.textContent = "PERGUNTA";
    qCard.appendChild(qLabel);

    const qText = document.createElement("h2");
    qText.className = "qa-question";
    qText.textContent = q.question;
    qCard.appendChild(qText);

    // Buttons row
    const btnRow = document.createElement("div");
    btnRow.className = "qa-btn-row";

    const newBtn = document.createElement("button");
    newBtn.className = "btn btn-outline btn-sm";
    newBtn.style.cssText = "border-color:#861E19;color:#861E19;";
    newBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 10 10"/><path d="M18 8V2h-6"/></svg><span>Gerar nova</span>`;
    newBtn.addEventListener("click", () => loadRandomQuestion(qCard));

    const swapBtn = document.createElement("button");
    swapBtn.className = "btn btn-outline btn-sm";
    swapBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M21 4v4h-4"/><path d="M3 20v-4h4"/></svg><span>Trocar pergunta</span>`;
    swapBtn.addEventListener("click", () => swapQuestion(qCard, q.question_id));

    btnRow.appendChild(newBtn);
    btnRow.appendChild(swapBtn);
    qCard.appendChild(btnRow);

    // ---- Translation first ----
    const transDiv = document.createElement("div");
    transDiv.className = "qa-field";
    transDiv.innerHTML = '<label>Tradução / contexto (português) — opcional</label>';
    const transInput = document.createElement("input");
    transInput.type = "text";
    transInput.placeholder = "Se vazio, usaremos a pergunta como contexto";
    transDiv.appendChild(transInput);
    qCard.appendChild(transDiv);

    // ---- Answer ----
    const ansDiv = document.createElement("div");
    ansDiv.className = "qa-field";
    ansDiv.innerHTML = '<label>Resposta do aluno (inglês)</label>';
    const ansInput = document.createElement("input");
    ansInput.type = "text";
    ansInput.placeholder = "Digite o que o aluno respondeu";
    ansDiv.appendChild(ansInput);
    qCard.appendChild(ansDiv);

    const saveErr = document.createElement("p");
    saveErr.style.cssText = "color:#861E19;font-size:13px;margin-bottom:8px;";
    saveErr.hidden = true;
    qCard.appendChild(saveErr);

    const saveBtn = document.createElement("button");
    saveBtn.className = "btn btn-primary btn-block";
    saveBtn.style.justifyContent = "center";
    saveBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>Salvar no vocabulário e gerar próxima</span>`;
    saveBtn.addEventListener("click", async () => {
      saveErr.hidden = true;
      const answer = ansInput.value.trim();
      if (!answer) { saveErr.textContent = "Digite a resposta do aluno."; saveErr.hidden = false; return; }

      saveBtn.disabled = true;
      saveBtn.innerHTML = `<span>Salvando...</span>`;

      try {
        await apiFetch("/qa/answers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            student_id: null,
            question_id: q.question_id,
            question_text: q.question,
            student_answer: answer,
            translation: transInput.value.trim() || null,
          }),
        });
        showToast("Salvo no vocabulário!");
        loadNextQuestion(qCard);
      } catch (err) {
        saveErr.textContent = err.message || "Erro ao salvar.";
        saveErr.hidden = false;
        saveBtn.disabled = false;
        saveBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>Salvar no vocabulário e gerar próxima</span>`;
      }
    });
    qCard.appendChild(saveBtn);
  }

  async function loadRandomQuestion(card) {
    card.innerHTML = '<div class="skeleton">Carregando pergunta...</div>';
    try {
      const q = await apiFetch("/qa/questions/random");
      qaCurrentQuestion = q;
      buildQuestionUI(q);
    } catch (err) {
      card.innerHTML = `<p style="color:#666;font-size:14px;">Nenhuma pergunta cadastrada ainda. Clique em <strong>Mostrar banco de perguntas</strong> para cadastrar.</p>`;
    }
  }

  // Primeira pergunta exibida: a próxima da fila (não totalmente aleatória).
  async function loadNextQuestion(card) {
    return loadRandomQuestion(card);
  }

  // "Trocar pergunta": manda a pergunta atual pro final da fila e mostra a próxima.
  async function swapQuestion(card, currentQuestionId) {
    card.innerHTML = '<div class="skeleton">Carregando pergunta...</div>';
    try {
      const q = await apiFetch(`/qa/questions/${currentQuestionId}/swap`, { method: "POST" });
      qaCurrentQuestion = q;
      buildQuestionUI(q);
    } catch (err) {
      showToast(err.message || "Erro ao trocar a pergunta.");
      buildQuestionUI(qaCurrentQuestion);
    }
  }
}

// ---------------------------------------------------------------------------
// QA — Banco de perguntas (lista + cadastro em lote)
// ---------------------------------------------------------------------------

async function renderQuestionBank(container) {
  container.innerHTML = '<div class="skeleton">Carregando banco de perguntas...</div>';

  const wrap = document.createElement("div");
  wrap.className = "card";
  wrap.style.padding = "24px";

  const title = document.createElement("h3");
  title.textContent = "Banco de perguntas";
  title.style.marginBottom = "4px";
  wrap.appendChild(title);

  const hint = document.createElement("p");
  hint.style.cssText = "font-size:13px;color:#666;margin-bottom:16px;";
  hint.textContent = "Gerencie suas perguntas personalizadas.";
  wrap.appendChild(hint);

  const list = document.createElement("div");
  list.className = "list";
  wrap.appendChild(list);

  async function reload() {
    list.innerHTML = '<div class="skeleton">Carregando...</div>';
    let questions = [];
    try {
      questions = await apiFetch("/qa/questions");
    } catch (err) {
      list.innerHTML = `<p style="color:#666;font-size:14px;">Não foi possível carregar as perguntas.</p>`;
      return;
    }

    if (questions.length === 0) {
      list.innerHTML = `<p style="color:#666;font-size:14px;">Nenhuma pergunta cadastrada ainda.</p>`;
      return;
    }

    list.innerHTML = "";
    questions.forEach((question) => {
      const row = document.createElement("div");
      row.className = "list-row";

      const info = document.createElement("div");
      info.className = "info";
      const primary = document.createElement("p");
      primary.className = "primary";
      primary.textContent = question.question;
      info.appendChild(primary);
      row.appendChild(info);

      const actions = document.createElement("div");
      actions.className = "row-actions";
      const delBtn = document.createElement("button");
      delBtn.className = "icon-btn danger";
      delBtn.innerHTML = Icons.trash;
      delBtn.title = "Excluir pergunta";
      delBtn.addEventListener("click", async () => {
        if (!window.confirm("Excluir esta pergunta do banco?")) return;
        try {
          await apiFetch(`/qa/questions/${question.id}`, { method: "DELETE" });
          showToast("Pergunta excluída.");
          reload();
        } catch (err) {
          showToast(err.message || "Erro ao excluir.");
        }
      });
      actions.appendChild(delBtn);
      row.appendChild(actions);

      list.appendChild(row);
    });
  }

  // ---- Cadastrar novas perguntas ----
  const addTitle = document.createElement("h3");
  addTitle.textContent = "Cadastrar perguntas";
  addTitle.style.cssText = "margin-top:24px;margin-bottom:10px;";
  wrap.appendChild(addTitle);

  const addHint = document.createElement("p");
  addHint.style.cssText = "font-size:13px;color:#666;margin-bottom:10px;";
  addHint.textContent = "Cole abaixo um texto com as perguntas — uma por linha.";
  wrap.appendChild(addHint);

  const importTA = document.createElement("textarea");
  importTA.rows = 5;
  importTA.style.cssText = "width:100%;margin-bottom:10px;";
  importTA.placeholder = "What is your favorite hobby?\nWhat did you do last weekend?\n...";
  wrap.appendChild(importTA);

  const importErr = document.createElement("p");
  importErr.style.cssText = "color:#861E19;font-size:13px;";
  importErr.hidden = true;
  wrap.appendChild(importErr);

  const importBtn = document.createElement("button");
  importBtn.className = "btn btn-outline btn-sm";
  importBtn.textContent = "Cadastrar perguntas";
  importBtn.addEventListener("click", async () => {
    importErr.hidden = true;
    const text = importTA.value.trim();
    if (!text) { importErr.textContent = "Cole as perguntas acima."; importErr.hidden = false; return; }
    importBtn.disabled = true;
    importBtn.textContent = "Cadastrando...";
    try {
      await apiFetch("/qa/questions/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions_text: text }),
      });
      importTA.value = "";
      showToast("Perguntas cadastradas!");
      reload();
    } catch (err) {
      importErr.textContent = err.message || "Erro ao cadastrar.";
      importErr.hidden = false;
    } finally {
      importBtn.disabled = false;
      importBtn.textContent = "Cadastrar perguntas";
    }
  });
  wrap.appendChild(importBtn);

  container.innerHTML = "";
  container.appendChild(wrap);
  reload();
}
