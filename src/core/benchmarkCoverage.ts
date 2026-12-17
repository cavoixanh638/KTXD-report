import { makeLocalityId } from './localities';
import { Dataset, MetricCellValue, QualityIssue } from './types';

// Verified independent 2026 roster: docs/data_checks/DISB_INITIAL_PLAN_20261122.csv.
// Never derive expected coverage from an imported appendix or selected localities.
const CITY_LOCALITIES_2026 = [
  "Đặc khu Bạch Long Vĩ",
  "Đặc khu Cát Hải",
  "Phường Ái Quốc",
  "Phường An Biên",
  "Phường An Dương",
  "Phường An Hải",
  "Phường An Phong",
  "Phường Bắc An Phụ",
  "Phường Bạch Đằng",
  "Phường Chí Linh",
  "Phường Chu Văn An",
  "Phường Đồ Sơn",
  "Phường Đông Hải",
  "Phường Dương Kinh",
  "Phường Gia Viên",
  "Phường Hải An",
  "Phường Hải Dương",
  "Phường Hòa Bình",
  "Phường Hồng An",
  "Phường Hồng Bàng",
  "Phường Hưng Đạo",
  "Phường Kiến An",
  "Phường Kinh Môn",
  "Phường Lê Chân",
  "Phường Lê Đại Hành",
  "Phường Lê Ích Mộc",
  "Phường Lê Thanh Nghị",
  "Phường Lưu Kiếm",
  "Phường Nam Đồ Sơn",
  "Phường Nam Đồng",
  "Phường Nam Triệu",
  "Phường Ngô Quyền",
  "Phường Nguyễn Đại Năng",
  "Phường Nguyễn Trãi",
  "Phường Nhị Chiểu",
  "Phường Phạm Sư Mạnh",
  "Phường Phù Liễn",
  "Phường Tân Hưng",
  "Phường Thạch Khôi",
  "Phường Thành Đông",
  "Phường Thiên Hương",
  "Phường Thủy Nguyên",
  "Phường Trần Hưng Đạo",
  "Phường Trần Liễu",
  "Phường Trần Nhân Tông",
  "Phường Tứ Minh",
  "Phường Việt Hòa",
  "Xã An Hưng",
  "Xã An Khánh",
  "Xã An Lão",
  "Xã An Phú",
  "Xã An Quang",
  "Xã An Thành",
  "Xã An Trường",
  "Xã Bắc Thanh Miện",
  "Xã Bình Giang",
  "Xã Cẩm Giang",
  "Xã Cẩm Giàng",
  "Xã Chấn Hưng",
  "Xã Chí Minh",
  "Xã Đại Sơn",
  "Xã Đường An",
  "Xã Gia Lộc",
  "Xã Gia Phúc",
  "Xã Hà Bắc",
  "Xã Hà Đông",
  "Xã Hà Nam",
  "Xã Hà Tây",
  "Xã Hải Hưng",
  "Xã Hồng Châu",
  "Xã Hợp Tiến",
  "Xã Hùng Thắng",
  "Xã Kẻ Sặt",
  "Xã Khúc Thừa Dụ",
  "Xã Kiến Hải",
  "Xã Kiến Hưng",
  "Xã Kiến Minh",
  "Xã Kiến Thụy",
  "Xã Kim Thành",
  "Xã Lạc Phượng",
  "Xã Lai Khê",
  "Xã Mao Điền",
  "Xã Nam An Phụ",
  "Xã Nam Sách",
  "Xã Nam Thanh Miện",
  "Xã Nghi Dương",
  "Xã Nguyễn Bỉnh Khiêm",
  "Xã Nguyên Giáp",
  "Xã Nguyễn Lương Bằng",
  "Xã Ninh Giang",
  "Xã Phú Thái",
  "Xã Quyết Thắng",
  "Xã Tân An",
  "Xã Tân Kỳ",
  "Xã Tân Minh",
  "Xã Thái Tân",
  "Xã Thanh Hà",
  "Xã Thanh Miện",
  "Xã Thượng Hồng",
  "Xã Tiên Lãng",
  "Xã Tiên Minh",
  "Xã Trần Phú",
  "Xã Trường Tân",
  "Xã Tứ Kỳ",
  "Xã Tuệ Tĩnh",
  "Xã Việt Khê",
  "Xã Vĩnh Am",
  "Xã Vĩnh Bảo",
  "Xã Vĩnh Hải",
  "Xã Vĩnh Hòa",
  "Xã Vĩnh Lại",
  "Xã Vĩnh Thịnh",
  "Xã Vĩnh Thuận",
  "Xã Yết Kiêu"
] as const;
const CITY_IDS = new Set(CITY_LOCALITIES_2026.map(makeLocalityId));
const BACH_LONG_VI = makeLocalityId('Đặc khu Bạch Long Vĩ');
// Independently counted 462 project rows and 108 unique localities from the
// workbook supplied 10 Dec 2026 (no cutoff in workbook; do not infer it).
// See docs/data_checks/GPMB_COVERAGE_UPLOAD_20261210.json.
const GPMB_ABSENT_CURRENT = new Set(["Đặc khu Bạch Long Vĩ","Phường Ái Quốc","Xã Hùng Thắng","Xã Thái Tân","Xã Tân Minh","Xã Tân An"].map(makeLocalityId));
const GPMB_ABSENT_OCT = new Set(["Đặc khu Bạch Long Vĩ","Phường Ái Quốc","Xã Hùng Thắng","Xã Thái Tân","Xã Tân Minh","Phường Lưu Kiếm"].map(makeLocalityId));
const OCT_GPMB_SHA = 'd393c3c1f3f9c99c95cc3d0035eab3386ff3cab8e63e623eaa9c925103ef9e0f';
export const REPORT_BENCHMARK_COVERAGE_RULE = 'REPORT_BENCHMARK_COVERAGE';

