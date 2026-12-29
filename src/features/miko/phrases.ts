import type { CoachingTone, MikoAnimationState, StudyLanguage } from '@/lib/contracts/entities';

export interface MikoPhraseContext {
  displayName?: string;
  language: StudyLanguage;
  coachingTone: CoachingTone;
  nextTaskTitle?: string;
}

const NATIVE_GREETINGS: Record<string, { text: string; romanized: string }> = {
  'hi-IN': {
    text: 'नमस्ते, कृपया शांत मन से इस अध्ययन लक्ष्य के साथ आगे बढ़ें।',
    romanized: 'Namaste, kripya shant man se is adhyayan lakshya ke saath aage badhein.',
  },
  'te-IN': {
    text: 'దయచేసి ఈ ప్రశ్నతో మన అధ్యయనాన్ని ప్రశాంతంగా ప్రారంభిద్దాం.',
    romanized: 'Dayachesi ee prashnatho mana adhyayananni prashantanga prarambhiddam.',
  },
  'ta-IN': {
    text: 'வணக்கம், அமைதியாக இந்தப் பாடப் பகுதியைத் தொடங்கி முடிப்போம்.',
    romanized: 'Vanakkam, amaithiyaaga indha paada paguthiyai thodangi mudippom.',
  },
  'kn-IN': {
    text: 'ನಮಸ್ಕಾರ, ಶಾಂತವಾಗಿ ಈ ಅಧ್ಯಯನ ಗುರಿಯೊಂದಿಗೆ ಮುಂದುವರಿಯೋಣ.',
    romanized: 'Namaskara, shantavaagi ee adhyayana guriyondige munduvariyona.',
  },
  'ml-IN': {
    text: 'നമസ്കാരം, ശാന്തമായി ഈ പഠന ലക്ഷ്യത്തിലേക്ക് മുന്നോട്ട് പോകാം.',
    romanized: 'Namaskaram, shanthamayi ee padhana lakshyathilekku munnottu pokam.',
  },
  'bn-IN': {
    text: 'নমস্কার, শান্তভাবে এই অধ্যয়নের লক্ষ্য নিয়ে এগিয়ে চলুন।',
    romanized: 'Nomoshkar, shantobhabe ei adhyayoner lokkho niye egiye cholun.',
  },
  'gu-IN': {
    text: 'નમસ્તે, કૃપા કરીને શાંતિથી આ અભ્યાસ લક્ષ્ય સાથે આગળ વધો.',
    romanized: 'Namaste, kripa karine shantithi aa abhyas lakshya sathe aagal vadho.',
  },
  'mr-IN': {
    text: 'नमस्कार, कृपया शांतपणे या अभ्यास उद्दिष्टासह पुढे जा.',
    romanized: 'Namaskar, kripaya shantapane ya abhyas uddishtasah pudhe ja.',
  },
  'pa-IN': {
    text: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਕਿਰਪਾ ਕਰਕੇ ਸ਼ਾਂਤੀ ਨਾਲ ਇਸ ਅਧਿਐਨ ਟੀਚੇ ਵੱਲ ਵਧੋ।',
    romanized: 'Sat Sri Akal, kirpa karke shanti naal is adhyayan teeche vall vadho.',
  },
  'od-IN': {
    text: 'ନମସ୍କାର, ଦୟାକରି ଶାନ୍ତ ମନରେ ଏହି ଅଧ୍ୟୟନ ଲକ୍ଷ୍ୟ ସହ ଆଗକୁ ବଢ଼ନ୍ତୁ।',
    romanized: 'Namaskar, dayakari shanta manare ehi adhyayana lakshya saha agaku badhantu.',
  },
};

