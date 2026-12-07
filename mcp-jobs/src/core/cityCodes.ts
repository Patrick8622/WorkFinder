/**
 * 各平台原生城市编码：实证得来，宁缺毋滥。
 * 未收录的城市返回 undefined，调用方回退到“全国检索 + 客户端城市兜底过滤”，
 * 绝不用猜的编码，避免错码静默污染结果。
 */

// 智联 jl 编码（2026-12 实测：jl=数字 生效，jl=中文名 无效）
export const ZHAOPIN_CITY: Record<string, string> = {
  广州: '763',
  韶关: '764',
  深圳: '765',
  珠海: '766',
  汕头: '767',
  佛山: '768',
  江门: '769',
  湛江: '770',
  茂名: '771',
  肇庆: '772',
  惠州: '773',
  梅州: '774',
  汕尾: '775',
  河源: '776',
  阳江: '777',
  清远: '778',
  东莞: '779',
  中山: '780',
  潮州: '781',
  揭阳: '782'
};

// 前程无忧 jobArea 编码（2026-12 实测：jobArea 生效，缺省时跟随站点默认城市）
export const JOB51_AREA: Record<string, string> = {
  广州: '030200',
  珠海: '030500',
  佛山: '030600',
  中山: '030700',
  东莞: '030800'
};

// 猎聘 dqs 编码（2026-12 实测：dqs=六位码 生效，把请求体 city/dq 改成目标城市；
// 旧的三位码与 city= 参数都会被忽略，落回账号默认城市）
export const LIEPIN_DQS: Record<string, string> = {
  佛山: '050050',
  广州: '050020',
  深圳: '050090',
  汕头: '050080'
};

export function normalizeCityName(city?: string): string {  return (city ?? '').trim().replace(/市$/, '').replace(/\s+/g, '');
}

export function zhaopinCityCode(city?: string): string | undefined {
  const name = normalizeCityName(city);
  return name ? ZHAOPIN_CITY[name] : undefined;
}

export function job51AreaCode(city?: string): string | undefined {
  const name = normalizeCityName(city);
  return name ? JOB51_AREA[name] : undefined;
}

export function liepinDqsCode(city?: string): string | undefined {
  const name = normalizeCityName(city);
  return name ? LIEPIN_DQS[name] : undefined;
}
