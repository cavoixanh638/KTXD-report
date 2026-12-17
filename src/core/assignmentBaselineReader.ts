import { ASSIGNMENT_VALUE_FIELD, type AssignmentComparisonKind } from './assignmentComparison';
import type { Dataset, SourceRecord } from './types';
import { dateFromReportTitle, disbScope, isValidSourceDate } from './latestSources';
import { canonicalizeLocalityName, makeLocalityId } from './localities';
import { normalizedHeader, sourceMappingProblem } from './sourceValidation';
import { buildMetricCell, importDisbursementWorkbook, parseWorkbookBytes, type ParsedWorkbookSheet, type RawSheetCell } from './sourceReaders';
import { sha256Hex } from './decimal';

type Scope='TOTAL'|'ALLOCATED';
type Basis='ADJUSTED'|'SINGLE';
type Role='BASE'|'ADJUSTED'|'PREVIOUS';
interface Options {
  confirmedAsOfDate?:string;
  confirmedDisbScope?:Scope;
  confirmedFiscalYear?:string;
}

const MAPPING='ASSIGNMENT_ORIGINAL_V1';
const scopeError='ASSIGNMENT_SCOPE_REQUIRED';
function fiscalYear(years:string[],date:string,confirmed?:string):string|undefined{
  const unique=[...new Set(years)];
  if(unique.length>1)throw new Error('Excel gốc ghi nhiều năm giao chỉ tiêu khác nhau; cần tách đúng số liệu của một năm.');
  const stated=unique[0];
  if(confirmed&&!/^20\d{2}$/.test(confirmed))throw new Error('Năm giao chỉ tiêu phải có dạng YYYY.');
  const value=confirmed||stated||date.slice(0,4)||undefined;
  if((stated&&value!==stated)||(date&&value!==date.slice(0,4)))throw new Error('Năm giao xác nhận không khớp năm hoặc ngày đã ghi trong Excel gốc.');
  return value;
}
const colNumber=(col:string)=>[...col].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
const h=(cell?:RawSheetCell)=>normalizedHeader(cell?.value);
const byRow=(s:ParsedWorkbookSheet,r:number)=>[...s.cells.values()].filter(c=>c.row===r&&h(c)).sort((a,b)=>colNumber(a.col)-colNumber(b.col));
const localityName=(v:unknown)=>/^(xã|phường|đặc khu)\s+\S/iu.test(canonicalizeLocalityName(String(v??'')));
const localityHeader=/^(don vi|ten don vi|dia phuong|ten dia phuong|chu dau tu|xa phuong|xa\/phuong|xa, phuong, dac khu)$/;
const adjusted=/sau (?:khi )?(?:dieu chinh|bo sung)|giao hien tai|ke hoach von hien tai|du toan hien hanh|da dieu chinh/;
const previous=/truoc (?:ky )?(?:khi )?dieu chinh/;
const annualRole=(key:string,kind:AssignmentComparisonKind,context:boolean):Role|undefined=>{
  if(/%|ty le|thuc hien|luy ke|khach quan|ghi chu|thu giao da thu|tien su dung dat|tien dat|(?:thu|von) tru\b|khong gom|bo sung co muc tieu/.test(key))return;
  if(kind==='REV'&&/duoc huong|giu lai|phan chia|ngan sach dia phuong huong/.test(key))return;
  const qualifies=kind==='REV'
    ? /^(?:tong )?(?:du toan(?: giao)?|giao chi tieu|giao(?: du toan)?) thu (?:nsnn|ngan sach nha nuoc)\b|^tong thu nsnn (?:giao|theo du toan|sau|truoc)|^chi tieu (?:giao )?thu nsnn/.test(key)
    : /^(?:tong )?(?:ke hoach|chi tieu|giao(?: ke hoach)?) (?:giao )?von\b|^(?:tong )?von (?:giao|ke hoach|phan cap)\b/.test(key);
  // In a named annual assignment table, brief labels can safely describe the same measure.
  if(!qualifies&&!(context&&/^(?:so |du toan |ke hoach |chi tieu )?(?:giao(?: dau nam| ban dau)?|(?:giao )?sau (?:khi )?(?:dieu chinh|bo sung)|(?:giao )?truoc (?:ky )?dieu chinh)(?:\s*\([^)]*\))?$/.test(key)))return;
  if(kind==='REV'&&/\b(?:thang|quy)\b/.test(key)&&!/nsnn giao|giao tai|quyet dinh|\bqd\b|nam 20\d{2}/.test(key))return;
  return adjusted.test(key)?'ADJUSTED':previous.test(key)?'PREVIOUS':'BASE';
};
interface Plan {sheet:ParsedWorkbookSheet;row:number;loc:RawSheetCell;amount:RawSheetCell;header:string;basis:Basis;scope?:Scope;upper:RawSheetCell[]}

