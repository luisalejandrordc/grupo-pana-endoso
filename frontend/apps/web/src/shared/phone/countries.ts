export interface Country {
  /** ISO 3166-1 alpha-2. Identifies the country; several can share a calling code. */
  iso: string;
  /** The calling code, digits only, without the "+". */
  dial: string;
  /** The name in Spanish, as people look for it. */
  name: string;
}

/** Peru: where Grupo Pana works, and the country every phone starts on. */
export const DEFAULT_COUNTRY_ISO = "PE";

/**
 * Every country and territory with a calling code (E.164), grouped by code. Where several share one (+1, +7, +44…)
 * the main one comes first: it is the one a stored number is shown with, since the number itself does not say which.
 */
const RAW: [iso: string, dial: string, name: string][] = [
  // North America and the Caribbean (+1)
  ["US", "1", "Estados Unidos"],
  ["CA", "1", "Canadá"],
  ["AG", "1", "Antigua y Barbuda"],
  ["AI", "1", "Anguila"],
  ["AS", "1", "Samoa Estadounidense"],
  ["BB", "1", "Barbados"],
  ["BM", "1", "Bermudas"],
  ["BS", "1", "Bahamas"],
  ["DM", "1", "Dominica"],
  ["DO", "1", "República Dominicana"],
  ["GD", "1", "Granada"],
  ["GU", "1", "Guam"],
  ["JM", "1", "Jamaica"],
  ["KN", "1", "San Cristóbal y Nieves"],
  ["KY", "1", "Islas Caimán"],
  ["LC", "1", "Santa Lucía"],
  ["MP", "1", "Islas Marianas del Norte"],
  ["MS", "1", "Montserrat"],
  ["PR", "1", "Puerto Rico"],
  ["SX", "1", "Sint Maarten"],
  ["TC", "1", "Islas Turcas y Caicos"],
  ["TT", "1", "Trinidad y Tobago"],
  ["VC", "1", "San Vicente y las Granadinas"],
  ["VG", "1", "Islas Vírgenes Británicas"],
  ["VI", "1", "Islas Vírgenes de EE. UU."],
  // Russia and Kazakhstan (+7)
  ["RU", "7", "Rusia"],
  ["KZ", "7", "Kazajistán"],
  // Africa
  ["EG", "20", "Egipto"],
  ["SS", "211", "Sudán del Sur"],
  ["MA", "212", "Marruecos"],
  ["EH", "212", "Sáhara Occidental"],
  ["DZ", "213", "Argelia"],
  ["TN", "216", "Túnez"],
  ["LY", "218", "Libia"],
  ["GM", "220", "Gambia"],
  ["SN", "221", "Senegal"],
  ["MR", "222", "Mauritania"],
  ["ML", "223", "Malí"],
  ["GN", "224", "Guinea"],
  ["CI", "225", "Costa de Marfil"],
  ["BF", "226", "Burkina Faso"],
  ["NE", "227", "Níger"],
  ["TG", "228", "Togo"],
  ["BJ", "229", "Benín"],
  ["MU", "230", "Mauricio"],
  ["LR", "231", "Liberia"],
  ["SL", "232", "Sierra Leona"],
  ["GH", "233", "Ghana"],
  ["NG", "234", "Nigeria"],
  ["TD", "235", "Chad"],
  ["CF", "236", "República Centroafricana"],
  ["CM", "237", "Camerún"],
  ["CV", "238", "Cabo Verde"],
  ["ST", "239", "Santo Tomé y Príncipe"],
  ["GQ", "240", "Guinea Ecuatorial"],
  ["GA", "241", "Gabón"],
  ["CG", "242", "República del Congo"],
  ["CD", "243", "República Democrática del Congo"],
  ["AO", "244", "Angola"],
  ["GW", "245", "Guinea-Bisáu"],
  ["IO", "246", "Territorio Británico del Océano Índico"],
  ["SC", "248", "Seychelles"],
  ["SD", "249", "Sudán"],
  ["RW", "250", "Ruanda"],
  ["ET", "251", "Etiopía"],
  ["SO", "252", "Somalia"],
  ["DJ", "253", "Yibuti"],
  ["KE", "254", "Kenia"],
  ["TZ", "255", "Tanzania"],
  ["UG", "256", "Uganda"],
  ["BI", "257", "Burundi"],
  ["MZ", "258", "Mozambique"],
  ["ZM", "260", "Zambia"],
  ["MG", "261", "Madagascar"],
  ["RE", "262", "Reunión"],
  ["YT", "262", "Mayotte"],
  ["ZW", "263", "Zimbabue"],
  ["NA", "264", "Namibia"],
  ["MW", "265", "Malaui"],
  ["LS", "266", "Lesoto"],
  ["BW", "267", "Botsuana"],
  ["SZ", "268", "Esuatini"],
  ["KM", "269", "Comoras"],
  ["ZA", "27", "Sudáfrica"],
  ["SH", "290", "Santa Elena"],
  ["ER", "291", "Eritrea"],
  ["AW", "297", "Aruba"],
  ["FO", "298", "Islas Feroe"],
  ["GL", "299", "Groenlandia"],
  // Europe
  ["GR", "30", "Grecia"],
  ["NL", "31", "Países Bajos"],
  ["BE", "32", "Bélgica"],
  ["FR", "33", "Francia"],
  ["ES", "34", "España"],
  ["GI", "350", "Gibraltar"],
  ["PT", "351", "Portugal"],
  ["LU", "352", "Luxemburgo"],
  ["IE", "353", "Irlanda"],
  ["IS", "354", "Islandia"],
  ["AL", "355", "Albania"],
  ["MT", "356", "Malta"],
  ["CY", "357", "Chipre"],
  ["FI", "358", "Finlandia"],
  ["AX", "358", "Islas Åland"],
  ["BG", "359", "Bulgaria"],
  ["HU", "36", "Hungría"],
  ["LT", "370", "Lituania"],
  ["LV", "371", "Letonia"],
  ["EE", "372", "Estonia"],
  ["MD", "373", "Moldavia"],
  ["AM", "374", "Armenia"],
  ["BY", "375", "Bielorrusia"],
  ["AD", "376", "Andorra"],
  ["MC", "377", "Mónaco"],
  ["SM", "378", "San Marino"],
  ["UA", "380", "Ucrania"],
  ["RS", "381", "Serbia"],
  ["ME", "382", "Montenegro"],
  ["XK", "383", "Kosovo"],
  ["HR", "385", "Croacia"],
  ["SI", "386", "Eslovenia"],
  ["BA", "387", "Bosnia y Herzegovina"],
  ["MK", "389", "Macedonia del Norte"],
  ["IT", "39", "Italia"],
  ["VA", "39", "Ciudad del Vaticano"],
  ["RO", "40", "Rumanía"],
  ["CH", "41", "Suiza"],
  ["CZ", "420", "Chequia"],
  ["SK", "421", "Eslovaquia"],
  ["LI", "423", "Liechtenstein"],
  ["AT", "43", "Austria"],
  ["GB", "44", "Reino Unido"],
  ["GG", "44", "Guernsey"],
  ["JE", "44", "Jersey"],
  ["IM", "44", "Isla de Man"],
  ["DK", "45", "Dinamarca"],
  ["SE", "46", "Suecia"],
  ["NO", "47", "Noruega"],
  ["SJ", "47", "Svalbard y Jan Mayen"],
  ["PL", "48", "Polonia"],
  ["DE", "49", "Alemania"],
  // Central and South America
  ["FK", "500", "Islas Malvinas"],
  ["GS", "500", "Georgia del Sur e Islas Sandwich del Sur"],
  ["BZ", "501", "Belice"],
  ["GT", "502", "Guatemala"],
  ["SV", "503", "El Salvador"],
  ["HN", "504", "Honduras"],
  ["NI", "505", "Nicaragua"],
  ["CR", "506", "Costa Rica"],
  ["PA", "507", "Panamá"],
  ["PM", "508", "San Pedro y Miquelón"],
  ["HT", "509", "Haití"],
  ["PE", "51", "Perú"],
  ["MX", "52", "México"],
  ["CU", "53", "Cuba"],
  ["AR", "54", "Argentina"],
  ["BR", "55", "Brasil"],
  ["CL", "56", "Chile"],
  ["CO", "57", "Colombia"],
  ["VE", "58", "Venezuela"],
  ["GP", "590", "Guadalupe"],
  ["BL", "590", "San Bartolomé"],
  ["MF", "590", "San Martín"],
  ["BO", "591", "Bolivia"],
  ["GY", "592", "Guyana"],
  ["EC", "593", "Ecuador"],
  ["GF", "594", "Guayana Francesa"],
  ["PY", "595", "Paraguay"],
  ["MQ", "596", "Martinica"],
  ["SR", "597", "Surinam"],
  ["UY", "598", "Uruguay"],
  ["CW", "599", "Curazao"],
  ["BQ", "599", "Bonaire, San Eustaquio y Saba"],
  // Southeast Asia and Oceania
  ["MY", "60", "Malasia"],
  ["AU", "61", "Australia"],
  ["CX", "61", "Isla de Navidad"],
  ["CC", "61", "Islas Cocos"],
  ["ID", "62", "Indonesia"],
  ["PH", "63", "Filipinas"],
  ["NZ", "64", "Nueva Zelanda"],
  ["PN", "64", "Islas Pitcairn"],
  ["SG", "65", "Singapur"],
  ["TH", "66", "Tailandia"],
  ["TL", "670", "Timor Oriental"],
  ["NF", "672", "Isla Norfolk"],
  ["AQ", "672", "Antártida"],
  ["BN", "673", "Brunéi"],
  ["NR", "674", "Nauru"],
  ["PG", "675", "Papúa Nueva Guinea"],
  ["TO", "676", "Tonga"],
  ["SB", "677", "Islas Salomón"],
  ["VU", "678", "Vanuatu"],
  ["FJ", "679", "Fiyi"],
  ["PW", "680", "Palaos"],
  ["WF", "681", "Wallis y Futuna"],
  ["CK", "682", "Islas Cook"],
  ["NU", "683", "Niue"],
  ["WS", "685", "Samoa"],
  ["KI", "686", "Kiribati"],
  ["NC", "687", "Nueva Caledonia"],
  ["TV", "688", "Tuvalu"],
  ["PF", "689", "Polinesia Francesa"],
  ["TK", "690", "Tokelau"],
  ["FM", "691", "Micronesia"],
  ["MH", "692", "Islas Marshall"],
  // East Asia
  ["JP", "81", "Japón"],
  ["KR", "82", "Corea del Sur"],
  ["VN", "84", "Vietnam"],
  ["KP", "850", "Corea del Norte"],
  ["HK", "852", "Hong Kong"],
  ["MO", "853", "Macao"],
  ["KH", "855", "Camboya"],
  ["LA", "856", "Laos"],
  ["CN", "86", "China"],
  ["BD", "880", "Bangladés"],
  ["TW", "886", "Taiwán"],
  // South and West Asia, Central Asia
  ["TR", "90", "Turquía"],
  ["IN", "91", "India"],
  ["PK", "92", "Pakistán"],
  ["AF", "93", "Afganistán"],
  ["LK", "94", "Sri Lanka"],
  ["MM", "95", "Myanmar"],
  ["MV", "960", "Maldivas"],
  ["LB", "961", "Líbano"],
  ["JO", "962", "Jordania"],
  ["SY", "963", "Siria"],
  ["IQ", "964", "Irak"],
  ["KW", "965", "Kuwait"],
  ["SA", "966", "Arabia Saudita"],
  ["YE", "967", "Yemen"],
  ["OM", "968", "Omán"],
  ["PS", "970", "Palestina"],
  ["AE", "971", "Emiratos Árabes Unidos"],
  ["IL", "972", "Israel"],
  ["BH", "973", "Baréin"],
  ["QA", "974", "Catar"],
  ["BT", "975", "Bután"],
  ["MN", "976", "Mongolia"],
  ["NP", "977", "Nepal"],
  ["IR", "98", "Irán"],
  ["TJ", "992", "Tayikistán"],
  ["TM", "993", "Turkmenistán"],
  ["AZ", "994", "Azerbaiyán"],
  ["GE", "995", "Georgia"],
  ["KG", "996", "Kirguistán"],
  ["UZ", "998", "Uzbekistán"],
];

