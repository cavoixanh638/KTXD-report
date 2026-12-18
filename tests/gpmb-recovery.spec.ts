import fs from 'node:fs';
import { expect, it } from 'vitest';
import { importDisbursementWorkbook, importGpmbWorkbook, importRevenueWorkbook } from '../src/core/sourceReaders';
import { createEmptyWorkspace, createReportSession, registerDatasetInWorkspace, rebindSessionDataset, setSessionLocalities } from '../src/core/sessions';
import { confirmSourceValidation, sourceMappingProblem } from '../src/core/sourceValidation';
import { evaluateSessionReport } from '../src/core/calculationTrace';
import { getUncompletedProjectsForSession } from '../src/core/uncompletedProjects';
import { generatePrintableReportHtml } from '../src/export/print';
import { exportSessionReportToXlsxBytes } from '../src/export/xlsx';

const headers='STT,Dự án,Phường xã,Tổng DT thu hồi,Tổng DT GPMB,DT đã thu hồi,Tiền phân bổ (đồng),Đã chi GPMB (đồng),Tỷ lệ GPMB,DT tổ chức đã GPMB';
const csv=(rows:string, head=headers)=>new TextEncoder().encode(head+'\n'+rows);
const date={confirmedAsOfDate:'2026-12-10'};
const read=(rows:string,head=headers)=>importGpmbWorkbook(csv(rows,head),'synthetic.csv',date).dataset;
const manifest=JSON.parse(fs.readFileSync('data/reference/MANIFEST.json','utf-8')).files;
const bytes=(id:string)=>new Uint8Array(fs.readFileSync(manifest.find((f:{id:string})=>f.id===id).path));

it('validates source roles, not column position, and refuses incomplete or ambiguous detail headers',()=>{
  const a=read('1,Dự án thử,Xã Trường Tân,7903,697,7903,0,0,100,7206');
  expect(a.records[0].metrics.gpmb_declared_area.normalizedDecimal).toBe('7903');
  expect(a.records[0].metrics.gpmb_narrow_area.normalizedDecimal).toBe('697');
  expect(a.sourceValidation?.checks.find(x=>x.code==='GPMB_RATE')).toMatchObject({checked:1,failed:0});
  const b=read('1,Dự án thử,Xã Trường Tân,697,7903,7903,0,0,100,7206',headers.replace('Tổng DT thu hồi,Tổng DT GPMB','Tổng DT GPMB,Tổng DT thu hồi'));
  expect(b.records[0].metrics.gpmb_declared_area.sourceColumn).toBe('E');
  expect(()=>read('1,Dự án thử,Xã Trường Tân,,697,7903,0,0,100,7206',headers.replace('Tổng DT thu hồi','Tiêu đề thiếu'))).toThrow();
  expect(()=>read('1,Dự án thử,Xã Trường Tân,7903,697,7903,0,0,100,7206',headers.replace('Tổng DT GPMB','Tổng DT thu hồi'))).toThrow();
});

it('keeps an old cached mapping out of production and only migrates the active session’s same-workbook overrides',()=>{
  const d=read('1,Dự án thử,Xã Trường Tân,7903,697,7903,0,0,100,7206');
  confirmSourceValidation(d,'Đã đối chiếu đơn vị m² trên fixture thử nghiệm.');
  const old=structuredClone(d);
  old.id='old-id';old.mappingVersion='GPMB_FLAT_ADAPTER_V2.2';old.records[0].id='old-row';
  expect(sourceMappingProblem(old)).toMatch(/nhập lại Excel gốc/);
  expect(sourceMappingProblem(d)).toBeUndefined();
  const ws=createEmptyWorkspace();
  registerDatasetInWorkspace(ws,old);
  const a=createReportSession(ws,{name:'A',dataBindings:{GPMB:old.id}});
  const b=createReportSession(ws,{name:'B',dataBindings:{GPMB:old.id}});
  a.settings.projectOverrides={'old-row':{deadline:'12/2026'}};
  registerDatasetInWorkspace(ws,d);
  rebindSessionDataset(ws,a.id,'GPMB',d.id);
  expect(a.settings.projectOverrides[d.records[0].id]).toEqual({deadline:'12/2026'});
  expect(b.dataBindings.GPMB).toBe(old.id);
  expect(b.settings.projectOverrides?.[d.records[0].id]).toBeUndefined();
  expect(ws.datasets[0].mappingVersion).toBe('GPMB_FLAT_ADAPTER_V2.2');
});

