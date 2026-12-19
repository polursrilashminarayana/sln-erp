import type { AiLang } from './api';
const T = {
  en: {
    ask: 'Help & chat', title: 'SLN Assistant', hello: 'Vanakkam! 🙏 I am the SLN Assistant. I can find sarees, chudidhars, kurtis and more, check your order, and help with sizes, delivery and exchange. Type, or tap 🎙 and speak.',
    placeholder: 'Type your question…', send: 'Send', thinking: 'Looking…', busy: 'Many people are asking right now. Please try again in a minute, or message us on WhatsApp.',
    error: 'Sorry, something went wrong. Please try again or message us on WhatsApp.', whatsapp: 'Chat on WhatsApp',
    s1: 'Silk sarees for a wedding', s2: 'Kurtis under ₹500', s3: 'Is XL available?', s4: 'Delivery to my town?',
    aiResults: 'Smart results', youMeant: 'Showing results for', photo: 'Search by photo', photoHelp: 'Upload a photo of a dress you like — we will show similar items from our shop.',
    photoLooking: 'Looking at your photo…', photoSeen: 'We see', photoNone: 'No similar items found. Try another photo.',
    look: 'Complete the look', similar: 'Similar items', note: 'AI answers can be wrong — please check size and price before ordering.',
    care: 'Customer care', online: 'Online now · replies in seconds', closedNow: 'Shop closed now — assistant is here 24×7', callShop: 'Call shop', voiceCall: 'Voice chat',
    newChat: 'New chat', mic: 'Speak', stopMic: 'Stop', speakOn: 'Read answers aloud', speakOff: 'Stop reading aloud', listening: 'Listening… speak now',
    speaking: 'Speaking…', tapToTalk: 'Tap the mic and speak', endCall: 'End', voiceNo: 'Voice is not supported in this browser. Please use Chrome, or type your question.',
    s5: 'Track my order', s6: 'Call me back', s7: 'Exchange an item', s8: 'Talk to a person',
    cbTitle: 'Request a call back', cbHelp: 'We call you in shop hours (7 AM – 10 PM).', cbName: 'Your name', cbMobile: 'Mobile number', cbWhen: 'When?',
    cbNow: 'As soon as possible', cbMorning: 'Morning', cbAfternoon: 'Afternoon', cbEvening: 'Evening', cbNote: 'What is it about? (optional)', cbSend: 'Call me back',
    cbDone: 'Thank you! We will call you soon on', trackHelp: 'Type your order number (like ON/26-27/0012) and the mobile number you used on the order.',
    handoff: 'Continue on WhatsApp with this chat', privacy: 'Do not share card numbers, PIN or OTP here.', you: 'You',
  },
  ta: {
    ask: 'உதவி & அரட்டை', title: 'SLN உதவியாளர்', hello: 'வணக்கம்! 🙏 நான் SLN உதவியாளர். புடவை, சுடிதார், குர்த்தி தேடவும், உங்கள் ஆர்டர் நிலை, அளவு, டெலிவரி, மாற்றம் பற்றியும் உதவுவேன். தட்டச்சு செய்யுங்கள், அல்லது 🎙 தொட்டுப் பேசுங்கள்.',
    placeholder: 'உங்கள் கேள்வி…', send: 'அனுப்பு', thinking: 'தேடுகிறது…', busy: 'இப்போது பலர் கேட்கிறார்கள். ஒரு நிமிடம் கழித்து முயற்சிக்கவும், அல்லது WhatsApp-ல் கேளுங்கள்.',
    error: 'மன்னிக்கவும், பிழை. மீண்டும் முயற்சிக்கவும் அல்லது WhatsApp-ல் கேளுங்கள்.', whatsapp: 'WhatsApp-ல் பேச',
    s1: 'கல்யாணத்துக்கு பட்டுப் புடவை', s2: '₹500க்குள் குர்த்தி', s3: 'XL இருக்கா?', s4: 'என் ஊருக்கு டெலிவரி?',
    aiResults: 'ஸ்மார்ட் முடிவுகள்', youMeant: 'இதற்கான முடிவுகள்', photo: 'படம் மூலம் தேடு', photoHelp: 'பிடித்த உடையின் படத்தைப் பதிவேற்றுங்கள் — எங்கள் கடையில் அதுபோன்றவை காட்டப்படும்.',
    photoLooking: 'படத்தைப் பார்க்கிறது…', photoSeen: 'நாங்கள் பார்ப்பது', photoNone: 'ஒத்த பொருட்கள் இல்லை. வேறு படம் முயற்சிக்கவும்.',
    look: 'இதனுடன் பொருந்துபவை', similar: 'இதுபோன்றவை', note: 'AI பதில்கள் தவறலாம் — ஆர்டர் செய்யும் முன் அளவு, விலையைச் சரிபார்க்கவும்.',
    care: 'வாடிக்கையாளர் சேவை', online: 'இப்போது ஆன்லைன் · உடனே பதில்', closedNow: 'கடை இப்போது மூடியுள்ளது — உதவியாளர் 24×7', callShop: 'கடைக்கு அழை', voiceCall: 'குரல் உரையாடல்',
    newChat: 'புதிய உரையாடல்', mic: 'பேசுங்கள்', stopMic: 'நிறுத்து', speakOn: 'பதிலைச் சத்தமாகப் படி', speakOff: 'படிப்பதை நிறுத்து', listening: 'கேட்கிறது… பேசுங்கள்',
    speaking: 'பேசுகிறது…', tapToTalk: 'மைக்கைத் தொட்டுப் பேசுங்கள்', endCall: 'முடி', voiceNo: 'இந்த உலாவியில் குரல் வசதி இல்லை. Chrome பயன்படுத்துங்கள் அல்லது தட்டச்சு செய்யுங்கள்.',
    s5: 'என் ஆர்டர் எங்கே?', s6: 'என்னை அழையுங்கள்', s7: 'பொருளை மாற்ற வேண்டும்', s8: 'ஒருவரிடம் பேச வேண்டும்',
    cbTitle: 'திரும்ப அழைக்கக் கேளுங்கள்', cbHelp: 'கடை நேரத்தில் (காலை 7 – இரவு 10) அழைக்கிறோம்.', cbName: 'உங்கள் பெயர்', cbMobile: 'மொபைல் எண்', cbWhen: 'எப்போது?',
    cbNow: 'உடனே', cbMorning: 'காலை', cbAfternoon: 'மதியம்', cbEvening: 'மாலை', cbNote: 'எதைப் பற்றி? (விருப்பம்)', cbSend: 'என்னை அழையுங்கள்',
    cbDone: 'நன்றி! விரைவில் அழைக்கிறோம்:', trackHelp: 'ஆர்டர் எண் (எ.கா. ON/26-27/0012) மற்றும் ஆர்டரில் கொடுத்த மொபைல் எண்ணைத் தட்டச்சு செய்யுங்கள்.',
    handoff: 'இந்த உரையாடலுடன் WhatsApp-ல் தொடருங்கள்', privacy: 'கார்டு எண், PIN, OTP இங்கே பகிர வேண்டாம்.', you: 'நீங்கள்',
  },
} as const;
export type AiKey = keyof typeof T.en;
export const aiT = (lang: AiLang) => (k: AiKey) => T[lang]?.[k] ?? T.en[k];
