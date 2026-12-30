// What Windows and Outlook call the time zones, and the names everyone else uses.
// From Unicode CLDR's windowsZones (the "001" row of each). "~" stands for " Standard Time".
export const WINDOWS_ZONES: Record<string, string> = Object.fromEntries(`
Afghanistan~=Asia/Kabul|Alaskan~=America/Anchorage|Alberta~=America/Edmonton|Aleutian~=America/Adak|Altai~=Asia/Barnaul|Arab~=Asia/Riyadh|Arabian~=Asi
a/Dubai|Arabic~=Asia/Baghdad|Argentina~=America/Buenos_Aires|Astrakhan~=Europe/Astrakhan|Atlantic~=America/Halifax|AUS Central~=Australia/Darwin|Aus C
entral W.~=Australia/Eucla|AUS Eastern~=Australia/Sydney|Azerbaijan~=Asia/Baku|Azores~=Atlantic/Azores|Bahia~=America/Bahia|Bangladesh~=Asia/Dhaka|Bel
arus~=Europe/Minsk|Bougainville~=Pacific/Bougainville|British Columbia~=America/Vancouver|Canada Central~=America/Regina|Cape Verde~=Atlantic/Cape_Ver
de|Caucasus~=Asia/Yerevan|Cen. Australia~=Australia/Adelaide|Central America~=America/Guatemala|Central~=America/Chicago|Central Asia~=Asia/Bishkek|Ce
ntral Brazilian~=America/Cuiaba|Central European~=Europe/Warsaw|Central Europe~=Europe/Budapest|Central Pacific~=Pacific/Guadalcanal|Central Standard 
Time (Mexico)=America/Mexico_City|Chatham Islands~=Pacific/Chatham|China~=Asia/Shanghai|Cuba~=America/Havana|Dateline~=Etc/GMT+12|E. Africa~=Africa/Na
irobi|Easter Island~=Pacific/Easter|Eastern~=America/New_York|Eastern Standard Time (Mexico)=America/Cancun|E. Australia~=Australia/Brisbane|E. Europe
~=Europe/Chisinau|Egypt~=Africa/Cairo|Ekaterinburg~=Asia/Yekaterinburg|E. South America~=America/Sao_Paulo|Fiji~=Pacific/Fiji|FLE~=Europe/Kiev|Georgia
n~=Asia/Tbilisi|GMT~=Europe/London|Greenland~=America/Godthab|Greenwich~=Atlantic/Reykjavik|GTB~=Europe/Bucharest|Haiti~=America/Port-au-Prince|Hawaii
an~=Pacific/Honolulu|India~=Asia/Calcutta|Iran~=Asia/Tehran|Israel~=Asia/Jerusalem|Jordan~=Asia/Amman|Kaliningrad~=Europe/Kaliningrad|Korea~=Asia/Seou
l|Libya~=Africa/Tripoli|Line Islands~=Pacific/Kiritimati|Lord Howe~=Australia/Lord_Howe|Magadan~=Asia/Magadan|Magallanes~=America/Punta_Arenas|Manitob
a~=America/Winnipeg|Marquesas~=Pacific/Marquesas|Mauritius~=Indian/Mauritius|Middle East~=Asia/Beirut|Montevideo~=America/Montevideo|Morocco~=Africa/C
asablanca|Mountain~=America/Denver|Mountain Standard Time (Mexico)=America/Mazatlan|Myanmar~=Asia/Rangoon|Namibia~=Africa/Windhoek|N. Central Asia~=As
ia/Novosibirsk|Nepal~=Asia/Katmandu|Newfoundland~=America/St_Johns|New Zealand~=Pacific/Auckland|Norfolk~=Pacific/Norfolk|North Asia~=Asia/Krasnoyarsk
|North Asia East~=Asia/Irkutsk|North Korea~=Asia/Pyongyang|Omsk~=Asia/Omsk|Pacific~=America/Los_Angeles|Pacific SA~=America/Santiago|Pacific Standard 
Time (Mexico)=America/Tijuana|Pakistan~=Asia/Karachi|Paraguay~=America/Asuncion|Qyzylorda~=Asia/Qyzylorda|Romance~=Europe/Paris|Russian~=Europe/Moscow
|Russia Time Zone 10=Asia/Srednekolymsk|Russia Time Zone 11=Asia/Kamchatka|Russia Time Zone 3=Europe/Samara|SA Eastern~=America/Cayenne|Saint Pierre~=
America/Miquelon|Sakhalin~=Asia/Sakhalin|Samoa~=Pacific/Apia|Sao Tome~=Africa/Sao_Tome|SA Pacific~=America/Bogota|Saratov~=Europe/Saratov|SA Western~=
America/La_Paz|SE Asia~=Asia/Bangkok|Singapore~=Asia/Singapore|South Africa~=Africa/Johannesburg|South Sudan~=Africa/Juba|Sri Lanka~=Asia/Colombo|Suda
n~=Africa/Khartoum|Syria~=Asia/Damascus|Taipei~=Asia/Taipei|Tasmania~=Australia/Hobart|Tocantins~=America/Araguaina|Tokyo~=Asia/Tokyo|Tomsk~=Asia/Toms
k|Tonga~=Pacific/Tongatapu|Transbaikal~=Asia/Chita|Turkey~=Europe/Istanbul|Turks And Caicos~=America/Grand_Turk|Ulaanbaatar~=Asia/Ulaanbaatar|US Easte
rn~=America/Indianapolis|US Mountain~=America/Phoenix|UTC-02=Etc/GMT+2|UTC-08=Etc/GMT+8|UTC-09=Etc/GMT+9|UTC-11=Etc/GMT+11|UTC+12=Etc/GMT-12|UTC+13=Et
c/GMT-13|UTC=Etc/UTC|Venezuela~=America/Caracas|Vladivostok~=Asia/Vladivostok|Volgograd~=Europe/Volgograd|W. Australia~=Australia/Perth|W. Central Afr
ica~=Africa/Lagos|West Asia~=Asia/Tashkent|West Bank~=Asia/Hebron|West Pacific~=Pacific/Port_Moresby|W. Europe~=Europe/Berlin|W. Mongolia~=Asia/Hovd|Y
akutsk~=Asia/Yakutsk|Yukon~=America/Whitehorse

`.replace(/\n/g, '').split('|').map((x) => x.replace('~', ' Standard Time').split('=')).map(([w, iana]) => [w!.toLowerCase(), iana!]))
