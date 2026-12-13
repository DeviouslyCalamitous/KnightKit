(() => {
  "use strict";

  const AC = (window.AdduCompanion = window.AdduCompanion || {});
  const { Storage, Utils, CatalogLoader } = AC;

  if (!Storage || !Utils || !CatalogLoader) {
    console.error("[AdDU Campus Tools] Shared modules missing — Campus Tools not available.");
    return;
  }

  const { clean, stripStars, escapeHtml: esc, escapeAttr: escAttr, formatMins: fmtMins } = Utils;

  const DAYS = Utils.DAY_ORDER;
  const DAY_LABELS = Utils.DAY_NAMES;

  const SIS_HOST = "sis.addu.edu.ph";
  const SEARCH_URL = `https://${SIS_HOST}/search_subjects`;
  const LIVE_TIMEOUT_MS = 12000;
  const LIVE_DELAY_MS = 350;
  const LIVE_MAX_CONSECUTIVE_ERRORS = 3;

  const SHARE_PREFIX = "ADDU1:";
  const SHARE_MAX_LENGTH = 24000;
  const SHARE_MAX_SESSIONS = 120;
  const MAX_FRIEND_CLASSES = 14;

  const DAY_START_MINS = 7 * 60 + 30;
  const DAY_END_MINS = 20 * 60 + 30;
  const GAP_MIN_MINS = 30;
  const GAP_END_MINS = DAY_END_MINS + 30;
  const SKIP_ROOMS = new Set(["TBA", "ONLINE", "FIELD", "NONE", "N/A"]);

  const ALL_SUBJECTS = [
    "ACC 1130","ACC 1131","ACC 1232","ACC 1233","ACC 2134","ACC 2135","ACC 2136","ACC 2237","ACC 2238","ACC 2239",
    "ACC 2340","ACC 2341","ACC 2342","ACC 3143","ACC 3144","ACC 3145","ACC 3146","ACC 3147","ACC 3148","ACC 3249",
    "ACC 3250","ACC 3251","ACC 3252","ACC 3253","ACC 3254","ACC 3255","ACC 3356","ACC 4157","ACC 4158","ACC 4159",
    "ACC 4260","ACC 4261","ACC 4262","ACC 4263","ACC 4264","ACC 4265","ACC 4266",
    "AGRI 1131","AGRI 1234","AGRI 1239","AGRI 2133","AGRI 2140","AGRI 2241","AGRI 3142",
    "AIS 1130","AIS 1131","AIS 1232","AIS 1333","AIS 1334","AIS 1335","AIS 2136","AIS 2137","AIS 2138","AIS 2239",
    "AIS 2240","AIS 2241","AIS 2242","AIS 2243","AIS 3144","AIS 3145","AIS 3146","AIS 3147","AIS 3148","AIS 3249",
    "AIS 3250","AIS 3251","AIS 3252","AIS 3253","AIS 3254","AIS 3255","AIS 4157","AIS 4158","AIS 4159","AIS 4160",
    "AIS 4161","AIS 4162","AIS 4263","AIS 4264","AIS 4265","AIS 4266","AIS 4267","AIS 4268",
    "AMS 2136","AMS 2137","AMS 2241","AMS 2242","AMS 3143","AMS 3144","AMS 3145","AMS 3248","AMS 3249","AMS 3250",
    "AMS 3251","AMS 3353","AMS 4151","AMS 4152","AMS 4153","AMS 4255","AMS 4256",
    "AR 1130","AR 1131","AR 1132","AR 1133","AR 1134","AR 1235","AR 1236","AR 1237","AR 1238","AR 1239",
    "AR 2140","AR 2141","AR 2142","AR 2143","AR 2144","AR 2245","AR 2246","AR 2247","AR 2248","AR 2249",
    "AR 3150","AR 3151","AR 3152","AR 3153","AR 3154","AR 3155","AR 3256","AR 3257","AR 3258","AR 3259",
    "AR 3260","AR 4161","AR 4162","AR 4163","AR 4164","AR 4265","AR 4266","AR 4267","AR 4268","AR 5169",
    "AR 5170","AR 5171","AR 5172","AR 5273","AR 5274","AR 5275",
    "ASE 1110","ASE 1270","ASE 2110","ASE 2120","ASE 2130","ASE 2140","ASE 2170","ASE 2210","ASE 2211","ASE 2220",
    "ASE 2230","ASE 2240","ASE 3110","ASE 3120","ASE 3130","ASE 3160","ASE 3170","ASE 3210","ASE 3211","ASE 3220",
    "ASE 3230","ASE 3250","ASE 3260","ASE 3270","ASE 3290","ASE 4110","ASE 4120","ASE 4150","ASE 4170","ASE 4171",
    "ASE 4180","ASE 4190","ASE 4199","ASE 4210","ASE 4220","ASE 4230","ASE 4270","ASE 4280","ASE 4290",
    "ASF 1101","ASF 1202","ASF 4204",
    "BEED 2143","BEED 2144","BEED 2245","BEED 2246","BEED 2247","BEED 2248","BEED 2249","BEED 3150","BEED 3151","BEED 3152",
    "BEED 3154","BEED 3155","BEED 3156","BEED 3253","BEED 3257","BEED 3258","BEED 3259","BEED 3260","BEED 3261","BEED 4162",
    "BEED 4163",
    "BIO 1130","BIO 1131","BIO 1132","BIO 1133","BIO 1163","BIO 1164","BIO 1165","BIO 1166","BIO 1234","BIO 1235",
    "BIO 2138","BIO 2139","BIO 2167","BIO 2168","BIO 2240","BIO 2241","BIO 2242","BIO 2243","BIO 2246","BIO 2247",
    "BIO 3136","BIO 3137","BIO 3144","BIO 3145","BIO 3148","BIO 3149","BIO 3150","BIO 3250","BIO 3252","BIO 3253",
    "BIOSC 3264","BIOSC 3265","BIOSC 3266","BIOSC 3267","BIOSC 4164","BIOSC 4165","BIOSC 4166","BIOSC 4167","BIOSC 4264","BIOSC 4265",
    "BIOSC 4266",
    "BIOSP 3253","BIOSP 4161","BIOSP 4262",
    "BL 2151","BL 2259",
    "BMTAX 2141",
    "BUS 3141","BUS 3245","BUS 3246","BUS 3247","BUS 3248","BUS 3249",
    "CE 1130","CE 2131","CE 2132","CE 2139","CE 2233","CE 2234","CE 2235","CE 2236","CE 2237","CE 2238",
    "CE 2240","CE 2272","CE 3141","CE 3142","CE 3145","CE 3146","CE 3147","CE 3150","CE 3248","CE 3249",
    "CE 3250","CE 3251","CE 3253","CE 3254","CE 3256","CE 3257","CE 3258","CE 3259","CE 3273","CE 3355",
    "CE 4154","CE 4155","CE 4156","CE 4157","CE 4158","CE 4159","CE 4170","CE 4171","CE 4174","CE 4178",
    "CE 4180","CE 4181","CE 4190","CE 4191","CE 4261","CE 4262","CE 4263","CE 4264","CE 4265","CE 4270",
    "CE 4271","CE 4275","CE 4280","CE 4281","CE 4290","CE 4291",
    "CHE 1000","CHE 1170","CHE 2130","CHE 2231","CHE 2232","CHE 2233","CHE 2234","CHE 2235","CHE 3136","CHE 3137",
    "CHE 3138","CHE 3139","CHE 3140","CHE 3141","CHE 3142","CHE 3242","CHE 3243","CHE 3244","CHE 3245","CHE 3246",
    "CHE 3247","CHE 3248","CHE 3249","CHE 3265","CHE 3350","CHE 4151","CHE 4152","CHE 4153","CHE 4154","CHE 4155",
    "CHE 4156","CHE 4257","CHE 4258","CHE 4259","CHE 4260","CHE 4261","CHE 4262","CHE 4263","CHE 4264","CHE 4265",
    "CHEM 1031","CHEM 1032","CHEM 1033","CHEM 1034","CHEM 1035","CHEM 1036","CHEM 1037","CHEM 1038","CHEM 1039","CHEM 1041",
    "CHEM 1042","CHEM 1045","CHEM 1046","CHEM 1051","CHEM 1052","CHEM 1235","CHEM 1236","CHEM 2043","CHEM 2044","CHEM 2047",
    "CHEM 2048","CHEM 2055","CHEM 2056","CHEM 2057","CHEM 2058","CHEM 2061","CHEM 2062","CHEM 3067",
    "COMM 1231","COMM 2130","COMM 2131","COMM 2132","COMM 2232","COMM 2233","COMM 2234","COMM 2235","COMM 3136","COMM 3137",
    "COMM 3138","COMM 3139","COMM 3140","COMM 3141","COMM 3142","COMM 3240","COMM 3242","COMM 3243","COMM 3244","COMM 3245",
    "COMM 3246","COMM 3347","COMM 4148","COMM 4149","COMM 4150","COMM 4151","COMM 4252","COMM 4253","COMM 4254",
    "CPE 1130","CPE 1132","CPE 1171","CPE 1231","CPE 2133","CPE 2134","CPE 2171","CPE 2235","CPE 2236","CPE 2237",
    "CPE 2238","CPE 2272","CPE 3139","CPE 3140","CPE 3141","CPE 3142","CPE 3143","CPE 3144","CPE 3151","CPE 3173",
    "CPE 3174","CPE 3246","CPE 3247","CPE 3248","CPE 3252","CPE 3253","CPE 3254","CPE 3257","CPE 3258","CPE 3368",
    "CPE 4149","CPE 4150","CPE 4154","CPE 4155","CPE 4156","CPE 4159","CPE 4160","CPE 4161","CPE 4162","CPE 4170",
    "CPE 4264","CPE 4265","CPE 4266",
    "CS 1130","CS 1131","CS 1232","CS 1233","CS 1334","CS 2135","CS 2136","CS 2137","CS 2238","CS 2239",
    "CS 2240","CS 3142","CS 3144","CS 3145","CS 3146","CS 3243","CS 3247","CS 3249","CS 3251","CS 3252",
    "CS 3350","CS 4148","CS 4153","CS 4154","CS 4157","CS 4253","CS 4255","CS 4256",
    "DSC 1233","DSC 2134","DSC 2135","DSC 2236","DSC 2237","DSC 2238","DSC 2239","DSC 2240","DSC 3140","DSC 3141",
    "DSC 3143","DSC 3144","DSC 3145","DSC 3242","DSC 3246","DSC 3247","DSC 3249","DSC 3251","DSC 3352","DSC 4153",
    "DSC 4155","DSC 4156","DSC 4157","DSC 4258","DSC 4259","DSC 4260","DSC 4261","DSC 4262",
    "ECE 2230","ECE 2231","ECE 2262","ECE 2263","ECE 3135","ECE 3251","ECE 3252",
    "ECON 1152","ECON 3137","ECON 3232",
    "EDUC 1130","EDUC 1131","EDUC 1232","EDUC 1233","EDUC 2134","EDUC 2135","EDUC 2236","EDUC 3137","EDUC 3138","EDUC 3239",
    "EDUC 3240","EDUC 3341","EDUC 4141","EDUC 4142","EDUC 4243",
    "EE 1230","EE 2131","EE 2132","EE 2165","EE 2166","EE 2231","EE 2232","EE 2235","EE 2236","EE 3137",
    "EE 3138","EE 3139","EE 3140","EE 3141","EE 3150","EE 3168","EE 3169","EE 3242","EE 3243","EE 3244",
    "EE 3245","EE 3246","EE 3247","EE 3348","EE 4149","EE 4150","EE 4152","EE 4153","EE 4154","EE 4155",
    "EE 4156","EE 4157","EE 4158","EE 4257","EE 4258","EE 4259","EE 4260","EE 4261","EE 4262","EE 4264",
    "EE 4265","EE 4266","EE 4267",
    "ELS 1130","ELS 1131","ELS 1233","ELS 2134","ELS 2135","ELS 2236","ELS 2237","ELS 2238","ELS 2239","ELS 3141",
    "ELS 3142","ELS 3143","ELS 3144","ELS 3146","ELS 3247","ELS 3248","ELS 3249","ELS 3250","ELS 3252","ELS 4154",
    "ELS 4155","ELS 4156","ELS 4157","ELS 4158","ELS 4259","ELS 4260",
    "ENGL 1243","ENGL 2144","ENGL 2148","ENGL 2247","ENGL 2249","ENGL 2250","ENGL 2251","ENGL 2252","ENGL 3146","ENGL 3154",
    "ENGL 3155","ENGL 3156","ENGL 3157","ENGL 3158","ENGL 3245","ENGL 3253","ENGL 3259","ENGL 3260","ENGL 3261","ENGL 3262",
    "ENGL 3263","ENGL 4164","ENGL 4165","ENGL 4166",
    "ENT 1130","ENT 1132","ENT 1231","ENT 2134","ENT 2235","ENT 2236","ENT 3133","ENT 3139","ENT 3140","ENT 3141",
    "ENT 3238","ENT 3242","ENT 3252","ENT 3255","ENT 3344","ENT 4145","ENT 4146","ENT 4147","ENT 4153","ENT 4248",
    "ENT 4249","ENT 4250","ENT 4251","ENT 4254",
    "ES 1300","ES 2171","ES 2172","ES 2173","ES 2271","ES 2274","ES 3175","ES 3176","ES 3177","ES 3178",
    "ES 3179","ES 3180","ES 3281","ES 3282","ES 3283","ES 3284","ES 3285","ES 3286","ES 3287","ES 3288",
    "ES 4189","ES 4190","ES 4191","ES 4192","ES 4193","ES 4294",
    "ESM 1001","ESM 1030","ESM 1031","ESM 1032","ESM 1033","ESM 1148","ESM 1202","ESM 1249","ESM 2034","ESM 2035",
    "ESM 2036","ESM 2037","ESM 2038","ESM 2039","ESM 2040","ESM 2041","ESM 2042","ESM 2046","ESM 2150","ESM 2251",
    "ESM 3043","ESM 3044","ESM 3045","ESM 3047","ESM 3152",
    "FIN 1101","FIN 1102","FIN 1129","FIN 1130","FIN 1131","FIN 1132","FIN 1200","FIN 1300","FIN 1301","FIN 2100",
    "FIN 2101","FIN 2133","FIN 2135","FIN 2200","FIN 2201","FIN 2202","FIN 2203","FIN 3101","FIN 3102","FIN 3103",
    "FIN 3104","FIN 3105","FIN 3106","FIN 3153","FIN 3154","FIN 3200","FIN 3201","FIN 3202","FIN 3203","FIN 3255",
    "FIN 4100","FIN 4102","FIN 4156","FIN 4200",
    "FL 2133","FL 2234","FL 2240","FL 3132","FL 3145","FL 3170","FL 3233","FL 3253","FL 4271",
    "GE 1100","GE 1101","GE 1105","GE 1106","GE 1107","GE 1108","GE 2110","GE 2111","GE 2112","GE 2113",
    "GE 2218","GE 2219","GE 2220","GE 3109",
    "HRM 1131","HRM 1232","HRM 2130","HRM 2136","HRM 2152","HRM 2232","HRM 2233","HRM 2238","HRM 3135","HRM 3139",
    "HRM 3140","HRM 3154","HRM 3234","HRM 3241","HRM 3242","HRM 3243","HRM 3247","HRM 3248","HRM 4145","HRM 4148",
    "HRM 4150","HRM 4157","HRM 4244","HRM 4249","HRM 4258",
    "IDS 1130","IDS 2236","IDS 2237","IDS 3139","IDS 3143","IDS 3350","IDS 3351","IDS 4152","IDS 4153","IDS 4154",
    "IDS 4155","IDS 4256","IDS 4257","IDS 4258",
    "IS 1130","IS 1231","IS 1232","IS 2133","IS 2134","IS 2135","IS 2136","IS 2139","IS 2238","IS 2239",
    "IS 2240","IS 2242","IS 2243","IS 2244","IS 2344","IS 2345","IS 3146","IS 3147","IS 3148","IS 3149",
    "IS 3150","IS 3158","IS 3251","IS 3252","IS 3253","IS 3254","IS 3259","IS 3260","IS 4154","IS 4155",
    "IS 4250","IS 4252","IS 4254","IS 4256","IS 4257",
    "IT 1131","IT 1233","IT 1234","IT 1335","IT 1336","IT 2137","IT 2139","IT 2237","IT 2239","IT 2242",
    "IT 2244","IT 2343","IT 3141","IT 3144","IT 3145","IT 3146","IT 3147","IT 3148","IT 3149","IT 3245",
    "IT 3246","IT 3247","IT 3248","IT 3249","IT 3250","IT 3251","IT 3252","IT 3253","IT 3254","IT 3255",
    "IT 4159","IT 4160","IT 4161","IT 4162","IT 4262",
    "LIT 1232","LIT 3251",
    "LL 1231","LL 2132","LL 2235","LL 3138","LL 3140","LL 3141","LL 3142","LL 3244","LL 3245","LL 3246",
    "LL 3247","LL 3248","LL 3249",
    "MA 1130","MA 1131","MA 1169","MA 1232","MA 1233","MA 1261","MA 2134","MA 2135","MA 2162","MA 2236",
    "MA 2237","MA 2238","MA 3139","MA 3140","MA 3141","MA 3142","MA 3143","MA 3144","MA 3164","MA 3245",
    "MA 3246","MA 3247","MA 3248","MA 3249","MA 4150","MA 4151","MA 4152","MA 4153","MA 4154","MA 4255",
    "MA 4256",
    "MATH 1124","MATH 1130","MATH 1159","MATH 1177","MATH 1231","MATH 1260","MATH 1261","MATH 1278","MATH 1368","MATH 2132",
    "MATH 2138","MATH 2162","MATH 2163","MATH 2164","MATH 2171","MATH 2232","MATH 2233","MATH 2237","MATH 2238","MATH 2240",
    "MATH 2266","MATH 2268","MATH 2272","MATH 2279","MATH 2280","MATH 3137","MATH 3165","MATH 3167","MATH 3168","MATH 3170",
    "MATH 3171","MATH 3176","MATH 3177","MATH 3184","MATH 3192","MATH 3238","MATH 3239","MATH 3259","MATH 3265","MATH 3269",
    "MATH 3271","MATH 3272","MATH 3273","MATH 3274","MATH 3284","MATH 3293","MATH 3398","MATH 4124","MATH 4170","MATH 4174",
    "MATH 4175","MATH 4185","MATH 4193","MATH 4273","MATH 4286",
    "ME 1230","ME 2131","ME 2132","ME 2170","ME 2233","ME 2234","ME 2235","ME 2236","ME 3137","ME 3138",
    "ME 3139","ME 3140","ME 3141","ME 3242","ME 3243","ME 3244","ME 3245","ME 3246","ME 3247","ME 3248",
    "ME 3249","ME 3250","ME 3265","ME 3366","ME 4150","ME 4151","ME 4152","ME 4153","ME 4154","ME 4155",
    "ME 4156","ME 4157","ME 4258","ME 4259","ME 4260","ME 4261","ME 4262","ME 4264","ME 4266","ME 4267",
    "ME 4268",
    "MGT 1130","MGT 1231","MGT 2132","MGT 2133","MGT 2234","MGT 2235","MGT 2255","MGT 3136","MGT 3137","MGT 3141",
    "MGT 3238","MGT 3239","MGT 3240","MGT 4142","MGT 4143","MGT 4144","MGT 4145","MGT 4246","MGT 4247","MGT 4259",
    "MGT 4260",
    "MKTG 2131",
    "NSTP 1","NSTP 2",
    "PE 1114","PE 1215","PE 2116","PE 2217",
    "PHILO 1231","PHILO 2132","PHILO 3142","PHILO 3244","PHILO 3245","PHILO 3246","PHILO 3248",
    "PHYS 1259","PHYS 1260","PHYS 2169","PHYS 2170","PHYS 2237","PHYS 2238",
    "PM 1131","PM 1232","PM 1233","PM 1234","PM 2130","PM 2131","PM 2132","PM 2133","PM 2235","PM 2236",
    "PM 3144","PM 3145","PM 3146","PM 3147","PM 3151","PM 3152","PM 3153","PM 3154","PM 3254","PM 3255",
    "PM 3256","PM 3257","PM 3258","PM 3259","PM 4159",
    "PMPRAC 4151","PMPRAC 4252",
    "PRAC 3370",
    "PS 3144","PS 3249","PS 4153","PS 4255",
    "PSCM 1230","PSCM 2131","PSCM 2132","PSCM 2133","PSCM 2134","PSCM 2135","PSCM 2236","PSCM 2238","PSCM 2239","PSCM 2240",
    "PSCM 3141","PSCM 3142","PSCM 3143","PSCM 3145","PSCM 3246","PSCM 3247","PSCM 3248","PSCM 3350","PSCM 4151","PSCM 4152",
    "PSCM 4254",
    "PSY 1130","PSY 1231","PSY 1232","PSY 2133","PSY 2134","PSY 2135","PSY 2236","PSY 2237","PSY 2238","PSY 3139",
    "PSY 3140","PSY 3141","PSY 3142","PSY 3143","PSY 3244","PSY 3245","PSY 3246","PSY 3247","PSY 4148","PSY 4149",
    "PSY 4250",
    "SED 2162","SED 2163","SED 2259","SED 2260","SED 3157","SED 3158","SED 3159","SED 3161","SED 3164","SED 3265",
    "SED 3266","SED 3267","SED 3268","SED 3269","SED 3270","SED 4171","SED 4172","SED 4173","SED 4174",
    "SOC 1230",
    "SOCWK 1130","SOCWK 1131","SOCWK 1232","SOCWK 1233","SOCWK 1234","SOCWK 2135","SOCWK 2136","SOCWK 2137","SOCWK 2238","SOCWK 2239",
    "SOCWK 2240","SOCWK 2241","SOCWK 3142","SOCWK 3143","SOCWK 3144","SOCWK 3145","SOCWK 3146","SOCWK 3247","SOCWK 3248","SOCWK 3249",
    "SOCWK 3250","SOCWK 3251","SOCWK 3352","SOCWK 3353","SOCWK 4154","SOCWK 4255",
    "SSED 1243","SSED 2144","SSED 2145","SSED 2247","SSED 2248","SSED 2249","SSED 2250","SSED 2251","SSED 3153","SSED 3154",
    "SSED 3156","SSED 3157","SSED 3158","SSED 3165","SSED 3259","SSED 3260","SSED 3261","SSED 3262","SSED 3263","SSED 3264",
    "SSED 4166","SSED 4167",
    "TECH 1001",
    "THEO 2235","THEO 3138","THEO 3140","THEO 3141","THEO 3247","THEO 3249",
  ];

  const pad2 = (n) => String(n).padStart(2, "0");
  const normKey = (s) => clean(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const subjKey = (s) => Utils.subjectKey(s);
  const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

  const toMins = (hhmm, fallback = 0) => {
    const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : fallback;
  };
  const toTimeValue = (mins) => `${pad2(Math.floor(mins / 60) % 24)}:${pad2(mins % 60)}`;

  function setStatus(el, message, kind = "") {
    if (!el) return;
    el.textContent = message || "";
    el.className = `addu-ct-status${kind ? ` is-${kind}` : ""}`;
  }

  function slotsOf(item) {
    if (!item || typeof item !== "object") return [];
    const raw =
      Array.isArray(item.slots) && item.slots.length
        ? item.slots
        : Array.isArray(item.sessions) && item.sessions.length
        ? item.sessions
        : Utils.parseScheduleSlots(item.schedule || item.time || "");

    const subject = clean(item.subject) || clean(item.code);
    const out = [];
    for (const s of raw) {
      if (!Number.isFinite(s?.startMins) || !Number.isFinite(s?.endMins)) continue;
      const days = Array.isArray(s.days) && s.days.length ? s.days : s.day ? [s.day] : [];
      for (const day of days) {
        out.push({ day, startMins: s.startMins, endMins: s.endMins, room: clean(s.room).toUpperCase(), subject });
      }
    }
    return out;
  }

  function dedupeSessions(list) {
    const seen = new Set();
    return list.filter((s) => {
      const key = `${s.day}|${s.startMins}|${s.endMins}|${s.subject}|${s.room}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  const gridSessions = (list) => dedupeSessions(list.filter((s) => DAYS.includes(s.day)));

  async function getCatalog() {
    try {
      let catalog = await CatalogLoader.load();
      const trusted = [CatalogLoader.BUNDLED_PATH, "sis-live-refresh", "none"];
      if (catalog?.offerings?.length && !trusted.includes(catalog.source)) {
        catalog = await CatalogLoader.resetToBundled().catch(() => catalog);
      }
      if (Array.isArray(catalog?.offerings)) return catalog;
    } catch (err) {
      console.warn("[AdDU Campus Tools] Catalog load failed:", err);
    }
    return { offerings: [], subjects: [], source: "none" };
  }

  let roomIndexCache = null;

  function getRoomIndex(catalog) {
    const offerings = Array.isArray(catalog?.offerings) ? catalog.offerings : [];
    const key = `${CatalogLoader.getVersion(catalog) || "unversioned"}|${offerings.length}`;
    if (roomIndexCache?.key === key && roomIndexCache.offeringsRef === offerings) return roomIndexCache;

    const roomMap = new Map();
    for (const off of offerings) {
      for (const s of slotsOf(off)) {
        const { room } = s;
        if (!room || SKIP_ROOMS.has(room) || !DAYS.includes(s.day)) continue;

        let entry = roomMap.get(room);
        if (!entry) {
          const b = Utils.resolveBuilding(room);
          const code = b.code || "?";
          const num = room.match(/\d+/);
          entry = {
            room,
            bldg: code,
            bldgName: Utils.BUILDINGS[code] || b.name || code,
            floor: num && (code.length === 1 || num[0].length >= 3) ? num[0].charAt(0) : "?",
            bookings: Object.fromEntries(DAYS.map((d) => [d, []])),
          };
          roomMap.set(room, entry);
        }

        entry.bookings[s.day].push({
          startMins: s.startMins,
          endMins: s.endMins,
          subject: clean(off.subject),
          classCode: clean(off.code),
          sections: clean(off.sections),
          teacher: clean(off.teacher) || "TBA",
        });
      }
    }

    for (const info of roomMap.values()) {
      for (const d of DAYS) info.bookings[d].sort((a, b) => a.startMins - b.startMins);
    }

    const rooms = [...roomMap.values()].sort((a, b) => a.room.localeCompare(b.room, "en", { numeric: true }));
    const bldgs = [...new Map(rooms.map((r) => [r.bldg, r.bldgName]))].sort((a, b) => a[0].localeCompare(b[0]));

    roomIndexCache = { key, offeringsRef: offerings, rooms, bldgs };
    return roomIndexCache;
  }

  function queryRooms(rooms, { day, startMins, endMins, bldg, floor, search }) {
    const free = [];
    const busy = [];
    const q = clean(search).toUpperCase().replace(/[\s-]+/g, "");

    for (const r of rooms) {
      if (bldg && r.bldg !== bldg) continue;
      if (floor && r.floor !== floor) continue;
      if (q && !r.room.includes(q)) continue;

      const dayBookings = r.bookings[day] || [];
      const conflict = dayBookings.find((b) => b.startMins < endMins && b.endMins > startMins);

      if (conflict) {
        busy.push({ ...r, conflict });
      } else {
        free.push({ ...r, nextClass: dayBookings.find((b) => b.startMins >= endMins) || null });
      }
    }
    return { free, busy };
  }

  function searchOfferings(offerings, query, limit = 12) {
    const needle = clean(query).toUpperCase();
    if (needle.length < 2) return [];
    const compact = subjKey(needle);
    const scored = [];

    for (const o of offerings) {
      const code = clean(o.code).toUpperCase();
      const subjectKey = subjKey(o.subject);
      const teacher = clean(o.teacher).toUpperCase();
      const desc = clean(o.description).toUpperCase();

      let rank = 9;
      if (code && code === needle) rank = 0;
      else if (code && code.startsWith(needle)) rank = 1;
      else if (subjectKey && compact && subjectKey === compact) rank = 2;
      else if (subjectKey && compact && subjectKey.startsWith(compact)) rank = 3;
      else if (teacher && teacher.includes(needle)) rank = 4;
      else if (desc && desc.includes(needle)) rank = 5;

      if (rank < 9) scored.push({ o, rank });
    }

    scored.sort(
      (a, b) =>
        a.rank - b.rank ||
        clean(a.o.subject).localeCompare(clean(b.o.subject)) ||
        clean(a.o.code).localeCompare(clean(b.o.code))
    );
    return scored.slice(0, limit).map((x) => x.o);
  }

  function toBase64Utf8(text) {
    const bytes = new TextEncoder().encode(text);
    const CHUNK = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  }

  function fromBase64Utf8(b64) {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  function encodeShareCode(name, sessions) {
    const rows = gridSessions(sessions || [])
      .filter((s) => Number.isInteger(s.startMins) && Number.isInteger(s.endMins))
      .slice(0, SHARE_MAX_SESSIONS)
      .map((s) => [s.day, s.startMins, s.endMins, s.subject || "", s.room || ""]);
    const payload = { n: clean(name).slice(0, 40) || "Friend", s: rows };
    return `${SHARE_PREFIX}${toBase64Utf8(JSON.stringify(payload))}`;
  }

  function decodeShareCode(code) {
    const text = clean(code);
    if (!/^ADDU1:/i.test(text)) throw new Error("Share codes start with ADDU1:");

    const raw = text.slice(SHARE_PREFIX.length).replace(/\s+/g, "");
    if (!raw) throw new Error("The share code is empty.");
    if (raw.length > SHARE_MAX_LENGTH) throw new Error("The share code is too long.");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error("The share code has invalid characters.");

    let parsed;
    try {
      parsed = JSON.parse(fromBase64Utf8(raw));
    } catch {
      throw new Error("The share code could not be decoded (copy it again?).");
    }

    if (!isPlainObject(parsed) || !Array.isArray(parsed.s)) {
      throw new Error("The share code has an unexpected structure.");
    }
    if (parsed.s.length > SHARE_MAX_SESSIONS) throw new Error("The share code has too many sessions.");

    const sessions = [];
    for (const row of parsed.s) {
      if (!Array.isArray(row) || row.length < 3) throw new Error("A session entry is malformed.");
      const [day, startMins, endMins, subject, room] = row;
      if (!DAYS.includes(day)) throw new Error("A session has an unknown day.");
      if (
        !Number.isInteger(startMins) ||
        !Number.isInteger(endMins) ||
        startMins < 0 ||
        endMins > 1440 ||
        endMins <= startMins
      ) {
        throw new Error("A session has an invalid time range.");
      }
      sessions.push({
        day,
        startMins,
        endMins,
        subject: clean(typeof subject === "string" ? subject : "").slice(0, 40),
        room: clean(typeof room === "string" ? room : "").toUpperCase().slice(0, 16),
      });
    }

    return {
      name: clean(typeof parsed.n === "string" ? parsed.n : "").slice(0, 40) || "Friend",
      sessions,
    };
  }

  function computeCommonGaps(participants) {
    const result = {};
    for (const d of DAYS) {
      const busy = [];
      for (const p of participants) {
        for (const s of p.sessions) {
          if (s.day !== d) continue;
          const a = Math.max(DAY_START_MINS, s.startMins);
          const b = Math.min(GAP_END_MINS, s.endMins);
          if (b > a) busy.push([a, b]);
        }
      }
      busy.sort((a, b) => a[0] - b[0]);

      const merged = [];
      for (const [s, e] of busy) {
        const last = merged.at(-1);
        if (!last || s > last[1]) merged.push([s, e]);
        else last[1] = Math.max(last[1], e);
      }

      const gaps = [];
      let cursor = DAY_START_MINS;
      for (const [bs, be] of merged) {
        if (bs - cursor >= GAP_MIN_MINS) gaps.push({ startMins: cursor, endMins: bs, duration: bs - cursor });
        cursor = Math.max(cursor, be);
      }
      if (GAP_END_MINS - cursor >= GAP_MIN_MINS) {
        gaps.push({ startMins: cursor, endMins: GAP_END_MINS, duration: GAP_END_MINS - cursor });
      }
      result[d] = gaps;
    }
    return result;
  }

  async function fetchText(url, options = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LIVE_TIMEOUT_MS);
    try {
      const res = await fetch(url, { credentials: "include", ...options, signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  function pickUnits(cells) {
    for (let i = 3; i <= 7 && i < cells.length; i++) {
      const text = clean(cells[i].textContent);
      if (/^\d+(\.\d+)?$/.test(text) && Number(text) <= 12) return text;
    }
    return "";
  }

  function buildRefreshList(...groups) {
    const seen = new Map();
    for (const group of groups) {
      for (const raw of group) {
        const subject = clean(raw);
        const key = subjKey(subject);
        if (key && !seen.has(key)) seen.set(key, subject);
      }
    }
    return [...seen.values()];
  }

  async function queryLiveSis(query) {
    try {
      const parser = new DOMParser();
      const formDoc = parser.parseFromString(await fetchText(SEARCH_URL), "text/html");
      const buildId = formDoc.querySelector('input[name="form_build_id"]')?.value;
      const token = formDoc.querySelector('input[name="form_token"]')?.value;
      if (!buildId || !token) throw new Error("SIS search form tokens not found (session expired?)");

      const payload = new URLSearchParams({
        classcode: query,
        op: "Search",
        form_build_id: buildId,
        form_token: token,
        form_id: "inquiry_form",
      });

      const doc = parser.parseFromString(await fetchText(SEARCH_URL, { method: "POST", body: payload }), "text/html");
      const rows = [];

      for (const tr of doc.querySelectorAll("table tr")) {
        const cells = tr.querySelectorAll("td");
        if (cells.length < 11) continue;
        rows.push({
          code: clean(cells[0].textContent),
          subject: clean(cells[1].textContent),
          description: clean(cells[2].textContent),
          units: pickUnits(cells),
          schedule: clean(cells[8].textContent),
          teacher: clean(cells[9].textContent) || "TBA",
          sections: clean(cells[10].textContent),
        });
      }
      return rows;
    } catch (err) {
      console.warn("[AdDU Campus Tools] Live SIS query failed:", query, err);
      return null;
    }
  }

  async function fetchSubjectMatches(subject) {
    const key = subjKey(subject);
    const variants = Utils.subjectQueryVariants(subject);

    for (let i = 0; i < variants.length; i++) {
      const rows = await queryLiveSis(variants[i]);
      if (rows === null) return null;

      const seen = new Set();
      const match = rows.filter((r) => {
        if (subjKey(r.subject) !== key) return false;
        const rowKey = `${r.code}|${r.schedule}`;
        if (seen.has(rowKey)) return false;
        seen.add(rowKey);
        return true;
      });
      if (match.length) return match;

      if (i < variants.length - 1) await Utils.sleep(LIVE_DELAY_MS);
    }
    return [];
  }

  async function liveRefresh(subjects, { onProgress, shouldCancel }) {
    const catalog = await getCatalog();
    const current = Array.isArray(catalog.offerings) ? catalog.offerings : [];

    const fetched = new Map();
    let failed = 0;
    let empty = 0;
    let consecutive = 0;
    let done = 0;
    let aborted = false;
    let cancelled = false;

    for (const subject of subjects) {
      if (shouldCancel()) {
        cancelled = true;
        break;
      }
      onProgress(done, subjects.length, `Fetching ${subject}…`);

      const matched = await fetchSubjectMatches(subject);
      done++;

      if (matched === null) {
        failed++;
        if (++consecutive >= LIVE_MAX_CONSECUTIVE_ERRORS) {
          aborted = true;
          break;
        }
      } else {
        consecutive = 0;
        if (matched.length) fetched.set(subjKey(subject), matched);
        else empty++;
      }

      await Utils.sleep(LIVE_DELAY_MS);
    }

    const notes = [];
    if (failed) notes.push(`${failed} lookup${failed === 1 ? "" : "s"} failed`);
    if (empty) notes.push(`${empty} returned no rows (existing data kept)`);
    if (aborted) notes.push("stopped early — SIS is unreachable or your session expired");
    if (cancelled) notes.push("cancelled");

    if (!fetched.size) {
      return {
        changed: 0,
        kind: aborted || failed ? "err" : "warn",
        message: `No catalog changes${notes.length ? ` (${notes.join("; ")})` : ""}.`,
      };
    }

    onProgress(done, subjects.length, "Saving catalog…");

    const deptByCode = new Map(current.map((o) => [clean(o.code), o.units]));
    const kept = current.filter((o) => !fetched.has(subjKey(o.subject)));
    const incoming = [...fetched.values()].flatMap((rows) =>
      rows.map((r) => ({
        code: r.code,
        subject: r.subject,
        description: r.description,
        schedule: r.schedule,
        teacher: r.teacher,
        sections: r.sections,
        units: r.units || deptByCode.get(r.code) || "",
      }))
    );

    await CatalogLoader.saveCatalog(
      { offerings: [...kept, ...incoming], updatedAt: new Date().toISOString() },
      "sis-live-refresh"
    );

    return {
      changed: fetched.size,
      kind: notes.length ? "warn" : "ok",
      message: `Updated ${fetched.size} subject${fetched.size === 1 ? "" : "s"} (${incoming.length} offerings) from live SIS${
        notes.length ? ` — ${notes.join("; ")}` : ""
      }.`,
    };
  }

  let activeCleanup = null;

  async function openModal(classes = [], meta = {}) {
    activeCleanup?.();

    const classList = Array.isArray(classes) ? classes : [];
    const safeMeta = isPlainObject(meta) ? meta : {};

    let catalog = { offerings: [], subjects: [], source: "none" };
    let offerings = [];
    let roomIdx = { rooms: [], bldgs: [] };

    const mySessions = gridSessions(classList.flatMap(slotsOf));
    const myName = clean(safeMeta.name).split(",")[0] || "You";
    const myCode = encodeShareCode(myName, mySessions);
    const mySubjects = [
      ...new Map(
        classList
          .map((c) => clean(c?.subject))
          .filter(Boolean)
          .map((s) => [subjKey(s), s])
      ).values(),
    ];

    const participants = [{ id: "me", name: `${myName} (You)`, sessions: mySessions, locked: true }];
    let nextPid = 1;
    let lookupResults = [];
    const lookupPicked = [];

    const onSis = location.hostname === SIS_HOST || location.hostname.endsWith(`.${SIS_HOST}`);
    const live = { running: false, cancel: false, done: 0, total: 0, msg: "", summary: "", kind: "" };

    const clock = Utils.manilaClock();
    const defaultDay = clock.dayCode === "Su" ? "M" : clock.dayCode;
    const defaultStart = Math.min(Math.max(Math.ceil(clock.minutes / 30) * 30, DAY_START_MINS), 19 * 60 + 30);
    const defaultEnd = Math.min(defaultStart + 90, 21 * 60);

    const overlay = document.createElement("div");
    overlay.id = "addu-ct-overlay";
    overlay.className = "addu-tf-modal-backdrop";
    overlay.innerHTML = `
      <div class="addu-tf-modal addu-tf-modal--wide addu-ct-shell" role="dialog" aria-modal="true" aria-labelledby="addu-ct-title">
        <div class="addu-tf-modal-header">
          <div>
            <h3 id="addu-ct-title">\uD83C\uDFEB Campus Rooms &amp; Hangout Matcher</h3>
            <p id="addu-ct-sub"></p>
          </div>
          <button type="button" id="addu-ct-close" class="addu-tf-close-btn" aria-label="Close">\u2715</button>
        </div>
        <div class="addu-ct-tabs" role="tablist" aria-label="Campus tools">
          <button type="button" role="tab" class="addu-ct-tab" data-tab="rooms">\uD83D\uDEAA Vacant Rooms</button>
          <button type="button" role="tab" class="addu-ct-tab" data-tab="hangout">\uD83E\uDD1D Hangout Matcher</button>
          <button type="button" role="tab" class="addu-ct-tab" data-tab="live">\uD83D\uDD04 Live SIS Refresh</button>
        </div>
        <div id="addu-ct-body" class="addu-ct-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const body = overlay.querySelector("#addu-ct-body");
    const $ = (sel) => body.querySelector(sel);
    const tabs = [...overlay.querySelectorAll(".addu-ct-tab")];
    let activeTab = "rooms";

    function updateHeader() {
      const version = clean(CatalogLoader.getVersion(catalog));
      const stamp = version && Number.isFinite(Date.parse(version)) ? Utils.formatManilaDateTime(Date.parse(version)) : version;
      overlay.querySelector("#addu-ct-sub").textContent = `${offerings.length} offerings \u00b7 ${
        roomIdx.rooms.length
      } rooms indexed${stamp ? ` \u00b7 catalog ${stamp}` : ""}`;
    }

    async function reloadCatalogState() {
      catalog = await getCatalog();
      offerings = catalog.offerings || [];
      roomIdx = getRoomIndex(catalog);
      if (overlay.isConnected) updateHeader();
    }

    let release = () => {};

    function cleanup() {
      live.cancel = true;
      release();
      overlay.remove();
      if (activeCleanup === cleanup) activeCleanup = null;
    }
    activeCleanup = cleanup;

    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) cleanup();
    });
    overlay.querySelector("#addu-ct-close").onclick = cleanup;
    release = Utils.modalA11y(overlay, {
      dialog: overlay.querySelector(".addu-ct-shell"),
      onClose: cleanup,
      initialFocus: "#addu-ct-close",
    });

    function setActiveTab(name) {
      activeTab = name;
      tabs.forEach((t) => {
        const active = t.dataset.tab === name;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", active ? "true" : "false");
      });
      if (name === "rooms") renderRoomsTab();
      else if (name === "hangout") renderHangoutTab();
      else renderLiveTab();
    }
    tabs.forEach((t) => (t.onclick = () => setActiveTab(t.dataset.tab)));

    function renderRoomsTab() {
      body.innerHTML = `
        <div class="addu-ct-controls">
          <label class="addu-ct-field"><span>Day</span>
            <select id="ct-day" class="addu-tf-select">
              ${DAYS.map(
                (d) => `<option value="${escAttr(d)}" ${d === defaultDay ? "selected" : ""}>${esc(DAY_LABELS[d])}</option>`
              ).join("")}
            </select>
          </label>
          <label class="addu-ct-field"><span>From</span>
            <input id="ct-start" type="time" class="addu-tf-input-sm" value="${toTimeValue(defaultStart)}" />
          </label>
          <label class="addu-ct-field"><span>To</span>
            <input id="ct-end" type="time" class="addu-tf-input-sm" value="${toTimeValue(defaultEnd)}" />
          </label>
          <label class="addu-ct-field"><span>Building</span>
            <select id="ct-bldg" class="addu-tf-select">
              <option value="">All Buildings</option>
              ${roomIdx.bldgs
                .map(([code, name]) => `<option value="${escAttr(code)}">${esc(code)} \u2014 ${esc(name)}</option>`)
                .join("")}
            </select>
          </label>
          <label class="addu-ct-field"><span>Floor</span>
            <select id="ct-floor" class="addu-tf-select">
              <option value="">All</option>
              ${["1", "2", "3", "4", "5", "6", "7"].map((f) => `<option value="${f}">${f}F</option>`).join("")}
            </select>
          </label>
          <label class="addu-ct-field"><span>Room</span>
            <input id="ct-search" class="addu-tf-input-sm addu-ct-room-search" placeholder="e.g. F506" autocomplete="off" />
          </label>
          <label class="addu-ct-check"><input id="ct-show-busy" type="checkbox" /> <span>Show occupied</span></label>
        </div>
        <div id="ct-room-results" aria-live="polite"></div>
      `;

      const updateRooms = () => {
        const day = $("#ct-day").value;
        const startMins = toMins($("#ct-start").value, defaultStart);
        const endMins = Math.max(startMins + 15, toMins($("#ct-end").value, defaultEnd));
        const resWrap = $("#ct-room-results");

        if (!roomIdx.rooms.length) {
          resWrap.innerHTML = `<div class="addu-ct-empty">The bundled room data could not be loaded. Reload the page, or use <b>Live SIS Refresh</b>.</div>`;
          return;
        }

        const { free, busy } = queryRooms(roomIdx.rooms, {
          day,
          startMins,
          endMins,
          bldg: $("#ct-bldg").value,
          floor: $("#ct-floor").value,
          search: $("#ct-search").value,
        });

        const freeCards = free
          .map(
            (r) => `
            <div class="addu-ct-room-card">
              <div class="addu-ct-room-name">${esc(r.room)} <span class="addu-ct-chip addu-ct-chip--free">Vacant</span></div>
              <div class="addu-ct-room-meta">${esc(r.bldgName)}</div>
              <div class="addu-ct-room-meta">${
                r.nextClass
                  ? `Free until <b>${esc(fmtMins(r.nextClass.startMins))}</b> (${esc(r.nextClass.subject)})`
                  : "Free the rest of the day"
              }</div>
            </div>`
          )
          .join("");

        const busyCards = $("#ct-show-busy").checked
          ? busy
              .map(
                (r) => `
              <div class="addu-ct-room-card addu-ct-room-card--busy">
                <div class="addu-ct-room-name">${esc(r.room)} <span class="addu-ct-chip addu-ct-chip--busy">Occupied</span></div>
                <div class="addu-ct-room-meta">${esc(r.bldgName)}</div>
                <div class="addu-ct-room-meta">${esc(r.conflict.subject)} (${esc(fmtMins(r.conflict.startMins))}\u2013${esc(
                  fmtMins(r.conflict.endMins)
                )})</div>
              </div>`
              )
              .join("")
          : "";

        resWrap.innerHTML = `
          <div class="addu-ct-summary">${free.length} vacant \u00b7 ${busy.length} occupied \u00b7 ${esc(
          DAY_LABELS[day]
        )} ${esc(fmtMins(startMins))}\u2013${esc(fmtMins(endMins))}</div>
          ${
            free.length || busyCards
              ? `<div class="addu-ct-room-grid">${freeCards}${busyCards}</div>`
              : `<div class="addu-ct-empty">No vacant rooms match these filters.</div>`
          }`;
      };

      ["#ct-day", "#ct-start", "#ct-end", "#ct-bldg", "#ct-floor", "#ct-search", "#ct-show-busy"].forEach((sel) => {
        $(sel).addEventListener("input", updateRooms);
        $(sel).addEventListener("change", updateRooms);
      });
      updateRooms();
    }

    function renderHangoutTab() {
      body.innerHTML = `
        <div class="addu-ct-share-box">
          <div class="addu-ct-share-copy">
            <strong>Your Schedule Share Code</strong>
            <div class="addu-tf-muted">${
              mySessions.length
                ? "Send this code so friends can match free windows without sharing SIS logins."
                : "No saved schedule yet \u2014 scan your enrollment first so your code includes your classes."
            }</div>
          </div>
          <input id="ct-my-code" class="addu-ct-input addu-ct-code-input" readonly value="${escAttr(myCode)}" aria-label="Your schedule share code" />
          <button type="button" id="ct-copy-code" class="addu-tf-btn addu-tf-btn--primary">\uD83D\uDCCB Copy My Code</button>
        </div>
        <div id="ct-hangout-status" class="addu-ct-status" role="status" aria-live="polite"></div>

        <div class="addu-ct-hangout-layout">
          <div>
            <div class="addu-ct-subcard">
              <strong>Add Friend via Share Code</strong>
              <div class="addu-ct-stack">
                <input id="ct-friend-code" class="addu-ct-input" placeholder="Paste ADDU1:... code" autocomplete="off" />
                <button type="button" id="ct-add-code" class="addu-tf-btn addu-tf-btn--primary addu-ct-block">+ Add From Code</button>
              </div>
            </div>

            <div class="addu-ct-subcard">
              <strong>Add Friend via Subject / Class Code</strong>
              <div class="addu-ct-stack">
                <input id="ct-lookup-q" class="addu-ct-input" placeholder="Class code, subject (COMSC 101) or professor" autocomplete="off" />
                <div id="ct-lookup-results" class="addu-ct-results"></div>
                <div id="ct-lookup-picked" class="addu-ct-picked"></div>
                <input id="ct-lookup-name" class="addu-ct-input" placeholder="Friend's name (optional)" autocomplete="off" />
                <button type="button" id="ct-lookup-create" class="addu-tf-btn addu-tf-btn--primary addu-ct-block">+ Add Friend From Classes</button>
              </div>
            </div>

            <div class="addu-ct-subcard">
              <strong>Add Friend via Block Section</strong>
              <div class="addu-ct-stack">
                <input id="ct-friend-name" class="addu-ct-input" placeholder="Friend's name (optional)" autocomplete="off" />
                <input id="ct-friend-sec" class="addu-ct-input" placeholder="Section (e.g. ComSc 1-A, BSA 2-B)" autocomplete="off" />
                <button type="button" id="ct-add-sec" class="addu-tf-btn addu-tf-btn--primary addu-ct-block">+ Import Section Schedule</button>
              </div>
            </div>

            <div class="addu-ct-subcard">
              <strong id="ct-group-title">Group</strong>
              <div class="addu-ct-participants" id="ct-part-list"></div>
            </div>
          </div>

          <div>
            <strong class="addu-ct-heading">Common Free Windows (\u2265 30 mins)</strong>
            <div class="addu-ct-gaps-grid" id="ct-gaps-grid"></div>
          </div>
        </div>
      `;

      const status = (msg, kind) => setStatus($("#ct-hangout-status"), msg, kind);

      const addParticipant = (name, sessions) => {
        participants.push({ id: `p${nextPid++}`, name: clean(name).slice(0, 40) || "Friend", sessions });
        refreshHangout();
      };

      $("#ct-copy-code").onclick = async () => {
        try {
          await navigator.clipboard.writeText(myCode);
          status("Your share code was copied.", "ok");
        } catch {
          const input = $("#ct-my-code");
          input.focus();
          input.select();
          status("Copy blocked by the browser \u2014 the code is selected, press Ctrl+C.", "warn");
        }
      };

      $("#ct-add-code").onclick = () => {
        try {
          const decoded = decodeShareCode($("#ct-friend-code").value);
          addParticipant(decoded.name, decoded.sessions);
          $("#ct-friend-code").value = "";
          status(`Added ${decoded.name} (${decoded.sessions.length} sessions).`, "ok");
        } catch (err) {
          status(err?.message || "Invalid ADDU1 share code.", "err");
        }
      };

      const renderPicked = () => {
        $("#ct-lookup-picked").innerHTML = lookupPicked.length
          ? lookupPicked
              .map(
                (o, i) => `<span class="addu-ct-pick-chip">${esc(o.subject)} <span class="addu-tf-muted">${esc(
                  o.code
                )}</span><button type="button" data-unpick="${i}" aria-label="Remove ${escAttr(o.subject)}">\u2715</button></span>`
              )
              .join("")
          : `<span class="addu-tf-muted">No classes picked yet.</span>`;

        $("#ct-lookup-picked")
          .querySelectorAll("[data-unpick]")
          .forEach((btn) => {
            btn.onclick = () => {
              lookupPicked.splice(Number(btn.dataset.unpick), 1);
              renderPicked();
            };
          });
        $("#ct-lookup-create").textContent = lookupPicked.length
          ? `+ Add Friend From ${lookupPicked.length} Class${lookupPicked.length === 1 ? "" : "es"}`
          : "+ Add Friend From Classes";
      };

      const renderLookup = () => {
        const q = $("#ct-lookup-q").value;
        const wrap = $("#ct-lookup-results");
        lookupResults = searchOfferings(offerings, q, 8);

        if (clean(q).length < 2) {
          wrap.innerHTML = "";
          return;
        }
        if (!lookupResults.length) {
          wrap.innerHTML = `<div class="addu-ct-empty addu-ct-empty--tight">No catalog offering matches \u201c${esc(clean(q))}\u201d.</div>`;
          return;
        }

        wrap.innerHTML = lookupResults
          .map(
            (o, i) => `
            <div class="addu-ct-result">
              <div class="addu-ct-result-main">
                <strong>${esc(o.subject)}</strong> <span class="addu-tf-muted">${esc(o.code)}</span>
                <div class="addu-tf-muted">${esc(o.description)}</div>
                <div class="addu-tf-muted">${esc(o.teacher || "TBA")} \u00b7 ${esc(stripStars(o.schedule))}</div>
              </div>
              <button type="button" class="addu-tf-btn addu-tf-btn--xs" data-pick="${i}">+ Add</button>
            </div>`
          )
          .join("");

        wrap.querySelectorAll("[data-pick]").forEach((btn) => {
          btn.onclick = () => {
            const o = lookupResults[Number(btn.dataset.pick)];
            if (!o) return;
            if (lookupPicked.length >= MAX_FRIEND_CLASSES) {
              status(`You can combine up to ${MAX_FRIEND_CLASSES} classes per friend.`, "warn");
              return;
            }
            if (lookupPicked.some((p) => p.code === o.code && p.subject === o.subject && p.schedule === o.schedule)) {
              status(`${o.subject} (${o.code}) is already picked.`, "warn");
              return;
            }
            lookupPicked.push(o);
            renderPicked();
          };
        });
      };

      let lookupTimer = null;
      $("#ct-lookup-q").addEventListener("input", () => {
        clearTimeout(lookupTimer);
        lookupTimer = setTimeout(renderLookup, 150);
      });

      $("#ct-lookup-create").onclick = () => {
        if (!lookupPicked.length) {
          status("Search and pick at least one class first.", "warn");
          return;
        }
        const sessions = gridSessions(lookupPicked.flatMap(slotsOf));
        if (!sessions.length) {
          status("The picked classes have no parsed day/time yet.", "err");
          return;
        }
        const name = clean($("#ct-lookup-name").value) || `Friend (${lookupPicked.map((o) => o.subject).join(", ")})`;
        addParticipant(name, sessions);
        lookupPicked.length = 0;
        $("#ct-lookup-name").value = "";
        $("#ct-lookup-q").value = "";
        $("#ct-lookup-results").innerHTML = "";
        renderPicked();
        status(`Added ${name.slice(0, 40)} with ${sessions.length} sessions.`, "ok");
      };

      $("#ct-add-sec").onclick = () => {
        const secQuery = normKey($("#ct-friend-sec").value);
        if (!secQuery) {
          status("Enter a section first.", "warn");
          return;
        }
        const matched = offerings.filter((o) =>
          String(o.sections || "")
            .split(/[,;]/)
            .some((s) => normKey(s) === secQuery)
        );
        if (!matched.length) {
          status(`No offerings found for section \u201c${clean($("#ct-friend-sec").value)}\u201d in the loaded catalog.`, "err");
          return;
        }
        const friendName = clean($("#ct-friend-name").value) || clean($("#ct-friend-sec").value).toUpperCase();
        const sessions = gridSessions(matched.flatMap(slotsOf));
        addParticipant(friendName, sessions);
        $("#ct-friend-sec").value = "";
        status(`Added ${friendName.slice(0, 40)} (${matched.length} classes, ${sessions.length} sessions).`, "ok");
      };

      function refreshHangout() {
        $("#ct-group-title").textContent = `Group (${participants.length})`;

        const listEl = $("#ct-part-list");
        listEl.innerHTML = participants
          .map(
            (p) => `
            <div class="addu-ct-person-row">
              <span><b>${esc(p.name)}</b> <span class="addu-tf-muted">(${p.sessions.length} slots)</span></span>
              ${
                p.locked
                  ? ""
                  : `<button type="button" class="addu-ct-remove" data-rm="${escAttr(p.id)}" aria-label="Remove ${escAttr(
                      p.name
                    )}">\u2715</button>`
              }
            </div>`
          )
          .join("");

        listEl.querySelectorAll("[data-rm]").forEach((btn) => {
          btn.onclick = () => {
            const idx = participants.findIndex((p) => p.id === btn.dataset.rm);
            if (idx !== -1) participants.splice(idx, 1);
            refreshHangout();
          };
        });

        const gapsByDay = computeCommonGaps(participants);
        $("#ct-gaps-grid").innerHTML = DAYS.map((d) => {
          const gaps = gapsByDay[d] || [];
          const pills = gaps.length
            ? gaps
                .map((g) => {
                  const sample = roomIdx.rooms.length
                    ? queryRooms(roomIdx.rooms, { day: d, startMins: g.startMins, endMins: g.endMins })
                        .free.slice(0, 3)
                        .map((r) => r.room)
                        .join(", ")
                    : "";
                  return `
                    <div class="addu-ct-gap-pill">
                      <b>${esc(fmtMins(g.startMins))} \u2013 ${esc(fmtMins(g.endMins))}</b> (${g.duration}m)
                      ${sample ? `<div class="addu-ct-gap-open">Open: ${esc(sample)}</div>` : ""}
                    </div>`;
                })
                .join("")
            : `<div class="addu-ct-none">No 30m+ shared gap</div>`;

          return `
            <div class="addu-ct-day-card">
              <div class="addu-ct-day-head">${esc(DAY_LABELS[d])}</div>
              <div class="addu-ct-day-list">${pills}</div>
            </div>`;
        }).join("");
      }

      renderPicked();
      refreshHangout();
    }

    function allSubjects() {
      const cached =
        Array.isArray(catalog.subjects) && catalog.subjects.length
          ? catalog.subjects
          : offerings.map((o) => o.subject);
      return buildRefreshList(mySubjects, cached, ALL_SUBJECTS);
    }

    function paintLive() {
      if (activeTab !== "live" || !overlay.isConnected) return;
      const wrap = $("#ct-live-progress");
      if (!wrap) return;

      wrap.classList.toggle("is-active", live.running);
      $("#ct-live-bar").style.width = live.total ? `${Math.max(4, Math.round((live.done / live.total) * 100))}%` : "0%";
      $("#ct-live-count").textContent = live.total && live.running ? `${live.done}/${live.total}` : "";
      $("#ct-live-label").textContent = live.msg;

      $("#ct-live-mine").disabled = live.running || !onSis || !mySubjects.length;
      $("#ct-live-all").disabled = live.running || !onSis;
      $("#ct-live-cancel").hidden = !live.running;
      setStatus($("#ct-live-status"), live.summary, live.kind);
    }

    async function startLive(subjects) {
      if (live.running) return;
      if (!onSis) {
        live.summary = "Live refresh only works on the SIS website (sis.addu.edu.ph).";
        live.kind = "err";
        paintLive();
        return;
      }
      if (!subjects.length) {
        live.summary = "There are no subjects to refresh yet.";
        live.kind = "warn";
        paintLive();
        return;
      }

      Object.assign(live, { running: true, cancel: false, done: 0, total: subjects.length, msg: "Starting\u2026", summary: "", kind: "" });
      paintLive();

      try {
        const result = await liveRefresh(subjects, {
          shouldCancel: () => live.cancel || !overlay.isConnected,
          onProgress: (done, total, msg) => {
            Object.assign(live, { done, total, msg });
            paintLive();
          },
        });
        if (result.changed) await reloadCatalogState();
        live.summary = result.message;
        live.kind = result.kind;
      } catch (err) {
        console.error("[AdDU Campus Tools] Live refresh failed:", err);
        live.summary = `Live refresh failed: ${err?.message || err}`;
        live.kind = "err";
      } finally {
        live.running = false;
        live.msg = "";
        paintLive();
      }
    }

    function renderLiveTab() {
      body.innerHTML = `
        <div class="addu-ct-card">
          <strong>Live SIS Refresh</strong>
          <p class="addu-tf-muted">
            Re-reads instructors, schedules and rooms from <b>SIS \u2192 Search Subjects</b> (about one second per subject)
            and merges them into your saved catalog. Subjects SIS cannot answer keep their existing data.
          </p>
          ${
            onSis
              ? ""
              : `<div class="addu-ct-status is-warn">Open this tool from <b>sis.addu.edu.ph</b> to refresh live data.</div>`
          }
          <div class="addu-ct-actions">
            <button type="button" id="ct-live-mine" class="addu-tf-btn addu-tf-btn--primary">Refresh My Subjects (${mySubjects.length})</button>
            <button type="button" id="ct-live-all" class="addu-tf-btn">Refresh Entire Catalog (${allSubjects().length} subjects)</button>
            <button type="button" id="ct-live-cancel" class="addu-tf-btn" hidden>Cancel</button>
          </div>
          <div class="addu-tf-progress-wrap" id="ct-live-progress">
            <div class="addu-tf-progress-track"><div class="addu-tf-progress-bar" id="ct-live-bar"></div></div>
            <div class="addu-tf-status-text"><span id="ct-live-label"></span><span id="ct-live-count"></span></div>
          </div>
          <div id="ct-live-status" class="addu-ct-status" role="status" aria-live="polite"></div>
        </div>
      `;

      $("#ct-live-mine").onclick = () => startLive(mySubjects);
      $("#ct-live-all").onclick = () => startLive(allSubjects());
      $("#ct-live-cancel").onclick = () => {
        live.cancel = true;
        live.msg = "Cancelling\u2026";
        paintLive();
      };
      paintLive();
    }

    tabs.forEach((t) => (t.disabled = true));
    body.innerHTML = `<div class="addu-ct-empty" role="status">Loading campus rooms…</div>`;
    try {
      await reloadCatalogState();
      if (!overlay.isConnected) return;
      setActiveTab("rooms");
      tabs.forEach((t) => (t.disabled = false));
    } catch (err) {
      console.error("[AdDU Campus Tools] Open failed:", err);
      body.innerHTML = `<div class="addu-ct-status is-err" role="alert">Could not load campus data: ${esc(err?.message || err)}. Close this window and reload the page.</div>`;
    }
  }

  AC.CampusTools = {
    openModal,
    encodeShareCode,
    decodeShareCode,
    searchOfferings,
    getRoomIndex,
  };
})();
