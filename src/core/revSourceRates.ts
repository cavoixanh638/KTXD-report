import { Decimal } from './decimal';
import type { Dataset, MetricCellValue, QualityIssue, SourceRecord } from './types';

/** Only the three individual annual ratios on the approved report. Aggregate
 * and period ratios keep their existing calculation rules. */
export const REV_DIRECT_RATES = {
  REV_RATE_Y: { rate:'source_rate_total_y', numerator:'actual_total_revenue', denominator:'annual_total_budget' },
  REV_LAND_RATE_Y: { rate:'source_rate_land_y', numerator:'actual_land_revenue', denominator:'annual_land_budget' },
  REV_NONLAND_RATE_Y: { rate:'source_rate_nonland_y', numerator:'actual_nonland_revenue', denominator:'annual_nonland_budget' },
} as const;
export type RevDirectRate = typeof REV_DIRECT_RATES[keyof typeof REV_DIRECT_RATES];
export function directRevRate(id:string): RevDirectRate | undefined {
  return REV_DIRECT_RATES[id as keyof typeof REV_DIRECT_RATES];
}
export function validRevNumber(cell?:MetricCellValue,unit?:string):Decimal|undefined {
  if(!cell || !['VALUE','ZERO'].includes(cell.state) || cell.normalizedDecimal==null || (unit&&cell.unit!==unit)) return undefined;
  try {const n=new Decimal(cell.normalizedDecimal);return n.isFinite()?n:undefined;} catch{return undefined;}
}
/** Half of the last 0.01 percentage point shown by the default report. The
 * mapping guard still uses its own schema-review tolerance, independently. */
export const REV_RATE_AUDIT_TOLERANCE='0.00005'; // ratio units, = 0.005 percentage point
export function auditRevRate(current:Dataset,record:SourceRecord,fields:RevDirectRate,budget?:Dataset,budgetRecord?:SourceRecord){
  const source=record.metrics[fields.rate],numCell=record.metrics[fields.numerator],denCell=record.metrics[fields.denominator];
  const fixedCell=budgetRecord?.metrics[fields.denominator];
  const ratio=validRevNumber(source,'ratio'),num=validRevNumber(numCell,'million_vnd'),den=validRevNumber(denCell,'million_vnd');
  const fixedDen=budget?validRevNumber(fixedCell,'million_vnd'):undefined;
  const expected=num!==undefined&&den!==undefined&&!den.isZero()?num.div(den):undefined;
  const fixedExpected=num!==undefined&&fixedDen!==undefined&&!fixedDen.isZero()?num.div(fixedDen):undefined;
  const reasons:string[]=[];
  const percentage=(v:Decimal|undefined)=>v===undefined?'không xác định':v.mul(100).toSignificantDigits(12).toString()+'%';
  if(ratio===undefined){
    // A blank with zero denominator is expected; errors or text still require inspection.
    if(!den?.isZero() || (source&&source.state!=='MISSING'))reasons.push('Ô tỷ lệ nguồn '+(source?.provenance.cell??'(chưa xác định cột)')+' '+(source?.state==='FORMULA_ERROR'?'lỗi công thức':source?.state==='INVALID'?'không phải số hợp lệ':'thiếu số liệu')+'; không tự tính bù.');
  }else{
    if(expected===undefined)reasons.push('Không đủ toán hạng hợp lệ hoặc dự toán bằng 0 để kiểm chứng tỷ lệ nguồn.');
    else if(ratio.minus(expected).abs().gt(REV_RATE_AUDIT_TOLERANCE))reasons.push('Tỷ lệ nguồn '+percentage(ratio)+' khác phép đối chiếu cùng file '+percentage(expected)+'.');
    if(budget&&budget.id!==current.id){
      if(fixedExpected!==undefined&&ratio.minus(fixedExpected).abs().gt(REV_RATE_AUDIT_TOLERANCE))reasons.push('Tỷ lệ nguồn '+percentage(ratio)+' khác phép đối chiếu theo dự toán mốc '+percentage(fixedExpected)+'.');
      else if(fixedDen===undefined||fixedDen.isZero())reasons.push('Không đủ dự toán mốc hợp lệ để đối chiếu tỷ lệ.');
    }
  }
  const ruleId=ratio===undefined?'REV_SOURCE_RATE_MISSING_OR_ERROR':'REV_SOURCE_RATE_CHECK';
  const issue:QualityIssue|undefined=reasons.length?{
    id:ruleId+'_'+current.id+'_'+record.localityId+'_'+fields.rate,ruleId,severity:'WARNING',status:'OPEN',datasetId:current.id,sourceType:'REV',
    rowId:record.id,sourceRow:record.sourceRow,localityId:record.localityId,localityName:record.localityName,fieldId:fields.rate,
    sourceCell:source?.provenance.cell??'',sourceCells:{rate:source?.provenance.cell??'',actual:numCell?.provenance.cell??'',currentBudget:denCell?.provenance.cell??'',fixedBudget:fixedCell?.provenance.cell??''},
    observed:ratio?.mul(100).toString()??null,expected:expected?.mul(100).toString()??null,
    delta:ratio!==undefined&&expected!==undefined?ratio.minus(expected).mul(100).toString():null,threshold:'0.005',
    explanation:current.sourceFilename+' / '+current.sourceSheet+': '+reasons.join(' ')+' Số kiểm tra không thay thế tỷ lệ nguồn.'+(budget&&budget.id!==current.id?' Mốc dự toán: '+budget.sourceFilename+'.':''),
  }:undefined;
  return {source,numCell,denCell,fixedCell,ratio,num,den,fixedDen,expected,fixedExpected,issue};
}
export function collectRevSourceRateIssues(current?:Dataset,budget?:Dataset):QualityIssue[]{
  if(!current)return [];
  const fixed=new Map(budget?.records.map(r=>[r.localityId,r])??[]);
  return current.records.flatMap(rec=>Object.values(REV_DIRECT_RATES).flatMap(fields=>{
    const issue=auditRevRate(current,rec,fields,budget,fixed.get(rec.localityId)).issue;
    return issue?[issue]:[];
  }));
}
export function isRevSourceRateIssue(issue:QualityIssue):boolean {
  return issue.ruleId==='REV_SOURCE_RATE_CHECK'||issue.ruleId==='REV_SOURCE_RATE_MISSING_OR_ERROR';
}
