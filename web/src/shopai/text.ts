import type { AiLang } from './api';
const T = {
  en: {
    ask: 'Ask us', title: 'Shopping help', hello: 'Hello! 🙏 Tell me what you are looking for — I can find sarees, chudidhars, kurtis and more, and answer questions on sizes, delivery and exchange.',
    placeholder: 'Type your question…', send: 'Send', thinking: 'Looking…', busy: 'Many people are asking right now. Please try again in a minute, or message us on WhatsApp.',
    error: 'Sorry, something went wrong. Please try again or message us on WhatsApp.', whatsapp: 'Chat on WhatsApp',
    s1: 'Silk sarees for a wedding', s2: 'Kurtis under ₹500', s3: 'Is XL available?', s4: 'Delivery to my town?',
    aiResults: 'Smart results', youMeant: 'Showing results for', photo: 'Search by photo', photoHelp: 'Upload a photo of a dress you like — we will show similar items from our shop.',
    photoLooking: 'Looking at your photo…', photoSeen: 'We see', photoNone: 'No similar items found. Try another photo.',
    look: 'Complete the look', similar: 'Similar items', note: 'AI answers can be wrong — please check size and price before ordering.',
  },
  ta: {
    ask: 'கேளுங்கள்', title: 'ஷாப்பிங் உதவி', hello: 'வணக்கம்! 🙏 என்ன தேடுகிறீர்கள் என்று சொல்லுங்கள் — புடவை, சுடிதார், குர்த்தி மற்றும் பல; அளவு, டெலிவரி, மாற்றம் பற்றியும் கேளுங்கள்.',
    placeholder: 'உங்கள் கேள்வி…', send: 'அனுப்பு', thinking: 'தேடுகிறது…', busy: 'இப்போது பலர் கேட்கிறார்கள். ஒரு நிமிடம் கழித்து முயற்சிக்கவும், அல்லது WhatsApp-ல் கேளுங்கள்.',
    error: 'மன்னிக்கவும், பிழை. மீண்டும் முயற்சிக்கவும் அல்லது WhatsApp-ல் கேளுங்கள்.', whatsapp: 'WhatsApp-ல் பேச',
    s1: 'கல்யாணத்துக்கு பட்டுப் புடவை', s2: '₹500க்குள் குர்த்தி', s3: 'XL இருக்கா?', s4: 'என் ஊருக்கு டெலிவரி?',
    aiResults: 'ஸ்மார்ட் முடிவுகள்', youMeant: 'இதற்கான முடிவுகள்', photo: 'படம் மூலம் தேடு', photoHelp: 'பிடித்த உடையின் படத்தைப் பதிவேற்றுங்கள் — எங்கள் கடையில் அதுபோன்றவை காட்டப்படும்.',
    photoLooking: 'படத்தைப் பார்க்கிறது…', photoSeen: 'நாங்கள் பார்ப்பது', photoNone: 'ஒத்த பொருட்கள் இல்லை. வேறு படம் முயற்சிக்கவும்.',
    look: 'இதனுடன் பொருந்துபவை', similar: 'இதுபோன்றவை', note: 'AI பதில்கள் தவறலாம் — ஆர்டர் செய்யும் முன் அளவு, விலையைச் சரிபார்க்கவும்.',
  },
} as const;
export type AiKey = keyof typeof T.en;
export const aiT = (lang: AiLang) => (k: AiKey) => T[lang]?.[k] ?? T.en[k];