const NATIVE_AWAY: Record<string, { text: string; romanized: string }> = {
  'hi-IN': {
    text: 'कम ऑन! आप अपनी स्टडी डेस्क से दूर दिख रहे हैं। कृपया तुरंत पढ़ाई पर लौटें।',
    romanized: 'Come on! Aap apni study desk se door dikh rahe hain. Kripya turant padhai par lautein.',
  },
  'te-IN': {
    text: 'మీరు కెమెరా ముందు నుండి వెళ్ళినట్లు కనిపిస్తోంది. దయచేసి వెంటనే మీ అధ్యయన స్థలానికి తిరిగి రండి.',
    romanized: 'Meeru camera mundu nundi vellinatlu kanipistondi. Dayachesi ventane mee study desk ki tirigi randi.',
  },
  'ta-IN': {
    text: 'தயவுசெய்து உடனடியாக உங்கள் படிக்கும் இடத்திற்குத் திரும்பி வாருங்கள்.',
    romanized: 'Dhayavuseidhu udanadiyaga ungal padikkum idathirkku thirumbi vaarungal.',
  },
  'kn-IN': {
    text: 'ದಯವಿಟ್ಟು ತಕ್ಷಣ ನಿಮ್ಮ ಅಧ್ಯಯನದ ಮೇಜಿಗೆ ಹಿಂತಿರುಗಿ ಬನ್ನಿ.',
    romanized: 'Dayavittu takshana nimma adhyayanada mejige hintirugi banni.',
  },
  'ml-IN': {
    text: 'ദയവായി ഉടൻ തന്നെ നിങ്ങളുടെ പഠന മേശയിലേക്ക് തിരികെ വരൂ.',
    romanized: 'Dayavayi udan thanne ningalude padhana meshaayilekku thirike varoo.',
  },
  'bn-IN': {
    text: 'অনুগ্রহ করে এখনই আপনার পড়ার টেবিলে ফিরে আসুন।',
    romanized: 'Onugroho kore ekhoni apnar porar tebile phire ashun.',
  },
  'gu-IN': {
    text: 'કૃપા કરીને તરત જ તમારા અભ્યાસ ટેબલ પર પાછા આવો.',
    romanized: 'Kripa karine tarat j tamara abhyas table par pachha aavo.',
  },
  'mr-IN': {
    text: 'कृपया ताबडतोब तुमच्या अभ्यासाच्या टेबलावर परत या.',
    romanized: 'Kripaya tabadtob tumchya abhyasachya teblavar parat ya.',
  },
  'pa-IN': {
    text: 'ਕਿਰਪਾ ਕਰਕੇ ਤੁਰੰਤ ਆਪਣੀ ਪੜ੍ਹਾਈ ਵਾਲੀ ਮੇਜ਼ ਤੇ ਵਾਪਸ ਆਓ।',
    romanized: 'Kirpa karke turant apni padhai wali mez te wapas aao.',
  },
  'od-IN': {
    text: 'ଦୟାକରି ତୁରନ୍ତ ଆପଣଙ୍କ ପାଠପଢ଼ା ଟେବୁଲକୁ ଫେରି ଆସନ୍ତୁ।',
    romanized: 'Dayakari turanta apananka pathapadha tebulaku pheri asantu.',
  },
};

