/*
 * Swasth Saathi demo engine
 * - detects the caller's language (Hindi, Marathi, English / Hinglish) from each utterance
 * - extracts booking details with simple rules (a production build swaps extract() for an LLM
 *   that returns the same JSON slots)
 * - runs a FIXED state machine, so the language model never controls the flow
 *
 * Works in the browser (window.SaathiEngine) and in Node (module.exports) for the tests.
 */
(function (root) {
  'use strict';

  /* ---------- text variants: hi / mr in Devanagari, hiR / mrR in Roman script, en ---------- */
  const m = (hi, hiR, mr, mrR, en) => ({ hi, hiR, mr, mrR, en });

  const FAC = {
    kurla:   m('कुर्ला हेल्थ पोस्ट', 'Kurla Health Post', 'कुर्ला हेल्थ पोस्ट', 'Kurla Health Post', 'Kurla Health Post'),
    sion:    m('सायन अस्पताल ओपीडी', 'Sion Hospital OPD', 'सायन रुग्णालय ओपीडी', 'Sion Hospital OPD', 'Sion Hospital OPD'),
    chembur: m('चेंबूर यूपीएचसी', 'Chembur UPHC', 'चेंबूर यूपीएचसी', 'Chembur UPHC', 'Chembur UPHC')
  };
  const FAC_SHORT = {
    kurla:   m('कुर्ला', 'Kurla', 'कुर्ला', 'Kurla', 'Kurla'),
    sion:    m('सायन', 'Sion', 'सायन', 'Sion', 'Sion'),
    chembur: m('चेंबूर', 'Chembur', 'चेंबूर', 'Chembur', 'Chembur')
  };
  const DOC = {
    patil:  m('डॉ. पाटील', 'Dr. Patil', 'डॉ. पाटील', 'Dr. Patil', 'Dr. Patil'),
    shaikh: m('डॉ. शेख', 'Dr. Shaikh', 'डॉ. शेख', 'Dr. Shaikh', 'Dr. Shaikh'),
    rao:    m('डॉ. राव', 'Dr. Rao', 'डॉ. राव', 'Dr. Rao', 'Dr. Rao')
  };
  const TIME = {
    t10:   m('सुबह 10 बजे', 'subah 10 baje', 'सकाळी 10 वाजता', 'sakali 10 vajta', '10 AM'),
    t1130: m('सुबह 11:30 बजे', 'subah 11:30 baje', 'सकाळी 11:30 वाजता', 'sakali 11:30 vajta', '11:30 AM'),
    t930:  m('सुबह 9:30 बजे', 'subah 9:30 baje', 'सकाळी 9:30 वाजता', 'sakali 9:30 vajta', '9:30 AM')
  };
  const DAY = {
    today:    m('आज', 'aaj', 'आज', 'aaj', 'today'),
    tomorrow: m('कल', 'kal', 'उद्या', 'udya', 'tomorrow'),
    dayafter: m('परसों', 'parso', 'परवा', 'parva', 'the day after tomorrow')
  };
  const DAYS = ['today', 'tomorrow', 'dayafter'];
  const PAT = {
    self:   m('आपके लिए', 'aapke liye', 'तुमच्यासाठी', 'tumchyasathi', 'for you'),
    father: m('पापा के लिए', 'papa ke liye', 'बाबांसाठी', 'babansathi', 'for your father'),
    mother: m('माँ के लिए', 'maa ke liye', 'आईसाठी', 'aaisathi', 'for your mother'),
    child:  m('बच्चे के लिए', 'bachche ke liye', 'मुलासाठी', 'mulasathi', 'for your child')
  };
  const REASON_LABEL = {
    diabetes: 'Diabetes follow-up', vaccination: 'Vaccination', fever: 'Fever',
    bp: 'Blood pressure follow-up', general: 'General check-up'
  };

  /* ---------- mock roster: who is in, when, and how full the queue is ---------- */
  const ok = (doc, time, token) => ({ ok: true, doc, time, token });
  const ROSTER = {
    kurla:   { today: { ok: false, reason: 'absent' }, tomorrow: ok('patil', 't10', 14),   dayafter: ok('patil', 't10', 6) },
    sion:    { today: ok('shaikh', 't1130', 22),       tomorrow: ok('shaikh', 't1130', 9), dayafter: ok('shaikh', 't1130', 7) },
    chembur: { today: ok('rao', 't930', 31),           tomorrow: { ok: false, reason: 'full' }, dayafter: ok('rao', 't930', 4) }
  };

  /* ---------- what Swasth Saathi says ---------- */
  const MSG = {
    greet: m('नमस्ते! मैं स्वस्थ साथी हूँ। आपको डॉक्टर का टोकन चाहिए? बोलिए।',
             'Namaste! Main Swasth Saathi hoon. Aapko doctor ka token chahiye? Boliye.',
             'नमस्कार! मी स्वस्थ साथी आहे. तुम्हाला डॉक्टरांचा टोकन हवा आहे का? बोला.',
             'Namaskar! Mi Swasth Saathi aahe. Tumhala doctorancha token hava aahe ka? Bola.',
             'Hello! I am Swasth Saathi. Do you need a doctor token? Please speak.'),
    greetBack: m('फिर से नमस्ते! {fac} के लिए टोकन चाहिए? बोलिए।',
                 'Phir se namaste! {fac} ke liye token chahiye? Boliye.',
                 'पुन्हा नमस्कार! {fac} साठी टोकन हवा आहे का? बोला.',
                 'Punha namaskar! {fac} sathi token hava aahe ka? Bola.',
                 'Welcome back! Do you need a token at {fac}? Please speak.'),
    askFacility: m('ठीक है, {pat}। आप कौन से हेल्थ सेंटर जाते हैं? कुर्ला, सायन या चेंबूर?',
                   'Theek hai, {pat}. Aap kaunse health centre jaate hain? Kurla, Sion ya Chembur?',
                   'ठीक आहे, {pat}. तुम्ही कोणत्या हेल्थ सेंटरला जाता? कुर्ला, सायन की चेंबूर?',
                   'Theek aahe, {pat}. Tumhi konatya health centrela jata? Kurla, Sion ki Chembur?',
                   'Okay, {pat}. Which health centre do you go to? Kurla, Sion or Chembur?'),
    confirmFac: m('{fac}। सही है?', '{fac}. Sahi hai?', '{fac}. बरोबर आहे का?', '{fac}. Barobar aahe ka?', '{fac}. Is that right?'),
    reAskFacility: m('माफ़ कीजिए। फिर से बताइए, कौन सा हेल्थ सेंटर? कुर्ला, सायन या चेंबूर?',
                     'Maaf kijiye. Phir se bataiye, kaunsa health centre? Kurla, Sion ya Chembur?',
                     'माफ करा. पुन्हा सांगा, कोणतं हेल्थ सेंटर? कुर्ला, सायन की चेंबूर?',
                     'Maaf kara. Punha sanga, konatam health centre? Kurla, Sion ki Chembur?',
                     'Sorry. Please tell me again, which health centre? Kurla, Sion or Chembur?'),
    clarifyFac: m('कुर्ला, सायन या चेंबूर? कौन सा?', 'Kurla, Sion ya Chembur? Kaunsa?',
                  'कुर्ला, सायन की चेंबूर? कोणतं?', 'Kurla, Sion ki Chembur? Konatam?',
                  'Kurla, Sion or Chembur? Which one?'),
    clarifyYN: m('हाँ या नहीं बोलिए।', 'Haan ya nahi boliye.', 'हो की नाही सांगा.', 'Ho ki nahi sanga.', 'Please say yes or no.'),
    offer: m('{day} {fac} में {time} {doc} हैं। टोकन नंबर {token} मिलेगा। बुक कर दूँ?',
             '{day} {fac} mein {time} {doc} hain. Token number {token} milega. Book kar doon?',
             '{day} {fac} मध्ये {time} {doc} आहेत. टोकन नंबर {token} मिळेल. बुक करू का?',
             '{day} {fac} madhye {time} {doc} aahet. Token number {token} milel. Book karu ka?',
             '{doc} is at {fac} {day} at {time}. You will get token {token}. Shall I book it?'),
    absent: m('{day} {fac} में डॉक्टर नहीं हैं।', '{day} {fac} mein doctor nahi hain.',
              '{day} {fac} मध्ये डॉक्टर नाहीत.', '{day} {fac} madhye doctor nahit.',
              'There is no doctor at {fac} {day}.'),
    full: m('{day} {fac} में टोकन पूरे हो गए हैं।', '{day} {fac} mein token poore ho gaye hain.',
            '{day} {fac} मध्ये टोकन संपले आहेत.', '{day} {fac} madhye token sampale aahet.',
            'Tokens are full at {fac} {day}.'),
    nothing: m('अगले तीन दिन कोई टोकन उपलब्ध नहीं है। मैं आपको हेल्थ वर्कर से जोड़ती हूँ।',
               'Agle teen din koi token uplabdh nahi hai. Main aapko health worker se jodti hoon.',
               'पुढचे तीन दिवस टोकन उपलब्ध नाही. मी तुम्हाला हेल्थ वर्करशी जोडते.',
               'Pudhche teen divas token uplabdh nahi. Mi tumhala health workershi jodte.',
               'No tokens are available for the next three days. I will connect you to a health worker.'),
    booked: m('हो गया! {day} {time}, {fac}। पुरानी पर्ची साथ रखना। मैं SMS भी भेज रही हूँ। क्या अगली बार के लिए आपका सेंटर याद रखूँ?',
              'Ho gaya! {day} {time}, {fac}. Purani parchi saath rakhna. Main SMS bhi bhej rahi hoon. Kya agli baar ke liye aapka centre yaad rakhoon?',
              'झालं! {day} {time}, {fac}. जुनी चिठ्ठी सोबत ठेवा. मी SMS पण पाठवत आहे. पुढच्या वेळेसाठी तुमचं सेंटर लक्षात ठेवू का?',
              'Jhala! {day} {time}, {fac}. Juni chitthi sobat theva. Mi SMS pan pathavat aahe. Pudhchya velesathi tumche centre lakshat thevu ka?',
              'Done! {day} at {time}, {fac}. Bring your old prescription. I am also sending an SMS. Shall I remember your centre for next time?'),
    byeSaved: m('ठीक है, याद रखूँगी। एक दिन पहले शाम 7 बजे मैं याद दिलाने के लिए कॉल करूँगी। धन्यवाद!',
                'Theek hai, yaad rakhungi. Ek din pehle shaam 7 baje main yaad dilane ke liye call karungi. Dhanyavaad!',
                'ठीक आहे, लक्षात ठेवेन. एक दिवस आधी संध्याकाळी 7 वाजता आठवण करून देण्यासाठी कॉल करेन. धन्यवाद!',
                'Theek aahe, lakshat thevin. Ek divas adhi sandhyakali 7 vajta aathvan karun denyasathi call karen. Dhanyavad!',
                'Okay, saved. I will call at 7 PM the day before to remind you. Thank you!'),
    byeNotSaved: m('ठीक है, मैं कुछ याद नहीं रखूँगी। एक दिन पहले शाम 7 बजे याद दिलाने के लिए कॉल करूँगी। धन्यवाद!',
                   'Theek hai, main kuch yaad nahi rakhungi. Ek din pehle shaam 7 baje yaad dilane ke liye call karungi. Dhanyavaad!',
                   'ठीक आहे, मी काही लक्षात ठेवणार नाही. एक दिवस आधी संध्याकाळी 7 वाजता आठवण करून देण्यासाठी कॉल करेन. धन्यवाद!',
                   'Theek aahe, mi kahi lakshat thevnar nahi. Ek divas adhi sandhyakali 7 vajta aathvan karun denyasathi call karen. Dhanyavad!',
                   'Okay, I will not save anything. I will still call at 7 PM the day before to remind you. Thank you!'),
    notHeard: m('आवाज़ साफ़ नहीं आ रही। थोड़ा पास से बोलिए।', 'Aawaz saaf nahi aa rahi. Thoda paas se boliye.',
                'आवाज स्पष्ट येत नाही. थोडं जवळून बोला.', 'Aawaz spashta yet nahi. Thoda javalun bola.',
                'I cannot hear you clearly. Please speak a little closer.'),
    outOfScope: m('मैं अभी सिर्फ़ डॉक्टर का टोकन बुक कर सकती हूँ। वही चाहिए?',
                  'Main abhi sirf doctor ka token book kar sakti hoon. Wahi chahiye?',
                  'मी सध्या फक्त डॉक्टरांचा टोकन बुक करू शकते. तोच हवा आहे का?',
                  'Mi sadhya fakt doctorancha token book karu shakte. Toch hava aahe ka?',
                  'I can only book a doctor token right now. Is that what you need?'),
    emergency: m('यह इमरजेंसी हो सकती है। अभी 108 पर कॉल करें। मैं आपको किसी इंसान से जोड़ रही हूँ।',
                 'Yeh emergency ho sakti hai. Abhi 108 par call karein. Main aapko kisi insaan se jod rahi hoon.',
                 'ही आणीबाणी असू शकते. आत्ताच 108 वर कॉल करा. मी तुम्हाला एका व्यक्तीशी जोडत आहे.',
                 'Hi aanibani asu shakte. Aattach 108 var call kara. Mi tumhala eka vyaktishi jodat aahe.',
                 'This could be an emergency. Call 108 now. I am connecting you to a person.'),
    human: m('ठीक है, मैं आपको हमारी हेल्थ वर्कर से जोड़ रही हूँ।', 'Theek hai, main aapko hamari health worker se jod rahi hoon.',
             'ठीक आहे, मी तुम्हाला आमच्या हेल्थ वर्करशी जोडत आहे.', 'Theek aahe, mi tumhala amchya health workershi jodat aahe.',
             'Okay, I am connecting you to our health worker.'),
    escalate: m('माफ़ कीजिए, मैं समझ नहीं पा रही। मैं हेल्थ वर्कर से जोड़ती हूँ, या 30 मिनट में आपको कॉल करूँगी।',
                'Maaf kijiye, main samajh nahi paa rahi. Main health worker se jodti hoon, ya 30 minute mein aapko call karungi.',
                'माफ करा, मला समजत नाही. मी हेल्थ वर्करशी जोडते किंवा 30 मिनिटांत तुम्हाला कॉल करेन.',
                'Maaf kara, mala samajat nahi. Mi health workershi jodte kinva 30 minitat tumhala call karen.',
                'Sorry, I am not able to understand. I will connect you to a health worker, or call you back in 30 minutes.'),
    silence1: m('आप सुन रहे हैं? बोलिए।', 'Aap sun rahe hain? Boliye.', 'तुम्ही ऐकताय ना? बोला.', 'Tumhi aikataay na? Bola.', 'Are you there? Please speak.'),
    silence2: m('लगता है आवाज़ नहीं आ रही। मैं 30 मिनट में आपको वापस कॉल करूँगी।',
                'Lagta hai aawaz nahi aa rahi. Main 30 minute mein aapko wapas call karungi.',
                'आवाज येत नाही असं वाटतंय. मी 30 मिनिटांत तुम्हाला परत कॉल करेन.',
                'Aawaz yet nahi asa vatatay. Mi 30 minitat tumhala parat call karen.',
                'It seems I cannot hear you. I will call you back in 30 minutes.'),
    sms: m('स्वस्थ साथी: {fac} में {day} {time}, {doc}। टोकन {token}। पुरानी पर्ची और ABHA ID साथ लाएँ। एक दिन पहले शाम 7 बजे याद दिलाने का कॉल आएगा।',
           'Swasth Saathi: {fac} mein {day} {time}, {doc}. Token {token}. Purani parchi aur ABHA ID saath layein. Ek din pehle shaam 7 baje yaad dilane ka call aayega.',
           'स्वस्थ साथी: {fac} मध्ये {day} {time}, {doc}. टोकन {token}. जुनी चिठ्ठी आणि ABHA ID सोबत आणा. एक दिवस आधी संध्याकाळी 7 वाजता आठवण करून देणारा कॉल येईल.',
           'Swasth Saathi: {fac} madhye {day} {time}, {doc}. Token {token}. Juni chitthi ani ABHA ID sobat ana. Ek divas adhi sandhyakali 7 vajta aathvan karun denara call yeil.',
           'Swasth Saathi: Token {token} at {fac}, {doc}, {day} at {time}. Bring your old prescription and ABHA ID. We will call at 7 PM the day before to remind you.')
  };

  const CHIP_YES = m('हाँ', 'Haan', 'होय', 'Hoy', 'Yes');
  const CHIP_NO = m('नहीं', 'Nahi', 'नाही', 'Nahi', 'No');
  const CHIP_PERSON = m('इंसान से बात करें', 'Insaan se baat karein', 'माणसाशी बोला', 'Manasashi bola', 'Talk to a person');

  /* ---------- language, normalising and matching ---------- */
  const DEV = /[\u0900-\u097F]/;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/\u0901/g, '\u0902')
      .replace(/[.,!?;:।|()"'\u201c\u201d\u2018\u2019\-\u2013\u2014_/\\]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  // substring match for Devanagari and longer Latin words; whole-word match for very short Latin words
  function hasStem(t, list) {
    return list.some(w => {
      w = norm(w);
      if (DEV.test(w) || w.length > 3) return t.includes(w);
      return new RegExp('(^| )' + esc(w) + '( |$)').test(t);
    });
  }
  // whole-word (or whole-phrase) match
  function hasTok(t, list) {
    const padded = ' ' + t + ' ';
    return list.some(w => padded.includes(' ' + norm(w) + ' '));
  }
  function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
    return d[a.length][b.length];
  }

  const L = {
    mrDev: ['आहे', 'आहेत', 'काय', 'उद्या', 'नाही', 'मला', 'हवा', 'हवी', 'हवे', 'होय', 'नको', 'तुम्ही', 'तुम्हाला', 'कुठे', 'पाहिजे', 'बाबा', 'बाबांसाठी', 'आई', 'मुलगा', 'मुलगी', 'करा', 'सांगा', 'वाजता', 'सकाळी', 'परवा', 'भेटतील'],
    hiDev: ['है', 'हैं', 'कल', 'नहीं', 'नही', 'मुझे', 'चाहिए', 'हाँ', 'हां', 'क्या', 'मेरे', 'मेरा', 'मेरी', 'पापा', 'दवाई', 'बजे', 'सुबह', 'परसों', 'मिलेंगे'],
    mrLat: ['udya', 'ahe', 'aahe', 'aahet', 'mala', 'nako', 'hoy', 'kay', 'pahije', 'hava', 'havi', 'mazya', 'majha', 'majhya', 'tumhi', 'tumhala', 'vajta', 'parva', 'kuthe', 'sakali', 'baba', 'aai'],
    hiLat: ['kal', 'hai', 'hain', 'nahi', 'nahin', 'mujhe', 'chahiye', 'haan', 'kya', 'mera', 'meri', 'mere', 'papa', 'dawai', 'ko', 'ki', 'ka', 'ke', 'milenge', 'milega', 'leni', 'lena', 'hoon', 'boliye', 'aaj', 'parso', 'wala'],
    en: ['the', 'is', 'my', 'need', 'want', 'please', 'tomorrow', 'today', 'father', 'mother', 'book', 'will', 'there', 'be', 'can', 'for', 'to', 'an', 'appointment', 'i', 'me', 'you', 'a', 'available']
  };
  function detect(raw, current) {
    const t = norm(raw);
    const script = DEV.test(raw) ? 'dev' : 'latin';
    let mr, hi, en = 0;
    if (script === 'dev') { mr = L.mrDev.filter(w => hasTok(t, [w])).length; hi = L.hiDev.filter(w => hasTok(t, [w])).length; }
    else {
      mr = L.mrLat.filter(w => hasTok(t, [w])).length;
      hi = L.hiLat.filter(w => hasTok(t, [w])).length;
      en = L.en.filter(w => hasTok(t, [w])).length;
    }
    let lang = null;
    if (mr || hi || en) lang = (en > hi && en > mr) ? 'en' : (mr > hi ? 'mr' : (hi >= mr && hi > 0 ? 'hi' : (en ? 'en' : null)));
    if (!lang && script === 'dev') lang = current === 'mr' ? 'mr' : 'hi';
    return { lang, script };
  }

  /* ---------- rules that stand in for the LLM ---------- */
  const T = {
    emergency: ['seene mein dard', 'seene me dard', 'seene mai dard', 'chest pain', 'saans nahi', 'sans nahi', 'saas nahi', 'can t breathe', 'cannot breathe', 'behosh', 'unconscious', 'bleeding', 'khoon', 'seizure', 'heart attack', 'chhati mein dard', 'chhatit dukh', 'shwas', 'faint',
      'सीने में दर्द', 'सीने मे दर्द', 'सांस नहीं', 'साँस नहीं', 'सांस लेने', 'बेहोश', 'खून', 'दौरा', 'छातीत दुख', 'छातीत दु', 'श्वास', 'बेशुद्ध', 'हार्ट अटॅक', 'हार्ट अटैक'],
    human: ['insaan', 'इंसान', 'person', 'human', 'talk to', 'worker', 'किसी से बात', 'माणसाशी', 'माणूस', 'asha'],
    repeat: ['phir se', 'फिर से', 'dobara', 'दोबारा', 'punha', 'पुन्हा', 'repeat', 'again', 'dubara'],
    yes: ['haan', 'han', 'haa', 'ha', 'ji', 'jee', 'yes', 'yeah', 'ok', 'okay', 'theek', 'thik', 'theek hai', 'thik hai', 'sahi', 'kar do', 'kardo', 'karo', 'ho', 'hoy', 'hoi', 'kara', 'barobar', 'book kar do',
      'हाँ', 'हां', 'हा', 'जी', 'ठीक', 'ठीक है', 'सही', 'कर दो', 'करदो', 'करो', 'करा', 'हो', 'होय', 'होई', 'बरोबर', 'ओके', 'बुक कर दो', 'बुक करा'],
    no: ['nahi', 'nahin', 'nai', 'naahi', 'nahee', 'no', 'nope', 'nako', 'na', 'dusra', 'doosra', 'dusre', 'नहीं', 'नही', 'नाही', 'नको', 'ना', 'दूसरा', 'दुसरा', 'दूसरे', 'दुसरे'],
    intent: ['doctor', 'डॉक्टर', 'डाक्टर', 'dr', 'token', 'टोकन', 'appointment', 'अपॉइंटमेंट', 'अपॉइन्टमेंट', 'dawai', 'dawa', 'दवाई', 'दवा', 'औषध', 'गोळ्या', 'sugar', 'शुगर', 'साखर', 'bukhar', 'बुखार', 'taap', 'ताप', 'fever', 'vaccin', 'टीका', 'लस', 'bp', 'blood pressure', 'ब्लड प्रेशर', 'check up', 'checkup', 'जांच', 'तपासणी', 'refill', 'clinic', 'क्लिनिक', 'दवाखाना', 'hospital', 'अस्पताल', 'रुग्णालय', 'book', 'बुक', 'milenge', 'मिलेंगे', 'भेटतील'],
    father: ['papa', 'पापा', 'pita', 'पिता', 'baba', 'बाबा', 'वडील', 'vadil', 'father', 'dad'],
    mother: ['mummy', 'maa', 'माँ', 'मां', 'आई', 'aai', 'mother', 'mom', 'mama'],
    child: ['bachcha', 'bachche', 'बच्चा', 'बच्चे', 'बेटा', 'बेटी', 'मुलगा', 'मुलगी', 'मुल', 'mulga', 'mulgi', 'baby', 'child', 'son', 'daughter', 'beta', 'beti'],
    dayafter: ['parso', 'parson', 'परसों', 'परसो', 'parva', 'परवा', 'day after'],
    tomorrow: ['kal', 'कल', 'udya', 'उद्या', 'tomorrow', 'tmrw'],
    today: ['aaj', 'आज', 'today'],
    fac: {
      kurla: ['kurla', 'कुर्ला', 'कुर्ल', 'kurala', 'kurle'],
      sion: ['sion', 'सायन', 'sayan'],
      chembur: ['chembur', 'चेंबूर', 'चेंबुर', 'चैम्बूर', 'chembour', 'chembure']
    },
    reason: {
      diabetes: ['sugar', 'शुगर', 'साखर', 'diabetes', 'मधुमेह'],
      vaccination: ['vaccin', 'टीका', 'लस', 'टीकाकरण'],
      fever: ['bukhar', 'बुखार', 'taap', 'ताप', 'fever'],
      bp: ['bp', 'blood pressure', 'ब्लड प्रेशर']
    }
  };

  function matchFacility(t) {
    for (const k of Object.keys(T.fac)) if (hasStem(t, T.fac[k])) return { key: k, conf: 1 };
    let best = null;
    t.split(' ').filter(w => /^[a-z]{4,}$/.test(w)).forEach(w => {
      Object.keys(T.fac).forEach(k => {
        const name = T.fac[k][0];
        const dist = lev(w, name);
        if (dist <= (name.length <= 4 ? 1 : 2) && (!best || dist < best.dist)) best = { key: k, conf: 0.7, dist };
      });
    });
    return best;
  }
  function extract(t) {
    const e = {};
    e.intent = hasStem(t, T.intent);
    e.patient = hasStem(t, T.father) ? 'father' : hasStem(t, T.mother) ? 'mother' : hasStem(t, T.child) ? 'child' : null;
    e.reason = null;
    Object.keys(T.reason).forEach(k => { if (!e.reason && hasStem(t, T.reason[k])) e.reason = k; });
    e.day = hasStem(t, T.dayafter) ? 'dayafter' : hasStem(t, T.tomorrow) ? 'tomorrow' : hasStem(t, T.today) ? 'today' : null;
    e.facility = matchFacility(t);
    return e;
  }

  /* ---------- the session ---------- */
  function createSession(opts) {
    opts = opts || {};
    const s = {
      state: 'GREETING', lang: opts.lang || 'hi', script: opts.script || 'dev',
      slots: { patient: null, reason: null, day: null, facility: null, doctor: null, time: null, token: null },
      fails: 0, sil: 0, userTurns: 0, last: [], ended: false, booking: null, profile: opts.profile || null, trace: []
    };
    if (s.profile && s.profile.facility) s.slots.facility = s.profile.facility;

    const vDisp = () => s.lang === 'en' ? 'en' : s.lang + (s.script === 'dev' ? '' : 'R');
    const vSpeak = () => s.lang;
    const langTag = () => ({ hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' })[s.lang];
    const fill = (tpl, vars, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => { const x = vars[k]; return x == null ? '' : (typeof x === 'object' ? x[v] : x); });
    const say = (key, vars) => ({ key, text: fill(MSG[key][vDisp()], vars || {}, vDisp()), speak: fill(MSG[key][vSpeak()], vars || {}, vSpeak()), lang: langTag() });
    const go = to => { if (to !== s.state) { s.trace.push(s.state + ' \u2192 ' + to); s.state = to; } };

    function chips() {
      const v = vDisp(); const list = [];
      if (s.ended) return list;
      if (s.state === 'FACILITY') Object.keys(FAC_SHORT).forEach(k => list.push({ label: FAC_SHORT[k][v], send: k }));
      if (s.state === 'CONFIRM' || s.state === 'CONFIRM_FAC' || s.state === 'FOLLOWUP') {
        list.push({ label: CHIP_YES[v], send: 'yes' }); list.push({ label: CHIP_NO[v], send: 'no' });
      }
      if (s.state !== 'GREETING') list.push({ label: CHIP_PERSON[v], send: 'talk to a person' });
      return list;
    }
    function out(replies, events, extra) {
      s.last = replies;
      const trace = s.trace; s.trace = [];
      const shown = s.state === 'CONFIRM_FAC' ? 'FACILITY' : s.state;
      return Object.assign({
        replies, events: events || [], trace, state: shown, slots: Object.assign({}, s.slots),
        chips: chips(), ended: s.ended, sms: null,
        meta: { lang: s.lang, script: s.script }
      }, extra || {});
    }
    function endWith(key, events, vars) { go('ESCALATE'); s.ended = true; return out([say(key, vars)], events); }
    function fail(kind, clarifyKey, events) {
      s.fails++;
      if (s.fails >= 2) { events.push('Two failures in a row: escalating, no third try'); return endWith('escalate', events); }
      events.push(kind === 'noise' ? 'Low speech confidence: asked caller to move closer' : 'Not understood: re-asking this step only');
      return out([say(kind === 'noise' ? 'notHeard' : clarifyKey)], events);
    }

    function runAvailability(events) {
      go('AVAILABILITY');
      const fac = s.slots.facility; let day = s.slots.day || 'tomorrow';
      const replies = []; let r = ROSTER[fac][day];
      events.push('Checking roster: ' + FAC[fac].en + ', ' + day);
      if (!r.ok) {
        replies.push(say(r.reason, { fac: FAC[fac], day: DAY[day] }));
        const next = DAYS.slice(DAYS.indexOf(day) + 1).find(d => ROSTER[fac][d].ok);
        if (!next) { replies.push(say('nothing')); go('ESCALATE'); s.ended = true; return out(replies, events); }
        day = next; r = ROSTER[fac][day];
        events.push('Not available, offering ' + day + ' instead');
      }
      s.slots.day = day; s.slots.doctor = r.doc; s.slots.time = r.time; s.slots.token = r.token;
      go('CONFIRM');
      replies.push(say('offer', { fac: FAC[fac], day: DAY[day], time: TIME[r.time], doc: DOC[r.doc], token: String(r.token) }));
      return out(replies, events);
    }

    return {
      get state() { return s.state; },
      get lang() { return s.lang; },
      get ended() { return s.ended; },
      get userTurns() { return s.userTurns; },
      get slots() { return Object.assign({}, s.slots); },
      stateNames: ['GREETING', 'INTENT', 'FACILITY', 'AVAILABILITY', 'CONFIRM', 'BOOKED', 'FOLLOWUP', 'ESCALATE'],
      reasonLabel: k => REASON_LABEL[k] || '',
      facilityName: k => (FAC[k] ? FAC[k].en : ''),

      start() {
        if (s.profile && s.profile.facility) return out([say('greetBack', { fac: FAC[s.profile.facility] })], ['Returning caller: saved centre is ' + FAC[s.profile.facility].en]);
        return out([say('greet')], []);
      },

      silence() {
        if (s.ended) return out([], []);
        s.sil++;
        if (s.sil === 1) return out([say('silence1')], ['No speech for 6 seconds: prompted once']);
        return endWith('silence2', ['No speech again: offered a callback and ended the call']);
      },

      handle(input) {
        if (s.ended) return out([], ['Call already ended']);
        const raw = typeof input === 'string' ? input : input.text;
        const conf = typeof input === 'object' && input.confidence != null ? input.confidence : 1;
        s.userTurns++; s.sil = 0;
        const events = ['ASR confidence ' + conf.toFixed(2)];
        const d = detect(raw, s.lang);
        if (d.lang) s.lang = d.lang;
        s.script = d.script;
        events.push('Language ' + ({ hi: 'Hindi', mr: 'Marathi', en: 'English' })[s.lang] + ', ' + (s.script === 'dev' ? 'Devanagari' : 'Roman') + ' script');
        const t = norm(raw);

        if (conf < 0.6) return fail('noise', 'clarifyYN', events);

        if (hasStem(t, T.emergency)) return endWith('emergency', events.concat('Urgent symptom matched: booking stopped, pointing to 108'));
        if (hasStem(t, T.human)) return endWith('human', events.concat('Caller asked for a person'));
        if (hasStem(t, T.repeat)) { events.push('Caller asked to repeat'); return out(s.last.slice(), events); }

        const e = extract(t);
        const yes = hasTok(t, T.yes), no = hasTok(t, T.no);
        if (e.patient) s.slots.patient = e.patient;
        if (e.reason) s.slots.reason = e.reason;
        if (e.day) s.slots.day = e.day;
        if (e.patient || e.reason || e.day) events.push('Slots: ' + [e.patient && 'patient=' + e.patient, e.reason && 'reason=' + e.reason, e.day && 'day=' + e.day].filter(Boolean).join(', '));

        const facHit = e.facility && e.facility.conf >= 0.7 ? { key: e.facility.key, conf: Math.min(e.facility.conf, conf < 0.8 ? 0.7 : 1) } : null;

        switch (s.state) {
          case 'GREETING':
          case 'INTENT': {
            go('INTENT');
            if (!e.intent && !facHit && !e.day && !e.patient) {
              events.push('Intent confidence low: not a token request');
              return fail('unclear', 'outOfScope', events);
            }
            s.fails = 0; events.push('Intent: book a clinic token');
            if (facHit) { s.slots.facility = facHit.key; events.push('Facility: ' + FAC[facHit.key].en); }
            if (!s.slots.facility) {
              go('FACILITY');
              return out([say('askFacility', { pat: PAT[s.slots.patient || 'self'] })], events);
            }
            if (facHit && facHit.conf < 1) { s.pendingFac = facHit.key; go('CONFIRM_FAC'); return out([say('confirmFac', { fac: FAC[facHit.key] })], events); }
            return runAvailability(events);
          }
          case 'FACILITY': {
            if (facHit) {
              s.fails = 0; s.slots.facility = facHit.key; events.push('Facility: ' + FAC[facHit.key].en);
              if (facHit.conf < 1) { go('CONFIRM_FAC'); return out([say('confirmFac', { fac: FAC[facHit.key] })], events); }
              return runAvailability(events);
            }
            return fail('unclear', 'clarifyFac', events);
          }
          case 'CONFIRM_FAC': {
            if (facHit && facHit.key !== s.slots.facility) { s.fails = 0; s.slots.facility = facHit.key; return runAvailability(events); }
            if (no) { s.slots.facility = null; go('FACILITY'); events.push('Facility rejected: re-asking only the facility'); return out([say('reAskFacility')], events); }
            if (yes || facHit) { s.fails = 0; return runAvailability(events); }
            return fail('unclear', 'clarifyYN', events);
          }
          case 'CONFIRM': {
            if (facHit && facHit.key !== s.slots.facility) { s.fails = 0; s.slots.facility = facHit.key; events.push('Facility changed to ' + FAC[facHit.key].en); return runAvailability(events); }
            if (e.day && !yes && !no) { s.fails = 0; return runAvailability(events); }
            if (no) { s.fails = 0; s.slots.facility = null; go('FACILITY'); events.push('Offer declined: asking for another centre or day'); return out([say('reAskFacility')], events); }
            if (yes) {
              s.fails = 0;
              const ref = 'SS-' + String(100 + Math.floor(Math.random() * 900));
              s.booking = { ref, facility: s.slots.facility, day: s.slots.day, doctor: s.slots.doctor, time: s.slots.time, token: s.slots.token };
              events.push('Booking created ' + ref + ': SMS and WhatsApp voice note queued, reminder call set for 7 PM the day before');
              go('BOOKED');
              const vars = { fac: FAC[s.slots.facility], day: DAY[s.slots.day], time: TIME[s.slots.time], doc: DOC[s.slots.doctor], token: String(s.slots.token) };
              const reply = say('booked', vars);
              const sms = fill(MSG.sms[vDisp()], vars, vDisp());
              go('FOLLOWUP');
              return out([reply], events, { sms: { text: sms, ref, booking: s.booking } });
            }
            return fail('unclear', 'clarifyYN', events);
          }
          case 'FOLLOWUP': {
            if (yes && !no) {
              s.ended = true; events.push('Consent given: centre saved for next call');
              return out([say('byeSaved')], events, { saveProfile: { facility: s.slots.facility } });
            }
            if (no) { s.ended = true; events.push('Consent refused: nothing saved'); return out([say('byeNotSaved')], events); }
            s.fails++;
            if (s.fails >= 2) { s.ended = true; events.push('No clear answer: nothing saved'); return out([say('byeNotSaved')], events); }
            return out([say('clarifyYN')], events);
          }
          default: return out([], events);
        }
      }
    };
  }

  const api = { createSession, ROSTER, version: '1.0.0' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SaathiEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
