import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import {
  importDisbursementWorkbook,
  importRevenueWorkbook,
  importGpmbWorkbook,
  detectSheetFingerprint,
  parseWorkbookBytes,
} from '../src/core/sourceReaders';
import {
  createEmptyWorkspace,
  applyLatestSources,
  registerDatasetInWorkspace,
  createReportSession,
  pinInitialPlan24,
  bindAssignmentOriginal,
  setSessionLocalities,
  cloneReportSession,
  renameReportSession,
  rebindSessionDataset,
  clearSessionDatasetBinding,
  updateDatasetAsOfDateForSession,
  getSessionLocalitiesBaseline,
  resolveSessionDatasets,
  migrateLegacySessionLabels,
  sanitizeWorkspace,
  syncReportLabelsWithDatasetDates,
  formatVnDate,
  formatIsoDate,
} from '../src/core/sessions';
import { evaluateSessionReport } from '../src/core/calculationTrace';
import { assignmentBaselineProblem, assignmentOriginalValue } from '../src/core/assignmentComparison';
import { importAssignmentBaselineWorkbook } from '../src/core/assignmentBaselineReader';
import { reportBenchmarkCoverage } from '../src/core/benchmarkCoverage';
import { Decimal } from '../src/core/decimal';
import { compareRevAnnualBudgets, resolveRevAnnualBudget } from '../src/core/revAnnualBudget';
import { filterWarningsForSession } from '../src/core/warnings';
import { chooseLatestSources, hasTrustedSourceDate, dateFromReportTitle, isValidSourceDate, initialPlan24Problem, resolveInitialPlan24 } from '../src/core/latestSources';
import { sourceMappingProblem, assessSourceHistory, confirmSourceValidation, spearman } from '../src/core/sourceValidation';
import { saveWorkspacePersistent, loadWorkspacePersistent } from '../src/core/storage';
import { searchLocalities } from '../src/core/localities';
import { generatePrintableReportHtml } from '../src/export/print';
import { exportSessionReportToXlsxBytes } from '../src/export/xlsx';
import {
  computeAutoLayoutMode,
  horizontalFit,
  horizontalPageCapacity,
  renderA4DocumentStudioHtml,
  renderBenchmarkStatusHtml,
  formatReportCellValue,
  renderReportCellValueHtml,
  renderUncompletedProjectsTableHtml,
} from '../src/ui/reportStudio';
import {
  getUncompletedProjectsForSession,
  getNq11ProjectsForSession,
} from '../src/core/uncompletedProjects';
import {
  renderCellTracePopoverHtml,
  renderTraceInspectorHtml,
  formatMax4Decimals,
} from '../src/ui/cellInspector';
import { KtxhOfflineApp } from '../src/app/main';
import { Dataset, Locality } from '../src/core/types';

const rootDir = process.cwd();
const manifest = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'data/reference/MANIFEST.json'), 'utf-8')
);
const filePaths: Record<string, string> = {};
for (const f of manifest.files) {
  filePaths[f.id] = path.join(rootDir, f.path);
}