const NATIVE_STRICT_EXIT: Record<string, { text: string; romanized: string }> = {
  'hi-IN': {
    text: 'कम ऑन, कम ऑन! आपने फुलस्क्रीन मोड छोड़ा है। कृपया तुरंत फुलस्क्रीन फोकस पर लौटें।',
    romanized: 'Come on, come on! Aapne fullscreen mode chhoda hai. Kripya turant fullscreen focus par lautein.',
  },
  'te-IN': {
    text: 'కమ్ ఆన్, కమ్ ఆన్! మీరు ఫుల్ స్క్రీన్ మోడ్ నుండి బయటకు వచ్చారు. దయచేసి వెంటనే ఫుల్ స్క్రీన్ ఫోకస్ మోడ్‌కు తిరిగి రండి.',
    romanized: 'Come on, come on! Meeru fullscreen mode nundi bayataku vacharu. Dayachesi ventane focus mode ki tirigi randi.',
  },
  'ta-IN': {
    text: 'நீங்கள் முழுத்திரை கவன நிலையிலிருந்து வெளியேறிவிட்டீர்கள். உடனடியாகத் திரும்பி வாருங்கள்.',
    romanized: 'Neengal muzhuthirai kavana nilaiyilirundhu veliyerivitteergal. Udanadiyaga thirumbi vaarungal.',
  },
  'kn-IN': {
    text: 'ನೀವು ಫುಲ್‌ಸ್ಕ್ರೀನ್ ಫೋಕಸ್ ಮೋಡ್‌ನಿಂದ ಹೊರಬಂದಿದ್ದೀರಿ. ದಯವಿಟ್ಟು ತಕ್ಷಣ ಹಿಂತಿರುಗಿ.',
    romanized: 'Neevu fullscreen focus modeninda horabandiddiri. Dayavittu takshana hintirugi.',
  },
  'ml-IN': {
    text: 'നിങ്ങൾ ഫുൾസ്ക്രീൻ ഫോക്കസ് മോഡിൽ നിന്ന് പുറത്തുപോയി. ദയവായി ഉടൻ തിരികെ വരൂ.',
    romanized: 'Ningal fullscreen focus modil ninnu purathupoyi. Dayavayi udan thirike varoo.',
  },
  'bn-IN': {
    text: 'আপনি ফুলস্ক্রিন ফোকাস মোড থেকে বেরিয়ে গেছেন। অনুগ্রহ করে এখনই ফিরে আসুন।',
    romanized: 'Apni fullscreen focus mode theke beriye gechhen. Onugroho kore ekhoni phire ashun.',
  },
  'gu-IN': {
    text: 'તમે ફુલસ્ક્રીન ફોકસ મોડમાંથી બહાર આવ્યા છો. કૃપા કરીને તરત જ પાછા આવો.',
    romanized: 'Tame fullscreen focus modmathi bahar aavya chho. Kripa karine tarat j pachha aavo.',
  },
  'mr-IN': {
    text: 'तुम्ही फुलस्क्रीन फोकस मोडमधून बाहेर पडला आहात. कृपया ताबडतोब परत या.',
    romanized: 'Tumhi fullscreen focus modemadhun baher padla ahat. Kripaya tabadtob parat ya.',
  },
  'pa-IN': {
    text: 'ਤੁਸੀਂ ਫੁੱਲਸਕ੍ਰੀਨ ਫੋਕਸ ਮੋਡ ਤੋਂ ਬਾਹਰ ਆ ਗਏ ਹੋ। ਕਿਰਪਾ ਕਰਕੇ ਤੁਰੰਤ ਵਾਪਸ ਆਓ।',
    romanized: 'Tusi fullscreen focus mode ton bahar aa gaye ho. Kirpa karke turant wapas aao.',
  },
  'od-IN': {
    text: 'ଆପଣ ଫୁଲସ୍କ୍ରିନ୍ ଫୋକସ୍ ମୋଡ୍‌ରୁ ବାହାରି ଯାଇଛନ୍ତି। ଦୟାକରି ତୁରନ୍ତ ଫେରି ଆସନ୍ତୁ।',
    romanized: 'Apana fullscreen focus moderu bahari jaichhanti. Dayakari turanta pheri asantu.',
  },
};

