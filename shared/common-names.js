// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkelerin arama sozcukleri (SPEC-v49 E-10).
// Komitede yazilan oteki adlar: yaygin kisa adlar ve Model BM'deki resmi adlar; haritadaki ad uzun, kisaltilmis ya da farklidir ("Çin Halk
// Cumhuriyeti", "S. Sudan"). Yalniz kurulum ekraninin onerisi ve aramasi okur, hicbir yerde yazilmaz; ordunun kendiliginden bagi
// (party-country.js) degismez. Iki ulkeye uyan ad ("Kongo") yazilmaz.
const COMMON_NAMES = Object.freeze({
  USA: ['ABD', 'Amerika', 'Birleşik Devletler', 'USA', 'US', 'United States'],
  GBR: ['İngiltere', 'Britanya', 'Büyük Britanya', 'UK', 'Britain', 'Great Britain', 'United Kingdom of Great Britain and Northern Ireland'],
  CHN: ['Çin', 'ÇHC', 'PRC', "People's Republic of China"], RUS: ['Rusya Federasyonu', 'Russian Federation'], TWN: ['Tayvan'],
  FRA: ['Fransa Cumhuriyeti', 'French Republic'], DEU: ['Almanya Federal Cumhuriyeti', 'Federal Republic of Germany'], NLD: ['Holland', 'The Netherlands', 'Hollanda Krallığı', 'Kingdom of the Netherlands'],
  TUR: ['Türkiye Cumhuriyeti', 'Republic of Türkiye', 'Republic of Turkey'], GRC: ['Hellenic Republic'], CZE: ['Çekya', 'Czech Republic'], SVK: ['Slovak Cumhuriyeti', 'Slovak Republic'],
  BIH: ['Bosna', 'Bosna Hersek', 'Bosnia and Herzegovina'], MKD: ['Makedonya', 'Kuzey Makedonya Cumhuriyeti', 'Macedonia', 'Republic of North Macedonia'], MDA: ['Moldova Cumhuriyeti', 'Republic of Moldova'],
  VAT: ['Vatikan Şehir Devleti', 'Papalık Makamı', 'Holy See', 'Vatican City', 'Vatican City State'], KOS: ['Kosova Cumhuriyeti', 'Republic of Kosovo'],
  CYP: ['Kıbrıs', 'Güney Kıbrıs', 'GKRY', 'Güney Kıbrıs Rum Yönetimi', 'Republic of Cyprus'], CYN: ['KKTC', 'Kuzey Kıbrıs', 'TRNC', 'North Cyprus', 'Northern Cyprus', 'Turkish Republic of Northern Cyprus'],
  IRN: ['İran İslam Cumhuriyeti', 'Islamic Republic of Iran', 'Iran (Islamic Republic of)'], SYR: ['Suriye Arap Cumhuriyeti', 'Syrian Arab Republic'], IRQ: ['Irak Cumhuriyeti', 'Republic of Iraq'],
  ISR: ['İsrail Devleti', 'State of Israel'], PSX: ['Filistin Devleti', 'State of Palestine'], LBN: ['Lübnan Cumhuriyeti', 'Lebanese Republic'], JOR: ['Ürdün Haşimi Krallığı', 'Hashemite Kingdom of Jordan'],
  SAU: ['Suudi Arabistan Krallığı', 'KSA', 'Kingdom of Saudi Arabia'], ARE: ['BAE', 'UAE'], QAT: ['Katar Devleti', 'State of Qatar'], KWT: ['Kuveyt Devleti', 'State of Kuwait'], BHR: ['Kingdom of Bahrain'], YEM: ['Yemen Cumhuriyeti', 'Republic of Yemen'],
  EGY: ['Mısır Arap Cumhuriyeti', 'Arab Republic of Egypt'], LBY: ['Libya Devleti', 'State of Libya'], DZA: ["People's Democratic Republic of Algeria"], MAR: ['Fas Krallığı', 'Kingdom of Morocco'], SAH: ['Western Sahara'],
  PAK: ['Pakistan İslam Cumhuriyeti', 'Islamic Republic of Pakistan'], AFG: ['Afganistan İslam Cumhuriyeti', 'Islamic Republic of Afghanistan'], IND: ['Hindistan Cumhuriyeti', 'Republic of India'], BGD: ["People's Republic of Bangladesh"],
  AZE: ['Azerbaycan Cumhuriyeti', 'Republic of Azerbaijan'], ARM: ['Ermenistan Cumhuriyeti', 'Republic of Armenia'], KAZ: ['Kazakistan Cumhuriyeti', 'Republic of Kazakhstan'], KGZ: ['Kırgız Cumhuriyeti', 'Kyrgyz Republic'],
  KOR: ['Kore Cumhuriyeti', 'ROK', 'Republic of Korea'], PRK: ['Kore Demokratik Halk Cumhuriyeti', 'KDHC', 'DPRK', "Democratic People's Republic of Korea"],
  VNM: ['Viet Nam', 'Vietnam Sosyalist Cumhuriyeti', 'Socialist Republic of Viet Nam'], LAO: ['Laos Demokratik Halk Cumhuriyeti', 'Lao PDR', "Lao People's Democratic Republic"], MMR: ['Birmanya', 'Burma'],
  BRN: ['Brunei Darussalam'], TLS: ['Timor Leste', 'East Timor'], FSM: ['Mikronezya Federal Devletleri', 'Federated States of Micronesia', 'Micronesia (Federated States of)'], MHL: ['Marshall Islands'], SLB: ['Solomon Islands'],
  ZAF: ['Güney Afrika', 'Republic of South Africa'], COD: ['Kongo Demokratik Cumhuriyeti', 'KDC', 'DRC', 'DR Congo', 'Democratic Republic of the Congo'], COG: ['Kongo-Brazzaville', 'Congo-Brazzaville', 'Republic of the Congo', 'Republic of Congo'],
  CIV: ['Ivory Coast', 'Côte d\u2019Ivoire'], CAF: ['Central African Republic'], GNQ: ['Equatorial Guinea'], SDS: ['South Sudan'], SDN: ['The Sudan', 'Republic of the Sudan'], ETH: ['Federal Democratic Republic of Ethiopia'],
  NGA: ['Federal Republic of Nigeria'], TZA: ['Tanzanya Birleşik Cumhuriyeti', 'United Republic of Tanzania'], GMB: ['The Gambia'], SWZ: ['Svaziland', 'Swaziland', 'Kingdom of Eswatini'], CPV: ['Cape Verde', 'Republic of Cabo Verde'],
  VEN: ['Venezuela Bolivarcı Cumhuriyeti', 'Bolivarian Republic of Venezuela', 'Venezuela (Bolivarian Republic of)'], BOL: ['Bolivya Çokuluslu Devleti', 'Plurinational State of Bolivia', 'Bolivia (Plurinational State of)'],
  DOM: ['Dominican Republic'], ATG: ['Antigua and Barbuda'], KNA: ['Saint Kitts and Nevis'], VCT: ['Saint Vincent and the Grenadines', 'St. Vincent and the Grenadines'], LCA: ['St. Lucia'],
});
export const commonNames = (code) => COMMON_NAMES[code] || [];
