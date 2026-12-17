/** The comparison source is separate from the three current reporting sources. */
import type { Dataset, ReportSession, Workspace } from './types';
import { disbScope, hasTrustedSourceDate, sourceEligibilityProblem } from './latestSources';
import { annualBudgetValue } from './revAnnualBudget';
import { normalizedHeader, sourceMappingProblem } from './sourceValidation';

export type AssignmentComparisonKind = 'REV' | 'DISB';
export const ASSIGNMENT_VALUE_FIELD='assignment_original_amount';

export function assignmentComparisonEnabled(session: ReportSession, kind: AssignmentComparisonKind): boolean {
  return kind === 'REV' ? session.settings.showRevAssignmentComparison === true
    : session.settings.showDisbPlanAdjustmentComparison === true;
}

export function assignmentOriginalValue(source:Dataset,kind:AssignmentComparisonKind,localityId:string) {
  if(source.sourceType!==kind)return undefined;
  const rows=source.records.filter(r=>r.localityId===localityId);
  const m=rows.length===1?rows[0].metrics[ASSIGNMENT_VALUE_FIELD]:undefined;
  return annualBudgetValue(m)!==undefined ? m : undefined;
}

export function assignmentBaselineProblem(kind:AssignmentComparisonKind, original?:Dataset, current?:Dataset):string|undefined {
  if(!current||current.sourceType!==kind||!hasTrustedSourceDate(current))return 'Cần gắn và xác nhận ngày chốt của nguồn hiện hành.';
  const cp=sourceEligibilityProblem(current);
  if(cp)return 'Nguồn hiện hành chưa đủ điều kiện: '+cp;
  if(!original||original.sourceType!==kind||!original.assignmentComparisonOnly||!original.assignmentComparisonBasis)
    return 'Chưa nạp Excel gốc đã xác minh đúng loại để so sánh.';
  if(!/\.xlsx$/i.test(original.sourceFilename))return 'Cần nạp tệp Excel .xlsx gốc.';
  if(original.workbookSha256===current.workbookSha256)return 'File gốc so sánh phải khác file hiện hành.';
  if(!/^20\d{2}$/.test(original.assignmentFiscalYear??''))return 'Năm giao chỉ tiêu của Excel gốc chưa được xác nhận.';
  const mappingProblem=sourceMappingProblem(original);
  if(mappingProblem)return mappingProblem;
  if(original.assignmentFiscalYear!==current.asOfDate.slice(0,4))return 'File gốc phải cùng năm với nguồn hiện hành.';
  const baseColumn=original.sourceValidation?.columns.find(c=>c.field===ASSIGNMENT_VALUE_FIELD);
  const currentField=kind==='REV'?'annual_total_budget':'adjusted_total_plan';
  const activeColumn=current.sourceValidation?.columns.find(c=>c.field===currentField);
  for(const [ds,column] of [[original,baseColumn],[current,activeColumn]] as const){
    const years=new Set(Array.from(normalizedHeader(column?.header).matchAll(/\bnam (20\d{2})\b/g),m=>m[1]));
    if(years.size&&(years.size!==1||!years.has(ds.assignmentFiscalYear??ds.asOfDate.slice(0,4))))return 'Năm dự toán/kế hoạch ghi trong tiêu đề không khớp năm chốt dữ liệu.';
  }
  if(!baseColumn||baseColumn.unit!=='million_vnd')return 'Không xác minh được cột giao và đơn vị triệu đồng trong Excel gốc.';
  if(kind==='DISB'&&(disbScope(current)==='UNKNOWN'||original.assignmentDisbScope!==disbScope(current)))
    return 'File gốc phải cùng phạm vi vốn (tổng vốn hoặc phân cấp xã) với nguồn hiện hành.';
  if(!current.records.some(r=>assignmentOriginalValue(original,kind,r.localityId)))
    return 'File gốc không có số giao hợp lệ ở địa phương nào cùng nguồn hiện hành.';
  return undefined;
}

export function resolveAssignmentBaseline(workspace:Workspace,session:ReportSession,kind:AssignmentComparisonKind,current?:Dataset):Dataset|undefined{
  if(!assignmentComparisonEnabled(session,kind))return undefined;
  const id=session.assignmentOriginals?.[kind];
  const candidate=workspace.datasets.find(d=>d.id===id&&d.assignmentComparisonOnly===true);
  return candidate&&!assignmentBaselineProblem(kind,candidate,current)?candidate:undefined;
}