const NATIVE_RETURN: Record<string, { desk: string; fullscreen: string; romDesk: string; romFullscreen: string }> = {
  'hi-IN': {
    desk: 'अपनी स्टडी डेस्क पर लौटने के लिए धन्यवाद। कृपया शांत मन से पढ़ाई जारी रखें।',
    fullscreen: 'फुलस्क्रीन फोकस मोड में लौटने के लिए धन्यवाद। कृपया अपनी पढ़ाई जारी रखें।',
    romDesk: 'Apni study desk par lautne ke liye dhanyavad. Kripya shant man se padhai jari rakhein.',
    romFullscreen: 'Fullscreen focus mode mein lautne ke liye dhanyavad. Kripya apni padhai jari rakhein.',
  },
  'te-IN': {
    desk: 'మీ అధ్యయన స్థలానికి తిరిగి వచ్చినందుకు ధన్యవాదాలు. దయచేసి మీ అధ్యయనాన్ని శ్రద్ధగా కొనసాగించండి.',
    fullscreen: 'ఫుల్ స్క్రీన్ ఫోకస్ మోడ్‌కు తిరిగి వచ్చినందుకు ధన్యవాదాలు. దయచేసి మీ అధ్యయనాన్ని శ్రద్ధగా కొనసాగించండి.',
    romDesk: 'Mee study desk ki tirigi vachinanduku dhanyavadalu. Dayachesi mee adhyayananni shraddhaga konasaginchandi.',
    romFullscreen: 'Fullscreen focus mode ki tirigi vachinanduku dhanyavadalu. Dayachesi mee adhyayananni shraddhaga konasaginchandi.',
  },
  'ta-IN': {
    desk: 'உங்கள் படிக்கும் இடத்திற்குத் திரும்பியதற்கு நன்றி. அமைதியாகத் தொடருங்கள்.',
    fullscreen: 'முழுத்திரை கவன நிலைக்குத் திரும்பியதற்கு நன்றி. அமைதியாகத் தொடருங்கள்.',
    romDesk: 'Ungal padikkum idathirkku thirumbiyadharku nandri. Amaithiyaga thodarungal.',
    romFullscreen: 'Muzhuthirai kavana nilaikkuth thirumbiyadharku nandri. Amaithiyaga thodarungal.',
  },
  'kn-IN': {
    desk: 'ನಿಮ್ಮ ಅಧ್ಯಯನದ ಮೇಜಿಗೆ ಹಿಂತಿರುಗಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ದಯವಿಟ್ಟು ಮುಂದುವರಿಸಿ.',
    fullscreen: 'ಫುಲ್‌ಸ್ಕ್ರೀನ್ ಫೋಕಸ್ ಮೋಡ್‌ಗೆ ಹಿಂತಿರುಗಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ದಯವಿಟ್ಟು ಮುಂದುವರಿಸಿ.',
    romDesk: 'Nimma adhyayanada mejige hintirugiddakke dhanyavadagalu. Dayavittu munduvarisi.',
    romFullscreen: 'Fullscreen focus modege hintirugiddakke dhanyavadagalu. Dayavittu munduvarisi.',
  },
  'ml-IN': {
    desk: 'നിങ്ങളുടെ പഠന മേശയിലേക്ക് തിരികെ വന്നതിന് നന്ദി. ശ്രദ്ധയോടെ തുടരൂ.',
    fullscreen: 'ഫുൾസ്ക്രീൻ ഫോക്കസ് മോഡിലേക്ക് തിരികെ വന്നതിന് നന്ദി. ശ്രദ്ധയോടെ തുടരൂ.',
    romDesk: 'Ningalude padhana meshaayilekku thirike vannathinu nandi. Shraddhayode thudaroo.',
    romFullscreen: 'Fullscreen focus modilekku thirike vannathinu nandi. Shraddhayode thudaroo.',
  },
  'bn-IN': {
    desk: 'পড়ার টেবিলে ফিরে আসার জন্য ধন্যবাদ। মনোযোগ দিয়ে পড়া চালিয়ে যান।',
    fullscreen: 'ফুলস্ক্রিন ফোকাস মোডে ফিরে আসার জন্য ধন্যবাদ। পড়া চালিয়ে যান।',
    romDesk: 'Porar tebile phire ashar jonno dhonnobad. Monojog diye pora chaliye jan.',
    romFullscreen: 'Fullscreen focus mode-e phire ashar jonno dhonnobad. Pora chaliye jan.',
  },
  'gu-IN': {
    desk: 'તમારા અભ્યાસ ટેબલ પર પાછા આવવા બદલ આભાર. શાંતિથી અભ્યાસ ચાલુ રાખો.',
    fullscreen: 'ફુલસ્ક્રીન ફોકસ મોડમાં પાછા આવવા બદલ આભાર. અભ્યાસ ચાલુ રાખો.',
    romDesk: 'Tamara abhyas table par pachha aavva badal aabhar. Shantithi abhyas chalu rakho.',
    romFullscreen: 'Fullscreen focus modma pachha aavva badal aabhar. Abhyas chalu rakho.',
  },
  'mr-IN': {
    desk: 'तुमच्या अभ्यासाच्या टेबलावर परत आल्याबद्दल धन्यवाद. अभ्यास सुरू ठेवा.',
    fullscreen: 'फुलस्क्रीन फोकस मोडमध्ये परत आल्याबद्दल धन्यवाद. अभ्यास सुरू ठेवा.',
    romDesk: 'Tumchya abhyasachya teblavar parat alyabaddal dhanyavad. Abhyas suru theva.',
    romFullscreen: 'Fullscreen focus modemadhye parat alyabaddal dhanyavad. Abhyas suru theva.',
  },
  'pa-IN': {
    desk: 'ਆਪਣੀ ਪੜ੍ਹਾਈ ਵਾਲੀ ਮੇਜ਼ ਤੇ ਵਾਪਸ ਆਉਣ ਲਈ ਧੰਨਵਾਦ। ਕਿਰਪਾ ਕਰਕੇ ਪੜ੍ਹਾਈ ਜਾਰੀ ਰੱਖੋ।',
    fullscreen: 'ਫੁੱਲਸਕ੍ਰੀਨ ਫੋਕਸ ਮੋਡ ਵਿੱਚ ਵਾਪਸ ਆਉਣ ਲਈ ਧੰਨਵਾਦ। ਪੜ੍ਹਾਈ ਜਾਰੀ ਰੱਖੋ।',
    romDesk: 'Apni padhai wali mez te wapas aaun layi dhanwad. Kirpa karke padhai jari rakho.',
    romFullscreen: 'Fullscreen focus mode vich wapas aaun layi dhanwad. Padhai jari rakho.',
  },
  'od-IN': {
    desk: 'ପାଠପଢ଼ା ଟେବୁଲକୁ ଫେରି ଆସିଥିବାରୁ ଧନ୍ୟବାଦ। ମନଦେଇ ପାଠ ପଢ଼ନ୍ତୁ।',
    fullscreen: 'ଫୁଲସ୍କ୍ରିନ୍ ଫୋକସ୍ ମୋଡ୍‌କୁ ଫେରି ଆସିଥିବାରୁ ଧନ୍ୟବାଦ। ପାଠ ପଢ଼ା ଜାରି ରଖନ୍ତୁ।',
    romDesk: 'Pathapadha tebulaku pheri asithibaru dhanyabad. Manadei patha padhantu.',
    romFullscreen: 'Fullscreen focus modeku pheri asithibaru dhanyabad. Patha padha jari rakhantu.',
  },
};