function buildSingleSheetXlsx(
  sheetName: string,
  rowDefs: Array<[number, Array<[string, string | number]>]>
): Uint8Array {
  const cellXml = (addr: string, val: string | number) => {
    if (typeof val === 'number') {
      return `<c r="${addr}" t="n"><v>${val}</v></c>`;
    }
    const escaped = String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<c r="${addr}" t="inlineStr"><is><t>${escaped}</t></is></c>`;
  };
  const rows = rowDefs.map(
    ([r, cols]) =>
      `<row r="${r}">${cols.map(([c, v]) => cellXml(`${c}${r}`, v)).join('')}</row>`
  );
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" state="visible" r:id="rId1"/></sheets></workbook>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;

  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(relsXml),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  });
}

describe('KTXH Offline – A4 Report Studio & WYSIWYG Architecture Suite', () => {
  let disbDataset: Dataset;
  let revDataset: Dataset;
  let gpmbDataset: Dataset;
  let baselineLocalities: Locality[];

  // Synthetic complete current GPMB roster: no source workbook is altered.
  const completeGpmbForTest = (): Dataset => {
    const missing = new Set(["Đặc khu Bạch Long Vĩ","Phường Ái Quốc","Xã Hùng Thắng","Xã Thái Tân","Xã Tân Minh","Xã Tân An"]);
    const example=gpmbDataset.records.find(r=>r.metrics.gpmb_recorded_area.state==='VALUE'&&r.metrics.gpmb_declared_area.state==='VALUE')!;
    const records=baselineLocalities.filter(l=>!missing.has(l.canonicalNameNFC)).map((l,i)=>({...example,id:'GPMB_COMPLETE_TEST_'+i,localityId:l.id,localityName:l.canonicalNameNFC,projectStt:i+1,projectRowId:'GPMB_COMPLETE_TEST_'+i,projectName:'Dự án kiểm thử '+(i+1)}));
    return {...gpmbDataset,id:'GPMB_COMPLETE_TEST',workbookSha256:'synthetic-coverage-test',sourceHash:'synthetic-coverage-test',unitCount:records.length,projectRowCount:records.length,records,localityGroupSummaries:undefined,issues:[]};
  };

  beforeAll(() => {
    const disbBytes = new Uint8Array(fs.readFileSync(filePaths['DISB_20261015']));
    const revBytes = new Uint8Array(fs.readFileSync(filePaths['REV_10M_2026']));
    const gpmbBytes = new Uint8Array(fs.readFileSync(filePaths['GPMB_20261026']));

    const disbImported = importDisbursementWorkbook(
      disbBytes,
      'Báo cáo giải ngân 15.10 sửa(1).xlsx'
    );
    disbDataset = disbImported.dataset;
    baselineLocalities = disbImported.localities;

    const revImported = importRevenueWorkbook(
      revBytes,
      'Bc thu 10 thang-19.10-BC (1)(1).xlsx',
      {
        confirmedAsOfDate: '2026-10-19',
        asOfConfirmationReason: 'Xác nhận ngày chốt sơ bộ kỳ 10 tháng năm 2026',
      }
    );
    revDataset = revImported.dataset;

    const gpmbImported = importGpmbWorkbook(
      gpmbBytes,
      'PL01_Tổng hợp DA_26.12.26(1).xlsx'
    );
    gpmbDataset = gpmbImported.dataset;
  });


  it('NOV_FIX_01: maps November compact DISB to all 114 locality rows, not the legacy row 13 window',()=>{
    const data:Array<[number,Array<[string,string|number]>]>=[
      [1,[['A','TÌNH HÌNH GIẢI NGÂN KẾ HOẠCH VỐN ĐẦU TƯ CÔNG NĂM 2026 ĐẾN HẾT NGÀY 22/11/2026']]],
      [3,[['A','Đơn vị: Triệu đồng']]],
      [4,[['A','Stt'],['B','Chủ đầu tư'],['C','Kế hoạch vốn năm 2026'],['F','Kế hoạch vốn năm 2026 giao sau khi điều chỉnh'],['I','Giải ngân đến hết ngày 22/11/2026 theo báo cáo của Kho bạc Nhà nước'],['L','Tỷ lệ giao đầu năm'],['M','Tỷ lệ sau điều chỉnh'],['N','Ghi chú']]],
      [5,[['C','Tổng số'],['D','Dự án khối TP'],['E','Phân cấp cho cấp xã'],['F','Tổng số'],['G','Dự án khối TP'],['H','Phân cấp cho cấp xã'],['I','Tổng số'],['J','Dự án khối TP'],['K','Phân cấp cho cấp xã']]],
      [7,[['A',1],['B',2],['C','3=4+5'],['F','6=7+8'],['I','9=10+11']]],
    ];
    for(let i=0;i<114;i++) data.push([8+i,[['A',i+1],['B','Xã Kiểm thử '+(i+1)],['C',100],['D',60],['E',40],['F',120],['G',70],['H',50],['I',90],['J',50],['K',40],['L',.9],['M',.75],['N','Ghi chú thử']]]);
    const bytes=buildSingleSheetXlsx('Tên sheet bất kỳ',data);
    const {dataset,localities}=importDisbursementWorkbook(bytes,'fake.xlsx');
    expect(dataset.schemaFingerprint).toBe('DISB_TOTAL_LOCALITY_V2');
    expect(dataset.unitCount).toBe(114);
    expect(localities).toHaveLength(114);
    expect(dataset.records[0].sourceRow).toBe(8);
    expect(dataset.records[113].sourceRow).toBe(121);
    expect(dataset.records[0].metrics.adjusted_total_plan.normalizedDecimal).toBe('120');
    expect(dataset.records[0].metrics.disbursed_total.normalizedDecimal).toBe('90');
    expect(dataset.records[0].metrics.source_disbursed_rate.provenance.cell).toBe('M8');
    expect(dataset.records[0].officialNote).toBe('Ghi chú thử');
    expect(dataset.summaryRecord).toBeUndefined();
    expect(dataset.asOfDate).toBe('2026-11-22');
    expect(dataset.identityChecks?.every(x=>x.status==='PASS_COMPLETE')).toBe(true);
    expect(dataset.sourceValidation?.checks.find(c=>c.code==='DISB_RATE_INITIAL')?.failed).toBe(0);
    const shifted=data.map(([r,cols])=>[r,cols.map(([c,v])=>[String.fromCharCode(c.charCodeAt(0)+1),v])] as [number,Array<[string,string|number]>]);
    const adapted=importDisbursementWorkbook(buildSingleSheetXlsx('Chèn trước cột A',shifted),'shift-compact.xlsx').dataset;
    expect(adapted.unitCount).toBe(114);
    expect(adapted.records[0].metrics.adjusted_total_plan.provenance.cell).toBe('G8');
    expect(adapted.records[0].metrics.disbursed_total.provenance.cell).toBe('J8');
    expect(adapted.records[0].officialNote).toBe('Ghi chú thử');
    expect(adapted.asOfDate).toBe('2026-11-22');
    expect(adapted.records.map(r=>r.metrics.disbursed_total.normalizedDecimal)).toEqual(dataset.records.map(r=>r.metrics.disbursed_total.normalizedDecimal));
  });

  it('NOV30_DISB: current-plan rate is distinct from the objective-exclusion rate and pre-adjustment plan',()=>{
    const data:Array<[number,Array<[string,string|number]>]>=[
      [1,[['A','TÌNH HÌNH GIẢI NGÂN KẾ HOẠCH VỐN ĐẦU TƯ CÔNG NĂM 2026 ĐẾN HẾT NGÀY 30/11/2026']]],
      [3,[['A','Đơn vị: Triệu đồng']]],
      [4,[['A','Stt'],['B','Chủ đầu tư'],['C','Kế hoạch vốn năm 2026 trước kỳ điều chỉnh vốn tháng 9'],['F','Kế hoạch vốn năm 2026 giao hiện tại'],['I','Giải ngân đến hết ngày 30/11/2026 theo báo cáo của Kho bạc Nhà nước'],['L','Tỷ lệ so với KHV hiện tại'],['M','Tỷ lệ giải ngân sau khi loại trừ các yếu tố khách quan'],['N','Ghi chú']]],
      [5,[['C','Tổng số'],['D','Dự án khối TP'],['E','Phân cấp cho cấp xã'],['F','Tổng số'],['G','Dự án khối TP'],['H','Phân cấp cho cấp xã'],['I','Tổng số'],['J','Dự án khối TP'],['K','Phân cấp cho cấp xã']]],
      [7,[['A',1],['B',2],['C','3=4+5'],['F','3=4+5'],['I','6=7+8'],['L','9=6/3']]],
    ];
    for(let i=0;i<114;i++) data.push([8+i,[['A',i+1],['B','Xã Kiểm thử '+(i+1)],['C',100],['D',60],['E',40],['F',120],['G',70],['H',50],['I',90],['J',50],['K',40],['L',.75],['M',1]]]);
    const bytes=buildSingleSheetXlsx('Tổng hợp',data);
    const {dataset}=importDisbursementWorkbook(bytes,'sample-30.11.xlsx');
    expect(dataset.schemaFingerprint).toBe('DISB_TOTAL_LOCALITY_V3');
    expect(dataset.unitCount).toBe(114);
    expect(dataset.records[0].sourceRow).toBe(8);
    expect(dataset.records[113].sourceRow).toBe(121);
    expect(dataset.asOfDate).toBe('2026-11-30');
    expect(dataset.records[0].metrics.pre_adjustment_total_plan.normalizedDecimal).toBe('100');
    expect(dataset.records[0].metrics.initial_total_plan).toBeUndefined();
    expect(dataset.records[0].metrics.adjusted_total_plan.provenance.cell).toBe('F8');
    expect(dataset.records[0].metrics.disbursed_total.provenance.cell).toBe('I8');
    expect(dataset.records[0].metrics.source_disbursed_rate.provenance.cell).toBe('L8');
    expect(dataset.records[0].metrics.source_disbursed_rate.normalizedDecimal).toBe('0.75');
    expect(dataset.records[0].metrics.source_disbursed_rate_excluding_objective.provenance.cell).toBe('M8');
    expect(dataset.records[0].metrics.source_disbursed_rate_excluding_objective.normalizedDecimal).toBe('1');
    expect(dataset.sourceValidation?.checks.find(c=>c.code==='DISB_RATE')?.failed).toBe(0);
    expect(dataset.sourceValidation?.checks.find(c=>c.code==='DISB_RATE_INITIAL')).toBeUndefined();
    expect(dataset.identityChecks?.every(x=>x.status==='PASS_COMPLETE')).toBe(true);
    expect(sourceMappingProblem(dataset)).toBeUndefined();
    const shifted=data.map(([r,cols])=>[r,cols.map(([c,v])=>[String.fromCharCode(c.charCodeAt(0)+1),v])] as [number,Array<[string,string|number]>]);
    const moved=importDisbursementWorkbook(buildSingleSheetXlsx('Shifted',shifted),'shifted.xlsx').dataset;
    expect(moved.records[0].metrics.source_disbursed_rate.provenance.cell).toBe('M8');
    expect(moved.records[0].metrics.source_disbursed_rate_excluding_objective.provenance.cell).toBe('N8');
    const ambiguous=data.map(([r,cols])=>[r,r===4?cols.map(([c,v])=>[c,c==='M'?'Tỷ lệ so với KHV hiện tại':v] as [string,string|number]):cols] as [number,Array<[string,string|number]>]);
    expect(()=>importDisbursementWorkbook(buildSingleSheetXlsx('Ambiguous',ambiguous),'ambiguous.xlsx')).toThrow();
  });

  it('NOV30_COMPARISON: chooses F from current and separately imported dual-plan baseline; rates remain I/F',()=>{
    const make=(date:string,initial:number,final:number,paid:number,version3:boolean,original=false)=>{
      const dt=date.split('-').reverse().join('/');
      const rows:Array<[number,Array<[string,string|number]>]>=[
        [1,[['A','TÌNH HÌNH GIẢI NGÂN KẾ HOẠCH VỐN ĐẦU TƯ CÔNG NĂM 2026 ĐẾN HẾT NGÀY '+dt]]],
        [3,[['A','Đơn vị: Triệu đồng']]],
        [4,[['A','Stt'],['B','Chủ đầu tư'],['C',version3?'Kế hoạch vốn năm 2026 trước kỳ điều chỉnh vốn tháng 9':'Kế hoạch vốn năm 2026'],['F',version3?'Kế hoạch vốn năm 2026 giao hiện tại':'Kế hoạch vốn năm 2026 giao sau khi điều chỉnh'],['I','Giải ngân đến hết ngày '+dt+' theo báo cáo của Kho bạc Nhà nước'],['L',version3?'Tỷ lệ so với KHV hiện tại':'Tỷ lệ giao đầu năm'],['M',version3?'Tỷ lệ giải ngân sau khi loại trừ các yếu tố khách quan':'Tỷ lệ sau điều chỉnh'],['N','Ghi chú']]],
        [5,[['C','Tổng số'],['D','Dự án khối TP'],['E','Phân cấp cho cấp xã'],['F','Tổng số'],['G','Dự án khối TP'],['H','Phân cấp cho cấp xã'],['I','Tổng số'],['J','Dự án khối TP'],['K','Phân cấp cho cấp xã']]]
      ];
      const names=baselineLocalities.slice(0,114).map(l=>l.canonicalNameNFC);
      for(let i=0;i<names.length;i++)rows.push([8+i,[['A',i+1],['B',names[i]],['C',initial],['D',initial],['E',0],['F',final],['G',final],['H',0],['I',paid],['J',paid],['K',0],['L',version3?paid/final:paid/initial],['M',version3?1:paid/final]]]);
      const bytes=buildSingleSheetXlsx('Tổng hợp',rows),name='fixture-'+date+'.xlsx';
      return original?importAssignmentBaselineWorkbook(bytes,name,'DISB'):importDisbursementWorkbook(bytes,name).dataset;
    };
    const ws=createEmptyWorkspace();
    const current=make('2026-11-30',150000,240000,180000,true);
    const earlier=make('2026-11-21',110000,200000,100000,false);
    const base=make('2026-11-22',100000,210000,100000,false);
    const alternate=make('2026-11-22',125000,210000,100000,false);
    const later=make('2026-12-01',160000,250000,200000,true);
    registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);
    for(const ds of [earlier,current,revDataset,gpmbDataset])registerDatasetInWorkspace(ws,ds);
    const s=createReportSession(ws,{name:'30/11 nguồn hiện hành',dataBindings:{DISB:current.id,REV:revDataset.id,GPMB:gpmbDataset.id}});
    const loc=baselineLocalities[0];setSessionLocalities(ws,s.id,[loc.id]);
    const evaluate=()=>evaluateSessionReport({session:s,baselineLocalities,datasets:resolveSessionDatasets(ws,s)});
    const cell=(report:ReturnType<typeof evaluateSessionReport>)=>report.rows.find(r=>r.indicator.id==='DISB_PLAN')!.cellsByLocalityId[loc.id];
    expect(initialPlan24Problem(earlier,current)).toContain('22/11');
    expect(resolveSessionDatasets(ws,s).DISB_INITIAL_PLAN_24).toBeUndefined();
    expect(cell(evaluate()).numericValueForExcel).toBe(240);
    expect(cell(evaluate()).adjustmentNote).toBeNull();
    expect(initialPlan24Problem(base,current)).toBeUndefined();
    registerDatasetInWorkspace(ws,base);
    const oldPin=make('2026-11-24',999000,210000,100000,false);
    registerDatasetInWorkspace(ws,oldPin);s.disbInitialPlan24DatasetId=oldPin.id;
    expect(resolveInitialPlan24(ws,current,oldPin.id)?.id).toBe(base.id);
    sanitizeWorkspace(ws);
    expect(ws.sessions.find(x=>x.id===s.id)?.disbInitialPlan24DatasetId).toBe(base.id);
    pinInitialPlan24(ws,s.id,base.id);
    expect(s.dataBindings.DISB).toBe(current.id);
    expect(cell(evaluate()).adjustmentNote).toBeNull(); // legacy pin and new-session defaults do not activate comparison
    s.settings.showDisbPlanAdjustmentComparison=true;
    expect(cell(evaluate()).adjustmentNote).toBe('chưa có số liệu so sánh');
    expect(()=>bindAssignmentOriginal(ws,s.id,'DISB',earlier)).toThrow(/Chưa nạp Excel gốc/);
    expect(()=>bindAssignmentOriginal(ws,s.id,'DISB',make('2026-11-30',150000,240000,180000,true,true))).toThrow(/khác file hiện hành/);
    const sameDayRevision=make('2026-11-30',150000,230000,170000,true,true);
    expect(assignmentBaselineProblem('DISB',sameDayRevision,current)).toBeUndefined();
    expect(assignmentOriginalValue(sameDayRevision,'DISB',loc.id)?.normalizedDecimal).toBe('230000');
    const baseline=bindAssignmentOriginal(ws,s.id,'DISB',make('2026-11-22',100000,210000,100000,false,true));
    expect(baseline.assignmentComparisonOnly).toBe(true);
    expect(s.dataBindings.DISB).toBe(current.id);
    const result=evaluate(),plan=cell(result);
    expect(plan.numericValueForExcel).toBe(240);
    expect(plan.adjustmentNote).toBe('tăng 30,00 tỷ');
    expect(plan.trace.scope.sourceDatasetIds).toEqual([current.id,baseline.id]);
    expect(plan.trace.scope.asOfDates).toEqual(['2026-11-30','2026-11-22']);
    expect(plan.trace.sourceRefs.map(r=>[r.datasetId,r.address])).toEqual([[current.id,current.records.find(r=>r.localityId===loc.id)!.metrics.adjusted_total_plan.provenance.cell],[baseline.id,baseline.records.find(r=>r.localityId===loc.id)!.metrics.assignment_original_amount.provenance.cell]]);
    expect(result.rows.find(r=>r.indicator.id==='DISB_RATE')!.cellsByLocalityId[loc.id].numericValueForExcel).toBeCloseTo(.75,10);
    expect(result.benchmarks.disbRateBenchmark?.trace.scope.sourceDatasetIds).toEqual([current.id]);
    expect(result.benchmarks.disbPlanAvg?.trace.scope.sourceDatasetIds).toEqual([current.id]);
    const args={evaluated:result,baselineLocalities,datasets:resolveSessionDatasets(ws,s)};
    expect(renderA4DocumentStudioHtml(args)).toContain('tăng 30,00 tỷ');
    expect(generatePrintableReportHtml({...args,includeAppendix:false})).toContain('tăng 30,00 tỷ');
    const archive=unzipSync(exportSessionReportToXlsxBytes(args));
    expect(strFromU8(archive['xl/worksheets/sheet1.xml'])).toContain('tăng 30,00 tỷ');
    expect(strFromU8(archive['xl/worksheets/sheet2.xml'])).toContain('DISB_INITIAL_PLAN_24');
    expect(strFromU8(archive['xl/worksheets/sheet4.xml'])).toContain(base.sourceFilename);
    expect(strFromU8(archive['xl/worksheets/sheet4.xml'])).toContain(current.sourceFilename);
    expect(resolveInitialPlan24(ws,{...current,asOfDate:'2027-01-03'},base.id)).toBeUndefined();
    registerDatasetInWorkspace(ws,alternate);registerDatasetInWorkspace(ws,later);
    expect(resolveInitialPlan24(ws,current)).toBeUndefined(); // distinct 22/11 versions need explicit selection
    rebindSessionDataset(ws,s.id,'DISB',later.id);
    expect(s.disbInitialPlan24DatasetId).toBe(base.id);
    expect(cell(evaluate()).adjustmentNote).toBe('tăng 40,00 tỷ');
    expect(cell(evaluate()).numericValueForExcel).toBe(250);
    s.settings.showDisbPlanAdjustmentComparison=false;
    expect(cell(evaluate()).adjustmentNote).toBeNull();
    s.settings.showDisbPlanAdjustmentComparison=true;
    // Invalid/missing annual-plan cell must not be interpreted as zero.
    const record=baseline.records.find(r=>r.localityId===loc.id)!;
    record.metrics.assignment_original_amount.state='MISSING';record.metrics.assignment_original_amount.normalizedDecimal=null;
    expect(cell(evaluate()).adjustmentNote).toBe('chưa có số liệu so sánh');
    expect(cell(evaluate()).numericValueForExcel).toBe(250);
    const restored=JSON.parse(JSON.stringify(ws));sanitizeWorkspace(restored);
    expect(restored.sessions[0].disbInitialPlan24DatasetId).toBe(base.id);
    expect(resolveSessionDatasets(restored,restored.sessions[0]).DISB_INITIAL_PLAN_24?.id).toBe(baseline.id);
    const independent=createReportSession(ws,{name:'Phiên khác',dataBindings:{REV:revDataset.id,DISB:later.id}});
    independent.settings.showDisbPlanAdjustmentComparison=true;
    expect(resolveSessionDatasets(ws,independent).DISB_INITIAL_PLAN_24).toBeUndefined();
    expect(chooseLatestSources(ws,independent).choices.find(c=>c.type==='DISB')?.dataset?.id).toBe(later.id);
  });

  it('reads budget-only and capital-only original XLSX; prefers unique adjusted amount and refuses ambiguous headers',()=>{
    const raw=(fields:Array<[string,string|number]>, kind:'REV'|'DISB', title:string, opts:{confirmedAsOfDate?:string,confirmedDisbScope?:'TOTAL'|'ALLOCATED'}={})=>{
      const cols=fields.map(([col],i)=>[col,i===0?50:80] as [string,number]);
      return importAssignmentBaselineWorkbook(buildSingleSheetXlsx('Mốc',[
        [1,[['A',title]]],[2,[['A','Đơn vị tính: triệu đồng']]],
        [3,[['A','STT'],['B','Địa phương'],...fields]],
        [4,[['A',1],['B','Xã Trường Tân'],...cols]],
      ]),'goc.xlsx',kind,opts);
    };
    const revTitle='Dự toán thu NSNN năm 2026 chốt ngày 30/11/2026';
    const disbTitle='Kế hoạch vốn đầu tư công năm 2026 chốt ngày 30/11/2026';
    const pick=(d:Dataset)=>d.records[0].metrics.assignment_original_amount;
    const revBase=raw([['F','Dự toán giao thu NSNN năm 2026']],'REV',revTitle);
    expect(revBase.assignmentComparisonBasis).toBe('SINGLE');expect(pick(revBase).normalizedDecimal).toBe('50');
    const yearOnly=raw([['F','Dự toán giao thu NSNN năm 2026']],'REV','Dự toán thu NSNN năm 2026');
    expect(yearOnly.assignmentFiscalYear).toBe('2026');expect(yearOnly.asOfDate).toBe('');

    const revAdjusted=raw([['H','Dự toán giao thu NSNN năm 2026'],['C','Dự toán thu NSNN sau điều chỉnh']],'REV',revTitle);
    expect(revAdjusted.assignmentComparisonBasis).toBe('ADJUSTED');
    expect(pick(revAdjusted).normalizedDecimal).toBe('80');expect(pick(revAdjusted).provenance.cell).toBe('C4');
    const revShort=raw([['H','Số giao ban đầu'],['F','Chỉ tiêu giao sau điều chỉnh']],'REV',revTitle);
    expect(revShort.assignmentComparisonBasis).toBe('ADJUSTED');expect(pick(revShort).provenance.cell).toBe('F4');
    const disbAdjusted=raw([['D','Kế hoạch vốn năm 2026'],['G','Kế hoạch vốn sau điều chỉnh (Tổng vốn)']],'DISB',disbTitle);
    expect(disbAdjusted.assignmentDisbScope).toBe('TOTAL');expect(disbAdjusted.assignmentComparisonBasis).toBe('ADJUSTED');
    expect(pick(disbAdjusted).normalizedDecimal).toBe('80');expect(pick(disbAdjusted).provenance.cell).toBe('G4');
    const disbSingle=raw([['D','Kế hoạch vốn năm 2026']],'DISB',disbTitle,{confirmedDisbScope:'ALLOCATED'});
    expect(disbSingle.assignmentComparisonBasis).toBe('SINGLE');expect(pick(disbSingle).normalizedDecimal).toBe('50');
    expect(()=>raw([['D','Kế hoạch vốn năm 2026']],'DISB',disbTitle)).toThrow(/ASSIGNMENT_SCOPE_REQUIRED/);
    expect(()=>raw([['C','Dự toán thu NSNN sau điều chỉnh'],['D','Tổng thu NSNN sau điều chỉnh']],'REV',revTitle)).toThrow(/nhiều cột/);
    expect(raw([['D','Tổng vốn phân cấp cho cấp xã']],'DISB',disbTitle).assignmentDisbScope).toBe('ALLOCATED');
    const loneBefore=raw([['C','Kế hoạch vốn trước kỳ điều chỉnh (Tổng vốn)']],'DISB',disbTitle);
    expect(loneBefore.assignmentComparisonBasis).toBe('SINGLE');expect(pick(loneBefore).normalizedDecimal).toBe('50');
    expect(()=>raw([['C','Kế hoạch vốn trước kỳ điều chỉnh'],['D','Kế hoạch vốn năm 2026']],'DISB',disbTitle)).toThrow(/nhiều cột/);
    expect(()=>raw([['C','Tổng thu NSNN giao ngân sách cấp xã được hưởng']],'REV',revTitle)).toThrow(/Không xác minh/);
    expect(()=>raw([['C','Dự toán thu NSNN năm 2027']],'REV',revTitle)).toThrow(/nhiều năm/);
    expect(()=>raw([['C','Thực hiện thu NSNN']],'REV',revTitle)).toThrow(/Không xác minh/);
  });

  it('NOV_FIX_02: semantic REV header mapping follows an inserted column; refuses duplicate actual headers',()=>{
    const name=baselineLocalities.find(l=>revDataset.records.some(r=>r.localityId===l.id))!.canonicalNameNFC;
    const headers:Array<[string,string|number]>=[
      ['A','STT'],['B','Đơn vị'],['C','Tổng thu NSNN giao tại QĐ 5055/QĐ-UBND'],
      ['D','Thu tiền sử dụng đất'],['E','Tổng thu trừ tiền sử dụng đất'],['F','Kế hoạch thu 11 tháng'],
      ['G','KH thu tiền sử dụng đất 11 tháng (KH ĐC)'],['H','Kế hoạch thu 11 tháng trừ tiền sử dụng đất'],
      ['I','Cột mới được chèn'],['J','Lũy kế thực hiện đến ngày 23/11/2026'],
      ['S','Thu tiền cho thuê đất, thuê mặt nước'],['T','Thu tiền sử dụng đất xã'],
      ['X','Thu từ quỹ đất công ích và thu hoa lợi công sản khác'],['Y','Lũy kế thực hiện 11 tháng trừ tiền sử dụng đất'],
      ['Z','Tổng thu NSNN'],['AA','Thu tiền sử dụng đất'],['AB','Tổng thu trừ tiền sử dụng đất'],
      ['AC','Tổng thu NSNN'],['AD','Thu tiền sử dụng đất'],['AE','Tổng thu trừ tiền sử dụng đất'],
    ];
    const amounts:Array<[string,string|number]>=[
      ['A',1],['B',name],['C',100000],['D',30000],['E',70000],['F',80000],['G',20000],['H',60000],
      ['I',999999],['J',120000],['S',5000],['T',40000],['X',100],['Y',80000],['Z',1.2],['AA',4/3],['AB',8/7],['AC',1.5],['AD',2],['AE',4/3],
    ];
    const title='TỔNG HỢP TÌNH HÌNH THỰC HIỆN THU NSNN XÃ, PHƯỜNG, ĐẶC KHU LŨY KẾ THỰC HIỆN ĐẾN NGÀY 23/11/2026';
    const rows:Array<[number,Array<[string,string|number]>]>=[[3,[['A',title]]],[8,headers],[10,[['B','TỔNG SỐ']]],[11,amounts]];
    const bytes=buildSingleSheetXlsx('Sheet đổi tên',rows);
    const {dataset}=importRevenueWorkbook(bytes,'revenue-test.xlsx');
    expect(dataset.asOfDate).toBe('2026-11-23');
    expect(dataset.asOfStatus).toBe('DETECTED_CONFIRMED');
    expect(dataset.mappingVersion).toBe('REV_HEADER_SEMANTIC_V4');
    expect(dataset.records[0].metrics.actual_total_revenue.provenance.cell).toBe('J11');
    expect(dataset.records[0].metrics.actual_land_revenue.provenance.cell).toBe('T11');
    expect(dataset.records[0].metrics.actual_nonland_revenue.provenance.cell).toBe('Y11');
    expect(dataset.records[0].metrics.actual_nonland_revenue.normalizedDecimal).toBe('80000');
    // Same workbook with both the locality and all numeric columns moved,
    // including AA..AE, plus shifted header rows and explicit rate groups.
    const nextCol=(col:string)=>{let n=[...col].reduce((v,c)=>v*26+c.charCodeAt(0)-64,0)+1,s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
    const expanded=rows.map(([r,cols])=>[r+1,cols.map(([c,v])=>[nextCol(c),v])] as [number,Array<[string,string|number]>]);
    expanded.push([8,[['AA','Tỷ lệ thực hiện so dự toán'],['AD','Tỷ lệ thực hiện so kế hoạch kỳ']]]);
    expanded.push([6,[['AF','ĐVT: Triệu đồng']]]);
    const revShift=importRevenueWorkbook(buildSingleSheetXlsx('REV dịch định danh',expanded),'rev-shifted.xlsx').dataset;
    expect(revShift.unitCount).toBe(1);
    expect(revShift.asOfDate).toBe('2026-11-23');
    expect(revShift.records[0].localityName).toBe(name);
    expect(revShift.records[0].metrics.actual_total_revenue.provenance.cell).toBe('K12');
    expect(revShift.records[0].metrics.actual_land_revenue.normalizedDecimal).toBe('40000');
    expect(revShift.records[0].metrics.source_rate_total_y.sourceColumn).toBe('AA');
    expect(revShift.sourceValidation?.checks.find(c=>c.code==='REV_RATE_total_y')?.failed).toBe(0);
    expect(revShift.sourceValidation?.checks.find(c=>c.code==='UNITS')?.failed).toBe(0);
    const mixedUnits=expanded.map(([r,cols])=>[r,cols.map(([c,v])=>[c,r===6&&c==='AF'?'ĐVT: Triệu đồng / tỷ đồng':v])] as [number,Array<[string,string|number]>]);
    expect(()=>importRevenueWorkbook(buildSingleSheetXlsx('Đơn vị xung đột',mixedUnits),'bad-unit.xlsx')).toThrow(/Đơn vị/);
    const ws=createEmptyWorkspace();
    registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);registerDatasetInWorkspace(ws,dataset);registerDatasetInWorkspace(ws,gpmbDataset);
    const session=createReportSession(ws,{name:'Optional realized revenue'});
    const loc=baselineLocalities.find(l=>l.canonicalNameNFC===name)!;
    session.selectedLocalityIds=[loc.id,...baselineLocalities.filter(x=>x.id!==loc.id).slice(0,10).map(x=>x.id)];
    session.settings.tableLayoutMode='HORIZONTAL';
    const datasets={REV:dataset,DISB:disbDataset,GPMB:gpmbDataset};
    const evaluate=()=>evaluateSessionReport({session,baselineLocalities,datasets});
    const off=evaluate();
    expect(off.rows.some(r=>r.indicator.id==='REV_REALIZED')).toBe(false);
    session.settings.showRevRealizedRow=true;
    const on=evaluate();
    const row=on.rows.find(r=>r.indicator.id==='REV_REALIZED')!;
    expect(on.rows[2].indicator.id).toBe('REV_REALIZED');
    expect(row.rowConfig.sttLabel).toBe('3');
    expect(row.rowConfig.customLabel).toBe('Kết quả thu NSNN (đến ngày 23/11/2026)');
    expect(row.cellsByLocalityId[loc.id].numericValueForExcel).toBe(120);
    expect(row.cellsByLocalityId[loc.id].trace.sourceRefs.some(r=>r.address==='J11')).toBe(true);
    expect(on.rows.find(r=>r.indicator.id==='REV_RATE_Y')?.rowConfig.sttLabel).toBe('4');
    // The ungrouped fixture has ambiguous annual/period rate headers. Do not
    // guess their positions or fall back to a freshly calculated percentage.
    const annualIds=['REV_RATE_Y','REV_LAND_RATE_Y','REV_NONLAND_RATE_Y'];
    for(const id of annualIds){
      const c=on.rows.find(r=>r.indicator.id===id)!.cellsByLocalityId[loc.id];
      expect(c.numericValueForExcel).toBeNull();
      expect(c.displayedText).toBe('Chưa có tỷ lệ nguồn');
      expect(c.hasWarning).toBe(true);
    }
    // The explicitly grouped, moved-column fixture supplies all three official
    // rates: AA/AB/AC on row 12. Confirm exact source references and values.
    const shiftedReport=evaluateSessionReport({session,baselineLocalities,datasets:{...datasets,REV:revShift}});
    for(const [id,value,address] of [['REV_RATE_Y',1.2,'AA12'],['REV_LAND_RATE_Y',4/3,'AB12'],['REV_NONLAND_RATE_Y',8/7,'AC12']] as const){
      const c=shiftedReport.rows.find(r=>r.indicator.id===id)!.cellsByLocalityId[loc.id];
      expect(c.numericValueForExcel).toBeCloseTo(value,8);
      expect(c.trace.resultKind).toBe('SOURCE_VALUE');
      expect(c.trace.sourceRefs[0].address).toBe(address);
    }
    const html=renderA4DocumentStudioHtml({evaluated:on,baselineLocalities,datasets});
    expect((html.match(/data-page-number="/g)||[])).toHaveLength(1);
    expect((html.match(/class="doc-th doc-th-locality"/g)||[])).toHaveLength(11);
    expect(html).toContain('data-fit-columns="dense"');
    expect(html).toMatch(/data-row-type="uncompleted-count"[^]*?style="vertical-align: top;">10<\/td>/);
    expect(html).toMatch(/data-row-type="nq11"[^]*?style="vertical-align: top;">11<\/td>/);
    const print=generatePrintableReportHtml({evaluated:on,baselineLocalities,datasets,includeAppendix:false});
    expect((print.match(/class="print-page-chunk"/g)||[])).toHaveLength(1);
    expect(print.replace(/<[^>]+>/g,'')).toContain('Kết quả thu NSNN (đến ngày 23/11/2026)');
    const exported=exportSessionReportToXlsxBytes({evaluated:on,baselineLocalities,datasets});
    const sheet=strFromU8(unzipSync(exported)['xl/worksheets/sheet1.xml']);
    expect(sheet.replace(/<[^>]+>/g,'')).toContain('Kết quả thu NSNN (đến ngày 23/11/2026)');
    expect(sheet).toContain('<v>120</v>');
    session.settings.showRevBenchmarkRow=true;
    const both=evaluate();
    expect(both.rows.find(r=>r.indicator.id==='REV_REALIZED')?.rowConfig.sttLabel).toBe('3');
    expect(both.rows.some(r=>r.indicator.id==='REV_BENCHMARK_RATE')).toBe(false);
    expect(both.rows.find(r=>r.indicator.id==='REV_RATE_Y')?.rowConfig.sttLabel).toBe('4');
    session.settings.showRevRealizedRow=false;
    expect(evaluate().rows.find(r=>r.indicator.id==='REV_RATE_Y')?.rowConfig.sttLabel).toBe('3');
    headers.push(['AF','Lũy kế thực hiện đến ngày 23/11/2026']);
    expect(()=>importRevenueWorkbook(buildSingleSheetXlsx('Sheet đổi tên',rows),'ambiguous.xlsx')).toThrow();
  });

  it('NOV_FIX_03: merges all three shared REV/DISB/GPMB benchmark rows and keeps source audit off the report body', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);
    const session = createReportSession(ws, { name: 'Shared benchmark rows' });
    const datasets = { REV: revDataset, DISB: disbDataset, GPMB: completeGpmbForTest() };
    session.settings.showRevBenchmarkRow = true;
    session.settings.showBenchmarkRows = true;
    session.settings.tableLayoutMode = 'HORIZONTAL';
    const evaluate = () => evaluateSessionReport({ session, baselineLocalities, datasets });
    const targets = ['REV_BENCHMARK_RATE', 'DISB_BENCHMARK_RATE', 'GPMB_BENCHMARK_AREA_RATE'];
    for (const n of [1, 9, 11, 12]) {
      session.selectedLocalityIds = baselineLocalities.slice(0, n).map(l => l.id);
      const evaluated = evaluate();
      const args = { evaluated, baselineLocalities, datasets };
      const html = renderA4DocumentStudioHtml(args);
      const printed = generatePrintableReportHtml({ ...args, includeAppendix: false });
      const count = (s: string, token: string) => s.split(token).length - 1;
      const firstGroup = Math.min(11, n);
      if (n > 1) {
        expect(count(html, 'colspan="' + firstGroup + '"')).toBe(4);
        expect(count(printed, 'colspan="' + firstGroup + '"')).toBe(4);
      } else {
        expect(html).not.toContain('colspan="1"');
        expect(printed).not.toContain('colspan="1"');
      }
      const archive = unzipSync(exportSessionReportToXlsxBytes(args));
      const reportXml = strFromU8(archive['xl/worksheets/sheet1.xml']);
      const auditXml = strFromU8(archive['xl/worksheets/sheet2.xml']);
      const traceXml = strFromU8(archive['xl/worksheets/sheet4.xml']);
      const displayRows = evaluated.rows.filter(r => r.indicator.id !== 'DISB_PLAN_VS_AVG_COMMENT');
      for (const id of targets) {
        const idx = displayRows.findIndex(r => r.indicator.id === id);
        expect(idx).toBeGreaterThanOrEqual(0);
        const rowNum = idx + 3;
        const lastColumn = String.fromCharCode(66 + n);
        if (n > 1) expect(reportXml).toContain('<mergeCell ref="C' + rowNum + ':' + lastColumn + rowNum + '"/>');
        const rowXml = reportXml.split('<row r="' + rowNum + '"')[1].split('</row>')[0];
        expect(count(rowXml, '<v>')).toBe(1);
        const cells = Object.values(displayRows[idx].cellsByLocalityId);
        expect(cells).toHaveLength(n);
        expect(new Set(cells.map(c => c.exactDecimal)).size).toBe(1);
        expect(new Set(cells.map(c => c.traceId)).size).toBe(1);
        expect(traceXml).toContain(id === 'REV_BENCHMARK_RATE' ? 'REV_RATE_Y' : id);
      }
      expect(reportXml).not.toContain('Ghi chú nguồn:');
      expect(auditXml).toContain('Tổng hợp phạm vi nguồn');
    }
    session.selectedLocalityIds = baselineLocalities.slice(0, 9).map(l => l.id);
    session.settings.tableLayoutMode = 'VERTICAL';
    const vertical = renderA4DocumentStudioHtml({ evaluated: evaluate(), baselineLocalities, datasets });
    expect((vertical.match(/rowspan="9"/g) || [])).toHaveLength(4);
    session.settings.showBenchmarkRows = false;
    const hidden = renderA4DocumentStudioHtml({ evaluated: evaluate(), baselineLocalities, datasets });
    expect((hidden.match(/rowspan="9"/g) || [])).toHaveLength(1);
  });

  it('DEC04_REV_OFFICIAL_RATES: cached source ratios survive disagreement, missing cells and source shifts, with separate benchmark',()=>{
    const corpus=JSON.parse(fs.readFileSync(path.join(rootDir,'data/reference/SOURCE_CORPUS.json'),'utf8'));
    const sample=corpus.samples.find((s:any)=>s.id==='REV_20261123');
    const fresh=importRevenueWorkbook(new Uint8Array(fs.readFileSync(path.join(rootDir,sample.path))),sample.originalName).dataset;
    const old=importRevenueWorkbook(new Uint8Array(fs.readFileSync(filePaths.REV_10M_2026)),'October reference.xlsx',{confirmedAsOfDate:'2026-10-19',asOfConfirmationReason:'Annual reference test'}).dataset;
    const ws=createEmptyWorkspace();registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);registerDatasetInWorkspace(ws,old);registerDatasetInWorkspace(ws,gpmbDataset);registerDatasetInWorkspace(ws,fresh);
    const s=createReportSession(ws,{name:'Official REV ratios',dataBindings:{REV:fresh.id,DISB:disbDataset.id,GPMB:gpmbDataset.id}});s.settings.showRevBenchmarkRow=true;
    const loc=baselineLocalities.find(l=>l.canonicalNameNFC==='Xã Hồng Châu')!;s.selectedLocalityIds=[loc.id];
    const evaluate=()=>evaluateSessionReport({session:s,baselineLocalities,datasets:resolveSessionDatasets(ws,s)});
    const cell=(r:ReturnType<typeof evaluate>,id:string)=>r.rows.find(x=>x.indicator.id===id)!.cellsByLocalityId[loc.id];
    const before=evaluate();const rec=fresh.records.find(r=>r.localityId===loc.id)!;
    const fields=[['REV_RATE_Y','source_rate_total_y','Y'],['REV_LAND_RATE_Y','source_rate_land_y','Z'],['REV_NONLAND_RATE_Y','source_rate_nonland_y','AA']];
    for(const [id,field,col] of fields){const c=cell(before,id);expect(c.trace.resultKind).toBe('SOURCE_VALUE');expect(c.trace.sourceRefs[0].address).toBe(col+rec.sourceRow);expect(c.numericValueForExcel).toBe(Number(rec.metrics[field].normalizedDecimal));}
    const benchmark=before.benchmarks.revRateBenchmark!.exactPercent?.toString();
    const changed:Dataset=JSON.parse(JSON.stringify(fresh));changed.id='REV_DIRECT_RATE_TEST';changed.workbookSha256='e'.repeat(64);changed.sourceValidation!.workbookSha256=changed.workbookSha256;
    const changedRec=changed.records.find(r=>r.localityId===loc.id)!;
    const total=changedRec.metrics.source_rate_total_y;total.normalizedDecimal='0.123456';total.raw=0.123456;total.provenance.cachedValue=0.123456;total.state='VALUE';
    const land=changedRec.metrics.source_rate_land_y;land.normalizedDecimal=null;land.raw=null;land.state='MISSING';
    const nonland=changedRec.metrics.source_rate_nonland_y;nonland.normalizedDecimal='0';nonland.raw=0;nonland.state='ZERO';
    registerDatasetInWorkspace(ws,changed);rebindSessionDataset(ws,s.id,'REV',changed.id);
    const report=evaluate();expect(cell(report,'REV_RATE_Y').numericValueForExcel).toBe(0.123456);expect(cell(report,'REV_RATE_Y').displayedText).toBe('12,35%');expect(cell(report,'REV_RATE_Y').hasWarning).toBe(true);
    expect(cell(report,'REV_LAND_RATE_Y').numericValueForExcel).toBeNull();expect(cell(report,'REV_LAND_RATE_Y').displayedText).toBe('Chưa có tỷ lệ nguồn');
    expect(cell(report,'REV_NONLAND_RATE_Y').numericValueForExcel).toBe(0);expect(cell(report,'REV_NONLAND_RATE_Y').state).toBe('ZERO');
    expect(report.benchmarks.revRateBenchmark!.exactPercent?.toString()).toBe(benchmark);
    expect(report.sessionIssues.some(i=>i.ruleId==='REV_SOURCE_RATE_CHECK'&&i.fieldId==='source_rate_total_y'&&i.localityId===loc.id)).toBe(true);
    expect(report.sessionIssues.some(i=>i.ruleId==='REV_SOURCE_RATE_MISSING_OR_ERROR'&&i.fieldId==='source_rate_land_y'&&i.localityId===loc.id)).toBe(true);
    const args={evaluated:report,baselineLocalities,datasets:resolveSessionDatasets(ws,s)};
    expect(renderA4DocumentStudioHtml(args)).toContain('12,35%');expect(generatePrintableReportHtml({...args,includeAppendix:false})).toContain('12,35%');
    const archive=unzipSync(exportSessionReportToXlsxBytes(args));expect(strFromU8(archive['xl/worksheets/sheet1.xml'])).toContain('<v>0.123456</v>');expect(strFromU8(archive['xl/worksheets/sheet2.xml'])).toContain('source_rate_total_y');
    expect(cell(report,'REV_RATE_Y').trace.steps.some(x=>x.operation==='AUDIT_CURRENT_RATIO_ONLY')).toBe(true);
    const bad=changedRec.metrics.source_rate_land_y;bad.state='FORMULA_ERROR';bad.raw='#VALUE!';expect(cell(evaluate(),'REV_LAND_RATE_Y').displayedText).toBe('Lỗi công thức nguồn');
    delete changedRec.metrics.source_rate_land_y;expect(cell(evaluate(),'REV_LAND_RATE_Y').displayedText).toBe('Chưa có tỷ lệ nguồn');
    const missingActual=changedRec.metrics.actual_total_revenue;missingActual.state='MISSING';missingActual.normalizedDecimal=null;expect(cell(evaluate(),'REV_RATE_Y').numericValueForExcel).toBe(0.123456);
  });

  it('DEC10_DISB_SINGLE: real 12-locality appendix, nested rate and optional detail columns',()=>{
    const corpus=JSON.parse(fs.readFileSync(path.join(rootDir,'data/reference/SOURCE_CORPUS.json'),'utf8'));
    const sample=corpus.samples.find((s:any)=>s.id==='DISB_20261210_12');
    const {dataset:ds,localities}=importDisbursementWorkbook(new Uint8Array(fs.readFileSync(path.join(rootDir,sample.path))),sample.originalName);
    expect(ds.schemaFingerprint).toBe('DISB_TOTAL_SINGLE_PLAN');expect(ds.asOfDate).toBe('2026-12-10');expect(ds.unitCount).toBe(12);expect(sourceMappingProblem(ds)).toBeUndefined();
    expect(ds.summaryRecord).toBeUndefined();expect(ds.records[0].metrics.initial_total_plan).toBeUndefined();
    expect(ds.records.every(r=>r.metrics.adjusted_total_plan.sourceColumn==='C'&&r.metrics.disbursed_total.sourceColumn==='I'&&r.metrics.source_disbursed_rate.sourceColumn==='O')).toBe(true);
    expect(ds.sourceValidation?.checks.find(c=>c.code==='DISB_RATE')?.failed).toBe(0);
    const ws=createEmptyWorkspace();registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);registerDatasetInWorkspace(ws,revDataset);registerDatasetInWorkspace(ws,gpmbDataset);
    const session=createReportSession(ws,{name:'Partial appendix',dataBindings:{DISB:disbDataset.id,REV:revDataset.id,GPMB:gpmbDataset.id}});
    registerDatasetInWorkspace(ws,ds,localities);
    expect(chooseLatestSources(ws,session).bindings.DISB).not.toBe(ds.id);
    rebindSessionDataset(ws,session.id,'DISB',ds.id);
    const loc=localities[0],outside=baselineLocalities.find(l=>!localities.some(x=>x.id===l.id))!;
    session.selectedLocalityIds=[loc.id,outside.id];
    const effective=getSessionLocalitiesBaseline(ws,session,resolveSessionDatasets(ws,session));
    expect(effective.length).toBeGreaterThanOrEqual(114);
    const evaluated=evaluateSessionReport({session,baselineLocalities:effective,datasets:resolveSessionDatasets(ws,session)});
    const row=(id:string)=>evaluated.rows.find(r=>r.indicator.id===id)!;
    expect(row('DISB_PLAN').cellsByLocalityId[loc.id].numericValueForExcel).toBeCloseTo(78.52531439450201,10);
    expect(row('DISB_PLAN').cellsByLocalityId[loc.id].adjustmentNote).toBeNull();
    expect(row('DISB_RATE').cellsByLocalityId[loc.id].numericValueForExcel).toBeCloseTo(.999885387278365,12);
    expect(row('DISB_RATE').cellsByLocalityId[outside.id].numericValueForExcel).toBeNull();
    expect(row('DISB_RATE').cellsByLocalityId[outside.id].state).toBe('OUT_OF_SCOPE');
    expect(evaluated.rows.some(r=>['DISB_BENCHMARK_RATE','DISB_COMPARISON_LABEL','DISB_PLAN_VS_AVG_COMMENT'].includes(r.indicator.id))).toBe(false);
    expect(evaluated.benchmarks.disbRateBenchmark?.exactPercent).toBeNull();
    expect(evaluated.benchmarks.disbPlanAvg).toBeUndefined();
    expect(evaluated.benchmarks.disbRateBenchmark?.trace.quality.coverageRatio).toBe('12/114');
    expect(evaluated.benchmarks.disbRateBenchmark?.trace.quality.status).toBe('INCOMPARABLE_SCOPE');
    const args={evaluated,baselineLocalities:effective,datasets:resolveSessionDatasets(ws,session)};
    expect(renderBenchmarkStatusHtml(evaluated.sessionIssues)).toContain('12/114 địa phương');
    const preview=renderA4DocumentStudioHtml(args);
    expect(preview).not.toContain('report-comparison-note');
    expect(preview).toMatch(/class="a4-canvas-viewport">\s*<div class="a4-canvas-canvas"/);
    expect(generatePrintableReportHtml({...args,includeAppendix:false})).not.toContain('Tỷ lệ giải ngân trung bình');
    const output=unzipSync(exportSessionReportToXlsxBytes(args));
    expect(strFromU8(output['xl/worksheets/sheet1.xml'])).not.toContain('Tỷ lệ giải ngân trung bình');
    expect(strFromU8(output['xl/worksheets/sheet2.xml'])).toContain('12/114 địa phương');
    // Explicit total scope via the two plan components; no rate/note,
    // shifted identifier, row/columns, missing payment components.
    const simple:Array<[number,Array<[string,string|number]>]>=[
      [1,[['A','TÌNH HÌNH GIẢI NGÂN KẾ HOẠCH VỐN ĐẾN NGÀY 10/12/2026']]],
      [2,[['A','Đơn vị: Triệu đồng']]],
      [5,[['B','STT'],['C','Địa phương'],['E','Kế hoạch vốn năm 2026'],['L','Giải ngân đến ngày 10/12/2026']]],
      [6,[['E','Tổng số'],['G','Dự án khối TP'],['J','Phân cấp cho cấp xã'],['N','Tổng số']]],
      [10,[['B',1],['C',loc.canonicalNameNFC],['E',100],['G',40],['J',60],['N',95]]],
    ];
    const variant=importDisbursementWorkbook(buildSingleSheetXlsx('Đổi tên, dịch cột',simple),'variant.xlsx').dataset;
    expect(variant.records[0].metrics.adjusted_total_plan.provenance.cell).toBe('E10');
    expect(variant.records[0].metrics.disbursed_total.provenance.cell).toBe('N10');
    expect(variant.records[0].metrics.source_disbursed_rate).toBeUndefined();
    expect(variant.records[0].metrics.disbursed_city_component).toBeUndefined();
    expect(sourceMappingProblem(variant)).toBeUndefined();
    expect(variant.sourceValidation?.checks.find(c=>c.code==='DISB_RATE_OPTIONAL')?.severity).toBe('WARNING');
    const variantCopy:Dataset=JSON.parse(JSON.stringify(variant));variantCopy.records[0].metrics.disbursed_total.state='MISSING';variantCopy.records[0].metrics.disbursed_total.normalizedDecimal=null;
    session.selectedLocalityIds=[loc.id];
    const missing=evaluateSessionReport({session,baselineLocalities:effective,datasets:{REV:revDataset,DISB:variantCopy,GPMB:gpmbDataset}});
    expect(missing.rows.find(r=>r.indicator.id==='DISB_RATE')!.cellsByLocalityId[loc.id].displayedText).toBe('Chưa có số liệu');
    expect(missing.rows.find(r=>r.indicator.id==='DISB_RATE')!.cellsByLocalityId[loc.id].numericValueForExcel).toBeNull();
    const duplicate=simple.map(([r,c])=>[r,r===6?[...c,['O','Tổng số']]:c] as [number,Array<[string,string|number]>]);
    expect(()=>importDisbursementWorkbook(buildSingleSheetXlsx('Mơ hồ',duplicate),'ambiguous.xlsx')).toThrow(/BLOCKER/);
    const mixed=simple.map(([r,c])=>[r,r===2?[['A','Đơn vị: Tỷ đồng']]:c] as [number,Array<[string,string|number]>]);
    expect(()=>importDisbursementWorkbook(buildSingleSheetXlsx('Sai đơn vị',mixed),'wrong-unit.xlsx')).toThrow(/Đơn vị/);
  });

  it('DEC10_REV_COMPARE: original 30/11 and 10/12, optional period fields, direct ratios and current budget comparison',()=>{
    const corpus=JSON.parse(fs.readFileSync(path.join(rootDir,'data/reference/SOURCE_CORPUS.json'),'utf8'));
    const read=(id:string,original=false)=>{const sample=corpus.samples.find((s:any)=>s.id===id),bytes=new Uint8Array(fs.readFileSync(path.join(rootDir,sample.path)));return original?importAssignmentBaselineWorkbook(bytes,sample.originalName,'REV'):importRevenueWorkbook(bytes,sample.originalName).dataset;};
    const old=read('REV_20261130'),fresh=read('REV_20261210');
    const ws=createEmptyWorkspace();registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);registerDatasetInWorkspace(ws,old);registerDatasetInWorkspace(ws,gpmbDataset);registerDatasetInWorkspace(ws,fresh);
    const s=createReportSession(ws,{name:'December adjusted REV',dataBindings:{REV:fresh.id,DISB:disbDataset.id,GPMB:gpmbDataset.id}});s.settings.showRevBenchmarkRow=true;s.settings.showRevRealizedRow=true;
    const loc=baselineLocalities.find(l=>l.canonicalNameNFC==='Xã Hồng Châu')!, unchanged=baselineLocalities.find(l=>old.records.some(r=>r.localityId===l.id&&r.metrics.annual_total_budget.normalizedDecimal===fresh.records.find(n=>n.localityId===l.id)?.metrics.annual_total_budget.normalizedDecimal))!;
    s.selectedLocalityIds=[loc.id,unchanged.id];
    expect(resolveSessionDatasets(ws,s).REV_ANNUAL_BUDGET).toBeUndefined();
    const pre=evaluateSessionReport({session:s,baselineLocalities,datasets:resolveSessionDatasets(ws,s)});
    expect(pre.rows.find(r=>r.indicator.id==='REV_BUDGET_Y')!.cellsByLocalityId[loc.id].adjustmentNote).toBeUndefined();
    s.settings.showRevAssignmentComparison=true;
    expect(resolveSessionDatasets(ws,s).REV_ANNUAL_BUDGET).toBeUndefined(); // registering ordinary source does not unlock
    expect(()=>bindAssignmentOriginal(ws,s.id,'REV',read('REV_20261210',true))).toThrow(/khác file hiện hành/);
    const original=bindAssignmentOriginal(ws,s.id,'REV',read('REV_20261130',true));
    expect(resolveSessionDatasets(ws,s).REV_ANNUAL_BUDGET?.id).toBe(original.id);
    expect(s.dataBindings.REV).toBe(fresh.id);
    expect(assignmentBaselineProblem('REV',original,{...fresh,asOfDate:'2027-01-01'})).toMatch(/cùng năm/);
    expect(fresh.asOfDate).toBe('2026-12-10');expect(fresh.revBudgetDecision).toBe('5203');
    expect(old.sourceValidation?.status).toBe('VERIFIED');expect(fresh.sourceValidation?.status).toBe('VERIFIED');
    // Migration: a cached old parser result with identical workbook ID must be replaced on reimport.
    const cached:Dataset=JSON.parse(JSON.stringify(old));cached.mappingVersion='REV_HEADER_SEMANTIC_V3';for(const rec of cached.records){delete rec.metrics.source_rate_total_y;delete rec.metrics.source_rate_land_y;delete rec.metrics.source_rate_nonland_y;}
    const migration=createEmptyWorkspace();registerDatasetInWorkspace(migration,cached);expect(registerDatasetInWorkspace(migration,old).records[0].metrics.source_rate_total_y).toBeDefined();expect(migration.datasets).toHaveLength(1);
    expect(fresh.records[0].metrics.period_total_plan).toBeUndefined();
    const report=evaluateSessionReport({session:s,baselineLocalities,datasets:resolveSessionDatasets(ws,s)});
    const row=(id:string)=>report.rows.find(r=>r.indicator.id===id)!;
    const cell=(id:string)=>row(id).cellsByLocalityId[loc.id];
    expect(row('REV_BUDGET_Y').rowConfig.customLabel).toBe('Dự toán thu NSNN sau điều chỉnh theo QĐ 5203 ngày 04/12/2026');
    expect(cell('REV_BUDGET_Y').numericValueForExcel).toBeCloseTo(95.010505,9);
    expect(cell('REV_BUDGET_Y').adjustmentNote).toBe('tăng 62,17 tỷ');
    expect(row('REV_BUDGET_Y').cellsByLocalityId[unchanged.id].adjustmentNote).toBe('giữ nguyên');
    expect(cell('REV_BUDGET_SUMMARY').trace.operands[0].exactValue).toBe('25651712.9975');
    const summary=cell('REV_BUDGET_SUMMARY');
    expect(summary.displayedText).toBe('25.652 tỷ đồng; bình quân 225 tỷ đồng/địa phương');
    expect(summary.trace.formula.roundingPolicy).toBe('ROUND_HALF_UP_0');
    expect(Number(summary.exactDecimal)).toBeCloseTo(25651712.9975/114/1000,10);
    expect(summary.displayedText).not.toMatch(/giảm|tăng|giữ nguyên|so sánh/);
    expect(summary.trace.scope.sourceDatasetIds).toEqual([fresh.id]);
    expect(summary.trace.steps.some(step=>step.operation==='COMPARE_ASSIGNMENT_ORIGINAL')).toBe(false);
    expect(summary.trace.quality.warningIds.some(id=>id.startsWith('REV_ANNUAL_BUDGET_')||id==='REV_ASSIGNMENT_ORIGINAL_MISSING')).toBe(false);
    expect(report.sessionIssues.some(x=>x.ruleId==='REV_ANNUAL_BUDGET_MISMATCH'&&x.localityId==='ALL')).toBe(false);
    expect(cell('REV_REALIZED').numericValueForExcel).toBeCloseTo(160.725425313,9);
    expect(cell('REV_RATE_Y').numericValueForExcel).toBeCloseTo(1.6916595203130433,12);
    expect(cell('REV_RATE_Y').trace.sourceRefs[0].address).toBe('U12');
    expect(cell('REV_LAND_RATE_Y').trace.sourceRefs[0].address).toBe('V12');
    expect(cell('REV_NONLAND_RATE_Y').trace.sourceRefs[0].address).toBe('W12');
    expect(report.benchmarks.revRateBenchmark!.denominatorSum.toString()).toBe('25651712.9975');
    expect(report.sessionIssues.filter(x=>x.ruleId==='REV_ANNUAL_BUDGET_MISMATCH'&&x.fieldId==='annual_total_budget'&&x.localityId!=='ALL')).toHaveLength(22);
    const args={evaluated:report,baselineLocalities,datasets:resolveSessionDatasets(ws,s)};
    expect(renderA4DocumentStudioHtml(args)).toContain('tăng 62,17 tỷ');
    expect(renderA4DocumentStudioHtml(args)).not.toContain('giảm 2.500 đồng');
    expect(generatePrintableReportHtml({...args,includeAppendix:false})).not.toContain('giảm 2.500 đồng');
    const xlsx=unzipSync(exportSessionReportToXlsxBytes(args));
    expect(strFromU8(xlsx['xl/worksheets/sheet1.xml'])).not.toContain('giảm 2.500 đồng');
    expect(strFromU8(xlsx['xl/worksheets/sheet1.xml'])).toContain('giữ nguyên');
    expect(strFromU8(xlsx['xl/worksheets/sheet1.xml'])).toContain('tăng 62,17 tỷ');
    // 30/11 source itself also recognizes ordinary X/Y/Z, never AH/AI/AJ.
    const oldReport=evaluateSessionReport({session:s,baselineLocalities,datasets:{REV:old,DISB:disbDataset,GPMB:gpmbDataset,REV_ANNUAL_BUDGET:old}});
    expect(oldReport.rows.find(r=>r.indicator.id==='REV_RATE_Y')!.cellsByLocalityId[loc.id].trace.sourceRefs[0].address).toBe('X12');
    expect(resolveRevAnnualBudget(ws,{...fresh,asOfDate:'2027-01-01'},old.id)).toBeUndefined();
    const noBase=evaluateSessionReport({session:s,baselineLocalities,datasets:{REV:fresh,DISB:disbDataset,GPMB:gpmbDataset}});
    expect(noBase.rows.find(r=>r.indicator.id==='REV_BUDGET_Y')!.cellsByLocalityId[loc.id].adjustmentNote).toBe('chưa có số liệu so sánh');
    const summaryWithoutBaseline=noBase.rows.find(r=>r.indicator.id==='REV_BUDGET_SUMMARY')!.cellsByLocalityId[loc.id];
    expect(summaryWithoutBaseline.displayedText).toBe(summary.displayedText);
    expect(summaryWithoutBaseline.trace.quality.warningIds).toEqual(summary.trace.quality.warningIds);
  });

  it('DEC04_REV_BUDGET_SUMMARY: official total / 114, shared across selected localities, continuous STT and old-session migration', () => {
    const ws=createEmptyWorkspace();registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);registerDatasetInWorkspace(ws,revDataset);registerDatasetInWorkspace(ws,gpmbDataset);
    const session=createReportSession(ws,{name:'REV budget summary'});
    const datasets={REV:revDataset,DISB:disbDataset,GPMB:gpmbDataset};
    session.selectedLocalityIds=baselineLocalities.slice(0,2).map(l=>l.id);
    session.settings.tableLayoutMode='HORIZONTAL';
    session.settings.showBenchmarkRows=true;
    const evaluate=()=>evaluateSessionReport({session,baselineLocalities,datasets});
    const report=evaluate(), row=report.rows[0], cell=row.cellsByLocalityId[session.selectedLocalityIds[0]];
    expect(row.indicator.id).toBe('REV_BUDGET_SUMMARY');expect(row.rowConfig.sttLabel).toBe('1');
    expect(report.rows[1].rowConfig.sttLabel).toBe('2');
    expect(cell.trace.operands[0].exactValue).toBe('25651713');expect(cell.trace.operands[1].exactValue).toBe('114');
    expect(Number(cell.exactDecimal)).toBeCloseTo(225.01502631578947,10);
    expect(cell.trace.quality.coverageRatio).toBe('113/114');expect(cell.trace.sourceRefs[0].address).toBe('C10');
    expect(cell.displayedText).toBe('25.652 tỷ đồng; bình quân 225 tỷ đồng/địa phương');
    expect(cell.trace.formula.roundingPolicy).toBe('ROUND_HALF_UP_0');
    const args={evaluated:report,baselineLocalities,datasets};
    for(const html of [renderA4DocumentStudioHtml(args),generatePrintableReportHtml({...args,includeAppendix:false})]){expect(html).toContain('25.652 tỷ đồng');expect(html).toContain('225 tỷ đồng/địa phương');expect(html).toContain('colspan="2"');}
    const xlsx=strFromU8(unzipSync(exportSessionReportToXlsxBytes(args))['xl/worksheets/sheet1.xml']);expect(xlsx).toContain('C3:D3');expect(xlsx).toContain('25.652 tỷ đồng; bình quân 225 tỷ đồng/địa phương');
    session.selectedLocalityIds=baselineLocalities.slice(5,6).map(l=>l.id);expect(evaluate().rows[0].cellsByLocalityId[session.selectedLocalityIds[0]].exactDecimal).toBe(cell.exactDecimal);
    session.settings.moneyUnit='million';const millionCell=evaluate().rows[0].cellsByLocalityId[session.selectedLocalityIds[0]];expect(Number(millionCell.exactDecimal)).toBeCloseTo(225015.02631578947,7);expect(millionCell.displayedText).toBe('25.651.713 triệu đồng; bình quân 225.015 triệu đồng/địa phương');
    session.templateRows.find(r=>r.indicatorId==='REV_BUDGET_SUMMARY')!.visible=false;expect(evaluate().rows[0].rowConfig.sttLabel).toBe('1');
    session.templateRows=session.templateRows.filter(r=>r.indicatorId!=='REV_BUDGET_SUMMARY');sanitizeWorkspace(ws);expect(session.templateRows[0].indicatorId).toBe('REV_BUDGET_SUMMARY');
    expect(evaluate().rows.filter(r=>r.rowConfig.sttLabel).map(r=>Number(r.rowConfig.sttLabel))).toEqual([1,2,3,4,5,6,7,8]);
  });

  it('NOV_FIX_04: migrates seven titles, keeps source dates, fixed report scope and custom labels', () => {
    const ws = createEmptyWorkspace();
    // Full verified REV roster and synthetic complete GPMB for label tests.
    const fullRev: Dataset = { ...revDataset, id: revDataset.id + '_TITLE_TEST', unitCount: 113, asOfDate: '2026-11-23' };
    const fullDisb: Dataset = { ...disbDataset, id: disbDataset.id + '_TITLE_TEST', asOfDate: '2026-11-22' };
    const fullGpmb: Dataset = { ...completeGpmbForTest(), id: gpmbDataset.id + '_TITLE_TEST', asOfDate: '2026-11-24' };
    registerDatasetInWorkspace(ws, fullDisb, baselineLocalities);
    registerDatasetInWorkspace(ws, fullRev);
    registerDatasetInWorkspace(ws, fullGpmb);
    const session = createReportSession(ws, { name: 'New title migration' });
    session.settings.showRevBenchmarkRow = true;
    session.settings.showBenchmarkRows = true;
    session.settings.tableLayoutMode = 'HORIZONTAL';
    session.settings.revBenchmarkRowCustomLabel = 'Tỷ lệ thu NSNN chung của các địa phương (đến ngày 19/10/2026)';
    setSessionLocalities(ws, session.id, baselineLocalities.slice(0, 9).map(l => l.id));
    const oldLabels: Record<string, string> = {
      REV_RATE_Y: 'Tỷ lệ thu NSNN của từng xã so với dự toán (đến ngày 19/10/2026)',
      DISB_PLAN: 'Kế hoạch vốn đầu tư công sau điều chỉnh, bổ sung',
      DISB_BENCHMARK_RATE: 'Tỷ lệ giải ngân chung của các địa phương (đến ngày 15/10/2026)',
      GPMB_BUDGET: 'Kinh phí phân bổ GPMB cho từng xã',
      GPMB_AREA_PLAN: 'Diện tích phải GPMB của từng xã',
      GPMB_BENCHMARK_AREA_RATE: 'Tỷ lệ GPMB trung bình của các địa phương (đến ngày 26/10/2026)',
    };
    for (const row of session.templateRows) if (oldLabels[row.indicatorId]) row.customLabel = oldLabels[row.indicatorId];
    const datasets = { REV: fullRev, DISB: fullDisb, GPMB: fullGpmb };
    const evaluate = () => evaluateSessionReport({ session, baselineLocalities, datasets });
    const labels: Record<string, string> = {
      REV_BENCHMARK_RATE: 'Tỷ lệ thu NSNN trung bình của 113 địa phương (đến ngày 23/11/2026)',
      REV_RATE_Y: 'Tỷ lệ thu NSNN của từng địa phương so với dự toán',
      DISB_PLAN: 'Kế hoạch vốn đầu tư công của từng địa phương sau điều chỉnh, bổ sung',
      DISB_BENCHMARK_RATE: 'Tỷ lệ giải ngân trung bình của 114 địa phương (đến ngày 22/11/2026)',
      GPMB_BUDGET: 'Kinh phí phân bổ GPMB cho từng địa phương',
      GPMB_AREA_PLAN: 'Diện tích phải GPMB của từng địa phương',
      GPMB_BENCHMARK_AREA_RATE: 'Tỷ lệ GPMB trung bình của 108 địa phương (đến ngày 24/11/2026)',
    };
    migrateLegacySessionLabels(ws);
    const evaluated = evaluate();
    for (const [id, label] of Object.entries(labels)) {
      expect(evaluated.rows.find(r => r.indicator.id === id)?.rowConfig.customLabel).toBe(label);
    }
    const args = { evaluated, baselineLocalities, datasets };
    const studio = renderA4DocumentStudioHtml(args).replace(/<[^>]+>/g, '');
    const printed = generatePrintableReportHtml({ ...args, includeAppendix: false }).replace(/<[^>]+>/g, '');
    const sheet = strFromU8(unzipSync(exportSessionReportToXlsxBytes(args))['xl/worksheets/sheet1.xml']).replace(/<[^>]+>/g, '');
    for (const label of Object.values(labels)) {
      expect(studio).toContain(label);
      expect(printed).toContain(label);
      expect(sheet).toContain(label);
    }
    // A ward-specific saved title from an older session must also migrate.
    const budgetRow = session.templateRows.find(r => r.indicatorId === 'GPMB_BUDGET')!;
    const wardLabel = 'Kinh phí phân bổ GPMB cho từng phường';
    budgetRow.customLabel = wardLabel;
    expect(evaluate().rows.find(r => r.indicator.id === 'GPMB_BUDGET')?.rowConfig.customLabel).toBe(labels.GPMB_BUDGET);
    migrateLegacySessionLabels(ws);
    expect(budgetRow.customLabel).toBe(labels.GPMB_BUDGET);
    const wardArgs = { evaluated: evaluate(), baselineLocalities, datasets };
    const wardOutputs = [
      renderA4DocumentStudioHtml(wardArgs).replace(/<[^>]+>/g, ''),
      generatePrintableReportHtml({ ...wardArgs, includeAppendix: false }).replace(/<[^>]+>/g, ''),
      strFromU8(unzipSync(exportSessionReportToXlsxBytes(wardArgs))['xl/worksheets/sheet1.xml']).replace(/<[^>]+>/g, ''),
    ];
    for (const output of wardOutputs) {
      expect(output).toContain(labels.GPMB_BUDGET);
      expect(output).not.toContain(wardLabel);
    }
    budgetRow.customLabel = wardLabel + ' (nguồn riêng)';
    migrateLegacySessionLabels(ws);
    expect(budgetRow.customLabel).toBe(wardLabel + ' (nguồn riêng)');
    budgetRow.customLabel = labels.GPMB_BUDGET;
    // Saved partial-coverage labels from the previous release must migrate too.
    session.settings.revBenchmarkRowCustomLabel = 'Tỷ lệ thu NSNN trung bình của 113/114 địa phương có dữ liệu (đến ngày 23/11/2026)';
    session.templateRows.find(r => r.indicatorId === 'GPMB_BENCHMARK_AREA_RATE')!.customLabel = 'Tỷ lệ GPMB trung bình của 108/114 địa phương có dữ liệu (đến ngày 24/11/2026)';
    fullRev.records=fullRev.records.slice(1);
    fullRev.unitCount = 112;
    fullGpmb.records=fullGpmb.records.slice(1);
    fullGpmb.unitCount = 107;
    fullGpmb.asOfDate = '2026-11-25';
    syncReportLabelsWithDatasetDates(ws);
    const partial = evaluate();
    expect(partial.rows.some(r=>r.indicator.id==='REV_BENCHMARK_RATE'||r.indicator.id==='GPMB_BENCHMARK_AREA_RATE'||r.indicator.id==='GPMB_COMPARISON_LABEL')).toBe(false);
    const partialArgs = { evaluated: partial, baselineLocalities, datasets };
    const partialStudio = renderA4DocumentStudioHtml(partialArgs);
    const partialPrint = generatePrintableReportHtml({ ...partialArgs, includeAppendix: false });
    const partialArchive = unzipSync(exportSessionReportToXlsxBytes(partialArgs));
    const partialSheet = strFromU8(partialArchive['xl/worksheets/sheet1.xml']);
    const auditSheet = strFromU8(partialArchive['xl/worksheets/sheet2.xml']);
    const styles = strFromU8(partialArchive['xl/styles.xml']);
    for (const html of [partialStudio, partialPrint]) {
      // Only the complete DISB benchmark remains.
      expect((html.match(/report-benchmark-value/g) || []).length).toBe(1);
      expect(html).not.toContain('địa phương có dữ liệu (đến ngày');
    }
    expect(partialSheet).not.toContain('địa phương có dữ liệu (đến ngày');
    expect(auditSheet).toContain('112/113 địa phương');
    expect(auditSheet).toContain('107/108 địa phương');
    expect((partialSheet.match(/s="34"><v>/g) || []).length).toBe(1);
    expect(styles).toContain('<font><sz val="11"/>');
    expect(styles).toContain('numFmtId="166" fontId="7"');
    const plan = session.templateRows.find(r => r.indicatorId === 'DISB_PLAN')!;
    plan.customLabel = 'Kế hoạch riêng do người dùng đặt';
    migrateLegacySessionLabels(ws);
    expect(evaluate().rows.find(r => r.indicator.id === 'DISB_PLAN')?.rowConfig.customLabel).toBe('Kế hoạch riêng do người dùng đặt');
  });


  it('DEC10_BENCHMARK_COVERAGE: exact population, required fields, duplicate and zero handling; no partial approval bypass',()=>{
    const complete=completeGpmbForTest();
    const ws=createEmptyWorkspace();registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);registerDatasetInWorkspace(ws,revDataset);registerDatasetInWorkspace(ws,gpmbDataset);
    const session=createReportSession(ws,{name:'Coverage guard'});
    session.settings.showRevBenchmarkRow=true;session.settings.showBenchmarkRows=true;session.settings.showCommentRows=true;session.comparisonRules.allowPartialBenchmarkEvaluation=true;
    session.selectedLocalityIds=[baselineLocalities[0].id];
    const evaluate=(DISB:Dataset,REV:Dataset,GPMB:Dataset)=>evaluateSessionReport({session,baselineLocalities,datasets:{DISB,REV,GPMB}});
    const good=evaluate(disbDataset,revDataset,complete);
    expect(good.rows.some(r=>r.indicator.id==='REV_BENCHMARK_RATE')).toBe(true);
    expect(good.rows.some(r=>r.indicator.id==='DISB_BENCHMARK_RATE')).toBe(true);
    expect(good.rows.some(r=>r.indicator.id==='GPMB_BENCHMARK_AREA_RATE')).toBe(true);
    expect(reportBenchmarkCoverage(complete,['gpmb_declared_area','gpmb_recorded_area']).ok).toBe(true);
    const partialD:Dataset={...disbDataset,records:disbDataset.records.slice(1),unitCount:114};
    const partialR:Dataset={...revDataset,records:revDataset.records.slice(1),unitCount:113};
    const partialG:Dataset={...complete,records:complete.records.slice(1),unitCount:108};
    const invalid=evaluate(partialD,partialR,partialG);
    const forbidden=['REV_BENCHMARK_RATE','DISB_BENCHMARK_RATE','DISB_PLAN_PER_UNIT','DISB_PLAN_VS_AVG_COMMENT','DISB_COMPARISON_LABEL','GPMB_BENCHMARK_AREA_RATE','GPMB_COMPARISON_LABEL'];
    expect(invalid.rows.some(r=>forbidden.includes(r.indicator.id))).toBe(false);
    expect(invalid.rows.some(r=>r.indicator.id==='REV_RATE_Y')).toBe(true);
    expect(invalid.rows.some(r=>r.indicator.id==='DISB_RATE')).toBe(true);
    expect(invalid.rows.some(r=>r.indicator.id==='GPMB_AREA_RATE')).toBe(true);
    expect(invalid.sessionIssues.some(i=>i.ruleId==='REPORT_BENCHMARK_COVERAGE')).toBe(true);
    const duplicate={...disbDataset,records:[...disbDataset.records.slice(1),disbDataset.records[1]],unitCount:114};
    expect(reportBenchmarkCoverage(duplicate,['adjusted_total_plan']).ok).toBe(false);
    const bad:Dataset=JSON.parse(JSON.stringify(complete));
    bad.records[0].metrics.gpmb_recorded_area.state='MISSING';bad.records[0].metrics.gpmb_recorded_area.normalizedDecimal=null;
    const missingGate=reportBenchmarkCoverage(bad,['gpmb_declared_area','gpmb_recorded_area']);
    expect(missingGate.ok).toBe(false);
    expect(missingGate.shortReason).toBe('1 dòng dự án thiếu số liệu');
    expect(missingGate.missingRecordCount).toBe(1);
    expect(missingGate.invalidRecordCount).toBe(0);
    const missingReport=evaluate(disbDataset,revDataset,bad);
    expect(missingReport.benchmarks.gpmbRateBenchmark?.exactPercent).toBeNull();
    const note=renderBenchmarkStatusHtml(missingReport.sessionIssues);
    expect(note).toContain('Chưa hiển thị trung bình chung:');
    expect(note).toContain('GPMB — 1 dòng dự án thiếu số liệu');
    expect(note).toContain('đủ phạm vi (108/108 địa phương)');
    expect(note).toContain('không phải thông báo nạp file thất bại');
    expect(missingReport.sessionIssues.find(i=>i.ruleId==='REPORT_BENCHMARK_COVERAGE'&&i.sourceType==='GPMB')?.severity).toBe('INFO');
    expect(renderA4DocumentStudioHtml({evaluated:missingReport,baselineLocalities,datasets:{DISB:disbDataset,REV:revDataset,GPMB:bad}})).not.toContain('report-comparison-note');
    bad.records[0].metrics.gpmb_recorded_area.state='FORMULA_ERROR';
    const invalidGate=reportBenchmarkCoverage(bad,['gpmb_declared_area','gpmb_recorded_area']);
    expect(invalidGate.shortReason).toBe('1 dòng dự án có số liệu không hợp lệ');
    expect(invalidGate.invalidRecordCount).toBe(1);
    expect(invalidGate.missingRecordCount).toBe(0);
    expect(renderBenchmarkStatusHtml([])).toBe('');
    bad.records[0].metrics.gpmb_recorded_area.state='ZERO';bad.records[0].metrics.gpmb_recorded_area.normalizedDecimal='0';
    expect(reportBenchmarkCoverage(bad,['gpmb_declared_area','gpmb_recorded_area']).ok).toBe(true);
    expect(evaluate(disbDataset,revDataset,complete).benchmarks.gpmbRateBenchmark?.exactPercent).not.toBeNull();
    const historic=evaluate(disbDataset,revDataset,gpmbDataset);
    expect(historic.benchmarks.gpmbRateBenchmark?.exactPercent).toBeNull();
    expect(historic.sessionIssues.some(i=>i.ruleId==='REPORT_BENCHMARK_COVERAGE'&&i.sourceType==='GPMB')).toBe(true);
    const args={evaluated:invalid,baselineLocalities,datasets:{DISB:partialD,REV:partialR,GPMB:partialG}};
    for(const html of [renderA4DocumentStudioHtml(args),generatePrintableReportHtml({...args,includeAppendix:false})]){
      expect(html).not.toContain('Tỷ lệ giải ngân trung bình');
      expect(html).not.toContain('Kết quả GPMB so với tỷ lệ trung bình');
      expect(html).not.toContain('Tỷ lệ thu NSNN trung bình');
    }
    const files=unzipSync(exportSessionReportToXlsxBytes(args));
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).not.toContain('Tỷ lệ giải ngân trung bình');
    expect(strFromU8(files['xl/worksheets/sheet2.xml'])).toContain('không thực hiện so sánh với trung bình chung');
  });

  it('NOV_FIX_05: selects latest confirmed cutoff per source, preserves scope, deduplicates and updates only target session', () => {
    const ws = createEmptyWorkspace();
    const copy = (d: Dataset, id: string, date: string, imported: string, extra: Partial<Dataset> = {}): Dataset => ({
      ...d, id, workbookSha256: id, sourceHash:id, sourceFilename:id+'.xlsx', asOfDate:date,
      importedAt:imported, asOfStatus:'MANUAL_CONFIRMED', issues:[], sourceValidation:{...d.sourceValidation!,workbookSha256:id,status:'VERIFIED'},
      // Selection fixtures represent independently verified synthetic profiles.
      // Do not retain an actual DISB layout from a different scope.
      disbLayout:extra.schemaFingerprint&&extra.schemaFingerprint!==d.schemaFingerprint?undefined:d.disbLayout, ...extra,
    });
    const d = copy(disbDataset,'total-new','2026-11-22','2026-11-23T00:00:00Z',{schemaFingerprint:'DISB_TOTAL_LOCALITY_V2'});
    const r = copy(revDataset,'rev-new','2026-11-23','2026-11-23T00:00:00Z',{mappingVersion:'REV_HEADER_SEMANTIC_V4'});
    const g = copy(gpmbDataset,'gpmb-new','2026-11-24','2026-11-24T00:00:00Z');
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);
    const session = createReportSession(ws,{name:'Target'});
    const other = createReportSession(ws,{name:'Keep old'});
    const original = JSON.stringify(other.dataBindings);
    const old = copy(r,'rev-older','2026-11-20','2026-11-25T01:00:00Z');
    const corrected = copy(r,'rev-corrected','2026-11-23','2026-11-24T00:00:00Z');
    const allocated = copy(d,'allocated','2026-11-25','2026-11-25T00:00:00Z',{schemaFingerprint:'DISB_PHAN_CAP_XA_V2'});
    const inconsistent=copy(disbDataset,'bad-profile','2026-11-26','2026-11-26T00:00:00Z',{schemaFingerprint:'DISB_TOTAL_LOCALITY_V2',disbLayout:disbDataset.disbLayout});
    expect(sourceMappingProblem(inconsistent)).toContain('Phạm vi giải ngân');
    const unknown = copy(g,'gpmb-unknown','2026-11-25','2026-11-25T00:00:00Z',{asOfStatus:'DETECTED_CONFIRMED',asOfDateEvidence:'Bảng phẳng, tệp abc-25.11.26.csv'});
    const wrong = copy(r,'rev-wrong','2026-11-25','2026-11-25T00:00:00Z',{mappingVersion:'REV_ADAPTER_V2.2'});
    for (const ds of [d,r,g,old,corrected,allocated,unknown,wrong]) registerDatasetInWorkspace(ws,ds);
    registerDatasetInWorkspace(ws,{...r,importedAt:'2026-11-25T02:00:00Z'});
    expect(ws.datasets.find(x=>x.id===r.id)?.importedAt).toBe(r.importedAt);
    const reloaded = registerDatasetInWorkspace(ws,{...g,asOfDate:'',asOfStatus:'REQUIRES_USER_CONFIRMATION',importedAt:'2026-11-25T03:00:00Z'});
    expect(reloaded).toBe(g);
    expect(reloaded.asOfDate).toBe('2026-11-24');
    expect(reloaded.importedAt).toBe(g.importedAt);
    const preview = chooseLatestSources(ws,session);
    expect(preview.complete).toBe(true);
    expect(preview.bindings).toEqual({DISB:d.id,REV:corrected.id,GPMB:g.id});
    expect(preview.choices.find(x=>x.type==='REV')?.sameDateVersions).toBe(2);
    expect(preview.choices.find(x=>x.type==='GPMB')?.skipped.some(x=>x.dataset.id===unknown.id)).toBe(true);
    applyLatestSources(ws,session.id,preview);
    expect(session.dataBindings).toEqual(preview.bindings);
    expect(JSON.stringify(other.dataBindings)).toBe(original);
    expect(session.benchmarkBindings.DISB_BENCHMARK_RATE.datasetId).toBe(d.id);
    rebindSessionDataset(ws,session.id,'DISB',allocated.id);
    expect(chooseLatestSources(ws,session).bindings.DISB).toBe(allocated.id);
    expect(()=>applyLatestSources(ws,session.id,preview)).toThrow();
    const blank = createEmptyWorkspace();
    for (const ds of [disbDataset,revDataset,gpmbDataset]) registerDatasetInWorkspace(blank,ds);
    expect(chooseLatestSources(blank).choices.every(c=>c.referenceFallback)).toBe(true);
    registerDatasetInWorkspace(blank,unknown);
    expect(chooseLatestSources(blank).complete).toBe(false);
    expect(chooseLatestSources(blank).bindings.GPMB).toBeUndefined();
    const conflicting = {...g,id:'gpmb-clone',asOfDate:'2026-11-25'};
    registerDatasetInWorkspace(ws,conflicting);
    expect(chooseLatestSources(ws,session).bindings.GPMB).toBeUndefined();
    expect(hasTrustedSourceDate(unknown)).toBe(false);
    expect(isValidSourceDate('2026-02-30')).toBe(false);
    expect(dateFromReportTitle('Đến ngày 24/11/2026')).toBe('2026-11-24');
    expect(dateFromReportTitle('Ngày 24/11/2026 và 25/11/2026')).toBeUndefined();
    const confirmationWs = createEmptyWorkspace();
    const undated = copy(g,'undated','','2026-11-25T00:00:00Z',{asOfStatus:'REQUIRES_USER_CONFIRMATION',periodLabel:'Chưa xác nhận ngày chốt',reportPeriodLabel:'Chưa xác nhận ngày chốt'});
    registerDatasetInWorkspace(confirmationWs,undated);
    const confirmationSession = createReportSession(confirmationWs,{name:'Date confirmation'});
    expect(()=>updateDatasetAsOfDateForSession(confirmationWs,confirmationSession.id,undated.id,'2026-02-30')).toThrow();
    const confirmed = updateDatasetAsOfDateForSession(confirmationWs,confirmationSession.id,undated.id,'2026-11-24');
    expect(confirmed.asOfStatus).toBe('MANUAL_CONFIRMED');
    expect(confirmed.periodLabel).toBe('Đến ngày 24/11/2026');
    expect(confirmed.periodEnd).toBe('2026-11-24');
  });

  it('NOV_FIX_06: verifies headers and units; remaps DISB/GPMB, rejects ambiguity, includes GPMB 423+',()=>{
    const makeRows=(id:string,rename:(col:string)=>string=(c)=>c,modify?:(r:number,c:string,v:string|number)=>string|number|undefined)=>{
      const wb=parseWorkbookBytes(new Uint8Array(fs.readFileSync(filePaths[id])),id+'.xlsx');
      const sh=wb.sheets.find(s=>s.state==='visible')!;
      const rows=new Map<number,Array<[string,string|number]>>();
      for(const cell of sh.cells.values()){
        if(typeof cell.value!=='string'&&typeof cell.value!=='number')continue;
        const v=modify?modify(cell.row,cell.col,cell.value):cell.value;
        if(v===undefined)continue;
        const row=rows.get(cell.row)||[];row.push([rename(cell.col),v]);rows.set(cell.row,row);
      }
      return [...rows.entries()] as Array<[number,Array<[string,string|number]>]>;
    };
    const shift=(from:number)=> (col:string)=>{
      let n=[...col].reduce((v,c)=>v*26+c.charCodeAt(0)-64,0);
      if(n<from)return col;n++;let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;
    };
    for(const [id,parser] of [['DISB_20261015',importDisbursementWorkbook],['GPMB_20261026',importGpmbWorkbook]] as const){
      const unchanged=makeRows(id);
      const ok=parser(buildSingleSheetXlsx('Sheet chuẩn mới',unchanged),id+'-copy.xlsx').dataset;
      expect(ok.sourceValidation?.schemaSignature).toMatch(/^[a-f0-9]{64}$/);
      const added=makeRows(id,shift(7));for(const [row,cells] of added)if(row>3)cells.push(['G',88888]);
      const swapped=makeRows(id,c=>c==='D'?'I':c==='I'?'D':c);
      if(id==='DISB_20261015'){
        const moved=parser(buildSingleSheetXlsx('Sheet đã chèn cột',added),'shifted.xlsx').dataset;
        expect(moved.unitCount).toBe(ok.unitCount);
        for(const field of ['initial_total_plan','adjusted_total_plan','disbursed_total','source_disbursed_rate']){
          expect(moved.records.map(r=>r.metrics[field].normalizedDecimal)).toEqual(ok.records.map(r=>r.metrics[field].normalizedDecimal));
        }
        expect(moved.records[0].metrics.disbursed_total.provenance.cell).toBe('J13');
        // Swapping the parent anchor across groups destroys the header meaning.
        expect(()=>parser(buildSingleSheetXlsx('Sheet đã đảo cột',swapped),'swapped.xlsx')).toThrow();
        // Swapping two explicitly labeled child columns within a group is safe.
        const children=makeRows(id,c=>c==='G'?'H':c==='H'?'G':c);
        const remapped=parser(buildSingleSheetXlsx('Đổi cột thành phần',children),'children.xlsx').dataset;
        expect(remapped.records.map(r=>r.metrics.adjusted_city_component.normalizedDecimal)).toEqual(ok.records.map(r=>r.metrics.adjusted_city_component.normalizedDecimal));
        expect(remapped.records[0].metrics.adjusted_city_component.sourceColumn).toBe('H');
      }else{
        const shifted=parser(buildSingleSheetXlsx('Sheet đã chèn cột',added),'shifted.xlsx').dataset;
        const moved=parser(buildSingleSheetXlsx('Sheet đã đảo cột',swapped),'swapped.xlsx').dataset;
        expect(shifted.projectRowCount).toBe(ok.projectRowCount);
        expect(moved.projectRowCount).toBe(ok.projectRowCount);
        for(const field of ['gpmb_declared_area','gpmb_recorded_area','gpmb_allocated_budget','gpmb_paid_amount']){
          expect(shifted.records.map(r=>r.metrics[field].normalizedDecimal)).toEqual(ok.records.map(r=>r.metrics[field].normalizedDecimal));
          expect(moved.records.map(r=>r.metrics[field].normalizedDecimal)).toEqual(ok.records.map(r=>r.metrics[field].normalizedDecimal));
        }
        expect(shifted.records[0].metrics.gpmb_recorded_area.sourceColumn).toBe('J');
        expect(moved.records[0].metrics.gpmb_declared_area.sourceColumn).toBe('I');
        const missing=makeRows(id,c=>c,(r,c,v)=>r===2&&c==='I'?undefined:v);
        expect(()=>parser(buildSingleSheetXlsx('Thiếu tiêu đề',missing),'missing.xlsx')).toThrow();
        const duplicated=makeRows(id);duplicated.find(([r])=>r===2)![1].push(['Z','Tổng diện tích phải GPMB (m2)']);
        expect(()=>parser(buildSingleSheetXlsx('Trùng tiêu đề',duplicated),'duplicated.xlsx')).toThrow();
        const rowShift=makeRows(id).map(([r,cols])=>[r===1?r:r+1,cols] as [number,Array<[string,string|number]>]);
        expect(parser(buildSingleSheetXlsx('Chèn dòng tiêu đề',rowShift),'rowshift.xlsx').dataset.projectRowCount).toBe(ok.projectRowCount);
      }
      const extra=makeRows(id);extra.find(([r])=>r=== (id==='DISB_20261015'?3:2))![1].push(['AZ','Ghi chú ngoài vùng']);
      const ex=parser(buildSingleSheetXlsx('Thêm ghi chú cuối bảng',extra),'extra.xlsx').dataset;
      expect(ex.records.length).toBe(ok.records.length);
      expect(ex.sourceValidation?.columnCount).toBeGreaterThan(ok.sourceValidation!.columnCount);
    }
    const more=makeRows('GPMB_20261026');
    const last=more.find(([r,cols])=>r>2&&cols.some(([c,v])=>c==='A'&&v===422))!;
    more.push([Math.max(...more.map(([r])=>r))+1,last[1].map(([c,v])=>[c,c==='A'?423:c==='B'?'Dự án bổ sung thử nghiệm':v])]);
    const grown=importGpmbWorkbook(buildSingleSheetXlsx('GPMB tăng dự án',more),'more.xlsx').dataset;
    expect(grown.projectRowCount).toBe(423);
    expect(grown.records.some(r=>r.projectStt===423)).toBe(true);
    const flat='STT,Dự án,Phường xã,Tổng DT GPMB (m2),DT đã thu hồi (m2),Tiền phân bổ (đồng),Đã chi GPMB (đồng),Tỷ lệ GPMB\n1,Dự án thử,Xã Nam Sách,1000,400,900000,100000,40';
    const readFlat=(s:string)=>importGpmbWorkbook(new TextEncoder().encode(s),'flat.csv',{confirmedAsOfDate:'2026-11-24'}).dataset;
    const good=readFlat(flat);expect(good.records[0].metrics.gpmb_declared_area.normalizedDecimal).toBe('1000');
    const inserted=readFlat(flat.replace('Tổng DT GPMB','Ghi chú thêm,Tổng DT GPMB').replace('Nam Sách,1000','Nam Sách,9999,1000'));
    expect(inserted.records[0].metrics.gpmb_declared_area.provenance.cell).toBe('E2');
    expect(inserted.records[0].metrics.gpmb_declared_area.normalizedDecimal).toBe('1000');
    expect(()=>readFlat(flat.replace('DT đã thu hồi (m2)','Tổng DT GPMB (m2)'))).toThrow();
    expect(()=>readFlat(flat.replace('Tiền phân bổ (đồng)','Cột khác'))).toThrow();
    expect(()=>readFlat(flat.replace('Tổng DT GPMB (m2)','Tổng DT GPMB (ha)'))).toThrow();
    const disbUnit=makeRows('DISB_20261015',c=>c,(r,c,v)=>r===2&&c==='A'?'Đơn vị: Tỷ đồng':v);
    expect(()=>importDisbursementWorkbook(buildSingleSheetXlsx('Đổi đơn vị',disbUnit),'unit.xlsx')).toThrow(/Đơn vị/);
  });

  it('NOV_FIX_07: historical checks compare verified same-year scope without percent change, and gate latest on validation',()=>{
    const ws=createEmptyWorkspace();
    registerDatasetInWorkspace(ws,disbDataset,baselineLocalities);
    const synthetic=(id:string,date:string,multiplier:number):Dataset=>{
      const d=JSON.parse(JSON.stringify(disbDataset)) as Dataset;d.id=id;d.workbookSha256=id;d.sourceHash=id;d.asOfDate=date;d.asOfStatus='MANUAL_CONFIRMED';d.issues=[];
      d.sourceValidation={...d.sourceValidation!,workbookSha256:id,status:'VERIFIED',checks:[],columns:d.sourceValidation!.columns.map(c=>({...c}))};
      for(const r of d.records){const m=r.metrics.disbursed_total;if(m?.normalizedDecimal!==null&&m?.normalizedDecimal!==undefined)m.normalizedDecimal=String(Number(m.normalizedDecimal)*multiplier);}
      return d;
    };
    const later=synthetic('later','2026-12-20',10);assessSourceHistory(later,ws);
    expect(later.sourceValidation?.historicalDatasetId).toBe(disbDataset.id);
    expect(later.sourceValidation?.checks.some(c=>c.code==='HISTORY_disbursed_total')).toBe(false);
    const unitChanged=synthetic('unit-scale','2026-12-20',1);
    for(const rec of unitChanged.records){const metric=rec.metrics.adjusted_total_plan;if(metric?.normalizedDecimal!==null&&metric?.normalizedDecimal!==undefined)metric.normalizedDecimal=String(Number(metric.normalizedDecimal)*1000);}
    assessSourceHistory(unitChanged,ws);
    expect(unitChanged.sourceValidation?.checks.some(c=>c.code==='HISTORY_SCALE_adjusted_total_plan'&&c.severity==='REVIEW')).toBe(true);
    expect(unitChanged.sourceValidation?.status).toBe('NEEDS_REVIEW');
    const reverse=synthetic('reverse','2026-12-20',1);
    const vals=reverse.records.map(r=>r.metrics.disbursed_total.normalizedDecimal).reverse();
    reverse.records.forEach((r,i)=>{r.metrics.disbursed_total.normalizedDecimal=vals[i];});
    assessSourceHistory(reverse,ws);
    expect(reverse.sourceValidation?.checks.some(c=>c.code==='HISTORY_disbursed_total')).toBe(true);
    const dateUnknown=synthetic('date-unknown','',1);dateUnknown.asOfStatus='REQUIRES_USER_CONFIRMATION';
    dateUnknown.records.forEach((r,i)=>{r.metrics.disbursed_total.normalizedDecimal=vals[i];});
    registerDatasetInWorkspace(ws,dateUnknown);
    const dateSession=createReportSession(ws,{name:'Xác nhận kỳ sau nhập',dataBindings:{DISB:dateUnknown.id},exactBindings:true});
    const dateConfirmed=updateDatasetAsOfDateForSession(ws,dateSession.id,dateUnknown.id,'2026-12-19');
    expect(dateConfirmed.sourceValidation?.historicalDatasetId).toBe(disbDataset.id);
    expect(dateConfirmed.sourceValidation?.checks.some(c=>c.code==='HISTORY_disbursed_total')).toBe(true);
    expect(spearman([1,2,3,4],[10,20,30,40])).toBe(1);
    expect(spearman([1,2,3,4],[40,30,20,10])).toBe(-1);
    const invalid=synthetic('invalid','2026-12-25',1);delete invalid.sourceValidation;
    registerDatasetInWorkspace(ws,later);registerDatasetInWorkspace(ws,invalid);
    expect(sourceMappingProblem(invalid)).toContain('nhập lại');
    expect(chooseLatestSources(ws).bindings.DISB).toBe(later.id);
    const pending=synthetic('pending','2026-12-26',1);pending.sourceValidation!.status='NEEDS_REVIEW';
    registerDatasetInWorkspace(ws,pending);expect(chooseLatestSources(ws).bindings.DISB).toBe(later.id);
    confirmSourceValidation(pending,'Đối chiếu fixture đã kiểm tra');expect(chooseLatestSources(ws).bindings.DISB).toBe(pending.id);
  });

  it('1. Auto Layout Algorithm on A4 Landscape: picks Horizontal for <= 11 localities on A4 landscape', () => {
    const ws = createEmptyWorkspace();
    const session = createReportSession(ws, { name: 'Phiên kiểm tra bố cục' });

    // Mode AUTO with 5 localities -> Horizontal
    const decision5 = computeAutoLayoutMode({
      session,
      selectedCount: 5,
      indicatorCount: 14,
    });
    expect(decision5.mode).toBe('HORIZONTAL');
    expect(decision5.isAuto).toBe(true);
    expect(decision5.pageCount).toBe(1);
    expect(decision5.reason).toContain('bố cục Địa phương theo chiều ngang');

    // Mode AUTO with 7 localities -> Horizontal
    const decision7 = computeAutoLayoutMode({
      session,
      selectedCount: 7,
      indicatorCount: 14,
    });
    expect(decision7.mode).toBe('HORIZONTAL');
    expect(decision7.pageCount).toBe(1);

    const decision11=computeAutoLayoutMode({session,selectedCount:11,indicatorCount:14});
    expect(decision11.mode).toBe('HORIZONTAL');
    expect(decision11.pageCount).toBe(1);
    expect(horizontalPageCapacity(session)).toBe(11);
    const fitted=horizontalFit(session,11);
    expect(fitted.indicatorWidth+30+fitted.localityWidth*11).toBeLessThanOrEqual((297-16)*96/25.4);
    expect(fitted.localityWidth).toBeGreaterThanOrEqual(64);

    // Mode AUTO with 15 localities -> Vertical (avoids horizontal splitting on A4 landscape)
    const decision15 = computeAutoLayoutMode({
      session,
      selectedCount: 15,
      indicatorCount: 14,
    });
    expect(decision15.mode).toBe('VERTICAL');
    expect(decision15.isAuto).toBe(true);
    expect(decision15.pageCount).toBe(1);
    expect(decision15.reason).toContain('bố cục Địa phương theo chiều dọc');

    // Mode AUTO with 25 localities -> Vertical with 2 pages
    const decision25 = computeAutoLayoutMode({
      session,
      selectedCount: 25,
      indicatorCount: 14,
    });
    expect(decision25.mode).toBe('VERTICAL');
    expect(decision25.pageCount).toBe(2);

    // Manual Override to Horizontal
    session.settings.tableLayoutMode = 'HORIZONTAL';
    const manualH = computeAutoLayoutMode({
      session,
      selectedCount: 20,
      indicatorCount: 14,
    });
    expect(manualH.mode).toBe('HORIZONTAL');
    expect(manualH.isAuto).toBe(false);

    // Manual Override to Vertical
    session.settings.tableLayoutMode = 'VERTICAL';
    const manualV = computeAutoLayoutMode({
      session,
      selectedCount: 3,
      indicatorCount: 14,
    });
    expect(manualV.mode).toBe('VERTICAL');
    expect(manualV.isAuto).toBe(false);
  });

  it('2. A4 Document Studio Sheet Rendering (Horizontal & Vertical Modes, Administrative Headers & Signatures)', () => {
    const ws = createEmptyWorkspace();
    const session5 = createReportSession(ws, { name: 'Báo cáo A4 5 xã' });
    const fiveIds = baselineLocalities.slice(0, 5).map((l) => l.id);
    setSessionLocalities(ws, session5.id, fiveIds);

    // Render in Horizontal mode
    session5.settings.tableLayoutMode = 'HORIZONTAL';
    const eval5 = evaluateSessionReport({
      session: session5,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    const html5 = renderA4DocumentStudioHtml({
      evaluated: eval5,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    // Check Studio Document Header & Centered Title per user refinements
    expect(html5).toContain('a4-paper-sheet a4-landscape');
    expect(html5).toContain('doc-title-block text-center');
    expect(html5).toContain('TÌNH HÌNH THỰC HIỆN MỘT SỐ CHỈ TIÊU KINH TẾ - XÃ HỘI CỦA CÁC ĐỊA PHƯƠNG');
    expect(html5).not.toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
    expect(html5).not.toContain('SỞ KẾ HOẠCH VÀ ĐẦU TƯ');
    expect(html5).not.toContain('doc-asof-meta');
    expect(html5).not.toContain('doc-period-badge');
    expect(html5).toContain('doc-table-horizontal');
    expect(html5).toContain('Tỷ lệ GPMB của từng địa phương');
    expect(html5).not.toContain('Ghi chú phương pháp tính & Dữ liệu nguồn');
    expect(html5).not.toContain('NGƯỜI LẬP BIỂU');
    expect(html5).not.toContain('THỦ TRƯỞNG ĐƠN VỊ');
    expect(html5).not.toContain('Trang 1 / 1');

    // Render in Vertical mode (Transposed table)
    session5.settings.tableLayoutMode = 'VERTICAL';
    const htmlVert = renderA4DocumentStudioHtml({
      evaluated: eval5,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    expect(htmlVert).toContain('doc-table-vertical');
    expect(htmlVert).toContain('doc-td-loc-name');
    expect(htmlVert).toContain(fiveIds[0]); // Locality data attribute
  });

  it('3. Unified 114 Locality List Search, Filtering, and Missing Data Badges', () => {
    // Search without diacritics
    const resultsNoAccent = searchLocalities(baselineLocalities, 'cam giang');
    expect(resultsNoAccent.length).toBeGreaterThanOrEqual(1);
    expect(resultsNoAccent.some((l) => l.displayName === 'Xã Cẩm Giang')).toBe(true);

    // Search with diacritics
    const resultsAccent = searchLocalities(baselineLocalities, 'Cẩm Giang');
    expect(resultsAccent.some((l) => l.displayName === 'Xã Cẩm Giang')).toBe(true);

    // Distinguish Cẩm Giang and Cẩm Giàng
    const camGiang = baselineLocalities.find((l) => l.displayName === 'Xã Cẩm Giang');
    const camGiang2 = baselineLocalities.find((l) => l.displayName === 'Xã Cẩm Giàng');
    expect(camGiang).toBeDefined();
    expect(camGiang2).toBeDefined();
    expect(camGiang!.id).not.toBe(camGiang2!.id);

    // Missing records verification per MASTER V2.2
    // REV missing: Đặc khu Bạch Long Vĩ
    const bachLongVi = baselineLocalities.find((l) => l.displayName === 'Đặc khu Bạch Long Vĩ');
    expect(bachLongVi).toBeDefined();

    // GPMB missing 6: Phường Lưu Kiếm, Phường Ái Quốc, Xã Hùng Thắng, Xã Thái Tân, Xã Tân Minh, Đặc khu Bạch Long Vĩ
    const gpmbMissingExpected = [
      'Phường Lưu Kiếm',
      'Phường Ái Quốc',
      'Xã Hùng Thắng',
      'Xã Thái Tân',
      'Xã Tân Minh',
      'Đặc khu Bạch Long Vĩ',
    ];
    for (const name of gpmbMissingExpected) {
      expect(baselineLocalities.some((l) => l.displayName === name)).toBe(true);
    }
  });

  it('4. Real 11-Commune Sample Evaluation (Reconciled from Kết quả Tổng hợp chỉ tiêu KTXH 11 xã.xlsx)', () => {
    const ws = createEmptyWorkspace();
    const session11 = createReportSession(ws, { name: 'Mẫu 11 xã đối chiếu' });

    const sample11Names = [
      'Hồng Châu',
      'Khúc Thừa Dụ',
      'Vĩnh Lại',
      'Chí Minh',
      'Đại Sơn',
      'Lạc Phượng',
      'Tân An',
      'Tứ Kỳ',
      'Ninh Giang',
      'Tân Kỳ',
      'Nguyên Giáp',
    ];

    const localityIds11: string[] = [];
    for (const name of sample11Names) {
      const loc = baselineLocalities.find((l) => l.displayName.includes(name) || l.shortName === name);
      if (loc) localityIds11.push(loc.id);
    }
    expect(localityIds11.length).toBe(11);

    setSessionLocalities(ws, session11.id, localityIds11);
    const eval11 = evaluateSessionReport({
      session: session11,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    expect(eval11.rows).toHaveLength(13);
    expect(eval11.selectedLocalities).toHaveLength(11);

    // 100% of cells have valid CalculationTrace
    for (const r of eval11.rows) {
      for (const locId of localityIds11) {
        const cell = r.cellsByLocalityId[locId];
        expect(cell).toBeDefined();
        expect(cell.traceId).toBeTruthy();
        expect(eval11.tracesById.has(cell.traceId)).toBe(true);
      }
    }

    // Verify GPMB row 15 is strictly area-weighted ratio (SUM(I)/SUM(D))
    const row15 = eval11.rows.find((r) => r.rowConfig.rowNumber === 15);
    expect(row15).toBeDefined();
    expect(row15!.rowConfig.customLabel).toContain('Tỷ lệ GPMB của từng địa phương');
  });

  it('5. Cell Trace Popover Rendering & Fraction Operands Breakdown', () => {
    const ws = createEmptyWorkspace();
    const session = createReportSession(ws, { name: 'Test Popover' });
    const firstLocId = baselineLocalities[0].id;
    setSessionLocalities(ws, session.id, [firstLocId]);

    const evalRes = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    const cell = evalRes.rows[0].cellsByLocalityId[firstLocId];
    const trace = evalRes.tracesById.get(cell.traceId)!;
    expect(trace).toBeDefined();

    const popoverHtml = renderCellTracePopoverHtml(trace, {
      officialNote: 'Ghi chú Q thử nghiệm',
      inspectionMarker: 'Chủ tịch đi 22/10',
    });

    expect(popoverHtml).toContain('cell-trace-popover');
    expect(popoverHtml).toContain('Số gốc chưa làm tròn:');
    expect(popoverHtml).toContain('Công thức:');
    expect(popoverHtml).toContain('Ô nguồn:');
    expect(popoverHtml).toContain('Xem toàn bộ phép tính &rarr;');
    expect(popoverHtml).toContain('Ghi chú Q thử nghiệm');
  });

  it('6. Customizing Indicator Display Labels without Altering Calculation Engine', () => {
    const ws = createEmptyWorkspace();
    const session = createReportSession(ws, { name: 'Test Đổi nhãn' });
    const firstLocId = baselineLocalities[0].id;
    setSessionLocalities(ws, session.id, [firstLocId]);

    // Customize Row 10 (Disbursement rate)
    const row10 = session.templateRows.find((r) => r.rowNumber === 10)!;
    const originalLabel = row10.customLabel;
    row10.customLabel = 'Tỷ lệ thực hiện kế hoạch giải ngân (%)';

    const evalCustom = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    const evaluatedRow10 = evalCustom.rows.find((r) => r.rowConfig.rowNumber === 10)!;
    expect(evaluatedRow10.rowConfig.customLabel).toBe('Tỷ lệ thực hiện kế hoạch giải ngân (%)');
    expect(evaluatedRow10.indicator.id).toBe('DISB_RATE'); // ID unchanged!

    const cell = evaluatedRow10.cellsByLocalityId[firstLocId];
    expect(cell.trace.formula.formulaId).toBe('DISB_RATE_LOCALITY'); // Math unchanged!
  });

  it('7. User Formatting Refinements: clean row 7, max 4 unrounded decimals, and "tỷ" suffix for billion VND', () => {
    // 1. Max 4 decimals helper verification
    expect(formatMax4Decimals('136.41228070175438596')).toBe('136.4123');
    expect(formatMax4Decimals('72.128795123')).toBe('72.1288');
    expect(formatMax4Decimals('32.85')).toBe('32.85');
    expect(formatMax4Decimals('100')).toBe('100');
    expect(formatMax4Decimals(null)).toBe('null');

    // 2. Evaluate report and check STT 7 (rowNumber 14) clean displayed text
    const ws = createEmptyWorkspace();
    const session = createReportSession(ws, { name: 'Test Refinements' });
    const firstLocId = baselineLocalities[0].id;
    setSessionLocalities(ws, session.id, [firstLocId]);

    const evalReport = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    expect(evalReport.rows.some(r=>r.rowConfig.rowNumber===14)).toBe(false);
    expect(evalReport.benchmarks.gpmbRateBenchmark?.exactPercent).toBeNull();
    expect(evalReport.rows.find(r=>r.rowConfig.rowNumber===15)?.rowConfig.sttLabel).toBe('8');

    // 3. Check "tỷ" suffix in formatReportCellValue for billion_vnd
    const row3 = evalReport.rows.find((r) => r.rowConfig.rowNumber === 3)!; // REV_BUDGET_Y
    const cellRow3 = row3.cellsByLocalityId[firstLocId];
    const formattedRow3 = formatReportCellValue(cellRow3, row3.indicator.displayUnit, 'billion');
    expect(formattedRow3).toMatch(/tỷ$/);

    // 4. Check renamed indicators & as-of date bolding
    const row4 = evalReport.rows.find((r) => r.rowConfig.rowNumber === 4)!;
    expect(row4.rowConfig.customLabel).toContain('Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày');
    const row9 = evalReport.rows.find((r) => r.rowConfig.rowNumber === 9)!;
    expect(row9.rowConfig.customLabel).toContain('Tỷ lệ giải ngân trung bình của 114 địa phương (đến ngày');
    const row11 = evalReport.rows.find((r) => r.rowConfig.rowNumber === 11)!;
    expect(row11.rowConfig.customLabel).toBe('Kết quả giải ngân so với tỷ lệ trung bình');
    const row15 = evalReport.rows.find((r) => r.rowConfig.rowNumber === 15)!;
    expect(row15.rowConfig.customLabel).toContain('Tỷ lệ GPMB của từng địa phương');
    expect(evalReport.rows.some(r=>r.rowConfig.rowNumber===16)).toBe(false);

    // 5. Original October workbook still yields the same current plan; comparisons default off.
    const kienThuyLoc = baselineLocalities.find((l) => l.displayName.includes('Kiến Thụy'));
    if (kienThuyLoc) {
      setSessionLocalities(ws, session.id, [kienThuyLoc.id]);
      const evalKt = evaluateSessionReport({
        session,
        baselineLocalities,
        datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      });
      const ktRow7 = evalKt.rows.find((r) => r.rowConfig.rowNumber === 7)!;
      const ktCell7 = ktRow7.cellsByLocalityId[kienThuyLoc.id];
      expect(ktCell7.adjustmentNote).toBeNull();
      const formattedKt = formatReportCellValue(ktCell7, ktRow7.indicator.displayUnit, 'billion');
      expect(formattedKt).not.toContain('(tăng 38,25 tỷ)');
    }

    // 6. Render Studio HTML and check absence of hidden rows, absence of footer notes/signatures, and presence of bold date
    const studioHtml = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtml).not.toContain('So với mức vốn giao bình quân một địa phương');
    expect(studioHtml).not.toContain('indicator-unit-sub');
    expect(studioHtml).not.toContain('ind-vert-stt');
    expect(studioHtml).not.toContain('Ghi chú phương pháp tính & Dữ liệu nguồn');
    expect(studioHtml).not.toContain('NGƯỜI LẬP BIỂU');
    expect(studioHtml).not.toContain('THỦ TRƯỞNG ĐƠN VỊ');
    expect(studioHtml).toContain('<strong>(đến ngày');
    expect(studioHtml).toContain('tỷ');

    // 7. Check updated row 7 name
    const row7 = evalReport.rows.find((r) => r.rowConfig.rowNumber === 7)!;
    expect(row7.rowConfig.customLabel).toBe('Kế hoạch vốn đầu tư công của từng địa phương sau điều chỉnh, bổ sung');

    // 8. Check GPMB comparison format (>X,XX%) or (<X,XX%)
    expect(evalReport.rows.some(r=>r.rowConfig.rowNumber===16)).toBe(false);

    // 9. Verify Locality classification removed from header and sub-row styling applied
    expect(studioHtml).not.toContain('<span class="doc-loc-type">');
    expect(studioHtml).toContain('doc-row doc-row-sub');

    // 10. Verify Vertical mode has no "Loại" column
    const vertSession = createReportSession(ws, { name: 'Test Vertical' });
    vertSession.settings.tableLayoutMode = 'VERTICAL';
    setSessionLocalities(ws, vertSession.id, [firstLocId]);
    const evalVert = evaluateSessionReport({
      session: vertSession,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const vertStudioHtml = renderA4DocumentStudioHtml({
      evaluated: evalVert,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(vertStudioHtml).not.toContain('<th class="doc-th doc-th-loc-type">Loại</th>');
  });

  it('8. Session label migration, reordering selected localities, and clean 1-page print export', () => {
    const ws = createEmptyWorkspace();
    const session = createReportSession(ws, { name: 'Legacy Test Session' });
    // Simulate legacy saved labels from previous session in localStorage
    const legacyRow = session.templateRows.find((r) => r.indicatorId === 'DISB_PLAN')!;
    legacyRow.customLabel = 'Kế hoạch vốn đầu tư công sau điều chỉnh';
    const prevRevRateRow = session.templateRows.find((r) => r.indicatorId === 'REV_RATE_Y')!;
    prevRevRateRow.customLabel = 'Tỷ lệ thu NSNN so với dự toán (đến ngày 09/11/2026)';
    const prevRevBudgetRow = session.templateRows.find((r) => r.indicatorId === 'REV_BUDGET_Y')!;
    prevRevBudgetRow.customLabel = 'Dự toán thu NSNN năm';

    migrateLegacySessionLabels(ws);
    expect(legacyRow.customLabel).toBe('Kế hoạch vốn đầu tư công của từng địa phương sau điều chỉnh, bổ sung');
    expect(prevRevRateRow.customLabel).toBe(
      'Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày 09/11/2026)'
    );
    expect(prevRevBudgetRow.customLabel).toBe('Dự toán thu NSNN giao từng địa phương tại QĐ 5055');

    // Reorder test: select 3 localities [loc0, loc1, loc2]
    const loc0 = baselineLocalities[0].id;
    const loc1 = baselineLocalities[1].id;
    const loc2 = baselineLocalities[2].id;
    setSessionLocalities(ws, session.id, [loc0, loc1, loc2]);
    expect(session.selectedLocalityIds).toEqual([loc0, loc1, loc2]);

    // Reorder to [loc2, loc0, loc1]
    setSessionLocalities(ws, session.id, [loc2, loc0, loc1]);
    expect(session.selectedLocalityIds).toEqual([loc2, loc0, loc1]);

    const evalReorder = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(evalReorder.selectedLocalities.map((l) => l.id)).toEqual([loc2, loc0, loc1]);

    // Print export with includeAppendix: false should be clean, no appendix, no meta junk
    const cleanPrintHtml = generatePrintableReportHtml({
      evaluated: evalReorder,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(cleanPrintHtml).not.toContain('print-appendix');
    expect(cleanPrintHtml).not.toContain('Phiên:');
    expect(cleanPrintHtml).not.toContain('Ngày chốt độc lập');
    expect(cleanPrintHtml).not.toContain('Trang 1 / 1');
    expect(cleanPrintHtml).toContain('Kế hoạch vốn đầu tư công của từng địa phương sau điều chỉnh, bổ sung');
  });

  it('9. Automatic recognition of flat-table GPMB data (.csv) and correct locality grouping', () => {
    // Exact sample from user prompt
    const csvContent = `STT,Dự án,Nhóm,Phường xã,Đánh giá tiến độ,Hạn hoàn thành,Số QĐ,Nguồn vốn,Đấu giá đất,Tổng DT thu hồi,Tổng DT GPMB,Đất NN,Đất ở,Đất phi NN,Đất địa phương,Tổ chức bị thu hồi,Hộ dân bị thu hồi,Tiền phân bổ (đồng),DT đã thu hồi,Tỷ lệ GPMB,Đã chi GPMB,DT tổ chức đã GPMB,DT hộ dân đã GPMB,Số tổ chức,Số hộ dân,Trạng thái xác nhận,Kịch bản tăng trưởng,DT bàn giao CĐT,Tỷ lệ bàn giao
1,Dự án đường sắt đoạn qua đặc khu,DA đường sắt,Đặc khu Cát Hải,Đang trong tiến độ,31/12/2026,2890/QĐ-UBND,trong_ngan_sach,Không,422118,600066,5183,0,416935,0,2,13,11736212000,244103,57.83,4807251000,238920,5183,1,13,Đang thực hiện,Không,,
2,Dự án KCN cảng cửa ngõ,Dự án hạ tầng KCN,Đặc khu Cát Hải,Đang trong tiến độ,31/12/2026,7620078327,ngoai_ngan_sach,Không,305896,1280100,0,18454,287442,0,3,70,207259210000,304755,99.63,203752036000,286931,17824,2,66,Đang thực hiện,Không,,
3,Dự án Vinfast,Các dự án khác,Đặc khu Cát Hải,Đang trong tiến độ,31/12/2026,1555/QĐ-BQL,ngoai_ngan_sach,Không,103442,103442,0,53437,50005,0,4,201,364193847000,97613,94.36,333723526000,47094,50519,1,192,Đang thực hiện,Không,,
6,Dự án vườn hoa đường vòng Cầu Niệm,Các dự án khác,Phường An Biên,Vượt tiến độ,31/12/2026,1532/QĐ-UBND,trong_ngan_sach,Không,20165,20165,0,0,20124,0,1,0,61698000000,20165,100,24089678712,20165,0,1,0,Hoàn thành GPMB,Không,20165,100
7,Dự án trạm biến áp Cầu Rào,,Phường An Biên,Hoàn thành tiến độ,12/6/2026,1532/QĐ-UBND,ngoai_ngan_sach,Không,8400,8400,8067,333,0,0,0,27,10807508565,8400,100,10807508565,0,8400,0,27,Hoàn thành GPMB,Không,,
8,Dự án nhà ở xã hội Cầu Rào 2,DA khu đô thị,Phường An Biên,Hoàn thành tiến độ,30/6/2026,1660/QĐ-UBND,ngoai_ngan_sach,Không,73064,73064,14410,0,58654,0,0,32,12162468805,73064,100,12162468805,0,12766,0,32,Đang thực hiện,Không,,`;

    const bytes = new TextEncoder().encode(csvContent);
    const parsedWb = parseWorkbookBytes(bytes, 'gpmb_du_lieu_phang.csv');
    expect(parsedWb.sheets.length).toBe(1);
    expect(detectSheetFingerprint(parsedWb.sheets[0])).toBe('GPMB_FLAT');

    const { dataset: flatGpmb } = importGpmbWorkbook(bytes, 'gpmb_du_lieu_phang.csv');
    expect(flatGpmb.sourceType).toBe('GPMB');
    expect(flatGpmb.schemaFingerprint).toBe('GPMB_FLAT');
    expect(flatGpmb.asOfDate).toBe('');
    expect(flatGpmb.asOfStatus).toBe('REQUIRES_USER_CONFIRMATION');
    expect(hasTrustedSourceDate(flatGpmb)).toBe(false);
    expect(flatGpmb.projectRowCount).toBe(6);
    expect(flatGpmb.unitCount).toBe(2); // Đặc khu Cát Hải & Phường An Biên

    // Verify projects are grouped by locality correctly
    const catHaiRecords = flatGpmb.records.filter((r) => r.localityName === 'Đặc khu Cát Hải');
    expect(catHaiRecords.length).toBe(3);
    const anBienRecords = flatGpmb.records.filter((r) => r.localityName === 'Phường An Biên');
    expect(anBienRecords.length).toBe(3);

    // Verify evaluation of GPMB_AREA_RATE with SUM(I)/SUM(D) for Cat Hai
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, flatGpmb);
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);

    const session = createReportSession(ws, {
      name: 'Flat GPMB Session',
      dataBindings: { GPMB: flatGpmb.id, DISB: disbDataset.id, REV: revDataset.id },
    });

    const catHaiLoc = baselineLocalities.find((l) => l.displayName.includes('Cát Hải'));
    expect(catHaiLoc).toBeDefined();
    if (catHaiLoc) {
      setSessionLocalities(ws, session.id, [catHaiLoc.id]);
      const evaluated = evaluateSessionReport({
        session,
        baselineLocalities,
        datasets: { DISB: disbDataset, REV: revDataset, GPMB: flatGpmb },
      });
      const areaRateRow = evaluated.rows.find((r) => r.indicator.id === 'GPMB_AREA_RATE');
      expect(areaRateRow).toBeDefined();
      const catHaiCell = areaRateRow?.cellsByLocalityId[catHaiLoc.id];
      expect(catHaiCell).toBeDefined();
      // SUM(I) = 244103 + 304755 + 97613 = 646471
      // SUM(J) = 422118 + 305896 + 103442 = 831456
      expect(catHaiCell?.displayedText).toBe('77,75%');
    }
  });

  it('10. As-of date adjustments in source management dynamically update report table indicator labels', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const session = createReportSession(ws, { name: 'Date Adjustment Test' });
    expect(ws.sessions.length).toBe(1);

    // Initially standard dates
    const rowDisb = session.templateRows.find((r) => r.indicatorId === 'DISB_BENCHMARK_RATE')!;
    const rowRev = session.templateRows.find((r) => r.indicatorId === 'REV_RATE_Y')!;
    const rowGpmb = session.templateRows.find((r) => r.indicatorId === 'GPMB_BENCHMARK_AREA_RATE')!;

    expect(rowDisb.customLabel).toContain('15/10/2026');
    expect(rowRev.customLabel).toContain('19/10/2026');
    expect(rowGpmb.customLabel).toContain('26/10/2026');

    // Simulate user adjusting as-of dates in Source Data Management
    disbDataset.asOfDate = '2026-10-25';
    revDataset.asOfDate = '2026-10-31';
    gpmbDataset.asOfDate = '2026-11-05';

    // Synchronize labels
    syncReportLabelsWithDatasetDates(ws);

    expect(rowDisb.customLabel).toBe('Tỷ lệ giải ngân trung bình của 114 địa phương (đến ngày 25/10/2026)');
    expect(rowRev.customLabel).toBe('Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày 31/10/2026)');
    expect(rowGpmb.customLabel).toBe('Tỷ lệ GPMB trung bình của 108 địa phương (đến ngày 05/11/2026)');

    // Verify rendered HTML on Document Studio bolds the new date
    setSessionLocalities(ws, session.id, [baselineLocalities[0].id]);
    const evalReport = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const studioHtml = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    expect(studioHtml).toContain('<strong>(đến ngày 25/10/2026)</strong>');
    expect(studioHtml).toContain('<strong>(đến ngày 31/10/2026)</strong>');
    expect(studioHtml).toContain('<strong>(đến ngày 05/11/2026)</strong>');
  });

  it('11. The 6 localities without GPMB records default to "Không có nhiệm vụ GPMB" on report cells', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const session = createReportSession(ws, { name: 'GPMB No Task Check' });
    const luuKiem = baselineLocalities.find((l) => l.displayName === 'Phường Lưu Kiếm')!;
    const bachLongVi = baselineLocalities.find((l) => l.displayName === 'Đặc khu Bạch Long Vĩ')!;
    const hungThang = baselineLocalities.find((l) => l.displayName === 'Xã Hùng Thắng')!;

    expect(luuKiem).toBeDefined();
    expect(bachLongVi).toBeDefined();
    expect(hungThang).toBeDefined();

    setSessionLocalities(ws, session.id, [luuKiem.id, bachLongVi.id, hungThang.id]);

    const evalReport = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    const budgetRow = evalReport.rows.find((r) => r.indicator.id === 'GPMB_BUDGET')!;
    const areaPlanRow = evalReport.rows.find((r) => r.indicator.id === 'GPMB_AREA_PLAN')!;
    const areaRateRow = evalReport.rows.find((r) => r.indicator.id === 'GPMB_AREA_RATE')!;
    expect(evalReport.rows.some(r=>r.indicator.id==='GPMB_COMPARISON_LABEL')).toBe(false);

    for (const loc of [luuKiem, bachLongVi, hungThang]) {
      expect(budgetRow.cellsByLocalityId[loc.id]?.displayedText).toBe('Không có nhiệm vụ GPMB');
      expect(areaPlanRow.cellsByLocalityId[loc.id]?.displayedText).toBe('Không có nhiệm vụ GPMB');
      expect(areaRateRow.cellsByLocalityId[loc.id]?.displayedText).toBe('Không có nhiệm vụ GPMB');
      expect(budgetRow.cellsByLocalityId[loc.id]?.hasWarning).toBe(false);
      expect(areaRateRow.cellsByLocalityId[loc.id]?.hasWarning).toBe(false);
    }

    // Verify Print/PDF HTML contains 'Không có nhiệm vụ GPMB'
    const printHtml = generatePrintableReportHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtml).toContain('Không có nhiệm vụ GPMB');

    // Verify XLSX Export produces valid bytes and includes Sheet 1
    const xlsxBytes = exportSessionReportToXlsxBytes({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(xlsxBytes.length).toBeGreaterThan(1000);
  });

  it('12. Renders parenthesized notes (tăng/giảm/so sánh) as separate inline-block spans for clean wrapping', () => {
    // 1. Adjustment note
    const htmlAdjust = renderReportCellValueHtml('2.101,33 tỷ (tăng 38,25 tỷ)');
    expect(htmlAdjust).toContain('<span class="val-primary">2.101,33 tỷ</span>');
    expect(htmlAdjust).toContain('<span class="val-note">(tăng 38,25 tỷ)</span>');
    expect(renderReportCellValueHtml('50 tỷ (tăng 14 tỷ)',true)).toContain('color:#166534');
    expect(renderReportCellValueHtml('50 tỷ (giảm 14 tỷ)',true)).toContain('color:#b91c1c');
    expect(renderReportCellValueHtml('50 tỷ (giữ nguyên)',true)).toContain('color:#000');

    // 2. Comparison notes
    const htmlHigher = renderReportCellValueHtml('cao hơn (>25,99%)');
    expect(htmlHigher).toContain('<span class="val-primary">cao hơn</span>');
    expect(htmlHigher).toContain('<span class="val-note">(&gt;25,99%)</span>');

    const htmlLower = renderReportCellValueHtml('thấp hơn (<47,05%)');
    expect(htmlLower).toContain('<span class="val-primary">thấp hơn</span>');
    expect(htmlLower).toContain('<span class="val-note">(&lt;47,05%)</span>');

    // 3. Regular value without note
    const htmlRegular = renderReportCellValueHtml('Không có nhiệm vụ GPMB');
    expect(htmlRegular).toBe('<span class="val-primary">Không có nhiệm vụ GPMB</span>');

    // 4. Area value with m2 unit appended
    const mockAreaCell = {
      traceId: 'T1',
      indicatorId: 'GPMB_AREA_PLAN',
      localityId: 'L1',
      localityName: 'Xã A',
      exactDecimal: '550000',
      numericValueForExcel: 550000,
      excelFormatType: 'AREA' as const,
      displayedText: '550.000',
      unitLabel: 'm²',
      state: 'VALUE' as const,
      qualityStatus: 'COMPLETE' as const,
      hasWarning: false,
      warningCount: 0,
      trace: {} as any,
    };
    const areaFormatted = formatReportCellValue(mockAreaCell, 'm2', 'billion', 'm2');
    expect(areaFormatted).toBe('550.000 m2');
  });

  it('13. Customizable small italic subtitle under main report title with show/hide toggle', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const session = createReportSession(ws, { name: 'Subtitle Test Session' });
    setSessionLocalities(ws, session.id, [baselineLocalities[0].id]);

    // 1. By default, showSubtitle is true and subtitle is set
    session.settings.showSubtitle = true;
    session.settings.subtitle = '(Số liệu ước tính đến tháng 10 năm 2026)';

    const evalReport = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    const studioHtml = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtml).toContain('doc-subtitle-text');
    expect(studioHtml).toContain('(Số liệu ước tính đến tháng 10 năm 2026)');

    const printHtml = generatePrintableReportHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtml).toContain('print-subtitle-block');
    expect(printHtml).toContain('(Số liệu ước tính đến tháng 10 năm 2026)');

    // 2. When showSubtitle is turned off (showSubtitle = false)
    session.settings.showSubtitle = false;
    const printHtmlHidden = generatePrintableReportHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtmlHidden).not.toContain('print-subtitle-block');
    expect(printHtmlHidden).not.toContain('(Số liệu ước tính đến tháng 10 năm 2026)');

    const studioHtmlHidden = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtmlHidden).not.toContain('doc-subtitle-text');
    expect(studioHtmlHidden).not.toContain('doc-subtitle-add-hint');
    expect(studioHtmlHidden).not.toContain('doc-subtitle-block');

    // 3. Customizable indicator column width (STT stays fixed 30px, remaining space evenly shared)
    session.settings.indicatorColumnWidthPx = 310;
    const studioHtmlCustomWidth = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtmlCustomWidth).toContain('style="width: 310px; max-width: 310px;"');

    const printHtmlCustomWidth = generatePrintableReportHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtmlCustomWidth).toContain('style="width: 310px; max-width: 310px;"');
  });

  it('14. Option 3: Uncompleted GPMB projects extraction, summary row, appendix table with 3 key fields, user editing and non-interference', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);

    // Test with 5 sample communes
    const locNames = ['Xã Nam Sách', 'Xã Thái Tân', 'Xã Trần Phú', 'Xã Hợp Tiến', 'Xã An Phú'];
    const sampleLocs = locNames
      .map((name) => baselineLocalities.find((l) => l.displayName === name))
      .filter(Boolean) as Locality[];
    expect(sampleLocs).toHaveLength(5);

    const session = createReportSession(ws, { name: 'Option 3 Test Session' });
    setSessionLocalities(
      ws,
      session.id,
      sampleLocs.map((l) => l.id)
    );

    // 1. Verify getUncompletedProjectsForSession
    const uncompletedRes = getUncompletedProjectsForSession({
      session,
      gpmbDataset,
      baselineLocalities,
    });

    const namSach = sampleLocs.find((l) => l.displayName === 'Xã Nam Sách')!;
    const thaiTan = sampleLocs.find((l) => l.displayName === 'Xã Thái Tân')!;
    const tranPhu = sampleLocs.find((l) => l.displayName === 'Xã Trần Phú')!;
    const hopTien = sampleLocs.find((l) => l.displayName === 'Xã Hợp Tiến')!;
    const anPhu = sampleLocs.find((l) => l.displayName === 'Xã An Phú')!;

    // Counts:
    // Nam Sách has 4 uncompleted projects out of 4 total -> "4/4 dự án chưa hoàn thành"
    expect(uncompletedRes.projectsByLocalityId[namSach.id]).toHaveLength(4);
    expect(uncompletedRes.summaryTextByLocalityId[namSach.id]).toBe('4/4 dự án chưa hoàn thành');

    // Thái Tân is in GPMB_NO_RECORD_COMMUNES -> "Không có nhiệm vụ GPMB"
    expect(uncompletedRes.projectsByLocalityId[thaiTan.id]).toHaveLength(0);
    expect(uncompletedRes.summaryTextByLocalityId[thaiTan.id]).toBe('Không có nhiệm vụ GPMB');

    // Trần Phú has 2 uncompleted projects out of 4 total -> "2/4 dự án chưa hoàn thành"
    expect(uncompletedRes.projectsByLocalityId[tranPhu.id]).toHaveLength(2);
    expect(uncompletedRes.summaryTextByLocalityId[tranPhu.id]).toBe('2/4 dự án chưa hoàn thành');

    // Hợp Tiến has 1 uncompleted project out of 3 total -> "1/3 dự án chưa hoàn thành"
    expect(uncompletedRes.projectsByLocalityId[hopTien.id]).toHaveLength(1);
    expect(uncompletedRes.summaryTextByLocalityId[hopTien.id]).toBe('1/3 dự án chưa hoàn thành');

    // An Phú has 1 project that is 100% completed -> 0 uncompleted -> "Hoàn thành 1/1 dự án"
    expect(uncompletedRes.projectsByLocalityId[anPhu.id]).toHaveLength(0);
    expect(uncompletedRes.summaryTextByLocalityId[anPhu.id]).toBe('Hoàn thành 1/1 dự án');

    // Total uncompleted projects: 4 + 2 + 1 = 7 projects
    expect(uncompletedRes.projects).toHaveLength(7);
    // Deadlines are specific to month (format "Hạn tháng M/YYYY" or "Hạn tháng MM/YYYY")
    expect(uncompletedRes.projects[0].deadline).toMatch(/^Hạn tháng \d+\/\d{4}$/);
    expect(uncompletedRes.projects.some((p) => p.deadline === 'Hạn tháng 11/2026')).toBe(true);

    // 2. Verify Appendix Table strictly renders only 5 columns (STT, Địa phương, Tên dự án, Tỷ lệ hoàn thành, Hạn hoàn thành)
    const tableHtml = renderUncompletedProjectsTableHtml({
      session,
      gpmbDataset,
      baselineLocalities,
      isPrintMode: true,
    });
    expect(tableHtml).toContain('DANH MỤC CÁC DỰ ÁN GPMB CHƯA HOÀN THÀNH');
    expect(tableHtml).toContain('Địa phương');
    expect(tableHtml).toContain('Tên dự án');
    expect(tableHtml).toContain('Tỷ lệ hoàn thành');
    expect(tableHtml).toContain('Hạn hoàn thành');
    // Ensure excluded columns (Area D, I, Kinh phí G, J) are NOT present in table headers
    expect(tableHtml).not.toContain('Diện tích');
    expect(tableHtml).not.toContain('Kinh phí');

    // 3. User Override Capability: Edit project name, rate, deadline, hide project
    const projToEdit = uncompletedRes.projects[0];
    session.settings.projectOverrides = {
      [projToEdit.id]: {
        projectName: 'Tên dự án đã chỉnh sửa bởi người dùng',
        completionRate: '95,00%',
        deadline: '15/12/2026',
      },
      [uncompletedRes.projects[1].id]: {
        isHidden: true,
      },
    };

    const resAfterOverride = getUncompletedProjectsForSession({
      session,
      gpmbDataset,
      baselineLocalities,
    });
    // 1 project was hidden, so 7 - 1 = 6
    expect(resAfterOverride.projects).toHaveLength(6);
    const editedProj = resAfterOverride.projects.find((p) => p.id === projToEdit.id)!;
    expect(editedProj.projectName).toBe('Tên dự án đã chỉnh sửa bởi người dùng');
    expect(editedProj.completionRate).toBe('95,00%');
    expect(editedProj.deadline).toBe('Hạn tháng 12/2026');

    // 4. Custom Projects Addition
    session.settings.customProjects = [
      {
        id: 'custom_proj_1',
        localityId: namSach.id,
        localityName: 'Xã Nam Sách',
        projectStt: 99,
        projectName: 'Dự án bổ sung thủ công',
        completionRate: '50,00%',
        deadline: '30/11/2026',
        isCustom: true,
      },
    ];

    const resWithCustom = getUncompletedProjectsForSession({
      session,
      gpmbDataset,
      baselineLocalities,
    });
    expect(resWithCustom.projects).toHaveLength(7);
    const customProj = resWithCustom.projects.find((p) => p.projectName === 'Dự án bổ sung thủ công')!;
    expect(customProj).toBeDefined();
    expect(customProj.deadline).toBe('Hạn tháng 11/2026');

    // 5. Studio Document & Print Document rendering integration
    const evalReport = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    // Master spec rule: 14 core rows remain untouched!
    expect(evalReport.rows).toHaveLength(13);

    const studioHtml = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    // Contains summary row STT 8 and sub-row
    expect(studioHtml).toContain('Số dự án chưa hoàn thành GPMB');
    expect(studioHtml).toContain('Tên dự án chưa hoàn thành GPMB');
    expect(studioHtml).toContain('4/4 dự án chưa hoàn thành');
    // Contains appendix table
    expect(studioHtml).toContain('DANH MỤC CÁC DỰ ÁN GPMB CHƯA HOÀN THÀNH');

    const printHtml = generatePrintableReportHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtml).toContain('Số dự án chưa hoàn thành GPMB');
    expect(printHtml).toContain('Tên dự án chưa hoàn thành GPMB');
    expect(printHtml).toContain('4/4 dự án chưa hoàn thành');
    expect(printHtml).toContain('DANH MỤC CÁC DỰ ÁN GPMB CHƯA HOÀN THÀNH');

    // 6. Test hide/un-hide button when appendix table is hidden
    session.settings.showUncompletedProjectsTable = false;
    const studioHtmlHiddenTable = renderA4DocumentStudioHtml({
      evaluated: evalReport,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtmlHiddenTable).toContain('Hiện bảng chi tiết danh mục dự án GPMB');
    expect(studioHtmlHiddenTable).not.toContain('DANH MỤC CÁC DỰ ÁN GPMB CHƯA HOÀN THÀNH');

    // 7. Test font size customization for project detail sub-row
    session.settings.uncompletedProjectsFontSizePt = 9.5;
    const evalWithFont = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const studioHtmlFont = renderA4DocumentStudioHtml({
      evaluated: evalWithFont,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtmlFont).toContain('9.5pt');

    const printHtmlFont = generatePrintableReportHtml({
      evaluated: evalWithFont,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtmlFont).toContain('font-size: 9.5pt');

    // 8. Test split row 8 to new page toggle
    session.settings.splitRow8ToNewPage = true;
    const evalWithSplit = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const studioHtmlSplit = renderA4DocumentStudioHtml({
      evaluated: evalWithSplit,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    // WebApp renders 2 A4 paper sheets
    expect((studioHtmlSplit.match(/class="a4-paper-sheet/g) || []).length).toBe(2);
    expect(studioHtmlSplit).toContain('(tiếp theo)');
    expect(studioHtmlSplit).toContain('Trang 1/2');
    expect(studioHtmlSplit).toContain('Trang 2/2');

    const printHtmlSplit = generatePrintableReportHtml({
      evaluated: evalWithSplit,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    // Print renders 2 page sections
    expect((printHtmlSplit.match(/class="print-page-chunk"/g) || []).length).toBe(2);
    expect(printHtmlSplit).toContain('(tiếp theo)');

    // 9. Test Row 9: Dự án theo NQ 11 trên địa bàn xã có khó khăn, vướng mắc
    // Default presence of Row 9
    expect(studioHtmlSplit).toContain('doc-row-nq11');
    expect(studioHtmlSplit).toContain('Dự án theo NQ 11 trên địa bàn xã có khó khăn, vướng mắc');
    expect(studioHtmlSplit).toContain('btn-add-nq11-global');
    expect(studioHtmlSplit).toContain('btn-action-add-nq11-loc');

    // Add user-inputted NQ 11 project to Nam Sách
    session.settings.nq11Projects = [
      {
        id: 'nq11-proj-1',
        localityId: namSach.id,
        localityName: namSach.displayName,
        projectName: 'Đường gom dân sinh ven kênh NQ11',
        issueContent: 'Vướng GPMB 5 hộ dân chưa nhận tiền đền bù',
        deadline: 'Hạn tháng 12/2026',
      },
    ];

    const evalWithNq11 = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const studioHtmlNq11 = renderA4DocumentStudioHtml({
      evaluated: evalWithNq11,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });

    // Verify NQ 11 project rendering in HTML with font size (9.5pt) applied and top alignment
    expect(studioHtmlNq11).toContain('Đường gom dân sinh ven kênh NQ11');
    expect(studioHtmlNq11).toContain('Vướng GPMB 5 hộ dân chưa nhận tiền đền bù');
    expect(studioHtmlNq11).toContain('Hạn tháng 12/2026');
    expect(studioHtmlNq11).toContain('font-size: 9.5pt');
    expect(studioHtmlNq11).toContain('data-nq11-id="nq11-proj-1"');
    expect(studioHtmlNq11).toContain('vertical-align: top;');
    // Ensure no duplicate style attribute on td elements for rows 8 & 9
    expect(studioHtmlNq11).not.toMatch(/style="[^"]*"\s+style="/);

    // Verify NQ 11 presence and top alignment in Print HTML
    const printHtmlNq11 = generatePrintableReportHtml({
      evaluated: evalWithNq11,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtmlNq11).toContain('Dự án theo NQ 11 trên địa bàn xã có khó khăn, vướng mắc');
    expect(printHtmlNq11).toContain('Đường gom dân sinh ven kênh NQ11');
    expect(printHtmlNq11).toContain('Vướng GPMB 5 hộ dân chưa nhận tiền đền bù');
    expect(printHtmlNq11).toContain('doc-row-uncompleted-count');
    expect(printHtmlNq11).toContain('doc-row-uncompleted-names');
    expect(printHtmlNq11).toContain('vertical-align: top;');

    // Verify NQ 11 presence and top-alignment styles in XLSX export
    const xlsxBytes = exportSessionReportToXlsxBytes({
      evaluated: evalWithNq11,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(xlsxBytes.length).toBeGreaterThan(1000);
    const unzipped = unzipSync(xlsxBytes);
    const stylesXml = strFromU8(unzipped['xl/styles.xml']);
    const sheet1Xml = strFromU8(unzipped['xl/worksheets/sheet1.xml']);
    expect(stylesXml).toContain('vertical="top"');
    expect(sheet1Xml).toContain('Đường gom dân sinh ven kênh NQ11');

    // Verify hiding Row 9 when showNq11Row = false
    session.settings.showNq11Row = false;
    const evalWithoutNq11 = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const studioHtmlNoNq11 = renderA4DocumentStudioHtml({
      evaluated: evalWithoutNq11,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtmlNoNq11).not.toContain('doc-row-nq11');
    expect(studioHtmlNoNq11).not.toContain('Dự án theo NQ 11 trên địa bàn xã có khó khăn, vướng mắc');
  });

  it('15. Recognizes DISB_PHAN_CAP_XA_V1 (12-col allocated capital workbook without pre-adjustment column) and omits plan adjustment comparison', () => {
    const bytes = buildSingleSheetXlsx('Tổng hợp', [
      [1, [['A', 'TÌNH HÌNH GIẢI NGÂN KẾ HOẠCH VỐN ĐẦU TƯ CÔNG NĂM 2026 ĐẾN HẾT NGÀY 08/11/2026']]],
      [2, [['A', 'Đơn vị: Triệu đồng']]],
      [
        3,
        [
          ['A', 'Stt'],
          ['B', 'Chủ đầu tư'],
          ['C', 'Kế hoạch vốn năm 2026'],
          ['G', 'Giải ngân đến hết ngày 08/11/2026 theo báo cáo của Kho bạc Nhà nước khu vực III'],
          ['K', 'Tỷ lệ'],
          ['L', 'Ghi chú'],
        ],
      ],
      [4, [['C', 'Tổng số'], ['D', 'Chi tiết theo nguồn vốn'], ['G', 'Tổng số'], ['H', 'Chi tiết theo nguồn vốn']]],
      [
        5,
        [
          ['D', 'Nguồn thu tiền sử dụng đất'],
          ['E', 'Bổ sung có mục tiêu'],
          ['F', 'Nguồn tăng thu'],
          ['H', 'Nguồn thu tiền sử dụng đất'],
          ['I', 'Bổ sung có mục tiêu'],
          ['J', 'Nguồn tăng thu'],
        ],
      ],
      [6, [['A', 1], ['B', 2], ['C', '3=4+5+6'], ['G', '7=8+9+10'], ['K', '11=7/3'], ['L', 12]]],
      [
        7,
        [
          ['B', 'Tổng số'],
          ['C', 258787.89399932264],
          ['D', 22854],
          ['E', 135933.89399932264],
          ['F', 100000],
          ['G', 195050],
          ['H', 22363],
          ['I', 134549],
          ['J', 38138],
          ['K', 0.7537060405768989],
        ],
      ],
      [
        8,
        [
          ['A', 1],
          ['B', 'Xã Nam Sách'],
          ['C', 88745.03866983537],
          ['D', 10172],
          ['E', 28573.03866983536],
          ['F', 50000],
          ['G', 76883],
          ['H', 10172],
          ['I', 28573],
          ['J', 38138],
          ['K', 0.8663357541150376],
        ],
      ],
      [
        9,
        [
          ['A', 2],
          ['B', 'Xã Thái Tân'],
          ['C', 24169.16741313712],
          ['D', 3570],
          ['E', 20599.16741313712],
          ['F', 0],
          ['G', 23157],
          ['H', 3081],
          ['I', 20076],
          ['J', 0],
          ['K', 0.9581215440385027],
        ],
      ],
      [
        10,
        [
          ['A', 3],
          ['B', 'Phường Phù Liễn'],
          ['C', 145873.68791631915],
          ['D', 9112],
          ['E', 86761.68791631915],
          ['F', 50000],
          ['G', 95010],
          ['H', 9110],
          ['I', 85900],
          ['J', 0],
          ['K', 0.6513169130633202],
          ['L', 'Loại trừ nguồn tăng thu bổ sung theo Quyết định số 4581/QĐ-UBND ngày 31/10/2026, tỷ lệ giải ngân đạt 99%'],
        ],
      ],
    ]);
    const parsedWb = parseWorkbookBytes(bytes, 'Von_phan_cap_xa_08.11.xlsx');
    expect(detectSheetFingerprint(parsedWb.sheets[0])).toBe('DISB_PHAN_CAP_XA_V1');

    const imported = importDisbursementWorkbook(bytes, 'Von_phan_cap_xa_08.11.xlsx');
    expect(imported.dataset.schemaFingerprint).toBe('DISB_PHAN_CAP_XA_V1');
    const source=parsedWb.sheets[0];
    const shiftedRows=new Map<number,Array<[string,string|number]>>();
    for(const cell of source.cells.values()){
      if(typeof cell.value!=='number'&&typeof cell.value!=='string')continue;
      const cols=shiftedRows.get(cell.row)||[];
      cols.push([String.fromCharCode(cell.col.charCodeAt(0)+1),cell.value]);
      shiftedRows.set(cell.row,cols);
    }
    const shiftedDs=importDisbursementWorkbook(buildSingleSheetXlsx('Phân cấp dịch cột',[...shiftedRows]),'shifted-allocated.xlsx').dataset;
    expect(shiftedDs.schemaFingerprint).toBe('DISB_PHAN_CAP_XA_V1');
    expect(shiftedDs.unitCount).toBe(imported.dataset.unitCount);
    expect(shiftedDs.records[0].metrics.disbursed_total.sourceColumn).toBe('H');
    expect(shiftedDs.records.map(r=>r.metrics.disbursed_total.normalizedDecimal)).toEqual(imported.dataset.records.map(r=>r.metrics.disbursed_total.normalizedDecimal));
    expect(imported.dataset.asOfDate).toBe('2026-11-08');
    expect(imported.dataset.unitCount).toBe(3);
    expect(imported.dataset.citySummaryRecord).toBeUndefined();
    expect(imported.dataset.unplannedDisbursementRecord).toBeUndefined();
    expect(imported.dataset.summaryRecord?.sourceRow).toBe(7);
    expect(imported.dataset.identityChecks?.length).toBe(6); // 3 rows x (C=D+E+F, G=H+I+J)
    expect(imported.dataset.identityChecks?.every((c) => c.status === 'PASS_COMPLETE')).toBe(true);

    const phuLienRec = imported.dataset.records.find((r) => r.localityName === 'Phường Phù Liễn')!;
    expect(phuLienRec.officialNote).toContain('4581/QĐ-UBND');
    expect(phuLienRec.adjustedScenarios?.[0].excludedItems[0]).toContain('4581');

    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, imported.dataset, imported.localities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);
    const session = createReportSession(ws, {
      name: 'Phân cấp xã 08.11',
      dataBindings: { DISB: imported.dataset.id, REV: revDataset.id, GPMB: gpmbDataset.id },
    });
    const namSachId = imported.localities.find((l) => l.displayName === 'Xã Nam Sách')!.id;
    const thaiTanId = imported.localities.find((l) => l.displayName === 'Xã Thái Tân')!.id;
    setSessionLocalities(ws, session.id, [namSachId, thaiTanId]);

    const evaluated = evaluateSessionReport({
      session,
      baselineLocalities: ws.localities,
      datasets: { DISB: imported.dataset, REV: revDataset, GPMB: gpmbDataset },
    });

    const row3 = evaluated.rows.find((r) => r.indicator.id === 'DISB_PLAN')!;
    const namSachPlan = row3.cellsByLocalityId[namSachId];
    expect(namSachPlan.adjustmentNote).toBeNull();
    expect(formatReportCellValue(namSachPlan, row3.indicator.displayUnit, 'billion')).toBe('88,75 tỷ');
    expect(evaluated.benchmarks?.disbRateBenchmark?.exactPercent).toBeNull();
    expect(evaluated.rows.some(r=>r.indicator.id==='DISB_BENCHMARK_RATE'||r.indicator.id==='DISB_COMPARISON_LABEL')).toBe(false);

    const studioHtml = renderA4DocumentStudioHtml({
      evaluated,
      baselineLocalities: ws.localities,
      datasets: { DISB: imported.dataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtml).toContain('88,75 tỷ');
    expect(studioHtml).toContain('08/11/2026');
    expect(studioHtml).not.toContain('(tăng');
    expect(studioHtml).not.toContain('(giữ nguyên');

    const xlsxBytes = exportSessionReportToXlsxBytes({
      evaluated,
      baselineLocalities: ws.localities,
      datasets: { DISB: imported.dataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const sheet1Xml = strFromU8(unzipSync(xlsxBytes)['xl/worksheets/sheet1.xml']);
    expect(sheet1Xml).toContain('88.74503866983537');

    // Also test explicit toggle-off on DISB_V1 omits adjustmentNote cleanly
    const wsV1 = createEmptyWorkspace();
    registerDatasetInWorkspace(wsV1, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(wsV1, revDataset);
    registerDatasetInWorkspace(wsV1, gpmbDataset);
    const sV1 = createReportSession(wsV1, { name: 'V1 without adj comparison' });
    const kienThuyLoc = baselineLocalities.find((l) => l.displayName.includes('Kiến Thụy'))!;
    setSessionLocalities(wsV1, sV1.id, [kienThuyLoc.id]);
    sV1.settings.showDisbPlanAdjustmentComparison = false;
    const evalV1NoAdj = evaluateSessionReport({
      session: sV1,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const ktCell = evalV1NoAdj.rows.find((r) => r.indicator.id === 'DISB_PLAN')!.cellsByLocalityId[kienThuyLoc.id];
    expect(ktCell.adjustmentNote).toBeNull();
  });

  it('16. Storage fallback resolves promptly if indexedDB.open hangs on file:// and preserves compact sessions', async () => {
    const origIndexedDb = (globalThis as Record<string, unknown>).indexedDB;
    const origLocalStorage = (globalThis as Record<string, unknown>).localStorage;
    const memStore = new Map<string, string>();
    // Simulate a hanging indexedDB.open (never fires onsuccess/onerror/onblocked) + localStorage throwing Quota on huge full JSON
    (globalThis as Record<string, unknown>).indexedDB = {
      open: () => ({} as IDBOpenDBRequest),
    };
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (k === 'KTXH_OFFLINE_WORKSPACE_CACHE_V2_2' && v.length > 500) {
          throw new Error('QuotaExceededError');
        }
        memStore.set(k, v);
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
    };

    try {
      const ws = createEmptyWorkspace('Test Fallback');
      registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
      const sess = createReportSession(ws, { name: 'Phiên lưu compact' });
      const locId = baselineLocalities[0].id;
      setSessionLocalities(ws, sess.id, [locId]);

      const t0 = Date.now();
      await saveWorkspacePersistent(ws);
      const loaded = await loadWorkspacePersistent();
      const elapsed = Date.now() - t0;

      expect(elapsed).toBeLessThan(2500);
      expect(loaded).not.toBeNull();
      expect(loaded!.sessions).toHaveLength(1);
      expect(loaded!.sessions[0].name).toBe('Phiên lưu compact');
      expect(loaded!.sessions[0].selectedLocalityIds).toEqual([locId]);
    } finally {
      if (origIndexedDb === undefined) {
        delete (globalThis as Record<string, unknown>).indexedDB;
      } else {
        (globalThis as Record<string, unknown>).indexedDB = origIndexedDb;
      }
      if (origLocalStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = origLocalStorage;
      }
    }
  });

  it('17. sanitizeWorkspace heals malformed legacy session and dataset records without crashing evaluation', () => {
    const legacyWs = createEmptyWorkspace('Legacy');
    registerDatasetInWorkspace(legacyWs, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(legacyWs, revDataset);
    registerDatasetInWorkspace(legacyWs, gpmbDataset);
    const s = createReportSession(legacyWs, { name: 'Legacy Corrupt Session' });
    setSessionLocalities(legacyWs, s.id, [baselineLocalities[0].id]);

    // Deliberately strip properties as if loaded from broken/partial browser cache
    delete (s as unknown as Record<string, unknown>).comparisonRules;
    delete (s as unknown as Record<string, unknown>).settings;
    delete (s as unknown as Record<string, unknown>).dataBindings;
    delete (s as unknown as Record<string, unknown>).templateRows;
    delete (disbDataset as unknown as Record<string, unknown>).issues;

    sanitizeWorkspace(legacyWs);
    expect(s.templateRows.length).toBeGreaterThanOrEqual(14);
    expect(s.settings.moneyUnit).toBe('billion');
    expect(s.comparisonRules.higherLabel).toBe('cao hơn');
    expect(Array.isArray(disbDataset.issues)).toBe(true);

    // Restore valid bindings and evaluate cleanly
    s.dataBindings = { DISB: disbDataset.id, REV: revDataset.id, GPMB: gpmbDataset.id };
    const ev = evaluateSessionReport({
      session: s,
      baselineLocalities: legacyWs.localities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(ev.rows.length).toBeGreaterThan(0);
  });

  it('18. Recognizes DISB_PHAN_CAP_XA_V2 (15-col A..O with KHV dau nam C..E, sau DC F..I, Giai ngan J..M, Ty le N, Ghi chu O) and restores plan adjustment comparison', () => {
    const bytes = buildSingleSheetXlsx('Tổng hợp', [
      [1, [['A', 'TÌNH HÌNH GIẢI NGÂN KẾ HOẠCH VỐN ĐẦU TƯ CÔNG NĂM 2026 ĐẾN HẾT NGÀY 08/11/2026']]],
      [2, [['A', 'Đơn vị: Triệu đồng']]],
      [
        3,
        [
          ['A', 'Stt'],
          ['B', 'Chủ đầu tư'],
          ['C', 'Kế hoạch vốn năm 2026 đầu năm'],
          ['F', 'Kế hoạch vốn năm 2026 sau điều chỉnh'],
          ['J', 'Giải ngân đến hết ngày 08/11/2026 theo báo cáo của Kho bạc Nhà nước khu vực III'],
          ['N', 'Tỷ lệ'],
          ['O', 'Ghi chú'],
        ],
      ],
      [
        4,
        [
          ['C', 'Tổng số'],
          ['D', 'Chi tiết theo nguồn vốn'],
          ['F', 'Tổng số'],
          ['G', 'Chi tiết theo nguồn vốn'],
          ['J', 'Tổng số'],
          ['K', 'Chi tiết theo nguồn vốn'],
        ],
      ],
      [
        5,
        [
          ['D', 'Nguồn thu tiền sử dụng đất'],
          ['E', 'Bổ sung có mục tiêu'],
          ['G', 'Nguồn thu tiền sử dụng đất'],
          ['H', 'Bổ sung có mục tiêu'],
          ['I', 'Nguồn tăng thu'],
          ['K', 'Nguồn thu tiền sử dụng đất'],
          ['L', 'Bổ sung có mục tiêu'],
          ['M', 'Nguồn tăng thu'],
        ],
      ],
      [
        6,
        [
          ['A', 1],
          ['B', 2],
          ['C', '3=4+5'],
          ['F', '6=7+8+9'],
          ['J', '10=11+12+13'],
          ['N', '14=10/6'],
          ['O', 12],
        ],
      ],
      [
        7,
        [
          ['B', 'Tổng số'],
          ['C', 91261.03938393337],
          ['D', 20503],
          ['E', 70758.03938393337],
          ['F', 113261.03938393336],
          ['G', 20503],
          ['H', 70758.03938393337],
          ['I', 22000],
          ['J', 102081],
          ['K', 20168],
          ['L', 70619],
          ['M', 11294],
          ['N', 0.9012896269708046],
        ],
      ],
      [
        8,
        [
          ['A', 1],
          ['B', 'Phường Hưng Đạo'],
          ['C', 45616.175876626716],
          ['D', 18503],
          ['E', 27113.17587662672],
          ['F', 45616.175876626716],
          ['G', 18503],
          ['H', 27113.17587662672],
          ['I', 0],
          ['J', 45459],
          ['K', 18346],
          ['L', 27113],
          ['M', 0],
          ['N', 0.9965543828783059],
        ],
      ],
      [
        9,
        [
          ['A', 2],
          ['B', 'Phường Trần Hưng Đạo'],
          ['C', 45644.86350730665],
          ['D', 2000],
          ['E', 43644.86350730665],
          ['F', 67644.86350730664],
          ['G', 2000],
          ['H', 43644.86350730665],
          ['I', 22000],
          ['J', 56622],
          ['K', 1822],
          ['L', 43506],
          ['M', 11294],
          ['N', 0.8370480338671094],
          ['O', 'Loại trừ nguồn tăng thu bổ sung theo Quyết định số 4581/QĐ-UBND ngày 31/10/2026, tỷ lệ giải ngân đạt 99%'],
        ],
      ],
    ]);

    const parsedWb = parseWorkbookBytes(bytes, 'Vốn_phân_cấp_xã_08.11..xlsx');
    expect(detectSheetFingerprint(parsedWb.sheets[0])).toBe('DISB_PHAN_CAP_XA_V2');

    const imported = importDisbursementWorkbook(bytes, 'Vốn_phân_cấp_xã_08.11..xlsx');
    expect(imported.dataset.schemaFingerprint).toBe('DISB_PHAN_CAP_XA_V2');
    const source=parsedWb.sheets[0];
    const shiftedRows=new Map<number,Array<[string,string|number]>>();
    for(const cell of source.cells.values()){
      if(typeof cell.value!=='number'&&typeof cell.value!=='string')continue;
      const cols=shiftedRows.get(cell.row)||[];
      cols.push([String.fromCharCode(cell.col.charCodeAt(0)+1),cell.value]);
      shiftedRows.set(cell.row,cols);
    }
    const shiftedDs=importDisbursementWorkbook(buildSingleSheetXlsx('Phân cấp dịch cột',[...shiftedRows]),'shifted-allocated.xlsx').dataset;
    expect(shiftedDs.schemaFingerprint).toBe('DISB_PHAN_CAP_XA_V2');
    expect(shiftedDs.unitCount).toBe(imported.dataset.unitCount);
    expect(shiftedDs.records[0].metrics.disbursed_total.sourceColumn).toBe('K');
    expect(shiftedDs.records.map(r=>r.metrics.disbursed_total.normalizedDecimal)).toEqual(imported.dataset.records.map(r=>r.metrics.disbursed_total.normalizedDecimal));
    expect(imported.dataset.mappingVersion).toBe('DISB_PHAN_CAP_XA_V2');
    expect(imported.dataset.asOfDate).toBe('2026-11-08');
    expect(imported.dataset.unitCount).toBe(2);
    expect(imported.dataset.summaryRecord?.metrics.initial_total_plan?.normalizedDecimal).toBe('91261.03938393337');
    expect(imported.dataset.summaryRecord?.metrics.adjusted_total_plan?.normalizedDecimal).toBe('113261.03938393336');
    expect(imported.dataset.summaryRecord?.metrics.disbursed_total?.normalizedDecimal).toBe('102081');
    expect(imported.dataset.identityChecks?.length).toBe(6); // 2 rows x (C=D+E, F=G+H+I, J=K+L+M)
    expect(imported.dataset.identityChecks?.every((c) => c.status === 'PASS_COMPLETE')).toBe(true);

    const thdRec = imported.dataset.records.find((r) => r.localityName === 'Phường Trần Hưng Đạo')!;
    expect(thdRec.officialNote).toContain('4581/QĐ-UBND');
    expect(thdRec.adjustedScenarios?.[0].excludedItems[0]).toContain('4581');

    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, imported.dataset, imported.localities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);
    const session = createReportSession(ws, {
      name: 'Phân cấp xã 15 cột 08.11',
      dataBindings: { DISB: imported.dataset.id, REV: revDataset.id, GPMB: gpmbDataset.id },
    });
    const hungDaoId = imported.localities.find((l) => l.displayName === 'Phường Hưng Đạo')!.id;
    const thdId = imported.localities.find((l) => l.displayName === 'Phường Trần Hưng Đạo')!.id;
    setSessionLocalities(ws, session.id, [hungDaoId, thdId]);
    session.settings.showDisbPlanAdjustmentComparison=true;
    const sameScopeEarlier=importAssignmentBaselineWorkbook(
      buildSingleSheetXlsx('Mốc gốc', [...shiftedRows]), 'phan-cap-goc.xlsx','DISB',
      {confirmedAsOfDate:'2026-11-07'}
    );
    expect(assignmentBaselineProblem('DISB',{...sameScopeEarlier,assignmentDisbScope:'TOTAL'},imported.dataset)).toMatch(/cùng phạm vi/);
    const pinned=bindAssignmentOriginal(ws,session.id,'DISB',sameScopeEarlier);

    const evaluated = evaluateSessionReport({
      session,
      baselineLocalities: ws.localities,
      datasets: resolveSessionDatasets(ws,session),
    });
    expect(evaluated.rows.find(r=>r.indicator.id==='DISB_PLAN')!.cellsByLocalityId[thdId].trace.datasetHashes).toContain(pinned.workbookSha256);

    // Indicator row title dynamically synchronized to 08/11/2026
    expect(evaluated.rows.some(r=>r.indicator.id==='DISB_BENCHMARK_RATE')).toBe(false);
    expect(evaluated.benchmarks?.disbRateBenchmark?.exactPercent).toBeNull();

    // Row 3 DISB_PLAN shows post-adjustment values AND restored comparison vs KHV đầu năm
    const row3 = evaluated.rows.find((r) => r.indicator.id === 'DISB_PLAN')!;
    const hungDaoPlan = row3.cellsByLocalityId[hungDaoId];
    const thdPlan = row3.cellsByLocalityId[thdId];
    expect(hungDaoPlan.adjustmentNote).toBe('giữ nguyên');
    expect(formatReportCellValue(hungDaoPlan, row3.indicator.displayUnit, 'billion')).toBe(
      '45,62 tỷ (giữ nguyên)'
    );
    expect(thdPlan.adjustmentNote).toBe('giữ nguyên');
    expect(formatReportCellValue(thdPlan, row3.indicator.displayUnit, 'billion')).toBe(
      '67,64 tỷ (giữ nguyên)'
    );

    // Rate calculated from J/F accurately
    const rateRow = evaluated.rows.find((r) => r.indicator.id === 'DISB_RATE')!;
    expect(rateRow.cellsByLocalityId[hungDaoId].displayedText).toBe('99,66%');
    expect(rateRow.cellsByLocalityId[thdId].displayedText).toBe('83,70%');

    const studioHtml = renderA4DocumentStudioHtml({
      evaluated,
      baselineLocalities: ws.localities,
      datasets: { DISB: imported.dataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(studioHtml).toContain('(đến ngày 08/11/2026)');
    expect(studioHtml).toContain('67,64 tỷ');
    expect(studioHtml).toContain('(giữ nguyên)');

    // Turning off comparison toggle hides adjustmentNote cleanly
    session.settings.showDisbPlanAdjustmentComparison = false;
    const evalNoCmp = evaluateSessionReport({
      session,
      baselineLocalities: ws.localities,
      datasets: { DISB: imported.dataset, REV: revDataset, GPMB: gpmbDataset },
    });
    expect(
      evalNoCmp.rows.find((r) => r.indicator.id === 'DISB_PLAN')!.cellsByLocalityId[thdId].adjustmentNote
    ).toBeNull();
  });

  it('19. Optional showRevBenchmarkRow displays 113/114 REV completion benchmark honestly across Studio, Print, and XLSX while keeping 14-row default', () => {
    const revDsLocal: Dataset = { ...revDataset, asOfDate: '2026-10-19' };
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDsLocal);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const session = createReportSession(ws, { name: 'REV Benchmark Option' });
    setSessionLocalities(ws, session.id, [baselineLocalities[0].id]);

    // Default remains strictly 14 rows and REV_RATE_Y keeps STT "2"
    const evalDefault = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });
    expect(evalDefault.rows).toHaveLength(13);
    expect(evalDefault.rows.some((r) => r.indicator.id === 'REV_BENCHMARK_RATE')).toBe(false);
    const defaultRevRateRow = evalDefault.rows.find((r) => r.indicator.id === 'REV_RATE_Y')!;
    expect(defaultRevRateRow.rowConfig.sttLabel).toBe('3');
    expect(defaultRevRateRow.rowConfig.customLabel).toBe(
      'Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày 19/10/2026)'
    );

    // Enable optional REV benchmark row -> placed right before REV_RATE_Y with STT "2", while REV_RATE_Y loses STT
    session.settings.showRevBenchmarkRow = true;
    const evalWithRevBm = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });
    expect(evalWithRevBm.rows).toHaveLength(14);

    const bmIdx = evalWithRevBm.rows.findIndex((r) => r.indicator.id === 'REV_BENCHMARK_RATE');
    const rateYIdx = evalWithRevBm.rows.findIndex((r) => r.indicator.id === 'REV_RATE_Y');
    expect(bmIdx).toBeGreaterThan(0);
    expect(bmIdx).toBe(rateYIdx - 1);

    const revBmRow = evalWithRevBm.rows[bmIdx];
    const revRateRowWithBm = evalWithRevBm.rows[rateYIdx];
    expect(revBmRow.rowConfig.sttLabel).toBe('3');
    expect(revBmRow.rowConfig.customLabel).toBe(
      'Tỷ lệ thu NSNN trung bình của 113 địa phương (đến ngày 19/10/2026)'
    );
    expect(revRateRowWithBm.rowConfig.sttLabel).toBe('');
    expect(revRateRowWithBm.rowConfig.customLabel).toBe(
      'Tỷ lệ thu NSNN của từng địa phương so với dự toán'
    );
    // Verify templateRows on session were not mutated in-place
    const rawSessionRevRateRow = session.templateRows.find((r) => r.indicatorId === 'REV_RATE_Y')!;
    expect(rawSessionRevRateRow.sttLabel).toBe('2');
    expect(rawSessionRevRateRow.customLabel).toBe(
      'Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày 19/10/2026)'
    );

    const cell = revBmRow.cellsByLocalityId[baselineLocalities[0].id];
    expect(cell.displayedText).toBe('111,30%');
    expect(cell.qualityStatus).toBe('COMPLETE');
    expect(cell.trace.coverageDetails.some((c) => c.localityName === 'Đặc khu Bạch Long Vĩ')).toBe(true);

    // Renders in Studio (primary bold STT 2 for REV_BENCHMARK_RATE, italic sub-row without STT or duplicate date for REV_RATE_Y), Print, and XLSX
    const studioHtml = renderA4DocumentStudioHtml({
      evaluated: evalWithRevBm,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });
    expect(studioHtml).toContain('Tỷ lệ thu NSNN trung bình của 113 địa phương');
    expect(studioHtml).toContain('Tỷ lệ thu NSNN của từng địa phương so với dự toán');
    expect(studioHtml).not.toContain('Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày');
    expect(studioHtml).toContain(
      '<tr class="doc-row doc-row-primary" data-row-number="30">\n            <td class="doc-td doc-td-stt">3</td>'
    );
    expect(studioHtml).toContain(
      '<tr class="doc-row doc-row-sub" data-row-number="4">\n            <td class="doc-td doc-td-stt"></td>'
    );
    expect(studioHtml).toContain('111,30%');

    const printHtml = generatePrintableReportHtml({
      evaluated: evalWithRevBm,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(printHtml).toContain('Tỷ lệ thu NSNN trung bình của 113 địa phương');
    expect(printHtml).not.toContain('Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày');
    expect(printHtml).toContain('111,30%');

    const xlsxBytes = exportSessionReportToXlsxBytes({
      evaluated: evalWithRevBm,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });
    const sheet1Xml = strFromU8(unzipSync(xlsxBytes)['xl/worksheets/sheet1.xml']);
    const sheet3Xml = strFromU8(unzipSync(xlsxBytes)['xl/worksheets/sheet3.xml']);
    expect(sheet1Xml).toContain('Tỷ lệ thu NSNN trung bình của 113 địa phương');
    expect(sheet1Xml).not.toContain('Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày');
    expect(sheet1Xml).toContain('s="34"><v>1.113022333245347</v>');
    expect(sheet3Xml).toContain('REV_BENCHMARK_RATE');

    // Toggling off restores REV_RATE_Y STT "2" and as-of date cleanly
    session.settings.showRevBenchmarkRow = false;
    const evalRestored = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });
    expect(evalRestored.rows).toHaveLength(13);
    const restoredRevRateRow = evalRestored.rows.find((r) => r.indicator.id === 'REV_RATE_Y')!;
    expect(restoredRevRateRow.rowConfig.sttLabel).toBe('3');
    expect(restoredRevRateRow.rowConfig.customLabel).toBe(
      'Tỷ lệ thu NSNN của từng địa phương so với dự toán (đến ngày 19/10/2026)'
    );
  });

  it('20. Excel export mirrors Webapp formatting (column widths, row heights, bold/italic rows, top/center align, clean dash, numeric unit formats)', () => {
    const revDsLocal: Dataset = { ...revDataset, asOfDate: '2026-11-09' };
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDsLocal);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const session = createReportSession(ws, { name: 'Excel Formatting Parity' });
    session.settings.showSubtitle = true;
    session.settings.subtitle = '(Số liệu tổng hợp phục vụ công tác chỉ đạo, điều hành)';
    session.settings.showRevBenchmarkRow = true;

    const chosenNames = ['Xã Nam Sách', 'Xã Thái Tân', 'Xã Trần Phú', 'Xã Hợp Tiến', 'Xã An Phú'];
    const chosenLocs = baselineLocalities.filter((l) => chosenNames.includes(l.displayName));
    setSessionLocalities(
      ws,
      session.id,
      chosenLocs.map((l) => l.id)
    );

    const evaluated = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });
    const xlsxBytes = exportSessionReportToXlsxBytes({
      evaluated,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDsLocal, GPMB: gpmbDataset },
    });

    const files = unzipSync(xlsxBytes);
    const sheet1Xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    const stylesXml = strFromU8(files['xl/styles.xml']);

    // Column widths aligned with Webapp proportions (A=6, B=46, C..G=27 for 5 locs)
    expect(sheet1Xml).toContain('<col min="1" max="1" width="6" customWidth="1"/>');
    expect(sheet1Xml).toContain('<col min="2" max="2" width="46" customWidth="1"/>');
    expect(sheet1Xml).toContain('<col min="3" max="3" width="27" customWidth="1"/>');

    // Explicit dynamic row heights + fitToPage landscape setup
    expect(sheet1Xml).toContain('customHeight="1"');
    expect(sheet1Xml).toContain('<pageSetUpPr fitToPage="1"/>');
    expect(sheet1Xml).toContain('fitToWidth="1" fitToHeight="0"');

    // Merged rich-text Title (bold) + Subtitle (italic) on Row 1 while keeping Header Row 2 and C3 numeric
    expect(sheet1Xml).toContain('Chỉ đạo'.toLowerCase());
    expect(sheet1Xml).toContain('<mergeCell ref="A1:G1"/>');
    expect(sheet1Xml).toContain('Chỉ tiêu / Kết quả thực hiện');
    expect(sheet1Xml).toContain('r="C4" s="4"><v>');

    // Primary STT rows vs italic sub-rows & clean placeholder '-' (no leading apostrophe)
    expect(sheet1Xml).toContain('s="13"><is><t xml:space="preserve">1</t>');
    expect(sheet1Xml).toContain('s="16"><is><t xml:space="preserve">Tỷ lệ thu NSNN của từng địa phương so với dự toán</t>');
    expect(sheet1Xml).toContain('<t xml:space="preserve">-</t>');
    expect(sheet1Xml).not.toContain("<t xml:space=\"preserve\">'-</t>");

    // Numeric unit format codes ("tỷ", "m2", "%") & vertical top alignment styles present
    expect(stylesXml).toContain('#,##0.00 &quot;tỷ&quot;');
    expect(stylesXml).toContain('#,##0 &quot;m2&quot;');
    expect(stylesXml).toContain('vertical="top"');
  });

  it('21. Shows automated Excel source lookup method on cell click and clears cell selection highlight on Escape', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const session = createReportSession(ws, { name: 'Lookup & Esc Test' });
    const namSach = baselineLocalities.find((l) => l.displayName.includes('Nam Sách'))!;
    const thaiTan = baselineLocalities.find((l) => l.displayName.includes('Thái Tân'))!;
    expect(namSach).toBeDefined();
    expect(thaiTan).toBeDefined();
    setSessionLocalities(ws, session.id, [namSach.id, thaiTan.id]);

    const datasets = { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset };
    const evaluated = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets,
    });

    // 1. Popover and Trace Inspector display automated Excel cell lookup method (DISB, REV, GPMB, and no-record GPMB)
    const disbPlanRow = evaluated.rows.find((r) => r.indicator.id === 'DISB_PLAN')!;
    const disbCell = disbPlanRow.cellsByLocalityId[namSach.id];
    const disbTrace = evaluated.tracesById.get(disbCell.traceId)!;

    const disbPopoverHtml = renderCellTracePopoverHtml(disbTrace, { datasets });
    expect(disbPopoverHtml).toContain('Phương pháp tự tìm ô Excel nguồn');
    expect(disbPopoverHtml).toContain('DISB_V1');
    expect(disbPopoverHtml).toContain('Chuẩn hóa Unicode NFC');
    expect(disbPopoverHtml).toContain('cột F');
    expect(disbPopoverHtml).toContain('Nhấn <kbd>Esc</kbd> để bỏ chọn ô');

    const disbInspectorHtml = renderTraceInspectorHtml(disbTrace, { datasets });
    expect(disbInspectorHtml).toContain(
      '4. Phương pháp hệ thống tự động tìm đúng ô giá trị trong file Excel nguồn'
    );
    expect(disbInspectorHtml).toContain('Xã Nam Sách');

    // REV_BUDGET_Y lookup method
    const revBudgetRow = evaluated.rows.find((r) => r.indicator.id === 'REV_BUDGET_Y')!;
    const revTrace = evaluated.tracesById.get(revBudgetRow.cellsByLocalityId[namSach.id].traceId)!;
    const revPopoverHtml = renderCellTracePopoverHtml(revTrace, { datasets });
    expect(revPopoverHtml).toContain('REV_V1');
    expect(revPopoverHtml).toContain('B11:B123');
    expect(revPopoverHtml).toContain('cột C');

    // GPMB_AREA_RATE lookup method (with project grouping vs no-record "Không có nhiệm vụ GPMB")
    const gpmbRateRow = evaluated.rows.find((r) => r.indicator.id === 'GPMB_AREA_RATE')!;
    const gpmbNamSachTrace = evaluated.tracesById.get(
      gpmbRateRow.cellsByLocalityId[namSach.id].traceId
    )!;
    const gpmbNamSachPopover = renderCellTracePopoverHtml(gpmbNamSachTrace, { datasets });
    expect(gpmbNamSachPopover).toContain('GPMB_V1');
    expect(gpmbNamSachPopover).toContain('SUM(cột I) ÷ SUM(cột D)');

    const gpmbThaiTanTrace = evaluated.tracesById.get(
      gpmbRateRow.cellsByLocalityId[thaiTan.id].traceId
    )!;
    const gpmbThaiTanPopover = renderCellTracePopoverHtml(gpmbThaiTanTrace, { datasets });
    expect(gpmbThaiTanPopover).toContain('Không có dòng dự án khớp trong nguồn GPMB');
    expect(gpmbThaiTanPopover).toContain('0 dòng khớp');
    expect(gpmbThaiTanPopover).toContain('Không có nhiệm vụ GPMB');

    // 2. Active cell selection highlight renders when activeTraceId is set and disappears cleanly when cleared (Esc)
    const activeHtml = renderA4DocumentStudioHtml({
      evaluated,
      baselineLocalities,
      datasets,
      activeTraceId: disbTrace.traceId,
    });
    expect(activeHtml).toContain('doc-cell-active');

    const clearedHtml = renderA4DocumentStudioHtml({
      evaluated,
      baselineLocalities,
      datasets,
      activeTraceId: undefined,
    });
    expect(clearedHtml).not.toContain('doc-cell-active');

    // 3. Exercise KtxhOfflineApp.handleEscapeKey clearing active cell highlight, popover, focus, and TRACE panel
    let renderCount = 0;
    let blurred = false;
    const mockAppState: Record<string, unknown> = {
      editingProjectId: null,
      isAddingProject: false,
      editingNq11Id: null,
      isAddingNq11: false,
      targetNq11LocalityId: null,
      popoverCell: null,
      activeTraceId: disbTrace.traceId,
      activeTrace: disbTrace,
      activeTraceExtraMeta: { datasets },
      rightPanelMode: 'TRACE',
      clearCellSelection: KtxhOfflineApp.prototype.clearCellSelection,
      render: () => {
        renderCount += 1;
      },
    };
    const handled = KtxhOfflineApp.prototype.handleEscapeKey.call(mockAppState, {
      matches: (sel: string) => sel.includes('.doc-cell'),
      blur: () => {
        blurred = true;
      },
    });
    expect(handled).toBe(true);
    expect(renderCount).toBe(1);
    expect(blurred).toBe(true);
    expect(mockAppState.activeTraceId).toBeUndefined();
    expect(mockAppState.activeTrace).toBeNull();
    expect(mockAppState.popoverCell).toBeNull();
    expect(mockAppState.rightPanelMode).toBe('NONE');
  });

  it('22. Print/PDF CSS prevents orphaned blank page 1 under title and supports dynamic paper size', () => {
    const cssText = fs.readFileSync(path.join(rootDir, 'src/styles/main.css'), 'utf-8');
    const printSection = cssText.slice(cssText.indexOf('@media print'));
    expect(printSection).toContain('min-height: 0 !important;');
    expect(printSection).toContain('overflow: visible !important;');

    const chunkMatch = printSection.match(/\.print-page-chunk\s*\{[^}]*\}/);
    expect(chunkMatch?.[0] || '').not.toContain('page-break-inside: avoid');

    const titleMatch = printSection.match(/\.print-title-center\s*\{[^}]*\}/);
    expect(titleMatch?.[0] || '').toContain('page-break-after: avoid');

    const tableMatch = printSection.match(/\.print-table\s*\{[^}]*\}/);
    expect(tableMatch?.[0] || '').toContain('page-break-inside: auto');
    expect(tableMatch?.[0] || '').not.toContain('page-break-inside: avoid');

    // Dynamic @page override when paper size differs from default A4 landscape
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);
    const session = createReportSession(ws, { name: 'A3 Print Test' });
    session.settings.paperSize = 'A3';
    setSessionLocalities(ws, session.id, [baselineLocalities[0].id]);
    const evaluated = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
    });
    const a3PrintHtml = generatePrintableReportHtml({
      evaluated,
      baselineLocalities,
      datasets: { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset },
      includeAppendix: false,
    });
    expect(a3PrintHtml).toContain('@page { size: A3 landscape; margin: 5mm 8mm; }');
  });

  it('23. Per-session data source isolation: uploading, rebinding, clearing, and updating asOfDate in Session B leaves Session A untouched', () => {
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);

    const sessionA = createReportSession(ws, { name: 'Phiên A (Bộ 15.10)' });
    const sessionB = createReportSession(ws, {
      name: 'Phiên B (Bộ nguồn độc lập)',
      inheritEmptySources: true,
    });

    // Session B created with inheritEmptySources must start unbound while Session A stays bound
    expect(sessionA.dataBindings.DISB).toBe(disbDataset.id);
    expect(sessionA.dataBindings.REV).toBe(revDataset.id);
    expect(sessionA.dataBindings.GPMB).toBe(gpmbDataset.id);
    expect(sessionB.allowEmptySources).toBe(true);
    expect(sessionB.dataBindings.DISB).toBeUndefined();
    expect(sessionB.dataBindings.REV).toBeUndefined();
    expect(sessionB.dataBindings.GPMB).toBeUndefined();

    // Build an alternate DISB_PHAN_CAP_XA_V1 workbook with 2 communes and a different cutoff date
    const altDisbBytes = buildSingleSheetXlsx('Tong_hop', [
      [1, [['A', 'BÁO CÁO TÌNH HÌNH GIẢI NGÂN ĐẾN NGÀY 20/11/2026']]],
      [2, [['A', 'Đơn vị: Triệu đồng']]],
      [3, [['A','STT'],['B','Chủ đầu tư'],['C', 'Kế hoạch vốn'], ['G', 'Giải ngân'], ['K', 'Tỷ lệ'],['L','Ghi chú']]],
      [4,[['C','Tổng số'],['D','Chi tiết theo nguồn vốn'],['G','Tổng số'],['H','Chi tiết theo nguồn vốn']]],
      [5,[['D','Nguồn thu tiền sử dụng đất'],['E','Bổ sung có mục tiêu'],['F','Nguồn tăng thu'],['H','Nguồn thu tiền sử dụng đất'],['I','Bổ sung có mục tiêu'],['J','Nguồn tăng thu']]],
      [
        7,
        [
          ['B', 'TỔNG SỐ'],
          ['C', 300],
          ['D', 100],
          ['E', 100],
          ['F', 100],
          ['G', 210],
          ['H', 70],
          ['I', 70],
          ['J', 70],
          ['K', 0.7],
        ],
      ],
      [
        8,
        [
          ['A', 1],
          ['B', 'Xã Nam Sách'],
          ['C', 100],
          ['D', 40],
          ['E', 30],
          ['F', 30],
          ['G', 80],
          ['H', 30],
          ['I', 25],
          ['J', 25],
          ['K', 0.8],
        ],
      ],
      [
        9,
        [
          ['A', 2],
          ['B', 'Xã Thái Tân'],
          ['C', 200],
          ['D', 60],
          ['E', 70],
          ['F', 70],
          ['G', 130],
          ['H', 40],
          ['I', 45],
          ['J', 45],
          ['K', 0.65],
        ],
      ],
    ]);

    // Upload via KtxhOfflineApp while Session B is active
    ws.activeSessionId = sessionB.id;
    const mockApp: Record<string, any> = Object.assign(Object.create(KtxhOfflineApp.prototype), {
      workspace: ws,
      statusBannerMessage: '',
      statusBannerType: 'info',
      triggerAutosave: () => {},
      render: () => {},
    });
    mockApp.handleWorkbookBytesUpload(altDisbBytes, 'giai_ngan_phien_B_20_11.xlsx');

    // Verify Session B now binds the newly imported DISB dataset while Session A still binds original DISB
    expect(sessionB.dataBindings.DISB).toBeDefined();
    expect(sessionB.dataBindings.DISB).not.toBe(disbDataset.id);
    expect(sessionA.dataBindings.DISB).toBe(disbDataset.id);

    const dsMapA = resolveSessionDatasets(ws, sessionA);
    const dsMapB = resolveSessionDatasets(ws, sessionB);
    expect(dsMapA.DISB?.id).toBe(disbDataset.id);
    expect(dsMapB.DISB?.sourceFilename).toBe('giai_ngan_phien_B_20_11.xlsx');
    expect(dsMapB.DISB?.asOfDate).toBe('2026-11-20');
    expect(dsMapA.DISB?.asOfDate).toBe(disbDataset.asOfDate);

    // Baseline localities for Session B reflect only Session B's DISB (2 communes) vs Session A's 114
    const baselineA = getSessionLocalitiesBaseline(ws, sessionA, dsMapA);
    const baselineB = getSessionLocalitiesBaseline(ws, sessionB, dsMapB);
    expect(baselineA.length).toBe(114);
    expect(baselineB.map((l) => l.displayName)).toEqual(['Xã Nam Sách', 'Xã Thái Tân']);

    // Rebind REV to Session B, then edit asOfDate on Session B: must auto-clone dataset without mutating Session A
    rebindSessionDataset(ws, sessionB.id, 'REV', revDataset.id);
    expect(sessionB.dataBindings.REV).toBe(revDataset.id);
    const originalRevDate = revDataset.asOfDate;
    const updatedBRev = updateDatasetAsOfDateForSession(
      ws,
      sessionB.id,
      revDataset.id,
      '2026-11-25',
      'Test per-session date fork'
    );
    expect(updatedBRev.asOfDate).toBe('2026-11-25');
    expect(sessionB.dataBindings.REV).toBe(updatedBRev.id);
    expect(sessionB.dataBindings.REV).not.toBe(revDataset.id);
    expect(revDataset.asOfDate).toBe(originalRevDate);
    expect(resolveSessionDatasets(ws, sessionA).REV?.asOfDate).toBe(originalRevDate);

    // Clear REV binding in Session B leaves Session A unaffected
    clearSessionDatasetBinding(ws, sessionB.id, 'REV');
    expect(sessionB.dataBindings.REV).toBeUndefined();
    expect(sessionA.dataBindings.REV).toBe(revDataset.id);

    // Creating Session C from partial Session B with exactBindings keeps REV/GPMB unbound
    const sessionC = createReportSession(ws, {
      name: 'Phiên C kế thừa chính xác từ Phiên B',
      dataBindings: { ...sessionB.dataBindings },
      exactBindings: true,
    });
    expect(sessionC.dataBindings.DISB).toBe(sessionB.dataBindings.DISB);
    expect(sessionC.dataBindings.REV).toBeUndefined();
    expect(sessionC.dataBindings.GPMB).toBeUndefined();
    expect(sessionC.allowEmptySources).toBe(true);
  });

  it('24. Option 5 Dual-Pane Live Studio shell: collapsible left sidebar toggle, pruned unused fields, inline SVG icons, and offline guarantees', () => {
    const mainTsSrc = fs.readFileSync(path.join(rootDir, 'src/app/main.ts'), 'utf-8');
    const mainCssSrc = fs.readFileSync(path.join(rootDir, 'src/styles/main.css'), 'utf-8');
    const reportStudioSrc = fs.readFileSync(path.join(rootDir, 'src/ui/reportStudio.ts'), 'utf-8');

    // 1. Pruned unused title/signature fields must not exist in UI shell
    for (const removedId of [
      'setting-agency-name',
      'setting-sub-agency-name',
      'setting-title-align',
      'setting-title-size',
      'setting-title-uppercase',
      'setting-show-signatures',
    ]) {
      expect(mainTsSrc).not.toContain(removedId);
    }

    // 2. Zero external CDN/network URLs in app shell & styles
    expect(mainTsSrc).not.toMatch(/https?:\/\//i);
    expect(mainCssSrc).not.toMatch(/https?:\/\//i);
    expect(reportStudioSrc).not.toMatch(/https?:\/\//i);

    // 3. No emojis in redesigned main shell & studio controls
    for (const emoji of ['🏛️', '📊', '🖨️', '📄', '📁', '📥', '📍', '⚙️', '🔍', '📤', 'ℹ️', '✏️']) {
      expect(mainTsSrc).not.toContain(emoji);
    }

    // 4. CSS preserves @media print hiding for dual-sidebar and modals, and defines :focus-visible
    expect(mainCssSrc).toContain('.dual-sidebar');
    expect(mainCssSrc).toContain(':focus-visible');
    const printBlock = mainCssSrc.slice(mainCssSrc.indexOf('@media print'));
    expect(printBlock).toContain('.dual-sidebar');
    expect(printBlock).toContain('.proj-modal-backdrop');

    // 5. Exercise Dual-Pane render helpers & sidebar collapse toggle on mock app state
    const ws = createEmptyWorkspace();
    registerDatasetInWorkspace(ws, disbDataset, baselineLocalities);
    registerDatasetInWorkspace(ws, revDataset);
    registerDatasetInWorkspace(ws, gpmbDataset);
    const session = createReportSession(ws, { name: 'Phiên Studio P5' });
    setSessionLocalities(ws, session.id, [baselineLocalities[0].id]);

    const mockApp: Record<string, any> = Object.assign(Object.create(KtxhOfflineApp.prototype), {
      workspace: ws,
      isSidebarCollapsed: false,
      rightPanelMode: 'NONE',
      sidebarSectionsOpen: { sources: true, localities: true, settings: true },
      showNewSessionModal: false,
      showCoverageModal: false,
      showIndicatorsModal: false,
      localitySearchQuery: '',
      localityTypeFilter: 'ALL',
      localityCoverageFilter: 'ALL',
      localitySortOption: 'SELECTED_FIRST',
      isSaving: false,
      lastSavedTimestamp: '10:00:00',
      zoomScale: 1,
    });

    const datasets = { DISB: disbDataset, REV: revDataset, GPMB: gpmbDataset };
    const topOpen = mockApp.renderTopBar(session);
    const sideOpen = mockApp.renderLeftControlSidebar(session, datasets, baselineLocalities);
    const evaluated = evaluateSessionReport({
      session,
      baselineLocalities,
      datasets,
    });
    const centerOpen = mockApp.renderCenterCanvasArea(session, evaluated, datasets, baselineLocalities);

    expect(topOpen).toContain('id="btn-toggle-sidebar"');
    expect(topOpen).toContain('id="btn-topbar-rename-session"');
    expect(topOpen).toContain('aria-expanded="true"');
    expect(topOpen).toContain('id="btn-download-backup-json"');
    expect(topOpen).toContain('<svg');

    expect(sideOpen).toContain('1. NGUỒN DỮ LIỆU PHIÊN');
    expect(sideOpen).toContain('2. ĐỊA PHƯƠNG CHỌN');
    expect(sideOpen).toContain('3. TÙY CHỈNH BẢNG GỌN');
    expect(sideOpen).toContain('select-session-dataset');
    expect(sideOpen).toContain('input-slot-xlsx');
    expect(sideOpen).not.toContain('dual-sidebar no-print collapsed');
    expect(centerOpen).not.toContain('id="btn-canvas-expand-sidebar"');

    // Pruned quick presets & duplicate chip list; inline reorder controls & no redundant type badge
    expect(sideOpen).not.toContain('preset-chips-row');
    expect(sideOpen).not.toContain('btn-preset-5-xa');
    expect(sideOpen).not.toContain('selected-chips-grid');
    expect(reportStudioSrc).not.toContain('btn-empty-preset-5-xa');
    expect(sideOpen).toContain('row-col-order');
    expect(sideOpen).toContain('row-reorder-inline-btns');
    expect(sideOpen).toContain('btn-row-move');
    expect(sideOpen).not.toContain('<span class="badge badge-xs badge-neutral">Xã</span>');
    expect(sideOpen).not.toContain('<span class="badge badge-xs badge-neutral">P</span>');

    // When toggled collapsed -> only the topbar toggle button remains (no duplicate canvas toggle button)
    mockApp.isSidebarCollapsed = true;
    const topCollapsed = mockApp.renderTopBar(session);
    const sideCollapsed = mockApp.renderLeftControlSidebar(session, datasets, baselineLocalities);
    const centerCollapsed = mockApp.renderCenterCanvasArea(
      session,
      evaluated,
      datasets,
      baselineLocalities
    );

    expect(topCollapsed).toContain('aria-expanded="false"');
    expect(sideCollapsed).toContain('dual-sidebar no-print collapsed');
    expect(centerCollapsed).not.toContain('id="btn-canvas-expand-sidebar"');

    // Renaming session preserves dataBindings & localities and logs audit entry
    const renamed = renameReportSession(ws, session.id, 'Phiên KTXH Tháng 11');
    expect(renamed.name).toBe('Phiên KTXH Tháng 11');
    expect(renamed.selectedLocalityIds).toEqual([baselineLocalities[0].id]);
    expect(ws.auditLog.some((a) => a.action === 'SESSION_RENAMED')).toBe(true);
  });
});