function planningSheets(sheets:ParsedWorkbookSheet[],kind:AssignmentComparisonKind):Plan[] {
  const plans:Plan[]=[];
  for(const sheet of sheets.filter(s=>s.state==='visible')){
    for(let row=1;row<=Math.min(40,sheet.maxRow-1);row++){
      const cells=byRow(sheet,row),locs=cells.filter(c=>localityHeader.test(h(c)));
      if(locs.length!==1)continue;
      const loc=locs[0];
      if(![...sheet.cells.values()].some(c=>c.col===loc.col&&c.row>row&&localityName(c.value)))continue;
      const upper=[...sheet.cells.values()].filter(c=>c.row<row&&h(c));
      const context=[...upper,...cells].some(c=>kind==='REV'?/thu (?:nsnn|ngan sach nha nuoc)|du toan thu/.test(h(c)):/ke hoach von|von dau tu cong/.test(h(c)));
      // Subtotals under a named parent (e.g. KHV … / Tổng số) have the
      // same anchor column. Never borrow roles from arbitrary previous columns.
      const byCol=new Map<string,{cell:RawSheetCell;parent:RawSheetCell;role:Role}>();
      for(const idx of [row,row-1,row-2].filter(i=>i>0))for(const cell of byRow(sheet,idx)){
        if(cell.col===loc.col||byCol.has(cell.col))continue;
        const role=annualRole(h(cell),kind,context);
        if(!role)continue;
        if(idx!==row&&!/^(?:tong so|tong thu nsnn|tong von|tong giao)$/.test(h(sheet.cells.get(cell.col+row))))continue;
        byCol.set(cell.col,{cell,parent:cell,role});
      }
      const opts=[...byCol.values()],after=opts.filter(x=>x.role==='ADJUSTED');
      if(after.length>1||(!after.length&&opts.length>1))throw new Error('Có nhiều cột cùng vai trò so sánh; cần Excel gốc có một cột giao hoặc một cột sau điều chỉnh rõ ràng.');
      const picked=after[0]??(opts.length===1?opts[0]:undefined);
      if(!picked)continue;
      const header=h(picked.parent);
      let scope:Scope|undefined;
      if(kind==='DISB'){
        const siblings=byRow(sheet,picked.parent.row);
        const end=siblings.find(c=>colNumber(c.col)>colNumber(picked.cell.col));
        const children=byRow(sheet,picked.parent.row+1).filter(c=>colNumber(c.col)>=colNumber(picked.cell.col)&&(!end||colNumber(c.col)<colNumber(end.col)));
        const city=children.some(c=>/du an khoi (?:tp|thanh pho)/.test(h(c)));
        const allocated=children.some(c=>/phan cap (?:cho )?cap xa/.test(h(c)));
        const title=upper.map(h).join(' ');
        const explicitAllocated=/von phan cap (?:cho )?cap xa|von ngan sach cap xa/;
        if(city&&allocated)scope='TOTAL';
        else if(explicitAllocated.test(header)||explicitAllocated.test(title))scope='ALLOCATED';
        else if(/\btong von\b/.test(header))scope='TOTAL';
      }
      plans.push({sheet,row,loc,amount:picked.cell,header:String(picked.parent.value??''),basis:after.length?'ADJUSTED':'SINGLE',scope,upper});
    }
  }
  return plans;
}