export interface BenchmarkCoverage {
  ok: boolean;
  expectedCount: number;
  presentCount: number;
  missingCount: number;
  /** A short, human-readable reason for the non-print report note. */
  shortReason: string;
  missingRecordCount: number;
  invalidRecordCount: number;
  message: string;
}

function isNumeric(cell: MetricCellValue | undefined): boolean {
  return !!cell && (cell.state === 'VALUE' || cell.state === 'ZERO') &&
    cell.normalizedDecimal != null && String(cell.normalizedDecimal).trim() !== '' &&
    Number.isFinite(Number(cell.normalizedDecimal));
}

export function reportBenchmarkCoverage(ds: Dataset, fields: string[]): BenchmarkCoverage {
  const ids = new Set(ds.records.map(r => r.localityId));
  const required = new Set(CITY_IDS);
  // Accept the verified REV roster of 113 (excluding Bach Long Vi), or all 114.
  // Do not accept an arbitrary subset of 113.
  if (ds.sourceType === 'REV' && !ids.has(BACH_LONG_VI)) required.delete(BACH_LONG_VI);
  // 108 is the verified current project-locality roster; permit newly
  // appearing city localities but never substitute them for a missing
  // required locality. Historical original is keyed by its immutable SHA.
  if(ds.sourceType==='GPMB'){
    const absent=ds.workbookSha256===OCT_GPMB_SHA?GPMB_ABSENT_OCT:GPMB_ABSENT_CURRENT;
    for(const id of absent)if(!ids.has(id))required.delete(id);
  }
  const missing = [...required].filter(id => !ids.has(id));
  const outside = [...ids].filter(id => !CITY_IDS.has(id));
  const duplicate = ds.sourceType !== 'GPMB'
    ? ds.records.length !== ids.size
    : ds.records.length !== new Set(ds.records.map(r => r.id)).size;
  const groupsMismatch = ds.sourceType === 'GPMB' && !!ds.localityGroupSummaries &&
    Object.keys(ds.localityGroupSummaries).some(id => !ids.has(id));
  // Distinguish blank operands from invalid/formula-error values. Count each
  // affected source row once (rows with both problems are classified invalid).
  const invalidFlatPairs = ds.schemaFingerprint==='GPMB_FLAT' &&
    fields.includes('gpmb_recorded_area') && fields.includes('gpmb_declared_area')
    ? ds.records.filter(r => {
        const d=r.metrics.gpmb_declared_area, n=r.metrics.gpmb_recorded_area;
        return isNumeric(d) && isNumeric(n) && (Number(d.normalizedDecimal)<0 ||
          Number(n.normalizedDecimal)<0 || (Number(d.normalizedDecimal)===0 && Number(n.normalizedDecimal)>0));
      }).length : 0;
  const incomplete = ds.records.filter(r => fields.some(field => !isNumeric(r.metrics[field])));
  const invalid = incomplete.filter(r => fields.some(field => {
    const cell = r.metrics[field];
    return !!cell && cell.state !== 'MISSING' && !isNumeric(cell);
  }));
  const missingRecords = incomplete.length - invalid.length;
  const recordLabel = ds.sourceType === 'GPMB' ? 'dòng dự án' : 'dòng địa phương';
  const ok = ds.sourceType !== 'MANUAL' && required.size === ids.size &&
    missing.length === 0 && outside.length === 0 && !duplicate && !groupsMismatch && incomplete.length === 0 && invalidFlatPairs === 0;
  const name = ds.sourceType === 'REV' ? 'Thu NSNN' : ds.sourceType === 'DISB' ? 'Giải ngân ĐTC' : 'GPMB';
  const details = [
    missing.length ? 'thiếu '+missing.length+' địa phương thuộc danh mục chuẩn' : '',
    outside.length ? 'có '+outside.length+' địa phương ngoài danh mục chuẩn' : '',
    duplicate ? 'có bản ghi trùng' : '',
    groupsMismatch ? 'có địa bàn GPMB không có dòng dự án để kiểm chứng số liệu' : '',
    missingRecords ? missingRecords+' '+recordLabel+' thiếu số liệu' : '',
    invalid.length + invalidFlatPairs ? (invalid.length + invalidFlatPairs)+' '+recordLabel+' có số liệu không hợp lệ' : '',
    ds.sourceType === 'GPMB' && missing.length ? 'cần xác minh thay đổi danh mục địa phương GPMB trước khi dùng trung bình' : '',
  ].filter(Boolean);
  const scope = name + ': ' + (missing.length===0 && outside.length===0 ? 'đủ phạm vi ('+ids.size+'/'+required.size+' địa phương)' : 'nguồn có '+ids.size+'/'+required.size+' địa phương');
  const shortReason = [
    missing.length ? 'thiếu '+missing.length+' địa phương' : '',
    outside.length ? outside.length+' địa phương ngoài danh mục' : '',
    duplicate ? 'có bản ghi trùng' : '',
    groupsMismatch ? 'có địa bàn thiếu dòng dự án' : '',
    missingRecords ? missingRecords+' '+recordLabel+' thiếu số liệu' : '',
    invalid.length + invalidFlatPairs ? (invalid.length + invalidFlatPairs)+' '+recordLabel+' có số liệu không hợp lệ' : '',
  ].filter(Boolean).join('; ') || 'chưa đủ điều kiện tính';
  return {ok, expectedCount:required.size, presentCount:ids.size, missingCount:missing.length,
    shortReason, missingRecordCount:missingRecords, invalidRecordCount:invalid.length + invalidFlatPairs,
    message: scope + (ok ? ', đủ số liệu tính trung bình.' :
      (details.length ? '; '+details.join('; ') : '') + '; không thực hiện so sánh với trung bình chung.')};
}

export function benchmarkCoverageIssue(ds: Dataset, fieldId: string, coverage: BenchmarkCoverage): QualityIssue {
  if (ds.sourceType === 'MANUAL') throw new Error('Nguồn nhập tay không có phạm vi benchmark');
  return {id:REPORT_BENCHMARK_COVERAGE_RULE+'_'+ds.id+'_'+fieldId,
    ruleId:REPORT_BENCHMARK_COVERAGE_RULE,severity:'INFO',status:'OPEN',
    datasetId:ds.id,sourceType:ds.sourceType,rowId:'ALL',sourceRow:0,
    localityId:'ALL',localityName:'Toàn bộ phạm vi báo cáo',fieldId,sourceCell:'',
    observed:coverage.presentCount,expected:coverage.expectedCount,explanation:coverage.message,
    benchmarkSummary:coverage.shortReason};
}
