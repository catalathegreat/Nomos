// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gomulu para birimi listesi (docs/SPEC-v39.md 2.2).
// Kapsam: ISO 4217 List One'daki dolasimdaki ulusal ve bolgesel paralar + XDR (IMF kredisi kalemleri icin). Cikarilanlar: fon ve
// hesap birimleri (BOV, CHE, CHW, CLF, COU, MXV, USN, UYI, UYW, XUA, XSU, XBA-XBD), test ve "birim yok" kodlari (XTS, XXX), degerli
// metaller (XAU, XAG, XPD, XPT), dolasimdan cekilmis ya da fiilen kullanilmayan kodlar (ANG -> XCG, ZWL -> ZWG, SLL -> SLE, HRK ve
// BGN -> EUR, CUC, SVC). Liste tarihi CURRENCY_LIST_DATE.
// Baslangic kurlari (seed, "1 USD kac birim"): YALNIZ tek resmi kaynaktan, tek tarihte (FX_SEED). Kaynakta olmayan paranin seed'i
// yazilmaz (tahmin yok); istisna resmi sabit kur baglaridir (PEGS, karar K-E: bagli oldugu paranin kaynaktaki kuru x bag orani).
// Oyundaki kurlar komitenin kurgusudur; seed yalniz para komitede ilk kullanilinca bir kez kopyalanir.
// Saf modul: DOM, ag ve disk bilmez; bagimliligi yok. Sunucu dogrudan, istemci dinamik import() ile yukler.

export const CURRENCY_LIST_DATE = '2026-12-15';
export const FX_SEED_SOURCE = 'U.S. Treasury, Treasury Reporting Rates of Exchange';
export const FX_SEED_DATE = '2026-09-30';
export const FX_SEED = Object.freeze({ date: FX_SEED_DATE, source: FX_SEED_SOURCE });

// Secicide gruplar. 'intl' yalniz XDR icindir (ulke parasi degil).
export const CURRENCY_REGIONS = Object.freeze([
  { key: 'eu', label: 'Avrupa', labelEn: 'Europe' },
  { key: 'me', label: 'Orta Doğu', labelEn: 'Middle East' },
  { key: 'as', label: 'Asya', labelEn: 'Asia' },
  { key: 'af', label: 'Afrika', labelEn: 'Africa' },
  { key: 'am', label: 'Amerika', labelEn: 'Americas' },
  { key: 'oc', label: 'Okyanusya', labelEn: 'Oceania' },
  { key: 'intl', label: 'Uluslararası', labelEn: 'International' },
].map(Object.freeze));

// Kaynak: docs/denetim/v39-2026-12-15/fx-kaynak.txt (record_date 2026-09-30, effective_date 2026-09-30 satirlari). Ulke-para satiri ISO
// koduna eslendi: Euro Zone-Euro -> EUR; Cfa Franc (Benin, Burkina Faso, Cote D'Ivoire, Guinea Bissau, Mali, Niger, Senegal, Togo) ->
// XOF; Cfa Franc (Cameroon, CAR, Chad, Congo, Equatorial Guinea, Gabon) -> XAF; East Caribbean Dollar -> XCD; Zimbabwe-Gold -> ZWG;
// Curacao-Caribbean Guilder -> XCG; Cuba-Peso -> CUP (Chavito, CUC listede yok). Dolar kullanan ulkelerin "Dollar/Dolares 1.0"
// satirlari USD'dir (PAB icin ayri satir yok; PAB PEGS ile tohumlanir). Iki satirli ulkede (IRR, IQD, SSP, UGX, VES) 2026-09-30 satiri alindi.
const SEEDS = {
  USD: 1, AFN: 65.15, ALL: 80.75, DZD: 133.126, AOA: 913, XCD: 2.7, ARS: 1545, AMD: 360, AUD: 1.435, AZN: 1.7, BSD: 1, BHD: 0.377,
  BDT: 124, BBD: 2.02, BYN: 3.029, BZD: 2, XOF: 573.75, BMD: 1, BOB: 11.96, BAM: 1.722, BWP: 13.889, BRL: 5.205, BND: 1.277,
  BIF: 3443, KHR: 4051, XAF: 577.72, CAD: 1.418, CVE: 97.11, KYD: 0.82, CLP: 973.27, CNY: 6.705, COP: 3325, KMF: 433.4,
  CRC: 453.56, CUP: 24, XCG: 1.78, CZK: 20.981, CDF: 2303, DKK: 6.583, DJF: 177, DOP: 59.26, EGP: 51.89, ERN: 15, SZL: 16.393,
  ETB: 161.725, EUR: 0.881, FJD: 2.216, GMD: 72, GEL: 2.567, GHS: 11.69, GTQ: 7.635, GNF: 8795, GYD: 215, HTG: 130.404,
  HNL: 26.84, HKD: 7.846, HUF: 322.34, ISK: 120.33, INR: 95.83, IDR: 17865.69, IRR: 1374100, IQD: 1309.5, ILS: 3.074, JMD: 159,
  JPY: 157.09, JOD: 0.708, KZT: 439.98, KES: 129.53, KRW: 1355.01, KWD: 0.308, KGS: 87.449, LAK: 22336, LBP: 89500, LSL: 16.393,
  LRD: 171, LYD: 6.38, MGA: 4370, MWK: 1751, MYR: 4.074, MVR: 15.42, MRU: 39.99, MUR: 47.61, MXN: 18.134, MDL: 17.61, MNT: 3596,
  MAD: 9.668, MZN: 63.25, MMK: 3669.5, NAD: 16.393, NPR: 153.33, NZD: 1.771, NIO: 36.6, NGN: 1326.78, NOK: 9.59, OMR: 0.385,
  PKR: 276.9, PGK: 4.444, PYG: 5837.37, PEN: 3.44, PHP: 62.658, PLN: 3.846, QAR: 3.64, MKD: 54.05, RON: 4.648, RUB: 83.041,
  RWF: 1450, STN: 21.576, SAR: 3.75, RSD: 103.34, SCR: 13.777, SLE: 24.4, SGD: 1.277, SBD: 7.758, SOS: 568, ZAR: 16.393,
  SSP: 5700, LKR: 330.4, SDG: 4200, SRD: 37.388, SEK: 9.983, CHF: 0.835, SYP: 122, TWD: 31.864, TJS: 9.16, TZS: 2640,
  THB: 33.58, TOP: 2.322, TTD: 6.743, TND: 2.974, TRY: 49.001, TMT: 3.491, UGX: 3915, UAH: 44.665, AED: 3.673, GBP: 0.752,
  UYU: 40.27, UZS: 11820, VUV: 117.1, VES: 621.465, VND: 25959, WST: 2.665, YER: 528, ZMW: 19.535, ZWG: 25.337,
};

