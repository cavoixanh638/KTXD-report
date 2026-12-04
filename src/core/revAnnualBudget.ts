import type { Dataset, MetricCellValue, QualityIssue, SourceRecord, Workspace } from './types';
import { Decimal } from './decimal';
import { hasTrustedSourceDate, REFERENCE_SHA } from './latestSources';
import { sourceMappingProblem } from './sourceValidation';

export const REV_ANNUAL_FIELDS = ['annual_total_budget','annual_land_budget','annual_nonland_budget'] as const;
export function isRevAnnualField(field?: string): boolean {
  return REV_ANNUAL_FIELDS.some(f=>f===field);
}
export function annualBudgetValue(cell?: MetricCellValue): Decimal | undefined {
  if (!cell || (cell.state!=='VALUE' && cell.state!=='ZERO') || cell.unit!=='million_vnd' || cell.normalizedDecimal==null) return undefined;
  try { const n=new Decimal(cell.normalizedDecimal); return n.isFinite()&&n.gte(0)?n:undefined; } catch { return undefined; }
}
function eligible(d: Dataset, year: string): boolean {
  return d.sourceType==='REV' && hasTrustedSourceDate(d) && d.asOfDate.slice(0,4)===year &&
    !sourceMappingProblem(d) && d.records.length>0 && d.records.some(r=>annualBudgetValue(r.metrics.annual_total_budget)!==undefined);
}
/** Prefer the byte-verified 2026 reference workbook already embedded offline.
 * For other years retain the session's pinned verified source, or the earliest
 * verified same-year version available at the time of binding. No cross-year fallback. */
export function resolveRevAnnualBudget(workspace: Workspace, current?: Dataset, pinnedId?: string): Dataset | undefined {
  if(!current || current.sourceType!=='REV' || !hasTrustedSourceDate(current)) return undefined;
  const year=current.asOfDate.slice(0,4);
  const eligibleSources=workspace.datasets.filter(d=>eligible(d,year));
  if(year==='2026'){
    const ref=eligibleSources.find(d=>d.workbookSha256===REFERENCE_SHA.REV);
    if(ref) return ref;
  }
  const pinned=eligibleSources.find(d=>d.id===pinnedId);
  if(pinned) return pinned;
  return eligibleSources.filter(d=>d.asOfDate<=current.asOfDate).sort((a,b)=>a.asOfDate.localeCompare(b.asOfDate)||a.importedAt.localeCompare(b.importedAt)||a.id.localeCompare(b.id))[0];
}
const labels:Record<string,string>={annual_total_budget:'Tổng dự toán thu NSNN',annual_land_budget:'Dự toán thu tiền sử dụng đất',annual_nonland_budget:'Dự toán thu trừ tiền sử dụng đất'};
/** Every unequal annual value is reported, even if only one field/locality changes
 * or offsetting changes cancel out in the aggregate. Source datasets stay immutable. */
export function compareRevAnnualBudgets(current?: Dataset, baseline?: Dataset): QualityIssue[] {
  if(!current||!baseline||current.workbookSha256===baseline.workbookSha256||current.asOfDate.slice(0,4)!==baseline.asOfDate.slice(0,4))return [];
  const out:QualityIssue[]=[];
  const old=new Map(baseline.records.map(r=>[r.localityId,r]));
  const fresh=new Map(current.records.map(r=>[r.localityId,r]));
  const pairs:Array<[SourceRecord|undefined,SourceRecord|undefined,boolean]>=Array.from(new Set([...old.keys(),...fresh.keys()])).map(id=>[old.get(id),fresh.get(id),false]);
  pairs.push([baseline.summaryRecord,current.summaryRecord,true]);
  for(const [before,after,summary] of pairs) for(const field of REV_ANNUAL_FIELDS){
    const a=before?.metrics[field],b=after?.metrics[field],x=annualBudgetValue(a),y=annualBudgetValue(b);
    if(x===undefined&&y===undefined)continue;
    if(x!==undefined&&y!==undefined&&x.eq(y))continue;
    const name=summary?'Tổng số khối địa phương':(after||before)!.localityName;
    const localityId=summary?'ALL':(after||before)!.localityId;
    const oldText=x?.toString()??'thiếu',newText=y?.toString()??'thiếu';
    const delta=x!==undefined&&y!==undefined?y.minus(x).toString():null;
    out.push({id:'REV_ANNUAL_BUDGET_'+current.id+'_'+baseline.id+'_'+localityId+'_'+field,ruleId:'REV_ANNUAL_BUDGET_MISMATCH',severity:'WARNING',status:'OPEN',datasetId:current.id,sourceType:'REV',rowId:after?.id??before?.id??'TOTAL',sourceRow:after?.sourceRow??0,localityId,localityName:name,fieldId:field,sourceCell:b?.provenance.cell??'',sourceCells:{baseline:a?.provenance.cell??'',current:b?.provenance.cell??''},observed:y?.toString()??null,expected:x?.toString()??null,delta,explanation:name+' – '+labels[field]+': mốc '+baseline.sourceFilename+' ('+(a?.provenance.cell??'không có ô')+') = '+oldText+'; nguồn mới '+current.sourceFilename+' ('+(b?.provenance.cell??'không có ô')+') = '+newText+' triệu đồng'+(delta!==null?'; chênh '+delta+' triệu đồng':'')+'. Giữ mốc dự toán năm; không sửa dữ liệu gốc.'});
  }
  return out;
}