const NATIVE_WAKE_ACK: Record<string, { agreed: string; listening: string }> = {
  'hi-IN': {
    agreed: 'जी बिल्कुल, मैं सहमत हूँ। कृपया अपना अगला बिंदु बताएं।',
    listening: 'जी हाँ, मैं ध्यान से सुन रही हूँ। कृपया अपना प्रश्न पूछें।',
  },
  'te-IN': {
    agreed: 'తప్పకుండా, నేను ఏకీభవిస్తున్నాను. దయచేసి మీ తదుపరి అంశాన్ని చెప్పండి.',
    listening: 'అవును, నేను శ్రద్ధగా వింటున్నాను. దయచేసి మీ ప్రశ్న అడగండి.',
  },
  'ta-IN': {
    agreed: 'நிச்சயமாக, நான் ஒப்புக்கொள்கிறேன். அடுத்த கருத்தைச் சொல்லுங்கள்.',
    listening: 'ஆம், கவனமாகக் கேட்கிறேன். உங்கள் கேள்வியைக் கேளுங்கள்.',
  },
  'kn-IN': {
    agreed: 'ಖಂಡಿತ, ನಾನು ಒಪ್ಪುತ್ತೇನೆ. ದಯವಿಟ್ಟು ಮುಂದಿನ ವಿಷಯವನ್ನು ತಿಳಿಸಿ.',
    listening: 'ಹೌದು, ನಾನು ಗಮನವಿಟ್ಟು ಕೇಳುತ್ತಿದ್ದೇನೆ. ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಕೇಳಿ.',
  },
  'ml-IN': {
    agreed: 'തീർച്ചയായും, ഞാൻ യോജിക്കുന്നു. അടുത്ത കാര്യം പറയൂ.',
    listening: 'അതെ, ഞാൻ ശ്രദ്ധയോടെ കേൾക്കുന്നുണ്ട്. നിങ്ങളുടെ ചോദ്യം ചോദിക്കൂ.',
  },
  'bn-IN': {
    agreed: 'অবশ্যই, আমি একমত। অনুগ্রহ করে আপনার পরবর্তী বিষয় বলুন।',
    listening: 'হ্যাঁ, আমি মনোযোগ দিয়ে শুনছি। আপনার প্রশ্ন জিজ্ঞাসা করুন।',
  },
  'gu-IN': {
    agreed: 'ચોક્કસ, હું સંમત છું. કૃપા કરીને તમારો આગળનો મુદ્દો જણાવો.',
    listening: 'હા, હું ધ્યાનથી સાંભળી રહી છું. તમારો પ્રશ્ન પૂછો.',
  },
  'mr-IN': {
    agreed: 'नक्कीच, मी सहमत आहे. कृपया तुमचा पुढील मुद्दा सांगा.',
    listening: 'होय, मी लक्षपूर्वक ऐकत आहे. तुमचा प्रश्न विचारा.',
  },
  'pa-IN': {
    agreed: 'ਬਿਲਕੁਲ, ਮੈਂ ਸਹਿਮਤ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਅਗਲਾ ਨੁਕਤਾ ਦੱਸੋ।',
    listening: 'ਹਾਂਜੀ, ਮੈਂ ਧਿਆਨ ਨਾਲ ਸੁਣ ਰਹੀ ਹਾਂ। ਆਪਣਾ ਸਵਾਲ ਪੁੱਛੋ।',
  },
  'od-IN': {
    agreed: 'ନିଶ୍ଚିତ, ମୁଁ ସହମତ। ଦୟାକରି ଆପଣଙ୍କ ପରବର୍ତ୍ତୀ ବିଷୟ କୁହନ୍ତୁ।',
    listening: 'ହଁ, ମୁଁ ମନଦେଇ ଶୁଣୁଛି। ଆପଣଙ୍କ ପ୍ରଶ୍ନ ପଚାରନ୍ତୁ।',
  },
};