/** Reads assignment-only XLSX files without requiring actuals or ratio columns.
 * Standard full DISB workbooks reuse their verified current-capital layout. */
export function importAssignmentBaselineWorkbook(bytes:Uint8Array,filename:string,kind:AssignmentComparisonKind,options:Options={}):Dataset {
  if(!/\.xlsx$/i.test(filename)||bytes[0]!==0x50||bytes[1]!==0x4B)throw new Error('Hãy nạp tệp Excel .xlsx gốc.');
  const wb=parseWorkbookBytes(bytes,filename);
  if(kind==='DISB'){
    let full:Dataset|undefined;
    try {full=importDisbursementWorkbook(bytes,filename,options).dataset;}catch{/* A planning-only original is a separate supported profile below. */}
    if(full&&!sourceMappingProblem(full)){
      const scope=disbScope(full),column=full.sourceValidation?.columns.find(c=>c.field==='adjusted_total_plan');
      if(scope!=='UNKNOWN'&&column){
        const basis:Basis=full.schemaFingerprint==='DISB_TOTAL_SINGLE_PLAN'||full.schemaFingerprint==='DISB_PHAN_CAP_XA_V1'
          ? 'SINGLE' : 'ADJUSTED';
        const s=wb.sheets.find(s=>s.index===full!.sheetIndex);
        const years=Array.from((h(s?.cells.get('A1'))+' '+normalizedHeader(column.header)).matchAll(/\bnam (20\d{2})\b/g),m=>m[1]);
        const assignmentFiscalYear=fiscalYear(years,full.asOfDate,options.confirmedFiscalYear);
        return {...full,assignmentComparisonOnly:true,assignmentComparisonBasis:basis,assignmentDisbScope:scope,assignmentFiscalYear,
          sourceValidation:{...full.sourceValidation!,columns:[{...column,field:ASSIGNMENT_VALUE_FIELD}]},
          records:full.records.map(r=>({...r,metrics:{[ASSIGNMENT_VALUE_FIELD]:r.metrics.adjusted_total_plan}}))};
      }
    }
  }
  const plans=planningSheets(wb.sheets,kind);
  if(plans.length!==1)throw new Error('Không xác minh duy nhất được sheet và cột giao hoặc sau điều chỉnh. Cần tiêu đề rõ và chỉ một sheet số gốc phù hợp.');
  const p=plans[0], {sheet}=p;
  const metadata=[...p.upper, ...byRow(sheet,p.row)].map(h).join(' ');
  if(/(?:dvt|don vi tinh|don vi)\s*:?\s*(?:ty dong|nghin dong|dong)\b/.test(metadata))throw new Error('Nguồn gốc ghi đơn vị khác triệu đồng; hãy nạp Excel cùng đơn vị đã xác minh.');
  const explicitMillion=/trieu dong/.test(metadata);
  const scope=p.scope??options.confirmedDisbScope;
  if(kind==='DISB'&&!scope)throw new Error(scopeError);
  if(p.scope&&options.confirmedDisbScope&&p.scope!==options.confirmedDisbScope)throw new Error('Phạm vi vốn của file không khớp phạm vi được xác nhận.');
  const declaredYears=[...new Set(Array.from(metadata.matchAll(/\bnam (20\d{2})\b/g),x=>x[1]))];
  const headingDates=[...new Set(p.upper.flatMap(c=>{
    if(!/den(?: het)?(?: ngay)?|chot|tinh den/.test(h(c)))return [];
    const d=dateFromReportTitle(String(c.value));return d?[d]:[];
  }))];
  const declaredDate=headingDates.length===1?headingDates[0]:undefined;
  const asOfDate=options.confirmedAsOfDate||declaredDate||'';
  if(asOfDate&&!isValidSourceDate(asOfDate))throw new Error('Ngày chốt không hợp lệ.');
  if(options.confirmedAsOfDate&&declaredDate&&options.confirmedAsOfDate!==declaredDate)
    throw new Error('Ngày chốt xác nhận không khớp ngày đã ghi trong Excel gốc.');
  const assignmentFiscalYear=fiscalYear(declaredYears,asOfDate,options.confirmedFiscalYear);
  const id='ASSIGN_'+kind+'_'+wb.sha256+'_'+sheet.index;
  const records:SourceRecord[]=[];
  const seen=new Set<string>();
  for(const cell of [...sheet.cells.values()].filter(c=>c.col===p.loc.col&&c.row>p.row&&localityName(c.value)).sort((a,b)=>a.row-b.row)){
    const name=canonicalizeLocalityName(String(cell.value));const localityId=makeLocalityId(name);
    if(seen.has(localityId))throw new Error('Excel gốc trùng địa phương '+name+'; không thể ghép số một cách duy nhất.');
    seen.add(localityId);
    const amount=buildMetricCell(sheet,p.amount.col,cell.row,'million_vnd',wb,asOfDate,MAPPING);
    records.push({id:id+'_R'+cell.row,datasetId:id,localityId,localityName:name,sourceRow:cell.row,
      metrics:{[ASSIGNMENT_VALUE_FIELD]:amount,...(kind==='REV'?{annual_total_budget:amount}:{})}});
  }
  const column={field:ASSIGNMENT_VALUE_FIELD,column:p.amount.col,header:p.header,unit:'million_vnd'};
  return {id,sourceType:kind,assignmentComparisonOnly:true,assignmentComparisonBasis:p.basis,assignmentFiscalYear,
    ...(scope?{assignmentDisbScope:scope}:{}),
    sourceFilename:filename,sourceHash:wb.sha256,workbookSha256:wb.sha256,sourceSheet:sheet.name,sheetIndex:sheet.index,sheetVisibility:'visible',
    schemaFingerprint:'ASSIGNMENT_ONLY_'+kind,importSelectionMode:'AUTO_VISIBLE_SINGLE',mappingVersion:MAPPING,calculationPolicyVersion:'2.2',
    unitCount:records.length,asOfDate,reportPeriodLabel:asOfDate,periodLabel:asOfDate,
    asOfStatus:asOfDate?(options.confirmedAsOfDate?'MANUAL_CONFIRMED':'DETECTED_CONFIRMED'):'REQUIRES_USER_CONFIRMATION',
    asOfDateEvidence:declaredDate?'VERIFIED_TITLE_DATE:'+declaredDate:asOfDate?'Ngày do người dùng xác nhận từ hồ sơ gốc.':(assignmentFiscalYear?'Chỉ xác minh năm giao '+assignmentFiscalYear+'; không gán ngày chốt.':'Chưa xác nhận năm giao hoặc ngày chốt.'),
    importedAt:new Date().toISOString(),records,issues:[],allSheetsMeta:wb.sheets.map(s=>({index:s.index,name:s.name,state:s.state})),
    sourceValidation:{version:'SCHEMA_GUARD_V1',workbookSha256:wb.sha256,sheet:sheet.name,schemaSignature:sha256Hex(JSON.stringify(column)),
      status:explicitMillion?'VERIFIED':'NEEDS_REVIEW',headerRows:[p.row],columnCount:2,headerColumnCount:2,columns:[column],checkedAt:new Date().toISOString(),
      checks:explicitMillion?[]:[{code:'ASSIGNMENT_UNIT_CONFIRM',label:'Đơn vị Excel gốc',checked:1,failed:1,severity:'REVIEW',
        detail:'Excel gốc không ghi rõ đơn vị. Chỉ xác nhận nếu đối chiếu hồ sơ gốc và biết số ở cột '+p.amount.col+' là triệu đồng.'}]}
  };
}

export const ASSIGNMENT_SCOPE_REQUIRED=scopeError;
