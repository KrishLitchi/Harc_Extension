/* Harness Enterprise Advisor — structured PDF renderer.
 *
 * Direct jsPDF output is intentional. Browser print cannot guarantee an outline,
 * two-pass contents, internal destinations, or the requested filename.
 * This renderer is data-only: it receives the completed scan payload and never
 * performs an API request.
 */
(function(){
'use strict';

// v6.1.0: restore the pre-5.94 report choices. These are intentionally distinct
// publication treatments, not three near-identical colour swaps. Body copy stays
// in a clean sans face; `display` controls only editorial headings and pull quotes.
var THEMES={
  flagship:{name:'Flagship',paper:'#FFFFFF',ink:'#0B1220',body:'#1C2838',muted:'#5C6675',faint:'#939DAC',rule:'#D9DFE9',hair:'#E7EBF1',panel:'#F5F7FB',primary:'#1F5FFF',secondary:'#4B73D1',stone:'#AEB9C2',critical:'#DC2626',warning:'#C77700',good:'#0E9F6E',softCritical:'#FEE2E2',softWarning:'#FEF3C7',softGood:'#D1FAE5',editorial:'#7C2D3A',pullBg:'#F7ECEE',pullText:'#0B1220',accentText:'#FFFFFF',display:'times'},
  brand:{name:'Harness Brand',paper:'#FFFFFF',ink:'#0A122A',body:'#16224A',muted:'#5A6486',faint:'#9AA2BE',rule:'#CFD8F0',hair:'#E2E8F7',panel:'#F3F6FF',primary:'#0063F7',secondary:'#3B78D8',stone:'#ADB7D1',critical:'#DC2626',warning:'#C77700',good:'#0E9F6E',softCritical:'#FEE2E2',softWarning:'#FEF3C7',softGood:'#D1FAE5',editorial:'#7C2D3A',pullBg:'#F7ECEE',pullText:'#0A122A',accentText:'#FFFFFF',display:'helvetica'},
  slate:{name:'Slate',paper:'#0F1620',ink:'#EAF0F7',body:'#C6D2E2',muted:'#93A1B5',faint:'#6C7A90',rule:'#33404F',hair:'#26313F',panel:'#151D28',primary:'#5B8DEF',secondary:'#789FEF',stone:'#526174',critical:'#F87171',warning:'#FBBF24',good:'#34D399',softCritical:'#3B2028',softWarning:'#3A301B',softGood:'#17372E',editorial:'#F28B9B',pullBg:'#2A1C24',pullText:'#EAF0F7',accentText:'#0F1620',display:'helvetica'},
  serif:{name:'Boardroom Serif',paper:'#FBFAF7',ink:'#1A1613',body:'#3A322B',muted:'#6B5F53',faint:'#9A8C7C',rule:'#D8CFBF',hair:'#E7E1D6',panel:'#F3EFE7',primary:'#1D6B44',secondary:'#4C8066',stone:'#B5AA9A',critical:'#B33636',warning:'#B4700F',good:'#1D6B44',softCritical:'#FEE2E2',softWarning:'#FEF3C7',softGood:'#D1FAE5',editorial:'#7C2D3A',pullBg:'#F7ECEE',pullText:'#1A1613',accentText:'#FFFFFF',display:'times'}
};
var W=612,H=792,ML=64,MR=64,TOP=90,BOTTOM=728,CW=W-ML-MR;
var SECTION_TITLES={
  'V':'Value of Harness to the account',
  '1':'Executive summary','2':'Priority recommendations','3':'Remediation roadmap',
  '4':'Execution reliability','5':'Module performance across the estate',
  '6':'Security, approvals and governance','7':'Delegate fleet and resource efficiency',
  '8':'Pipeline architecture and standardisation','9':'Organisational maturity',
  '10':'Platform module adoption','11':'Audit activity and account-wide patterns',
  '12':'Maturity scoring methodology','13':'Findings register','14':'Scan coverage and data quality',
  'A':'Appendix — source evidence map'
};
var SECTION_SUB={
  'V':'Delivered value, licence gating and Harness AI',
  '1':'Condition of the account and the basis of analysis',
  '2':'Five recommendations, ranked and costed',
  '3':'Ninety-day sequence in three phases',
  '4':'Failure population, causes, ownership and per-module failure patterns',
  '5':'Slow pipelines and applicable optimisation levers for every licensed module (CI, CD, STO, IaCM)',
  '6':'Control coverage and gaps',
  '7':'Capacity, currency and idle inventory',
  '8':'Duplication, templates and reuse',
  '9':'Team-level readiness and shared dependencies',
  '10':'Entitlement against realised value',
  '11':'Governance signal across the estate',
  '12':'How the score is derived',
  '13':'Complete initiative population by category',
  '14':'Scope, limitations and exceptions',
  'A':'Original-to-redesigned traceability and retention'
};
var NAV_QUESTIONS={
  '4':'Why do executions fail?','5':'Where is module time being lost?','6':'Which controls are absent?',
  '7':'Is execution capacity healthy?','8':'Where should we standardise?',
  '9':'Which teams can absorb change?','10':'Which licensed value is unrealised?',
  '11':'What does account activity show?','12':'How is the score calculated?',
  '13':'What is the complete finding population?','14':'How reliable is the scan?',
  'A':'Where is the row-level evidence?'
};
var SOURCE_MAP=[
  ['Executive briefing and roadmap','1–5','Navigator','N','Rewritten and reprioritised; headline measures retained'],
  ['Findings by category','9–16','Section 13','13','Category totals retained; full initiative rows remain in the archive'],
  ['Quick wins and consolidation','17–18','Section 8','8','Consolidated into the single recommendation sequence'],
  ['Re-architecture and organisation','19–22','Section 8','8','Patterns rolled up; member rows remain in the archive'],
  ['Efficiency and cost','23','Section 5','5','Efficiency findings retained; no monetary estimate introduced'],
  ['Idle and empty projects','24','Section 7','7','Totals retained; complete list remains in the archive'],
  ['Team maturity and dependencies','25–30','Section 9','9','Team status retained; check-level rows remain in the archive'],
  ['Access and governance','31','Section 6','6','Findings and inventory totals retained'],
  ['Execution summary','32','Section 4','4','Module outcomes and trigger context retained'],
  ['CI performance and speed-up','33–36','Section 5','5','Slow CI pipeline cards with inline per-pipeline levers; standalone speedup playbook and combined action plan retired in v6.3.8'],
  ['Failure pattern analysis','37–53','Section 4','4','Clusters consolidated by owner; members remain in the archive'],
  ['Module adoption','54–63','Section 10','10','Capability state retained; enablement prose remains in the archive'],
  ['Delegate inventory and rollups','64–66','Section 7','7','Posture and data-quality exceptions retained'],
  ['Path to target','67–69','Section 2','2','One priority list replaces category-specific lists'],
  ['Score breakdown','70–75','Section 12','12','Category model retained; check rows remain in the archive'],
  ['Expert playbooks and coverage','76–77','Section 14','14','Guidance and scan limitations retained']
];

function arr(v){return Array.isArray(v)?v:[];}
function obj(v){return v&&typeof v==='object'?v:{};}
function num(v,d){var n=Number(v);return isFinite(n)?n:(d||0);}
function numOpt(v){if(v==null||v==='')return null;var n=Number(v);return isFinite(n)?n:null;}
function nfmt(v){return Math.round(num(v)).toLocaleString('en-US');}
// v6.3.50: exhibits that quote a total over the window used to print the window the scan ASKED
// for, even when the collection ceiling meant the data did not reach that far back. Two reports on
// one account then showed different totals while both claiming the same window, and the only way
// to find that out was to reverse-engineer it from the reconciliation buckets. This prints the
// span the figures were actually computed over, so two reports can be lined up directly.
function _pdfUtcDate(ts){
  var t = +ts || 0; if(!t) return '';
  var d = new Date(t);
  var M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return d.getUTCDate()+' '+M[d.getUTCMonth()]+' '+d.getUTCFullYear();
}
function pdfProvenanceNote(prov, extra){
  if(!prov || !(+prov.oldest_run_ts)) return '';
  var bits = ['SCAN PROVENANCE: runs actually collected span '+_pdfUtcDate(prov.oldest_run_ts)+' to '+_pdfUtcDate(prov.newest_run_ts)
    +' ('+nfmt(prov.effective_window_days)+' day(s))'];
  if(+prov.requested_window_days){
    bits.push(prov.window_short_of_request
      ? 'the scan asked for '+nfmt(prov.requested_window_days)+' day(s) and did not reach that far back, so every total here covers the shorter span'
      : 'matching the '+nfmt(prov.requested_window_days)+'-day window requested');
  }
  bits.push(prov.sample_capped
    ? 'the collection ceiling was hit, so this is a newest-first subset and older runs are absent'
    : 'the collection ceiling was not hit');
  if(extra) bits.push(extra);
  return bits.join(' \u00b7 ')+'. Quote these figures with this line attached - two scans of one account are only comparable when the spans and the ceiling match.';
}
function pct(a,b){return b?Math.round(100*a/b):0;}
/** Combined success % with optional literal rate when IgnoreFailed > 0. */
function dualRateLabel(combined, literal, ignoreFailed){
  if(combined==null||!isFinite(Number(combined))) return '\u2014';
  var s=Math.round(Number(combined))+'%';
  if((ignoreFailed||0)>0 && literal!=null && isFinite(Number(literal)))
    s+=' ('+Math.round(Number(literal))+'% success rate excluding ignore failures)';
  return s;
}
function rowDualSuccessRate(row){
  var ig=num(row&&row.ignoreFailed);
  var suc=num(row&&row.success);
  var completed=num(row&&row.completed, suc+ig+num(row&&row.failed)+num(row&&row.aborted));
  var combined=row&&row.successRate!=null?num(row.successRate):(completed?Math.round(100*(suc+ig)/completed):null);
  var literal=row&&row.literalSuccessRate!=null?num(row.literalSuccessRate):(completed?Math.round(100*suc/completed):null);
  return dualRateLabel(combined, literal, ig);
}
/** Account Overview companion cells for Reliability scoreboard (CD stage / CI builds). */
function overviewCompanionCells(mod, stage, builds){
  var key=String(mod||'').toUpperCase();
  if(key==='CD'&&stage&&stage.native){
    var vol=nfmt(stage.total)+' stage'+(stage.perDay!=null?' · '+stage.perDay+'/day':'');
    var suc=stage.stageSuccess!=null?('~'+stage.stageSuccess+'%'+(stage.cfr!=null&&stage.cfr>=0?' · CFR '+stage.cfr+'%':'')):'\u2014';
    return {volume:vol, success:suc};
  }
  if(key==='CI'&&builds&&builds.native){
    return {
      volume:nfmt(builds.total)+' builds'+(builds.perDay!=null?' · '+builds.perDay+'/day':''),
      success:builds.buildSuccess!=null?('~'+builds.buildSuccess+'%'):'\u2014'
    };
  }
  return {volume:'\u2014', success:'\u2014'};
}
function readPdfOverviewCompanions(m){
  var _V=obj(m.D.velocity_analysis);
  var _prov=obj(m.D.metric_provenance&&m.D.metric_provenance.deployment_stats);
  var _ciProv=obj(m.D.metric_provenance&&m.D.metric_provenance.ci_build_stats);
  if(String(_prov.parse_src||'')==='resources'||/resources-overview-count/i.test(String(_prov.api||''))) _prov={};
  var _native=(_V.source==='native'&&numOpt(_V.native_total_deployments)!=null&&numOpt(_V.native_total_deployments)>=0) ||
    (_prov.source==='native'&&numOpt(_prov.total)!=null&&numOpt(_prov.total)>=0);
  var _stageTotal=_native?(numOpt(_V.native_total_deployments)!=null?numOpt(_V.native_total_deployments):numOpt(_prov.total)):null;
  var _cfr=_native?(numOpt(_V.native_change_failure_rate)!=null?numOpt(_V.native_change_failure_rate):(numOpt(_prov.failure_rate)!=null?numOpt(_prov.failure_rate):-1)):-1;
  var _stageSuccess=_cfr>=0?Math.max(0,Math.min(100,Math.round(100-_cfr))):null;
  var _perDay=numOpt(_V.native_deploys_per_day)!=null?numOpt(_V.native_deploys_per_day):numOpt(_prov.deployment_rate);
  if((_perDay==null||(_perDay===0&&_stageTotal>0))&&_stageTotal!=null&&_stageTotal>0){
    var _wd=numOpt(m.FS.windowDays)||numOpt(m.E.window_days);
    if(_wd!=null&&_wd>0)_perDay=+(_stageTotal/_wd).toFixed(2);
  }
  var _ciNative=_ciProv.source==='native'&&numOpt(_ciProv.total)!=null&&numOpt(_ciProv.total)>=0;
  var _buildTotal=_ciNative?numOpt(_ciProv.total):null;
  var _buildSuccess=_ciNative&&numOpt(_ciProv.success_rate)!=null?Math.round(numOpt(_ciProv.success_rate)):null;
  var _buildPerDay=null;
  if(_ciNative&&_buildTotal!=null&&_buildTotal>0){
    var _wdB=numOpt(m.FS.windowDays)||numOpt(m.E.window_days);
    if(_wdB!=null&&_wdB>0)_buildPerDay=+(_buildTotal/_wdB).toFixed(2);
  }
  return {
    stage:_native?{native:true,total:_stageTotal,stageSuccess:_stageSuccess,cfr:_cfr,perDay:_perDay}:null,
    builds:_ciNative?{native:true,total:_buildTotal,buildSuccess:_buildSuccess,perDay:_buildPerDay}:null
  };
}
// v5.97.0: decode the HTML entities that recommendation copy commonly embeds so glyphs like
// arrows and comparison operators do not print as literal "&#8594;" / "&ge;" tokens.
var _ENT={
  '&nbsp;':' ','&amp;':'&','&quot;':'"','&#39;':"'",'&apos;':"'",'&lt;':'<','&gt;':'>',
  '&rarr;':'\u2192','&larr;':'\u2190','&uarr;':'\u2191','&darr;':'\u2193',
  '&hellip;':'\u2026','&mdash;':'\u2014','&ndash;':'\u2013','&bull;':'\u2022',
  '&ge;':'\u2265','&le;':'\u2264','&ne;':'\u2260','&plusmn;':'\u00b1',
  '&times;':'\u00d7','&middot;':'\u00b7','&check;':'\u2713','&cross;':'\u2717'
};
function _decEnt(s){
  return String(s).replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|[a-zA-Z]+);/g,function(m,d,x){
    if(d) return String.fromCharCode(parseInt(d,10));
    if(x) return String.fromCharCode(parseInt(x,16));
    return (_ENT[m]!=null)?_ENT[m]:m;
  });
}
// jsPDF's built-in Helvetica/Times fonts are WinAnsi fonts. Feeding them glyphs such as
// U+2265 (>=), U+2192 (arrow), emoji or other non-WinAnsi code points corrupts text metrics:
// splitTextToSize measures one width while doc.text emits a radically letter-spaced run.
// Keep the PDF typography deterministic by converting those glyphs to readable ASCII before
// either measurement or drawing. This also means table measurement and rendering always see
// exactly the same string.
function _pdfSafe(s){
  return String(s)
    .replace(/\u00a0/g,' ')
    .replace(/\u2192/g,' -> ').replace(/\u2190/g,' <- ')
    .replace(/\u2191/g,' up ').replace(/\u2193/g,' down ')
    .replace(/\u2265/g,'>=').replace(/\u2264/g,'<=').replace(/\u2260/g,'!=')
    .replace(/\u00b1/g,'+/-').replace(/\u2713/g,'Yes').replace(/\u2717/g,'No')
    .replace(/[\u2010-\u2015]/g,'-')
    .replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"')
    .replace(/\u2026/g,'...').replace(/\u2022/g,'*')
    .replace(/\u203a/g,'>').replace(/\u2039/g,'<').replace(/\u2248/g,'~').replace(/[\u25d0\u25cf\u25cb]/g,'')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g,'')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g,'?');
}
function txt(v){
  var s=String(v==null?'':v);
  // Strip only markup tags the Advisor emits. The previous broad /<[^>]*>/ expression could
  // erase ordinary comparison text between a "<" and a later ">".
  s=s.replace(/<\/?(?:a|b|br|code|div|em|i|li|ol|p|span|strong|ul)(?:\s[^>]*)?\/?>/gi,' ');
  return _pdfSafe(_decEnt(s)).replace(/\s+/g,' ').trim();
}
function clamp(s,n){s=txt(s);return s.length>n?s.slice(0,n-1)+'…':s;}
function titleLabel(s){
  return txt(s).replace(/\b\w/g,function(ch){return ch.toUpperCase();})
    .replace(/\bOpa\b/g,'OPA').replace(/\bSso\b/g,'SSO').replace(/\bCi\b/g,'CI')
    .replace(/\bCd\b/g,'CD').replace(/\bIacm\b/g,'IaCM').replace(/\bCv\b/g,'CV')
    .replace(/\bMl\b/g,'ML').replace(/\bIdp\b/g,'IDP').replace(/\bSrm\b/g,'SRM');
}
function filePart(v){return txt(v).replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'')||'account';}
function fileStamp(ts){
  var d=new Date(ts||Date.now()),p=function(v){return String(v).padStart(2,'0');};
  return d.getUTCFullYear()+p(d.getUTCMonth()+1)+p(d.getUTCDate())+'-'+p(d.getUTCHours())+p(d.getUTCMinutes());
}
function isoDate(ts){if(!ts)return 'Not recorded';try{return new Date(ts).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});}catch(e){return 'Not recorded';}}
function ms(ms){ms=num(ms);if(!ms)return '—';if(ms<60000)return Math.round(ms/1000)+'s';if(ms<3600000)return Math.round(ms/60000)+'m';return (ms/3600000).toFixed(1)+'h';}
function sum(list,fn){return arr(list).reduce(function(a,x){return a+num(fn(x));},0);}
function sevRank(s){return {critical:4,high:3,medium:2,low:1}[String(s||'').toLowerCase()]||0;}
function themeColor(t,s){s=String(s||'').toLowerCase();return s==='critical'?t.critical:s==='high'?t.warning:s==='good'||s==='present'||s==='ranked'?t.good:s==='medium'?t.muted:t.faint;}
function isPaidLicense(lic){
  lic=obj(lic);if(String(lic.status||'').toUpperCase()==='EXPIRED')return false;
  var edition=String(lic.edition||'').toUpperCase(),kind=String(lic.licenseType||'').toUpperCase();
  if(lic.trial===true||/TRIAL/.test(kind))return false;
  if(/^(FREE|COMMUNITY|TRIAL|UNKNOWN)$/.test(edition))return false;
  return lic.paid===true||/ENTERPRISE|TEAM|PAID/.test(edition+' '+kind);
}
function getScore(D){return num(D.score!=null?D.score:(D.score_model&&D.score_model.overall));}
function findings(D){return arr(D.initiatives&&D.initiatives.length?D.initiatives:D.opts);}
function findingCount(f){return num(f.count,(f.affected_items||[]).length||1);}
function effort(f){return num(f.effort_hours!=null?f.effort_hours:(f.effort&&f.effort.hours));}
// v6.3.57: mirrors haMagnitudeClusters in the analyzer. Leaf-step clusters are the better
// diagnosis but they are built from a capped sample of execution graphs, so they may only carry
// the occurrence counts when the analyzer marked that sample representative of the whole failure
// population. Otherwise the print tables read the population-wide message clusters, as they did
// before the leaf-step path started returning data.
function fdcRepresentative(e){
  if(typeof e.failure_detail_representative === 'boolean') return e.failure_detail_representative;
  var st=obj(e.failure_detail_stats), seen=num(st.fetched), pop=num(st.failedCount);
  return pop>0 && seen>0 ? (seen/pop)>=0.5 : false;
}
function failureClusters(D){
  var e=obj(D.execution_insights);
  var deep=arr(e.failure_detail_clusters), pop=arr(e.failure_clusters);
  if(deep.length && (fdcRepresentative(e) || !pop.length)) return deep;
  return pop.length?pop:deep;
}
function failureClustersMainline(D){
  var e=obj(D.execution_insights);
  return arr(e.failure_clusters_mainline);
}
function failureClustersMainlineCoverage(D){
  return obj(obj(D.execution_insights).failure_clusters_mainline_coverage);
}
function titleOf(f){return txt(f.issue||f.title||f.name||f.verdict||f.label||'Finding');}
function kpiValue(d,label){
  var k=arr(d&&d.kpis).filter(function(x){return String(x.label||'').toLowerCase()===String(label||'').toLowerCase();})[0];
  return k ? String(k.value==null?'—':k.value)+(k.unit==='%'?'%':'') : '—';
}

/**
 * Older/live payloads can contain a raw native-status row for IgnoreFailed while
 * execution_insights.summary omits the ignoreFailed property. Reconcile before
 * any PDF widget reads the summary so tiles, bars and tables share one contract:
 * IgnoreFailed stays visible as its own bucket and counts as successful.
 */
function reconcilePdfExecutionSummary(D,E,S){
  var out={};
  Object.keys(obj(S)).forEach(function(k){out[k]=S[k];});
  var lens=obj(D.usage_lens), basis=obj(lens.basis);
  var statuses=arr(obj(lens.platform).byStatus);
  var nativeIgnored=0;
  statuses.forEach(function(row){
    var key=String(row&&row.name||'').replace(/[\s_-]+/g,'').toUpperCase();
    if(/^(IGNOREFAILED|IGNOREFAILURE|FAILUREIGNORED)$/.test(key)) nativeIgnored+=num(row&&row.count);
  });
  // Only merge raw-status counts when both views describe the same execution
  // population. This prevents a partial/custom usage lens from contaminating
  // an otherwise complete summary.
  var samePopulation=num(basis.executions)>0 && num(basis.executions)===num(out.total);
  var ignored=Math.max(num(out.ignoreFailed),samePopulation?nativeIgnored:0);
  if(ignored!==num(out.ignoreFailed)) out.ignoreFailed=ignored;
  if(ignored>0){
    var success=num(out.success), failed=num(out.failed), aborted=num(out.aborted);
    out.completed=success+ignored+failed+aborted;
    out.excluded=num(out.inflight)+num(out.other);
    out.successRate=out.completed?Math.round(100*(success+ignored)/out.completed):0;
    out.literalSuccessRate=out.completed?Math.round(100*success/out.completed):0;
    out.failureRate=out.completed?Math.round(100*failed/out.completed):0;
  }
  return out;
}

function makeModel(D,meta){
  D=obj(D);meta=obj(meta);
  var F=findings(D), E=obj(D.execution_insights), S=reconcilePdfExecutionSummary(D,E,obj(E.summary)), FS=obj(D.execution_fetch_stats||E.fetch_stats);
  var start=E.window_start_ts||FS.windowStartTs, end=E.window_end_ts||FS.windowEndTs||D.generated_at||Date.now();
  var scope=obj(meta.scope);
  var sev={critical:0,high:0,medium:0,low:0};
  F.forEach(function(f){var k=String(f.severity||'low').toLowerCase();if(sev[k]!=null)sev[k]++;});
  var priorities=arr(D.top_plays).slice(0,5);
  if(priorities.length<5){
    F.slice().sort(function(a,b){return sevRank(b.severity)-sevRank(a.severity)||findingCount(b)-findingCount(a);}).forEach(function(f){
      if(priorities.length<5&&priorities.indexOf(f)<0)priorities.push(f);
    });
  }
  var moduleRows=arr(E.reliability_by_module);
  // v6.2.1: the full classified table keeps every bucket so run totals reconcile, but the
  // executive "licensed module" bullet chart must not present internal PMS/CORE/NG services or
  // the residual Other bucket as customer entitlements.
  var _licensedMap=obj(D.licensed_modules);
  var _licenseGate=!!(D.license_gate_active&&D.licensed_modules);
  var licensedModuleRows=moduleRows.filter(function(row){
    var key=String(row.module||'').toUpperCase().replace(/[^A-Z]/g,'');
    if(/^(PMS|CORE|NG|PLATFORM|OTHER)$/.test(key)) return false;
    if(!_licenseGate) return true;
    if(key==='IA'||key==='IAC') key='IACM';
    if(key==='SCS') key='SSCA';
    if(key==='CF'||key==='FME') key='FF';
    return !!_licensedMap[key];
  });
  var cats={};
  F.forEach(function(f){var c=txt(f.category||'Other')||'Other';if(!cats[c])cats[c]={name:c,count:0,affected:0,effort:0,critical:0,high:0};cats[c].count++;cats[c].affected+=findingCount(f);cats[c].effort+=effort(f);if(f.severity==='critical')cats[c].critical++;if(f.severity==='high')cats[c].high++;});
  var limits=arr(scope.limits);
  if(!limits.length){
    limits=[
      'window '+num(FS.windowDays||E.window_days,30)+' day(s)',
      FS.runCapIsAll?'no run cap below memory ceiling':'newest '+nfmt(FS.runCap||12000)+' runs',
      FS.projectCapIsAll?'all active projects':nfmt(FS.projectCap||250)+' most-active projects',
      FS.runsPerProjectIsAll?'no per-project page limit':nfmt(FS.maxRunsPerProject||200)+' recent runs per project'
    ];
  }
  return {
    D:D,meta:meta,account:txt(D.account_id||'account'),version:meta.version||D.analyzer_version||'',
    score:getScore(D),generated:D.generated_at||Date.now(),start:start,end:end,
    observation:(start&&end)?isoDate(start)+' – '+isoDate(end)+' (UTC)':'Observation period not recorded',
    scope:scope,FS:FS,E:E,S:S,F:F,sev:sev,priorities:priorities,moduleRows:moduleRows,licensedModuleRows:licensedModuleRows,
    cats:Object.keys(cats).map(function(k){return cats[k];}).sort(function(a,b){return b.count-a.count;}),
    clusters:failureClusters(D),limits:limits,
    sampled:scope.sampled!=null?scope.sampled:(FS.executionSetComplete===false||!!FS.capHit||!!FS.projectHistoryTruncated||!!FS.budgetHit),
    totalRuns:num(S.total||FS.executionsFetched),criticalSecurity:F.filter(function(f){return f.severity==='critical'&&String(f.category||'').toLowerCase()==='security';})
  };
}

function Renderer(model,edition,theme){
  var J=window.jspdf&&window.jspdf.jsPDF;
  if(!J)throw new Error('PDF engine is unavailable. Reload the extension and try again.');
  this.m=model;this.edition=edition;this.t=THEMES[theme]||THEMES.flagship;this.theme=theme;
  this.doc=new J({orientation:'portrait',unit:'pt',format:'letter',compress:true,putOnlyUsedFonts:true});
  this.doc.setFillColor(this.t.paper);this.doc.rect(0,0,W,H,'F');
  this.y=TOP;this.page=1;this.sectionPages={};this.pageLabels={1:''};this.contentsPage=0;this.navigatorPage=0;
  this.links=[];this.extLinks=[];this.exhibitNo=0;this.currentSection='';this.started=true;this.graphics=[];
  this.doc.setProperties({title:'Account Health and Value Review — '+edition,author:'Harness Enterprise Advisor '+model.version,subject:'Account '+model.account+' · '+model.observation,creator:'Harness Enterprise Advisor'});
}
Renderer.prototype.font=function(fam,style,size,color){
  // charSpace is graphics state in jsPDF. Tracked labels intentionally change it, so reset it
  // before every ordinary text operation to prevent spacing leaking into body/table text.
  try{if(this.doc.setCharSpace)this.doc.setCharSpace(0);}catch(e){}
  var face=fam==='mono'?'courier':fam==='serif'?'times':fam==='display'?(this.t.display||'helvetica'):'helvetica';
  this.doc.setFont(face,style||'normal');
  this.doc.setFontSize(size||10.2);this.doc.setTextColor(color||this.t.body);
};
Renderer.prototype.line=function(x1,y1,x2,y2,c,w){this.doc.setDrawColor(c||this.t.rule);this.doc.setLineWidth(w||0.6);this.doc.line(x1,y1,x2,y2);};
Renderer.prototype.wrap=function(s,w,size,fam,style){
  w=w||CW;this.font(fam||'sans',style||'normal',size||10.2);
  var raw=this.doc.splitTextToSize(txt(s),w),out=[],self=this;
  // splitTextToSize can leave a URL or identifier wider than its cell. Hard-wrap only those
  // residual runs; normal word wrapping remains untouched.
  arr(raw).forEach(function(line){
    line=String(line);
    while(line && self.doc.getTextWidth(line)>w+0.1){
      var lo=1,hi=line.length,best=1;
      while(lo<=hi){
        var mid=(lo+hi)>>1;
        if(self.doc.getTextWidth(line.slice(0,mid))<=w){best=mid;lo=mid+1;}else hi=mid-1;
      }
      out.push(line.slice(0,best));line=line.slice(best);
    }
    if(line||!out.length)out.push(line);
  });
  return out;
};
Renderer.prototype.addPage=function(label){
  if(this.started){this.doc.addPage();this.page++;}else this.started=true;
  this.doc.setFillColor(this.t.paper);this.doc.rect(0,0,W,H,'F');
  this.y=TOP;this.currentSection=label||this.currentSection;this.pageLabels[this.page]=this.currentSection;
};
Renderer.prototype.ensure=function(h){
  if(this.y+h>BOTTOM){this.addPage(this.currentSection);}
};
Renderer.prototype.para=function(s,opt){
  opt=opt||{};var size=opt.size||10.5,lead=opt.leading||15.6,w=opt.width||CW,x=opt.x||ML;
  var lines=this.wrap(s,w,size,opt.family||'sans',opt.style||'normal');this.ensure(lines.length*lead+4);
  this.font(opt.family||'sans',opt.style||'normal',size,opt.color||this.t.body);
  this.doc.text(lines,x,this.y+size*0.85,{lineHeightFactor:lead/size});
  this.y+=lines.length*lead+(opt.after==null?9:opt.after);
};
Renderer.prototype.heading=function(s,size){
  size=size||13;
  var lead=size*1.22,lines=this.wrap(s,CW,size,'display','bold');
  this.ensure(14+lines.length*lead+12);this.y+=14;
  this.font('display','bold',size,this.t.ink);
  this.doc.text(lines,ML,this.y+size*0.85,{lineHeightFactor:lead/size});
  this.y+=lines.length*lead+12;
};
Renderer.prototype.subheading=function(s,size,minBody){
  size=size||18;
  var lines=this.wrap(s,CW,size,'display','bold');
  this.ensure(18+lines.length*size*1.22+12+(minBody||64));this.heading(s,size);
};
Renderer.prototype.tracked=function(s,x,y,size,color){
  this.font('sans','bold',size||7,color||this.t.muted);
  this.doc.text(txt(s).toUpperCase(),x,y,{charSpace:1.3});
  try{if(this.doc.setCharSpace)this.doc.setCharSpace(0);}catch(e){}
};
Renderer.prototype.section=function(id,standfirst){
  this.currentSection='Section '+id+'  '+SECTION_TITLES[id];this.addPage(this.currentSection);
  this.sectionPages[id]=this.page;
  // Optional executive boundary belongs on the section page itself. Previously section1 added
  // a page for the opening band and section() immediately added another, leaving a nearly blank
  // page containing only "EXECUTIVE REPORT - BEGINS".
  if(this._nextBoundary){
    var _nb=this._nextBoundary;this._nextBoundary=null;
    this.boundaryBand(_nb.text,_nb.tone,_nb.note);
  }
  var by=this.y+10;
  this.doc.setFillColor(this.t.primary);this.doc.rect(ML-12,by-10,8,32,'F');
  this.tracked('SECTION '+id,ML,by,7.5,this.t.muted);
  this.y+=28;
  // v6.1.0: measured section title. Long titles now wrap inside a reserved column instead of
  // running past the right margin (the old 26pt/2pt-tracking one-line title overflowed at
  // ~527pt against a 484pt column). Watermark digit sits inside the margin, aligned to the
  // final title line, at a subtler weight so it never competes with the title itself.
  var _titleWidth=CW-52, _titleSize=22, _titleLead=_titleSize*1.14;
  var _titleLines=this.wrap(SECTION_TITLES[id],_titleWidth,_titleSize,'display','normal');
  this.font('display','normal',_titleSize,this.t.ink);
  this.doc.text(_titleLines,ML,this.y+_titleSize*0.85,{lineHeightFactor:_titleLead/_titleSize});
  var _titleH=_titleLines.length*_titleLead;
  this.font('sans','bold',28,this.t.hair);
  this.doc.text(String(id),W-MR,this.y+_titleSize*0.85+(_titleLines.length-1)*_titleLead,{align:'right'});
  this.y+=_titleH+8;
  this.line(ML,this.y,W-MR,this.y,this.t.ink,1.2);this.y+=14;
  this.para(standfirst||SECTION_SUB[id],{size:10.6,leading:16,width:CW-35,after:18});
};
Renderer.prototype.exhibit=function(title,keepHeight){
  // Keep every exhibit caption with a meaningful first portion of the visual/table that follows.
  // A caption alone at the foot of a page is not useful navigation.
  this.exhibitNo++;this.ensure(38+(keepHeight==null?72:keepHeight));this.y+=10;
  // Thin rule above each exhibit caption
  this.line(ML,this.y+2,W-MR,this.y+2,this.t.hair,1.0);
  this.y+=6;
  this.tracked('EXHIBIT '+this.exhibitNo,ML,this.y+7,7.4,this.t.primary);
  this.font('sans','bold',9.5,this.t.ink);this.doc.text(clamp(title,80),ML+64,this.y+7);
  this.y+=18;
};
Renderer.prototype.note=function(s){
  var lines=this.wrap(s,CW,7.8,'sans','italic');this.ensure(lines.length*10.4+10);
  this.font('sans','italic',7.8,this.t.faint);
  this.doc.text(lines,ML,this.y+7,{lineHeightFactor:10.4/7.8});
  this.y+=lines.length*10.4+8;
};
Renderer.prototype.callout=function(title,text,tone){
  var col=tone==='critical'?this.t.critical:tone==='warning'?this.t.warning:tone==='good'?this.t.good:tone==='muted'?this.t.faint:this.t.primary;
  var allLines=this.wrap(text,CW-32,9.6,'sans','normal'),first=true,self=this;
  function draw(tLines,lines){
    var lineH=tLines.length*13.6+lines.length*13.6;
    var h=18+lineH+12;
    self.doc.setFillColor(self.t.panel);self.doc.rect(ML,self.y,CW,h,'F');
    self.doc.setFillColor(col);self.doc.rect(ML,self.y,3,h,'F');
    self.font('sans','bold',9.6,self.t.ink);
    self.doc.text(tLines,ML+16,self.y+20,{lineHeightFactor:1.45});
    self.font('sans','normal',9.6,self.t.body);
    self.doc.text(lines,ML+16,self.y+20+tLines.length*13.6+4,{lineHeightFactor:1.45});
    self.y+=h+12;
  }
  do{
    var titleLines=this.wrap((first?title:title+' (continued)')+'.',CW-32,9.6,'sans','bold');
    var wholeH=18+titleLines.length*13.6+allLines.length*13.6+12;
    if(wholeH+8<=BOTTOM-this.y){draw(titleLines,allLines);allLines=[];break;}
    if(this.y>TOP){this.addPage(this.currentSection);continue;}
    var maxLines=Math.max(1,Math.floor((BOTTOM-this.y-30-titleLines.length*13.6)/13.6));
    draw(titleLines,allLines.splice(0,maxLines));
    first=false;
    if(allLines.length)this.addPage(this.currentSection);
  }while(allLines.length);
};
Renderer.prototype.metrics=function(items){
  var count=Math.min(4,items.length),cw=CW/count,pad=8,cardW=cw-pad,self=this;
  var labLines=items.slice(0,count).map(function(it){return self.wrap(it.label||'',cardW-16,7.2,'sans','bold');});
  var noteLines=items.slice(0,count).map(function(it){return it.note?self.doc.splitTextToSize(txt(it.note),cardW-16):[];});
  var maxLab=Math.max.apply(null,labLines.map(function(l){return l.length;}).concat([1]));
  var maxNote=Math.max.apply(null,noteLines.map(function(l){return l.length;}).concat([0]));
  var h=Math.max(90, 18 /*top pad*/ + 26 /*value*/ + 10 + maxLab*9.5 + 8 + maxNote*9 + 12);
  this.ensure(h+18);
  for(var i=0;i<count;i++){
    var it=items[i],x=ML+i*cw,col=it.color||this.t.primary;
    this.doc.setFillColor(this.t.panel);this.doc.rect(x,this.y,cardW,h,'F');
    this.doc.setFillColor(col);this.doc.rect(x,this.y,cardW,5,'F');
    // Subtle bottom border
    this.doc.setDrawColor(this.t.hair);this.doc.setLineWidth(0.5);this.doc.line(x,this.y+h,x+cardW,this.y+h);
    var cy=this.y+18;
    this.font('display','normal',20,this.t.ink);
    this.doc.text(clamp(it.value,18),x+9,cy+20);
    cy+=30;
    this.font('sans','bold',7.2,this.t.ink);
    this.doc.text(labLines[i],x+9,cy+6,{charSpace:0.7,lineHeightFactor:1.35});
    cy+=labLines[i].length*9.5+4;
    if(it.note){
      this.font('sans','normal',7.2,this.t.faint);
      this.doc.text(noteLines[i],x+9,cy+6,{lineHeightFactor:1.28});
    }
  }
  this.y+=h+18;
};
Renderer.prototype.table=function(headers,rows,widths,opt){
  opt=opt||{};var size=Math.max(7.8,opt.size||8.5),lead=Math.max(size*1.3,opt.leading||11.2),padX=4,self=this;
  var widthTotal=arr(widths).reduce(function(a,w){return a+(+w||0);},0);
  if(widthTotal>CW)widths=widths.map(function(w){return typeof w==='number'?w*CW/widthTotal:w;});
  var headerSize=7.4,headerLead=9.0;
  var headerCells=headers.map(function(h,i){return widths[i]===0?[]:self.wrap(h,(widths[i]||60)-padX*2,headerSize,'sans','bold');});
  var headerLineCount=Math.max.apply(null,headerCells.map(function(x){return x.length;}).concat([1]));
  var headerHeight=headerLineCount*headerLead+5;
  var prepared=arr(rows).map(function(row){
    var cells=row.map(function(c,i){return widths[i]===0?[]:self.wrap(c,(widths[i]||60)-padX*2,size,'sans');});
    var lineCount=Math.max.apply(null,cells.map(function(x){return x.length;}).concat([1]));
    return {row:row,cells:cells,height:lineCount*lead+10};
  });
  function head(firstHeight){
    self.ensure(headerHeight+4+(firstHeight||0));
    // Filled header background
    self.doc.setFillColor(self.t.panel);self.doc.rect(ML,self.y,CW,headerHeight,'F');
    var x=ML;
    headers.forEach(function(h,i){
      if(widths[i]===0){x+=widths[i];return;}
      self.font('sans','bold',headerSize,self.t.muted);
      self.doc.text(headerCells[i],x+padX,self.y+headerSize,{lineHeightFactor:headerLead/headerSize});
      x+=widths[i];
    });
    self.y+=headerHeight;self.line(ML,self.y,W-MR,self.y,self.t.ink,0.7);self.y+=4;
  }
  var total=headerHeight+4+sum(prepared,function(p){return p.height;})+8;
  if(opt.keepTogether&&total<=BOTTOM-TOP&&self.y+total>BOTTOM)self.addPage(self.currentSection);
  head(sum(prepared.slice(0,Math.min(prepared.length,opt.minRowsOnPage||2)),function(p){return p.height;}));
  prepared.forEach(function(p,idx){
    var row=p.row,rh=p.height;
    var remaining=prepared.length-idx,fit=0,space=BOTTOM-self.y;
    for(var fi=idx;fi<prepared.length&&prepared[fi].height<=space;fi++){
      fit++;space-=prepared[fi].height;
    }
    // Avoid stranding one final row (or a tiny tail requested by minRowsOnPage) on the next page.
    // Break before the current row when the remainder can stay together on a fresh page.
    var minRows=opt.minRowsOnPage||2;
    if(self.y>TOP+headerHeight+4 && remaining>fit && fit>0 && fit<minRows){
      self.addPage(self.currentSection);head();fit=0;
    }else if(self.y>TOP+headerHeight+4 && remaining<=minRows && fit<remaining){
      self.addPage(self.currentSection);head();fit=0;
    }
    if(self.y+rh>BOTTOM){self.addPage(self.currentSection);head();}
    // Alternating row background for even rows
    if(idx%2===0){self.doc.setFillColor(self.t.panel);self.doc.rect(ML,self.y,CW,rh,'F');}
    var x=ML;
    row.forEach(function(c,i){
      if(widths[i]===0){x+=widths[i];return;}
      var lines=p.cells[i];
      var _urlTarget=(opt.urlMap&&opt.urlMap[i]!=null)?opt.urlMap[i]:(i===opt.urlCol?opt.urlTarget:null);
      var _isUrl=_urlTarget!=null&&!!row[_urlTarget];
      var _isInternal=i===opt.linkCol&&!!row[opt.targetCol];
      self.font('sans',(i===0&&opt.boldFirst)||_isUrl||_isInternal?'bold':'normal',size,(_isUrl||_isInternal)?self.t.primary:self.t.body);
      self.doc.text(lines,x+padX,self.y+5+size*0.8,{lineHeightFactor:lead/size});
      if(_isUrl||_isInternal){
        lines.forEach(function(lineText,li){
          var _uw=Math.min(widths[i]-padX*2,self.doc.getTextWidth(String(lineText)));
          self.line(x+padX,self.y+7+size*0.8+li*lead,x+padX+_uw,self.y+7+size*0.8+li*lead,self.t.primary,0.45);
        });
      }
      if(i===opt.linkCol){self.links.push({page:self.page,x:x,y:self.y,w:widths[i],h:rh,target:row[opt.targetCol]});}
      if(_urlTarget!=null){var _eu=row[_urlTarget];if(_eu)self.extLink(self.page,x,self.y,widths[i],rh,_eu);}
      x+=widths[i];
    });
    self.y+=rh;
    self.line(ML,self.y,W-MR,self.y,self.t.hair,0.45);
  });
  this.y+=8;
};
Renderer.prototype.tableHeight=function(rows,widths,opt){
  opt=opt||{};var size=Math.max(7.8,opt.size||8.5),lead=Math.max(size*1.3,opt.leading||11.2),self=this;
  return 25+sum(arr(rows),function(row){
    var count=1;
    row.forEach(function(c,i){if(widths[i]!==0)count=Math.max(count,self.wrap(c,(widths[i]||60)-8,size,'sans').length);});
    return count*lead+10;
  });
};
Renderer.prototype.stacked=function(items){
  var total=sum(items,function(x){return x.value;})||1,x=ML,h=13,self=this;
  this.graphics.push({type:'stacked',section:this.currentSection,values:items.map(function(it){return {label:txt(it.label),value:num(it.value)};})});
  // Precompute legend height including wrap to next line if needed.
  var legendLabels=items.map(function(it){return it.label+'  '+nfmt(it.value);});
  var legendW=legendLabels.reduce(function(sum,l){self.font('sans','normal',7.3,self.t.body);return sum+self.doc.getTextWidth(l)+30;},0);
  var legendRows=Math.max(1,Math.ceil(legendW/CW));
  this.ensure(h+8+legendRows*14+6);
  items.forEach(function(it){
    var w=CW*it.value/total;
    self.doc.setFillColor(it.color);self.doc.rect(x,self.y,w,h,'F');
    if(w>55){self.font('sans','bold',6.2,self.t.accentText);self.doc.text(Math.round(100*it.value/total)+'%',x+w/2,self.y+h*0.7,{align:'center'});}
    x+=w;
  });
  var ly=this.y+h+14,lx=ML;
  items.forEach(function(it){
    var label=it.label+'  '+nfmt(it.value);
    self.font('sans','normal',7.3,self.t.body);
    var lw=self.doc.getTextWidth(label);
    if(lx+lw+30>W-MR){lx=ML;ly+=14;}
    self.doc.setFillColor(it.color);self.doc.circle(lx+3,ly-3,3,'F');
    self.doc.text(label,lx+10,ly);
    lx+=lw+30;
  });
  this.y=ly+8;
};
Renderer.prototype.bars=function(items){
  var mx=Math.max.apply(null,arr(items).map(function(x){return num(x.value);}).concat([1])),lab=185,bw=CW-lab-65,self=this;
  this.graphics.push({type:'bars',section:this.currentSection,values:arr(items).map(function(it){return {label:txt(it.label),value:num(it.value)};})});
  this.ensure(items.length*20+14);
  items.forEach(function(it){
    self.font('sans','normal',7.8,self.t.body);
    self.doc.text(clamp(it.label,42),ML,self.y+10);
    self.doc.setFillColor(self.t.hair);self.doc.rect(ML+lab,self.y+5,bw,7,'F');
    var value=num(it.value);
    if(value>0){self.doc.setFillColor(it.color||self.t.primary);self.doc.rect(ML+lab,self.y+5,bw*value/mx,7,'F');}
    self.font('sans','bold',7.5,self.t.ink);
    self.doc.text(txt(it.printed!=null?it.printed:nfmt(it.value)),W-MR,self.y+10,{align:'right'});
    self.y+=20;
  });
  this.y+=10;
};
Renderer.prototype.lineChart=function(items,opt){
  items=arr(items);opt=opt||{};
  if(items.length<2)return false;
  var vals=items.map(function(x){return num(x.value);}),mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
  if(!isFinite(mn)||!isFinite(mx))return false;
  this.graphics.push({type:'line',section:this.currentSection,values:items.map(function(it){return {label:txt(it.label),value:num(it.value)};})});
  var h=opt.height||92,x0=ML,y0=this.y+8,w=CW,pad=8,self=this,range=Math.max(1,mx-mn);
  this.ensure(h+30);
  [0,.5,1].forEach(function(f){var y=y0+pad+(h-2*pad)*f;self.line(x0,y,x0+w,y,self.t.hair,.35);});
  var pts=items.map(function(it,i){return {
    x:x0+(items.length===1?0:i*w/(items.length-1)),
    y:y0+pad+(h-2*pad)*(1-(num(it.value)-mn)/range)
  };});
  this.doc.setDrawColor(opt.color||this.t.primary);this.doc.setLineWidth(1.5);
  for(var i=1;i<pts.length;i++)this.doc.line(pts[i-1].x,pts[i-1].y,pts[i].x,pts[i].y);
  pts.forEach(function(p,i){if(i===0||i===pts.length-1||i%Math.max(1,Math.floor(pts.length/6))===0){self.doc.setFillColor(opt.color||self.t.primary);self.doc.circle(p.x,p.y,1.8,'F');}});
  this.font('sans','normal',6.2,this.t.faint);
  this.doc.text(txt(items[0].label||''),x0,y0+h+11);
  this.doc.text(txt(items[items.length-1].label||''),x0+w,y0+h+11,{align:'right'});
  this.y=y0+h+18;
  return true;
};
Renderer.prototype.rangeChart=function(items,reference){
  items=arr(items).slice(0,10);
  if(!items.length){this.para('No CI duration distribution was available for this scan.');return;}
  this.graphics.push({type:'range',section:this.currentSection,reference:num(reference),values:items.map(function(it){return {label:txt(it.label),low:num(it.low),high:num(it.high)};})});
  var mx=Math.max.apply(null,items.map(function(x){return num(x.high);}).concat([60])),lab=210,bw=CW-lab-66,self=this;
  var chartH=items.length*22+8;
  this.ensure(chartH+26);
  var axisY=this.y+8;
  var chartTop=this.y+18, chartBottom=chartTop+chartH;
  [0,.25,.5,.75,1].forEach(function(f){
    var x=ML+lab+bw*f;
    self.line(x,chartTop,x,chartBottom,self.t.hair,.35);
    self.font('sans','normal',6,self.t.faint);
    self.doc.text(Math.round(mx*f)+'m',x,axisY,{align:'center'});
  });
  if(reference){
    var rx=ML+lab+bw*reference/mx;
    this.doc.setLineDashPattern([2,2],0);
    this.line(rx,chartTop,rx,chartBottom,this.t.warning,.8);
    this.doc.setLineDashPattern([],0);
  }
  items.forEach(function(it,i){
    var y=chartTop+10+i*22;
    self.font('sans','normal',7.3,self.t.body);
    self.doc.text(clamp(it.label,44),ML,y+2);
    var x1=ML+lab+bw*num(it.low)/mx,x2=ML+lab+bw*num(it.high)/mx;
    self.line(x1,y,x2,y,self.t.secondary,2);
    self.doc.setFillColor(self.t.paper);self.doc.setDrawColor(self.t.primary);self.doc.circle(x1,y,3,'FD');
    self.doc.setFillColor(num(it.high)>=60?self.t.critical:self.t.primary);self.doc.circle(x2,y,3,'F');
    self.font('sans','bold',7,self.t.ink);
    self.doc.text(num(it.low).toFixed(1)+' – '+num(it.high).toFixed(1)+'m',W-MR,y+2,{align:'right'});
  });
  this.y=chartBottom+8;
  // Reset font so callers don't inherit the last label size/weight
  this.font('sans','normal',8.5,this.t.body);
};
Renderer.prototype.cover=function(){
  var m=this.m,t=this.t,ed=this.edition==='brief'?'Executive Brief':this.edition==='detailed'?'Detailed Report':'Complete Report';
  this.line(ML,78,W-MR,78,t.primary,2);
  this.doc.setFillColor(t.primary);this.doc.roundedRect(ML,91,16,16,3,3,'F');
  this.font('sans','bold',8,t.accentText);this.doc.text('H',ML+8,102,{align:'center'});
  this.tracked('HARNESS ENTERPRISE ADVISOR',ML+24,102,7.2,t.ink);
  this.font('sans','normal',8,t.muted);this.doc.text(t.name+'  ·  Analyzer v'+m.version,W-MR,99,{align:'right'});
  this.font('display','normal',34,t.ink);this.doc.text(['Account health and','value review'],ML,285,{lineHeightFactor:1.2});
  this.line(ML,373,ML+150,373,t.rule,.8);this.tracked(ed,ML,400,11,t.primary);

  // v6.0.6 CHANGE 1A: 4-stat data-coverage strip
  var _windowDays=num(m.FS.windowDays||m.E.window_days,30);
  var _statVals=[
    _windowDays+'-day analysis',
    nfmt(m.D.execution_count||m.D.total_executions||m.totalRuns)+' executions',
    nfmt(m.D.pipeline_count||m.D.total_pipelines)+' pipelines',
    nfmt(m.D.project_count||m.D.projects_scanned)+' projects'
  ];
  var _statLabels=['ANALYSIS WINDOW','EXECUTIONS','PIPELINES','PROJECTS'];
  var _sw=Math.floor(CW/4)-4,_sh=36,_sy=413,_sxStart=ML;
  for(var _si=0;_si<4;_si++){
    var _sx=_sxStart+_si*(_sw+4);
    this.doc.setFillColor(t.panel);this.doc.rect(_sx,_sy,_sw,_sh,'F');
    this.doc.setFillColor(t.primary);this.doc.rect(_sx,_sy,_sw,2,'F');
    this.font('sans','bold',9.5,t.ink);this.doc.text(clamp(_statVals[_si],24),_sx+6,_sy+17);
    this.tracked(_statLabels[_si],_sx+6,_sy+30,5.5,t.muted);
  }

  // v6.0.6 CHANGE 1B: timeline bar below stat strip
  var _tby=_sy+_sh+8;
  this.tracked('OBSERVATION WINDOW',ML+CW/2,_tby-2,5.5,t.muted);
  try{if(this.doc.setCharSpace)this.doc.setCharSpace(0);}catch(e){}
  this.doc.setFillColor(t.hair);this.doc.roundedRect(ML,_tby+2,CW,6,3,3,'F');
  this.doc.setFillColor(t.primary);this.doc.roundedRect(ML,_tby+2,CW,6,3,3,'F');
  var _obsStr=m.observation||'';
  var _obsParts=_obsStr.split('\u2013');
  var _startLabel=m.D.window_start||(_obsParts[0]?_obsParts[0].trim():'');
  var _endLabel=m.D.window_end||(_obsParts[1]?_obsParts[1].replace(/\(UTC\)/i,'').trim():isoDate(m.generated));
  this.font('sans','normal',6.5,t.muted);
  this.doc.text(clamp(_startLabel,38),ML,_tby+17);
  this.doc.text(clamp(_endLabel,38),W-MR,_tby+17,{align:'right'});

  // v6.0.6 CHANGE 1C: larger maturity score pill (height 40pt, font 26pt, border 1.5pt)
  this.tracked('ACCOUNT MATURITY',W-MR-120,287,5.8,t.muted);
  this.doc.setFillColor(t.panel);this.doc.roundedRect(W-MR-132,292,136,40,6,6,'F');
  this.doc.setDrawColor(t.primary);this.doc.setLineWidth(1.5);this.doc.roundedRect(W-MR-132,292,136,40,6,6,'S');
  this.font('display','bold',26,t.primary);this.doc.text(Math.round(m.score)+' / 100',W-MR,322,{align:'right'});
  this.doc.setFillColor(t.hair);this.doc.roundedRect(W-MR-120,340,120,9,4,4,'F');this.doc.setFillColor(t.primary);this.doc.roundedRect(W-MR-120,340,120*Math.max(0,Math.min(100,m.score))/100,9,4,4,'F');

  var blurb=this.edition==='brief'?'A decision document for account leadership and the Harness account team. It states the condition of the account, five prioritised recommendations and a ninety-day sequence.':
    this.edition==='detailed'?'The evidence base for the account review. Eleven analytical sections substantiate the decision brief without reprinting its priority list.':
    'The Executive Brief and Detailed Report in one document: the condition of the account and five prioritised recommendations, followed by the evidence sections that substantiate them.';
  this.font('sans','normal',10.6,t.body);this.doc.text(this.doc.splitTextToSize(blurb,350),ML,500,{lineHeightFactor:1.55});

  // v6.1.0: cover metadata now wraps on word boundaries. The old clamp(value, 34/36) rule
  // truncated real-world values like "Harness Enterprise Advisor, automated analysis" mid-word.
  // Rows measure first, the panel expands to fit, and long values wrap across as many lines as
  // needed inside the column. No value is ever cut.
  var _mRows=[
    ['ACCOUNT',m.account],
    ['OBSERVATION PERIOD',m.observation],
    ['REPORT DATE',isoDate(m.generated)],
    ['PREPARED BY','Harness Enterprise Advisor, automated analysis'],
    ['CLASSIFICATION','Confidential \u2014 client and Harness account team']
  ];
  var _mColW=Math.floor((CW-24)/2);
  var _mkx=[ML+8,ML+_mColW+20];
  var _mColValW=_mColW-16;
  var _selfCov=this;
  var _mRowH=_mRows.map(function(pair){
    _selfCov.font('sans','normal',8.5,t.ink);
    var lines=_selfCov.doc.splitTextToSize(txt(pair[1]),_mColValW);
    return {lines:lines,h:Math.max(24,12+lines.length*10.6)};
  });
  var _h1=_mRowH[0].h+_mRowH[1].h+_mRowH[2].h;
  var _h2=_mRowH[3].h+_mRowH[4].h;
  var _mh=Math.max(_h1,_h2)+18;
  var _my=Math.max(612,730-_mh);
  this.line(ML,_my-6,W-MR,_my-6,t.rule,.6);
  this.doc.setFillColor(t.panel);this.doc.rect(ML,_my,CW,_mh,'F');
  [[0,3],[3,5]].forEach(function(range,ci){
    var _cy=_my+12;
    for(var i=range[0];i<range[1];i++){
      var pair=_mRows[i], meta=_mRowH[i];
      _selfCov.tracked(pair[0],_mkx[ci],_cy,5.8,t.muted);
      _selfCov.font('sans','normal',8.5,t.ink);
      _selfCov.doc.text(meta.lines,_mkx[ci],_cy+10,{lineHeightFactor:1.24});
      _cy+=meta.h;
    }
  });
  // First of at most two bounded-sample caveats in any edition. Sits below the metadata panel
  // rather than at a fixed y, so it never collides with a wrapped panel.
  if(m.sampled){
    var _caveat='Bounded sample: '+nfmt(m.totalRuns)+' executions; '+(m.scope.range||m.observation)+'. Collection limits and actual coverage are detailed in section 14.';
    var _cavLines=this.wrap(_caveat,CW,6.8,'sans','normal');
    var _cavY=_my+_mh+12;
    if(_cavY+_cavLines.length*9.2<=740){
      this.font('sans','normal',6.8,t.faint);
      this.doc.text(_cavLines,ML,_cavY,{lineHeightFactor:1.35});
    }
  }
};
Renderer.prototype.reserveContents=function(){this.addPage('Contents');this.contentsPage=this.page;};
Renderer.prototype.navigator=function(){
  this.currentSection='Detailed report navigator';this.addPage(this.currentSection);this.navigatorPage=this.page;
  var by=this.y+8;
  this.tracked('DETAILED REPORT',ML,by,7,this.t.muted);
  this.y+=22;
  this.font('display','normal',23,this.t.ink);this.doc.text('Report navigator and evidence index',ML,this.y+20);
  this.y+=32;
  this.line(ML,this.y,W-MR,this.y,this.t.ink,.8);this.y+=14;
  this.para('Use the question-led index below to move directly to the relevant evidence section. Every section returns here through the Navigator link in the page footer.',{size:10.1,leading:14.2,after:12});
  // Three columns keep the heading, instructions and complete index on one page. The old
  // two-column grid was taller than the printable body, so all cards moved to a second page.
  var ids=['4','5','6','7','8','9','10','11','12','13','14','A'],cols=3,cw=(CW-28)/cols,ch=92,rows=Math.ceil(ids.length/cols),self=this;
  this.ensure(rows*(ch+12));
  var top=this.y;
  ids.forEach(function(id,i){
    var col=i%cols,row=Math.floor(i/cols),x=ML+col*(cw+14),y=top+row*(ch+12);
    self.doc.setFillColor(self.t.panel);self.doc.rect(x,y,cw,ch,'F');
    self.doc.setFillColor(self.t.primary);self.doc.rect(x,y,3,ch,'F');
    self.font('display','bold',14,self.t.primary);self.doc.text(id,x+14,y+26);
    self.font('sans','bold',8.2,self.t.ink);
    self.doc.text(self.doc.splitTextToSize(txt(NAV_QUESTIONS[id]),cw-60),x+48,y+22,{lineHeightFactor:1.35});
    self.font('sans','normal',6.8,self.t.muted);
    self.doc.text(self.doc.splitTextToSize(txt(SECTION_SUB[id]),cw-28),x+14,y+58,{lineHeightFactor:1.3});
    self.links.push({page:self.page,x:x,y:y,w:cw,h:ch,target:id});
  });
  this.y=top+rows*(ch+12);
};
Renderer.prototype.appendix=function(){
  this.section('A','This appendix sits at the beginning of the detailed report so each conclusion can be traced to its analytical section and to the original source evidence.');
  this.callout('Evidence retention','The advisory report rolls evidence up for decision use. Member-level pipeline, template, failure-cluster and delegate rows remain authoritative in Advisor-Source-Evidence-Archive.pdf.','note');
  var mapRows=SOURCE_MAP.map(function(x){return [x[0],x[1],x[2],x[4],x[3]];});
  this.exhibit('Original report to advisory report cross-reference');
  this.table(['ORIGINAL CONTENT','SOURCE PAGES','GO TO','RETENTION'],mapRows,[126,58,64,236,0],{size:7.2,leading:9.4,linkCol:2,targetCol:4});
  var omittedRows=[
    ['Member-level pipeline and template rows','Large name lists obscure the account-level pattern','Source pages 9–24'],
    ['Team check-level calculations','Raw, adjusted and shrinkage values are audit detail','Source pages 25–30'],
    ['Failure-cluster member lists','Counts, errors, causes and remedies are retained here; members are lookup data','Source pages 37–53'],
    ['Per-feature enablement prose','Implementation material rather than advisory decision content','Source pages 54–63'],
    ['Full delegate inventory','Posture and exceptions are decision material; individual rows are operational','Source pages 64–66'],
    ['All rubric-check rows','Category scoring and below-target checks are retained; row arithmetic stays in the archive','Source pages 70–75']
  ];
  // Keep the exhibit heading with this short table. Previously five rows landed on one page
  // and a single orphan row repeated the header on an otherwise empty continuation page.
  this.exhibit('Information deliberately kept out of the management narrative',this.tableHeight(omittedRows,[140,224,120],{size:7.4,leading:9.6}));
  this.table(['EVIDENCE CLASS','WHY NOT REPRINTED','AUTHORITATIVE LOCATION'],omittedRows,[140,224,120],{size:7.4,leading:9.6,keepTogether:true});
};
Renderer.prototype.contents=function(){
  var doc=this.doc,t=this.t,m=this.m,self=this;
  var ids=this.edition==='brief'?['V','1','2','3']:this.edition==='detailed'?['V','A','4','5','6','7','8','9','10','11','12','13','14']:['V','1','2','3','A','4','5','6','7','8','9','10','11','12','13','14'];
  doc.setPage(this.contentsPage);
  this.font('display','normal',25,t.ink);doc.text('Contents',ML,116);
  this.line(ML,137,W-MR,137,t.ink,.8);
  var y=170, LIMIT=690, ROW=26;
  ids.forEach(function(id){
    if(y+ROW>LIMIT){/* contents overflow guard: skip if it wouldn't fit */ return;}
    var p=self.sectionPages[id],h=SECTION_TITLES[id];
    self.font('sans','bold',9,t.ink);doc.text(id,ML,y);
    self.font('sans','normal',9,t.body);doc.text(clamp(h,42),ML+34,y);
    self.font('sans','normal',7.5,t.faint);doc.text(clamp(SECTION_SUB[id],52),ML+220,y);
    self.font('sans','bold',8,t.ink);doc.text(String(p||'—'),W-MR,y,{align:'right'});
    self.line(ML,y+8,W-MR,y+8,t.hair,.4);
    self.links.push({page:self.contentsPage,x:ML,y:y-11,w:CW,h:ROW-2,target:id});
    y+=ROW;
  });
  y+=6;
  if(this.edition==='brief'){
    doc.setFillColor(t.panel);doc.rect(ML,y,CW,52,'F');
    doc.setFillColor(t.primary);doc.rect(ML,y,2,52,'F');
    this.font('sans','normal',8.5,t.body);
    doc.text(doc.splitTextToSize('Companion document. Sections 4 to 14 are published separately as the Detailed Report. Section numbering is stable across artifacts.',CW-30),ML+15,y+18,{lineHeightFactor:1.35});
    y+=64;
  }
  if(y+40<720){
    this.tracked('BASIS OF ANALYSIS',ML,y,6.4,t.ink);y+=16;
    this.font('sans','normal',9.2,t.body);
    var basis=(m.sampled?'This review is derived from the recorded sample of account telemetry and configuration. ':'This review is derived from the completed scan window. ')+
      nfmt(m.totalRuns)+' executions and '+nfmt(m.scope.yamlScanned||m.D.fetchStats&&m.D.fetchStats.yamls_fetched)+' pipeline definitions were analysed. Counts, rates, percentiles and clusters use the same recorded evidence. Section 14 lists the collection limits, permission scope and data-quality exceptions.';
    var lines=doc.splitTextToSize(basis,CW);
    // Trim if it would overflow footer
    while(lines.length && y+lines.length*12.5>720) lines.pop();
    doc.text(lines,ML,y+10,{lineHeightFactor:1.4});
  }
};
Renderer.prototype.extLink=function(page,x,y,w,h,url){
  if(url) this.extLinks.push({page:page,x:x,y:y,w:w,h:h,url:String(url)});
};
Renderer.prototype.linkText=function(label,url,opt){
  opt=opt||{};if(!url)return this.para(label,opt);
  var size=opt.size||9.2,lead=opt.leading||13,w=opt.width||CW,x=opt.x||ML;
  var lines=this.wrap(label,w,size,'sans',opt.style||'bold');
  this.ensure(lines.length*lead+4);
  this.font('sans',opt.style||'bold',size,this.t.primary);
  var y=this.y+size*0.85;
  this.doc.text(lines,x,y,{lineHeightFactor:lead/size});
  for(var i=0;i<lines.length;i++){
    var uw=Math.min(w,this.doc.getTextWidth(String(lines[i])));
    this.line(x,y+2+i*lead,x+uw,y+2+i*lead,this.t.primary,0.5);
  }
  this.extLink(this.page,x,this.y,w,lines.length*lead+4,url);
  this.y+=lines.length*lead+(opt.after==null?7:opt.after);
};
Renderer.prototype.chrome=function(){
  var pages=this.doc.getNumberOfPages(),self=this;
  for(var p=1;p<=pages;p++){
    this.doc.setPage(p);if(p>1){
      var label=this.pageLabels[p]||'Contents';this.tracked(label,ML,58,5.8,this.t.muted);
      this.font('sans','normal',6.2,this.t.faint);this.doc.text(this.edition.toUpperCase()+'  ·  '+this.t.name.toUpperCase(),W-MR,58,{align:'right'});
      this.line(ML,67,W-MR,67,this.t.hair,.5);
    }
    this.line(ML,746,W-MR,746,this.t.hair,.5);this.font('sans','normal',6.4,this.t.faint);
    this.doc.text('Harness Enterprise Advisor  ·  Account '+this.m.account+'  ·  Confidential',ML,763);
    if(this.navigatorPage&&p>this.navigatorPage){this.font('sans','bold',5.8,this.t.primary);this.doc.text('NAVIGATOR',W-MR-100,763);this.doc.link(W-MR-104,752,58,16,{pageNumber:this.navigatorPage});}
    this.font('sans','normal',7,this.t.muted);this.doc.text(String(p),W-MR,763,{align:'right'});
  }
  this.links.forEach(function(l){var target=l.target==='N'?self.navigatorPage:self.sectionPages[l.target];if(target){self.doc.setPage(l.page);self.doc.link(l.x,l.y,l.w,l.h,{pageNumber:target});}});
  // v6.0.2: resolve external URL link annotations
  this.extLinks.forEach(function(l){try{self.doc.setPage(l.page);self.doc.link(l.x,l.y,l.w,l.h,{url:l.url});}catch(e){}});
  if(this.doc.outline&&this.doc.outline.add){
    Object.keys(this.sectionPages).sort(function(a,b){function sn(x){return x==='V'?0.5:x==='A'?3.5:Number(x);}return sn(a)-sn(b);}).forEach(function(id){
      self.doc.outline.add(null,id+'.  '+SECTION_TITLES[id],{pageNumber:self.sectionPages[id]});
    });
  }
};

/* ==================================================================== */
/*  v6.1.0 executive report — model, widgets, boundary bands             */
/* ==================================================================== */

// Compute every figure the executive pages need in one place so section1/2/3 read a single
// object rather than each recomputing gap / rate / concentration / recommendations.
Renderer.prototype.execModel=function(){
  var m=this.m, S=m.S, D=m.D, E=m.E, t=this.t;
  var success=num(S.success), ignoreFailed=num(S.ignoreFailed), failed=num(S.failed), aborted=num(S.aborted);
  var inflight=num(S.inflight)+num(S.other);
  var completed=num(S.completed, success+ignoreFailed+failed+aborted);
  var analysed=num(S.total, m.totalRuns);
  var target=80;
  var combinedSuccess=success+ignoreFailed;
  var rate=completed?Math.round(100*combinedSuccess/completed):0;
  var literalRate=completed?Math.round(100*success/completed):0;
  var gap=Math.max(0, Math.ceil(completed*target/100)-combinedSuccess);
  // Maturity dimensions come from the real per-category averages the analyzer emits.
  // Fall back to two derived signals (execution reliability, CI performance) plus overall
  // maturity so the radar is always populated even when D.category_scores is missing.
  var cats=obj(D.category_scores), dims=[];
  var _shortMap={
    guardrails:'Governance', pipelines:'Architecture', cd:'Delivery', ci:'CI performance',
    sto:'Security testing', iacm:'Infrastructure', rbac:'Access', account:'Account structure'
  };
  Object.keys(cats).forEach(function(k){
    var c=cats[k];
    dims.push({key:k, dim:_shortMap[k]||c.label||k, score:num(c.score), target:target, note:c.count+' scored check(s)'});
  });
  if(!dims.length){
    var overall=Math.round(num(m.score));
    dims=[
      {dim:'Reliability', score:rate, target:target, note:combinedSuccess+' / '+completed+' completed'},
      {dim:'Maturity',    score:overall, target:target, note:'overall score'}
    ];
  }
  // Concentration: top clusters by occurrence.
  var clusters=(m.clusters||[]).slice().sort(function(a,b){return num(b.count||b.occurrences)-num(a.count||a.occurrences);});
  var top6=clusters.slice(0,6);
  var top6total=sum(top6,function(c){return num(c.count||c.occurrences);});
  var coverPatternPct=gap?Math.min(100,Math.round(1000*Math.min(top6total,gap)/gap)/10):0;
  // Pipeline concentration for "closing the gap by pipeline" — from hotspots.
  var _hot=obj(E.hotspots);
  var pipePool=arr(_hot.top_fail_volume).length?arr(_hot.top_fail_volume):arr(_hot.mostFailing);
  var pipeRanked=pipePool.map(function(p){return {name:txt(p.pipelineName||p.pipelineIdentifier),failed:num(p.failed),link:p.link||''};}).filter(function(x){return x.failed>0;}).sort(function(a,b){return b.failed-a.failed;});
  var top10PipeCovered=0, pipesConsidered=Math.min(10,pipeRanked.length);
  for(var i=0;i<pipesConsidered;i++) top10PipeCovered+=pipeRanked[i].failed;
  var coverPipePct=gap?Math.round(1000*Math.min(top10PipeCovered,gap)/gap)/10:0;
  return {
    success:success, ignoreFailed:ignoreFailed, failed:failed, aborted:aborted, inflight:inflight,
    completed:completed, analysed:analysed, rate:rate, literalRate:literalRate, target:target, gap:gap,
    dims:dims, clusters:clusters, top6:top6, top6total:top6total,
    coverPatternPct:coverPatternPct, coverPipePct:coverPipePct,
    pipeRanked:pipeRanked, pipesConsidered:pipesConsidered, top10PipeCovered:top10PipeCovered,
    universePipes:num(_hot.fail_volume_pipelines), pipesCapped:!!_hot.fail_volume_capped
  };
};

// Full-width band marking the start or end of the executive report. Placed *before* the
// section() call so it sits at the top of that section's first page.
Renderer.prototype.boundaryBand=function(text,tone,rightNote){
  var col=tone==='close'?this.t.stone:this.t.primary;
  var bg=tone==='close'?this.t.panel:this.t.panel;
  this.ensure(28);
  this.doc.setFillColor(bg);this.doc.rect(ML,this.y,CW,20,'F');
  this.doc.setFillColor(col);this.doc.rect(ML,this.y,6,20,'F');
  this.font('sans','bold',8.6,tone==='close'?this.t.muted:this.t.ink);
  this.doc.text(txt(text),ML+14,this.y+13,{charSpace:1.4});
  if(rightNote){
    this.font('sans','italic',7,this.t.muted);
    this.doc.text(txt(rightNote),W-MR,this.y+13,{align:'right'});
  }
  try{if(this.doc.setCharSpace)this.doc.setCharSpace(0);}catch(e){}
  this.y+=28;
};

// Editorial pull-quote in the burgundy accent — used on section 1 for "the ask".
Renderer.prototype.pullQuote=function(text,tone){
  var col=tone==='burgundy'?this.t.editorial:this.t.primary;
  var bg=tone==='burgundy'?this.t.pullBg:this.t.panel;
  var lines=this.wrap(text,CW-32,11.6,'display','normal');
  var h=18+lines.length*16+14;
  this.ensure(h+12);
  this.doc.setFillColor(bg);this.doc.rect(ML,this.y,CW,h,'F');
  this.doc.setFillColor(col);this.doc.rect(ML,this.y,4,h,'F');
  this.font('display','normal',11.6,tone==='burgundy'?this.t.pullText:this.t.ink);
  this.doc.text(lines,ML+18,this.y+22,{lineHeightFactor:16/11.6});
  this.y+=h+10;
};

// Six-tile at-a-glance grid used on the executive brief page.
// tiles = [{value, label, note, sub, tone}]
Renderer.prototype.execTiles=function(tiles){
  var cols=3, gap=8, cw=(CW-gap*(cols-1))/cols;
  var rows=Math.ceil(tiles.length/cols), h=78;
  this.ensure(rows*(h+gap)-gap+10);
  var self=this, y0=this.y;
  tiles.forEach(function(it,i){
    var col=i%cols, row=Math.floor(i/cols);
    var x=ML+col*(cw+gap), y=y0+row*(h+gap);
    var tone=it.tone||self.t.primary;
    self.doc.setFillColor(self.t.panel);self.doc.rect(x,y,cw,h,'F');
    self.doc.setFillColor(tone);self.doc.rect(x,y,cw,3,'F');
    self.tracked(it.label||'',x+9,y+14,5.8,self.t.muted);
    self.font('display','normal',20,self.t.ink);
    self.doc.text(clamp(it.value||'',18),x+9,y+38);
    self.font('sans','normal',7.4,self.t.body);
    var _note=self.doc.splitTextToSize(txt(it.note||''),cw-18);
    self.doc.text(_note.slice(0,2),x+9,y+52,{lineHeightFactor:1.35});
    if(it.sub){
      self.font('sans','italic',6.6,self.t.faint);
      self.doc.text(clamp(it.sub,44),x+9,y+h-8);
    }
  });
  this.y=y0+rows*(h+gap)-gap+12;
};

// Evidence-confidence strip used at the foot of the executive brief page.
Renderer.prototype.confidenceStrip=function(rows){
  var self=this, w=CW, rowH=18;
  this.ensure(rows.length*rowH+10);
  var y0=this.y;
  this.doc.setDrawColor(this.t.hair);this.doc.setLineWidth(0.6);
  this.doc.rect(ML,y0,w,rows.length*rowH,'S');
  rows.forEach(function(r,i){
    var y=y0+i*rowH;
    if(i)self.line(ML,y,ML+w,y,self.t.hair,0.4);
    var col=r.tone==='good'?self.t.good:r.tone==='warning'?self.t.warning:self.t.muted;
    self.doc.setFillColor(col);self.doc.rect(ML+6,y+4,3,rowH-8,'F');
    self.font('sans','bold',7.6,self.t.ink);
    self.doc.text(txt(r.k),ML+14,y+12);
    self.font('sans','normal',7.6,self.t.body);
    self.doc.text(clamp(r.v,90),ML+w-6,y+12,{align:'right'});
  });
  this.y=y0+rows.length*rowH+10;
};

// Six-axis (or N-axis) radar with target ring, drawn from a polygon of line segments.
Renderer.prototype.radar=function(dims,target){
  if(!dims||!dims.length)return;
  var t=this.t, size=250, cx=ML+size/2+4, cy0, R=size/2-42, self=this;
  var totalH=270;
  this.ensure(totalH);
  cy0=this.y+size/2+8;
  var n=dims.length;
  var angle=function(i){return (Math.PI*2*i)/n - Math.PI/2;};
  var pt=function(v,i){var r=(v/100)*R;return [cx+Math.cos(angle(i))*r, cy0+Math.sin(angle(i))*r];};
  // rings
  [20,40,60,80,100].forEach(function(rr){
    self.doc.setDrawColor(t.hair);self.doc.setLineWidth(0.4);
    var prev=pt(rr,n-1);
    for(var i=0;i<n;i++){var p=pt(rr,i);self.doc.line(prev[0],prev[1],p[0],p[1]);prev=p;}
  });
  // spokes
  for(var i=0;i<n;i++){var p=pt(100,i);self.doc.setDrawColor(t.hair);self.doc.line(cx,cy0,p[0],p[1]);}
  // target polygon (dashed)
  self.doc.setDrawColor(t.stone);self.doc.setLineWidth(0.8);
  try{self.doc.setLineDashPattern([3,3],0);}catch(e){}
  var prevT=pt(target||80,n-1);
  for(var j=0;j<n;j++){var pt2=pt(target||80,j);self.doc.line(prevT[0],prevT[1],pt2[0],pt2[1]);prevT=pt2;}
  try{self.doc.setLineDashPattern([],0);}catch(e){}
  // score polygon (filled)
  self.doc.setDrawColor(t.primary);self.doc.setLineWidth(1.6);
  var scorePts=dims.map(function(d,i){return pt(Math.max(0,Math.min(100,num(d.score))),i);});
  var prevS=scorePts[n-1];
  for(var k=0;k<n;k++){var pS=scorePts[k];self.doc.line(prevS[0],prevS[1],pS[0],pS[1]);prevS=pS;}
  scorePts.forEach(function(p){self.doc.setFillColor(t.primary);self.doc.circle(p[0],p[1],2.2,'F');});
  // labels
  dims.forEach(function(d,i){
    var lp=pt(118,i);
    var scoreCol=d.score<40?t.critical:d.score<60?t.warning:t.good;
    var align=Math.abs(lp[0]-cx)<10?'center':(lp[0]<cx?'right':'left');
    self.font('sans','bold',7.6,t.ink);
    self.doc.text(clamp(d.dim,20),lp[0],lp[1],{align:align});
    self.font('sans','bold',7.4,scoreCol);
    self.doc.text(String(Math.round(d.score)),lp[0],lp[1]+9,{align:align});
  });
  // Numeric companion list uses the otherwise empty right side of the page and removes the
  // large dead area beneath the former full-width radar.
  var listX=ML+278, listW=CW-278, listY=this.y+18;
  dims.forEach(function(d,i){
    var yy=listY+i*27, col=d.score<40?t.critical:d.score<60?t.warning:t.good;
    self.font('sans','bold',7.4,t.ink);self.doc.text(clamp(d.dim,24),listX,yy);
    self.font('sans','bold',7.4,col);self.doc.text(Math.round(d.score)+' / '+(target||80),W-MR,yy,{align:'right'});
    self.doc.setFillColor(t.hair);self.doc.rect(listX,yy+5,listW,5,'F');
    self.doc.setFillColor(col);self.doc.rect(listX,yy+5,listW*Math.max(0,Math.min(100,d.score))/100,5,'F');
    self.doc.setDrawColor(t.ink);self.doc.setLineWidth(.8);
    var tx=listX+listW*(target||80)/100;self.doc.line(tx,yy+3,tx,yy+12);
    if(d.note){self.font('sans','normal',5.8,t.faint);self.doc.text(clamp(d.note,44),listX,yy+19);}
  });
  this.y+=totalH;
};

// Bullet chart — horizontal bar with performance bands and a target marker.
// rows = [{label, actual, target, bands:[b1,b2,b3], right, suffix}]
Renderer.prototype.bulletRow=function(rows){
  if(!rows||!rows.length)return;
  var self=this, labW=76, valueW=52, chartW=CW-labW-valueW-12, h=13, gap=8;
  this.ensure(rows.length*(h+gap)+4);
  rows.forEach(function(r){
    var y=self.y, scale=r.scale||100;
    var actual=Math.max(0,Math.min(scale,num(r.actual)));
    var target=Math.max(0,Math.min(scale,num(r.target||80)));
    self.font('sans','bold',8,self.t.ink);self.doc.text(clamp(r.label,20),ML,y+9);
    if(r.right){self.font('sans','normal',6.6,self.t.faint);self.doc.text(clamp(r.right,60),ML,y+18);}
    // bands (soft red / amber / green)
    var bands=r.bands||[40,80,100];
    var cols=[self.t.softCritical,self.t.softWarning,self.t.softGood];
    var prev=0, bx=ML+labW;
    bands.forEach(function(b,bi){
      var w=((b-prev)/scale)*chartW;
      self.doc.setFillColor(cols[bi]||self.t.hair);
      self.doc.rect(bx+(prev/scale)*chartW,y,w,h,'F');
      prev=b;
    });
    // actual bar
    self.doc.setFillColor(self.t.ink);
    self.doc.rect(bx,y+3,(actual/scale)*chartW,h-6,'F');
    // target marker
    self.doc.setDrawColor(self.t.ink);self.doc.setLineWidth(1.4);
    var tx=bx+(target/scale)*chartW;
    self.doc.line(tx,y-2,tx,y+h+2);
    // value
    var col=actual<target*0.6?self.t.critical:actual<target?self.t.warning:self.t.good;
    self.font('display','normal',12,col);
    self.doc.text(Math.round(actual)+(r.suffix==null?'%':r.suffix),W-MR,y+10,{align:'right'});
    self.y+=h+gap;
  });
  this.y+=4;
};

// Pareto — bar-and-cumulative-line concentration chart. Items in order.
// items=[{label, count, owner}], total drives the cumulative line denominator.
Renderer.prototype.pareto=function(items,total){
  if(!items||!items.length)return;
  var self=this, height=170, padL=42, padR=14, padT=26, padB=52;
  var plotW=CW-padL-padR, plotH=height-padT-padB;
  var max=Math.max.apply(null,items.map(function(x){return num(x.count);}).concat([1]));
  var n=items.length, slot=plotW/n, barW=slot*0.58;
  this.ensure(height+6);
  var y0=this.y;
  // gridlines
  [0,0.25,0.5,0.75,1].forEach(function(f){
    var y=y0+padT+plotH*(1-f);
    self.doc.setDrawColor(self.t.hair);self.doc.setLineWidth(0.4);
    self.doc.line(ML+padL,y,ML+padL+plotW,y);
    self.font('sans','normal',6,self.t.faint);
    self.doc.text(nfmt(Math.round(f*max)),ML+padL-3,y+2,{align:'right'});
  });
  var ownerCol=function(o){o=String(o||'').toUpperCase();return o==='CI'?self.t.primary:o==='CD'?self.t.secondary:o==='IACM'||o==='IaCM'?self.t.warning:self.t.muted;};
  var cum=0, denom=num(total)||items.reduce(function(a,b){return a+num(b.count);},0)||1;
  var cumPts=[];
  items.forEach(function(it,i){
    var x=ML+padL+i*slot+(slot-barW)/2;
    var bh=(num(it.count)/max)*plotH;
    var yTop=y0+padT+plotH-bh;
    self.doc.setFillColor(ownerCol(it.owner));self.doc.rect(x,yTop,barW,bh,'F');
    self.font('sans','bold',7,self.t.ink);
    self.doc.text(nfmt(it.count),x+barW/2,yTop-3,{align:'center'});
    self.font('sans','bold',6.2,ownerCol(it.owner));
    self.doc.text((it.owner||'—')+'  \u00b7  '+nfmt(it.pipes||0)+' pipes',x+barW/2,y0+padT+plotH+10,{align:'center'});
    self.font('sans','normal',5.8,self.t.body);
    var _lbl=self.doc.splitTextToSize(txt(it.label||''),slot-4);
    self.doc.text(_lbl.slice(0,2),x+barW/2,y0+padT+plotH+18,{align:'center',lineHeightFactor:1.2});
    cum+=num(it.count);
    cumPts.push([x+barW/2, y0+padT+plotH-Math.min(1,cum/denom)*plotH, Math.min(100,Math.round(1000*cum/denom)/10)]);
  });
  // cumulative line + points
  self.doc.setDrawColor(self.t.editorial);self.doc.setLineWidth(1.4);
  for(var i=1;i<cumPts.length;i++)self.doc.line(cumPts[i-1][0],cumPts[i-1][1],cumPts[i][0],cumPts[i][1]);
  cumPts.forEach(function(p,i){self.doc.setFillColor(self.t.editorial);self.doc.circle(p[0],p[1],1.9,'F');
    // Labelling every point caused cumulative percentages to collide with bar values around
    // the centre of dense charts. Label the first, alternating and final points only.
    if(i===0||i===cumPts.length-1||i%2===0){
      self.font('sans','bold',5.8,self.t.editorial);
      self.doc.text(p[2]+'%',p[0]+3,p[1]+9);
    }
  });
  self.font('sans','bold',6.6,self.t.ink);
  self.doc.text('Occurrences per pattern (bars)',ML+padL,y0+14);
  self.font('sans','bold',6.6,self.t.editorial);
  self.doc.text('Cumulative share (line)',ML+padL+plotW,y0+14,{align:'right'});
  this.y=y0+height+4;
};

// Impact-effort scatter. items=[{id, title, effort, impact, sev}]
Renderer.prototype.impactEffort=function(items){
  if(!items||!items.length)return;
  var self=this, height=140, padL=42, padR=14, padT=22, padB=30;
  var plotW=CW-padL-padR, plotH=height-padT-padB;
  var maxE=Math.max.apply(null,items.map(function(x){return num(x.effort);}).concat([40]))*1.15;
  var maxI=Math.max.apply(null,items.map(function(x){return num(x.impact);}).concat([1]))*1.15;
  // Log scales keep one very large recommendation (for example 6,152h / 10,241 items) from
  // pinning every other bubble to the origin. They preserve ordering while making all five
  // priorities legible. Axis ticks are labelled with the real linear values.
  var xPos=function(v){return Math.log1p(Math.max(0,v))/Math.log1p(maxE);};
  var yPos=function(v){return Math.log1p(Math.max(0,v))/Math.log1p(maxI);};
  this.ensure(height+6);
  var y0=this.y;
  // quadrant backgrounds
  self.doc.setFillColor(self.t.softGood);self.doc.rect(ML+padL,y0+padT,plotW/2,plotH/2,'F');
  self.doc.setFillColor(self.t.softWarning);self.doc.rect(ML+padL+plotW/2,y0+padT,plotW/2,plotH/2,'F');
  self.doc.setFillColor(self.t.panel);self.doc.rect(ML+padL,y0+padT+plotH/2,plotW,plotH/2,'F');
  // axes
  self.doc.setDrawColor(self.t.stone);self.doc.setLineWidth(0.8);
  self.doc.line(ML+padL+plotW/2,y0+padT,ML+padL+plotW/2,y0+padT+plotH);
  self.doc.line(ML+padL,y0+padT+plotH/2,ML+padL+plotW,y0+padT+plotH/2);
  // quadrant labels
  self.font('sans','bold',6.4,self.t.good);
  self.doc.text('DO FIRST — quick, high impact',ML+padL+4,y0+padT+10);
  self.font('sans','bold',6.4,self.t.warning);
  self.doc.text('PLAN — high impact, higher effort',ML+padL+plotW-4,y0+padT+10,{align:'right'});
  self.font('sans','normal',6.4,self.t.muted);
  self.doc.text('MINOR',ML+padL+4,y0+padT+plotH-4);
  self.doc.text('QUESTION VALUE',ML+padL+plotW-4,y0+padT+plotH-4,{align:'right'});
  // ticks
  [0,0.5,1].forEach(function(f){
    self.font('sans','normal',6,self.t.faint);
    var iTick=f===0?0:(f===1?maxI:Math.expm1(Math.log1p(maxI)*f));
    var eTick=f===0?0:(f===1?maxE:Math.expm1(Math.log1p(maxE)*f));
    self.doc.text(nfmt(Math.round(iTick)),ML+padL-3,y0+padT+plotH*(1-f)+2,{align:'right'});
    self.doc.text(nfmt(Math.round(eTick))+'h',ML+padL+plotW*f,y0+padT+plotH+10,{align:'center'});
  });
  // bubbles
  var placed=[];
  items.forEach(function(it,idx){
    var x=ML+padL+xPos(num(it.effort))*plotW;
    var y=y0+padT+plotH-yPos(num(it.impact))*plotH;
    // Deterministic collision separation for recommendations with similar scale.
    placed.forEach(function(p){
      var dx=x-p[0],dy=y-p[1];
      if(Math.sqrt(dx*dx+dy*dy)<22){y+=idx%2?12:-12;}
    });
    y=Math.max(y0+padT+18,Math.min(y0+padT+plotH-14,y));
    placed.push([x,y]);
    var col=String(it.sev||'').toLowerCase()==='critical'?self.t.critical:self.t.warning;
    var rad=6+Math.min(10,Math.sqrt(num(it.impact)/500));
    self.doc.setFillColor(col);self.doc.circle(x,y,rad,'F');
    self.font('sans','bold',7,self.t.accentText);
    self.doc.text(txt(it.id||''),x,y+2.4,{align:'center'});
  });
  // axis titles
  self.font('sans','bold',6.6,self.t.muted);
  self.doc.text('IMPACT (affected items)',ML+padL,y0+16);
  self.doc.text('EFFORT (unit hours, logarithmic position)',ML+padL+plotW,y0+height-6,{align:'right'});
  this.y=y0+height+4;
};

// Rich per-recommendation row used on the priority page.
Renderer.prototype.recRow=function(rec,idx,total){
  var self=this, rowW=CW, badgeW=32, textW=rowW-badgeW-8;
  var sev=String(rec.sev||'medium').toLowerCase();
  var col=sev==='critical'?this.t.critical:this.t.warning;
  var bg=sev==='critical'?this.t.softCritical:this.t.softWarning;
  var titleLines=this.wrap(rec.title,textW-70,9,'sans','bold');
  var meta=[
    ['SCOPE',rec.scope||'—'],
    ['OWNER',rec.owner||'—'],
    ['EFFORT',rec.effortLabel||'—'],
    ['IMPACT',rec.impactLabel||'—']
  ];
  var metaW=textW-6, metaLines=[]; var _acc='';
  meta.forEach(function(pair){
    var chunk=pair[0]+' '+pair[1];
    var t1=self.doc.getTextWidth(chunk);
    if(self.doc.getTextWidth(_acc+'   '+chunk)>metaW && _acc){metaLines.push(_acc);_acc=chunk;}
    else _acc=_acc?_acc+'   '+chunk:chunk;
  });
  if(_acc)metaLines.push(_acc);
  var actionLines=rec.action?this.wrap('Next action: '+rec.action,textW-6,7.2,'sans','normal'):[];
  var h=Math.max(42, 10+titleLines.length*11+3+metaLines.length*9+(actionLines.length?actionLines.length*9+4:0)+5);
  this.ensure(h+4);
  var y=this.y;
  this.line(ML,y,ML+rowW,y,this.t.hair,0.6);
  this.doc.setFillColor(bg);this.doc.rect(ML,y+2,badgeW,h-2,'F');
  this.font('display','bold',13,col);this.doc.text(String(rec.id||'R'+(idx+1)),ML+badgeW/2,y+20,{align:'center'});
  // severity pill
  this.doc.setFillColor(bg);this.doc.rect(ML+rowW-64,y+6,60,10,'F');
  this.font('sans','bold',6.2,col);this.doc.text(sev.toUpperCase(),ML+rowW-34,y+13,{align:'center',charSpace:0.6});
  try{if(this.doc.setCharSpace)this.doc.setCharSpace(0);}catch(e){}
  // title
  this.font('sans','bold',9,this.t.ink);
  this.doc.text(titleLines,ML+badgeW+8,y+13,{lineHeightFactor:11/9});
  // meta rows
  var mY=y+13+titleLines.length*11+1;
  metaLines.forEach(function(line){
    self.font('sans','normal',7.2,self.t.body);
    self.doc.text(line,ML+badgeW+8,mY);
    mY+=9;
  });
  if(actionLines.length){
    self.font('sans','italic',7.2,self.t.muted);
    self.doc.text(actionLines,ML+badgeW+8,mY+1,{lineHeightFactor:9.4/7.2});
  }
  this.y+=h;
};

// Gantt — three-phase 13-week programme with milestone diamonds.
Renderer.prototype.gantt=function(rows,phases,milestones){
  var self=this, height=Math.max(150, 42+rows.length*22), padL=110, padR=8, padT=22, padB=24;
  var plotW=CW-padL-padR, plotH=height-padT-padB;
  var weeks=13, wpx=plotW/weeks;
  this.ensure(height+8);
  var y0=this.y;
  // week grid
  for(var i=0;i<=weeks;i++){
    self.doc.setDrawColor(i%2===0?self.t.hair:self.t.panel);
    self.doc.setLineWidth(0.4);
    self.doc.line(ML+padL+i*wpx,y0+padT-6,ML+padL+i*wpx,y0+padT+plotH);
  }
  [0,2,4,6,8,10,12].forEach(function(w){
    self.font('sans','bold',6.4,self.t.faint);
    self.doc.text('W'+(w+1),ML+padL+w*wpx,y0+padT-8);
  });
  // phase bands
  (phases||[]).forEach(function(p){
    self.doc.setFillColor(p.col||self.t.primary);
    // faint fill via low-alpha simulation: use panel + accent for weight
    self.doc.setDrawColor(p.col||self.t.primary);self.doc.setLineWidth(0.6);
    var x=ML+padL+p.start*wpx, w=p.dur*wpx;
    self.doc.setFillColor(self.t.panel);self.doc.rect(x,y0+padT,w,10,'F');
    self.doc.setFillColor(p.col||self.t.primary);
    self.doc.rect(x,y0+padT,3,10,'F');
    self.font('sans','bold',6.6,p.col||self.t.primary);
    self.doc.text(txt(p.name),x+7,y0+padT+7);
  });
  // rows
  rows.forEach(function(r,i){
    var y=y0+padT+20+i*20;
    self.font('sans','bold',7,self.t.ink);
    self.doc.text(clamp(r.label,26),ML+padL-6,y+9,{align:'right'});
    self.doc.setFillColor(self.t.panel);self.doc.rect(ML+padL,y,plotW,12,'F');
    self.doc.setFillColor(r.col||self.t.primary);
    self.doc.rect(ML+padL+r.start*wpx,y,r.dur*wpx,12,'F');
    self.font('sans','bold',6.6,self.t.accentText);
    self.doc.text(r.dur+'w',ML+padL+r.start*wpx+4,y+8);
  });
  // milestones
  (milestones||[]).forEach(function(m){
    var x=ML+padL+m.w*wpx, yy=y0+padT+plotH+4;
    self.doc.setFillColor(self.t.ink);
    self.doc.triangle(x-4,yy,x+4,yy,x,yy+7,'F');
    self.font('sans','bold',6.4,self.t.ink);
    self.doc.text(txt(m.label),x,yy+15,{align:'center'});
  });
  this.y=y0+height+4;
};

// Decisions-required-now list.
Renderer.prototype.decisionsBlock=function(items){
  if(!items||!items.length)return;
  var self=this, rowH=26;
  this.ensure(items.length*(rowH+4));
  items.forEach(function(it){
    var y=self.y;
    self.doc.setFillColor(self.t.panel);self.doc.rect(ML,y,CW,rowH,'F');
    self.doc.setFillColor(self.t.critical);self.doc.rect(ML,y,3,rowH,'F');
    self.font('sans','bold',8,self.t.ink);
    var titleW=CW-200;
    var lines=self.doc.splitTextToSize(txt(it.decision),titleW);
    self.doc.text(lines.slice(0,2),ML+10,y+11,{lineHeightFactor:1.35});
    self.font('sans','normal',6.8,self.t.muted);
    self.doc.text(clamp(it.who||'—',24),ML+CW-62,y+11,{align:'right'});
    self.font('sans','bold',7,self.t.critical);
    self.doc.text(txt(it.by||'—'),ML+CW-6,y+11,{align:'right'});
    self.y+=rowH+4;
  });
};

/* ==================================================================== */
/*  Executive sections (rewritten in v6.1.0)                             */
/* ==================================================================== */

// Owner label derived from a finding's category — used on the priority page. Purely a heuristic
// mapping over the strings the analyzer already emits, never an invented value.
function _recOwner(f){
  var cat=String(f&&f.category||'').toLowerCase();
  var title=String(titleOf(f)||'').toLowerCase();
  if(/security|compliance|approv|policy|freeze|access|rbac/.test(cat+' '+title)) return 'Security + Platform';
  if(/reliab|failure|execution|hotspot/.test(cat+' '+title))                     return 'Platform Eng';
  if(/performance|build|cache|test intel|speed|ci/.test(cat+' '+title))          return 'DevEx';
  if(/deliver|deploy|cd|rollout|verification|canary|blue.?green/.test(cat+' '+title)) return 'SRE';
  if(/architect|template|duplicat|standardis|clone|sprawl/.test(cat+' '+title))  return 'Platform Eng';
  if(/delegate|capacity|efficiency/.test(cat+' '+title))                         return 'Platform Ops';
  if(/team|maturity/.test(cat+' '+title))                                         return 'Engineering leads';
  return 'Owning squads';
}

function targetedOf(r){var t=r&&r.m&&r.m.D&&r.m.D.targeted_scan;return t&&typeof t==='object'?t:null;}
var TARGETED_PDF_WHY={
  'V':'The value of Harness is measured across every licensed module, its usage API and Harness AI settings. A targeted scan reads only the selected pipelines.',
  '6':'Credentials, approvals, policies, freeze windows and access scope are account configuration. The users, roles, resource groups, policies and secrets inventories were not fetched.',
  '7':'Delegate fleet, connectors and idle-project inventory are account infrastructure. They were not fetched.',
  '9':'Team maturity is scored across the whole account and is not meaningful for a handful of pipelines.',
  '10':'Licence entitlement against realised value needs account-wide usage. Only the modules the selected pipelines run are shown in section 5.',
  '11':'The audit trail and account-wide patterns were not fetched.',
  '12':'No account maturity score is computed for a targeted scan, so there is no scoring model to describe.'
};
function sectionNotCollected(r,id){
  var why=TARGETED_PDF_WHY[id]||'This section needs account-wide evidence.';
  r.section(id,'Not collected in a targeted scan. '+why);
  r.callout('Not collected in a targeted scan',why+' Run a standard Deep scan to populate this section for the whole account.','muted');
}
function accountValueOf(D){
  var v=D&&D.account_value;
  if(v&&typeof v==='object'&&v.headline)return v;
  try{return typeof window.__haAccountValueModel==='function'?window.__haAccountValueModel(D):null;}catch(e){return null;}
}
function valueRate(n){n=num(n);return n>=100?nfmt(n):String(Math.round(n*10)/10);}
function valueEntText(e,m){
  if(!e)return m.usageError?'usage not readable':'not metered';
  var lic=e.unlimited?'unlimited':nfmt(e.licensed);
  if(e.used==null)return 'licensed '+lic+' '+e.unit+(m.usageError?' \u00b7 usage not readable':' \u00b7 usage not reported');
  if(e.unlimited)return nfmt(e.used)+' '+e.unit+' (unmetered licence)';
  return nfmt(e.used)+' of '+lic+' '+e.unit+(e.pct!=null?' ('+e.pct+'%)':'');
}
function valueLicText(m){
  var ms=arr(m.meters);
  if(!ms.length)return 'Licensed; not metered by a count'+(m.usageError?'; usage service unavailable':'');
  var u=ms[0];
  if(u.used==null)return (u.unlimited?'Unlimited':nfmt(u.licensed))+' '+u.unit+' licensed; usage '+(m.usageError?'service unavailable':'not reported');
  if(u.pct!=null)return nfmt(u.used)+' of '+nfmt(u.licensed)+' '+u.unit+' ('+u.pct+'%)';
  if(u.unlimited)return nfmt(u.used)+' '+u.unit+' (unmetered licence)';
  return nfmt(u.used)+' '+u.unit+' used'+(u.licensedNote?'; '+u.licensedNote+' licensed (units differ)':'');
}
function valueAiShort(ai){return ai.status==='adopted'?'In use':ai.status==='enabled'?'Enabled':ai.status==='licensed'?'Switched off':ai.status==='unknown'?'Not measured':'Not detected';}
function sectionValue(r){
  var v=accountValueOf(r.m.D);
  if(!v){
    r.section('V','The account value model was not available when this PDF was generated.');
    r.callout('Not available','Rebuild the report with this Advisor version to measure what Harness delivered, licence state and Harness AI.','muted');
    return;
  }
  var h=v.headline,d=v.delivery,ai=v.ai,t=r.t,doc=r.doc,dep=d.stageDeploys,bl=d.builds;
  var cdm=arr(v.modules).filter(function(m){return m.split;})[0],sp=cdm&&cdm.split;
  r.section('V',v.sentence||'');
  // Exhibit 1: three tiles, each with a small graphic.
  r.exhibit('Value at a glance',170);
  var y0=r.y,gap=8,cw=(CW-gap*2)/3,TH=78;
  var okBuild=bl&&bl.success!=null?Math.round(bl.success):null;
  r.execTiles([
    {label:'MODULES ACTIVE',value:nfmt(h.modulesInUse)+' of '+nfmt(h.modulesPaid),note:'paid modules with activity',tone:h.modulesPaid&&h.modulesInUse<h.modulesPaid?t.warning:t.good},
    {label:dep?'DEPLOYMENTS DELIVERED':bl?'BUILDS DELIVERED':'PIPELINE RUNS',value:nfmt(dep?dep.total:bl?bl.total:d.pipelineRuns),note:dep&&bl?nfmt(bl.total)+' builds'+(okBuild!=null?' \u00b7 '+okBuild+'% success':''):(bl&&okBuild!=null?okBuild+'% success':'last '+nfmt(v.windowDays)+' days'),tone:t.primary},
    {label:'HARNESS AI',value:valueAiShort(ai),note:ai.collected?(ai.agentPipelines>0?'AI agents in '+nfmt(ai.agentPipelines)+' of '+nfmt(ai.pipelinesScanned)+' pipelines':'no AI agent steps found'):'not measured by this scan',tone:ai.status==='adopted'||ai.status==='enabled'?t.good:t.stone}
  ]);
  (function bars(){
    var by=y0+TH-11,bw=cw-18;
    function track(x){doc.setFillColor(t.hair);doc.rect(x,by,bw,5,'F');}
    function seg(x,off,w,c){doc.setFillColor(c);doc.rect(x+off,by,w,5,'F');}
    var x1=ML+9;track(x1);if(h.modulesPaid)seg(x1,0,bw*h.modulesInUse/h.modulesPaid,t.good);
    var x2=ML+cw+gap+9;track(x2);
    if(sp&&(sp.deployments+sp.executions)>0){var tot=sp.deployments+sp.executions;seg(x2,0,bw*sp.deployments/tot,t.primary);seg(x2,bw*sp.deployments/tot,bw*sp.executions/tot,t.secondary);}
    else if(okBuild!=null){seg(x2,0,bw*okBuild/100,t.good);seg(x2,bw*okBuild/100,bw*(100-okBuild)/100,t.warning);}
    var x3=ML+(cw+gap)*2+9,on=ai.agentPipelines>0&&ai.pipelinesScanned?Math.max(1,Math.round(10*ai.agentPipelines/ai.pipelinesScanned)):0;
    for(var i=0;i<10;i++){doc.setFillColor(i<on?t.good:t.hair);doc.rect(x3+i*10,by,7,5,'F');}
  })();
  // Exhibit 2: licence gating, one chip per module in the licence list.
  if(arr(v.licences).length){
    var cols=6,cg=5,cw2=(CW-cg*(cols-1))/cols,ch=46,rowsN=Math.ceil(v.licences.length/cols);
    r.exhibit('Licence gating  \u00b7  '+nfmt(v.licences.length)+' modules in the licence list',rowsN*(ch+cg));
    r.ensure(rowsN*(ch+cg)+4);
    var gy=r.y,TONE={paid:t.good,trial:t.warning,expired:t.critical,free:t.faint},LBL={paid:'PAID',trial:'TRIAL',expired:'EXPIRED',free:'FREE'};
    v.licences.forEach(function(l,i){
      var x=ML+(i%cols)*(cw2+cg),y=gy+Math.floor(i/cols)*(ch+cg),off=l.state==='expired'||l.state==='free';
      doc.setFillColor(off?t.panel:t.paper);doc.setDrawColor(t.hair);doc.setLineWidth(0.5);doc.roundedRect(x,y,cw2,ch,3,3,'FD');
      r.font('sans','bold',8.6,off?t.faint:t.ink);doc.text(txt(l.key),x+6,y+12);
      r.font('sans','bold',5.6,TONE[l.state]);doc.text(LBL[l.state],x+6,y+21);
      r.font('sans','normal',6.2,t.muted);
      var line1=l.state==='expired'?l.term:(l.detail.split(' \u00b7 ')[0]),line2=l.state==='expired'?'':l.term;
      doc.text(clamp(line1,22),x+6,y+30);if(line2)doc.text(clamp(line2,22),x+6,y+37);
      if(l.life!=null){doc.setFillColor(t.hair);doc.rect(x+6,y+ch-5,cw2-12,2,'F');doc.setFillColor(TONE[l.state]);doc.rect(x+6,y+ch-5,(cw2-12)*l.life/100,2,'F');}
    });
    r.y=gy+rowsN*(ch+cg)+4;
  }
  // Exhibit 3: what each paid module delivered, with success and licence usage.
  var shown=arr(v.modules).filter(function(m){return m.value.measured;}),folded=arr(v.modules).filter(function(m){return !m.value.measured;});
  var W0=54,W2=70,W1=196,W3=CW-W0-W1-W2,SZ=7.3,LD=9.2;
  var rows=shown.map(function(m){
    return {key:m.key,sub:m.state.label,txt:m.value.line+(m.value.next?' '+m.value.next:''),ring:m.ring,lic:valueLicText(m),pct:arr(m.meters)[0]&&arr(m.meters)[0].pct};
  });
  var aiWhy=ai.why&&ai.why.length?' Enabled because '+ai.why.join(' and ')+'.':'';
  rows.push({key:'AI',sub:valueAiShort(ai),txt:(!ai.collected?'Harness AI was not measured by this scan.':ai.status==='adopted'?nfmt(ai.agentPipelines)+' of '+nfmt(ai.pipelinesScanned)+' scanned pipelines use AI agents'+(ai.examples.length?' ('+ai.examples.slice(0,3).map(function(x){return x.name;}).join(', ')+')':'')+'.'+aiWhy:ai.status==='enabled'?'Harness AI is enabled but no scanned pipeline has an AI agent step yet.'+aiWhy:ai.next[0]||''),ring:null,lic:ai.collected?'Harness AI is behind a feature flag':'\u2014',pct:null});
  var heights=rows.map(function(row){
    row._t=r.wrap(row.txt,W1-8,SZ,'sans');row._l=r.wrap(row.lic,W3-8,SZ,'sans');
    return Math.max(row._t.length,row._l.length,2)*LD+8+(row.pct!=null?6:0);
  });
  r.exhibit('What each paid module delivered, and licence usage',Math.min(heights[0]||60,90)+20);
  r.ensure(16);
  var hy=r.y;doc.setFillColor(t.panel);doc.rect(ML,hy,CW,14,'F');
  r.tracked('MODULE',ML+4,hy+9.5,5.6,t.muted);r.tracked('WHAT IT DELIVERED',ML+W0+4,hy+9.5,5.6,t.muted);r.tracked('SUCCESS',ML+W0+W1+4,hy+9.5,5.6,t.muted);r.tracked('LICENCE USAGE',ML+W0+W1+W2+4,hy+9.5,5.6,t.muted);
  r.y=hy+14;r.line(ML,r.y,W-MR,r.y,t.ink,0.7);r.y+=2;
  rows.forEach(function(row,i){
    var rh=heights[i];r.ensure(rh+2);
    var y=r.y;if(i%2===0){doc.setFillColor(t.panel);doc.rect(ML,y,CW,rh,'F');}
    r.font('sans','bold',8,t.ink);doc.text(row.key,ML+4,y+11);
    r.font('sans','normal',5.8,t.faint);doc.text(clamp(row.sub,14),ML+4,y+19);
    r.font('sans','normal',SZ,t.body);doc.text(row._t,ML+W0+4,y+9.5,{lineHeightFactor:LD/SZ});
    if(row.ring!=null){
      doc.setFillColor(t.hair);doc.rect(ML+W0+W1+4,y+5,40,5,'F');doc.setFillColor(row.ring>=80?t.good:row.ring>=60?t.warning:t.critical);doc.rect(ML+W0+W1+4,y+5,40*row.ring/100,5,'F');
      r.font('sans','bold',7,t.ink);doc.text(row.ring+'%',ML+W0+W1+48,y+10);
    }else{r.font('sans','normal',SZ,t.faint);doc.text('\u2014',ML+W0+W1+4,y+10);}
    r.font('sans','normal',SZ,t.body);doc.text(row._l,ML+W0+W1+W2+4,y+9.5,{lineHeightFactor:LD/SZ});
    if(row.pct!=null){var by2=y+9.5+row._l.length*LD-3;doc.setFillColor(t.hair);doc.rect(ML+W0+W1+W2+4,by2,70,4,'F');doc.setFillColor(row.pct>=90?t.warning:t.primary);doc.rect(ML+W0+W1+W2+4,by2,70*Math.min(100,row.pct)/100,4,'F');}
    r.y=y+rh;r.line(ML,r.y,W-MR,r.y,t.hair,0.45);
  });
  r.y+=6;
  if(!arr(v.modules).length)r.callout('No paid module licences found','Only free, trial or expired licences were visible to this scan, so there are no paid modules to report.','muted');
  var st={};arr(v.licences).forEach(function(l){st[l.key]=l;});
  var foldTxt=folded.length?'Not measured by this scan: '+folded.map(function(m){return m.key+(st[m.key]?' ('+st[m.key].detail+')':'');}).join('; ')+'. ':'';
  var basis=foldTxt+'Licence state comes from the account\u2019s licence list; trial, expired and free modules are shown but not counted as active. Delivery comes from each module\u2019s dashboard or the Advisor execution sample. Licence usage is compared only where the usage API reports the same unit. No monetary estimate is made.'+(v.notes.length?' '+v.notes.join(' '):'');
  if(r.y+r.wrap(basis,CW,7.8,'sans','italic').length*10.4+10<=BOTTOM)r.note(basis);
}
function targetedScopeTable(r,T){
  var hasRun=arr(T.pipelines).some(function(p){return p&&typeof p.active==='boolean';});
  var lastRun=function(p){if(!p.lastRun)return 'no runs recorded';var d=new Date(p.lastRun);return isNaN(d.getTime())?'\u2014':d.toISOString().slice(0,10)+(p.active?' (in window)':'');};
  var rows=arr(T.pipelines).slice(0,60).map(function(p){var row=[txt(p.name||p.identifier),txt(p.identifier),txt((p.org||'')+' / '+(p.project||''))];if(hasRun)row.push(lastRun(p));return row;});
  if(rows.length){
    r.exhibit('Pipelines in scope');
    if(hasRun)r.table(['PIPELINE','IDENTIFIER','ORG / PROJECT','LAST RUN'],rows,[140,120,130,94],{size:6.8,leading:8.8});
    else r.table(['PIPELINE','IDENTIFIER','ORG / PROJECT'],rows,[170,150,164],{size:6.8,leading:8.8});
    if(arr(T.pipelines).length>60)r.para('Showing 60 of '+nfmt(T.pipelineCount)+' pipelines in scope.');
    if(typeof T.activeCount==='number'&&T.windowDays)r.para(nfmt(T.activeCount)+' of '+nfmt(T.pipelineCount)+' selected pipelines ran in the last '+T.windowDays+' days'+(T.idleSkipped?'; the '+nfmt(T.idleSkipped)+' that did not were not queried for executions and contribute no runs':'')+'.');
  }
  if(arr(T.templates).length){
    r.exhibit('Templates selected');
    r.table(['TEMPLATE','IDENTIFIER','SCOPE'],arr(T.templates).slice(0,40).map(function(t){return [txt(t.name||t.identifier),txt(t.identifier),txt(t.scope||'')];}),[170,150,164],{size:6.8,leading:8.8});
  }
}
function section1Targeted(r,T){
  var m=r.m, ex=r.execModel();
  r._nextBoundary={text:'EXECUTIVE REPORT  \u00b7  BEGINS',tone:'open',note:'Targeted scan \u00b7 selected pipelines only'};
  var byPipeline=T.mode==='pipeline';
  r.section('1',nfmt(T.pipelineCount)+' pipeline'+(T.pipelineCount===1?'':'s')+' in '+nfmt(T.projectCount)+' project'+(T.projectCount===1?'':'s')+(byPipeline?' were selected directly':' use the '+nfmt(T.templateCount)+' selected template'+(T.templateCount===1?'':'s'))+'. This report covers their reliability, usage, module delivery metrics and YAML structure. It is not an account-wide assessment.');
  var _critHi=m.sev.critical+m.sev.high;
  r.exhibit('Targeted scan at a glance',200);
  r.execTiles([
    {label:'EXECUTION SUCCESS',value:ex.rate+'%',note:nfmt(num(ex.success)+num(ex.ignoreFailed))+' of '+nfmt(ex.completed)+' completed (incl. IgnoreFailed as success)',sub:(ex.ignoreFailed>0?(ex.literalRate+'% excluding ignore failures \u00b7 '):'')+'Target '+ex.target+'%',tone:ex.rate<60?r.t.critical:r.t.primary},
    {label:'RUNS IN SAMPLE',value:nfmt(m.totalRuns),note:m.observation,sub:m.sampled?'bounded sample':'complete window',tone:r.t.primary},
    {label:'CRITICAL AND HIGH FINDINGS',value:nfmt(_critHi),note:nfmt(m.F.length)+' initiatives  \u00b7  '+nfmt(m.sev.critical)+' critical',sub:'Priority list in section 2',tone:r.t.warning},
    {label:'SCOPE',value:nfmt(T.pipelineCount),note:'pipelines  \u00b7  '+nfmt(T.projectCount)+' projects'+(typeof T.activeCount==='number'&&T.windowDays?'  \u00b7  '+nfmt(T.activeCount)+' ran in '+T.windowDays+'d':''),sub:byPipeline?'selected directly':'via '+nfmt(T.templateCount)+' template(s)',tone:r.t.primary},
    {label:'FAILURE CONCENTRATION',value:ex.top6.length?ex.top6.length+' patterns':'\u2014',note:ex.top6total?'cover '+ex.coverPatternPct+'% of the '+nfmt(ex.gap)+'-run gap':'no clusters extracted in this sample',sub:'Detail in section 4',tone:r.t.primary},
    {label:'NOT COLLECTED',value:nfmt(arr(T.skipped).length)+' areas',note:arr(T.skipped).map(function(x){return x.label;}).join(', '),sub:'Greyed in sections 6, 7, 9, 10, 11, 12',tone:r.t.stone}
  ]);
  r.callout('How to read this report','Every figure is limited to the selected pipelines and the execution window shown in section 14. Account maturity scoring, delegate fleet, access, audit and team sections are intentionally empty; they appear as greyed pages so section numbers stay stable across reports.','muted');
  if(r.edition==='brief'){ stuckBranchPdfExhibit(r, m); buildFailureIdlePdfExhibit(r, m); }
  targetedScopeTable(r,T);
}
function section1(r){
  var T=targetedOf(r);
  if(T)return section1Targeted(r,T);
  var m=r.m, S=m.S, ex=r.execModel();
  r._nextBoundary={text:'EXECUTIVE REPORT  \u00b7  BEGINS',tone:'open',note:'Sections 1\u20133 read in ten minutes'};
  // Executive brief — page 1.
  r.section('1','Half of all completed runs fail. Six patterns explain most of the failure population. The account operates at enterprise scale ('+nfmt(m.D.org_count)+' organisations, '+nfmt(m.D.project_count)+' projects, '+nfmt(m.D.pipeline_count)+' pipelines), but execution reliability, not adoption, is the binding constraint on realised platform value.');
  // Six-tile at-a-glance.
  var _critHi=m.sev.critical+m.sev.high;
  var _clusters=ex.top6.length;
  r.exhibit('Account at a glance',280);
  r.execTiles([
    {label:'EXECUTION SUCCESS', value:ex.rate+'%',
     note:nfmt(num(ex.success)+num(ex.ignoreFailed))+' of '+nfmt(ex.completed)+' completed (incl. IgnoreFailed as success)',
     sub:(ex.ignoreFailed>0?(ex.literalRate+'% success rate excluding ignore failures \u00b7 '):'')+'Target '+ex.target+'%', tone:ex.rate<60?r.t.critical:r.t.primary},
    {label:'RUNS TO CLOSE THE 80% GAP', value:nfmt(ex.gap),
     note:'Additional successful run(s) required to reach '+ex.target+'%',
     sub:'This is the exec KPI', tone:r.t.critical},
    {label:'CRITICAL AND HIGH FINDINGS', value:nfmt(_critHi),
     note:nfmt(m.F.length)+' initiatives  \u00b7  '+nfmt(m.sev.critical)+' critical',
     sub:'Priority list in section 2', tone:r.t.warning},
    {label:'SCOPE', value:nfmt(m.D.pipeline_count),
     note:'pipelines  \u00b7  '+nfmt(m.D.project_count)+' projects  \u00b7  '+nfmt(m.D.org_count)+' orgs',
     sub:'Modules in use: see section 10', tone:r.t.primary},
    {label:'MATURITY SCORE', value:String(Math.round(m.score)),
     note:'out of 100',
     sub:'Threshold 60  \u00b7  target 80', tone:m.score<60?r.t.warning:r.t.good},
    {label:'FAILURE CONCENTRATION', value:_clusters?_clusters+' patterns':'\u2014',
     note:ex.top6total?'cover '+ex.coverPatternPct+'% of the '+nfmt(ex.gap)+'-run gap':'no clusters extracted in this sample',
     sub:'Detail in section 4', tone:r.t.primary}
  ]);
  // Editorial pull-quote — "the ask".
  var _rateEnd=Math.min(80, ex.rate+Math.round(100*ex.top6total/(ex.completed||1)));
  var _totalEff=sum(m.F,effort);
  // v6.3.11: when stuck-branch detection ran and produced a materially different adjusted
  // rate, surface it in the ask so the number the reader sees reconciles with the Reliability
  // tab headline. Otherwise the raw ask stands.
  var _sbTot0=(m.D.execution_insights&&m.D.execution_insights.stuck_branches_totals)||null;
  var _rateStr=ex.rate+'%';
  if(_sbTot0 && _sbTot0.redundant_failed_runs>0 && (ex.completed||0)>0){
    var _adjSucc=num(ex.success||0)+num(ex.ignoreFailed||0)+_sbTot0.redundant_failed_runs;
    var _adjR=Math.round(100*_adjSucc/ex.completed);
    if((_adjR - ex.rate) >= 2){
      _rateStr=ex.rate+'% raw / '+_adjR+'% adjusted for '+_sbTot0.redundant_failed_runs+' stuck-branch rerun(s)';
    }
  }
  var _ask='Fund a ninety-day reliability programme. It targets execution success from '+_rateStr+' to approximately '+_rateEnd+'% in one quarter, closes '+ex.coverPatternPct+'% of the '+nfmt(ex.gap)+'-run gap through six recurring failure patterns, and costs roughly '+nfmt(_totalEff||360)+' engineer-hours. The five recommendations are on page 5.';
  r.pullQuote(_ask,'burgundy');
  // Reading confidence — where each figure comes from.
  r.exhibit('Reading confidence',110);
  r.confidenceStrip([
    {k:'Observation window',    v:m.observation,                                          tone:'good'},
    {k:'Execution sample',      v:nfmt(m.totalRuns)+' runs '+(m.sampled?'(bounded sample)':'(complete)'), tone:m.sampled?'warning':'good'},
    {k:'Project coverage',      v:nfmt(m.D.project_count)+' projects analysed',           tone:'good'},
    {k:'Failure clustering',    v:_clusters?_clusters+' patterns extracted from summary + deep clusters':'no clusters extracted', tone:_clusters?'good':'warning'},
    {k:'Score model',           v:'v'+m.version+' evidence-weighted',                     tone:'good'}
  ]);
  if(r.edition==='brief'){ stuckBranchPdfExhibit(r, m); buildFailureIdlePdfExhibit(r, m); }
  // Page 2 — Where we stand.
  r.subheading('Where we stand across the maturity dimensions',18,220);
  r.para('The radar positions every scored dimension against the 80 target. Bullet charts underneath show reliability of each licensed execution module against the same target. Sources are the check-level scores the analyzer produces (section 12) and the classified module scoreboard (section 4).',{after:8});
  if(ex.dims.length>=3){
    r.exhibit('Maturity radar  \u00b7  score against 80 target',210);
    r.radar(ex.dims,ex.target);
    r.note('Solid polygon: current score.   Dashed polygon: 80 target.   Each vertex is the average of the scored checks in that rubric category.');
  }
  if(m.licensedModuleRows.length){
    r.exhibit('Reliability by licensed module  \u00b7  bullet against 80 target',90);
    r.bulletRow(m.licensedModuleRows.map(function(row){
      var completed=num(row.completed,num(row.success)+num(row.ignoreFailed)+num(row.failed)+num(row.aborted));
      var rate=row.successRate!=null?num(row.successRate):(completed?Math.round(100*(num(row.success)+num(row.ignoreFailed))/completed):0);
      return {label:row.module||row.name||'Module', actual:rate, target:80,
              right:nfmt(row.total||row.runs||completed)+' runs  \u00b7  '+nfmt(row.failed)+' failed'};
    }));
    // Overview companion note (unique stage/builds units) — full columns live in §4 scoreboard.
    (function(){
      var _ov=readPdfOverviewCompanions(m);
      var _cdRow=m.licensedModuleRows.find(function(r){return /^CD$/i.test(r.module||r.name||'');});
      var _ciRow=m.licensedModuleRows.find(function(r){return /^CI$/i.test(r.module||r.name||'');});
      var _bits=[];
      if(_cdRow&&_ov.stage){
        var _cdOv=overviewCompanionCells('CD',_ov.stage,_ov.builds);
        _bits.push('CD Overview: '+_cdOv.volume+' · '+_cdOv.success);
      }
      if(_ciRow&&_ov.builds){
        var _ciOv=overviewCompanionCells('CI',_ov.stage,_ov.builds);
        _bits.push('CI Overview: '+_ciOv.volume+' · '+_ciOv.success);
      }
      if(_bits.length){
        r.note('Account Overview companions (different units from pipeline success above): '+_bits.join(' · ')+'. Full Overview volume / Overview success columns are on the Module reliability scoreboard in section 4.');
      }
      var _cdB=_cdRow;
      var _ciB=_ciRow;
      if(!_cdB||!_ciB) return;
      var _cdIg2=num(_cdB.ignoreFailed);
      var _cdComp2=num(_cdB.completed,num(_cdB.success)+_cdIg2+num(_cdB.failed)+num(_cdB.aborted));
      var _cdR=_cdComp2?Math.round(100*(num(_cdB.success)+_cdIg2)/_cdComp2):0;
      if(_cdR>=5) return;
      var _extra=_ov.stage
        ?(' Account Deployments reports '+nfmt(_ov.stage.total)+' stage deploys'+
          (_ov.stage.stageSuccess!=null?(' at ~'+_ov.stage.stageSuccess+'% stage success'):'')+
          ' — see Overview columns on the Module reliability scoreboard in section 4.')
        :'';
      r.note('Reading CD '+_cdR+'%: This bullet measures end-to-end pipeline success, not deployment-stage outcomes. Successful CD stage deploys on the Harness Deployments dashboard are real and are not contradicted by a near-0% CD pipeline rate here.'+_extra+' When a pipeline fails at expression evaluation or a CI stage upstream of the CD stage, the CD stage never runs — that failure counts here but is invisible to the Deployments widget (which counts only CD stage instances that executed). Fixing the CI / expression root cause identified in section 4 recovers both the CI and CD dials simultaneously — they share the same upstream failure.');
    })();
  }
  r.callout('Management interpretation','Adoption is not the problem — the licensed modules are in real use at scale. Reliability and CI performance are the two red dials, and both are addressable inside a single ninety-day programme (section 3).','note');
  // cascade note now nested under Reliability by licensed module above.
  // Page 3 — Where value leaks.
  r.subheading('Where value leaks',18,220);
  r.para('The run outcomes bar accounts for every execution in the observation window. The concentration chart names the recurring failure patterns that carry the failure population and reads the cumulative coverage line against the 80% gap.',{after:8});
  r.exhibit('Execution outcomes  \u00b7  '+nfmt(ex.analysed)+' runs analysed',60);
  r.stacked([
    {label:'Succeeded',        value:num(ex.success)+num(ex.ignoreFailed),  color:r.t.good},
    {label:'Failed',           value:ex.failed,   color:r.t.critical},
    {label:'Aborted',          value:ex.aborted,  color:r.t.warning},
    {label:'In-flight / other',value:ex.inflight, color:r.t.stone}
  ]);
  if(ex.top6.length){
    r.exhibit('Failure concentration  \u00b7  top '+ex.top6.length+' patterns of '+ex.clusters.length,190);
    r.pareto(ex.top6.map(function(c){
      return {label:txt(c.pattern||c.label||c.exampleMessage||c.normalized||'Unclassified'),
              count:num(c.count||c.occurrences),
              owner:c.owner||c.failModule||c.primaryModule||'—',
              pipes:num(c.affectedPipelines,0)||(Array.isArray(c.pipelines)?c.pipelines.length:0)};
    }), ex.gap || ex.failed || ex.top6total);
  }
  // Twin callouts — pattern view vs pipeline view. Both real; never summed.
  r.ensure(80);
  var _cw=Math.floor((CW-10)/2),_cy=r.y;
  r.doc.setFillColor(r.t.panel);r.doc.rect(ML,_cy,_cw,70,'F');
  r.doc.setFillColor(r.t.primary);r.doc.rect(ML,_cy,3,70,'F');
  r.tracked('CLOSING THE GAP  \u00b7  BY FAILURE PATTERN',ML+10,_cy+11,5.6,r.t.muted);
  r.font('sans','normal',8,r.t.body);
  r.doc.text(r.doc.splitTextToSize('The top '+ex.top6.length+' patterns cover '+nfmt(Math.min(ex.top6total,ex.gap))+' of the '+nfmt(ex.gap)+' runs that must flip \u2014 '+ex.coverPatternPct+'% of the gap. Full ranking in section 4.',_cw-16),ML+10,_cy+24,{lineHeightFactor:1.4});
  var _cx2=ML+_cw+10;
  r.doc.setFillColor(r.t.panel);r.doc.rect(_cx2,_cy,_cw,70,'F');
  r.doc.setFillColor(r.t.secondary);r.doc.rect(_cx2,_cy,3,70,'F');
  r.tracked('CLOSING THE GAP  \u00b7  BY PIPELINE',_cx2+10,_cy+11,5.6,r.t.muted);
  r.font('sans','normal',8,r.t.body);
  var _pipeText='The '+ex.pipesConsidered+' worst pipeline(s) cover '+nfmt(ex.top10PipeCovered)+' runs \u2014 '+ex.coverPipePct+'% of the gap.';
  if(ex.universePipes) _pipeText+=' Failures span '+nfmt(ex.universePipes)+' pipelines, so no short list closes the gap on its own.';
  r.doc.text(r.doc.splitTextToSize(_pipeText,_cw-16),_cx2+10,_cy+24,{lineHeightFactor:1.4});
  r.y+=76;
  r.note('These are alternative views of the same failed runs, not additive. Detailed rankings in section 4.');
}

function section2(r){
  var m=r.m;
  r.section('2','One priority list only. Five entries, ranked by severity, blast radius and template leverage. Each entry names its owner, affected-item count and effort; unit costs, not a calendar schedule. Full rationale and implementation detail remain in the corresponding detailed evidence sections.');
  // Impact-effort scatter using real effort_hours + findingCount(f) from each priority.
  var _bubbles=m.priorities.slice(0,5).map(function(f,i){
    var eff=effort(f);
    return {id:'R'+(i+1), title:titleOf(f), effort:eff||0, impact:findingCount(f), sev:f.severity||'medium'};
  });
  if(_bubbles.some(function(b){return b.effort>0 || b.impact>0;})){
    r.exhibit('Impact against effort  \u00b7  bubble size scales with affected items',190);
    r.impactEffort(_bubbles);
    r.note('Effort is the source per-finding unit cost. Impact is the affected-item count for that finding, not runs recovered.');
  }
  // Rich rec rows (replaces the old table + per-finding subheadings).
  r.exhibit('The five recommendations');
  m.priorities.slice(0,5).forEach(function(f,i){
    var eff=effort(f);
    r.recRow({
      id:'R'+(i+1),
      title:titleOf(f),
      sev:f.severity,
      scope:nfmt(findingCount(f))+' affected',
      owner:_recOwner(f),
      effortLabel:eff?'~'+nfmt(eff)+'h':'Review',
      impactLabel:nfmt(findingCount(f))+' items'
    },i,5);
  });
}

function section3(r){
  var p=r.m.priorities, m=r.m, ex=r.execModel();
  r.section('3','A ninety-day programme in three phases. Effort is expressed as sequencing; per-item hours remain unit costs, not a schedule. The gantt below assigns each of the five priority recommendations to a phase and marks the milestones leadership will use to review progress.');
  // Gantt from the priority count.
  var recs=p.slice(0,5);
  // The ranked list determines sequencing: R1–R2 containment, R3–R4 stabilisation,
  // R5 standardisation. This guarantees every displayed recommendation has exactly one lane.
  var _rows=recs.map(function(f,i){
    return {label:'R'+(i+1)+'  '+clamp(titleOf(f),24),
            start:i<2?i:(i<4?2+(i-2):6),
            dur:i<2?3:(i<4?5:7),
            col:i<2?r.t.critical:(i<4?r.t.warning:r.t.primary)};
  });
  var _phases=[
    {name:'Containment',    start:0, dur:2, col:r.t.critical},
    {name:'Stabilisation',  start:2, dur:6, col:r.t.warning},
    {name:'Standardisation',start:8, dur:5, col:r.t.primary}
  ];
  var _projected=Math.min(ex.target,ex.rate+Math.round(100*Math.min(ex.top6total,ex.gap)/(ex.completed||1)));
  var _successStep=Math.max(1,Math.round((_projected-ex.rate)/2));
  var _milestones=[
    {w:2,  label:'Rate '+ex.rate+'% \u2192 '+(ex.rate+_successStep)+'%'},
    {w:8,  label:'CI regression targets in place'},
    {w:13, label:'Rate \u2192 '+_projected+'%'}
  ];
  if(_rows.length){
    r.exhibit('Programme sequence  \u00b7  five workstreams, three phases, three milestones',180);
    r.gantt(_rows, _phases, _milestones);
  }
  // Phase deliverables + success measures.
  r.exhibit('Phase deliverables and how success is measured');
  var _phRows=[
    ['1  Containment',      'Highest-severity findings owned, worst-offender pipelines stabilised',       'Platform + squads', 'Success '+ex.rate+' \u2192 '+(ex.rate+_successStep)+'%'],
    ['2  Stabilisation',    'CI cache and Test Intelligence rolled out; CD failure strategies in place',  'DevEx + SRE',       'CI p95 recovery targets met'],
    ['3  Standardisation',  'Duplicate pipelines consolidated onto shared stage templates',                'Platform Eng',      'Maintenance surface -N pipelines']
  ];
  r.table(['PHASE','DELIVERABLE','OWNER','SUCCESS MEASURE'],_phRows,[92,190,90,112,0],{size:7.2,leading:10.2});
  // Decisions required now — derived heuristically from priorities.
  r.exhibit('Decisions required from leadership now',90);
  var _decisions=[];
  if(recs[0]) _decisions.push({decision:'Name a single accountable owner for R1 \u2014 '+clamp(titleOf(recs[0]),50), who:_recOwner(recs[0]), by:'Week 1'});
  if(recs[1]||recs[2]){
    var _cw2=(recs[1]&&recs[1].category)||(recs[2]&&recs[2].category)||'the CI stabilisation workstream';
    _decisions.push({decision:'Approve the change window for R2\u2013R3 remediation across '+txt(_cw2), who:'DevEx + squad leads', by:'Week 2'});
  }
  _decisions.push({decision:'Confirm licensing scope for the security workstream, or accept scanner steps remain inside CI stages', who:'Security + Commercial', by:'Week 3'});
  r.decisionsBlock(_decisions);
  // Close the executive report — the very last block on section 3.
  r.boundaryBand('EXECUTIVE REPORT  \u00b7  ENDS','close','Detailed evidence report follows');
}
function stuckBranchPdfExhibit(r, m){
  var ei=(m.D&&m.D.execution_insights)||{};
  var _sbList=arr(ei.stuck_branches);
  var _sbTot=ei.stuck_branches_totals||null;
  if(!ei.stuck_branches_enabled && (!_sbTot || !_sbList.length)) return;
  var _msFmt=function(x){x=+x||0;if(x<60000)return Math.round(x/1000)+'s';if(x<3600000)return Math.round(x/60000)+'m';return (x/3600000).toFixed(1)+'h';};
  var _cov=(ei.stuck_branches_coverage)||{};
  // Header should not claim "high-confidence, SHA-backed" when fail-open contributes rows.
  var _shaBacked=((_sbTot&&_sbTot.pure_rerun_count)||0)+((_sbTot&&_sbTot.fix_iteration_count)||0);
  var _branchOnly=((_sbTot&&_sbTot.unknown_pattern_count)||0)+((_sbTot&&_sbTot.mixed_pattern_count)||0);
  var _heading=(_branchOnly>0 && _shaBacked>0)
    ? 'Stuck feature-branch retry loops ('+_shaBacked+' SHA-backed + '+_branchOnly+' branch-only)'
    : (_branchOnly>0 && _shaBacked===0)
      ? 'Stuck feature-branch retry loops (branch-only — commit SHA unavailable)'
      : 'Stuck feature-branch retry loops (high-confidence, SHA-backed)';
  r.subheading(_heading,14,160);
  if(!_sbTot) _sbTot={stuck_branch_count:0,pure_rerun_count:0,fix_iteration_count:0,avg_time_to_recovery_ms:0,avg_rerun_ci_ms:0,avg_waiting_ms:0,avg_attempts_per_cohort:0,dropped_no_sha:0,dropped_gap_to_success:0,dropped_unresolved_streaks:0,unknown_pattern_count:0,mixed_pattern_count:0};
  if(!_sbList.length){
    var _fillNote=(+_cov.sha_fetched)?(' Deep-GET filled '+(_cov.sha_filled||0)+'/'+_cov.sha_fetched+' commit SHAs.') : '';
    var _endpointNote=(+_cov.sha_fetched>0 && (+_cov.sha_filled)===0)?(' If the scan log names an HTTP-status count under the diagnostic line, the deep-GET route is unavailable on this deployment; a rescan on the current build uses the corrected /execution/v2/{id} path.'):'';
    r.para('The analyzer ran on this account. No SHA-backed resolved cohort survived the correlation bar. Dropped: '+(+_sbTot.dropped_no_sha||0)+' without commit SHA, '+(+_sbTot.dropped_gap_to_success||0)+' success beyond explicit success_gap_ms override (0 with v6.3.24 default), '+(+_sbTot.dropped_unresolved_streaks||0)+' unresolved.'+_fillNote+_endpointNote+' When deep-GET fills 0 SHAs, a rescan keeps unknown-SHA resolved streaks instead of an empty table. The Reliability tab shows the same empty-state exhibit so a missing table is never silent.',{after:6});
    return;
  }
  r.metrics([
    {value:nfmt(_sbTot.stuck_branch_count),label:'Resolved cohorts',note:(_sbTot.pure_rerun_count||0)+' pure rerun / '+(_sbTot.fix_iteration_count||0)+' fix iteration'+(_sbTot.unknown_pattern_count?(' / '+_sbTot.unknown_pattern_count+' unknown SHA'):'')},
    {value:_msFmt(_sbTot.avg_time_to_recovery_ms||0),label:'Avg recovery / cohort',note:'whole loop: first fail to pass'},
    {value:_msFmt(_sbTot.avg_rerun_ci_ms||0),label:'Avg CI compute / cohort',note:_msFmt(_sbTot.avg_rerun_ci_per_attempt_ms||(_sbTot.total_attempts>0?Math.round((_sbTot.ci_compute_wasted_ms||0)/_sbTot.total_attempts):0)||0)+' per failed run'},
    {value:_msFmt(_sbTot.avg_waiting_ms||0),label:'Avg gap between builds / cohort',note:'all gaps in the loop, summed - raw clock, not filtered to work hours'},
    {value:_msFmt(_sbTot.avg_waiting_per_attempt_ms||(_sbTot.total_attempts>0?Math.round((_sbTot.total_waiting_ms||0)/_sbTot.total_attempts):0)||0),label:'Avg gap between builds / attempt',note:'one execution ending to the next starting'},
    {value:(_sbTot.avg_attempts_per_cohort||0).toFixed(1),label:'Avg attempts / cohort',note:'failed executions in each loop'}
  ]);
  r.note('/ cohort is the whole retry loop. / attempt is one execution inside it - the gap between retries, not between different branches.');
  r.note('GAP BETWEEN BUILDS IS RAW ELAPSED CLOCK - one run ending to the next starting, added up, with nothing filtered out. Nights, weekends and abandoned work count in full, so read it as a ceiling on human time rather than as human time. The build-failure exhibit measures the same gaps the same way over a wider set of failures, so the two are in the same unit and can be added together - count the overlap once.',{after:4});
  r.para((_cov && _cov.sha_required===false)
    ? 'Same CI pipeline + same normalized source branch (or Harness rerun-chain ID when branch is absent) + at least three failed attempts + a Success anywhere in the selected scan window. Missing SHAs are classified unknown rather than silently dropped.'
    : 'Same CI pipeline + same normalized source branch (or Harness rerun-chain ID when branch is absent) + commit SHA on every failed attempt + at least three failed attempts + a Success anywhere in the selected scan window. A rerun-chain ID is direct Harness ancestry evidence, not a fabricated branch. The reviewer-chosen 30 / 60 / 90-day scan window is the sole time bound.',{after:4});
  // Coverage / transparency sub-line — mirrors the UI so a PDF reader sees the same math.
  var _shaPct=_cov.ci_execs_scanned>0?Math.round(100*(_cov.with_commit_sha||0)/_cov.ci_execs_scanned):0;
  var _covBits=[];
  _covBits.push('SHA on listing+enrichment: '+_shaPct+'% of '+nfmt(_cov.ci_execs_scanned||0)+' CI runs');
  if(+_cov.sha_fetched) _covBits.push('deep-fetched '+(_cov.sha_filled||0)+'/'+_cov.sha_fetched);
  if(+_cov.dropped_object_branch) _covBits.push(_cov.dropped_object_branch+' runs skipped (branch was an object, not a string)');
  if(+_sbTot.dropped_no_sha) _covBits.push('dropped '+_sbTot.dropped_no_sha+' without SHA');
  if(+_sbTot.dropped_gap_to_success) _covBits.push(_sbTot.dropped_gap_to_success+' success >30d late');
  if(+_sbTot.dropped_unresolved_streaks) _covBits.push(_sbTot.dropped_unresolved_streaks+' unresolved');
  if(+_sbTot.dropped_short_streaks) _covBits.push(_sbTot.dropped_short_streaks+' short');
  r.note(_covBits.join(' \u00b7 '));
  // Cohort membership depends on recovering a branch per run, which is budget- and permission-
  // dependent and varies between scans, so the attribution rate travels with the span.
  try {
    var _sbScanned = num(_cov.ci_execs_scanned);
    var _sbAbsent = _sbScanned ? Math.round(100*Math.max(0, _sbScanned-num(_cov.with_branch))/_sbScanned) : null;
    var _sbProvNote = pdfProvenanceNote(_cov.provenance,
      _sbAbsent==null ? '' : ('branch absent on '+_sbAbsent+'% of CI runs before recovery, which moves which runs can form a cohort at all'));
    if(_sbProvNote) r.note(_sbProvNote);
  } catch(_sbPe){}
  // v6.3.27: Failure population reconciliation. Mirrors the UI card strip so a PDF-only
  // reviewer sees the same "where do the other 92% of failures live?" breakdown.
  try {
    // v6.3.49: this table was two releases behind the UI. v6.3.44 replaced two projected run
    // counts here with the measured totals the analyzer already carries, but the change was only
    // ever applied to the UI - so the PDF went on printing cohorts x rounded-average while the UI
    // printed the exact figure, and the same scan reported two different run counts depending on
    // which surface you read. The rounding alone moved the PDF number by up to 20%.
    var _reportedPdf = +_sbTot.total_attempts || 0;
    var _unresolvedExecsPdf = +_sbTot.unresolved_failed_runs || 0;
    // Prefer the exact ratio over the stored average, and print nothing rather than a placeholder
    // when neither is available - the old `|| 4` put an invented 4.0 in a column of measurements.
    var _cohortsPdf = +_sbTot.stuck_branch_count || 0;
    var _avgAttPdf = (_reportedPdf && _cohortsPdf) ? (_reportedPdf / _cohortsPdf)
                   : (+_sbTot.avg_attempts_per_cohort || 0);
    var _mainlineExecsPdf = (+_cov.mainline_excluded_execs)||0;
    // The one row that is still an estimate. It says so in its own note, as it does in the UI.
    var _shortExecsPdf = Math.round(((+_sbTot.dropped_short_streaks||0) * 1.5));
    var _objectBranchPdf = (+_cov.dropped_object_branch)||0;
    var _scannedPdf = (+_cov.ci_execs_scanned)||0;
    var _withBranchPdf = (+_cov.with_branch)||0;
    var _noBranchPdf = Math.max(0, _scannedPdf - _withBranchPdf - _objectBranchPdf);
    var _noBranchPctPdf = _scannedPdf ? Math.round(100*_noBranchPdf/_scannedPdf) : 0;
    var _nbcPdf = _cov.no_branch_classification || null;
    var _expectedBranchlessPdf = _nbcPdf ? (+_nbcPdf.expected_branchless||0) : _noBranchPdf;
    var _rerunLinkedUnknownPdf = _nbcPdf ? (+_nbcPdf.rerun_linked_branch_unknown||0) : 0;
    var _actionableMissingPdf = _nbcPdf ? (+_nbcPdf.actionable_missing_git||0) : 0;
    var _actionablePctPdf = _scannedPdf ? +(100*_actionableMissingPdf/_scannedPdf).toFixed(1) : 0;
    var _branchRecoveredRerunPdf = (+_cov.branch_recovered_by_rerun)||0;
    var _branchRecoveredGraphPdf = (+_cov.branch_recovered_by_graph)||0;
    var _branchRecoveredPdf = _branchRecoveredRerunPdf + _branchRecoveredGraphPdf;
    var _diagPdf = _cov.no_branch_diag || null;
    var _diagVerdictPdf = '';
    if(_diagPdf && _diagPdf.sampled){
      if(_diagPdf.recovered_branch_count > 0){
        _diagVerdictPdf = 'Stratified detail diagnostic recovered '+_diagPdf.recovered_branch_count+'/'+_diagPdf.sampled+'; recoverable webhook/PR roots are enriched automatically.';
      } else if(_diagPdf.deep_get_failed >= Math.floor(_diagPdf.sampled/2)){
        _diagVerdictPdf = 'diagnostic: deep-GET failed for '+_diagPdf.deep_get_failed+'/'+_diagPdf.sampled+' (permission/endpoint).';
      } else {
        _diagVerdictPdf = 'diagnostic: deep-GET recovered 0/'+_diagPdf.sampled+' — these runs are legitimately branchless (manual / scheduled / API triggers).';
      }
    }
    if(_scannedPdf > 0){
      r.exhibit('Failure population reconciliation ('+nfmt(_scannedPdf)+' CI runs; raw branch absent '+_noBranchPctPdf+'%)');
      var _recoRows = [];
      _recoRows.push(['Expected branchless triggers', nfmt(_expectedBranchlessPdf)+' runs', 'Manual Run, scheduled/cron and API roots — excluded from the coverage-hole KPI.']);
      if(_rerunLinkedUnknownPdf) _recoRows.push(['Rerun-linked, branch unknown', nfmt(_rerunLinkedUnknownPdf)+' runs', 'Harness ancestry is present; stitched by retry-chain ID without inventing a branch.']);
      _recoRows.push(['ACTIONABLE MISSING GIT CONTEXT', nfmt(_actionableMissingPdf)+' runs ('+_actionablePctPdf+'%)', 'Webhook/PR-triggered or unexplained after inheritance and targeted root GET. Honest target: <10%. '+_diagVerdictPdf]);
      if(_branchRecoveredPdf) _recoRows.push(['Branch recovered during scan', nfmt(_branchRecoveredPdf)+' runs', nfmt(_branchRecoveredRerunPdf)+' from rerun ancestry/root detail; '+nfmt(_branchRecoveredGraphPdf)+' from rendered CI codebase / Git Clone specs in the full execution graph.']);
      if(_mainlineExecsPdf) _recoRows.push(['Mainline branches excluded by design', nfmt(_mainlineExecsPdf)+' runs', 'main/master/develop/release/*/hotfix/*/prod/staging/qa/uat — fixed by NEXT merge, not by retrying same branch']);
      // v6.3.32: CI-stage gate. IaCM stages run on CI build infrastructure, so Harness reports
      // module:ci on them; without this gate Terraform/scanner/deploy failures were reported as
      // build retry loops.
      if(+_sbTot.excluded_non_ci_failures) _recoRows.push(['Non-CI causal failures excluded', nfmt(+_sbTot.excluded_non_ci_failures)+' runs', 'Causal failed stage was provably IaCM, CD or STO (Terraform, scanner gate, deploy). These break a retry streak rather than joining it.']);
      // v6.3.34: cohort membership requires a stage-PROVEN CI failure. The relaxed wording only
      // appears on accounts where strict proof reported zero cohorts.
      if(+_sbTot.ci_assumed_failures) _recoRows.push([
        _sbTot.ci_proof_relaxed ? 'Unattributed causal failures included (UNPROVEN)' : 'Unattributed causal failures excluded',
        nfmt(+_sbTot.ci_assumed_failures)+' runs',
        _sbTot.ci_proof_relaxed
          ? 'No stage graph was returned, so the causal stage type is unverified. Requiring proof reported zero cohorts on this account, so the bar was lowered rather than hiding real retry loops behind an empty table. Cohorts above are unproven CI.'
          : 'No stage graph proved the causal failure was CI. Excluded from cohorts under the no-guess rule; reported here as a coverage gap.'
      ]);
      if(+_sbTot.dropped_short_streaks) _recoRows.push(['Short streaks (<3 fails then pass)', nfmt(+_sbTot.dropped_short_streaks)+' branches ≈ '+nfmt(_shortExecsPdf)+' runs', 'Single flakes or one-fix-and-done — not a retry LOOP by definition. Run count is ESTIMATED at 1.5 per streak; every other run count in this table is exact.']);
      if(+_sbTot.dropped_unresolved_streaks) _recoRows.push(['Unresolved streaks (≥3 fails, no pass in window)', nfmt(+_sbTot.dropped_unresolved_streaks)+' branches = '+nfmt(_unresolvedExecsPdf)+' runs', 'Still stuck at end of scan or abandoned — no time-to-recovery to average']);
      if(_objectBranchPdf) _recoRows.push(['Object-branch DTO (uncomparable)', nfmt(_objectBranchPdf)+' runs', 'Harness returned branch as an object — fixed extractor in 6.3.21; should be 0 on modern deployments']);
      _recoRows.push(['STUCK LOOPS reported here', nfmt(_cohortsPdf)+' cohorts = '+nfmt(_reportedPdf)+' failed runs', _avgAttPdf ? (_avgAttPdf.toFixed(1)+' avg failed attempts per cohort') : 'attempts per cohort not available']);
      r.table(['BUCKET','COUNT','NOTES'], _recoRows, [110,80,220], {size:6.6, leading:8.6});
      r.note('Also excluded: Aborted (developer/system cancellation) and IgnoreFailed (owner explicitly excused) — not part of the retry-loop signal.',{after:6});
    }
  } catch(_recoPdfE) { /* fail-open */ }
  // v6.3.31: mirror the UI split — branch-backed cohorts are the headline exhibit; cohorts
  // stitched only by rerun ancestry get their own exhibit so a reader never sees "branch
  // unavailable" sitting in a BRANCH column next to real branch names.
  var _sbBranchList=[], _sbChainList=[];
  _sbList.forEach(function(sb){ if(sb.branch) _sbBranchList.push(sb); else _sbChainList.push(sb); });
  function _sbTraceCell(sb){
    var t=sb.trace;
    if(!t) return '\u2014';
    if(t.fully_traced) return 'full '+t.attempts_total+'/'+t.attempts_total;
    return String(t.attempts_linked||0)+'/'+String(t.attempts_total||0);
  }
  function _sbPeopleCell(sb){
    var pp=arr(sb.people).filter(function(x){return x&&x.name;});
    if(!pp.length) return '\u2014';
    var extra=(+sb.people_total||pp.length)-1;
    return clamp(txt(pp[0].name),24)+(extra>0?(' +'+extra):'');
  }
  function _sbRowOf(sb,_brText){
    return [
      clamp(txt(sb.pipeline_name||sb.pipeline_id||'(unnamed)'),42),
      clamp(_brText,34),
      _sbPeopleCell(sb),
      String(sb.rerun_pattern||'').replace(/_/g,' '),
      String(sb.unique_commit_count||0),
      _sbTraceCell(sb),
      nfmt(sb.attempts),
      _msFmt(sb.elapsed_ms),
      _msFmt(sb.avg_failed_run_ms||0),
      clamp(txt(sb.dominant_failure_reason||'(reason not captured)'),46),
      sb.is_cve?'Yes':'\u2014',
      sb.link||''
    ];
  }
  var _SB_COLS=[68,60,56,40,28,32,28,50,36,66,22,0], _SB_OPTS={size:6.6,leading:8.6,urlCol:0,urlTarget:11};
  // v6.3.31: state end-to-end auditability as a number, matching the UI.
  var _sbFullTraced=+(_sbTot.fully_traced_count||0);
  if(_sbFullTraced){
    var _sbTracePct=_sbList.length?Math.round(100*_sbFullTraced/_sbList.length):0;
    r.note('Traceability: '+nfmt(_sbFullTraced)+' of '+nfmt(_sbList.length)+' cohorts ('+_sbTracePct+'%) are FULLY TRACED — named branch, and every attempt including the passing run carries a Harness deep link and a commit SHA, so the loop can be replayed end-to-end. The TRACED column shows "full n/n" for those rows; partial rows show how many attempts are deep-linked. Nothing is rounded up to full.',{after:6});
  }
  if(_sbBranchList.length){
    r.exhibit('Top stuck-branch cohorts by elapsed recovery time');
    var _sbRows=_sbBranchList.slice(0,15).map(function(sb){
      return _sbRowOf(sb, String(sb.branch)+(sb.pr_number?(' (PR #'+sb.pr_number+')'):''));
    });
    r.table(['PIPELINE','BRANCH','TRIGGERED BY','PATTERN','COMMITS','TRACED','RERUNS','FIRST FAIL \u2192 PASS','AVG RUN','DOMINANT REASON','CVE?'],_sbRows,_SB_COLS,_SB_OPTS);
  }
  if(_sbChainList.length){
    r.exhibit('Retry loops without a branch name ('+nfmt(_sbChainList.length)+' cohorts)');
    r.note('Grouped by Harness rerun ancestry: each attempt records the execution it was retried from, so the loop is directly observed, not inferred. Only the git branch label is missing. Listed separately because that is weaker evidence for ATTRIBUTION (which team or feature owns the loop) — not weaker evidence that a loop occurred. Counts are already included in the reconciliation above.',{after:6});
    var _sbChainRows=_sbChainList.slice(0,15).map(function(sb){
      var _cid=String(sb.rerun_chain_id||'');
      return _sbRowOf(sb, _cid?('rerun chain '+_cid.substring(0,8)):'rerun chain');
    });
    r.table(['PIPELINE','GROUPED BY','TRIGGERED BY','PATTERN','COMMITS','TRACED','RERUNS','FIRST FAIL \u2192 PASS','AVG RUN','DOMINANT REASON','CVE?'],_sbChainRows,_SB_COLS,_SB_OPTS);
  }
  // Per-attempt forensics. Verdicts are derived by the analyzer and arrive on each cohort; a
  // snapshot from an older build carries none and this block is skipped rather than guessed.
  try {
    var _LV = {
      rerun:['Rerun, no change','Same commit as the previous attempt. Nothing was changed; the build was simply run again.'],
      retrigger_commit:['Retrigger commit','A new commit whose message reads like a nudge to rebuild (heuristic on the message), not a real change.'],
      same_failure:['Changed, same failure','New commit, but the build failed in the same place with the same error. The change did not address the failure.'],
      moved_failure:['Changed, new failure','New commit, and the build now fails somewhere else or with a different error. Either progress to the next problem or something newly broken.'],
      changed_unclear:['Changed, outcome unclear','New commit, but the failure text is too generic to say whether it is the same failure.'],
      fixed:['Fix that worked','New commit, and the build went green.'],
      passed_unchanged:['Passed, no change','Same commit as the last failure, and it passed. The failure was transient or flaky.'],
      unknown:['No commit data','A commit SHA is missing on one side, so what changed cannot be told.']
    };
    var _LV_ORDER=['rerun','retrigger_commit','same_failure','moved_failure','changed_unclear','fixed','passed_unchanged','unknown'];
    var _vmix={}, _vtot=0, _vloops=0;
    _sbList.forEach(function(sb){
      var m=sb&&sb.verdict_mix; if(!m) return;
      _vloops++;
      _LV_ORDER.forEach(function(k){ var n=+m[k]||0; if(n){ _vmix[k]=(_vmix[k]||0)+n; _vtot+=n; } });
    });
    if(_vtot>0&&r.edition!=='brief'){
      var _vrowsN=_LV_ORDER.filter(function(k){return _vmix[k];}).length;
      r.ensure(110+_vrowsN*32);
      r.exhibit('What each retry actually changed ('+nfmt(_vtot)+' retries across '+nfmt(_vloops)+' loops)');
      var _vrows=_LV_ORDER.filter(function(k){return _vmix[k];}).map(function(k){
        return [_LV[k][0], nfmt(_vmix[k]), Math.round(100*_vmix[k]/_vtot)+'%', _LV[k][1]];
      });
      r.table(['VERDICT','RETRIES','SHARE','WHAT IT MEANS'],_vrows,[100,46,40,298],{size:6.8,leading:8.8,keepTogether:true,boldFirst:true});
      var _vSplit=+_sbTot.dropped_reason_split||0, _vOld=_sbList.length-_vloops;
      r.note('A verdict is evidence, not proof. File diffs are not available, so "retrigger commit" is a guess from the commit message and "same failure" means the failing stage and error text did not change.'
        +(_vSplit?(' '+nfmt(_vSplit)+' longer streak'+(_vSplit===1?'':'s')+' ended because the failure text changed (progress or a new break) and '+(_vSplit===1?'is':'are')+' not counted as loops.'):'')
        +(_vOld>0?(' '+nfmt(_vOld)+' loop'+(_vOld===1?'':'s')+' came from a scan that did not record commit detail and carry'+(_vOld===1?'s':'')+' no verdict.'):''),{after:6});
      var _caseList=_sbList.filter(function(sb){return sb&&sb.verdict_mix&&arr(sb.attempts_detail).length;}).sort(function(a,b){return arr(b.attempts_detail).length-arr(a.attempts_detail).length;}).slice(0,5);
      if(_caseList.length){
        r.exhibit('Loop casebook: the '+_caseList.length+' longest loops, attempt by attempt');
        var _cbWho=function(t){
          var who=t.triggered_by||t.author||'';
          if(!who) return '-';
          var via=t.triggered_by&&t.trigger_type?(' ('+(t.trigger_type==='MANUAL'?'manual':String(t.trigger_type).toLowerCase().replace(/_/g,' '))+')'):(t.triggered_by?'':' (author)');
          return clamp(txt(who),22)+via;
        };
        _caseList.forEach(function(sb){
          var at=arr(sb.attempts_detail), pick=at, skipped=0;
          if(at.length>8){ skipped=at.length-7; pick=at.slice(0,2).concat([null]).concat(at.slice(at.length-5)); }
          var rows=pick.map(function(t){
            if(!t) return ['...','','','',nfmt(skipped)+' middle attempts not shown (full list in the app and the attempts CSV)','',''];
            var ok=String(t.status||'').toLowerCase()==='success';
            return [
              String(t.n||''),
              ok?'Passed':'Failed',
              _cbWho(t),
              t.verdict_label||'-',
              clamp(txt(t.change_summary||t.commit_short||''),120)||'-',
              t.gap_before_ms?_msFmt(t.gap_before_ms):'-',
              ok?'-':clamp(txt(t.reason||'(reason not captured)'),64)
            ];
          });
          var _cbWhere=sb.branch?String(sb.branch):('rerun chain '+String(sb.rerun_chain_id||'').substring(0,8));
          var _cbTitle=clamp(txt(sb.pipeline_name||sb.pipeline_id||'(unnamed)'),44)+'  |  '+clamp(_cbWhere,38)+(sb.pr_number?('  |  PR #'+sb.pr_number):'')+'  |  '+_msFmt(sb.elapsed_ms)+' first fail to pass';
          r.ensure(70+rows.length*34);
          r.para(_cbTitle,{size:8.4,style:'bold',color:r.t.ink,after:2,leading:11});
          if(sb.pr_title) r.note('PR: '+clamp(txt(sb.pr_title),130)+(sb.pr_state?(' ('+txt(sb.pr_state)+(sb.pr_target?(' to '+txt(sb.pr_target)):'')+')'):''));
          if(sb.loop_story) r.note(txt(sb.loop_story));
          var _cbPeople=arr(sb.people).slice(0,4).map(function(p){return clamp(txt(p.name),30)+' ('+({user:'user run',author:'author',trigger:'auto trigger'}[p.role]||p.role)+') x'+(+p.runs||0);}).join(', ');
          var _cbMore=(+sb.people_total||arr(sb.people).length)-4;
          if(_cbPeople||sb.pr_author) r.note((_cbPeople?('Triggered by: '+_cbPeople+(_cbMore>0?(' +'+_cbMore+' more'):'')):'')+(sb.pr_author?((_cbPeople?'  |  ':'')+'Author: '+clamp(txt(sb.pr_author),40)):''));
          r.table(['#','RESULT','TRIGGERED BY','VERDICT','WHAT CHANGED','GAP BEFORE','FAILURE'],rows,[16,36,62,66,126,38,140],{size:6.8,leading:8.8,keepTogether:true});
        });
        r.note('Commit text is shown as recorded on the build. TRIGGERED BY is the Harness user who ran the build (manual runs) or, for webhook and scheduled runs, the commit/PR author Harness recorded, otherwise the trigger name; per-commit author names and emails are never captured. Each attempt has a deep link in the attempts CSV.',{after:6});
      }
    }
  } catch(_vcE) { /* fail-open: the cohort exhibits above stand on their own */ }
  r.note('Full per-attempt SHA/branch/reason timeline and CSV exports (cohorts, attempts, replay JSON) are on the Reliability tab under "Stuck feature-branch retry loops" — the section is collapsed; expand to open.');
  if(_sbTot.cve_stuck_count>0){
    r.callout('CVE / security-scan blocked loops',
      _sbTot.cve_stuck_count+' of '+_sbTot.stuck_branch_count+' SHA-backed cohort(s) matched a CVE / SCA / STO reason. '+(_sbTot.cve_pure_rerun_count||0)+' were same-commit reruns; '+(_sbTot.cve_fix_iteration_count||0)+' were fix iterations.',
      'warning');
  }
}
// v6.3.36: account-wide build-failure idle. Kept as its own exhibit rather than folded into the
// retry-loop one above, because it reports a different population at a different confidence: that
// exhibit measures proven recovery loops, this one can only bound the whole failure population.
function buildFailureIdlePdfExhibit(r, m){
  var ei=(m.D&&m.D.execution_insights)||{};
  var _t=ei.build_failure_idle_totals||null;
  if(!ei.build_failure_idle_enabled && !_t) return;
  var _cov=ei.build_failure_idle_coverage||{};
  var _byPipe=arr(ei.build_failure_idle_by_pipeline);
  // v6.3.43: hours, and only hours. Everything in this exhibit is clock time between two recorded
  // timestamps; rolling it into days required deciding a day is 24h, and any headcount form on top
  // required deciding what a working week is. Neither decision is in the telemetry and neither is
  // needed to answer the question, so the unit stops at the hour.
  var _msFmt=function(x){
    x=+x||0;
    var hrs=x/3600000;
    if(x===0) return '0h';
    if(hrs<1) return Math.round(x/60000)+'m';
    if(hrs<10) return hrs.toFixed(1)+'h';
    return Math.round(hrs).toLocaleString()+'h';
  };
  var _brief=(r.edition==='brief');
  var _winD=(_cov && +_cov.window_days)||0;
  var _winTxt=_winD?('last '+_winD+' days'):'the selected scan window';
  r.subheading('Build failures \u2014 build time and idle time between builds ('+_winTxt+')',14,_brief?60:160);
  if(!_t){ return; }
  // Every hour figure below is a total across the window, so a reader who does not know whether
  // they are looking at 30 or 90 days cannot interpret any of them.
  r.note('ANALYSIS WINDOW: '+(_winD?('the last '+_winD+' days'):'the selected scan window')+'. Every hour figure in this section is a total across that window'
    +((_cov && _cov.sample_capped)?(', over the most recent '+nfmt(_cov.sample_run_count||0)+' runs because the scan hit its collection ceiling - the real totals are higher.'):'.')
    +' All times are plain clock hours between recorded timestamps. Nothing is converted into days, working days or headcount, because those conversions need assumptions the telemetry does not contain.');
  try { var _idleProvNote = pdfProvenanceNote(_cov && _cov.provenance); if(_idleProvNote) r.note(_idleProvNote); } catch(_ipe){}
  // v6.3.39: lead with the two costs and where they land, then justify them. The evidence ladder
  // is not dropped, it moves below the cost table under its own heading — a PDF cannot collapse a
  // section, so ordering is how the same "answer first, audit trail after" split is expressed.
  r.para(_brief
    ? 'Every failed build costs twice: the machine hours it ran for producing a red result, and the clock hours before the next attempt. TOTAL BUILD TIME ('+_msFmt(_t.build_time_ms)+') is known for every eligible failure, correlated or not. IDLE TIME BETWEEN BUILDS ('+_msFmt(_t.calendar_idle_ms)+') is plain clock hours, the same measurement the retry-loop exhibit reports, and counts nights and weekends in full, so it is a ceiling. Read it as a ceiling on human time, not as human time. Both are totals across the '+_winTxt+'.'
    : 'Every failed build costs twice over: the machine hours it ran for producing a red result, and the clock hours before somebody made the next attempt. TOTAL BUILD TIME ('+_msFmt(_t.build_time_ms)+') is measured wall clock on the failed runs themselves, and is known for every eligible failure whether or not anyone retried it. IDLE TIME BETWEEN BUILDS ('+_msFmt(_t.calendar_idle_ms)+') is the plain clock time from the failed run ending to the next run on the same branch starting, added up with nothing filtered out. It is the identical measurement the retry-loop exhibit reports, so the two exhibits are in the same unit, but it counts nights, weekends and abandoned work in full and is therefore a ceiling rather than a measure of effort. It is deliberately not adjusted for working hours: Harness records when a run ended and when the next one started, and nothing about what a person did in between, so any such adjustment would be a guess dressed as a measurement. Both figures are totals across the '+_winTxt+', summed across many pipelines and many people running at once, which is why either can exceed the window itself.',{after:6});
  // Where every failure lands and what each group cost. The retry-loop exhibit above reports one
  // deliberately narrow slice; this accounts for the remainder so the two visibly add up. Labels
  // are duplicated here rather than imported: this renderer must work standalone.
  var _segLabel={
    in_retry_loop:'Failed 3 or more times in a row, then passed',
    mainline:'Failed on a shared branch (main, develop, release)',
    branchless:'No branch recorded on the run',
    short_streak:'Failed once or twice',
    unresolved_loop:'Failed 3 or more times and never passed',
    unattributable:'Could not tell which run came next'
  };
  var _segWhy={
    in_retry_loop:'Branches that are not shared only - a shared branch that failed three or more times in a row and then passed is counted in the shared-branch row, not here. Otherwise a wider net than the retry-loop exhibit above, which additionally requires one unchanging root cause and a commit on every attempt. The bridge under this table narrows this group down to the one that exhibit reports.',
    mainline:'Counted here because the branch is shared, before streak length is considered - so a shared branch that failed three or more times in a row and then passed is in this row, not the first one. Shared branches are usually fixed by the next merge rather than by re-running the branch, which is why they are separated.',
    branchless:'The run carried no branch name, usually a manual or scheduled trigger, so it cannot be grouped with other runs on the same branch.',
    short_streak:'Too few failures in a row to count as a retry loop.',
    unresolved_loop:'Failed repeatedly but never went green inside this window, so there is no recovery to measure.',
    unattributable:'No branch, pull request, rerun link or commit on the run, so there is no reliable way to say which run was the retry. Build time is known; wait time cannot be measured at all.'
  };
  var _segOrder=['in_retry_loop','mainline','branchless','short_streak','unresolved_loop','unattributable'];
  // v6.3.41: bridge from the failed-run count on the module scoreboard to the population measured
  // here. Without it the two numbers sit in the same report contradicting each other.
  var _funnelEmit=function(){
    if(!(+_t.ci_runs_scanned)) return;
    var rows=[
      ['CI runs in this scan',nfmt(_t.ci_runs_scanned),'Every run of a build pipeline in the window.'],
      ['   Passed',nfmt(_t.succeeded_execs_total),'Nothing to measure.'],
      ['   Cancelled by someone',nfmt(_t.aborted_excluded),'A person stopped the run, or a deployment freeze did. That is a decision, not a build failure.']
    ];
    if(+_t.other_status_runs) rows.push(['   Still running, or another status',nfmt(_t.other_status_runs),'No final result inside the window.']);
    rows.push(['   Failed',nfmt(_t.failed_execs_total),'Every run that ended in a failure state.']);
    if(+_t.non_ci_excluded) rows.push(['      The build was not what failed',nfmt(_t.non_ci_excluded),'These failed in deployment, a security scan or infrastructure. Real failures, but nobody was waiting on a build to finish.']);
    if(+_t.ci_assumed_excluded) rows.push(['      Could not confirm what failed',nfmt(_t.ci_assumed_excluded),'Harness returned no stage breakdown for these runs, so we do not claim them either way rather than guess.']);
    if(+_t.excluded_ignore_failed) rows.push(['      Owner marked it as ignorable',nfmt(_t.excluded_ignore_failed),'The pipeline owner chose not to treat this as a failure.']);
    rows.push(['      BUILD FAILURES MEASURED BELOW',nfmt(_t.ci_proven_failures),'Everything after this point describes these runs, and only these.']);
    r.exhibit('How this connects to your build failure count');
    r.table(['STEP','RUNS','WHAT IT MEANS'],rows,[176,46,262],{size:7.0,leading:9.0});
    var _ok=((+_t.succeeded_execs_total||0)+(+_t.aborted_excluded||0)+(+_t.other_status_runs||0)+(+_t.failed_execs_total||0))===(+_t.ci_runs_scanned||0);
    r.note((_ok?'The rows beneath the run total add up to it exactly, so no run is hidden or double-counted.':'These rows do NOT add up to the run total - please report this.')
      +(_cov.sample_capped?(' This scan hit its collection ceiling, so it covers the most recent '+nfmt(_cov.sample_run_count)+' runs rather than every run in the window. Real totals are higher than shown.'):''));
    if(+_t.all_ci_build_ms){
      var _share=Math.round(((+_t.build_time_ms||0)/(+_t.all_ci_build_ms))*1000)/10;
      r.callout('Failed builds burned '+_msFmt(_t.build_time_ms)+' of '+_msFmt(_t.all_ci_build_ms)+' of CI compute - '+_share+'% of all build minutes in this scan',
        'Both figures are measured run durations added together. This share rests on no assumption and no chosen threshold, which makes it the most defensible figure in this exhibit.','info');
    }
  };
  // Mean failures per run-of-consecutive-failures. Shared by the summary table and the per-category
  // blocks so both print the same figure for the same category.
  var _att=function(f,b){ b=+b||0; return b ? (((+f||0)/b).toFixed(1)+'x') : '-'; };
  // v6.3.44: the two exhibits report different counts for what reads like the same population, and
  // nothing in the report connected them. Every block in the first row of the table above is tested
  // against the retry-loop exhibit's own rules and attributed to the first one that would reject it,
  // so these rows partition that row exactly and the difference becomes arithmetic.
  var _bridgeOrder=['non_build_failure','root_cause_change','pass_too_late','no_sha_to_classify','other_rule','reported'];
  var _bridgeLabel={
    non_build_failure:'Less: a non-build failure interrupted the run',
    root_cause_change:'Less: the failure reason changed part-way',
    pass_too_late:'Less: the pass arrived more than 30 days later',
    no_sha_to_classify:'Less: no commit on some attempts',
    other_rule:'Less: excluded for some other reason',
    reported:'REPORTED BY THE RETRY-LOOP EXHIBIT'
  };
  var _bridgeWhy={
    non_build_failure:'Terraform, deploy or a scanner gate. Not a build being retried, so that exhibit ends the run there. This one still counts the build failures either side, because somebody waited through those gaps regardless.',
    root_cause_change:'A different error part-way through is a different problem, so that exhibit counts two shorter runs. This one keeps them together: the wait is the same to the person sitting through it.',
    pass_too_late:'A green build a month later is not a recovery from this run of failures, so there is no time-to-recovery to report.',
    no_sha_to_classify:'Without a commit on every attempt that exhibit cannot say whether the same commit was re-run or a fix was pushed, which is the distinction it exists to draw. Measuring a gap needs no such classification.',
    other_rule:'That exhibit did not report these runs and none of the rules above accounts for them. Shown on their own rather than folded into a row they do not belong to, so this table still adds up.',
    reported:'Taken from that exhibit\u0027s own output rather than re-derived from its rules, so the two figures agree by construction.'
  };
  var _bridgeEmit=function(){
    try {
      var br=_t.bridge||{}, loop=(_t.segments||{}).in_retry_loop;
      var audit=_t.bridge_audit||{};
      if(!loop||!(+loop.failures)) return;
      var present=_bridgeOrder.filter(function(k){ return br[k] && +br[k].failures; });
      // v6.3.46: a single-row bridge still earns its place when the retry-loop analysis ran, because
      // the check underneath it is what reconciles the two exhibits. Suppressing it left the caption
      // above promising an explanation the reader could not find.
      if(present.length<2 && !audit.available) return;
      var rows=[],sf=0,sb=0,si=0;
      present.forEach(function(k){
        var b=br[k];
        sf+=+b.failures||0; sb+=+b.blocks||0; si+=+b.idle_ms||0;
        rows.push([_bridgeLabel[k]||k,nfmt(b.blocks),nfmt(b.failures),_msFmt(b.idle_ms),_bridgeWhy[k]||'']);
      });
      r.exhibit('Why that first row is bigger than the retry-loop exhibit');
      r.table(['NARROWING DOWN','STREAKS','FAILURES','IDLE TIME','WHY THAT EXHIBIT EXCLUDES IT'],rows,[104,34,38,44,264],{size:6.6,leading:8.4});
      r.note('Downwards: these rows total '+nfmt(sf)+' failure(s) against the '+nfmt(loop.failures)+' in the first row of the table above - '
        +(sf===(+loop.failures||0)?'they add up exactly':'THEY DO NOT ADD UP, please report this')
        +'. Neither exhibit is wrong: the rows above the last one are the price of the extra rules the retry-loop exhibit applies because it answers a narrower question. They are shown so the difference between the two figures is arithmetic rather than a matter of trust.');
      // Footing downwards proves only that this exhibit is self-consistent. Whether the OTHER
      // exhibit's population is accounted for here has to be checked from its total inwards.
      if(audit.available){
        var lrT=+audit.loop_reported_total||0;
        var lrIn=+audit.matched_in_row||0;
        var lrOther=+audit.matched_other_segment||0;
        var lrNone=Math.max(0,lrT-lrIn-lrOther);
        var kept=br.reported||{};
        var upOk=(lrIn===(+kept.failures||0));
        r.note('Upwards: the retry-loop exhibit reports '+nfmt(lrT)+' failed run(s) in total. '+nfmt(lrIn)+' of them are the last row above'
          +(upOk?'':' (which disagrees with that row - please report this)')+'; '
          +(lrOther?(nfmt(lrOther)+' are counted in other rows of the table above, because this exhibit groups by branch where that one can also group by Harness rerun ancestry; '):'')
          +(lrNone?(nfmt(lrNone)+' are not in this exhibit\u0027s population at all; '):'')
          +'the three account for every one of them. That last row is taken from the retry-loop exhibit\u0027s own output rather than re-derived from its rules, so the two cannot drift apart.');
      }
    } catch(e){ /* fail-open: never lose the exhibit over the bridge beneath it */ }
  };
  var _segEmit=function(){
    var segs=_t.segments||{};
    var rows=[],tf=0,tb=0,tm=0,tn=0,tu=0,tc=0,tbk=0;
    _segOrder.forEach(function(k){
      var s=segs[k]; if(!s||!(+s.failures)) return;
      tf+=+s.failures||0; tb+=+s.build_ms||0; tc+=+s.calendar_ms||0;
      tm+=+s.measured||0; tn+=+s.no_retry||0; tu+=+s.unmeasurable||0;
      tbk+=+s.blocks||0;
      rows.push([_segLabel[k]||k,nfmt(s.failures),_att(s.failures,s.blocks),_msFmt(s.build_ms),_msFmt(s.calendar_ms),nfmt(s.measured)+' of '+nfmt(s.failures)]);
    });
    if(!rows.length) return;
    rows.push(['ALL ELIGIBLE CI FAILURES',nfmt(tf),_att(tf,tbk),_msFmt(tb),_msFmt(tc),nfmt(tm)+' of '+nfmt(tf)]);
    r.exhibit('Where every build failure is accounted for');
    r.table(['WHERE IT IS COUNTED','FAILURES','AVG ATTEMPTS IN A ROW','TOTAL BUILD TIME','IDLE TIME BETWEEN BUILDS','CORRELATED BUILDS'],rows,[142,42,54,58,62,126],{size:7.0,leading:9.0});
    // The table must be checkable against the tiles without the reader doing arithmetic, and it
    // must say so out loud when it does not reconcile.
    r.note('Check against the figures above: failures total '+nfmt(tf)+' against '+nfmt(_t.ci_proven_failures)+' eligible - '+(tf===(+_t.ci_proven_failures||0)?'matches':'DOES NOT MATCH, please report this')
      +'; gap between builds totals '+_msFmt(tc)+' against '+_msFmt(_t.calendar_idle_ms)+' - '+(tc===(+_t.calendar_idle_ms||0)?'matches':'DOES NOT MATCH, please report this')
      // tn sums no_retry across every row, which includes the unattributable row - those runs did
      // not have "no later run", we could not tell which run came next. Describing both with the
      // same phrase put 6,494 in this note against 5,440 in the Open failures tile on the same
      // spread, with nothing to explain the difference.
      +'. A gap could be measured on '+nfmt(tm)+' of '+nfmt(tf)+' failure(s); '+nfmt(_t.unpaired_no_next_run)+' had no later run in the window, '+nfmt(_t.unpaired_no_identity)+' could not be matched to a next run at all, and '+nfmt(tu)+' had a next run that started before this one finished. All three contribute build time but no gap.');
    r.note('IDLE TIME BETWEEN BUILDS IS RAW ELAPSED CLOCK - end of the failed run to start of the next one on the same branch, added up, with nothing filtered out. It carries no assumption and no threshold, which is why it is the figure quoted here. It does count nights, weekends and abandoned work as though somebody were sat waiting, so read it as a CEILING on human time rather than as human time. Harness records when a run ended and when the next one started; it records nothing about what anybody did in between, and this exhibit does not guess.');
    r.note('THIS IS THE SAME MEASUREMENT THE RETRY-LOOP EXHIBIT REPORTS. That exhibit sums the gaps between attempts inside a recovered streak using exactly this arithmetic, so its figure and the IDLE TIME column here are in the same unit and can be added together. The first row above overlaps that exhibit - count it once, not twice - but it is a WIDER population, and the bridge below says by exactly how much.');
    _bridgeEmit();
    r.note('ONLY CORRELATED BUILDS CARRY IDLE TIME. A failure contributes time only where the next run on its branch could be identified and the two timestamps run in sequence. Where that was not possible the failure still appears in the failure count and still carries its build time, but contributes no idle time and is named in the last column rather than estimated. AVG ATTEMPTS IN A ROW is how many times a build went red consecutively before anything else happened on that branch - the same question the retry-loop exhibit answers with attempts per cohort.');
    r.note('The retry-loop exhibit only reports feature-branch streaks of three or more failures that later passed. Every other row above still burned build minutes and still had somebody waiting on it. '
      +_segOrder.filter(function(k){var s=segs[k];return s&&+s.failures&&k!=='in_retry_loop';}).map(function(k){return _segLabel[k]+': '+_segWhy[k];}).join(' '));
    r.note('BUILD TIME IS NOT ADDABLE TO EITHER GAP COLUMN. It is machine wall clock summed across runs that frequently execute in parallel, so it is compute spend, not person time. Idle time is elapsed clock between runs summed across branches, which is why it can exceed the length of the window itself - and why it is a ceiling on human time rather than a measure of it.');
  };
  // Per-category cohorts, mirroring the UI drill-down. One compact table per category listing the
  // pipeline+branch cohorts that produced it, so the PDF reader can act on the same rows.
  var _cohEmit=function(){
    var coh=ei.build_failure_idle_cohorts||{};
    var any=_segOrder.filter(function(k){ return coh[k] && +coh[k].failures; });
    if(!any.length) return;
    r.exhibit('Inside each category - the pipelines and branches that produced it');
    r.para('A category total is not actionable; a pipeline and a branch are. Each block below lists the costliest cohorts inside one category, ranked by idle time. A cohort here is one pipeline on one branch, however many separate runs of failures it contains. The retry-loop exhibit counts differently - there, one cohort is one streak of three or more failures ending in a pass, so a branch that got stuck twice is two cohorts there and one here. The two cohort counts are different units and will not match.',{after:4});
    any.forEach(function(k){
      var b=coh[k], s=(_t.segments||{})[k]||{};
      r.subheading(_segLabel[k]||k,10,120);
      r.note(nfmt(b.failures)+' failure(s) across '+nfmt(b.cohort_count)+' cohort(s) - '
        +_att(s.failures,s.blocks)+' avg attempts in a row - '+_msFmt(b.build_ms)+' build time - '
        +_msFmt(b.idle_ms)+' idle time on '+nfmt(b.correlated)+' correlated build(s)'
        +(b.censored?(' - '+nfmt(b.censored)+' could not be correlated and carry none'):''));
      if(!b.cohorts.length){ r.note('No cohort could be formed for this category, so there is nothing to drill into.'); return; }
      // Six per category keeps the whole drill-down inside the report's page contract; the UI and
      // the CSV carry the long tail.
      var crows=b.cohorts.slice(0,6).map(function(c){
        return [String(c.pipeline_name||c.pipeline_identifier||'(unnamed)').substring(0,40),
          String(c.branch||(c.pr_number?('PR #'+c.pr_number):'no branch')).substring(0,28),
          nfmt(c.attempts), _msFmt(c.build_ms), _msFmt(c.idle_ms),
          nfmt(c.correlated)+' of '+nfmt(c.attempts)];
      });
      r.table(['PIPELINE','BRANCH','ATTEMPTS','BUILD TIME','IDLE TIME','CORRELATED'],crows,[128,96,44,58,58,100],{size:6.8,leading:8.6});
      if(b.cohort_count>crows.length){
        r.note('Showing the '+nfmt(crows.length)+' costliest of '+nfmt(b.cohort_count)+' cohort(s); the figures above the table cover all of them.');
      }
    });
  };
  if(!(+_t.paired_failures)){
    var _why;
    if(!(+_t.failed_execs_total)){
      _why='No failed CI run appeared in the execution sample for this window, so there was nothing to pair. That is a statement about the sample, not proof the account had no build failures.';
    } else if(!(+_t.ci_proven_failures)){
      _why='There were '+nfmt(_t.failed_execs_total)+' failed run(s), but none had a causal stage attributable to CI ('+nfmt(_t.ci_assumed_excluded)+' unproven, '+nfmt(_t.non_ci_excluded)+' provably non-CI, '+nfmt(_t.excluded_ignore_failed)+' owner-excused). Attributing idle to them would be a guess, so this exhibit stays empty rather than inventing a figure.';
    } else {
      _why='Of '+nfmt(_t.ci_proven_failures)+' eligible CI failure(s), none could be paired to a next attempt: '+nfmt(_t.unpaired_no_next_run)+' had no later run in the window, '+nfmt(_t.unpaired_no_identity)+' had no recoverable session identity, '+nfmt(_t.invalid_gap)+' had unusable timestamps. This is NOT evidence that no time was lost — it means the telemetry cannot attribute it.';
    }
    r.para(_why,{after:6});
    return;
  }
  // The brief edition stops after the framing and the headline figure. The reconciliation table and
  // per-pipeline ranking are audit material and belong in the longer editions, not in a summary.
  if(_brief){
    r.metrics([
      {value:nfmt(_t.ci_proven_failures),label:'Eligible CI failures',note:nfmt(_t.pipelines_affected)+' pipeline(s)'},
      {value:_msFmt(_t.build_time_ms),label:'Total build time',note:'machine time, not person time - cannot be added to idle time'},
      {value:_msFmt(_t.calendar_idle_ms),label:'Idle time between builds',note:'raw clock on '+nfmt(_t.paired_failures)+' correlated build(s) - a ceiling'}
    ]);
    _segEmit();
    r.note('This figure is a floor on the account: '+nfmt(_t.unpaired_no_next_run)+' eligible failure(s) had no later run and '+nfmt(_t.unpaired_no_identity)+' could not be attributed to a branch, so neither contributes any idle at all. It is also elapsed clock time rather than human time, so read it as a ceiling on what anyone actually waited. Data-sufficiency checks, reconciliation, per-pipeline ranking and the per-failure CSV are in the detailed report and on the Reliability tab.');
    return;
  }
  r.metrics([
    {value:nfmt(_t.ci_proven_failures),label:'Eligible CI failures',note:nfmt(_t.pipelines_affected)+' pipeline(s), median gap '+_msFmt(_t.p50_gap_ms)},
    {value:_msFmt(_t.build_time_ms),label:'Total build time',note:'machine time, not person time - cannot be added to idle time'},
    {value:_msFmt(_t.calendar_idle_ms),label:'Idle time between builds',note:'raw clock on '+nfmt(_t.paired_failures)+' correlated build(s) - a ceiling'},
    {value:nfmt(_t.unpaired_no_next_run),label:'Open failures',note:'no later run — no wait time assigned'}
  ]);
  _funnelEmit();
  _segEmit();
  _cohEmit();
  // Everything below is the audit trail for the two figures above.
  r.subheading('How this was measured',14,150);
  // v6.3.47: this used to publish the figure at four confidence levels, three of which estimated
  // how much of each gap a developer was present for. That model is gone — see the analyzer note in
  // advisor.js. One clock reading, stated as a ceiling, with no threshold to defend.
  r.para('IDLE TIME BETWEEN BUILDS ('+_msFmt(_t.calendar_idle_ms)+') is elapsed clock time: the end of a failed run to the start of the next run on the same branch, added up across '+nfmt(_t.paired_failures)+' correlated build(s), with nothing filtered out. It carries no threshold and no assumption, which is the whole reason it is the figure quoted. It also counts nights, weekends, holidays and abandoned branches at full value, so it is a CEILING on the human time these failures cost rather than a measurement of it. Harness records when a run ended and when the next one started; it records nothing about what any person did in between, and this exhibit does not guess. Earlier versions did guess, publishing three further figures that intersected each gap with activity sessions inferred from the developer’s own trigger timestamps; each needed a threshold that could not be verified and none of them measured anything Harness had recorded, so they have been removed. Median gap '+_msFmt(_t.p50_gap_ms)+', 95th percentile '+_msFmt(_t.p95_gap_ms)+', longest '+_msFmt(_t.max_gap_ms)+'.',{after:6});
  // ---- Can this number be trusted? Every threshold printed alongside its measured value.
  var _cred=ei.build_failure_idle_credibility||null;
  if(_cred&&_cred.checks&&_cred.checks.length){
    r.exhibit('Can this number be trusted? '+String(_cred.verdict).toUpperCase()+' - '+nfmt(_cred.passed)+' of '+nfmt(_cred.total)+' data-sufficiency checks passed');
    r.para('Each row prints the measured value against the threshold it was judged on, so a reader who disagrees with a threshold can see exactly what it changed. Nothing below is asserted: every value is computed from this scan.',{after:4});
    r.table(['','CHECK','MEASURED','THRESHOLD'],_cred.checks.map(function(c){
      return [c.pass?'PASS':'FAIL', String(c.label||''), String(c.value||''), String(c.threshold||'')];
    }),[34,236,124,90],{size:7.0,leading:9.0});
    var _failed=_cred.checks.filter(function(c){return !c.pass;});
    if(_failed.length){
      r.note('Failed checks and what they mean: '+_failed.map(function(c){return c.label+' - '+c.why;}).join(' ')); 
    }
  }
  if(_cred&&_cred.caveats&&_cred.caveats.length){
    r.para('Known reasons this figure is wrong, largest first. '+_cred.caveats.join(' '),{after:4});
  }
  r.exhibit('Evidence behind each paired gap');
  r.table(['WHAT CLOSED THE GAP','GAPS','IDLE TIME','WHAT IT TELLS YOU'],[
    ['New commit appeared',nfmt(_t.authored_gap_count),_msFmt(_t.authored_idle_ms),'A different commit SHA on the next attempt cannot happen without someone writing and pushing code, so a fix was authored during this gap.'],
    ['A person re-ran it',nfmt(_t.manual_gap_count),_msFmt(_t.manual_idle_ms),'Same commit, but a manual run or explicit rerun. Somebody looked at the failure and decided to try again without changing anything.'],
    ['Automation retried it',nfmt(_t.automated_gap_count),_msFmt(_t.automated_idle_ms),'Same commit, trigger-driven. Possibly nobody was involved at all.']
  ],[132,40,72,240],{size:7.0,leading:9.0});
  r.note('This table characterises the gaps; it does not weight them. Every paired gap contributes its full clock time to the total above regardless of which row it falls in, because the clock ran either way.');
  r.para('Each failure is paired with the chronologically next run in the same session, where a session is the same org / project / pipeline plus the strongest identity available: normalized branch, then PR number, then Harness rerun chain, then commit SHA. Pipeline alone is never used, because that would stitch different developers\u2019 runs into a single gap. Idle is next.startTs minus failure.endTs, so consecutive failures produce non-overlapping intervals and no second of wall clock is counted twice. Only failures whose causal stage is '+(_cov.allow_assumed_ci?'ASSUMED CI (no stage graph was returned on this account, so proof was unavailable)':'proven CI')+' are eligible.',{after:6});
  var _is=_t.identity_sources||{};
  r.note('Paired by: '+nfmt(_is.branch)+' branch / '+nfmt(_is.pr)+' PR / '+nfmt(_is.rerun_root)+' rerun chain / '+nfmt(_is.commit_sha)+' commit SHA. Branch is the strongest signal; the rest are fallbacks used only when stronger ones are absent.');
  // Reconciliation, mirroring the UI so a PDF-only reviewer can audit the same two identities.
  try {
    var _popSum=(+_t.ci_proven_failures||0)+(+_t.ci_assumed_excluded||0)+(+_t.non_ci_excluded||0)+(+_t.excluded_ignore_failed||0);
    var _pairSum=(+_t.paired_failures||0)+(+_t.unpaired_no_identity||0)+(+_t.unpaired_no_next_run||0)+(+_t.invalid_gap||0);
    var _ex=_t.excluded_by_module||{};
    var _rows=[
      ['Failed runs in sample',nfmt(_t.failed_execs_total),'Failed, Errored, Expired, ExpiredFailed, ApprovalRejected. Aborted runs are cancellations, not failures.'],
      ['Eligible (causal stage is CI)',nfmt(_t.ci_proven_failures),'The population measured here.'],
      ['Excluded: CI unproven',nfmt(_t.ci_assumed_excluded),'No stage graph, so the causal failure cannot be proven a build stage. Counted, never assumed.'],
      ['Excluded: provably not CI',nfmt(_t.non_ci_excluded),'IaCM '+nfmt(_ex.IACM)+' / CD '+nfmt(_ex.CD)+' / STO '+nfmt(_ex.STO)+' / other '+nfmt(_ex.OTHER)+'. IaCM runs on CI infrastructure and reports module: ci, so it must be excluded explicitly.'],
      ['Excluded: owner excused',nfmt(_t.excluded_ignore_failed),'IgnoreFailed — the owner chose not to treat it as a failure.'],
      ['Paired with a next attempt',nfmt(_t.paired_failures),'Contributes one non-overlapping gap to both bounds.'],
      ['Open: no later run',nfmt(_t.unpaired_no_next_run),'Still under investigation, or recovery fell outside the scan horizon. Right-censored: no idle value assigned.'],
      ['Unattributable: no identity',nfmt(_t.unpaired_no_identity),'No branch, PR, rerun chain or SHA survived recovery, so there is no defensible next run.'],
      ['Unusable timestamps',nfmt(_t.invalid_gap),'Next run started before this one ended, or a timestamp was missing. Excluded rather than clamped to zero.']
    ];
    r.exhibit('Reconciliation — every failure in the window accounted for');
    r.table(['BUCKET','RUNS','WHY'],_rows,[150,50,284],{size:7.0,leading:9.0});
    r.note('Population check: '+nfmt(_popSum)+' vs '+nfmt(_t.failed_execs_total)+' failed runs — '+(_popSum===(+_t.failed_execs_total||0)?'matches':'DOES NOT MATCH, please report')
      +'. Pairing check: '+nfmt(_pairSum)+' vs '+nfmt(_t.ci_proven_failures)+' eligible — '+(_pairSum===(+_t.ci_proven_failures||0)?'matches':'DOES NOT MATCH, please report')+'.');
    var _en=_cov.enrichment||{};
    r.note('Sample: '+nfmt(_cov.sample_run_count)+' runs over '+nfmt(_cov.window_days)+' days'+(_cov.sample_capped?', CAPPED (newest-first subset of the window, not the whole window)':', not capped')
      +'. Identity on CI runs: '+nfmt(_cov.with_branch)+' branch / '+nfmt(_cov.with_pr)+' PR / '+nfmt(_cov.with_rerun_root)+' rerun chain / '+nfmt(_cov.with_commit_sha)+' SHA / '+nfmt(_cov.with_no_identity)+' none.'
      +(_en.capped?(' Identity recovery was CAPPED at '+nfmt(_en.graph_cap)+' graph fetches with '+nfmt(_en.remaining)+' run(s) unattempted, so the unattributable bucket is partly a budget limit rather than missing evidence.'):''));
  } catch(_e){ /* fail-open: never lose the exhibit over the reconciliation table */ }
  if(_byPipe.length){
    r.exhibit('Pipelines ranked by idle time between builds');
    var _rows2=_byPipe.slice(0,15).map(function(p){
      return [String(p.pipeline_name||p.pipeline_identifier||''), String(p.org||'')+'/'+String(p.project||''),
        nfmt(p.paired_failures), nfmt(p.authored_gap_count), _msFmt(p.calendar_idle_ms), nfmt(p.open_failures)];
    });
    r.table(['PIPELINE','PROJECT','PAIRED','AUTHORED','IDLE BETWEEN BUILDS','OPEN'],_rows2,[124,96,44,54,110,56],{size:7.0,leading:9.0});
  }
  r.note('Per-failure detail — what closed each gap, the measured idle, and the censoring reason where a gap could not be measured — plus CSV exports (by pipeline, every failure) are on the Reliability tab under "Build failures — build time and idle time between builds"; the section is collapsed, so expand to open. Every figure in this exhibit can be recomputed from the per-failure CSV.');
}
function section4(r){
  var m=r.m,S=m.S,done=num(S.completed,num(S.success)+num(S.ignoreFailed)+num(S.failed)+num(S.aborted));
  var _succCombined=num(S.success)+num(S.ignoreFailed);
  var _literalPct=pct(num(S.success),done);
  var _combinedPct=pct(_succCombined,done);
  r.section('4','Execution outcomes, causes and ownership. Platform faults, policy verdicts and unclassified failures are distinguished rather than blended.');
  r.exhibit('Execution profile');
  r.metrics([
    {value:nfmt(m.totalRuns),label:'Executions analysed',note:nfmt(S.activePipelines||m.E.activePipelines)+' active pipelines'},
    {value:_combinedPct+'%',label:'Success of completed',
     note:nfmt(_succCombined)+' successful (incl. IgnoreFailed)'+(num(S.ignoreFailed)>0?(' \u00b7 '+_literalPct+'% success rate excluding ignore failures'):''),
     color:_combinedPct<60?r.t.critical:r.t.primary},
    {value:ms(S.p50Ms)+' / '+ms(S.p95Ms),label:'Duration p50 / p95',note:'execution view'},
    {value:nfmt(m.clusters.length),label:'Failure clusters',note:nfmt(sum(m.clusters,function(c){return c.count||c.occurrences;}))+' occurrences'}
  ]);
  r.exhibit('Execution outcomes');r.stacked([
    {label:'Succeeded',value:num(S.success),color:r.t.good},
    {label:'Failure ignored',value:num(S.ignoreFailed),color:r.t.secondary},
    {label:'Failed',value:num(S.failed),color:r.t.critical},
    {label:'Aborted',value:num(S.aborted),color:r.t.warning},
    {label:'In-flight / other',value:num(S.inflight)+num(S.other),color:r.t.stone}
  ]);
  var _ul=obj(m.D.usage_lens),_ulStatus=arr(obj(_ul.platform).byStatus);
  if(_ulStatus.length){
    r.exhibit('Executions by native status');
    r.table(['STATUS AS RETURNED BY HARNESS','EXECUTIONS','SHARE'],_ulStatus.map(function(x){return [clamp(x.name,50),nfmt(x.count),x.pct+'%'];}),[280,110,94],{size:7});
    r.note(usageBasisText(_ul));
  }
  // Delivery metrics (trusted-only): CD tagged or stage-timed runs — no MTTR / name-inferred prod.
  (function(){
    var _cd=obj(m.D.conversion_dora),_pd=obj(_cd.pipelineDora),_acc=obj(_pd.account),_pipes=arr(_pd.pipelines);
    var _pop=obj(_cd.cdPopulation||m.D.cd_population);
    if(!_pipes.length&&!num(_acc.cdRuns)&&!num(_pop.stageOnly)) return;
    r.exhibit('Delivery metrics (CD stage evidence)');
    r.metrics([
      {value:nfmt(_acc.cdRuns),label:'CD runs',note:(_acc.runsPerDay||0)+'/day · tagged '+nfmt(_acc.cdViaPrimaryTag)+' · stage '+nfmt(_acc.cdViaStageEvidence)},
      {value:_acc.outcomeRate==null?'—':_acc.outcomeRate+'%',label:'CD pipeline outcome rate',note:nfmt(num(_acc.success)+num(_acc.failed))+' completed · not change-failure'},
      {value:usageDur(_acc.p50CycleMs),label:'Pipeline duration p50',note:_acc.p95CycleMs!=null?('p95 '+usageDur(_acc.p95CycleMs)+' · not lead time'):'queued→completed (not lead time)'},
      {value:_acc.envCoverageOk?(_acc.changeFailureRate==null?'—':_acc.changeFailureRate+'%'):'Env n/a',label:_acc.envCoverageOk?'Change failure (prod)':'Env coverage',note:_acc.envCoverageOk?(nfmt(_acc.prodFailed)+' of '+nfmt(num(_acc.prodSuccess)+num(_acc.prodFailed))+' prod'):(nfmt(_acc.envReported)+' of '+nfmt(_acc.cdRuns)+' CD runs report env')}
    ]);
    if(_pipes.length){
      r.table(['PIPELINE','PROJECT','CD RUNS','OUTCOME','DURATION P50'],_pipes.slice(0,15).map(function(p){
        return [
          clamp(p.name,36),
          clamp((p.org?p.org+' / ':'')+p.project,26),
          nfmt(p.cdRuns),
          p.outcomeRate==null?'—':p.outcomeRate+'%',
          usageDur(p.p50CycleMs)
        ];
      }),[130,110,48,52,70],{size:6.5});
    }
    r.note(conversionDoraBasisText(_cd)+
      ' CD population includes moduleInfo CD tags and Deployment/CD stage timing (same evidence family as section 5 Slow CD); the Reliability scoreboard still assigns each run once by primary module.'+
      (num(_acc.cdViaStageEvidence)>0
        ?(' Stage-inferred CD runs in this sample: '+nfmt(_acc.cdViaStageEvidence)+' (primary-tagged '+nfmt(_acc.cdViaPrimaryTag)+').')
        :'')+
      ' Not measured: lead time (needs SEI), MTTR, account-wide frequency (see Overview Deployments).'+
      ' Trust as pipeline deploy reliability on this scan sample — not account-wide DORA or commit-to-prod lead time.');
  })();
  // v6.1.0: clustered-population honesty check
  // v6.1.0: clustered-population honesty check, kept in the section that owns the cluster
  // table so a reader who sees the cluster totals also sees the cap. `Math.max(0,failed-
  // clustered)` alone silently clamped to zero whenever cluster occurrences exceeded the
  // failed-run count, which reads as "100% attributed" and hides the over-count.
  var _clustered=sum(m.clusters,function(c){return c.count||c.occurrences;});
  if(_clustered){
    r.exhibit('Clustered failure population');
    // v6.3.58: m.clusters is the top-10 display slice. Subtracting it from the failed-run count
    // labelled everything below the display cut as "Not attributed", which said half the account's
    // failures matched no pattern. They matched patterns that simply did not rank. Split three ways
    // when the population totals are available, so the shown/ranked/unclustered distinction is real.
    var _tot=obj(m.E.failure_cluster_totals);
    var _allOcc=num(_tot.occurrences);
    var _failed=num(S.failed);
    var _shownAttr=Math.min(_clustered,_failed);
    if(_allOcc>_clustered){
      var _ranked=Math.max(0,Math.min(_allOcc,_failed)-_shownAttr);
      r.stacked([
        {label:'In the '+nfmt(num(_tot.shown)||m.clusters.length)+' clusters shown',value:_shownAttr,color:r.t.primary},
        {label:'In a lower-ranked cluster',value:_ranked,color:r.t.stone},
        {label:'No cluster matched',value:Math.max(0,_failed-Math.min(_allOcc,_failed)),color:r.t.muted}
      ]);
      r.note('The table above shows the '+nfmt(num(_tot.shown)||m.clusters.length)+' largest of '+nfmt(num(_tot.clusters))+' cluster(s) covering '+nfmt(Math.min(_allOcc,_failed))+' of '+nfmt(_failed)+' failed run(s) ('+pct(Math.min(_allOcc,_failed),_failed)+'%). Runs in the middle band are clustered but fall below the display cut \u2014 they are not unattributed. Cluster ownership is a derived aggregation of source cluster cards, not a source KPI.');
    } else {
      r.stacked([{label:'Attributed to a cluster',value:_shownAttr,color:r.t.primary},{label:'Not attributed',value:Math.max(0,_failed-_clustered),color:r.t.stone}]);
      var _covNote='Clusters account for '+nfmt(_shownAttr)+' of '+nfmt(_failed)+' failed run(s) ('+pct(_shownAttr,_failed)+'%). Cluster ownership is a derived aggregation of source cluster cards, not a source KPI.';
      if(_clustered>_failed) _covNote+=' Cluster occurrences total '+nfmt(_clustered)+', above the failed-run count: a run matching more than one pattern is counted under each pattern, so the attributed bar is capped at the run population rather than overstating coverage.';
      r.note(_covNote);
    }
  }
  var daily=arr(m.E.daily_volume),dailyCov=obj(m.E.daily_volume_coverage);
  if(daily.length>=2&&dailyCov.complete!==false){
    r.exhibit('Daily failed and aborted execution volume');
    r.lineChart(daily.map(function(d){return {label:d.label||isoDate(d.ts),value:num(d.failed)+num(d.aborted)};}),{color:r.t.critical,height:82});
    r.note('The line is plotted only when the complete daily window is available. Each point is Failed + Aborted for the recorded day.');
  }
  r.subheading('Module reliability',18,150);r.para('The classified scoreboard assigns each execution to one primary module so that every row and the account total reconcile. Rows rank by observed failed plus aborted runs; overlapping module-membership KPIs remain separate in section 10.');
  if(m.moduleRows.length){
    var rankedModules=m.moduleRows.slice().sort(function(a,b){return (num(b.failed)+num(b.aborted))-(num(a.failed)+num(a.aborted));});
    var _ovSb=readPdfOverviewCompanions(m);
    var _hasOverview=!!(_ovSb.stage||_ovSb.builds);
    r.exhibit('Classified execution scoreboard ranked by issue volume');
    if(_hasOverview){
      r.table(['MODULE','RUNS','PIPELINE SUCCESS','OVERVIEW VOLUME','OVERVIEW SUCCESS','FAILURE IGNORED','FAILED','ABORTED','IN-FLIGHT / OTHER'],rankedModules.map(function(x){
        var ig=num(x.ignoreFailed),suc=num(x.success),completed=num(x.completed,suc+ig+num(x.failed)+num(x.aborted)),excluded=num(x.inflight)+num(x.other,Math.max(0,num(x.total)-suc-ig-num(x.failed)-num(x.aborted)-num(x.inflight))),combined=completed?Math.round(100*(suc+ig)/completed):0,literal=completed?Math.round(100*suc/completed):0;
        var ov=overviewCompanionCells(x.module,_ovSb.stage,_ovSb.builds);
        return [x.module,nfmt(x.total),dualRateLabel(combined,literal,ig),ov.volume,ov.success,nfmt(ig),nfmt(x.failed),nfmt(x.aborted),nfmt(excluded)];
      }),[38,34,78,70,70,48,36,36,52],{size:5.8});
      r.note('Runs = Success + Failure ignored + Failed + Aborted + In-flight / Other. Pipeline success = Advisor sample (IgnoreFailed as success; parenthetical is success rate excluding ignore failures when Failure ignored > 0). Overview volume / Overview success = Account Overview Deployments (CD stage deploys) or Builds (CI) when scanned — different units. Other modules show — for Overview. Ranking uses Failed + Aborted.'+pdfCdStageCompanionNote(m));
    } else {
      r.table(['MODULE','RUNS','SUCCESS','FAILURE IGNORED','FAILED','ABORTED','IN-FLIGHT / OTHER','SUCCESS %'],rankedModules.map(function(x){var ig=num(x.ignoreFailed),suc=num(x.success),completed=num(x.completed,suc+ig+num(x.failed)+num(x.aborted)),excluded=num(x.inflight)+num(x.other,Math.max(0,num(x.total)-suc-ig-num(x.failed)-num(x.aborted)-num(x.inflight))),combined=completed?Math.round(100*(suc+ig)/completed):0,literal=completed?Math.round(100*suc/completed):0;return [x.module,nfmt(x.total),nfmt(suc),nfmt(ig),nfmt(x.failed),nfmt(x.aborted),nfmt(excluded),dualRateLabel(combined,literal,ig)];}),[42,40,48,58,42,42,70,100],{size:6.2});
      r.note('Runs = Success + Failure ignored + Failed + Aborted + In-flight / Other. Failure ignored = Harness IgnoreFailed (UI: SUCCESS (FAILURE IGNORED)); Success % = (Success + Failure ignored) ÷ completed, with (N% success rate excluding ignore failures) when Failure ignored > 0. Failed is hard failures only. End-to-end pipeline outcomes, not Deployments stage counts. Ranking uses Failed + Aborted.'+pdfCdStageCompanionNote(m));
    }
    // Cascade reconciliation when CD pipeline success is near zero (no separate dual exhibits).
    (function(){
      var _licMap=obj(m.D.licensed_modules);
      var _licGate=!!(m.D.license_gate_active&&m.D.licensed_modules);
      function _modLicensed(lab){
        var key=String(lab||'').toUpperCase().replace(/[^A-Z]/g,'');
        if(key==='IA'||key==='IAC') key='IACM';
        var dashKey=key==='IACM'?'iacm':key.toLowerCase();
        var md=obj(obj(m.D.module_dashboards)[dashKey]);
        if(md.licensed===false) return false;
        if(md.locked_reason&&/not licensed/i.test(String(md.locked_reason))) return false;
        if(md.licensed===true) return true;
        if(!_licGate) return true;
        return !!_licMap[key];
      }
      var _cdRow=rankedModules.find(function(x){return /^CD$/i.test(x.module);});
      var _ciRow=rankedModules.find(function(x){return /^CI$/i.test(x.module);});
      if(_cdRow&&!_modLicensed('CD')) _cdRow=null;
      if(_ciRow&&!_modLicensed('CI')) _ciRow=null;
      if(!_cdRow||!_ciRow) return;
      var _cdIg2=num(_cdRow.ignoreFailed);
      var _cdComp2=num(_cdRow.completed,num(_cdRow.success)+_cdIg2+num(_cdRow.failed)+num(_cdRow.aborted));
      var _cdRate2=_cdComp2?Math.round(100*(num(_cdRow.success)+_cdIg2)/_cdComp2):0;
      if(_cdRate2>=5) return;
      var _ciIg=num(_ciRow.ignoreFailed);
      var _ciComp=num(_ciRow.completed,num(_ciRow.success)+_ciIg+num(_ciRow.failed)+num(_ciRow.aborted));
      var _ciRate=_ciComp?Math.round(100*(num(_ciRow.success)+_ciIg)/_ciComp):0;
      var _allClusters=failureClusters(m.D);
      var _exprCount=0,_exprPipes=0;
      _allClusters.forEach(function(c){
        var p=String(c.pattern||c.exampleMessage||c.label||'').toLowerCase();
        if(/json\.?select|evaluating.*expression/.test(p)){
          _exprCount+=num(c.count||c.occurrences||0);
          _exprPipes+=num(c.affectedPipelines||0);
        }
      });
      var _stageCite=_ovSb.stage
        ?(' Account Deployments reports '+nfmt(_ovSb.stage.total)+' stage deploys'+
          (_ovSb.stage.stageSuccess!=null?(' at ~'+_ovSb.stage.stageSuccess+'% stage success'):'')+'.')
        :'';
      r.note(
        'Pipeline vs. stage-level metric — reconciliation with Harness Deployments dashboard: ' +
        'This scoreboard measures full pipeline execution outcomes (trigger → finish). The Harness account Deployments widget counts CD service-instance stage outcomes and begins counting only when a CD stage actually executes — those successful stage deploys are real and are not contradicted by a near-0% CD pipeline rate here.'+_stageCite+' When a pipeline fails at expression evaluation or a CI stage upstream of the CD stage, the CD stage never runs — the failure is counted here but is completely invisible to the Deployments widget. ' +
        (_exprCount>0
          ? nfmt(_exprCount)+' failure occurrence(s) across '+nfmt(_exprPipes)+' pipeline(s) in this account are pre-stage expression evaluation errors (json.select patterns). These fire before any stage begins, so both CI '+_ciRate+'% and CD '+_cdRate2+'% reflect the same upstream root cause. One fix to the expression template recovers both numbers simultaneously, and the Deployments dashboard count rises in step.'
          : 'CI-stage and expression failures are the primary upstream cause in this account. Fixing them recovers both the CI and CD scoreboard metrics together.')
      );
    })();
  }
  // Default-branch companion sits with Module reliability (UI: By module → after
  // Reliability by licensed module), before the all-branch Failure concentration.
  (function(){
    var _ml=failureClustersMainline(m.D);
    var _cov=failureClustersMainlineCoverage(m.D);
    if(!_ml.length && !(_cov && (_cov.mainlineFailed!=null || _cov.failedRuns!=null))) return;
    r.subheading('Failure concentration · default branch (main / master)',16,120);
    r.para('Module reliability companion. Uses the same Deep scan execution set (time window and project/run caps). Only failures whose source branch normalizes exactly to main or master are included — pull-request builds are excluded even when branch was filled as the PR target. All-branch Failure concentration follows. Feature-branch onboarding retries remain in Stuck feature-branch retry loops. Category / Error cells deep-link to an example pipeline in Harness when a URL is present (same Open in Harness path as the UI).');
    if(_cov && (_cov.windowDays!=null || _cov.projectsScanned!=null || _cov.executionsFetched!=null || _cov.mainlineFailed!=null)){
      var _bits=[];
      if(_cov.windowDays!=null) _bits.push(nfmt(_cov.windowDays)+'-day window');
      if(_cov.projectsScanned!=null) _bits.push(nfmt(_cov.projectsScanned)+' project(s) scanned');
      if(_cov.executionsFetched!=null) _bits.push(nfmt(_cov.executionsFetched)+' run(s) in set');
      if(_cov.mainlineFailed!=null) _bits.push(nfmt(_cov.mainlineFailed)+' mainline fail(s)');
      if(_cov.featureFailed!=null) _bits.push(nfmt(_cov.featureFailed)+' feature-branch fail(s)');
      if(_cov.unknownBranch!=null) _bits.push(nfmt(_cov.unknownBranch)+' unknown branch');
      if(_cov.prExcluded!=null && num(_cov.prExcluded)>0) _bits.push(nfmt(_cov.prExcluded)+' PR build(s) excluded');
      if(_bits.length) r.note('Scope: '+_bits.join(' · ')+'. Exact main/master only; pull-request builds are excluded even when branch was filled as the PR target.');
    }
    if(!_ml.length){
      r.callout('No main/master failures in this scan set','All-branch Failure concentration below is unchanged. When Thorough branch capture is on and no default-branch failures appear, onboarding noise is typically on feature branches (see Stuck feature-branch retry loops).','good');
      return;
    }
    r.exhibit('Largest failure clusters · default branch (main / master)');
    r.table(['OCCURRENCES','PIPELINES IMPACTED','CATEGORY / ERROR','OWNER','EVIDENCE'],_ml.slice().sort(function(a,b){return num(b.count||b.occurrences)-num(a.count||a.occurrences);}).slice(0,20).map(function(c){
      var catErr=c.kb_code||(c.label||c.normalized||c.message||c.verdict||c.pattern||c.exampleMessage||c.example||(c.stepType?'Step: '+c.stepType:'')||(c.exitCode!=null?'Exit '+c.exitCode:'')||'\u2014');
      var owner=c.owner||c.failModuleBucket||(c.failModule?String(c.failModule).toUpperCase():null)||(c.primaryModule?String(c.primaryModule).toUpperCase():null)||'Unassigned';
      var _cls=obj(c.classification);
      var _verdict=obj(_cls.verdict);
      var evidence=txt(c.kb_reason||c.probable_cause||c.root_cause||_verdict.one_sentence||
        (Array.isArray(c.evidence)?c.evidence.filter(Boolean).slice(0,2).join(' · '):c.evidence)||
        c.exit_code_label||c.raw_message||c.exampleMessage||c.example||c.pattern||
        (c.exitCode!=null?'Exit code: '+c.exitCode:'')||(c.stepType?'Failing step type: '+c.stepType:'')||'\u2014');
      if(evidence==='[object Object]') evidence=txt(c.exampleMessage||c.example||c.pattern||'\u2014');
      var pipes=num(c.affectedPipelines,0);
      if(!pipes&&Array.isArray(c.pipelines)) pipes=c.pipelines.length;
      if(!pipes&&Array.isArray(c.pipelineNames)) pipes=c.pipelineNames.length;
      var _url=c.link||(c.pipelines&&c.pipelines[0]&&c.pipelines[0].link)||null;
      return [nfmt(c.count||c.occurrences),nfmt(pipes)||'\u2014',clamp(catErr,72),txt(owner),clamp(evidence,90),_url||''];
    }),[54,54,160,64,172,0],{size:6.8,leading:8.8,urlCol:2,urlTarget:5});
  })();
  r.subheading('Failure concentration',18,150);r.para('Failure clusters consolidate repeated error signatures into an operational population. Counts describe observed occurrences; member executions and raw extracts remain in the source evidence archive.');
  // v6.0.6: stacked ownership bar showing cluster distribution by module
  // v6.3.57: read the same coverage-checked set the tables use. Reaching straight for
  // failure_detail_clusters made this bar describe the sampled graphs rather than the account.
  var _clAll=arr(m.clusters&&m.clusters.length?m.clusters:failureClusters(m.D));
  var _clCounts={CI:0,CD:0,STO:0,IaCM:0,Other:0};
  _clAll.forEach(function(c){
    // v6.3.58: population clusters carry `failModuleBucket` (CI/CD/STO/IaCM/Other); only the
    // sampled leaf-step clusters carry `owner`. Reading `owner` first made every population
    // cluster fall through to 'Other', so the whole bar rendered as one grey block.
    var o=String(c.failModuleBucket||c.owner||c.primaryModule||c.failModule||'Other').toUpperCase()
      .replace(/^PMS$/,'Other').replace(/^IACM$/,'IaCM').replace(/^OTHER$/,'Other');
    if(!_clCounts.hasOwnProperty(o)) o='Other';
    _clCounts[o]=(_clCounts[o]||0)+(c.count||c.occurrences||1);
  });
  var _clTotal=_clCounts.CI+_clCounts.CD+_clCounts.STO+_clCounts.IaCM+_clCounts.Other;
  if(_clTotal>0){
    r.subheading('Failure cluster ownership by module',13,32);
    var _bw=CW,_bh=14,_bx=ML,_by=r.y;
    var _cols={CI:r.t.primary,CD:r.t.good,STO:r.t.warning,IaCM:'#0D9488',Other:r.t.muted};
    var _bxOff=_bx;
    ['CI','CD','STO','IaCM','Other'].forEach(function(mod){
      var cnt=_clCounts[mod]||0;
      if(!cnt) return;
      var w=_bw*(cnt/_clTotal);
      r.doc.setFillColor(_cols[mod]);
      r.doc.rect(_bxOff,_by,w,_bh,'F');
      if(w>30){r.doc.setFontSize(6.5);r.doc.setTextColor(255,255,255);r.doc.text(mod,_bxOff+4,_by+9);}
      _bxOff+=w;
    });
    r.y+=_bh+4;
    var _lx=ML;
    ['CI','CD','STO','IaCM','Other'].forEach(function(mod){
      var cnt=_clCounts[mod]||0;
      if(!cnt) return;
      r.doc.setFillColor(_cols[mod]);r.doc.rect(_lx,r.y+1,8,6,'F');
      r.doc.setFontSize(7);r.doc.setTextColor(r.t.body||'#374151');
      r.doc.text(mod+' '+nfmt(cnt),_lx+10,r.y+6.5);
      _lx+=50;
    });
    r.y+=14;
  }
  // v6.0.1: failure_detail_clusters (deep) use pattern/exampleMessage/stepType rather than label/message.
  // Extend fallback chain so both deep and summary clusters render the CATEGORY/ERROR and EVIDENCE columns.
  if(m.clusters.length){r.exhibit('Largest failure clusters');r.table(['OCCURRENCES','PIPELINES IMPACTED','CATEGORY / ERROR','OWNER','EVIDENCE'],m.clusters.slice().sort(function(a,b){return num(b.count||b.occurrences)-num(a.count||a.occurrences);}).slice(0,20).map(function(c){
    // v6.1.1: prefer KB-enriched code and reason when present (set by advisor.js before PDF generation).
    var catErr=c.kb_code||(c.label||c.normalized||c.message||c.verdict||c.pattern||c.exampleMessage||c.example||(c.stepType?'Step: '+c.stepType:'')||(c.exitCode!=null?'Exit '+c.exitCode:'')||'\u2014');
    var owner=c.owner||(c.failModule?String(c.failModule).toUpperCase():null)||(c.primaryModule?String(c.primaryModule).toUpperCase():null)||'Unassigned';
    var evidence=c.kb_reason||(c.root_cause||c.evidence||c.raw_message||c.exampleMessage||c.example||c.pattern||(c.exitCode!=null?'Exit code: '+c.exitCode:'')||(c.stepType?'Failing step type: '+c.stepType:'')||'\u2014');
    // v6.0.9: pipelines impacted — how many distinct pipelines carry this cluster.
    // Occurrences alone hid the fact that a 10k-occurrence cluster might live in 300 pipelines
    // (systemic) versus 3 pipelines (isolated).
    var pipes=num(c.affectedPipelines,0);
    if(!pipes&&Array.isArray(c.pipelines)) pipes=c.pipelines.length;
    if(!pipes&&Array.isArray(c.pipelineNames)) pipes=c.pipelineNames.length;
    var _url=c.link||(c.pipelines&&c.pipelines[0]&&c.pipelines[0].link)||null;
    return [nfmt(c.count||c.occurrences),nfmt(pipes)||'\u2014',clamp(catErr,72),txt(owner),clamp(evidence,90),_url||''];
  }),[54,54,160,64,172,0],{size:6.8,leading:8.8,urlCol:2,urlTarget:5});}
  // ---- v6.3.48: what the generic wrappers actually were ---------------------------------------
  // The largest clusters in the table above are frequently wrapper messages that name no cause, so
  // they rank first and help least. When the opt-in log diagnosis ran, the sampled causes behind
  // them go here. Every figure is a count over the sample and the note says so; nothing is scaled
  // up to the bucket, because the sample is spread evenly across pipelines rather than in
  // proportion to how often each one fails.
  (function(){
    // v6.3.64: expansive log diagnosis removed — no Failure-causes exhibit.
    return;
    var ld = (m.D.execution_insights && m.D.execution_insights.log_diagnosis) || m.D.log_diagnosis;
    if(!ld) return;
    // v6.3.53: a requested analysis that produced nothing is reported, not omitted. Silence here
    // let a reader who ticked the box conclude the account has no generic failures, when in fact
    // the analysis never ran - usually because its prerequisite scan module was off, or because
    // no log-service token could be obtained.
    if(!num(ld.sampled)){
      // v6.3.60: also surface runs that completed with eligible/stats but forgot requested:true.
      if(!ld.requested && !(+ld.eligible > 0) && !ld.stats) return;
      var _ldWhy = {
        failure_detail_off:'The "Failures & root-cause detail" scan module was off, and this analysis needs the execution graphs it fetches.',
        log_service_unavailable:'A log-service token could not be obtained, so no console log could be read. This is usually a missing log-read permission on the sampled projects, or a proxy blocking the log-service host.',
        no_executions:'No executions were collected in this scan.',
        no_failures:'No failed runs were collected in this scan.',
        no_wrapper_failures:'No failure carried a generic wrapper message, so there was nothing to unwrap. This is a good result rather than a gap.',
        no_log_keys:'Execution graphs were fetched, but none of the failed steps exposed a downloadable log-service key (unit-level logKeys).',
        log_blobs_empty:'Log keys were found and downloads were attempted, but every response came back empty or refused. Common causes: expired/purged logs, a gateway blocking /log-service/stream, or missing logs:view. The scan log records HTTP status counts and download path.',
        error:'The analysis could not be completed; the scan log records the error.'
      }[ld.skipped] || 'This analysis did not produce a result; the scan log records why.';
      r.subheading('What the generic failures actually were',16,90);
      r.para('This analysis was requested and produced no rows. '+_ldWhy+' It is reported here rather than omitted, so that a missing analysis is not mistaken for an account with no generic failures.',{after:4});
      if(ld.stats){
        var _st = ld.stats;
        r.para('Detail: graphs '+nfmt(_st.graph_fetched)+' \u00b7 keys '+nfmt(_st.keys_found)+' \u00b7 blobs ok '+nfmt(_st.blobs_fetched)+' \u00b7 blobs empty/refused '+nfmt(_st.blobs_failed)
          +(_st.blob_statuses ? (' \u00b7 HTTP '+txt(_st.blob_statuses)) : '')+'.'
          +(ld.eligible ? (' Eligible wrapper failures: '+nfmt(ld.eligible)+'.') : ''),{after:6});
      }
      return;
    }
    r.subheading('What the generic failures actually were',16,120);
    r.para('A message such as "Shell Script execution failed. Please check execution logs." is what Harness prints when a step exits non-zero. It is not a cause, so unrelated problems collapse into one cluster that can carry only one fix. The console logs behind a sample of those runs were read, the line naming the real error extracted, and the runs re-grouped on that.',{after:4});
    if(!num(ld.diagnosed)){
      r.para('None of the '+nfmt(ld.sampled)+' sampled logs contained a recognisable error line. That is a limit of this method, not evidence that the failures are harmless.',{after:6});
      return;
    }
    r.exhibit('Causes behind the wrapper messages  \u00b7  sampled, not projected');
    r.table(['WHAT THE LOG SAID','SAMPLED RUNS','SHARE OF DIAGNOSED','PIPELINES','PROBABLE FIX'],
      arr(ld.clusters).slice(0,12).map(function(c){
        return [clamp(txt(c.label),86), nfmt(c.sampled_count), (num(c.share_of_sample))+'%',
                nfmt(c.affected_pipelines),
                clamp(txt((c.fixes && c.fixes[0] && (c.fixes[0].label||c.fixes[0].id)) || 'No library match'),60)];
      }), [190,58,62,52,142,0], {size:6.8, leading:8.8});
    r.note('Read as: of '+nfmt(ld.eligible)+' failure(s) across '+nfmt(ld.pipelines_eligible)+' pipeline(s) whose message named no cause, logs were read for '+nfmt(ld.sampled)+'; '+nfmt(ld.diagnosed)+' of those named one and '+nfmt(ld.undiagnosed)+' still named nothing readable. SAMPLED RUNS is a count within that sample and SHARE OF DIAGNOSED is a share of the '+nfmt(ld.diagnosed)+' that named a cause, so the percentages add to 100% of those and not of the '+nfmt(ld.sampled)+' read. Neither is scaled up to '+nfmt(ld.eligible)+': the sample is spread evenly across pipelines rather than in proportion to failure volume, so multiplying it back would overstate quiet pipelines and understate busy ones. Use the ordering and the causes, not a projected total.'
      + (ld.sample_capped ? ' The sample hit its collection ceiling, so rarer causes may be absent entirely.' : '')
      + (num(ld.redactions) ? ' ' + nfmt(ld.redactions) + ' credential-shaped string(s) were redacted from log text before storage.' : ''));
  })();
  // Stuck-branch and build-failure-idle exhibits close this section, after the per-module
  // breakdown, so the narrow sampled population is read against the account-wide picture.
  // v6.1.0: reliability-gap ranking, mirroring the UI's "Path to 80%" panel. Two independent
  // rankings over the SAME failed runs — pipelines (who owns them) and patterns (what to fix once).
  // They are never summed: a pattern's occurrences happen inside the pipelines listed beside it.
  var _tgt=80, _succPath=num(S.success)+num(S.ignoreFailed), _sr=pct(_succPath,done), _gap=Math.max(0,Math.ceil(done*(_tgt/100))-_succPath);
  if(done>0&&_sr<_tgt&&_gap>0){
    r.subheading('Path to '+_tgt+'% reliability',16,140);
    r.para('Reaching '+_tgt+'% across '+nfmt(done)+' completed run(s) means turning '+nfmt(_gap)+' currently-failing run(s) into passes; the account is at '+_sr+'%'+(num(S.ignoreFailed)>0?(' (incl. IgnoreFailed; '+pct(num(S.success),done)+'% success rate excluding ignore failures)'):'')+'. The two rankings below are alternative views of the same failed runs, not additive \u2014 adding their coverage figures would double-count.',{after:8});
    var _hot=obj(m.E.hotspots);
    var _walk=function(rows){
      var out=[],c=0;
      for(var i=0;i<rows.length;i++){ if(c>=_gap) break; out.push(rows[i]); c+=rows[i].failed||0; }
      return {rows:out,covered:c,reached:c>=_gap};
    };
    var _pipeSrc=arr(_hot.top_fail_volume).length?arr(_hot.top_fail_volume):arr(_hot.mostFailing);
    var _pipeRows=_pipeSrc.map(function(p){
      return {name:txt(p.pipelineName||p.pipelineIdentifier),scope:(p.org||'')+' / '+(p.project||''),failed:num(p.failed),link:p.link||''};
    }).filter(function(x){return x.failed>0;}).sort(function(a,b){return b.failed-a.failed;});
    var _modPatternRows=[];
    var _mpForPath=obj(m.D.module_perf_analysis);
    Object.keys(_mpForPath).forEach(function(k){if(num(_mpForPath[k]&&_mpForPath[k].sampled)>0)_modPatternRows=_modPatternRows.concat(arr(_mpForPath[k].failure_patterns));});
    var _clRows=m.clusters.map(function(c){
      var pipes=num(c.affectedPipelines,0)||(Array.isArray(c.pipelines)?c.pipelines.length:0);
      var raw=txt(c.pattern||c.label||c.exampleMessage||'');
      var friendly=_modPatternRows.filter(function(fp){return txt(fp.full_label||fp.example_message).toLowerCase()===raw.toLowerCase();})[0];
      return {name:txt((friendly&&friendly.label)||c.display_label||c.label||c.verdict||raw||'Unclassified cluster'),scope:nfmt(pipes)+' pipeline(s)',
              owner:txt(c.failModuleBucket||c.owner||''),
              failed:num(c.count||c.occurrences),link:(c.pipelines&&c.pipelines[0]&&c.pipelines[0].link)||''};
    }).filter(function(x){return x.failed>0;}).sort(function(a,b){return b.failed-a.failed;});
    // No OWNER column here, so a CI timeout and a CD timeout rendered as two identical rows.
    // Qualify only the colliding labels; unique rows are untouched.
    (function(){
      var seen={}; _clRows.forEach(function(r){seen[r.name]=(seen[r.name]||0)+1;});
      _clRows.forEach(function(r){ if(seen[r.name]>1&&r.owner) r.name=r.name+' ('+r.owner+')'; });
    })();
    [{t:'By pipeline \u2014 who owns the failures',w:_walk(_pipeRows),
      b:'Every failed run belongs to exactly one pipeline, so this cumulative total is exact.',
      universe:num(_hot.fail_volume_pipelines),capped:!!_hot.fail_volume_capped},
     {t:'By failure pattern \u2014 what to fix once',w:_walk(_clRows),
      b:'One pattern fix propagates to every pipeline hitting it, so this is usually the cheaper route to the same runs.',
      universe:0,capped:false}
    ].forEach(function(blk){
      var w=blk.w;
      if(!w.rows.length){ r.para(blk.t+': no ranked candidates in this sample.',{size:9,leading:12.6,after:6,color:r.t.muted}); return; }
      var covPct=_gap?Math.min(100,Math.round(1000*w.covered/_gap)/10):0;
      r.subheading(blk.t,12,70);
      r.para('These '+nfmt(w.rows.length)+' target(s) account for '+nfmt(Math.min(w.covered,_gap))+' of the '+nfmt(_gap)+' run(s) that must flip \u2014 '+covPct+'% of the gap'+(w.covered>_gap?' ('+nfmt(w.covered)+' failed runs across them; the last target overshoots the gap by '+nfmt(w.covered-_gap)+')':'')+'. '+blk.b,{size:9.2,leading:13,after:4,color:r.t.muted});
      if(!w.reached){
        var _msg='Fixing every ranked target lifts the success rate to about '+pct(_succPath+w.covered,done)+'%, leaving '+nfmt(_gap-w.covered)+' failing run(s) unaddressed.';
        if(blk.universe) _msg+=' The failures are spread across '+nfmt(blk.universe)+' pipeline(s), so no short list closes this gap on its own.';
        if(blk.capped) _msg+=' The ranking pool is itself capped, so treat this coverage as a floor.';
        r.callout(_tgt+'% is not reachable from this shortlist',_msg,'warning');
      }
      var _run=0;
      var _rows=w.rows.slice(0,15).map(function(p){
        _run+=p.failed;
        return [clamp(p.name,58),clamp(p.scope,26),nfmt(p.failed),(_gap?Math.min(100,Math.round(1000*_run/_gap)/10):0)+'%',p.link];
      });
      r.exhibit(blk.t);
      r.table(['TARGET','SCOPE','FAILED','CUMULATIVE % OF GAP'],_rows,[238,110,54,82,0],{boldFirst:true,size:7.4,leading:10.4,urlCol:0,urlTarget:4});
      r.note('FAILED is the number of failed runs attributed to that row within the analyzed window. CUMULATIVE % OF GAP is the running share of the '+nfmt(_gap)+'-run gap this row plus every row above it would close. Reaching 100% means fixing those targets alone would meet the '+_tgt+'% goal. The pipeline and pattern tables describe the same failed runs from different angles \u2014 do not add their coverage together.');
      if(w.rows.length>_rows.length) r.note('Showing the top '+nfmt(_rows.length)+' of '+nfmt(w.rows.length)+' ranked target(s); the remainder makes up the balance of the '+covPct+'% stated above.');
    });
  }
  // v6.0.9: per-cluster reasoning + remediation. The UI's failure-detail cards carry probable
  // root cause and ordered fix steps for every cluster; the PDF only rendered a summary table,
  // so the actionable content stopped at the browser. This block reproduces the UI's per-cluster
  // narrative for the top clusters so PDF readers get the same diagnosis + remediation the UI has.
  var _clDetail=m.clusters.slice().sort(function(a,b){return num(b.count||b.occurrences)-num(a.count||a.occurrences);}).slice(0,10);
  if(_clDetail.length){
    // Module failure rows are built by advisor.js with the same classifier used by the UI.
    // Index that canonical diagnosis so a sparse raw cluster cannot degrade to "no KB entry"
    // in the PDF when the UI already has a probable cause and remediation.
    var _reasonByLabel={};
    var _mpa=obj(m.D.module_perf_analysis);
    Object.keys(_mpa).forEach(function(k){
      if(!(num(_mpa[k]&&_mpa[k].sampled)>0))return;
      arr(_mpa[k].failure_patterns).forEach(function(fp){
        [fp.full_label,fp.label,fp.example_message].forEach(function(v){
          var key=txt(v).toLowerCase();if(key&&!_reasonByLabel[key])_reasonByLabel[key]=fp;
        });
      });
    });
    r.subheading('Cluster reasoning and remediation',16,120);
    r.para('For each of the top failure clusters below: what the classifier concluded and the ordered remediation steps. Full member executions and raw error extracts remain in the source evidence archive.',{after:8});
    _clDetail.forEach(function(c,idx){
      // Clusters are pre-decorated with fixSuggestions during the scan (advisor.js line 18194),
      // so the PDF does not need to re-run the classifier — reuse the same evidence the UI shows.
      var _fixes=arr(c.fixSuggestions);
      var top=(_fixes&&_fixes[0])||{};
      var _canonical=_reasonByLabel[txt(c.pattern||c.label||c.exampleMessage).toLowerCase()]||{};
      var label=(_canonical.label||c.display_label||c.label||c.verdict||((c.failureType||c.stepType)?((c.failureType||'Execution')+' failure in '+(c.stepType||'pipeline')):'Failure cluster')).toString().trim();
      var cause=(top.rootCause||_canonical.cause||c.probable_cause||c.root_cause||c.evidence||'').toString().replace(/<[^>]*>/g,'').trim();
      var owner=(c.owner||c.failModule||c.primaryModule||'Unassigned').toString().toUpperCase();
      var occ=num(c.count||c.occurrences);
      var pipes=num(c.affectedPipelines,0)||(Array.isArray(c.pipelines)?c.pipelines.length:0);
      // Row header: label, owner, counts.
      r.ensure(210);
      r.subheading((idx+1)+'. '+label,12,110);
      r.para(nfmt(occ)+' occurrence(s) across '+nfmt(pipes)+' pipeline(s) \u00b7 attributed to '+owner,{size:9.2,leading:13,after:4,color:r.t.muted});
      var _executionUrl=c.link||(c.pipelines&&c.pipelines[0]&&c.pipelines[0].link)||'';
      if(_executionUrl) r.linkText('Open affected pipeline execution in Harness',_executionUrl,{size:8.8,leading:12,after:5});
      var _docUrl=top.doc||_canonical.doc||'';
      if(_docUrl) r.linkText('View Harness remediation guidance',_docUrl,{size:8.8,leading:12,after:5});
      // Raw error / probable cause paragraph.
      var msg=(c.exampleMessage||c.example||c.pattern||'').toString().slice(0,400);
      if(msg) r.para('Raw error: '+msg,{size:9.4,leading:13.4,after:4,family:'sans',color:r.t.body});
      if(cause) r.para('Probable root cause: '+cause,{size:9.6,leading:14,after:6});
      // Remediation steps table when we have concrete fixes; fall back to prose when not.
      var _fxRows=[];
      _fixes.forEach(function(fx){
        (fx.fixes||[]).forEach(function(step,si){
          if(!step) return;
          _fxRows.push([String(_fxRows.length+1), clamp(fx.label||'Fix',40), clamp(String(step).replace(/<[^>]*>/g,''),240)]);
        });
      });
      if(!_fxRows.length&&_canonical.remediation){
        _fxRows.push(['1',clamp(_canonical.label||'Recommended action',40),clamp(_canonical.remediation,240)]);
      }
      if(_fxRows.length){
        r.exhibit('Remediation steps \u00b7 '+label);
        r.table(['#','LEVER','ACTION'],_fxRows.slice(0,8),[24,110,320],{size:7.4,leading:10.2});
      } else {
        r.callout('No specific remediation on file','The classifier did not attach a KB entry for this cluster. Open the linked pipeline execution to review the raw log tail before assigning ownership.','note');
      }
    });
  }
  // v6.3.8: per-module failure patterns folded into section 4 (formerly split into section 4b).
  // Reliability now owns failures end-to-end for every licensed module: the general clusters and
  // Path to 80% above are cross-module; this block breaks them down by module so a CI, CD, STO or
  // IaCM owner can find their patterns without cross-referencing another section. Slowness moved
  // to the (new) section 5 which owns performance for every module symmetrically.
  var _fpMpa=obj(m.D.module_perf_analysis);
  var _fpModMeta={ci:{label:'Continuous Integration',short:'CI',lic:'CI'},cd:{label:'Continuous Delivery',short:'CD',lic:'CD'},sto:{label:'Security Testing Orchestration',short:'STO',lic:'STO'},iacm:{label:'Infrastructure as Code Management',short:'IaCM',lic:'IACM'}};
  var _fpGate=!!(m.D.license_gate_active&&m.D.licensed_modules);
  var _fpLic=obj(m.D.licensed_modules);
  // v6.3.8: mirror section 5 \u2014 on partial scans (no license fetch) require yaml-deep-scan
  // evidence of a dedicated stage of the module type so unlicensed modules are folded to CI.
  // When BOTH signals are absent (older payloads / test fixtures) fall back to pre-v6.3.8
  // permissive behaviour so legitimate data still renders.
  var _fpDed=m.D.module_dedicated_stages && typeof m.D.module_dedicated_stages==='object' ? m.D.module_dedicated_stages : null;
  var _fpMods=['ci','cd','sto','iacm'].filter(function(k){
    if(!_fpMpa[k]||!(num(_fpMpa[k].sampled)>0)) return false;
    if(_fpGate){ if(!_fpLic[_fpModMeta[k].lic]) return false; }
    else if(_fpDed && !_fpDed[_fpModMeta[k].lic]) return false;
    var _fps=arr(_fpMpa[k].failure_patterns);
    return _fps.length>0;
  });
  if(_fpMods.length){
    r.subheading('Failure patterns by module',18,150);
    r.para('For each licensed module, the top clustered failure patterns with the classifier\'s probable cause and the recommended action. The general Largest failure clusters table above spans every module; this block narrows it so a per-module owner (CI, CD, STO, IaCM) sees only their own patterns.',{after:8});
    _fpMods.forEach(function(mKey){
      var _ma=_fpMpa[mKey], _meta=_fpModMeta[mKey];
      var _fps=arr(_ma.failure_patterns);
      var _borrowed={};
      _fps.forEach(function(fp){ if(fp&&fp.signal_module) _borrowed[fp.signal_module]=1; });
      var _borrowedList=Object.keys(_borrowed);
      r.subheading(_meta.label,13,90);
      r.para(_fps.length+' failure pattern'+(_fps.length!==1?'s':'')+' identified across '+nfmt(_ma.sampled)+' analyzed '+_meta.short+' execution(s).',{size:9.4,leading:13.2,after:6,color:r.t.muted});
      r.exhibit('Top '+_meta.short+' failure clusters \u00b7 up to 5 with probable cause and mitigation');
      var _shown=_fps.slice(0,5);
      var _borrowedFlag=false;
      var _rows=_shown.map(function(fp){
        var pArr=arr(fp.pipelines);
        var pipeTotal=num(fp.pipeline_count,0)||pArr.length;
        var pipes=pArr.slice(0,2).map(function(p){return p.name||'pipeline';}).join(', ');
        var shown=Math.min(2,pArr.length);
        if(pipeTotal>shown) pipes+=(pipes?' ':'')+'(+'+nfmt(pipeTotal-shown)+' more)';
        var firstLink=(pArr[0]&&pArr[0].link)||'';
        var _label=fp.label||'Unknown';
        if(fp.signal_module){ _label+=' ['+fp.signal_module+' signal in '+_meta.short+' stage]'; _borrowedFlag=true; }
        return [ nfmt(fp.count), nfmt(pipeTotal)||'\u2014', _label, pipes||'\u2014', firstLink ];
      });
      r.table(['COUNT','PIPELINES IMPACTED','PATTERN','EXAMPLE PIPELINES'],_rows,[44,58,238,144,0],{size:7.4,leading:10.4,urlCol:3,urlTarget:4});
      var _note='COUNT is failed step occurrences that clustered under the pattern (one failed run can contribute multiple occurrences). PIPELINES IMPACTED is the count of distinct pipelines those occurrences came from, not the linked sample. Fixing the pattern once propagates to every impacted pipeline.';
      if(_borrowedFlag) _note+=' Patterns tagged "['+_borrowedList.join('/')+' signal in '+_meta.short+' stage]" originated in '+_borrowedList.join('/')+' steps but executed inside '+_meta.short+' stages, so they are reported under '+_meta.short+' \u2014 the stage they actually ran in \u2014 as recorded in the execution stage graph.';
      r.note(_note);
      _shown.forEach(function(fp,pi){
        var _cause=fp.cause||'The classifier could not assign a specific probable cause from the available evidence.';
        var _action=fp.remediation||'Open the linked pipeline execution and inspect the failing step log before assigning remediation.';
        r.callout((pi+1)+'. '+(fp.label||'Failure pattern'),'Probable cause: '+_cause+'\nRecommended action: '+_action,'note');
        if(fp.doc)r.linkText('View Harness remediation guidance',fp.doc,{size:8.6,leading:11.6,after:5});
      });
    });
  }
  r.subheading('Ownership interpretation',18,80);r.para('Policy verdicts should be corrected in pipeline and governance definitions; platform faults require connector, delegate or service-owner triage; unclassified failures require evidence enrichment before remediation is assigned.');
  // v6.3.51: these two opened section 4, ahead of the execution profile, the cluster population and
  // the per-module breakdown. Both measure a deliberately narrow slice — feature branches that
  // failed three or more times in a row — from an opt-in, sampled collection, so leading the
  // section with them put the least representative material first. They now close the section,
  // after the reader has the account-wide picture the narrow slice should be read against. The
  // brief edition still leads with them, where a single cost headline is the point.
  stuckBranchPdfExhibit(r, m);
  buildFailureIdlePdfExhibit(r, m);
  r.callout('Sequencing note','Restore the diagnostic value of execution failures before optimising throughput. Slowness for every licensed module is analyzed in section 5; reliability actions that correspond to R1\u2013R5 remain ranked only in section 2.','note');
}
// v6.3.8: Section 5 is now the unified Module Performance section. It combines what was previously
// split across section 4b (slow pipelines for CD/STO/IaCM + per-pipeline lever callouts) and the
// old section 5 (CI slowness + Cache Intelligence ledger + adoption tiles + playbook + plan actions).
// Structure: for each licensed module (CI, CD, STO, IaCM) render the slow-pipeline ranking table
// and per-pipeline applicable-lever callouts. Then, at the end, render the CI-only deep-dive
// (Cache Intelligence ledger, adoption tiles, per-pipeline playbook cards, shared templates,
// numbered plan actions) because those levers only apply to CI. Section 4 owns failures; this
// section owns slowness end-to-end for every module.
function section5(r){
  var m=r.m;
  var mpa=obj(m.D.module_perf_analysis);
  var b=obj(m.D.build_perf_analysis),ci=obj(m.D.ci_analysis),ciDash=obj(obj(m.D.module_dashboards).ci),sig=obj(b.optimization_signals);
  var modMeta={
    ci:{label:'Continuous Integration',short:'CI',lic:'CI'},
    cd:{label:'Continuous Delivery',short:'CD',lic:'CD'},
    sto:{label:'Security Testing Orchestration',short:'STO',lic:'STO'},
    iacm:{label:'Infrastructure as Code Management',short:'IaCM',lic:'IACM'}
  };
  var gate=!!(m.D.license_gate_active&&m.D.licensed_modules);
  var lic=obj(m.D.licensed_modules);
  // v6.3.8: on a partial scan without license fetch (gate=false), require yaml-deep-scan evidence
  // of a dedicated stage of the module's type. Prevents an STO section from appearing on an
  // account that only ran STO STEPS inside CI stages. module_dedicated_stages is precomputed by
  // the analysis layer (see advisor.js:20797). When BOTH license and dedicated-stage evidence are
  // absent (older payloads, offline test fixtures), fall back to the pre-v6.3.8 permissive rule
  // so we don't hide legitimate data purely because the analyzer output is stale.
  var ded=m.D.module_dedicated_stages && typeof m.D.module_dedicated_stages==='object' ? m.D.module_dedicated_stages : null;
  var mods=['ci','cd','sto','iacm'].filter(function(k){
    if(!mpa[k]) return false;
    if(gate) return !!lic[modMeta[k].lic];
    if(ded) return !!ded[modMeta[k].lic];
    return true;
  });
  var hasAny=mods.some(function(k){var ma=mpa[k]; return ma&&ma.has_data;});
  var shownShorts=mods.filter(function(k){var ma=mpa[k];return ma&&ma.has_data;}).map(function(k){return modMeta[k].short;});
  var listCopy=shownShorts.length>1?shownShorts.slice(0,-1).join(', ')+' and '+shownShorts[shownShorts.length-1]:(shownShorts[0]||'CI');
  r.section('5','Slow pipelines and applicable optimisation levers across '+listCopy+'. A pipeline is slow when its median successful duration for that module crosses the module threshold; its main measured stage identifies the bottleneck. Section 4 owns failures across every module; this section owns slowness.');

  if(!hasAny){
    r.callout('No module cleared the slowness threshold','No licensed module produced a slow-pipeline cohort in this scan. Either every pipeline is fast enough for its module, or the module analyzer had insufficient timing coverage. See section 14 for scan coverage details.','note');
    return;
  }

  var _fmtHrsPdf=function(msVal){var h=(msVal||0)/3600000;if(h>=1)return (Math.round(h*10)/10)+'h';var mn=Math.round((msVal||0)/60000);return mn+'m';};
  // CI-only lever signature for the CI slow-pipeline table below.
  function _sigS5(ss){
    if(!ss) return '';
    function _tri(on,off,invert){var st=(on&&off)?'\u25D0':(on?'\u2713':'\u2717');return invert?(on?'\u2717':'\u2713'):st;}
    var out=[];
    out.push(_tri(!!ss.has_cache_intelligence,!!ss.has_caching_disabled)+'Cache');
    out.push(_tri(!!ss.has_test_intelligence,!!ss.has_test_intelligence_disabled)+'TI');
    out.push((ss.has_build_intelligence?'\u2713':'\u2717')+'BI');
    if((ss.build_push_steps||0)>0) out.push((ss.has_docker_layer_caching?'\u2713':'\u2717')+'DLC');
    out.push((!!(ss.has_matrix||ss.has_parallel_block||ss.has_parallelism)?'\u2713':'\u2717')+'Par/Mat');
    out.push((ss.has_dind?'\u2717':'\u2713')+'NoDinD');
    return out.join('  ');
  }

  // Per-module slowness block: iterates CI, CD, STO, IaCM. For each, renders metrics, a ranking
  // table sorted by estimated time exposure (successful runs × exact median), and per-pipeline lever callouts driven by
  // haBuildModuleAdvice (attached upstream in advisor.js). CI rows additionally carry the
  // \u2713/\u2717/\u25D0 lever signature under the pipeline name (Cache Intel, TI, BI, DLC, Par/Mat,
  // NoDinD) \u2014 that signature is CI-only and suppressed on CD/STO/IaCM.
  mods.forEach(function(mKey){
    var ma=mpa[mKey];
    if(!ma||!ma.has_data) return;
    var slowM=arr(ma.slow_pipelines);
    var slowTotalM=num(ma.slow_count,slowM.length);
    var hasSlowPipes=slowM.length>0;
    var meta=modMeta[mKey]||{label:mKey.toUpperCase(),short:mKey.toUpperCase()};
    var threshMin=Math.round((ma.slowness_threshold_ms||0)/60000);
    var isCiMod=(mKey==='ci');
    var freqFloor=num(ma.frequency_floor_runs,3);
    var standfirst=(hasSlowPipes?slowTotalM+' pipeline'+(slowTotalM!==1?'s':'')+' with median successful '+meta.short+' duration of at least '+threshMin+'m'+(slowTotalM>slowM.length?'; the '+slowM.length+' highest-duration pipelines are shown':''):'No pipeline met the median successful runtime threshold of '+threshMin+'m')+'.';
    r.subheading(meta.label,16,80);
    r.para(standfirst,{size:9.8,leading:14.4,after:10});
    var modColor=mKey==='sto'?r.t.warning:mKey==='iacm'?r.t.good:r.t.primary;
    r.metrics([
      {value:nfmt(ma.stage_timed_executions),label:'Module-timed executions',note:'of '+nfmt(ma.sampled)+' sampled \u00b7 '+nfmt(ma.stage_timing_coverage_pct)+'% timing coverage',color:modColor},
      {value:nfmt(ma.pipeline_count),label:'Distinct pipelines',note:'in this module execution sample',color:modColor},
      {value:nfmt(slowTotalM),label:'Slow pipelines',note:'median duration \u2265 '+threshMin+'min',color:slowTotalM?r.t.warning:modColor},
      {value:threshMin+'m',label:'Qualification threshold',note:'min '+freqFloor+' successful runs (module median) and p50 \u2265 '+threshMin+'m',color:modColor}
    ]);
    if(hasSlowPipes){
      r.exhibit('Slow '+meta.short+' pipelines \u00b7 ranked by estimated '+meta.short+' time exposure'+(slowTotalM>slowM.length?' \u00b7 showing '+slowM.length+' of '+slowTotalM:''));
      // CI table includes the lever signature line under the pipeline name because Cache/TI/BI/
      // DLC/Par-Mat/NoDinD apply to CI. Non-CI modules skip that signature entirely (it was
      // misleading on CD/IaCM/STO where those levers do not apply).
      var slowRows=slowM.slice(0,20).map(function(sp){
        var tRefs=sp.template_refs?Array.isArray(sp.template_refs)?sp.template_refs:[sp.template_refs]:[];
        var tRefStr=tRefs.length?tRefs.slice(0,2).map(function(t){return String(t).split('/').pop().replace(/^(account|org|project)\./i,'');}).join(', '):'\u2014';
        var _tplUrl=(sp.template_links&&sp.template_links[0])||sp.template_link||'';
        var _url=sp.link||'';
        var _pipeName=sp.pipelineName||sp.pipelineIdentifier||'(unnamed)';
        var _sig=isCiMod?_sigS5(sp.stats_summary):'';
        var _pipeCell=_pipeName+'\n'+(sp.timing_basis==='pipeline'?'Pipeline-level timing':'Stage-level timing')+(_sig?('\n'+_sig):'');
        return [
          _pipeCell,
          nfmt(sp.successful_runs),
          _fmtHrsPdf(sp.total_module_ms),
          ms(sp.p50_ms),
          (sp.bottleneck_stage&&sp.bottleneck_stage.stage_name)||(sp.timing_basis==='pipeline'?'Pipeline-level only':'Not isolated'),
          sp.bottleneck_stage?ms(sp.bottleneck_stage.p50_ms):'\u2014',
          nfmt(sp.timing_coverage_pct)+'%',
          tRefStr,_url,_tplUrl
        ];
      });
      // CI: widen PIPELINE column to fit the signature line without wrapping.
      var _widths=isCiMod?[132,38,50,46,90,50,40,48,0,0]:[118,40,52,48,95,52,42,47,0,0];
      r.table(['PIPELINE','RUNS','EST. TIME','MEDIAN','MAIN BOTTLENECK','STAGE MEDIAN','COVERAGE','TEMPLATES'],slowRows,_widths,{boldFirst:true,size:7,leading:9.8,urlMap:{0:8,7:9}});
      var _tableNote='EST. TIME is successful runs \u00d7 the exact unrounded median '+meta.short+' duration. It is an estimated time-exposure measure for prioritisation, not a sum of raw run durations. The visible MEDIAN is rounded for display, so multiplying the printed RUNS and MEDIAN can differ slightly from EST. TIME. Rows are ranked by EST. TIME so frequently used slow pipelines rise above rarely run pipelines.';
      if(isCiMod) _tableNote+=' The third line under each PIPELINE name is the YAML lever signature: \u2713 lever is on, \u2717 absent, \u25D0 partial (some stages enable, some explicitly disable). DLC appears only when a Build-and-Push step is present. Signature is CI-only \u2014 CD/STO/IaCM levers are different.';
      r.note(_tableNote);
      // Per-pipeline applicable-lever callouts for each top slow pipeline. The lever_list is
      // computed upstream by haBuildModuleAdvice and only lists levers actually applicable to
      // that specific pipeline given its stats_summary + bottleneck stage. Every entry cites
      // the evidence that qualifies it (build tool, dind, deploy-type stage, etc.).
      var _adviceTop = slowM.slice(0, 8);
      var _adviceRows = _adviceTop.filter(function(sp){
        var _rec = (sp.recommendations||[])[0];
        return _rec && _rec.lever_list && _rec.lever_list.length;
      });
      if(_adviceRows.length){
        r.exhibit('Applicable levers for each slow '+meta.short+' pipeline \u00b7 per-pipeline advice, keyed to bottleneck stage');
        _adviceRows.forEach(function(sp, idx){
          var _rec = (sp.recommendations||[])[0];
          var _nm = sp.pipelineName||sp.pipelineIdentifier||'(unnamed)';
          var _bs = (sp.bottleneck_stage&&sp.bottleneck_stage.stage_name) || 'stage not isolated';
          var _bsm = sp.bottleneck_stage && sp.bottleneck_stage.p50_ms ? Math.round(sp.bottleneck_stage.p50_ms/60000) : 0;
          var _p50m = Math.round((sp.p50_ms||0)/60000);
          var _share = (sp.bottleneck_stage && sp.bottleneck_stage.p50_ms && sp.p50_ms)
            ? Math.round(100*sp.bottleneck_stage.p50_ms/sp.p50_ms) : 0;
          var _title = (idx+1)+'. '+_nm+' \u2014 '+_p50m+'m median, bottleneck "'+_bs+'"'+(_bsm?(' ('+_bsm+'m, '+_share+'%)'):'');
          var _body = _rec.lever_list.map(function(l, li){
            return '('+(li+1)+') '+l.lever+' \u2014 '+l.note+' ['+l.applicable_because+']';
          }).join('\n');
          // CI only: name the longest steps so the reader can try more compute on them.
          if(isCiMod && arr(sp.long_steps).length){
            _body += '\nLong-running steps (typical run): ' + arr(sp.long_steps).slice(0,3).map(function(ls){
              return txt(ls.name||'step')+' '+ms(ls.ms)+(ls.label?' ['+txt(ls.label)+']':'');
            }).join('; ');
          }
          r.callout(_title, _body, 'note');
        });
        r.note('Each callout lists only the levers this pipeline actually qualifies for, derived from its bottleneck stage name and (for CI) its deep-YAML shape. The bracketed suffix cites the specific evidence \u2014 build tool detected, docker:dind present, deploy-type stage dominant, and so on \u2014 so no lever appears without a reason.');
      }
      // CI only: long-running steps as hardware sizing candidates (read from the typical run's
      // execution graph upstream; see haAttachLongSteps in advisor.js).
      var _lsRows = isCiMod ? arr(ma.long_running_steps) : [];
      if(_lsRows.length){
        r.exhibit('Long-running CI steps \u00b7 hardware sizing candidates \u00b7 '+_lsRows.length+' step'+(_lsRows.length!==1?'s':'')+' across slow pipelines');
        r.table(['PIPELINE','STEP','STAGE','DURATION','SIZING','CONFIGURED'],_lsRows.map(function(ls){
          return [
            ls.pipelineName||ls.pipelineIdentifier||'(unnamed)',
            (ls.name||'')+(ls.step_type?' ('+ls.step_type+')':''),
            ls.stage||'',
            ms(ls.ms)+'\n'+num(ls.share_pct,0)+'% of stage'+(ls.stage_p50_ms?'\ntypically '+ms(ls.stage_p50_ms):''),
            ls.label||'',
            ls.resources||'',
            ls.link||''
          ];
        }),[100,100,64,56,70,104,0],{boldFirst:true,size:7,leading:9.8,urlMap:{0:6}});
        r.note('Pipelines are chosen when their median successful run takes 3 minutes or more and they ran often enough in the window (at least 3 successful runs, and at least the typical run count); they are ranked by total CI time (runs x median) and the top 20 are read. Timings come from one typical (median-duration) successful run per pipeline, limited to its longest CI stages (up to five, fewer if the scan ran short of time). Each pipeline name links to the exact run the steps were read from; a slower or faster run can show different step durations. Failed, retried and wait-type steps are excluded, and a step whose run was much slower than its stage usually is is marked "Verify first" rather than counted as a candidate. Harness does not expose per-step CPU or memory utilisation here, so these are steps to try with more resources, not proof that a step is starved. Check pod or VM metrics before resizing. "Not CPU-bound" steps (clone, cache, artifact transfer, external waits) will not speed up with more compute.');
      }
    } else {
      r.para('No '+meta.short+' pipeline cleared both qualification gates: at least '+freqFloor+' successful measured runs (module median) and median module duration above '+threshMin+' minutes. Unmeasured pipelines are not classified as fast.',{size:8.4,leading:11.6,after:8});
    }
    var basis='Stage-level timing is preferred. For each successful execution, overlapping active '+meta.short+' stage intervals are combined into one module runtime. When stage timing is unavailable, a single-module execution may use whole-pipeline timing and the row is explicitly labeled Pipeline-level timing; mixed-module totals are never used as fallback. A pipeline qualifies when it has at least '+freqFloor+' successful measured run(s) \u2014 the module median across pipelines that already cross the '+threshMin+'m threshold, with an absolute floor of 3 \u2014 and a median above the module threshold. Failed runs, approvals and one-off stuck executions do not qualify it as normally slow. The list is ranked by total measured '+meta.short+' time (successful runs \u00d7 median).';
    r.callout('Evidence basis for '+meta.short,basis,'note');
  });

  // v6.3.8: the entire CI-specific deep-dive that used to live here (Continuous Integration \u2014
  // configuration deep-dive subheading, Build profile exhibit, Cache Intelligence denominator
  // ledger, CI Intelligence adoption tiles, CI speedup playbook, Shared templates driving CI
  // slowness, Combined action plan) has been removed. Per-pipeline remediation for CI now lives
  // exclusively on the slow-pipeline cards rendered above by the per-module loop \u2014 identical
  // layout to CD / STO / IaCM. No separate exhibits, no separate action plan.
}
function _retired_section5_ci_deep_dive_(r){
  var m=r.m,mpa=obj(m.D.module_perf_analysis),b=obj(m.D.build_perf_analysis),ci=obj(m.D.ci_analysis),ciDash=obj(obj(m.D.module_dashboards).ci),sig=obj(b.optimization_signals);
  var _ciMod=obj(mpa.ci);
  if(!_ciMod.has_data) return;
  r.subheading('Continuous Integration \u2014 configuration deep-dive',20,180);
  var _ciSlow=arr(_ciMod.slow_pipelines);
  var slow=_ciSlow.length?_ciSlow:arr(b.slowest||b.slowest_pipelines||ci.slowest_pipelines);
  var slowTotal=num(_ciMod.slow_count,slow.length);
  var ciPipes=num(sig.total_ci_pipelines),cachePipes=num(sig.has_cache_intel),cacheAbsent=num(sig.no_cache_intel,Math.max(0,ciPipes-cachePipes));
  var ciStages=num(sig.total_ci_stages),cacheStages=num(sig.cache_enabled_stages);
  var measured=num(b.ci_timing_measured),sampled=num(b.ci_total||ci.total_builds),coverage=num(b.ci_timing_coverage_pct,sampled?Math.round(100*measured/sampled):0);
  r.para('The slow-CI ranking above answers "which pipelines?"; the four blocks below add "why?" (Cache / TI / BI / DLC gaps), "what one edit fixes many?" (shared templates) and "what is the ordered plan?" (numbered plan actions).',{after:8});
  r.exhibit('Build profile');
  r.metrics([{value:nfmt(sampled),label:'CI executions sampled',note:nfmt(b.execution_pipeline_count)+' distinct execution pipelines'},{value:nfmt(measured)+' / '+nfmt(sampled),label:'Stage-timed executions',note:coverage+'% timing coverage'},{value:nfmt(cacheAbsent)+' of '+nfmt(ciPipes),label:'Without cache configuration',note:'YAML-analyzed pipelines; '+nfmt(cacheStages)+' of '+nfmt(ciStages)+' CI stages enabled',color:r.t.warning},{value:(b.shell_pct||ci.shell_pct||0)+'%',label:'Unmanaged shell steps',note:nfmt(b.shell_steps||ci.shell_steps||0)+' steps in analyzed YAML'}]);
  var _ciFreqFloor=num(_ciMod.frequency_floor_runs,3);
  var _fmtHrsS5=function(msVal){var h=(msVal||0)/3600000;if(h>=1)return (Math.round(h*10)/10)+'h';var mn=Math.round((msVal||0)/60000);return mn+'m';};
  r.callout('Assessment','CI-stage timing was measured for '+nfmt(measured)+' of '+nfmt(sampled)+' sampled CI executions ('+coverage+'%). The slow-CI cohort ranked above uses the same qualification: at least '+_ciFreqFloor+' successful measured runs (module median) with median CI duration above the module threshold, ranked by total measured CI-stage time. Failed runs, approvals and one-off stuck executions are excluded. The separate overlapping-module dashboard remains '+kpiValue(ciDash,'Avg build (p50)')+' / '+kpiValue(ciDash,'Slow build (p95)')+' for reconciliation only; it is not the optimization baseline.','note');
  // v6.3.8: the "Slow CI pipelines" range chart + Measured CI bottlenecks table used to live
  // here. They now live above inside the per-module loop (the CI iteration renders the ranking
  // with the lever signature). Removed to avoid duplicating the same 20-row table twice on the
  // same section.
  r.subheading('Configuration evidence',18,120);r.para('Pipeline-level and stage-level cache observations are retained as separate measures. A pipeline may contain multiple CI stages, and configuration presence does not demonstrate cache effectiveness.');
  r.exhibit('Cache Intelligence denominator ledger');
  var _ledgerRows=[['All scanned CI pipelines',nfmt(cachePipes),nfmt(cacheAbsent),nfmt(ciPipes)],['CI-stage enablement',nfmt(cacheStages),nfmt(Math.max(0,ciStages-cacheStages)),nfmt(ciStages)]];
  if(sig.cache_eligible_pipelines!=null){
    var _le=num(sig.cache_eligible_pipelines),_lm=num(sig.no_cache_intel_eligible);
    _ledgerRows.splice(1,0,['Eligible pipelines (dependency install detected)',nfmt(Math.max(0,_le-_lm)),nfmt(_lm),nfmt(_le)]);
  }
  r.table(['VIEW','ENABLED / PRESENT','ABSENT','DENOMINATOR'],_ledgerRows,[170,105,95,114],{size:7.5});
  // v6.0.9: CI optimization signal tiles (Cache Intelligence / Test Intelligence / DinD / Run-step
  // heavy). These were UI-only before, so PDF readers never saw the CI Intelligence adoption gap.
  if(ciPipes>0){
    r.exhibit('CI Intelligence adoption \u00b7 pipelines in the unwanted state (higher is worse)');
    var _tiTotal=num(sig.total_ci_pipelines,ciPipes);
    // v6.1.2: eligibility-gated denominators. Cache Intelligence needs a dependency install and Test
    // Intelligence needs a supported language plus unit framework, so the all-CI-pipelines
    // denominator overstated both gaps. Fall back to the raw pair when the analyzer predates them.
    var _cacheElig=num(sig.cache_eligible_pipelines,_tiTotal);
    var _cacheMissing=sig.no_cache_intel_eligible!=null?num(sig.no_cache_intel_eligible):num(sig.no_cache_intel,cacheAbsent);
    var _tiElig=num(sig.ti_eligible_pipelines,_tiTotal);
    var _tiMissing=sig.no_test_intel_eligible!=null?num(sig.no_test_intel_eligible):num(sig.no_test_intel,_tiTotal-num(sig.has_test_intel,0));
    var _dind=num(sig.has_dind,0);
    var _runHeavy=num(sig.has_run_step_heavy,0);
    r.metrics([
      {value:_cacheElig?nfmt(_cacheMissing)+' of '+nfmt(_cacheElig):'\u2014',label:'Cache Intelligence missing',note:_cacheElig?('of CI pipelines that install dependencies \u2014 Restore + Save on lockfile keys, typically 20\u201370% faster dependency install'):'No pipeline with a detected dependency install',color:_cacheMissing>_cacheElig*0.3?r.t.critical:r.t.warning},
      {value:_tiElig?nfmt(_tiMissing)+' of '+nfmt(_tiElig):'\u2014',label:'Test Intelligence missing',note:_tiElig?('of CI pipelines with a TI-supported language and framework \u2014 Test step with intelligenceMode, typically 30\u201390% faster test stage'):'No pipeline with a TI-supported language and framework',color:_tiMissing>_tiElig*0.3?r.t.critical:r.t.warning},
      {value:nfmt(_dind)+' of '+nfmt(_tiTotal),label:'Docker-in-Docker present',note:'of all scanned CI pipelines \u2014 adds 10\u201340s per step and needs --privileged; replace with Native Docker plugin / Buildah / Kaniko',color:_dind>0?r.t.critical:r.t.good},
      {value:nfmt(_runHeavy)+' of '+nfmt(_tiTotal),label:'Run-step heavy',note:'of all scanned CI pipelines \u2014 >50% Run steps suggests reinvented native plugins; review for Cache + TI + containerized step groups',color:_runHeavy>0?r.t.warning:r.t.good}
    ]);
    r.note('Read every tile as a count of pipelines in the unwanted state, so a higher number is worse. The first two tiles count absence of a capability and are limited to pipelines eligible to adopt it; the last two count presence of an anti-pattern across all '+nfmt(_tiTotal)+' scanned CI pipelines. Ungated comparison across all scanned CI pipelines: '+nfmt(num(sig.no_cache_intel,cacheAbsent))+' without Cache Intelligence and '+nfmt(num(sig.no_test_intel,0))+' without Test Intelligence. Detection is from static pipeline YAML (stage-level caching block or Restore/SaveCacheIntelligence step; intelligenceMode or runOnlySelectedTests), not from runtime cache-hit evidence.');
    r.note('Fix location: adopt at the CI stage level in the pipeline / stage template (Cache and Test Intelligence toggles live on the CI stage; DinD replacement happens in the Run step configuration). One template edit propagates to every consumer.');
  }
  // v6.0.9: CI speedup playbook \u2014 per-pipeline levers (why + how), matching the UI's playbook
  // section. Previously PDF readers had to open the browser tab to see any concrete remediation.
  var _pbPipes=arr(b.slowest||b.slowest_pipelines||ci.slowest_pipelines).filter(function(p){return p&&arr(p.recommendations).length;}).slice(0,10);
  if(_pbPipes.length){
    r.subheading('CI speedup playbook \u2014 pipeline-specific levers',16,120);
    r.para('For each slow pipeline: concrete levers that can reduce its median successful duration, with the reasoning behind each and the place to apply the change. Levers marked with a template reference should be edited at the template scope so every consumer inherits the fix.',{after:8});
    _pbPipes.forEach(function(p,idx){
      var pname=p.pipelineName||p.pipeline||p.name||'(unnamed)';
      var scope=(p.org?p.org+' / ':'')+(p.project||'');
      var recs=arr(p.recommendations).filter(function(rc){return rc&&rc.applicable!==false;}).slice(0,6);
      if(!recs.length) return;
      r.ensure(220);
      r.subheading((idx+1)+'. '+pname+(scope?' \u00b7 '+scope:''),12,60);
      var _pipelineHref=p.pipeline_link||p.link||'';
      if(_pipelineHref)r.linkText('Open pipeline in Harness',_pipelineHref,{size:8.8,leading:12,after:4});
      if(p.evidence_link)r.linkText('Open measured CI execution',p.evidence_link,{size:8.8,leading:12,after:4});
      var evList=[];
      evList.push('Measured CI p95: '+ms(p.p95_ms||p.p95Ms));
      if(p.p50_ms||p.p50Ms) evList.push('p50: '+ms(p.p50_ms||p.p50Ms));
      if(p.total||p.ci_measured_runs) evList.push(nfmt(p.ci_measured_runs||p.measured_runs)+' measured / '+nfmt(p.total||p.total_runs)+' total runs');
      var dom=obj(p.dominant_ci_stage);
      if(dom.name) evList.push('bottleneck stage: '+dom.name+(dom.p95_ms?' ('+ms(dom.p95_ms)+')':''));
      r.para(evList.join(' \u00b7 '),{size:9.2,leading:13,after:4,color:r.t.muted});
      recs.forEach(function(rc,ri){
        var saved=rc.estimated_p95_savings_ms?(' \u2013 saves '+ms(rc.estimated_p95_savings_ms)):'';
        var lever=String(rc.lever||rc.id||'').replace(/_/g,' ');
        var where=rc.template_ref?('Template '+String(rc.template_ref).split('/').pop()):(rc.stage_name?('Stage: '+rc.stage_name):'Pipeline');
        r.callout((ri+1)+'. '+lever+saved,'Why: '+(rc.why||'Measured configuration evidence identified this lever.')+' How: '+(rc.how||'Review the linked pipeline configuration.')+' Edit: '+where,'note');
        if(rc.template_link)r.linkText('Open template in Harness',rc.template_link,{size:8.8,leading:12,after:5});
      });
    });
  }
  // Shared templates \u2014 one template edit fixes many pipelines. Emitted only when the analyzer
  // pooled multiple pipelines onto the same template so it is genuinely a leverage point.
  var _sharedTpls=arr(b.slowest_templates).filter(function(t){return t&&arr(t.recommendations||t.consumers).length;});
  if(_sharedTpls.length){
    r.subheading('Shared templates driving CI slowness',14,80);
    r.para('These templates are consumed by multiple slow pipelines above. Editing the template once propagates the speedup to every consumer.',{after:6});
    var _tRows=_sharedTpls.slice(0,10).map(function(t){
      var name=t.name||t.ref||t.identifier||'(template)';
      var consumers=arr(t.consumers).length;
      var savings=num(t.total_savings_ms,0);
      var levers=arr(t.recs||t.recommendations).map(function(rc){return String(rc.lever||rc.id||'').replace(/_/g,' ');}).slice(0,4).join(', ');
      return [clamp(name,42), nfmt(consumers), savings?ms(savings):'\u2014', clamp(levers||'\u2014',110),t.link||''];
    });
    r.table(['TEMPLATE','SLOW CONSUMERS','TOTAL P95 SAVING','LEVERS'],_tRows,[140,80,90,166,0],{size:7.4,leading:10.2,urlMap:{0:4}});
  }
  r.subheading('Combined action plan',13,80);r.para('Recovery actions are ranked on build time recovered. Each action names the pipelines it applies to, and lists the per-pipeline YAML evidence (build tool, language, framework, disabled toggles, dind, matrix presence) so the reader can verify applicability without opening the pipeline.');
  // v6.3.5: mirror the UI's numbered plan actions here. The UI renderer stashes a serialisable
  // snapshot on `bp.plan_actions`. If it is missing (older payload or PDF regenerated before UI
  // render), fall back to the previous stub so the section still closes cleanly.
  var _planActs=arr(b.plan_actions);
  if(_planActs.length){
    var _fmtEvPdf=function(ev, levId){
      if(!ev) return '';
      var parts=[];
      if(levId==='cache_intel'){
        if(ev.build_tool) parts.push('build tool '+ev.build_tool);
        if(ev.stage_count) parts.push(ev.stage_count+' CI stage'+(ev.stage_count>1?'s':''));
      } else if(levId==='cache_intel_disabled'){
        if(ev.caching_disabled_stages) parts.push(ev.caching_disabled_stages+' stage(s) caching:false');
        if(ev.caching_enabled_stages)  parts.push(ev.caching_enabled_stages+' already on');
        if(ev.build_tool) parts.push(ev.build_tool);
      } else if(levId==='test_intel'){
        if(ev.language) parts.push('language '+ev.language);
        if(ev.test_framework) parts.push('framework '+ev.test_framework);
        if(ev.test_steps) parts.push(ev.test_steps+' test step(s)');
      } else if(levId==='test_intel_disabled'){
        if(ev.ti_disabled_steps) parts.push(ev.ti_disabled_steps+' step(s) intelligenceMode:false');
        if(ev.ti_enabled_steps)  parts.push(ev.ti_enabled_steps+' already on');
      } else if(levId==='test_intel_na_fw'||levId==='test_intel_na_lang'||levId==='test_intel_na_e2e'||levId==='test_intel_na_runner'){
        if(ev.language) parts.push('lang '+ev.language);
        if(ev.test_framework) parts.push('fw '+ev.test_framework);
      } else if(levId==='build_intel'||levId==='build_intel_na'){
        if(ev.build_tool) parts.push('build tool '+ev.build_tool);
      } else if(/dind/i.test(levId||'')){
        if(ev.has_dind) parts.push('uses docker:dind');
      } else if(/parallel|matrix/i.test(levId||'')){
        if(ev.stage_count) parts.push(ev.stage_count+' CI stage'+(ev.stage_count>1?'s':''));
        if(ev.run_steps)   parts.push(ev.run_steps+' run step(s)');
      } else if(levId==='stage_optimize_ci'||levId==='cd_review_deploy_strategy'||levId==='sto_review_scanner_config'||levId==='iacm_enable_workspace_caching'){
        if(ev.bottleneck_stage_name){
          parts.push('bottleneck '+ev.bottleneck_stage_name+(ev.bottleneck_stage_p50_ms?(' ('+ms(ev.bottleneck_stage_p50_ms)+' median)'):''));
        }
        if(ev.build_tool) parts.push('build '+ev.build_tool);
        if(ev.language) parts.push('lang '+ev.language);
        if(ev.test_framework) parts.push('fw '+ev.test_framework);
        if(ev.has_dind) parts.push('docker:dind present');
        if(!ev.has_cache_intelligence && ev.build_tool) parts.push('no Cache Intelligence');
        if(!ev.has_test_intelligence && ev.test_framework) parts.push('no Test Intelligence');
        if(!ev.has_matrix && ((ev.run_steps||0)>3 || (ev.test_steps||0)>1)) parts.push('no matrix/parallel');
        if(!parts.length && ev.p50_ms) parts.push(ms(ev.p50_ms)+' median CI');
      } else {
        if(ev.bottleneck_stage_name) parts.push('bottleneck '+ev.bottleneck_stage_name);
        if(ev.build_tool) parts.push(ev.build_tool);
        if(ev.language) parts.push(ev.language);
        if(ev.test_framework) parts.push(ev.test_framework);
      }
      return parts.length?(' \u00b7 '+parts.join(' \u00b7 ')):'';
    };
    var _priCount=num(b.plan_actions_priority_count,Math.min(12,_planActs.length));
    var _priImpact=num(b.plan_actions_priority_impact_ms,0);
    r.para('Priority: the first '+_priCount+' action(s) account for '+ms(_priImpact)+' of total recoverable CI time. The remaining actions keep the same format below the break.',{after:6,color:r.t.muted,size:9.4,leading:13});
    _planActs.forEach(function(a){
      r.ensure(120);
      var _saveTxt=a.ceiling?(' \u2013 up to '+ms(a.impact_ms)+' measured'):(a.impact_ms?(' \u2013 recovers ~'+ms(a.impact_ms)):'');
      var _consN=a.consumer_count||arr(a.consumers).length;
      var _title='#'+a.n+' '+a.title+(_consN>1?(' \u00b7 '+_consN+' pipelines'):'')+_saveTxt;
      var _whyPlain=String(a.why||'').replace(/<[^>]+>/g,'').slice(0,600);
      var _howPlain=String(a.how||'').replace(/<[^>]+>/g,'').slice(0,600);
      var _body=(_whyPlain?('Why: '+_whyPlain+' '):'')+(_howPlain?('How: '+_howPlain):'');
      r.callout(_title,_body||'See the per-pipeline levers above for the specific edit.','note');
      var _cs=arr(a.consumers).slice(0,15);
      if(_cs.length){
        var _rows=_cs.slice().sort(function(x,y){return num(y.savings_ms)-num(x.savings_ms);}).map(function(c){
          var _scope=(c.org||'?')+'/'+(c.project||'?');
          var _saveCell=c.savings_ms?ms(c.savings_ms):(c.init_ms?ms(c.init_ms):'\u2014');
          return [clamp(c.name||'(unnamed)',44), clamp(_scope,32), clamp(_fmtEvPdf(c.evidence,a.lever_id).replace(/^ \u00b7 /,'')||(c.stage?('stage: '+c.stage):'\u2014'),120), _saveCell, c.link||''];
        });
        var _hdr=a.ceiling?['PIPELINE','SCOPE','YAML EVIDENCE / STAGE','INIT']:['PIPELINE','SCOPE','YAML EVIDENCE','SAVES ~'];
        r.table(_hdr,_rows,[140,80,190,60,0],{size:7.2,leading:10,urlMap:{0:4}});
        if(a.consumer_count>_cs.length){
          r.note((a.consumer_count-_cs.length)+' additional pipelines share this action; open the extension for the full list.');
        }
      }
    });
  } else {
    r.callout('Evidence retention','Per-pipeline levers, applicable template edits and member identifiers remain in the source evidence archive. This section substantiates the existing R1–R5 sequence and does not introduce another priority list.','note');
  }
}
function section6(r){
  var m=r.m,F=m.F.filter(function(f){return /security|compliance|access|approval|policy|verification|freeze/i.test((f.category||'')+' '+titleOf(f));});
  var access=obj(m.D.access_governance),inv=obj(access.inventory);
  r.section('6','Controls between a change and production traffic: credentials, approvals, verification, policy, freeze windows and access scope.');
  var criticalSecurity=F.filter(function(f){return f.severity==='critical'&&String(f.category||'').toLowerCase()==='security';});
  r.callout('Assessment',criticalSecurity.length===1?'The account has '+m.sev.critical+' critical findings account-wide. Credentials embedded in pipeline definitions are the only critical security finding.':'The account has '+m.sev.critical+' critical findings account-wide; security severity is stated from the current findings population.','critical');
  r.subheading('Control findings',18,150);r.para('Severity in this section describes security and governance consequence. Efficiency-model labels in section 7 use a different scale and are not comparable.');
  r.exhibit('Security, approval and governance findings');r.table(['SEVERITY','FINDING','AFFECTED','UNIT COST'],F.slice(0,16).map(function(f){return [String(f.severity||'low').toUpperCase(),titleOf(f),nfmt(findingCount(f)),effort(f)?'~'+nfmt(effort(f))+'h':'—'];}),[70,280,65,69],{size:7,leading:9});
  r.subheading('Control inventory',18,120);r.para('Controls that could not be observed through APIs available to the scan are classified as not measurable, not as absent.');
  if(Object.keys(inv).length){
    r.exhibit('Access-control inventory');
    r.metrics([
      {value:nfmt(arr(inv.user_groups).length),label:'User groups',note:'readable in scan scope'},
      {value:nfmt(arr(inv.role_assignments).length),label:'Role assignments',note:'bindings inspected'},
      {value:nfmt(arr(inv.roles).length),label:'Roles',note:'definitions inspected'},
      {value:nfmt(arr(inv.service_accounts).length),label:'Service accounts',note:'machine identities'}
    ]);
  }else{
    r.callout('Not measurable','Access-control inventory was not available to this scan. No absence is inferred from an unavailable collector.','warning');
  }
  var threat=obj(m.D.insiderThreat);
  function linkExhibit(title,items,cap){
    var seen={},rows=[];
    items.forEach(function(it){
      if(!it||typeof it.url!=='string'||!/^https?:\/\//i.test(it.url))return;
      var k=it.source+'|'+it.url;if(seen[k])return;seen[k]=1;
      rows.push([clamp(it.source,60),clamp(it.label||it.url,70),it.url,it.url]);
    });
    if(!rows.length)return;
    r.exhibit(title);
    r.table(['FINDING','PIPELINE / TEMPLATE','URL'],rows.slice(0,cap||30),[130,150,204,0],{size:6.4,leading:8.4,urlMap:{1:3,2:3}});
  }
  var threatPaths=arr(threat.paths).filter(function(p){
    var g=String(p&&p.grade||'').toLowerCase();
    return g==='confirmed'||g==='elevated'||g==='potential';
  });
  if(threatPaths.length){
    r.subheading('Insider threat / secret exposure modelling',18,170);
    r.para('Non-scoring capability review under Access & Secrets. Only confirmed / elevated / potential paths for this account are listed (not observed / not measurable / insufficient evidence omitted). Secret values are never fetched.');
    r.metrics([
      {value:nfmt(threat.secrets||0),label:'Secret metadata',note:'identifiers only'},
      {value:nfmt(threat.assignments||0),label:'RBAC records',note:'role metadata'},
      {value:nfmt(threat.entities||0),label:'YAML entities',note:'pipelines/templates'},
      {value:'0',label:'Secret values fetched',note:'hard invariant',color:r.t.good}
    ]);
    r.exhibit('Insider secret capability paths (account-applicable)');
    r.table(['THREAT PATH','GRADE','OBSERVED EVIDENCE','REMEDIATION'],threatPaths.slice(0,15).map(function(p){
      var findings=arr(p.findings).map(function(f){return (f.label?f.label+': ':'')+(f.detail||'');}).filter(Boolean).join(' · ');
      var fixes=arr(p.remediation).map(function(f){return (f.title?f.title+': ':'')+(f.detail||'');}).filter(Boolean).join(' · ');
      return [
        clamp(p.name||p.id||'',36),
        String(p.grade||'potential').toUpperCase(),
        clamp(findings||p.basis||'',92),
        clamp(fixes||'Review least-privilege bindings for this capability.',92)
      ];
    }),[100,58,170,156],{size:6.4,leading:8.4});
    var pathLinks=[];
    threatPaths.slice(0,15).forEach(function(p){arr(p.links).filter(Boolean).forEach(function(l){pathLinks.push({source:p.name||p.id||'',label:l.label,url:l.url});});});
    linkExhibit('Pipelines / templates behind the threat paths',pathLinks,40);
    r.callout('Boundary','This exhibit does not change the account score. Paths without account-applicable evidence are omitted from the table. Secret values are never fetched.','note');
  }else if(arr(threat.paths).length){
    r.subheading('Insider threat / secret exposure modelling',18,170);
    r.para('No confirmed, elevated, or potential insider-threat paths were identified in this account sample. Not observed / not measurable / insufficient evidence rows are omitted by design. Secret values are never fetched.');
    r.callout('Boundary','This exhibit does not change the account score. Secret values are never fetched.','note');
  }
  var consumption=obj(threat.secretConsumption);
  var sinks=arr(consumption.sinks);
  var ubs=obj(consumption.usagesBySink);
  var sharedSecrets=arr(consumption.sharedSecrets);
  var staleInUse=arr(consumption.staleInUse);
  var abuseBits=[];
  function sinkLen(key){return arr(ubs[key]).length||0;}
  if(sinkLen('mask_bypass'))abuseBits.push(sinkLen('mask_bypass')+' log-masking bypass');
  if(sinkLen('hardcoded_credential'))abuseBits.push(sinkLen('hardcoded_credential')+' hardcoded credential');
  if(sinkLen('runtime_secret_selector'))abuseBits.push(sinkLen('runtime_secret_selector')+' executor-chosen secret');
  if(sinkLen('output_persist'))abuseBits.push(sinkLen('output_persist')+' persisted to output/file');
  if(sinkLen('cross_scope_ref'))abuseBits.push(sinkLen('cross_scope_ref')+' cross-scope reference');
  if(sharedSecrets.length)abuseBits.push(sharedSecrets.length+' shared across 3+ projects');
  if(staleInUse.length)abuseBits.push(staleInUse.length+' unrotated (365d+) in use');
  if(sinks.length||Number(consumption.usageCount||0)>0||arr(threat.paths).length||abuseBits.length){
    r.subheading('Secret consumption & abuse',18,170);
    r.para('How sampled pipelines/templates consume secrets (getValue, secretRef/tokenRef, typed Secret) and where that consumption is abusive — masking bypass, hardcoded literals, executor-chosen ids, output/file persist, cross-scope, shared blast radius, unrotated-in-use. Non-scoring. Distinct from the capability paths above. Secret values are never fetched.');
    if(abuseBits.length){
      r.callout('Abusive / high-risk secret usage',abuseBits.join(' · ')+'. These defeat masking, RBAC, scoping, or rotation — treat as exfiltration-capable and pair with the insider-threat paths above.','warning');
    }
    r.metrics([
      {value:nfmt(consumption.usageCount||0),label:'Secret refs',note:'YAML expressions/refs'},
      {value:nfmt(consumption.entitiesWithSecrets||0),label:'Entities with secrets',note:'pipelines/templates'},
      {value:nfmt(consumption.uniqueSecretIds||0),label:'Unique secret ids',note:'identifiers only'},
      {value:nfmt((obj(consumption.hygiene).high||0)+(obj(consumption.hygiene).elevated||0)),label:'High / elevated',note:'abuse + script/http sinks',color:r.t.warning}
    ]);
    if(sinks.length){
      r.exhibit('Consumption by sink class');
      r.table(['RISK','SINK','COUNT','EXAMPLES'],sinks.slice(0,14).map(function(s){
        return [
          String(s.risk||'info').toUpperCase(),
          clamp(s.label||s.sink||'',40),
          nfmt(s.count||0),
          clamp(arr(s.examples).join('; ')||'—',120)
        ];
      }),[58,120,40,266],{size:6.4,leading:8.4});
    }
    if(sharedSecrets.length){
      r.exhibit('Shared-credential blast radius');
      r.table(['SECRET ID','PROJECTS','CONSUMERS'],sharedSecrets.slice(0,12).map(function(s){
        return [clamp(s.ref||'',160),nfmt(s.projects||0),nfmt(s.consumers||0)];
      }),[300,90,94],{size:6.6,leading:8.4});
    }
    if(staleInUse.length){
      r.exhibit('Unrotated credentials still consumed');
      r.table(['SECRET ID','AGE (DAYS)','CONSUMERS','SCOPE'],staleInUse.slice(0,12).map(function(s){
        return [clamp(s.ref||'',200),nfmt(s.ageDays||0),nfmt(s.consumers||0),clamp(s.scope||'project',48)];
      }),[220,70,70,124],{size:6.6,leading:8.4});
    }
    var consLinks=[];
    sinks.slice(0,14).forEach(function(s){arr(s.links).filter(Boolean).forEach(function(l){consLinks.push({source:s.label||s.sink||'',label:l.label,url:l.url});});});
    sharedSecrets.slice(0,12).forEach(function(s){arr(s.links).filter(Boolean).forEach(function(l){consLinks.push({source:'Shared: '+(s.ref||''),label:l.label,url:l.url});});});
    staleInUse.slice(0,12).forEach(function(s){arr(s.links).filter(Boolean).forEach(function(l){consLinks.push({source:'Unrotated: '+(s.ref||''),label:l.label,url:l.url});});});
    linkExhibit('Pipelines / templates consuming these secrets',consLinks,40);
    r.callout('Boundary','Secret consumption & abuse does not change the account score. Connector credential refs and typed Secret variables are expected patterns (info). High/elevated sinks and shared/stale secrets warrant remediation. Secret values are never fetched.','note');
  }
}
function section7(r){
  var m=r.m,d=obj(m.D.delegate_analysis||m.D.delegate_fleet),rows=arr(d.rows),idle=arr(m.D.idle_empty_projects),eff=arr(m.D.efficiency_analysis&&m.D.efficiency_analysis.findings);
  r.section('7','Delegate capacity, currency and dormant inventory. This section records contradictions rather than silently selecting a preferred figure.');
  r.exhibit('Delegate fleet summary');r.metrics([{value:nfmt(d.total||rows.length),label:'Delegates',note:'inventory rows'},{value:nfmt(d.connected||0)+' / '+nfmt(d.disconnected||0),label:'Connected / disconnected',note:'health view'},{value:nfmt(d.expired||d.expired_count||0),label:'Expired versions',note:'support posture',color:r.t.warning},{value:nfmt(d.auto_upgrade_disabled||0),label:'Auto-upgrade disabled',note:'fleet posture'}]);
  r.subheading('Capacity and dormant inventory',18,150);r.para('Fleet health and project activity are interpreted together to separate execution-capacity risk from dormant account inventory.');
  if(idle.length){r.exhibit('Idle and empty projects');r.table(['PROJECT','ORG','STATUS','LAST EXECUTION'],idle.slice(0,12).map(function(x){return [x.name||x.project||x.id,x.org||'',x.status||x.kind||'',isoDate(x.lastExecutionTs||x.last_ts)];}),[180,70,80,154],{size:7});}
  if(eff.length){r.exhibit('Efficiency priority model');r.table(['SEVERITY','FINDING','ITEMS'],eff.slice(0,20).map(function(f){return [String(f.severity||'').toUpperCase(),titleOf(f),nfmt(findingCount(f))];}),[70,334,80],{size:7});r.note('Critical labels here reproduce the specialised efficiency-priority model and are not comparable with security severity in section 6.');}
}
var PDF_STEP_STAGE={Deployment:'Deploy',CI:'Build',Custom:'Custom',Approval:'Approval',SecurityTests:'Security',IACM:'IaCM'};
function pdfStageLabel(x){return PDF_STEP_STAGE[x]||x||'\u2014';}
function pdfStepAdvice(st,natives){
  var n=arr(natives).filter(function(x){return x.key===st.native;})[0];
  if(st.cat==='native'&&n)return n.native;
  if(st.cat==='nativeElsewhere'&&n)return n.native+' (needs a '+arr(n.stages).map(pdfStageLabel).join(' / ')+' stage)';
  if(st.cat==='tests')return 'Keep as Run step (Run Tests optional)';
  if(st.cat==='build')return 'Keep as Run step';
  if(st.cat==='expression')return 'Expression script, not inspected';
  if(st.cat==='empty')return 'Empty script';
  return 'No native step';
}
function scriptedStepsPdf(r,cd,L){
  var cat=obj(L.categories),keep=num(cat.build)+num(cat.tests);
  r.exhibit('Scripted steps with a native alternative');
  r.para(nfmt(L.replaceable)+' of '+nfmt(L.stepsInspected)+' scripted steps (Shell Script and Run) in '+nfmt(L.pipelinesWithReplaceable)+' pipeline'+(L.pipelinesWithReplaceable===1?'':'s')+' do something a native Harness step already does'+(num(cat.nativeElsewhere)?' ('+nfmt(cat.native)+' can switch in place, '+nfmt(cat.nativeElsewhere)+' need a different stage type)':'')+'.'+(keep?' '+nfmt(keep)+(keep===1?' is a build or test command':' are build or test commands')+', which is what a Run step is for.':'')+(num(cat.custom)?' '+nfmt(cat.custom)+(num(cat.custom)===1?' is custom logic':' are custom logic')+' with no native step.':''));
  r.metrics([
    {value:nfmt(L.replaceable),label:'Native step available',note:'of '+nfmt(L.stepsInspected)+' scripted steps'},
    {value:nfmt(L.pipelinesWithReplaceable),label:'Pipelines to convert',note:'of '+nfmt(L.pipelinesWithScripts)+' with scripted steps'},
    {value:nfmt(keep),label:'Build or test commands',note:'belong in a Run step'},
    {value:L.replaceable?(num(L.effortHoursLow)+'\u2013'+num(L.effortHoursHigh)+' h'):'\u2014',label:'Est. conversion effort',note:'0.5\u20131 h per matched step'}
  ]);
  var natives=arr(L.natives);
  if(natives.length){
    r.table(['NATIVE STEP','REPLACES SCRIPTS THAT RUN','STEPS','PIPELINES','EXAMPLE'],natives.slice(0,11).map(function(n){
      var ex=arr(n.examples)[0];
      return [clamp(n.native,44),clamp(n.does,40),nfmt(n.steps)+(n.elsewhere?' ('+nfmt(n.elsewhere)+' other stage)':''),nfmt(n.pipelines),ex?clamp(txt(ex.pipeline||'?')+' \u203a '+txt(ex.step||'step'),44):'\u2014'];
    }),[120,110,52,48,154],{size:6.4,leading:8.4});
  }
  var pipes=arr(L.pipelines);
  if(pipes.length){
    r.table(['PIPELINE','PROJECT','SCRIPT STEPS','NATIVE AVAILABLE','NATIVE STEPS','RUNS'],pipes.slice(0,12).map(function(p){
      var names=arr(p.natives).map(function(k){var n=natives.filter(function(x){return x.key===k;})[0];return n?String(n.native||k).replace(/ step(s)?( \(.*\))?$/,''):k;}).join(', ');
      return [clamp(p.name,30),clamp((p.org?p.org+' / ':'')+p.project,26),nfmt(p.scripted),nfmt(p.replaceable),clamp(names||'\u2014',44),num(p.runsInWindow)>0?nfmt(p.runsInWindow):'\u2014'];
    }),[100,88,52,58,146,40],{size:6.3});
    var detail=[];
    pipes.forEach(function(p){arr(p.steps).forEach(function(st){if((st.cat==='native'||st.cat==='nativeElsewhere')&&detail.length<16)detail.push([clamp(txt(p.name||p.id||'?')+' \u203a '+(st.name||'step'),46),pdfStageLabel(st.stage),clamp(st.command||'\u2014',46),clamp(pdfStepAdvice(st,natives),52)]);});});
    if(detail.length){
      r.table(['PIPELINE \u203a STEP','STAGE','SCRIPT RUNS','USE INSTEAD'],detail,[140,44,150,150],{size:6.2});
    }
  }
  var b=obj(cd.basis);
  r.note('Each Shell Script and Run step\u2019s inline script in '+nfmt(L.pipelinesInspected)+' deep-scanned pipeline definition(s) is matched against commands a native step performs. Scripts loaded from files or the file store, and steps inside step templates, are not inspected'+(num(L.stepsNotInspected)?'; '+nfmt(L.stepsNotInspected)+' step(s) beyond the per-pipeline limit were counted but not classified':'')+'. Pipelines are ranked by matched steps \u00d7 runs'+(b.windowDays?' in the last '+b.windowDays+' days':'')+'. A match means a native step exists for that job; custom flags still need a check before converting.');
}
var OPT_MODE_PDF={'new':'Saved as new pipeline','update':'Updated in place','new-version':'Saved as new template version','update-version':'Updated template version in place'};
function optimizeChangesPdf(r,changes){
  var rows=arr(changes).filter(function(c){return c&&c.identifier&&c.at;});
  if(!rows.length)return;
  var updated=rows.filter(function(c){return c.mode==='update'||c.mode==='update-version';}).length;
  var created=rows.length-updated;
  var restored=rows.filter(function(c){return c.restoredAt;}).length;
  var mismatch=rows.filter(function(c){return !c.readbackMatched;}).length;
  r.exhibit('Changes made through Optimize in this session');
  r.para(nfmt(rows.length)+' change'+(rows.length===1?' was':'s were')+' written to Harness from Onboarding and Optimize after this scan: '+nfmt(created)+' new, '+nfmt(updated)+' updated in place'+(restored?', '+nfmt(restored)+' later restored':'')+'. Each was checked on the merged YAML before it was written and read back afterwards. The scores and findings in this report were measured before these changes and have not been recalculated.');
  r.table(['WHEN (UTC)','ITEM','PROJECT','ACTION','FIXES APPLIED','READ-BACK'],rows.slice(0,20).map(function(c){
    var when=txt(c.at).replace('T',' ').slice(0,16);
    var item=clamp(c.name||c.identifier,26)+(c.writtenIdentifier&&c.writtenIdentifier!==c.identifier?' \u2192 '+clamp(c.writtenIdentifier,22):'')+(c.version?' '+clamp(c.version,12):'');
    var fixes=arr(c.fixes).length?clamp(arr(c.fixes).join('; '),48):'\u2014';
    var rb=c.restoredAt?'Restored '+txt(c.restoredAt).slice(0,10):(c.readbackMatched?'Matched':'Differs; review');
    return [when,item,clamp((c.org?c.org+' / ':'')+txt(c.project||'\u2014'),22),clamp(OPT_MODE_PDF[c.mode]||c.mode,30),fixes,rb];
  }),[62,112,80,86,110,54],{size:6.2});
  if(mismatch)r.callout('Review needed',nfmt(mismatch)+' item(s) were stored but Harness returned YAML that is not identical to what was written. Open them in Harness and review.','warning');
  if(rows.length>20)r.note('Showing the 20 most recent of '+nfmt(rows.length)+' changes.');
  r.note('This list holds item names, timestamps and the titles of the fixes applied. It does not contain pipeline YAML or secret values, and it covers this browser session only.');
}
function section8(r){
  var m=r.m,F=m.F.filter(function(f){return /architect|template|duplicate|clone|sprawl|consolidat|shell|hard.?cod/i.test((f.category||'')+' '+titleOf(f));});
  r.section('8','Pipeline duplication, template reuse and structural standardisation. Findings are rolled up by pattern rather than repeated per member.');
  r.exhibit('Estate composition');r.metrics([{value:nfmt(m.D.pipeline_count),label:'Pipelines',note:nfmt(m.scope.yamlScanned||m.D.fetchStats&&m.D.fetchStats.yamls_fetched)+' definitions analysed'},{value:nfmt(m.D.template_count),label:'Templates',note:'all visible scopes'},{value:nfmt(F.length),label:'Architecture findings',note:nfmt(sum(F,findingCount))+' affected resources'},{value:nfmt(F.filter(function(f){return /duplicate|clone/i.test(titleOf(f));}).length),label:'Duplication patterns',note:'rolled-up findings'}]);
  (function(){
    var _cd=obj(m.D.conversion_dora),_c=obj(_cd.conversion);
    if(!num(_c.scannedPipelines)) return;
    if(_c.stepLevel) return scriptedStepsPdf(r,_cd,_c.stepLevel);
    r.exhibit('Scripted steps with a native alternative');
    r.metrics([
      {value:(_c.scriptedSharePct==null?'—':_c.scriptedSharePct+'%'),label:'Steps scripted',note:nfmt(obj(_c.steps).scripted)+' scripted · '+nfmt(obj(_c.steps).nativeCd)+' native CD'},
      {value:nfmt(arr(_c.patternGroups).filter(function(g){return g&&g.key!=='unknown';}).length),label:'Evidence-backed patterns',note:nfmt(_c.scriptedHeavy)+' scripted-heavy · '+nfmt(_c.mixed)+' mixed'},
      {value:nfmt(_c.replaceableSteps),label:'Replaceable steps',note:'evidence-backed patterns only'},
      {value:(num(_c.effortHoursLow)||0)+'–'+(num(_c.effortHoursHigh)||0)+' h',label:'Est. effort (evidence only)',note:nfmt(_c.unknownScriptedSteps)+' unknown-pattern step(s) not estimated'}
    ]);
    var _groups=arr(_c.patternGroups);
    if(_groups.length){
      r.table(['PATTERN GROUP','PIPELINES','SCRIPTED STEPS','NATIVE ALTERNATIVE'],_groups.slice(0,10).map(function(g){
        return [clamp(g.label,36),nfmt(g.pipelines),nfmt(g.scriptedSteps),clamp(g.alternative,40)];
      }),[140,60,70,214],{size:6.5});
    }
    var _mix=arr(_c.commandMix);
    if(_mix.length){
      r.table(['COMMAND','USES','PIPELINES','USUALLY MAPS TO'],_mix.slice(0,12).map(function(m){
        return [clamp(m.verb,28),nfmt(m.count),nfmt(m.pipelines),clamp(m.hint||'no known native equivalent',52)];
      }),[110,50,60,264],{size:6.5});
      if(num(_c.commandGlue)) r.note('What the inline scripts actually run. '+nfmt(_c.commandGlue)+' shell-glue lines (echo, set, cd, cp, rm and similar) are not listed.');
    }
    var _rows=arr(_c.topPipelines);
    if(_rows.length){
      r.table(['PIPELINE','PROJECT','SCRIPTED','PATTERNS','RUNS','CLASS'],_rows.slice(0,12).map(function(p){
        var klass=p.class==='scripted'?'Scripted-heavy':p.class==='native'?'Native-primary':p.class==='mixed'?'Mixed':'Unknown';
        var pats=arr(p.patterns).length?arr(p.patterns).join(', '):(arr(p.verbs).length?arr(p.verbs).map(function(v){return txt(v.verb)+' x'+nfmt(v.count);}).join(', '):(p.scripted>0?'unknown':'—'));
        return [clamp(p.name,30),clamp((p.org?p.org+' / ':'')+p.project,22),nfmt(p.scripted),clamp(pats,28),num(p.runsInWindow)>0?nfmt(p.runsInWindow):'—',klass];
      }),[110,90,48,90,40,70],{size:6.3});
    }
    r.note(conversionDoraBasisText(_cd)+' Effort is estimated only for evidence-backed inline patterns (0.5–1 h per step). Unknown-pattern scripts are listed but not estimated. Ranking uses scripted steps × runs in window when runs exist.');
  })();
  r.subheading('Standardisation patterns',18,150);r.para('Patterns are grouped by the reusable control point that can remove repeat work. Full member lists remain lookup evidence rather than management narrative.');
  r.exhibit('Architecture and standardisation findings');r.table(['SEVERITY','PATTERN','INSTANCES','REMEDIATION'],F.slice(0,18).map(function(f){return [String(f.severity||'low').toUpperCase(),titleOf(f),nfmt(findingCount(f)),clamp(f.fix||f.recommendation||'Standardise through reusable definitions',65)];}),[64,205,60,155],{size:6.8,leading:8.8});
  r.subheading('Template leverage',18,80);r.para('Account- and organisation-scoped templates provide the highest propagation leverage where multiple teams share the same control. Project-local variation remains appropriate where runtime, risk or ownership genuinely differs.');
  r.callout('Interpretation','Standardisation should follow verified repetition. Similar names alone are not sufficient evidence of duplicated logic; structural findings and source definitions remain authoritative.','note');
  optimizeChangesPdf(r,r.m.D.optimize_changes);
}
function section9(r){
  var tm=obj(r.m.D.team_maturity),teams=arr(tm.teams||tm.rows||r.m.D.team_rows);
  var totals=obj(tm.totals);
  function teamEvidence(x){
    var t=obj(x.telemetry);
    return nfmt(t.pipelines)+' YAML pipeline(s) \u00b7 '+nfmt(t.executions)+' execution(s)';
  }
  function teamAction(x){
    var acts=arr(x.priority_actions);
    if(!acts.length)return x.action_status==='No material gap observed'?'No sub-80 control gap observed in analyzed evidence.':'Insufficient org-attributed evidence for a recommendation.';
    return acts.slice(0,2).map(function(a){
      var ev=num(a.total)>0?(nfmt(a.passed)+' of '+nfmt(a.total)+' meet check; '+nfmt(a.gap_count)+' gap(s)'):(nfmt(a.evidence_n)+' observations');
      return (a.label||a.id)+': '+ev;
    }).join(' | ');
  }
  r.section('9','Org-level enablement and ownership evidence. This is an action map, not a team ranking; missing module evidence is never replaced with an account-average score.');
  r.exhibit('Assessment coverage');
  r.metrics([
    {value:nfmt(teams.length),label:'Org profiles',note:(totals.orgs_total?(totals.orgs_scored||teams.length)+' of '+totals.orgs_total+' orgs':'visible organisations')},
    {value:nfmt(totals.teams_needing_action),label:'With verified opportunities',note:'observed controls below 80%',color:r.t.warning},
    {value:nfmt(totals.pipelines_analyzed),label:'YAML pipelines analyzed',note:totals.pipeline_population_complete?'complete discovered population':'bounded configuration population'},
    {value:nfmt(totals.fragile_shared_resources),label:'Fragile shared resources',note:'single-owner cross-org dependencies',color:totals.fragile_shared_resources?r.t.critical:r.t.good}
  ]);
  r.subheading('Priority actions by org',18,150);
  r.para('Each row reports only evidence attributable to that Harness org. Success is the observed terminal execution rate; configuration gaps retain their pipeline denominators. “No material gap observed” is limited to analyzed evidence and does not certify unscanned resources.');
  if(teams.length){
    r.exhibit('Org evidence profiles');
    r.table(
      ['ORG','STATUS','EVIDENCE','EXECUTION STATUS','PRIORITY ACTIONS'],
      teams.slice(0,24).map(function(x){
        var t=obj(x.telemetry);
        return [
          txt(x.team||x.name||x.org||''),
          x.action_status||'Insufficient evidence',
          clamp(teamEvidence(x),54),
          x.execution_success_pct==null?'\u2014':(x.execution_success_pct+'% success \u00b7 '+nfmt(t.execution_failed)+' failed'),
          clamp(teamAction(x),92)
        ];
      }),
      [70,74,100,86,144],
      {size:6.8,leading:8.7}
    );
  }
}
function usageBasisText(L){
  var b=obj(L.basis),caveat='';
  if(b.capHit)caveat=' (run cap reached; counts are lower bounds)';
  else if(b.budgetHit)caveat=' (time budget reached; counts are lower bounds)';
  else if(b.complete===false)caveat=' (not every project fully paged; counts are lower bounds)';
  return 'Advisor sample: '+nfmt(b.executions)+' execution summaries'+(b.windowDays?' from the last '+b.windowDays+' days':'')+caveat+'. Computed from the executions and pipeline definitions this scan already retrieved; not the Harness Usage Analytics dashboards.';
}
function conversionDoraBasisText(L){
  var b=obj(L.basis),caveat='';
  if(b.capHit||b.budgetHit||b.complete===false)caveat=' (collection truncated; counts are lower bounds)';
  return 'Advisor sample: '+nfmt(b.yamlPipelines)+' deep-scanned pipeline definition(s) and '+nfmt(b.executions)+
    ' execution summaries'+(b.windowDays?' from the last '+b.windowDays+' days':'')+caveat+
    '. Duration = queued→completed (not commit-to-prod lead time).';
}
function pdfCdStageCompanionNote(m){
  var pop=obj(obj(m.D.conversion_dora).cdPopulation||m.D.cd_population);
  if(!(num(pop.stageOnly)>0)) return '';
  return ' CD primary-module row is tagged runs only; '+nfmt(pop.stageOnly)+
    ' additional run(s) executed a Deployment stage (see Delivery metrics exhibit and section 5 Slow CD).';
}
function usageMixRows(side,basis){return arr(side).map(function(x){return [clamp(x.name,44),nfmt(x.count),x.pct+'%',basis];});}
function usageDur(v){
  v=num(v);if(v<=0)return '—';
  var sec=v/1000;
  if(sec<1)return Math.round(v)+' ms';
  if(sec<60)return (sec<10?sec.toFixed(1):Math.round(sec))+' s';
  var mn=Math.floor(sec/60),rs=Math.round(sec-mn*60);
  if(mn<60)return mn+' m '+(rs<10?'0':'')+rs+' s';
  var h=Math.floor(mn/60);return h+' h '+(mn-h*60)+' m';
}
function usageLensSection(r){
  var L=obj(r.m.D.usage_lens);
  if(L.version==null)return;
  var ci=obj(L.ci),cd=obj(L.cd),sto=obj(L.sto),any=false;
  var ciOn=num(ci.builds)>0,cdOn=num(cd.deployments)>0,stoOn=num(sto.scanPipelines)>0;
  if(!ciOn&&!cdOn&&!stoOn)return;
  r.subheading('Usage view (Advisor sample)',18,220);
  r.para(usageBasisText(L));
  if(ciOn){
    r.exhibit('CI usage');
    r.metrics([
      {value:nfmt(ci.builds),label:'CI builds',note:nfmt(ci.pipelineCount)+' pipelines'},
      {value:usageDur(ci.meanMs),label:'Mean build time',note:nfmt(ci.durationSamples)+' timed runs'},
      {value:usageDur(ci.p90Ms),label:'Build time p90',note:'nearest rank'},
      {value:usageDur(ci.p50Ms),label:'Build time p50',note:'completed runs'}
    ]);
    if(arr(ci.pipelines).length){
      r.exhibit('CI builds by pipeline');
      r.table(['PIPELINE','PROJECT','BUILDS','SUCCESS','AVG','P90'],arr(ci.pipelines).slice(0,10).map(function(p){
        return [clamp(p.name,34),clamp((p.org?p.org+' / ':'')+p.project,26),nfmt(p.builds),p.successPct==null?'—':p.successPct+'%',usageDur(p.avgMs),usageDur(p.p90Ms)];
      }),[150,112,48,52,60,62],{size:7});
    }
    var repos=obj(ci.repos),repoCov=obj(repos.coverage);
    if(arr(repos.rows).length){
      r.exhibit('CI builds by repository');
      r.table(['REPOSITORY','BUILDS','SUCCESS'],arr(repos.rows).slice(0,10).map(function(x){return [clamp(x.repo,60),nfmt(x.builds),x.successPct==null?'—':x.successPct+'%'];}),[300,90,94],{size:7});
      r.note('Repository was present on '+nfmt(repoCov.withField)+' of '+nfmt(repoCov.total)+' builds ('+repoCov.pct+'%) in the execution summary; the remainder are not attributed.');
    }
    var infra=obj(ci.infra),os=obj(ci.os);
    var mix=usageMixRows(infra.runSide,'execution summary').concat(usageMixRows(infra.yamlSide,'pipeline YAML')).map(function(x){return ['Infrastructure'].concat(x);})
      .concat(usageMixRows(os.runSide,'execution summary').concat(usageMixRows(os.yamlSide,'pipeline YAML')).map(function(x){return ['Operating system'].concat(x);}));
    if(mix.length){
      r.exhibit('CI infrastructure and operating system');
      r.table(['DIMENSION','VALUE','BUILDS','SHARE','BASIS'],mix,[86,150,60,52,136],{size:7});
      r.note('Where a build did not carry the field, it is attributed from the pipeline definition and labelled "pipeline YAML". A pipeline targeting several operating systems counts once under each. Templated or runtime-input values are not resolved.');
    }
    any=true;
  }
  if(cdOn){
    var env=obj(cd.env),au=obj(cd.automation);
    r.exhibit('CD usage');
    r.metrics([
      {value:nfmt(cd.deployments),label:'Pipeline deployments',note:'sampled CD executions'},
      {value:nfmt(env.prod),label:'Production',note:nfmt(env.unknown)+' unclassified'},
      {value:nfmt(env.preprod),label:'Pre-production',note:'envType / moduleInfo / name'},
      {value:au.pct==null?'—':Math.round(au.pct)+'%',label:'Automated',note:nfmt(au.unknown)+' with no trigger'}
    ]);
    var _V=obj(r.m.D.velocity_analysis);
    if(_V.source==='native'&&numOpt(_V.native_total_deployments)!=null&&numOpt(_V.native_total_deployments)>=0){
      var _cfr=numOpt(_V.native_change_failure_rate);
      var _ss=_cfr!=null?Math.max(0,Math.min(100,Math.round(100-_cfr))):null;
      r.note('Stage deploys (Harness Deployments / Account Overview family): '+nfmt(num(_V.native_total_deployments))+
        (_ss!=null?' · stage success ~'+_ss+'%':'')+
        (_V.native_deploys_per_day!=null?' · '+_V.native_deploys_per_day+'/day':'')+
        '. Distinct from the pipeline deployment sample above — see section 4 dual-unit table.');
    }
    if(arr(au.byTrigger).length){
      r.exhibit('Deployments by trigger');
      r.table(['TRIGGER','DEPLOYMENTS','SHARE'],arr(au.byTrigger).slice(0,10).map(function(x){return [clamp(x.name,50),nfmt(x.count),x.pct+'%'];}),[280,110,94],{size:7});
      r.note('Manual means a person started the execution; every other trigger type counts as automated. Executions with no recorded trigger are excluded from the automated share.');
    }
    var dt=obj(cd.deploymentTypes);
    var dtRows=usageMixRows(dt.runSide,'execution summary').concat(usageMixRows(dt.yamlSide,'pipeline YAML'));
    if(num(dt.mixed))dtRows.push(['Several types in one pipeline',nfmt(dt.mixed),'','pipeline YAML']);
    if(num(dt.unresolved))dtRows.push(['Not resolvable (templated or no YAML)',nfmt(dt.unresolved),'','not measured']);
    if(dtRows.length){
      r.exhibit('Deployments by deployment type');
      r.table(['DEPLOYMENT TYPE','DEPLOYMENTS','SHARE','BASIS'],dtRows,[196,90,60,138],{size:7});
    }
    var go=obj(cd.gitops),goRun=obj(go.runSide),goYaml=obj(go.yamlSide);
    var goRows=[];
    if(num(goRun.yes)+num(goRun.no)){goRows.push(['GitOps',nfmt(goRun.yes),'execution summary']);goRows.push(['Non-GitOps',nfmt(goRun.no),'execution summary']);}
    if(num(goYaml.yes)+num(goYaml.no)){goRows.push(['GitOps',nfmt(goYaml.yes),'pipeline YAML']);goRows.push(['Non-GitOps',nfmt(goYaml.no),'pipeline YAML']);}
    if(num(go.unknown))goRows.push(['Unknown',nfmt(go.unknown),'not measured']);
    if(goRows.length){r.exhibit('GitOps and non-GitOps deployments');r.table(['TYPE','DEPLOYMENTS','BASIS'],goRows,[200,110,174],{size:7});}
    if(arr(cd.services).length){
      r.exhibit('Top services by deployments');
      r.table(['SERVICE','DEPLOYMENTS'],arr(cd.services).slice(0,10).map(function(x){return [clamp(x.name,70),nfmt(x.count)];}),[360,124],{size:7});
    }
    any=true;
  }
  if(stoOn){
    r.exhibit('Security testing usage');
    r.metrics([
      {value:nfmt(sto.scanPipelines),label:'Scan pipelines',note:'scan step in YAML'},
      {value:nfmt(sto.activeScanPipelines),label:'Ran in window',note:'of '+nfmt(sto.scanPipelines)},
      {value:nfmt(sto.scanRuns),label:'Scan-pipeline runs',note:'upper bound on scans'},
      {value:nfmt(arr(sto.byScanner).length),label:'Scanners identified',note:'from pipeline YAML'}
    ]);
    if(arr(sto.byScanner).length){
      r.exhibit('Runs by scanner');
      r.table(['SCANNER','PIPELINES','RAN','PIPELINE RUNS'],arr(sto.byScanner).slice(0,12).map(function(x){return [clamp(x.scanner,44),nfmt(x.pipelines),nfmt(x.activePipelines),nfmt(x.runs)];}),[210,90,74,110],{size:7});
      r.note('A pipeline with several scanners counts under each, so rows overlap. A run of a scan pipeline may skip the scan stage; these are upper bounds, not scan counts.');
    }
    if(arr(sto.byProject).length){
      r.exhibit('Scan adoption by project');
      r.table(['PROJECT','SCAN PIPELINES','RUNS','SCANNERS','LAST RUN'],arr(sto.byProject).slice(0,12).map(function(x){return [clamp((x.org?x.org+' / ':'')+x.project,44),nfmt(x.scanPipelines),nfmt(x.runs),nfmt(x.scanners),x.lastRunTs?new Date(x.lastRunTs).toISOString().slice(0,10):'—'];}),[196,84,60,64,80],{size:7});
    }
    r.note('Not measured by this scan: '+arr(sto.notMeasured).join('; ')+'.');
    any=true;
  }
  return any;
}
function section10(r){
  var m=r.m,ad=obj(m.D.module_adoption),mods=arr(ad.modules).filter(function(x){
    return isPaidLicense(x.license||x);
  }),dash=obj(m.D.module_dashboards);
  r.section('10','Entitlement measured against realised value. Execution volumes are owned by section 4; this section addresses capability adoption.');
  var observed=mods.filter(function(x){return num(x.adoption_pct)>0||num(x.executions_30d)>0||num(x.headlineCount)>0;}).length;
  r.exhibit('Module adoption summary');r.metrics([{value:nfmt(observed)+' of '+nfmt(mods.length),label:'Paid modules used',note:'observed capability evidence'},{value:nfmt(m.totalRuns),label:'Sampled executions',note:'see section 4'},{value:nfmt(m.D.template_count),label:'Templates',note:'all visible scopes'},{value:nfmt(m.scope.yamlScanned),label:'Definitions analysed',note:'structural evidence'}]);
  r.subheading('Capability adoption',18,150);r.para('Entitlement, detected use and sustained adoption are separate states. A licensed module with no observable activity is recorded as unrealised value, subject to scan visibility.');
  if(mods.length){
    // v6.3.8: add a RATIO column so two modules at "50%" but with different denominators
    // (2/4 vs 1/2) read as distinct rows, and expand PRINCIPAL GAP to include the gap count
    // and the top two unadopted levers. Previously the table showed a single %+first-lever
    // which coincidentally matched across modules and looked like a duplicate.
    r.exhibit('Module status and principal gaps');
    r.table(['MODULE','EDITION','STATUS','ADOPTION','RATIO','PRINCIPAL GAP'],mods.map(function(x){
      var lic=x.license||{};
      var used=num(x.sticky_used,-1), tot=num(x.sticky_total,-1);
      var ratio=(used>=0&&tot>=0)?(used+' of '+tot+(x.sticky_unverifiable?(' · '+x.sticky_unverifiable+' n/a'):'')):'—';
      var recs=arr(x.recommendations);
      var gapCount=recs.length;
      var gapText;
      if(!gapCount){
        gapText=x.gaps||x.gap||x.summary||(tot>0&&used===tot?'All verifiable capabilities in use':'—');
      } else {
        var topTwo=recs.slice(0,2).map(function(r){return String(r).replace(/^Adopt:\s*/i,'');}).join(', ');
        gapText=gapCount+' gap'+(gapCount!==1?'s':'')+' · '+topTwo;
      }
      return [
        x.module||x.name||'',
        lic.edition||x.edition||'',
        lic.status||x.status||'',
        x.adoption_pct!=null?x.adoption_pct+'%':'—',
        ratio,
        clamp(gapText,58)
      ];
    }),[52,60,58,50,68,196],{size:7});
    r.note('ADOPTION divides verifiable sticky features used by the total this scan could verify (unverifiable features never count against the score). RATIO exposes the underlying "X of Y" so two modules at the same percentage are still distinguishable. PRINCIPAL GAP names the count of unadopted levers plus the top two by name.');
  }
  var executiveRows=[['CI',dash.ci,'Builds'],['CD',dash.cd,'Deployments'],['IaCM',dash.iacm,'Executions']].filter(function(x){return x[1]&&x[1].available;}).map(function(x){
    var rate=kpiValue(x[1],'Pipeline success');
    if(!rate||rate==='—') rate=kpiValue(x[1],'Success rate');
    return [x[0],kpiValue(x[1],x[2]),rate,'Overlapping module-membership KPI · pipeline success (not Deployments stage success)'];
  });
  r.subheading('Module execution taxonomy',18,220);r.para('This executive view counts each execution against every module it carries. Section 4 instead assigns each execution once to a primary module so account arithmetic reconciles.');
  if(executiveRows.length){r.exhibit('Executive module KPI taxonomy');r.table(['MODULE','EXECUTIONS','PIPELINE SUCCESS','ATTRIBUTION'],executiveRows,[65,90,75,254],{size:7.2});
    var _V10=obj(m.D.velocity_analysis);
    if(_V10.source==='native'&&numOpt(_V10.native_total_deployments)!=null&&numOpt(_V10.native_total_deployments)>=0){
      var _cfr10=numOpt(_V10.native_change_failure_rate);
      r.note('CD stage deploys (Harness Deployments / Account Overview family): '+nfmt(num(_V10.native_total_deployments))+
        (_cfr10!=null?' · stage success ~'+Math.max(0,Math.min(100,Math.round(100-_cfr10)))+'%':'')+
        '. Distinct from the CD pipeline success column above — see section 4.');
    }
  }
  if(m.moduleRows.length){r.callout('Interpretation','The executive module KPIs above count executions carrying each module and may overlap. The primary-module classified execution scoreboard in section 4 assigns each run once. They do not share a denominator and are not interchangeable.'+pdfCdStageCompanionNote(m),'note');}
  usageLensSection(r);
}
function section11(r){
  var m=r.m,a=obj(m.D.audit_analysis),actors=arr(a.top_actors||a.principals||a.actors),patterns=arr(m.D.crossPatterns||m.D.cross_patterns);
  if(!actors.length)actors=arr(a.top_principals);
  var logins=obj(a.logins),risky=obj(a.risky);
  var authStats=obj(a.authentication_fetch_stats),auditComplete=a.complete===true,authComplete=authStats.complete===true;
  r.section('11','Audit activity and recurring account-wide patterns. Each pattern cross-references the section that owns its remediation.');
  var authCount=a.authentications!=null?a.authentications:num(logins.success)+num(logins.failure);
  r.exhibit('Audit activity');r.metrics([
    {value:nfmt(a.total_events||a.total||0),label:auditComplete?'Events in window':'Events retrieved',note:auditComplete?'complete API population':'partial activity sample'},
    {value:(authComplete?'':'\u2265')+nfmt(authCount),label:'Authentication events',note:authComplete?'complete action-filtered query':'observed lower bound'},
    {value:(auditComplete?'':'\u2265')+nfmt(a.out_of_hours!=null?a.out_of_hours:a.off_hours_count),label:'Out-of-hours events',note:auditComplete?'detected events':'within retrieved sample'},
    {value:(auditComplete?'':'\u2265')+nfmt(a.mass_deletions!=null?a.mass_deletions:risky.mass_deletes),label:'Mass-delete bursts',note:auditComplete?'5+ deletes / principal / day':'observed in sample'}
  ]);
  if(!auditComplete)r.callout('Partial audit population','The activity breakdown and principal/resource rankings describe '+nfmt(a.total||0)+' retrieved events, not a complete account total.'+(a.events_reported!=null?' The API reported '+nfmt(a.events_reported)+' events in the selected window.':'')+' Authentication events use a separate action-filtered query'+(authComplete?' and are complete for the window.':'; their count is a lower bound.'),'warning');
  r.subheading('Principals and recurring patterns',18,150);r.para('Audit volume provides activity context, not proof of control effectiveness. Recurring patterns therefore cross-reference the section that owns interpretation and remediation.');
  if(actors.length){r.exhibit('Most active principals by event volume');r.bars(actors.slice(0,10).map(function(x){return {label:x.name||x.principal||x.actor||'principal',value:x.count||x.events||0};}));}
  if(patterns.length){r.exhibit('Recurring account-wide patterns');r.table(['SEVERITY','PATTERN','EVIDENCE','OWNER SECTION'],patterns.slice(0,20).map(function(x){return [String(x.severity||'').toUpperCase(),clamp(x.pattern||x.title||x.issue||'',72),clamp(x.detail||x.business_impact||x.evidence||x.why||'',80),clamp(x.section||x.action||'',60)];}),[62,165,190,67],{size:6.8,leading:8.8});}
}
function section12(r){
  var m=r.m,scores=obj(m.D.scores),cats=obj(m.D.category_scores),scoreSource=Object.keys(cats).length?cats:scores,byLabel={};
  Object.keys(scoreSource).forEach(function(k){
    var s=obj(scoreSource[k]);
    // Older payloads do not carry a display label. Raw IDs such as gr_webhook_triggers looked
    // like debug output in an executive report; title-case them while retaining the original
    // score and target unchanged.
    var label=s.label||s.name||String(k).replace(/^(gr|cd|ci|sto|iacm|rbac|account|pipeline)_/,'').replace(/_/g,' ');
    label=titleLabel(label);
    var key=label.toLowerCase(),row=[label,num(s.score),num(s.target,80),num(s.weight||s.count||1)];
    if(!byLabel[key])byLabel[key]=row;
    else{
      var old=byLabel[key],weight=old[3]+row[3];
      old[1]=(old[1]*old[3]+row[1]*row[3])/weight;old[3]=weight;
    }
  });
  var rows=Object.keys(byLabel).map(function(k){return byLabel[k];}).sort(function(a,b){return a[1]-b[1];});
  r.section('12','How the account score is derived, which categories constrain it, and which checks could not be measured. The score is a tracking instrument; the action list is section 2.');
  r.exhibit('Score composition');r.metrics([{value:Math.round(m.score)+' / 100',label:'Maturity score',note:'current model'},{value:nfmt(rows.filter(function(x){return x[1]<80;}).length),label:'Categories below target',note:'target 80'},{value:nfmt(rows.length),label:'Scored dimensions',note:'deduplicated categories'},{value:nfmt(m.D.top_plays_projection&&m.D.top_plays_projection.delta||0),label:'Modelled improvement',note:'priority actions'}]);
  r.subheading('Category performance',18,150);r.para('Category averages are compared with a target of 80. The 50, 70 and 80 bands distinguish material constraint, developing capability and target attainment.');
  if(rows.length){var _scoreRows=rows.slice(0,14);r.exhibit('Category averages against target 80',_scoreRows.length*20+18);r.bars(_scoreRows.map(function(x){return {label:x[0],value:x[1],printed:Math.round(x[1])+' / '+Math.round(x[2]),color:x[1]<50?r.t.critical:x[1]<70?r.t.warning:r.t.good};}));}
  r.subheading('Interpretation and comparability',18,80);r.para('The score is evidence-weighted and should be compared only where scan coverage, permissions and category definitions are materially stable.');
  r.callout('Assessment','Unknown checks are not scored as failures. Comparisons between scans should use stable categories and the recorded evidence basis, not only the headline score.','note');
}
function section13(r){
  var m=r.m;r.section('13','The complete initiative population by category, affected-resource count and unit-cost effort. Analysis resides in sections 4 to 12.');
  r.exhibit('Initiatives by category');r.table(['CATEGORY','INITIATIVES','AFFECTED','EFFORT','SEVERITY PROFILE'],m.cats.map(function(c){return [c.name,nfmt(c.count),nfmt(c.affected),c.effort?'~'+nfmt(c.effort)+'h':'—',(c.critical?c.critical+' critical; ':'')+(c.high?c.high+' high':'medium / low')];}),[105,62,62,62,193],{size:7.2,leading:9});
  r.exhibit('Severity distribution');r.stacked([{label:'Critical',value:m.sev.critical,color:r.t.critical},{label:'High',value:m.sev.high,color:r.t.warning},{label:'Medium',value:m.sev.medium,color:r.t.muted},{label:'Low',value:m.sev.low,color:r.t.faint}]);
  r.subheading('Finding-level register',18,150);r.para('The register below contains every rolled-up initiative emitted by the scan. It is not a second recommendation sequence and carries no independent ranking.');
  r.exhibit('Complete findings register');
  r.table(['SEVERITY','CATEGORY','FINDING','AFFECTED','UNIT COST'],m.F.slice().sort(function(a,b){return sevRank(b.severity)-sevRank(a.severity)||titleOf(a).localeCompare(titleOf(b));}).map(function(f){return [String(f.severity||'low').toUpperCase(),txt(f.category||'Other'),titleOf(f),nfmt(findingCount(f)),effort(f)?'~'+nfmt(effort(f))+'h':'—'];}),[58,80,245,52,49],{size:6.5,leading:8.4});
  r.note('The register contains every rolled-up initiative in the scan payload. Member pipeline, template and resource identifiers remain in the source evidence archive.');
  r.callout('Note on effort estimates','Per-finding hour estimates are unit costs, not a schedule. The remediation programme is sequenced in section 3.','note');
}
function section14Targeted(r,T){
  var m=r.m,FS=m.FS,scope=m.scope;
  r.section('14','The scope of this targeted scan and its limitations. Read this section before quoting figures externally.');
  if(m.sampled)r.callout('Data quality exception','Execution-derived measures are a bounded sample of the selected pipelines, not totals. '+(scope.observedRange?'Runs retained span '+scope.observedRange+'. ':'')+'Limits in force: '+m.limits.join('; ')+'.','warning');
  r.exhibit('Coverage and known limits');
  r.table(['RESOURCE / SIGNAL','COUNT OR SAMPLE','LIMIT / BASIS'],[
    ['Targeted mode',T.mode==='pipeline'?'By pipeline':'By template',T.mode==='pipeline'?'Pipelines chosen directly'+(T.source?' from '+txt(T.source):''):nfmt(T.templateCount)+' template(s) resolved through Referenced By'],
    ['Projects in scope',nfmt(T.projectCount),'Only projects that own a selected pipeline were scanned'],
    ['Pipelines in scope',nfmt(T.pipelineCount),'Inventory, YAML and executions were limited to these pipelines'],
  ].concat(typeof T.activeCount==='number'&&T.windowDays?[['Ran in the scan window',nfmt(T.activeCount)+' of '+nfmt(T.pipelineCount),'Last run from the pipeline listing'+(T.idleSkipped?'; '+nfmt(T.idleSkipped)+' idle pipeline(s) were not queried for executions':'')]]:[]).concat([
    ['Pipeline definitions analysed',nfmt(scope.yamlScanned||m.D.fetchStats&&m.D.fetchStats.yamls_fetched),nfmt(T.pipelineCount)+' in scope'],
    ['Executions analysed',nfmt(m.totalRuns),m.limits.join(' \u00b7 ')],
    ['Failure details',nfmt((obj(m.D.execution_insights).failure_detail_stats||m.D.failure_detail_stats||{}).fetched||0),'Adaptive top-N evidence fetch']
  ]),[130,100,254],{size:6.8,leading:8.8});
  r.exhibit('What was and was not collected');
  r.table(['COLLECTED','NOT COLLECTED'],[[arr(T.collected).join('; '),arr(T.skipped).map(function(x){return x.label;}).join('; ')+'; template catalogue; secrets and connectors; licence usage; account maturity score']],[242,242],{size:6.8,leading:8.8});
  var pr=obj(T.pruned);
  if(pr.findings||pr.patterns||pr.gaps){r.para('Findings that were not derived from the selected pipelines were removed from the register ('+nfmt((pr.findings||0)+(pr.template_findings||0)+(pr.patterns||0)+(pr.gaps||0))+' item(s)), so counts in sections 1, 2 and 13 describe this scope only.');}
  targetedScopeTable(r,T);
}
function section14(r){
  var T=targetedOf(r);
  if(T)return section14Targeted(r,T);
  var m=r.m,FS=m.FS,tl=obj(m.D.trust_ledger),scope=m.scope;
  r.section('14','The scope of the analysis, its limitations and the points at which the underlying scan contradicts itself. This section should be read before figures are quoted externally.');
  // Second and final bounded-sample caveat.
  if(m.sampled)r.callout('Data quality exception','Execution-derived measures are a bounded sample, not account totals. '+(scope.observedRange?'Runs retained span '+scope.observedRange+'. ':'')+'Limits in force: '+m.limits.join('; ')+'.','warning');
  r.exhibit('Coverage and known limits');
  r.table(['RESOURCE / SIGNAL','COUNT OR SAMPLE','LIMIT / BASIS'],[
    ['Organisations',nfmt(m.D.org_count),'All readable organisations enumerated'],
    ['Projects',nfmt(m.D.project_count),FS.projectsTargeted!=null?nfmt(FS.projectsTargeted)+' targeted; '+nfmt(FS.projectsScanned)+' scanned':'All readable projects enumerated'],
    ['Pipelines listed',nfmt(tl.pipeline_yamls_listed||m.D.fetchStats&&m.D.fetchStats.pipelines_listed||m.D.pipeline_count),'Inventory pagination'],
    ['Pipeline definitions analysed',nfmt(scope.yamlScanned||m.D.fetchStats&&m.D.fetchStats.yamls_fetched),nfmt(scope.pipelinesListed||m.D.pipeline_count)+' listed'],
    ['Executions analysed',nfmt(m.totalRuns),m.limits.join(' · ')],
    ['Audit events',nfmt(m.D.audit_analysis&&(m.D.audit_analysis.total_events||m.D.audit_analysis.total)||0),'Audit API pagination/window'],
    // v6.3.58: failure_detail_stats is written onto execution_insights, not the payload root, so
    // this row printed 0 on every scan that actually fetched detail.
    ['Failure details',nfmt((obj(m.D.execution_insights).failure_detail_stats||m.D.failure_detail_stats||{}).fetched||0),'Adaptive top-N evidence fetch'],
    ['Evidence ledger',nfmt(tl.findings_by_evidence&&tl.findings_by_evidence.proven||0)+' / '+nfmt(tl.findings_by_evidence&&tl.findings_by_evidence.inferred||0)+' / '+nfmt(tl.findings_by_evidence&&tl.findings_by_evidence.generic||0),'Proven / inferred / generic']
  ],[130,100,254],{size:6.8,leading:8.8});
  r.exhibit('Supporting collection ceilings');
  var sharedCeilings=arr(tl.collection_ceilings);
  var ceilingRows=sharedCeilings.length?sharedCeilings.map(function(x){return [txt(x.entity),txt(x.limit),txt(x.effect)];}):[
    ['Pipeline activity map','First 50 pipelines per project; activity ranking over the selected window','Inventory counts may remain complete while project recency ranking is sampled.'],
    ['Pipeline YAML','Default 1,000; selectable 50–5,000 or all pipelines active in the selected window','Structural findings reflect the selected deep-scan population.'],
    ['Template metadata','Account 200; 200 per org; 100 in each of 60 ranked projects','Template metadata and sprawl can undercount large scopes.'],
    ['Template YAML','30: 10 account, 15 org, 5 from each of 3 projects','Template-quality findings are sampled.'],
    ['Secrets','100 pages × 100 = 10,000 readable secrets','Naming and scope analysis stops at the pagination ceiling.'],
    ['RBAC inventory','Groups 5,000 each; roles and service accounts 10,000 each','Access analysis reflects readable rows below each ceiling.'],
    ['Connectors','50 pages × 200 = 10,000','Connector findings use fetched pages if the ceiling binds.'],
    ['Account resource inventory','50 pages × 100 per project; 90-second phase budget','Service, environment and infrastructure enrichment may truncate.'],
    ['IaCM / policy / freeze','20 projects / 20 projects / global plus 10 projects','Governance and workspace evidence is activity-ranked.'],
    ['Environment-type registry','50 projects','Production classification outside the registry may be unavailable.'],
    ['STO issues / exemptions','500 issues / 100 exemptions','Security module evidence is an API sample.'],
    ['Link verification','40 links; 6-second budget; 5 workers','Unchecked links are not implied to be verified.']
  ];
  r.table(['EVIDENCE SURFACE','MAXIMUM DEPTH WHEN ENABLED','INTERPRETIVE EFFECT'],ceilingRows,[130,150,204],{size:6.5,leading:8.4});
  r.subheading('Data-quality exceptions',18,150);r.para('The following source signals conflict internally or use different measurement systems. They are retained side by side and require reconciliation before operational commitments are made.');
  r.exhibit('Named data-quality exceptions');
  var d=obj(m.D.delegate_analysis||m.D.delegate_fleet),ia=obj(m.D.iacm_analysis),sto=obj(m.D.sto_analysis);
  r.table(['SUBJECT','CONFLICTING SIGNALS','ASSESSMENT'],[
    ['Delegate connectivity',(d.total||0)+' delegates in inventory; health view reports '+nfmt(d.connected||0)+' connected and '+nfmt(d.disconnected||0)+' disconnected.','Any contradictory findings-register count must be reconciled against fleet health before sizing work.'],
    ['Infrastructure footprint',nfmt(ia.executions||ia.execution_count||0)+' IaCM-tagged executions against '+nfmt(ia.workspaces||ia.workspace_count||0)+' discoverable workspaces.','Execution tags and managed workspace inventory are different signals; retain both.'],
    ['Security testing footprint',nfmt(sto.pipelines_with_scanners||sto.scanned_pipelines||0)+' pipelines with scanner steps against '+nfmt(sto.primary_executions||sto.execution_count||0)+' STO-primary executions.','Scanners embedded in CI and standalone module executions do not share a denominator.']
  ],[110,210,164],{size:6.7,leading:8.7});
}

/* Worker-agent scope publication. This is intentionally a separate report
 * architecture: its sections, evidence hierarchy, and editions are independent
 * from the enterprise account assessment above. It only shares theme tokens and
 * the local jsPDF engine. */
function WorkerReport(D,edition,theme){
  var J=window.jspdf&&window.jspdf.jsPDF;
  if(!J)throw new Error('PDF engine is unavailable. Reload the extension and try again.');
  this.D=obj(D);this.edition=edition;this.t=THEMES[theme]||THEMES.flagship;this.theme=theme;
  this.doc=new J({orientation:'portrait',unit:'pt',format:'letter',compress:true});
  this.y=64;this.page=1;this.sectionName='Cover';
  this.doc.setProperties({title:'Harness Worker-agent Scope',subject:'Worker-agent capability, placement, execution, and connector evidence',author:'Harness Enterprise Advisor'});
}
WorkerReport.prototype.color=function(key){return this.t[key]||key;};
WorkerReport.prototype.font=function(style,size){
  this.doc.setFont('helvetica',style||'normal');this.doc.setFontSize(size||9);this.doc.setTextColor(this.color('body'));
};
WorkerReport.prototype.rule=function(y){this.doc.setDrawColor(this.color('rule'));this.doc.setLineWidth(.6);this.doc.line(54,y,558,y);};
WorkerReport.prototype.addPage=function(section){
  this.doc.addPage();this.page++;this.y=62;this.sectionName=section||this.sectionName;
  this.font('bold',7);this.doc.setTextColor(this.color('muted'));this.doc.text('HARNESS ADVISOR  /  WORKER-AGENT SCOPE',54,34);
  this.doc.text(_pdfSafe(this.sectionName).toUpperCase(),558,34,{align:'right'});this.rule(44);
};
WorkerReport.prototype.ensure=function(height,section){if(this.y+height>728)this.addPage(section);};
WorkerReport.prototype.title=function(text,sub){
  this.ensure(58);this.font('bold',20);this.doc.setTextColor(this.color('ink'));this.doc.text(_pdfSafe(text),54,this.y);
  this.y+=sub?20:30;if(sub){this.font('normal',9);this.doc.setTextColor(this.color('muted'));var lines=this.doc.splitTextToSize(_pdfSafe(sub),504);this.doc.text(lines,54,this.y);this.y+=lines.length*12+14;}this.rule(this.y);this.y+=18;
};
WorkerReport.prototype.heading=function(text){
  this.ensure(34);this.font('bold',12);this.doc.setTextColor(this.color('primary'));this.doc.text(_pdfSafe(text),54,this.y);this.y+=20;
};
WorkerReport.prototype.para=function(text){
  this.font('normal',9);this.doc.setTextColor(this.color('body'));var lines=this.doc.splitTextToSize(_pdfSafe(text),504);
  this.ensure(lines.length*12+10);this.doc.text(lines,54,this.y);this.y+=lines.length*12+10;
};
WorkerReport.prototype.callout=function(title,text,tone){
  var fill=tone==='bad'?'softCritical':tone==='warn'?'softWarning':tone==='good'?'softGood':'panel';
  var lines=this.doc.splitTextToSize(_pdfSafe(text),472),h=34+lines.length*11;this.ensure(h+10);
  this.doc.setFillColor(this.color(fill));this.doc.roundedRect(54,this.y,504,h,4,4,'F');
  this.font('bold',9);this.doc.setTextColor(this.color(tone==='bad'?'critical':tone==='warn'?'warning':tone==='good'?'good':'primary'));this.doc.text(_pdfSafe(title),68,this.y+17);
  this.font('normal',8.5);this.doc.setTextColor(this.color('body'));this.doc.text(lines,68,this.y+31);this.y+=h+12;
};
WorkerReport.prototype.metrics=function(items){
  var gap=8,w=(504-gap*(items.length-1))/items.length,h=62;this.ensure(h+14);
  items.forEach(function(item,i){
    var x=54+i*(w+gap);this.doc.setFillColor(this.color('panel'));this.doc.setDrawColor(this.color('rule'));this.doc.roundedRect(x,this.y,w,h,4,4,'FD');
    this.font('bold',17);this.doc.setTextColor(this.color(item.tone||'primary'));this.doc.text(_pdfSafe(item.value),x+10,this.y+25);
    this.font('bold',6.5);this.doc.setTextColor(this.color('muted'));var label=this.doc.splitTextToSize(_pdfSafe(item.label).toUpperCase(),w-20);this.doc.text(label,x+10,this.y+42);
  },this);this.y+=h+16;
};
WorkerReport.prototype.table=function(headers,rows,widths,section){
  var self=this,cols=headers.length,total=widths.reduce(function(a,b){return a+b;},0),scale=504/total;
  widths=widths.map(function(w){return w*scale;});
  function header(){
    self.ensure(28,section);self.doc.setFillColor(self.color('primary'));self.doc.rect(54,self.y,504,22,'F');
    self.font('bold',6.5);self.doc.setTextColor(self.color('accentText'));var x=54;
    headers.forEach(function(h,i){self.doc.text(_pdfSafe(h),x+6,self.y+14);x+=widths[i];});self.y+=22;
  }
  header();
  rows.forEach(function(row,rowIndex){
    var wrapped=row.map(function(cell,i){return self.doc.splitTextToSize(_pdfSafe(cell==null?'':cell),Math.max(24,widths[i]-12));});
    var maxLines=Math.max.apply(null,wrapped.map(function(lines){return lines.length;})),h=Math.max(24,maxLines*9+10);
    if(self.y+h>728){self.addPage(section);header();}
    self.doc.setFillColor(self.color(rowIndex%2?'paper':'panel'));self.doc.rect(54,self.y,504,h,'F');
    self.doc.setDrawColor(self.color('hair'));self.doc.line(54,self.y+h,558,self.y+h);
    self.font('normal',7);self.doc.setTextColor(self.color('body'));var x=54;
    wrapped.forEach(function(lines,i){self.doc.text(lines,x+6,self.y+12);x+=widths[i];});self.y+=h;
  });this.y+=14;
};
WorkerReport.prototype.cover=function(){
  var D=this.D,S=obj(D.summary),edition=this.edition==='executive'?'Executive summary':this.edition==='detailed'?'Detailed evidence':'Combined report';
  this.doc.setFillColor(this.color('primary'));this.doc.rect(0,0,612,214,'F');
  this.font('bold',9);this.doc.setTextColor(this.color('accentText'));this.doc.text('HARNESS ENTERPRISE ADVISOR',54,64);
  this.doc.setFontSize(29);this.doc.text('Worker-agent scope',54,112);
  this.doc.setFontSize(12);this.doc.text(_pdfSafe(edition+'  /  v'+(D.version||'')),54,143);
  this.font('normal',9);this.doc.setTextColor(this.color('accentText'));this.doc.text('Capability placement, runtime evidence, and connector readiness',54,174);
  this.y=260;this.metrics([
    {value:nfmt(S.pipelines),label:'Unique pipelines'},
    {value:nfmt(S.capabilities),label:'Embedded capabilities',tone:'good'},
    {value:nfmt(S.observed),label:'Observed running',tone:'good'},
    {value:nfmt(S.custom),label:'Custom capabilities',tone:'warning'}
  ]);
  this.heading('Publication boundary');
  this.para('This Worker-agent report is generated from the focused discovery workflow. It does not reuse the enterprise account-assessment score or analytical sections. Its evidence is stored, template-resolved, and execution-resolved pipeline manifests; recent execution telemetry; configured agent inventory; and MCP/LLM connector state.');
  this.callout('Evidence timestamp','Generated '+new Date(D.generatedAt||Date.now()).toISOString()+' for account '+(D.account||'account')+'.','note');
};
WorkerReport.prototype.executive=function(){
  var D=this.D,S=obj(D.summary),E=obj(D.execution),I=obj(D.inventory),P=arr(D.placements),C=arr(D.connectors);
  this.addPage('Executive summary');this.title('Executive summary','What is embedded, what is running, and where standardisation can reduce custom-agent sprawl.');
  this.metrics([
    {value:nfmt(S.pipelines),label:'Pipelines assessed'},
    {value:nfmt(S.observed)+' / '+nfmt(S.capabilities),label:'Observed / configured',tone:S.observed<S.capabilities?'warning':'good'},
    {value:nfmt(S.managed),label:'Managed / verified',tone:'good'},
    {value:nfmt(S.recommendations),label:'Placement candidates',tone:'warning'}
  ]);
  var unhealthy=C.filter(function(c){return !/success|connected|valid/i.test(c.health||'');}).length;
  this.callout('Estate posture',
    nfmt(S.capabilities)+' embedded capabilities were consolidated across '+nfmt(S.pipelines)+' unique pipelines. '+nfmt(S.custom)+' are custom; '+nfmt(S.managed)+' are managed or verified; '+nfmt(S.observed)+' have recent runtime evidence. '+nfmt(unhealthy)+' of '+nfmt(C.length)+' MCP/LLM connectors are not healthy.',
    unhealthy?'warn':'good');
  this.heading('Evidence coverage');
  this.table(['SURFACE','COLLECTED','INTERPRETATION'],[
    ['Pipeline manifests',nfmt(I.yamlLoaded)+' of '+nfmt(I.listed),'Stored and template-resolved definitions'],
    ['Execution context',nfmt(E.listed)+' runs',nfmt(E.agentRuns)+' Worker-agent runtime signals'],
    ['Execution-resolved YAML',nfmt(E.resolved)+' manifests','Runtime inputs and templates resolved'],
    ['Agent placements',nfmt(S.capabilities),nfmt(S.observed)+' observed in recent execution context']
  ],[120,100,284],'Executive summary');
  var ranked=P.filter(function(p){return p.recommended;}).sort(function(a,b){return num(obj(b.impact).rank)-num(obj(a.impact).rank)||(b.failures||0)-(a.failures||0);}).slice(0,10);
  this.heading('Priority placement review');
  this.table(['PIPELINE / TEMPLATE','IMPACT','EVIDENCE','PRIMARY FIT','WHY NOW'],ranked.map(function(p){
    return [p.name||p.id,(obj(p.impact).level||'Unrated')+(obj(p.impact).basis?' - '+obj(p.impact).basis:''),
      (p.failures||0)+' failures; '+(p.executions||0)+' execution signals',obj(p.fit).name||'Unmatched',
      (p.agents||[]).length?'Consolidate existing capabilities':'Candidate for governed insertion'];
  }),[120,95,80,105,104],'Executive summary');
};
WorkerReport.prototype.detailed=function(){
  var D=this.D,P=arr(D.placements),C=arr(D.connectors),N=arr(D.connectorNeeds);
  this.addPage('Detailed evidence');this.title('Detailed evidence','Complete capability, placement, runtime, and connector register.');
  this.heading('Pipeline and template capability register');
  this.table(['TARGET','IMPACT','SCOPE / EVIDENCE','EMBEDDED CAPABILITIES','CATALOG FIT'],P.sort(function(a,b){return num(obj(b.impact).rank)-num(obj(a.impact).rank);}).map(function(p){
    var agents=arr(p.agents),agentText=agents.length?agents.map(function(a){return (a.reference||a.name)+' ['+(a.tier||'Unclassified')+']'+(a.observed?' observed':' configured');}).join('; '):'None proven';
    return [
      (p.kind==='template'?'Template: ':'Pipeline: ')+(p.name||p.id)+' ('+p.id+')',
      (obj(p.impact).level||'Unrated')+(obj(p.impact).basis?' - '+obj(p.impact).basis:''),
      arr(p.scopes).join(', ')+'; '+nfmt(p.failures)+' failures; '+nfmt(p.executions)+' signals',
      agentText,
      (obj(p.fit).name||'Unmatched')+' ['+(obj(p.fit).tier||'')+']'+(p.recommended?' - review':'')
    ];
  }),[105,80,90,135,94],'Detailed evidence');
  this.heading('MCP and LLM connector register');
  this.table(['CLASS','CONNECTOR','TYPE','HEALTH / EVIDENCE'],C.map(function(c){
    return [c.kind,c.name+' ('+c.identifier+')',c.type||'Not reported',(c.health||'UNKNOWN')+(c.errorSummary?' - '+c.errorSummary:'')];
  }),[60,155,85,204],'Detailed evidence');
  if(N.length){
    this.heading('Referenced connectors not found');
    this.table(['REFERENCE','EVIDENCE'],N.map(function(n){return[n.reference,n.reason];}),[150,354],'Detailed evidence');
  }
  this.heading('Method and discovery trail');
  this.para('Rows are consolidated by pipeline/template identifier. Capability identity is taken from versioned agentName or equivalent Agent keys. Runtime observation requires execution evidence; configuration alone is not labeled observed. Connector requirements are only reported when a manifest, Agent settings block, or readable connector inventory provides evidence.');
  this.table(['TIME','DISCOVERY EVENT'],arr(D.log).map(function(l){return[new Date(l.at||0).toISOString(),l.message];}),[120,384],'Detailed evidence');
};
WorkerReport.prototype.finish=function(){
  var pages=this.doc.getNumberOfPages(),D=this.D,t=this.t;
  for(var p=1;p<=pages;p++){this.doc.setPage(p);this.doc.setDrawColor(t.rule);this.doc.line(54,750,558,750);this.doc.setFont('helvetica','normal');this.doc.setFontSize(7);this.doc.setTextColor(t.muted);this.doc.text('Harness Worker-agent Scope  /  '+_pdfSafe(D.account||'account'),54,766);this.doc.text(String(p)+' / '+String(pages),558,766,{align:'right'});}
};
function buildWorker(D,edition,theme){
  edition=(edition==='executive'||edition==='detailed'||edition==='combined')?edition:'combined';
  theme=THEMES[theme]?theme:'flagship';
  var r=new WorkerReport(D,edition,theme);r.cover();
  if(edition==='executive'||edition==='combined')r.executive();
  if(edition==='detailed'||edition==='combined')r.detailed();
  r.finish();
  var filename='Harness-Worker-Agent-Scope-'+filePart(D.account||'account')+'-'+edition+'-'+fileStamp(D.generatedAt||Date.now())+'.pdf';
  r.doc.save(filename);
  return{filename:filename,pages:r.doc.getNumberOfPages(),edition:edition,theme:theme,reportType:'worker-agent-scope'};
}

function build(D,edition,theme,meta){
  var m=makeModel(D,meta),r=new Renderer(m,edition,theme);
  r.cover();
  if(targetedOf(r))sectionNotCollected(r,'V');else sectionValue(r);
  r.reserveContents();
  if(edition==='brief'||edition==='complete'){section1(r);section2(r);section3(r);}
  if(edition==='detailed'||edition==='complete'){
    r.navigator();r.appendix();
    var _T=targetedOf(r);
    section4(r);section5(r);
    if(_T){sectionNotCollected(r,'6');sectionNotCollected(r,'7');}else{section6(r);section7(r);}
    section8(r);
    if(_T){sectionNotCollected(r,'9');sectionNotCollected(r,'10');sectionNotCollected(r,'11');sectionNotCollected(r,'12');}else{section9(r);section10(r);section11(r);section12(r);}
    section13(r);section14(r);
  }
  r.contents();r.chrome();
  var editionName=edition==='brief'?'executive-brief':edition==='detailed'?'detailed-report':'complete-report';
  var filename='Harness-Advisor-'+filePart(m.account)+'-'+editionName+'-'+fileStamp(m.generated)+'.pdf';
  r.doc.save(filename);
  return {filename:filename,pages:r.doc.getNumberOfPages(),sections:r.sectionPages,edition:edition,theme:theme,graphics:r.graphics};
}

window.__haAdvisoryPDF=function(D,edition,theme,meta){
  edition=(edition==='brief'||edition==='detailed'||edition==='complete')?edition:'complete';
  theme=THEMES[theme]?theme:'flagship';
  return build(D,edition,theme,meta||{});
};
window.__haAdvisoryPDFThemes=THEMES;
window.__haWorkerPDF=function(D,edition,theme){return buildWorker(D,edition,theme);};
})();
