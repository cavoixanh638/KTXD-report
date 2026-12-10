import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {Decimal,sha256Hex} from '../src/core/decimal';
import {importDisbursementWorkbook,importRevenueWorkbook,importGpmbWorkbook} from '../src/core/sourceReaders';
import {sourceMappingProblem} from '../src/core/sourceValidation';
import {initialPlan24Problem} from '../src/core/latestSources';
const root=process.cwd();
const base=JSON.parse(fs.readFileSync(path.join(root,'data/reference/MANIFEST.json'),'utf8'));
const corpus=JSON.parse(fs.readFileSync(path.join(root,'data/reference/SOURCE_CORPUS.json'),'utf8'));
describe('Original source corpus: independently reviewed field mapping and golden values',()=>{
  for(const s of corpus.samples)it(s.id,()=>{
    const entry=s.referenceId?base.files.find((f:any)=>f.id===s.referenceId):s;
    expect(entry).toBeDefined();
    const bytes=new Uint8Array(fs.readFileSync(path.join(root,entry.path)));
    expect(sha256Hex(bytes)).toBe(entry.sha256);
    const parser=s.type==='DISB'?importDisbursementWorkbook:s.type==='REV'?importRevenueWorkbook:importGpmbWorkbook;
    const {dataset}=parser(bytes,path.basename(entry.path),s.manualDate?{confirmedAsOfDate:s.manualDate,asOfConfirmationReason:'Corpus test cutoff'}:{});
    expect(dataset.sourceType).toBe(s.type);expect(dataset.sourceSheet).toBe(s.sheet);
    expect(dataset.unitCount).toBe(s.unitCount);expect(dataset.asOfDate).toBe(s.asOfDate);
    if(s.projectRowCount!==undefined)expect(dataset.projectRowCount).toBe(s.projectRowCount);
    expect(dataset.sourceValidation?.schemaSignature).toMatch(/^[a-f0-9]{64}$/);
    for(const [field,col] of Object.entries(s.expectedColumns)){
      expect(dataset.sourceValidation?.columns.find(c=>c.field===field)?.column).toBe(col);
      for(const r of dataset.records.filter(r=>r.metrics[field]))expect(r.metrics[field].sourceColumn).toBe(col);
    }
    for(const g of s.goldenSums){
      const values=dataset.records.filter(r=>r.localityName===g.locality).map(r=>r.metrics[g.field]?.normalizedDecimal).filter((v):v is string=>v!==null&&v!==undefined);
      expect(values.length).toBeGreaterThan(0);
      const total=values.reduce((sum,v)=>sum.plus(v),new Decimal(0));
      expect(total.minus(g.value).abs().lte('0.000001')).toBe(true);
    }
    if(s.id==='REV_20261123'){
      const expectedRateColumns={source_rate_total_y:'Y',source_rate_land_y:'Z',source_rate_nonland_y:'AA'};
      for(const [field,col] of Object.entries(expectedRateColumns)){
        expect(dataset.sourceValidation?.columns.find(c=>c.field===field)?.column).toBe(col);
        for(const rec of dataset.records)expect(rec.metrics[field]?.sourceColumn).toBe(col);
      }
    }
    if(s.referenceId||s.id==='REV_20261130'||s.id==='REV_20261210'||s.id==='DISB_20261210_12')expect(sourceMappingProblem(dataset)).toBeUndefined();
    if(s.id==='DISB_20261210_12'){
      expect(dataset.schemaFingerprint).toBe('DISB_TOTAL_SINGLE_PLAN');expect(dataset.records.map(r=>r.sourceRow)).toEqual(Array.from({length:12},(_,i)=>i+8));
      expect(dataset.records.every(r=>!r.metrics.initial_total_plan)).toBe(true);
      expect(dataset.sourceValidation?.checks.find(c=>c.code==='DISB_RATE')?.failed).toBe(0);
      const sum=(field:string)=>dataset.records.reduce((a,r)=>a.plus(r.metrics[field].normalizedDecimal!),new Decimal(0));
      expect(sum('adjusted_total_plan').minus('908773.859989289705').abs().lte('0.000001')).toBe(true);
      expect(sum('disbursed_total').minus('835677.03047880103').abs().lte('0.000001')).toBe(true);
    }
    if(s.id==='REV_20261210')expect(dataset.records[0].metrics.period_total_plan).toBeUndefined();
    if(s.id==='DISB_20261122'){
      expect(initialPlan24Problem(dataset,{...dataset,asOfDate:'2026-11-30',schemaFingerprint:'DISB_TOTAL_LOCALITY_V3'})).toBeUndefined();
      const audit=fs.readFileSync(path.join(root,s.initialPlanAudit),'utf8').trim().split(/\r?\n/).slice(1);
      expect(audit).toHaveLength(114);
      for(const line of audit){
        const [row,name,value]=line.split(',');
        const records=dataset.records.filter(r=>r.localityName===name);
        expect(records, name).toHaveLength(1);
        const m=records[0].metrics.initial_total_plan;
        expect(m.provenance.cell, name).toBe('C'+row);
        expect(m.normalizedDecimal,name).not.toBeNull();
        expect(new Decimal(m.normalizedDecimal!).minus(value).abs().lte('0.000001'),name).toBe(true);
      }
    }
  });
});