// SPEC-v39 karar K-E: resmi sabit kur baglari. Kaynakta kendi satiri olmayan bu paralar, bagli olduklari paranin ayni kaynaktaki
// kuruyla (oranla) tohumlanir; tahmin degildir. PAB: Panama'nin kaynaktaki satiri (Panama-Dolares 1.0) ve balboa ile ABD dolarinin
// 1:1 bagi. BTN: ngultrum Hindistan rupisine 1:1 bagli. FKP, GIP, SHP: Falkland, Cebelitarik ve Saint Helena sterlinleri Ingiliz
// sterlinine 1:1 bagli. KYD kaynakta kendi satiriyla vardir (0.82). Bag yalniz baslangic kurudur: oyunda her para Kriz Masasinin
// kararidir, bag kendiliginden yurumez (SPEC 12.2).
export const FX_PEG_SOURCE = 'Resmi sabit kur bağı (1:1) / Official fixed peg (1:1)';
export const PEGS = Object.freeze({
  PAB: Object.freeze({ to: 'USD', ratio: 1 }),
  BTN: Object.freeze({ to: 'INR', ratio: 1 }),
  FKP: Object.freeze({ to: 'GBP', ratio: 1 }),
  GIP: Object.freeze({ to: 'GBP', ratio: 1 }),
  SHP: Object.freeze({ to: 'GBP', ratio: 1 }),
});
const pegSeed = (code) => {
  const p = PEGS[code];
  if (!p) return null;
  const base = p.to === 'USD' ? 1 : SEEDS[p.to];
  return typeof base === 'number' ? Number((base * p.ratio).toPrecision(12)) : null;
};