const collator = new Intl.Collator("es", { sensitivity: "base" });

/** In the order of the select: by name, as people look for a country. */
export const COUNTRIES: Country[] = RAW.map(([iso, dial, name]) => ({
  iso,
  dial,
  name,
})).sort((a, b) => collator.compare(a.name, b.name));

const byIso = new Map(COUNTRIES.map((country) => [country.iso, country]));

// The first listed for a code is the main one (RAW is in that order, not the select's).
const byDial = new Map<string, Country>();
for (const [iso, dial] of RAW)
  if (!byDial.has(dial)) byDial.set(dial, byIso.get(iso)!);

export const countryByIso = (iso: string): Country | undefined =>
  byIso.get(iso);

/** A name as it is compared: without accents or capitals, so "peru" finds "Perú". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const byName = new Map(
  COUNTRIES.map((country) => [plain(country.name), country]),
);

/** The country with that name, however it is written (accents and capitals do not matter). */
export const countryByName = (name: string): Country | undefined =>
  byName.get(plain(name));

/** The main country of a calling code ("1" → Estados Unidos). */
export const countryByDial = (dial: string): Country | undefined =>
  byDial.get(dial);

/** The longest calling code a number can start with. */
export const MAX_DIAL_LENGTH = Math.max(...RAW.map(([, dial]) => dial.length));

export const DEFAULT_COUNTRY = byIso.get(DEFAULT_COUNTRY_ISO)!;