const NATIVE_MASTERED: Record<string, { text: string; romanized: string }> = {
  'hi-IN': { text: 'शाबाश! आपने इस विषय पर बेहतरीन पकड़ दिखाई है।', romanized: 'Shabash! Aapne is vishay par behtareen pakad dikhai hai.' },
  'te-IN': { text: 'అద్భుతంగా పూర్తి చేశారు.', romanized: 'Adbhutanga poorthi chesaru.' },
  'ta-IN': { text: 'மிக அருமை! இந்தப் பாடத்தில் சிறந்த தேர்ச்சி பெற்றுள்ளீர்கள்.', romanized: 'Miga arumai! Indha paadathil sirandha therchi petrulleergal.' },
  'kn-IN': { text: 'ಅದ್ಭುತವಾಗಿ ಪೂರ್ಣಗೊಳಿಸಿದ್ದೀರಿ.', romanized: 'Adbhutavaagi poornagolisiddiri.' },
  'ml-IN': { text: 'മികച്ച പ്രകടനം! നിങ്ങൾ നല്ല പ്രാവീണ്യം തെളിയിച്ചു.', romanized: 'Mikacha prakadanam! Ningal nalla praveenyam theliyichu.' },
  'bn-IN': { text: 'দারুণ! আপনি এই বিষয়ে চমৎকার দক্ষতা দেখিয়েছেন।', romanized: 'Darun! Apni ei bishoye chomotkar dokkhota dekhiyechhen.' },
  'gu-IN': { text: 'શાબાશ! તમે આ વિષય પર ઉત્તમ નિપુણતા બતાવી છે.', romanized: 'Shabash! Tame aa vishay par uttam nipunta batavi chhe.' },
  'mr-IN': { text: 'उत्कृष्ट! तुम्ही या विषयावर उत्तम प्रभुत्व दाखवले आहे.', romanized: 'Utkrushta! Tumhi ya vishayavar uttam prabhutva dakhavale ahe.' },
  'pa-IN': { text: 'ਸ਼ਾਬਾਸ਼! ਤੁਸੀਂ ਇਸ ਵਿਸ਼ੇ ਤੇ ਸ਼ਾਨਦਾਰ ਮੁਹਾਰਤ ਦਿਖਾਈ ਹੈ।', romanized: 'Shabash! Tusi is vishe te shandar muharat dikhai hai.' },
  'od-IN': { text: 'ଚମତ୍କାର! ଆପଣ ଏହି ବିଷୟରେ ଉତ୍ତମ ଦକ୍ଷତା ଦେଖାଇଛନ୍ତି।', romanized: 'Chamatkar! Apana ehi bishayare uttama dakshata dekhaichhanti.' },
};