// [kod, sayisal, kusurat, bolge, simge, ad TR, ad EN, ulkeler (ISO3, bosluklu), takma adlar ('|' ile; kucuk harf, aksansiz)]
// Ulke kodlari public/data/countries-50m.geojson'daki yazimla: ISO3 ('iso'); ISO3'u olmayan harita ulkesinde haritanin kodu ('code':
// NOR, FRA, KOS, CYN, IOA, ATC). Ayni ulkede birden cok para varsa ulkenin ilk sirada yazildigi para onerilir.
const ROWS = [
  ['AED', 784, 2, 'me', '', 'BAE dirhemi', 'UAE dirham', 'ARE', 'emirati dirham|bae dirhemi'],
  ['AFN', 971, 2, 'as', '', 'Afgan afganisi', 'Afghan afghani', 'AFG', 'afghani|afgani'],
  ['ALL', 8, 2, 'eu', '', 'Arnavut leki', 'Albanian lek', 'ALB', 'lek'],
  ['AMD', 51, 2, 'as', '֏', 'Ermeni dramı', 'Armenian dram', 'ARM', 'dram'],
  ['AOA', 973, 2, 'af', 'Kz', 'Angola kvanzası', 'Angolan kwanza', 'AGO', 'kwanza|kvanza'],
  ['ARS', 32, 2, 'am', 'AR$', 'Arjantin pesosu', 'Argentine peso', 'ARG', 'argentine peso'],
  ['AUD', 36, 2, 'oc', 'A$', 'Avustralya doları', 'Australian dollar', 'AUS KIR NRU TUV NFK HMD IOA ATC', 'aussie dollar'],
  ['AWG', 533, 2, 'am', 'Afl', 'Aruba florini', 'Aruban florin', 'ABW', 'florin|aruban guilder'],
  ['AZN', 944, 2, 'as', '₼', 'Azerbaycan manatı', 'Azerbaijani manat', 'AZE', 'azeri manat'],
  ['BAM', 977, 2, 'eu', 'KM', 'Bosna-Hersek değiştirilebilir markı', 'Bosnia and Herzegovina convertible mark', 'BIH', 'marka|konvertibilna marka|convertible mark'],
  ['BBD', 52, 2, 'am', 'Bds$', 'Barbados doları', 'Barbadian dollar', 'BRB', ''],
  ['BDT', 50, 2, 'as', '৳', 'Bangladeş takası', 'Bangladeshi taka', 'BGD', 'taka'],
  ['BHD', 48, 3, 'me', '', 'Bahreyn dinarı', 'Bahraini dinar', 'BHR', ''],
  ['BIF', 108, 0, 'af', 'FBu', 'Burundi frangı', 'Burundian franc', 'BDI', ''],
  ['BMD', 60, 2, 'am', '', 'Bermuda doları', 'Bermudian dollar', 'BMU', ''],
  ['BND', 96, 2, 'as', '', 'Brunei doları', 'Brunei dollar', 'BRN', ''],
  ['BOB', 68, 2, 'am', 'Bs', 'Bolivya bolivyanosu', 'Bolivian boliviano', 'BOL', 'boliviano'],
  ['BRL', 986, 2, 'am', 'R$', 'Brezilya reali', 'Brazilian real', 'BRA', 'real|reais'],
  ['BSD', 44, 2, 'am', 'B$', 'Bahama doları', 'Bahamian dollar', 'BHS', ''],
  ['BTN', 64, 2, 'as', 'Nu.', 'Butan ngultrumu', 'Bhutanese ngultrum', 'BTN', 'ngultrum'],
  ['BWP', 72, 2, 'af', 'P', 'Botsvana pulası', 'Botswana pula', 'BWA', 'pula'],
  ['BYN', 933, 2, 'eu', 'Br', 'Belarus rublesi', 'Belarusian ruble', 'BLR', 'belarusian rouble'],
  ['BZD', 84, 2, 'am', 'BZ$', 'Belize doları', 'Belize dollar', 'BLZ', ''],
  ['CAD', 124, 2, 'am', 'CA$', 'Kanada doları', 'Canadian dollar', 'CAN', 'loonie'],
  ['CDF', 976, 2, 'af', 'FC', 'Kongo frangı', 'Congolese franc', 'COD', ''],
  ['CHF', 756, 2, 'eu', '', 'İsviçre frangı', 'Swiss franc', 'CHE LIE', 'franken|swiss franc'],
  ['CLP', 152, 0, 'am', 'CL$', 'Şili pesosu', 'Chilean peso', 'CHL', ''],
  ['CNY', 156, 2, 'as', '¥', 'Çin yuanı', 'Chinese yuan', 'CHN', 'yuan|renminbi|rmb'],
  ['COP', 170, 2, 'am', 'COL$', 'Kolombiya pesosu', 'Colombian peso', 'COL', ''],
  ['CRC', 188, 2, 'am', '₡', 'Kosta Rika kolonu', 'Costa Rican colon', 'CRI', 'colon'],
  ['CUP', 192, 2, 'am', '$MN', 'Küba pesosu', 'Cuban peso', 'CUB', 'peso cubano'],
  ['CVE', 132, 2, 'af', 'Esc', 'Yeşil Burun eskudosu', 'Cape Verdean escudo', 'CPV', 'escudo'],
  ['CZK', 203, 2, 'eu', 'Kč', 'Çek korunası', 'Czech koruna', 'CZE', 'koruna|czech crown'],
  ['DJF', 262, 0, 'af', 'Fdj', 'Cibuti frangı', 'Djiboutian franc', 'DJI', ''],
  ['DKK', 208, 2, 'eu', '', 'Danimarka kronu', 'Danish krone', 'DNK FRO GRL', 'danish crown'],
  ['DOP', 214, 2, 'am', 'RD$', 'Dominik pesosu', 'Dominican peso', 'DOM', ''],
  ['DZD', 12, 2, 'af', 'DA', 'Cezayir dinarı', 'Algerian dinar', 'DZA', ''],
  ['EGP', 818, 2, 'me', 'E£', 'Mısır lirası', 'Egyptian pound', 'EGY', 'misir paundu|egyptian lira'],
  ['ERN', 232, 2, 'af', 'Nfk', 'Eritre nakfası', 'Eritrean nakfa', 'ERI', 'nakfa'],
  ['ETB', 230, 2, 'af', 'Br', 'Etiyopya birri', 'Ethiopian birr', 'ETH', 'birr'],
  ['EUR', 978, 2, 'eu', '€', 'Euro', 'Euro', 'AUT BEL BGR HRV CYP EST FIN FRA DEU GRC IRL ITA LVA LTU LUX MLT NLD PRT SVK SVN ESP AND MCO SMR VAT MNE KOS ALA BLM MAF SPM ATF', 'euro|avro|eur'],
  ['FJD', 242, 2, 'oc', 'FJ$', 'Fiji doları', 'Fijian dollar', 'FJI', ''],
  ['FKP', 238, 2, 'am', 'FK£', 'Falkland Adaları sterlini', 'Falkland Islands pound', 'FLK', ''],
  ['GBP', 826, 2, 'eu', '£', 'İngiliz sterlini', 'Pound sterling', 'GBR IMN JEY GGY SGS', 'sterlin|sterling|pound|ingiliz sterlini|british pound'],
  ['GEL', 981, 2, 'as', '₾', 'Gürcistan larisi', 'Georgian lari', 'GEO', 'lari'],
  ['GHS', 936, 2, 'af', '₵', 'Gana sedisi', 'Ghanaian cedi', 'GHA', 'cedi'],
  ['GIP', 292, 2, 'eu', '', 'Cebelitarık sterlini', 'Gibraltar pound', '', ''],
  ['GMD', 270, 2, 'af', 'D', 'Gambiya dalasisi', 'Gambian dalasi', 'GMB', 'dalasi'],
  ['GNF', 324, 0, 'af', 'FG', 'Gine frangı', 'Guinean franc', 'GIN', ''],
  ['GTQ', 320, 2, 'am', 'Q', 'Guatemala ketzali', 'Guatemalan quetzal', 'GTM', 'quetzal|ketzal'],
  ['GYD', 328, 2, 'am', 'G$', 'Guyana doları', 'Guyanese dollar', 'GUY', ''],
  ['HKD', 344, 2, 'as', 'HK$', 'Hong Kong doları', 'Hong Kong dollar', 'HKG', ''],
  ['HNL', 340, 2, 'am', '', 'Honduras lempirası', 'Honduran lempira', 'HND', 'lempira'],
  ['HTG', 332, 2, 'am', '', 'Haiti gurdu', 'Haitian gourde', 'HTI', 'gourde|gurd'],
  ['HUF', 348, 2, 'eu', 'Ft', 'Macar forinti', 'Hungarian forint', 'HUN', 'forint'],
  ['IDR', 360, 2, 'as', 'Rp', 'Endonezya rupisi', 'Indonesian rupiah', 'IDN', 'rupiah'],
  ['ILS', 376, 2, 'me', '₪', 'İsrail şekeli', 'Israeli new shekel', 'ISR PSE', 'shekel|sekel|new shekel|nis'],
  ['INR', 356, 2, 'as', '₹', 'Hindistan rupisi', 'Indian rupee', 'IND BTN', 'hint rupisi'],
  ['IQD', 368, 3, 'me', '', 'Irak dinarı', 'Iraqi dinar', 'IRQ', ''],
  ['IRR', 364, 2, 'me', '', 'İran riyali', 'Iranian rial', 'IRN', 'toman'],
  ['ISK', 352, 0, 'eu', '', 'İzlanda kronu', 'Icelandic krona', 'ISL', 'icelandic crown'],
  ['JMD', 388, 2, 'am', 'J$', 'Jamaika doları', 'Jamaican dollar', 'JAM', ''],
  ['JOD', 400, 3, 'me', '', 'Ürdün dinarı', 'Jordanian dinar', 'JOR PSE', ''],
  ['JPY', 392, 0, 'as', '¥', 'Japon yeni', 'Japanese yen', 'JPN', 'yen'],
  ['KES', 404, 2, 'af', 'KSh', 'Kenya şilini', 'Kenyan shilling', 'KEN', ''],
  ['KGS', 417, 2, 'as', '', 'Kırgız somu', 'Kyrgyzstani som', 'KGZ', ''],
  ['KHR', 116, 2, 'as', '៛', 'Kamboçya rieli', 'Cambodian riel', 'KHM', 'riel'],
  ['KMF', 174, 0, 'af', 'CF', 'Komor frangı', 'Comorian franc', 'COM', ''],
  ['KPW', 408, 2, 'as', '', 'Kuzey Kore wonu', 'North Korean won', 'PRK', ''],
  ['KRW', 410, 0, 'as', '₩', 'Güney Kore wonu', 'South Korean won', 'KOR', 'won'],
  ['KWD', 414, 3, 'me', '', 'Kuveyt dinarı', 'Kuwaiti dinar', 'KWT', ''],
  ['KYD', 136, 2, 'am', 'CI$', 'Cayman Adaları doları', 'Cayman Islands dollar', 'CYM', ''],
  ['KZT', 398, 2, 'as', '₸', 'Kazak tengesi', 'Kazakhstani tenge', 'KAZ', 'tenge'],
  ['LAK', 418, 2, 'as', '₭', 'Laos kipi', 'Lao kip', 'LAO', 'kip'],
  ['LBP', 422, 2, 'me', 'L£', 'Lübnan lirası', 'Lebanese pound', 'LBN', 'lebanese lira'],
  ['LKR', 144, 2, 'as', '', 'Sri Lanka rupisi', 'Sri Lankan rupee', 'LKA', ''],
  ['LRD', 430, 2, 'af', 'L$', 'Liberya doları', 'Liberian dollar', 'LBR', ''],
  ['LSL', 426, 2, 'af', '', 'Lesotho lotisi', 'Lesotho loti', 'LSO', 'loti|maloti'],
  ['LYD', 434, 3, 'af', 'LD', 'Libya dinarı', 'Libyan dinar', 'LBY', ''],
  ['MAD', 504, 2, 'af', '', 'Fas dirhemi', 'Moroccan dirham', 'MAR ESH', ''],
  ['MDL', 498, 2, 'eu', '', 'Moldova leyi', 'Moldovan leu', 'MDA', ''],
  ['MGA', 969, 2, 'af', 'Ar', 'Madagaskar ariarisi', 'Malagasy ariary', 'MDG', 'ariary|ariari'],
  ['MKD', 807, 2, 'eu', '', 'Makedon dinarı', 'Macedonian denar', 'MKD', 'denar'],
  ['MMK', 104, 2, 'as', '', 'Myanmar kyatı', 'Myanmar kyat', 'MMR', 'kyat'],
  ['MNT', 496, 2, 'as', '₮', 'Moğol tugriki', 'Mongolian tugrik', 'MNG', 'tugrik|togrog|tugrug'],
  ['MOP', 446, 2, 'as', 'MOP$', 'Makao patakası', 'Macanese pataca', 'MAC', 'pataca'],
  ['MRU', 929, 2, 'af', 'UM', 'Moritanya ugiyası', 'Mauritanian ouguiya', 'MRT', 'ouguiya|ugiya'],
  ['MUR', 480, 2, 'af', '', 'Mauritius rupisi', 'Mauritian rupee', 'MUS', ''],
  ['MVR', 462, 2, 'as', 'Rf', 'Maldiv rufiyası', 'Maldivian rufiyaa', 'MDV', 'rufiyaa|rufiya'],
  ['MWK', 454, 2, 'af', '', 'Malavi kvaçası', 'Malawian kwacha', 'MWI', ''],
  ['MXN', 484, 2, 'am', 'MX$', 'Meksika pesosu', 'Mexican peso', 'MEX', ''],
  ['MYR', 458, 2, 'as', 'RM', 'Malezya ringgiti', 'Malaysian ringgit', 'MYS', 'ringgit'],
  ['MZN', 943, 2, 'af', 'MT', 'Mozambik metikali', 'Mozambican metical', 'MOZ', 'metical|metikal'],
  ['NAD', 516, 2, 'af', 'N$', 'Namibya doları', 'Namibian dollar', 'NAM', ''],
  ['NGN', 566, 2, 'af', '₦', 'Nijerya nairası', 'Nigerian naira', 'NGA', 'naira'],
  ['NIO', 558, 2, 'am', 'C$', 'Nikaragua kordobası', 'Nicaraguan cordoba', 'NIC', 'cordoba|kordoba'],
  ['NOK', 578, 2, 'eu', '', 'Norveç kronu', 'Norwegian krone', 'NOR', 'norwegian crown'],
  ['NPR', 524, 2, 'as', '', 'Nepal rupisi', 'Nepalese rupee', 'NPL', ''],
  ['NZD', 554, 2, 'oc', 'NZ$', 'Yeni Zelanda doları', 'New Zealand dollar', 'NZL COK NIU PCN', 'kiwi dollar'],
  ['OMR', 512, 3, 'me', '', 'Umman riyali', 'Omani rial', 'OMN', ''],
  ['PAB', 590, 2, 'am', 'B/.', 'Panama balboası', 'Panamanian balboa', 'PAN', 'balboa'],
  ['PEN', 604, 2, 'am', 'S/', 'Peru solü', 'Peruvian sol', 'PER', 'sol|nuevo sol'],
  ['PGK', 598, 2, 'oc', '', 'Papua Yeni Gine kinası', 'Papua New Guinean kina', 'PNG', 'kina'],
  ['PHP', 608, 2, 'as', '₱', 'Filipin pesosu', 'Philippine peso', 'PHL', 'piso'],
  ['PKR', 586, 2, 'as', '', 'Pakistan rupisi', 'Pakistani rupee', 'PAK', ''],
  ['PLN', 985, 2, 'eu', 'zł', 'Polonya zlotisi', 'Polish zloty', 'POL', 'zloty|zloti'],
  ['PYG', 600, 0, 'am', '₲', 'Paraguay guaranisi', 'Paraguayan guarani', 'PRY', 'guarani'],
  ['QAR', 634, 2, 'me', '', 'Katar riyali', 'Qatari riyal', 'QAT', ''],
  ['RON', 946, 2, 'eu', 'lei', 'Rumen leyi', 'Romanian leu', 'ROU', ''],
  ['RSD', 941, 2, 'eu', '', 'Sırp dinarı', 'Serbian dinar', 'SRB', ''],
  ['RUB', 643, 2, 'eu', '₽', 'Rus rublesi', 'Russian ruble', 'RUS', 'ruble|rouble|rubl'],
  ['RWF', 646, 0, 'af', 'FRw', 'Ruanda frangı', 'Rwandan franc', 'RWA', ''],
  ['SAR', 682, 2, 'me', '', 'Suudi riyali', 'Saudi riyal', 'SAU', ''],
  ['SBD', 90, 2, 'oc', 'SI$', 'Solomon Adaları doları', 'Solomon Islands dollar', 'SLB', ''],
  ['SCR', 690, 2, 'af', '', 'Seyşeller rupisi', 'Seychellois rupee', 'SYC', ''],
  ['SDG', 938, 2, 'af', '', 'Sudan lirası', 'Sudanese pound', 'SDN', ''],
  ['SEK', 752, 2, 'eu', '', 'İsveç kronu', 'Swedish krona', 'SWE', 'swedish crown'],
  ['SGD', 702, 2, 'as', 'S$', 'Singapur doları', 'Singapore dollar', 'SGP', ''],
  ['SHP', 654, 2, 'af', '', 'Saint Helena sterlini', 'Saint Helena pound', 'SHN', ''],
  ['SLE', 925, 2, 'af', 'Le', 'Sierra Leone leonesi', 'Sierra Leonean leone', 'SLE', 'leone'],
  ['SOS', 706, 2, 'af', '', 'Somali şilini', 'Somali shilling', 'SOM', ''],
  ['SRD', 968, 2, 'am', '', 'Surinam doları', 'Surinamese dollar', 'SUR', ''],
  ['SSP', 728, 2, 'af', '', 'Güney Sudan lirası', 'South Sudanese pound', 'SSD', ''],
  ['STN', 930, 2, 'af', 'Db', 'São Tomé ve Príncipe dobrası', 'Sao Tome and Principe dobra', 'STP', 'dobra'],
  ['SYP', 760, 2, 'me', '', 'Suriye lirası', 'Syrian pound', 'SYR', 'syrian lira'],
  ['SZL', 748, 2, 'af', '', 'Esvatini lilangenisi', 'Swazi lilangeni', 'SWZ', 'lilangeni|emalangeni'],
  ['THB', 764, 2, 'as', '฿', 'Tayland bahtı', 'Thai baht', 'THA', 'baht'],
  ['TJS', 972, 2, 'as', '', 'Tacik somonisi', 'Tajikistani somoni', 'TJK', 'somoni'],
  ['TMT', 934, 2, 'as', '', 'Türkmen manatı', 'Turkmenistani manat', 'TKM', ''],
  ['TND', 788, 3, 'af', 'DT', 'Tunus dinarı', 'Tunisian dinar', 'TUN', ''],
  ['TOP', 776, 2, 'oc', 'T$', 'Tonga paangası', 'Tongan paanga', 'TON', 'paanga'],
  ['TRY', 949, 2, 'me', '₺', 'Türk lirası', 'Turkish lira', 'TUR CYN', 'lira|tl|ytl|yeni turk lirasi'],
  ['TTD', 780, 2, 'am', 'TT$', 'Trinidad ve Tobago doları', 'Trinidad and Tobago dollar', 'TTO', ''],
  ['TWD', 901, 2, 'as', 'NT$', 'Yeni Tayvan doları', 'New Taiwan dollar', 'TWN', 'taiwan dollar|tayvan dolari'],
  ['TZS', 834, 2, 'af', 'TSh', 'Tanzanya şilini', 'Tanzanian shilling', 'TZA', ''],
  ['UAH', 980, 2, 'eu', '₴', 'Ukrayna grivnası', 'Ukrainian hryvnia', 'UKR', 'hryvnia|grivna|hryvna'],
  ['UGX', 800, 0, 'af', 'USh', 'Uganda şilini', 'Ugandan shilling', 'UGA', ''],
  ['USD', 840, 2, 'am', '$', 'ABD doları', 'US dollar', 'USA ECU SLV PAN TLS FSM MHL PLW PRI GUM ASM MNP VIR VGB TCA IOT ZWE', 'dolar|dollar|us dollar|abd dolari|amerikan dolari|us$'],
  ['UYU', 858, 2, 'am', '$U', 'Uruguay pesosu', 'Uruguayan peso', 'URY', ''],
  ['UZS', 860, 2, 'as', '', 'Özbek somu', 'Uzbekistani som', 'UZB', ''],
  ['VES', 928, 2, 'am', 'Bs.S', 'Venezuela egemen bolivarı', 'Venezuelan bolivar soberano', 'VEN', 'bolivar|bolivar soberano'],
  ['VED', 926, 2, 'am', 'Bs.D', 'Venezuela dijital bolivarı', 'Venezuelan digital bolivar', 'VEN', 'bolivar digital'],
  ['VND', 704, 0, 'as', '₫', 'Vietnam dongu', 'Vietnamese dong', 'VNM', 'dong'],
  ['VUV', 548, 0, 'oc', 'VT', 'Vanuatu vatusu', 'Vanuatu vatu', 'VUT', 'vatu'],
  ['WST', 882, 2, 'oc', 'WS$', 'Samoa talası', 'Samoan tala', 'WSM', 'tala'],
  ['XAF', 950, 0, 'af', 'FCFA', 'Orta Afrika CFA frangı', 'Central African CFA franc', 'CMR CAF TCD COG GNQ GAB', 'beac franc|franc cfa beac'],
  ['XCD', 951, 2, 'am', 'EC$', 'Doğu Karayip doları', 'East Caribbean dollar', 'ATG DMA GRD KNA LCA VCT AIA MSR', ''],
  ['XCG', 532, 2, 'am', 'Cg', 'Karayip guldeni', 'Caribbean guilder', 'CUW SXM', 'caribbean gulden|antillean guilder|antil guldeni'],
  ['XDR', 960, 2, 'intl', 'SDR', 'IMF özel çekme hakkı (SDR)', 'IMF special drawing right (SDR)', '', 'sdr|special drawing right|ozel cekme hakki'],
  ['XOF', 952, 0, 'af', 'CFA', 'Batı Afrika CFA frangı', 'West African CFA franc', 'BEN BFA CIV GNB MLI NER SEN TGO', 'bceao franc|franc cfa bceao'],
  ['XPF', 953, 0, 'oc', '', 'CFP frangı', 'CFP franc', 'PYF NCL WLF', 'franc pacifique'],
  ['YER', 886, 2, 'me', '', 'Yemen riyali', 'Yemeni rial', 'YEM', ''],
  ['ZAR', 710, 2, 'af', 'R', 'Güney Afrika randı', 'South African rand', 'ZAF LSO NAM', 'rand'],
  ['ZMW', 967, 2, 'af', '', 'Zambiya kvaçası', 'Zambian kwacha', 'ZMB', ''],
  ['ZWG', 924, 2, 'af', 'ZiG', 'Zimbabve altını (ZiG)', 'Zimbabwe Gold (ZiG)', 'ZWE', 'zig|zimbabwe gold'],
];