it('preserves missing and zero, uses calculated percentages for detail, and retains warnings above 100%',()=>{
  const g=read([
    '1,Dự án A,Xã Trường Tân,7903,697,7903,0,0,100,7206',
    '2,Dự án B,Xã Chấn Hưng,100,0,80,0,0,80,80',
    '3,Dự án C,Xã Kiến Hưng,100,0,,0,0,,',
    '4,Dự án D,Xã An Phú,0,0,50,0,0,,',
    '5,Dự án E,Xã Nam Sách,100,60,110,0,0,110,110',
    '6,Dự án F,Xã Trường Tân,0,0,60,0,0,,',
  ].join('\n'));
  const {dataset:DISB,localities:baselineLocalities}=importDisbursementWorkbook(bytes('DISB_20261015'),'disb.xlsx');
  const {dataset:REV}=importRevenueWorkbook(bytes('REV_10M_2026'),'rev.xlsx');
  const datasets={DISB,REV,GPMB:g};
  const ws=createEmptyWorkspace();
  registerDatasetInWorkspace(ws,DISB,baselineLocalities);registerDatasetInWorkspace(ws,REV);registerDatasetInWorkspace(ws,g);
  const session=createReportSession(ws,{name:'synthetic',dataBindings:{DISB:DISB.id,REV:REV.id,GPMB:g.id}});
  setSessionLocalities(ws,session.id,Array.from(new Set(g.records.map(x=>x.localityId))));
  const evaluated=evaluateSessionReport({session,baselineLocalities,datasets});
  const row=evaluated.rows.find(r=>r.indicator.id==='GPMB_AREA_RATE')!;
  const cell=(name:string)=>Object.values(row.cellsByLocalityId).find(c=>c.localityName.includes(name))!;
  expect(cell('Trường Tân')).toMatchObject({displayedText:'100,00%',hasWarning:true});
  expect(cell('Trường Tân').trace.formula.readableExpression).toContain('SUM(F) / SUM(D)');
  expect(cell('Chấn Hưng').displayedText).toBe('80,00%');
  expect(cell('Kiến Hưng').numericValueForExcel).toBeNull();
  expect(cell('An Phú').numericValueForExcel).toBeNull();
  expect(cell('Nam Sách')).toMatchObject({displayedText:'110,00%',hasWarning:true});
  expect(evaluated.rows.some(r=>r.indicator.id==='GPMB_BENCHMARK_AREA_RATE')).toBe(false);
  expect(getUncompletedProjectsForSession({session,gpmbDataset:g,baselineLocalities}).projects.map(p=>p.completionRate)).toEqual(['80,00%','Thiếu số liệu']);
  expect(generatePrintableReportHtml({evaluated,baselineLocalities,datasets})).toContain('100,00%');
  const exported=exportSessionReportToXlsxBytes({evaluated,baselineLocalities,datasets});
  expect(exported.length).toBeGreaterThan(1000);
});

it('flags swapped bases even if most source rows agree and no calculated result exceeds 100%',()=>{
  const common=Array.from({length:20},(_,i)=>`${i+1},Dự án ${i+1},Xã Trường Tân,100,100,80,0,0,80,80`);
  const d=read([...common,'21,Dự án phân biệt,Xã Trường Tân,90,100,80,0,0,80,80'].join('\n'));
  expect(d.sourceValidation?.checks.find(x=>x.code==='GPMB_RATE')).toMatchObject({checked:21,failed:1,severity:'WARNING'});
  expect(d.sourceValidation?.checks.find(x=>x.code==='GPMB_DENOMINATOR_DISCRIMINATING')).toMatchObject({checked:1,failed:1,severity:'REVIEW'});
  expect(sourceMappingProblem(d)).toMatch(/cần đối chiếu/);
});

it('uses the owner’s no-task label for absence, never numeric zero or a static exclusion for a real flat row',()=>{
  const {dataset:DISB,localities:baselineLocalities}=importDisbursementWorkbook(bytes('DISB_20261015'),'disb.xlsx');
  const {dataset:REV}=importRevenueWorkbook(bytes('REV_10M_2026'),'rev.xlsx');
  const groups = baselineLocalities.filter(l=>!['Phường Ái Quốc','Đặc khu Bạch Long Vĩ'].includes(l.displayName));
  const rows=groups.map((l,i)=>`${i+1},Dự án ${i+1},${l.displayName},100,100,80,0,0,80,80`);
  const g=read(rows.join('\n'));
  const datasets={DISB,REV,GPMB:g};
  const ws=createEmptyWorkspace();
  for(const ds of [DISB,REV,g])registerDatasetInWorkspace(ws,ds,ds===DISB?baselineLocalities:undefined);
  const session=createReportSession(ws,{name:'coverage',dataBindings:{DISB:DISB.id,REV:REV.id,GPMB:g.id}});
  const ai=baselineLocalities.find(l=>l.displayName==='Phường Ái Quốc')!;
  const thai=baselineLocalities.find(l=>l.displayName==='Xã Thái Tân')!;
  setSessionLocalities(ws,session.id,[ai.id,thai.id]);
  const r=evaluateSessionReport({session,baselineLocalities,datasets});
  const c=r.rows.find(x=>x.indicator.id==='GPMB_AREA_RATE')!.cellsByLocalityId[ai.id];
  expect(c.displayedText).toBe('Không có nhiệm vụ GPMB');
  expect(c.numericValueForExcel).toBeNull();
  const list=getUncompletedProjectsForSession({session,gpmbDataset:g,baselineLocalities});
  expect(list.summaryTextByLocalityId[ai.id]).toBe('Không có nhiệm vụ GPMB');
  expect(list.projectsByLocalityId[thai.id]).toHaveLength(1);
});