export function getMikoGreeting(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const hi = name ? `Yo ${name}! ` : 'Yo! ';
  if (ctx.language === 'te-IN') {
    return {
      text: `${hi}ఈ concept ని ఇప్పుడు ఒకేసారి finish చేద్దాం. Ready aa?`,
      romanizedCaption: `${hi}Ee concept ni ippudu okesari finish cheddam. Ready aa?`,
    };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `${hi}Lock in bro — ఈ ఒక్క concept పూర్తి చేద్దాం!`,
      romanizedCaption: `${hi}Lock in bro — ee okka concept poorthi cheddam!`,
    };
  }
  const native = NATIVE_GREETINGS[ctx.language];
  if (native) {
    return {
      text: name ? `${name}, ${native.text}` : native.text,
      romanizedCaption: name ? `${name}, ${native.romanized}` : native.romanized,
    };
  }
  return {
    text:
      ctx.coachingTone === 'energetic'
        ? `${hi}Lock in — let's crush this block together! 🔥`
        : `${hi}No stress, just one solid block. Let's knock it out.`,
  };
}

export function getMikoAwayPrompt(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const prefix = name ? `${name}, ` : '';
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `${prefix}ఏమైంది bro, camera ముందు లేవు! త్వరగా desk దగ్గరకు రా.`,
      romanizedCaption: `${prefix}Emaindi bro, camera mundu levu! Twaraga desk daggaraku ra.`,
    };
  }
  const native = NATIVE_AWAY[ctx.language];
  if (native && ctx.language !== 'te-IN') {
    return {
      text: `${prefix}${native.text}`,
      romanizedCaption: `${prefix}${native.romanized}`,
    };
  }
  return {
    text: `${prefix}Come on, come on! Where did you go bro? Get back to your desk and lock in!`,
    romanizedCaption: `${prefix}Twaraga desk daggaraku ra bro!`,
  };
}

export function getMikoStrictExitPrompt(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const prefix = name ? `${name}, ` : '';
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `${prefix}Come on! మీరు fullscreen నుండి బయటకు వచ్చారు — please return to fullscreen focus immediately.`,
      romanizedCaption: `${prefix}Come on! Meeru fullscreen nundi bayataku vacharu — please return to fullscreen focus immediately.`,
    };
  }
  const native = NATIVE_STRICT_EXIT[ctx.language];
  if (native) {
    return {
      text: `${prefix}${native.text}`,
      romanizedCaption: `${prefix}${native.romanized}`,
    };
  }
  return {
    text: `${prefix}Come on, come on! You left fullscreen bro — jump right back in and keep the streak alive!`,
  };
}