// Turkce harften bagimsiz katlama (public/js/countries-capitals.js foldText ile ayni kural): "Irak" = "ırak", "güney" = "guney"
export function foldText(s) {
  return String(s || '')
    .replace(/[İIı]/g, 'i')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ')
    .trim();
}

const split = (s, sep) => (s ? s.split(sep).map((x) => x.trim()).filter(Boolean) : []);

export const CURRENCIES = Object.freeze(ROWS.map(([code, num, minor, region, symbol, name, nameEn, countries, alias]) => {
  const rec = { code, num, name, nameEn, minor, countries: Object.freeze(split(countries, ' ')), region, alias: Object.freeze(split(alias, '|')) };
  if (symbol) rec.symbol = symbol;
  if (Object.prototype.hasOwnProperty.call(SEEDS, code)) rec.seed = SEEDS[code];
  else if (pegSeed(code) !== null) { rec.seed = pegSeed(code); rec.peg = PEGS[code]; }
  return Object.freeze(rec);
}));

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));
const BY_NUM = new Map(CURRENCIES.map((c) => [c.num, c]));

// Gomulu kayit ya da null. Yalniz tam eslesen kod (3 buyuk harf); 'try' ya da ' TRY' kod sayilmaz (SPEC 2.1).
export function currencyByCode(code) {
  return typeof code === 'string' ? BY_CODE.get(code) || null : null;
}
export const isCurrencyCode = (code) => !!currencyByCode(code);