export function getMikoFullscreenReturnPrompt(
  ctx: MikoPhraseContext & { context?: 'fullscreen' | 'desk' }
): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const buddyAddr = name ? `, ${name}` : ' bro';
  const isDesk = ctx.context === 'desk';
  if (ctx.language === 'te-IN') {
    return isDesk
      ? {
          text: `సూపర్${buddyAddr}, మళ్ళీ desk దగ్గరకు వచ్చావ్! ఇప్పుడు మళ్ళీ start చేద్దాం.`,
          romanizedCaption: `Super${buddyAddr}, malli desk daggaraku vachav! Ippudu malli start cheddam.`,
        }
      : {
          text: `ఆహా${buddyAddr}, మళ్ళీ fullscreen లోకి వచ్చావ్! ఇక finish చేసేద్దాం.`,
          romanizedCaption: `Aha${buddyAddr}, malli fullscreen loki vachav! Ika finish cheseddam.`,
        };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `Ayy welcome back${buddyAddr}! మళ్ళీ ${isDesk ? 'desk' : 'fullscreen'} లో ఉన్నావ్ — let's crush the rest!`,
      romanizedCaption: `Ayy welcome back${buddyAddr}! Malli ${isDesk ? 'desk' : 'fullscreen'} lo unnav — let's crush the rest!`,
    };
  }
  const native = NATIVE_RETURN[ctx.language];
  if (native) {
    const baseText = isDesk ? native.desk : native.fullscreen;
    const baseRom = isDesk ? native.romDesk : native.romFullscreen;
    return {
      text: name ? `${name}, ${baseText}` : baseText,
      romanizedCaption: name ? `${name}, ${baseRom}` : baseRom,
    };
  }
  return {
    text: isDesk
      ? `Thank you for returning to your desk${name ? `, ${name}` : ''} — welcome back! Timer's rolling, let's finish strong.`
      : `Thank you for your return to fullscreen focus — welcome back to fullscreen${name ? `, ${name}` : ''}! Let's crush this block.`,
  };
}

export function getMikoWakeAckPrompt(ctx: MikoPhraseContext & { agreed?: boolean }): {
  text: string;
} {
  const name = ctx.displayName?.trim();
  const buddy = name ? `, ${name}` : ' bro';
  const native = NATIVE_WAKE_ACK[ctx.language];
  if (native && ctx.language !== 'te-IN') {
    const base = ctx.agreed ? native.agreed : native.listening;
    return { text: name ? `${name}, ${base}` : base };
  }
  const hi = buddy;
  if (ctx.agreed) {
    return {
      text: `Facts${hi}! 100% with you on that — hit me with the next point.`,
    };
  }
  return {
    text: `Yeah${hi}, I'm listening! What are we tackling?`,
  };
}

export function getMikoMasteredLine(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const next = ctx.nextTaskTitle ? ` Our next objective is ${ctx.nextTaskTitle}.` : '';
  const native = NATIVE_MASTERED[ctx.language];
  if (native) {
    return {
      text: `${native.text}${next}`,
      romanizedCaption: `${native.romanized}${next}`,
    };
  }
  return {
    text: `W session bro! You actually locked this down.${next}`,
  };
}

export const MIKO_STATE_LABELS: Record<MikoAnimationState, string> = {
  idle: 'Calm & ready',
  floating: 'Floating',
  blinking: 'Attentive',
  greeting: 'Saying hello',
  smiling: 'Happy',
  thinking: 'Thinking carefully',
  listening: 'Listening to you',
  speaking: 'Speaking',
  reading: 'Reading alongside you',
  writing: 'Taking notes with you',
  looking_left: 'Tracking left',
  looking_right: 'Tracking right',
  looking_down: 'Looking at notebook',
  curious: 'Curious check',
  concerned: 'Checking in',
  encouraging: 'Cheering you on',
  celebrating: 'Celebrating mastery',
  sleeping: 'Resting',
  taking_a_break: 'Taking a cozy break',
  victory_dance: 'Victory dance!',
};