// Harita kodunun ISO3 karsiligi (countries-50m.geojson'da 'code' ile 'iso' ayri olan ulkeler)
const MAP_CODE_ISO = Object.freeze({ SDS: 'SSD', SAH: 'ESH', PSX: 'PSE', ALD: 'ALA' });

// Ulkenin parasi (oneriler): ulkenin ilk sirada yazildigi para once, sonra listedeki sira. Doner: kayit dizisi (bos olabilir).
export function currenciesOfCountry(iso3) {
  if (typeof iso3 !== 'string' || !iso3) return [];
  const code = MAP_CODE_ISO[iso3] || iso3;
  const hits = CURRENCIES.filter((c) => c.countries.includes(code) || (code !== iso3 && c.countries.includes(iso3)));
  return hits.map((c, i) => [c, c.countries[0] === code ? 0 : 1, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
}

// Simge -> kod: yalniz tek paraya ait simge (¥, kr, Rs gibi ortak simgeler eslesmez)
const SYMBOLS = (() => {
  const m = new Map();
  for (const c of CURRENCIES) {
    if (!c.symbol) continue;
    m.set(c.symbol, m.has(c.symbol) ? null : c.code);
  }
  return m;
})();
// Katlanmis ad ve takma ad -> kod (birden cok paraya giden ad null)
const NAMES = (() => {
  const m = new Map();
  const add = (k, code) => { if (!k) return; if (m.has(k) && m.get(k) !== code) m.set(k, null); else m.set(k, code); };
  for (const c of CURRENCIES) {
    add(foldText(c.name), c.code);
    add(foldText(c.nameEn), c.code);
    for (const a of c.alias) add(foldText(a), c.code);
  }
  return m;
})();

// Serbest metinden kod (Excel ve eski ad eslemesi, SPEC 8): sira tam kod, sayisal kod, tek anlamli simge, ad ya da takma ad. Birden cok
// paraya giden ya da taninmayan metin null. Kod buyuk/kucuk harf duyarsiz okunur ("usd" -> USD).
export function matchCurrencyName(text) {
  if (typeof text !== 'string') return null;
  const raw = text.trim();
  if (!raw || raw.length > 80) return null;
  const up = raw.toUpperCase();
  if (/^[A-Z]{3}$/.test(up) && BY_CODE.has(up)) return up;
  if (/^\d{1,3}$/.test(raw)) { const c = BY_NUM.get(Number(raw)); return c ? c.code : null; }
  if (SYMBOLS.has(raw)) return SYMBOLS.get(raw);
  const k = foldText(raw);
  if (NAMES.has(k)) return NAMES.get(k);
  return null;
}

// Arama (secici): kod, TR/EN ad, simge, takma ad, ulke adi. opts: { lang: 'tr'|'en', ownerIso3, countryName(iso3) -> ad dizisi ya da
// metin (istemci haritanin TR/EN ulke adlarini verir; verilmezse ulke adiyla arama yapilmaz), limit }. Bos sorguda sahip ulkenin
// parasi once, sonra listedeki sira. Doner: kayit dizisi, en iyi eslesme basta (esit puanda sahip ulkenin parasi, sonra liste sirasi).
export function searchCurrencies(q, { lang = 'tr', ownerIso3 = '', countryName = null, limit = 0 } = {}) {
  const own = new Set(currenciesOfCountry(ownerIso3).map((c) => c.code));
  const query = typeof q === 'string' ? q.trim() : '';
  const fq = foldText(query);
  const scored = [];
  CURRENCIES.forEach((c, i) => {
    let s = 0;
    if (!fq) s = 1;
    else {
      const names = lang === 'en' ? [c.nameEn, c.name] : [c.name, c.nameEn];
      const fnames = names.map(foldText);
      if (query.toUpperCase() === c.code) s = 100;
      else if (c.symbol && query === c.symbol) s = 95;
      else if (c.alias.some((a) => foldText(a) === fq)) s = 90;
      else if (fnames.some((n) => n === fq)) s = 88;
      else if (fnames[0].startsWith(fq)) s = 80;
      else if (fnames[1].startsWith(fq)) s = 78;
      else if (fnames.some((n) => n.split(/[\s()-]+/).some((w) => w.startsWith(fq)))) s = 70;
      else if (c.alias.some((a) => foldText(a).startsWith(fq))) s = 65;
      else if (fq.length >= 2 && typeof countryName === 'function'
        && c.countries.some((iso) => {
          const v = countryName(iso);
          return (Array.isArray(v) ? v : [v]).some((n) => typeof n === 'string' && foldText(n).startsWith(fq));
        })) s = 60;
      else if (fq.length >= 3 && fnames.some((n) => n.includes(fq))) s = 50;
      else if (fq.length >= 2 && c.code.toLowerCase().startsWith(fq)) s = 45;
    }
    if (s) scored.push([c, s + (own.has(c.code) ? 0.5 : 0), i]);
  });
  scored.sort((a, b) => b[1] - a[1] || a[2] - b[2]);
  const out = scored.map((x) => x[0]);
  return limit > 0 ? out.slice(0, limit) : out;
}

// Baslangic kuru (1 USD kac birim) ya da null (kaynakta yok). USD 1.
export function seedRate(code) {
  if (code === 'USD') return 1;
  const c = currencyByCode(code);
  return c && typeof c.seed === 'number' ? c.seed : null;
}
